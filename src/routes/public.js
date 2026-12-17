import sharp from 'sharp';
import { join } from 'node:path';
import { readFile, writeFile, access } from 'node:fs/promises';
// Páginas que os clientes veem.
import { slug, publico, TIPOS, ORDENS, SIGILO, MAPAS, mapaCondominio } from '../util.js';

const ordenar = (a, b) =>
  (b.destaque === true) - (a.destaque === true) || String(b.criadoEm).localeCompare(String(a.criadoEm));

const area = (i) => Number(i.areaConstruida) || Number(i.areaTerreno) || 0;
// Sem preço ("Sob consulta") vai para o fim nas ordens por preço
const porPreco = (dir) => (a, b) => (!a.preco) - (!b.preco) || dir * (Number(a.preco) - Number(b.preco));
const ORDENADORES = {
  recentes: (a, b) => String(b.criadoEm).localeCompare(String(a.criadoEm)),
  'menor-preco': porPreco(1),
  'maior-preco': porPreco(-1),
  'maior-area': (a, b) => area(b) - area(a),
};

function aplicarFiltros (imoveis, q) {
  const precoMax = Number(q.precoMax) || 0;
  const suites = Number(q.suites) || 0;
  const areaMin = Number(q.areaMin) || 0;
  const codigo = String(q.codigo || '').replace(/\D/g, '');
  return imoveis.filter((i) =>
    (!codigo || String(i.ref).replace(/\D/g, '').includes(codigo)) &&
    (!q.tipo || i.tipo === q.tipo) &&
    (!q.local || slug(i.condominio) === q.local || slug(i.bairro) === q.local || slug(i.cidade) === q.local) &&
    (!precoMax || (Number(i.preco) > 0 && Number(i.preco) <= precoMax)) &&
    (!suites || Number(i.suites) >= suites) &&
    (!areaMin || area(i) >= areaMin)
  );
}

