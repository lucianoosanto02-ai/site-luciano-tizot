import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { construirApp } from '../src/app.js';

async function montar (t) {
  const pasta = await mkdtemp(join(tmpdir(), 'site-'));
  await writeFile(join(pasta, 'perfil.json'), JSON.stringify({ nome: 'Luciano Tizot', titulo: 'Corretor', whatsapp: '+55 65 99999-0000' }));
  const app = await construirApp({ pastaDados: pasta, senhaAdmin: 'segredo' });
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
