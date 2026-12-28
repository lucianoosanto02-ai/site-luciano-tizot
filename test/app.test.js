import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { construirApp } from '../src/app.js';

async function montar (t, opcoes = {}) {
  const pasta = await mkdtemp(join(tmpdir(), 'site-'));
  await writeFile(join(pasta, 'perfil.json'), JSON.stringify({ nome: 'Luciano Tizot', titulo: 'Corretor', whatsapp: '+55 65 99999-0000' }));
  const app = await construirApp({ pastaDados: pasta, senhaAdmin: 'segredo', ...opcoes });
  t.after(async () => { await app.close(); await rm(pasta, { recursive: true, force: true }); });
  return app;
}

async function entrar (app) {
  const r = await app.inject({ method: 'POST', url: '/painel/entrar', payload: 'senha=segredo', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(r.statusCode, 302);
  return r.cookies.find((c) => c.name === 'sessao');
}

function multipart (campos, arquivos = []) {
  const limite = '----teste' + Date.now();
  const partes = [];
  for (const [k, v] of campos) partes.push(Buffer.from(`--${limite}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  for (const a of arquivos) {
    partes.push(Buffer.from(`--${limite}\r\nContent-Disposition: form-data; name="${a.campo}"; filename="${a.nome}"\r\nContent-Type: image/jpeg\r\n\r\n`), a.dados, Buffer.from('\r\n'));
  }
  partes.push(Buffer.from(`--${limite}--\r\n`));
  return { payload: Buffer.concat(partes), headers: { 'content-type': `multipart/form-data; boundary=${limite}` } };
}

test('páginas públicas abrem', async (t) => {
  const app = await montar(t);
  for (const url of ['/', '/imoveis', '/painel/entrar']) {
    assert.equal((await app.inject(url)).statusCode, 200, url);
  }
  assert.equal((await app.inject('/imoveis/LT-9999')).statusCode, 404);
});

test('painel exige senha', async (t) => {
  const app = await montar(t);
  const r = await app.inject('/painel');
  assert.equal(r.statusCode, 302);
  assert.equal(r.headers.location, '/painel/entrar');
  const errada = await app.inject({ method: 'POST', url: '/painel/entrar', payload: 'senha=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(errada.statusCode, 401);
});

test('cadastra imóvel com foto, aparece no site e some quando vendido', async (t) => {
  const app = await montar(t);
  const sessao = await entrar(app);
  const cookies = { sessao: sessao.value };
  const foto = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#88aa66' } }).jpeg().toBuffer();

  const campos = [['ref', ''], ['titulo', 'Casa de teste'], ['tipo', 'Casa'], ['status', 'disponivel'], ['preco', '4.500.000'],
    ['condominio', 'Florais Itália'], ['cidade', 'Cuiabá'], ['suites', '4'], ['itens', 'Piscina\nEnergia solar'], ['publicado', 'on']];
  const { payload, headers } = multipart(campos, [{ campo: 'fotos', nome: 'a.jpg', dados: foto }]);
  const r = await app.inject({ method: 'POST', url: '/painel/salvar', payload, headers, cookies });
  assert.equal(r.statusCode, 302);

  const [imovel] = await app.store.listarImoveis();
  assert.equal(imovel.ref, 'LT-1001');
  assert.equal(imovel.preco, 4500000);
  assert.deepEqual(imovel.itens, ['Piscina', 'Energia solar']);
  assert.equal(imovel.fotos.length, 1);
  assert.equal((await app.inject(`/fotos/${imovel.fotos[0]}.webp`)).statusCode, 200);

  const pagina = await app.inject('/imoveis/LT-1001');
  assert.equal(pagina.statusCode, 200);
  assert.match(pagina.body, /Casa de teste/);
  assert.match(pagina.body, /R\$\s4\.500\.000/);
  assert.match((await app.inject('/imoveis?local=florais-italia')).body, /Casa de teste/);

  // Link para mandar ao cliente: prévia com foto (link completo) e botões no painel
  assert.match(pagina.body, /<meta property="og:image" content="http:\/\/localhost(:\d+)?\/imoveis\/LT-1001\/capa\.jpg">/);
  assert.match(pagina.body, /og:url" content="http:\/\/localhost(:\d+)?\/imoveis\/LT-1001"/);
  const capa = await app.inject('/imoveis/LT-1001/capa.jpg');
  assert.equal(capa.statusCode, 200);
  assert.equal(capa.headers['content-type'], 'image/jpeg');
  assert.equal((await sharp(capa.rawPayload).metadata()).width, 1200);
  const lista = (await app.inject({ url: '/painel', cookies })).body;
  assert.match(lista, /wa\.me\/\?text=Casa%20de%20teste/);
  assert.match(lista, /data-copiar="http:\/\/localhost(:\d+)?\/imoveis\/LT-1001"/);

  const venda = multipart([...campos.filter(([k]) => k !== 'status' && k !== 'ref'), ['ref', 'LT-1001'], ['status', 'vendido']]);
  await app.inject({ method: 'POST', url: '/painel/salvar', ...venda, cookies });
  assert.doesNotMatch((await app.inject('/imoveis')).body, /Casa de teste/);
});

test('texto do usuário é escapado', async (t) => {
  const app = await montar(t);
  const cookies = { sessao: (await entrar(app)).value };
  const { payload, headers } = multipart([['titulo', '<script>alert(1)</script>'], ['preco', '1'], ['publicado', 'on']]);
  await app.inject({ method: 'POST', url: '/painel/salvar', payload, headers, cookies });
  const body = (await app.inject('/imoveis/LT-1001')).body;
  assert.doesNotMatch(body, /<script>alert/);
});

test('busca por código, área e ordem; mapa, custos e Seleção Privada', async (t) => {
  const app = await montar(t);
  const sessao = await entrar(app);
  const cookies = { sessao: sessao.value };
  const cadastrar = async (campos) => {
    const { payload, headers } = multipart(campos);
    assert.equal((await app.inject({ method: 'POST', url: '/painel/salvar', payload, headers, cookies })).statusCode, 302);
  };
  await cadastrar([['ref', ''], ['titulo', 'Casa barata'], ['tipo', 'Casa'], ['status', 'disponivel'], ['preco', '2.000.000'],
    ['condominio', 'Belvedere'], ['cidade', 'Cuiabá'], ['areaConstruida', '250'], ['taxaCondominio', '1.450'], ['iptu', '9.800'], ['publicado', 'on']]);
  await cadastrar([['ref', ''], ['titulo', 'Casa cara'], ['tipo', 'Casa'], ['status', 'disponivel'], ['preco', '6.000.000'],
    ['condominio', 'Florais Itália'], ['cidade', 'Cuiabá'], ['areaConstruida', '600'], ['video', 'https://www.instagram.com/reel/DfmwhizIJ48/'], ['publicado', 'on']]);

  const codigo = await app.inject('/imoveis?codigo=lt-1002');
  assert.equal(codigo.statusCode, 302);
  assert.equal(codigo.headers.location, '/imoveis/LT-1002');

  const area = (await app.inject('/imoveis?areaMin=500')).body;
  assert.match(area, /Casa cara/);
  assert.doesNotMatch(area, /Casa barata/);

  const ordem = (await app.inject('/imoveis?ordem=menor-preco')).body;
  assert.ok(ordem.indexOf('Casa barata') < ordem.indexOf('Casa cara'));

  const pagina = (await app.inject('/imoveis/LT-1001')).body;
  assert.match(pagina, /R\$\s1\.450/);
  assert.match(pagina, /Mapa do condomínio/);
  assert.match(pagina, /\/static\/img\/mapas\/belvedere\.webp/);
  assert.match(pagina, /maps\.google\.com\/maps\?q=Condom%C3%ADnio%20Belvedere/);
  assert.match((await app.inject('/imoveis/LT-1002')).body, /instagram\.com\/reel\/DfmwhizIJ48\/embed/);

  const sel = await app.inject('/selecao-privada');
  assert.equal(sel.statusCode, 200);
  assert.match(sel.body, /Seleção Privada/);
});

test('alerta de novos imóveis: visitante pede, painel mostra e o robô é ignorado', async (t) => {
  const app = await montar(t);
  const form = { 'content-type': 'application/x-www-form-urlencoded' };
  const r = await app.inject({ method: 'POST', url: '/alerta', headers: form, payload: 'nome=Ana&whatsapp=(65) 99999-1111&tipo=Casa&local=belvedere' });
  assert.equal(r.statusCode, 302);
  assert.match(r.headers.location, /alerta=ok/);
  const ruim = await app.inject({ method: 'POST', url: '/alerta', headers: form, payload: 'nome=Ana&whatsapp=123' });
  assert.match(ruim.headers.location, /alerta=erro/);
  await app.inject({ method: 'POST', url: '/alerta', headers: form, payload: 'nome=Robo&whatsapp=65999992222&site=http://spam' });

  const sessao = await entrar(app);
  const painel = (await app.inject({ url: '/painel/alertas', cookies: { sessao: sessao.value } })).body;
  assert.match(painel, /Ana/);
  assert.match(painel, /wa\.me\/5565999991111/);
  assert.doesNotMatch(painel, /Robo/);
});

test('depoimento, CRECI e mapas na página inicial', async (t) => {
  const app = await montar(t);
  const sessao = await entrar(app);
  const { payload, headers } = multipart([['nome', 'Luciano Tizot'], ['whatsapp', '+55 65 99999-0000'], ['creci', 'CRECI-MT 17521'],
    ['depoimentos', 'Mariana - Florais Itália\nAtendimento impecável.\n\nPaulo\nRecomendo.'], ['googleNota', '5,0'], ['googleTotal', '12'],
    ['videos', 'https://www.instagram.com/reel/DRufffEDheI/?x=1 | Fernanda e Sérgio, Belvedere I\nhttps://exemplo.com/nao-e-video']]);
  await app.inject({ method: 'POST', url: '/painel/perfil', payload, headers, cookies: { sessao: sessao.value } });
  const home = (await app.inject('/')).body;
  assert.match(home, /Atendimento impecável/);
  assert.match(home, /Florais Itália/);
  assert.match(home, /CRECI-MT 17521/);
  assert.match(home, /avaliações/);
  assert.match(home, /Conheço cada quadra/);
  assert.match(home, /\/static\/img\/mapas\/supremo-italia-p\.webp/);
  assert.match(home, /florais-italia-p\.webp/);
  // Vídeos ficam guardados no perfil, mas não aparecem mais na página inicial
  const perfil = await app.store.lerPerfil();
  assert.deepEqual(perfil.videos.map((v) => v.legenda), ['Fernanda e Sérgio, Belvedere I']);
});

test('negócios realizados: painel adiciona, site mostra sem valores, painel remove', async (t) => {
  const app = await montar(t);
  const sessao = await entrar(app);
  const cookies = { sessao: sessao.value };
  assert.equal((await app.inject('/vendidos')).statusCode, 404);
  const foto = await sharp({ create: { width: 800, height: 800, channels: 3, background: '#556677' } }).jpeg().toBuffer();
  const { payload, headers } = multipart([['local', 'Belvedere II'], ['data', '2026-12'], ['link', 'https://www.instagram.com/reel/Dg51KvaMqzL/']],
    [{ campo: 'foto', nome: 'v.jpg', dados: foto }]);
  assert.equal((await app.inject({ method: 'POST', url: '/painel/vendidos', payload, headers, cookies })).statusCode, 302);
  // Luciano preferiu tirar os vendidos da página inicial: ficam só em /vendidos
  assert.doesNotMatch((await app.inject('/')).body, /Negócios realizados/);
  const pv = (await app.inject('/vendidos')).body;
  assert.match(pv, /Belvedere II/);
  assert.match(pv, /dez\. 2026/);
  const [v] = await app.servicos.listarVendidos();
  const outro = await app.servicos.adicionarVendido({ local: 'Supremo Itália', data: '2026-07' }, foto);
  const d = await app.inject({ method: 'POST', url: `/painel/vendidos/destaque/${outro.id}`, payload: 'destaque=1',
    headers: { 'content-type': 'application/x-www-form-urlencoded' }, cookies });
  assert.equal(d.statusCode, 302);
  assert.equal((await app.servicos.listarVendidos()).find((x) => x.id === outro.id).destaque, true);
  await app.servicos.removerVendido(outro.id);
  await app.inject({ method: 'POST', url: `/painel/vendidos/excluir/${v.id}`, cookies });
  assert.equal((await app.servicos.listarVendidos()).length, 0);
});

test('mapas dos condomínios', async (t) => {
  const app = await montar(t);
  const lista = await app.inject({ url: '/mapas' });
  assert.equal(lista.statusCode, 200);
  assert.match(lista.body, /Florais Cuiabá/);
  assert.match(lista.body, /\/static\/img\/mapas\/belvedere-ii-p\.webp/);
  const cond = await app.inject({ url: '/condominios/florais-safira' });
  assert.equal(cond.statusCode, 200);
  assert.match(cond.body, /data-mapa-zoom/);
  const img = await app.inject({ url: '/static/img/mapas/villa-jardim.webp' });
  assert.equal(img.statusCode, 200);
  assert.equal((await app.inject({ url: '/condominios/nao-existe-xyz' })).statusCode, 404);
  const { mapaCondominio } = await import('../src/util.js');
  assert.equal(mapaCondominio('Belvedere I').arquivo, 'belvedere');
  assert.equal(mapaCondominio('Condomínio Belvedere 2').arquivo, 'belvedere-ii');
  assert.equal(mapaCondominio('Florais Itália').arquivo, 'florais-italia');
  assert.equal(mapaCondominio('Alphaville'), null);
});

test('escritório com mapa e botão Como chegar', async (t) => {
  const app = await montar(t);
  await app.servicos.atualizarPerfil({ escritorio: { nome: 'Império Imóveis de Luxo', endereco: 'Rua Perugia, 90 - Jardim Itália, Cuiabá - MT' } });
  const home = (await app.inject('/')).body;
  assert.match(home, /Onde estamos/);
  assert.match(home, /google\.com\/maps\/dir\/\?api=1&amp;destination=Imp%C3%A9rio/);
  assert.match(home, /Rua Perugia, 90/);
});

const casa = { titulo: 'Casa </script> teste', tipo: 'Casa', condominio: 'Belvedere I', cidade: 'Cuiabá', suites: 3, banheiros: 4, areaConstruida: 300, descricao: 'Boa casa' };
const lerDados = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);

test('sitemap e robots mostram só o que é público', async (t) => {
  const app = await montar(t, { urlBase: 'https://exemplo.com.br/' });
  const a = await app.servicos.criar({ ...casa, preco: 3000000 });
  const b = await app.servicos.criar({ ...casa, preco: 3000000, status: 'vendido' });
  const c = await app.servicos.criar({ ...casa, preco: 3000000, publicado: false });
  const robots = await app.inject('/robots.txt');
  assert.match(robots.body, /Disallow: \/painel\n/);
  assert.match(robots.body, /Sitemap: https:\/\/exemplo\.com\.br\/sitemap\.xml/);
  const mapa = await app.inject('/sitemap.xml');
  assert.match(mapa.headers['content-type'], /xml/);
  assert.ok(mapa.body.includes(`<loc>https://exemplo.com.br/imoveis/${a.ref}</loc>`));
  assert.ok(!mapa.body.includes(b.ref));
  assert.ok(!mapa.body.includes(c.ref));
  assert.ok(!mapa.body.includes('/condominios/belvedere-i<'));
  for (const [, url] of mapa.body.matchAll(/<loc>https:\/\/exemplo\.com\.br(.*?)<\/loc>/g)) {
    assert.equal((await app.inject(url)).statusCode, 200, url);
  }
});

test('dados do imóvel para o Google', async (t) => {
  const app = await montar(t, { urlBase: 'https://exemplo.com.br' });
  const a = await app.servicos.criar({ ...casa, preco: 3000000 });
  const dados = lerDados((await app.inject(`/imoveis/${a.ref}`)).body);
  assert.equal(dados.name, casa.titulo);
  assert.equal(dados.offers.price, 3000000);
  assert.equal(dados.about.floorSize.value, 300);
  assert.equal(dados.url, `https://exemplo.com.br/imoveis/${a.ref}`);
  const semPreco = await app.servicos.criar({ ...casa, preco: 0 });
  assert.equal(lerDados((await app.inject(`/imoveis/${semPreco.ref}`)).body).offers, undefined);
});

test('www vai para o endereço principal', async (t) => {
  const app = await montar(t, { urlBase: 'https://exemplo.com.br' });
  const r = await app.inject({ url: '/imoveis?tipo=Casa', headers: { host: 'www.exemplo.com.br' } });
  assert.equal(r.statusCode, 301);
  assert.equal(r.headers.location, 'https://exemplo.com.br/imoveis?tipo=Casa');
  assert.equal((await app.inject({ url: '/', headers: { host: 'exemplo.com.br' } })).statusCode, 200);
  assert.equal((await app.inject({ url: '/', headers: { host: 'www.outro.com' } })).statusCode, 200);
});