// Condomínios e bairros para o campo de busca
function locais (imoveis) {
  const mapa = new Map();
  for (const i of imoveis) {
    const nome = i.condominio || i.bairro;
    if (nome) mapa.set(slug(nome), nome);
  }
  return [...mapa].map(([valor, nome]) => ({ valor, nome })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

const esquemaBusca = {
  querystring: {
    type: 'object',
    properties: {
      tipo: { type: 'string', maxLength: 40 },
      local: { type: 'string', maxLength: 80 },
      precoMax: { type: 'string', maxLength: 12 },
      suites: { type: 'string', maxLength: 2 },
      areaMin: { type: 'string', maxLength: 6 },
      codigo: { type: 'string', maxLength: 20 },
      ordem: { type: 'string', maxLength: 20 },
      alerta: { type: 'string', maxLength: 10 },
    },
  },
};

export default async function rotasPublicas (app) {
  const { store } = app;

  app.get('/', async (req, reply) => {
    const todos = (await store.listarImoveis()).filter(publico).sort(ordenar);
    const vendidos = await app.servicos.listarVendidos();
    return reply.view('index.ejs', {
      perfil: req.perfil,
      // Página inicial: só os destacados (ou, se nenhum, os 4 mais recentes); a lista completa fica em /vendidos
      vendidos: (vendidos.some((v) => v.destaque) ? vendidos.filter((v) => v.destaque) : vendidos).filter((v) => v.foto).slice(0, 6),
      totalVendidos: vendidos.length,
      destaques: todos.slice(0, 6),
      total: todos.length,
      locais: locais(todos),
      tipos: TIPOS.filter((t) => todos.some((i) => i.tipo === t)),
      filtro: {},
    });
  });

  app.get('/imoveis', { schema: esquemaBusca }, async (req, reply) => {
    const todos = (await store.listarImoveis()).filter(publico);
    const lista = aplicarFiltros(todos, req.query).sort(ordenar);
    if (ORDENADORES[req.query.ordem]) lista.sort(ORDENADORES[req.query.ordem]);
    // Código exato (ex.: LT-1031 ou 1031): vai direto para o imóvel
    const codigo = String(req.query.codigo || '').replace(/\D/g, '');
    if (codigo.length >= 4 && lista.length === 1 && lista[0].ref.replace(/\D/g, '') === codigo) {
      return reply.redirect(`/imoveis/${lista[0].ref}`);
    }
    const { ordem, alerta, ...filtros } = req.query;
    return reply.view('imoveis.ejs', {
      perfil: req.perfil,
      titulo: 'Imóveis à venda',
      imoveis: lista,
      locais: locais(todos),
      tipos: TIPOS.filter((t) => todos.some((i) => i.tipo === t)),
      filtro: req.query,
      ORDENS,
      alertaStatus: ['ok', 'erro', 'limite'].includes(alerta) ? alerta : '',
      buscou: Object.values(filtros).some(Boolean),
    });
  });

  app.get('/imoveis/:ref', async (req, reply) => {
    const ref = String(req.params.ref).toUpperCase();
    const todos = await store.listarImoveis();
    const imovel = todos.find((i) => i.ref === ref && i.publicado !== false);
    if (!imovel) return reply.callNotFound();

    const semelhantes = todos
      .filter((i) => i.ref !== imovel.ref && publico(i) && i.tipo === imovel.tipo)
      .sort((a, b) => Math.abs(a.preco - imovel.preco) - Math.abs(b.preco - imovel.preco))
      .slice(0, 3);
    return reply.view('imovel.ejs', { perfil: req.perfil, titulo: imovel.titulo, imovel, semelhantes });
  });

  // Foto de capa em JPEG 1200x630 para a prévia do link no WhatsApp/Facebook (gerada uma vez e guardada)
  app.get('/imoveis/:ref/capa.jpg', async (req, reply) => {
    const ref = String(req.params.ref).toUpperCase();
    const imovel = (await store.listarImoveis()).find((i) => i.ref === ref && i.publicado !== false);
    const id = imovel?.fotos?.[0];
    if (!id || !/^[\w-]+$/.test(id)) return reply.callNotFound();
    const destino = join(store.pastaFotos, `${id}-og.jpg`);
    let jpg = await readFile(destino).catch(() => null);
    if (!jpg) {
      const origem = await access(join(store.pastaFotos, `${id}-m.webp`)).then(() => `${id}-m.webp`, () => `${id}.webp`);
      jpg = await sharp(join(store.pastaFotos, origem)).resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
      await writeFile(destino, jpg).catch(() => {});
    }
    return reply.type('image/jpeg').header('Cache-Control', 'public, max-age=86400').send(jpg);
  });

  app.get('/condominios/:local', async (req, reply) => {
    const todos = (await store.listarImoveis()).filter(publico);
    const local = req.params.local;
    const mapa = mapaCondominio(local);
    // O mesmo condomínio pode estar escrito de jeitos diferentes ("Belvedere" e "Belvedere I")
    const lista = todos.filter((i) => slug(i.condominio) === local || slug(i.bairro) === local ||
      (mapa && mapaCondominio(i.condominio) === mapa)).sort(ordenar);
    if (!lista.length && !mapa) return reply.callNotFound();
    const nome = mapa ? mapa.nome : (slug(lista[0].condominio) === local ? lista[0].condominio : lista[0].bairro);
    return reply.view('condominio.ejs', {
      perfil: req.perfil, titulo: nome, nome, cidade: lista[0]?.cidade || 'Cuiabá', imoveis: lista, mapa,
    });
  });

  app.get('/mapas', async (req, reply) => {
    const todos = (await store.listarImoveis()).filter(publico);
    const mapas = MAPAS.map((m) => ({ ...m, total: todos.filter((i) => mapaCondominio(i.condominio) === m).length }));
    return reply.view('mapas.ejs', { perfil: req.perfil, titulo: 'Mapas dos condomínios', mapas });
  });
}

// ---------- Alerta de novos imóveis e Seleção Privada ----------
export async function rotasExtras (app) {
  const { store, servicos } = app;
  const tentativas = new Map(); // ip -> { n, ate }

  app.post('/alerta', {
    schema: {
      body: {
        type: 'object',
        properties: {
          nome: { type: 'string', maxLength: 80 },
          whatsapp: { type: 'string', maxLength: 30 },
          tipo: { type: 'string', maxLength: 40 },
          local: { type: 'string', maxLength: 80 },
          precoMax: { type: 'string', maxLength: 12 },
          suites: { type: 'string', maxLength: 2 },
          site: { type: 'string', maxLength: 200 },
        },
      },
    },
  }, async (req, reply) => {
    const b = req.body || {};
    const volta = (extra) => {
      const q = new URLSearchParams(Object.entries({ tipo: b.tipo, local: b.local, precoMax: b.precoMax, suites: b.suites }).filter(([, v]) => v));
      return `/imoveis?${q}${q.size ? '&' : ''}${extra}#alerta`;
    };
    // Campo escondido: só robôs preenchem
    if (b.site) return reply.redirect(volta('alerta=ok'));
    const t = tentativas.get(req.ip);
    if (t && t.n >= 5 && t.ate > Date.now()) return reply.redirect(volta('alerta=limite'));
    tentativas.set(req.ip, { n: (t?.ate > Date.now() ? t.n : 0) + 1, ate: Date.now() + 60 * 60 * 1000 });
    try {
      await servicos.criarAlerta(b);
    } catch (e) {
      if (e.name === 'ErroDeUso') return reply.redirect(volta('alerta=erro'));
      throw e;
    }
    return reply.redirect(volta('alerta=ok'));
  });

  app.get('/vendidos', async (req, reply) => {
    const vendidos = await servicos.listarVendidos();
    if (!vendidos.length) return reply.callNotFound();
    return reply.view('vendidos.ejs', { perfil: req.perfil, titulo: 'Negócios realizados', vendidos });
  });

  app.get(SIGILO.caminho, async (req, reply) => {
    const todos = (await store.listarImoveis()).filter(publico);
    return reply.view('selecao.ejs', { perfil: req.perfil, titulo: SIGILO.nome, locais: locais(todos) });
  });
}
