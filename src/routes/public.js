// Páginas que os clientes veem.
import { slug, publico, TIPOS } from '../util.js';

const ordenar = (a, b) =>
  (b.destaque === true) - (a.destaque === true) || String(b.criadoEm).localeCompare(String(a.criadoEm));

function aplicarFiltros (imoveis, q) {
  const precoMax = Number(q.precoMax) || 0;
  const suites = Number(q.suites) || 0;
  return imoveis.filter((i) =>
    (!q.tipo || i.tipo === q.tipo) &&
    (!q.local || slug(i.condominio) === q.local || slug(i.bairro) === q.local || slug(i.cidade) === q.local) &&
    (!precoMax || Number(i.preco) <= precoMax) &&
    (!suites || Number(i.suites) >= suites)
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
    },
  },
};

export default async function rotasPublicas (app) {
  const { store } = app;

  app.get('/', async (req, reply) => {
    const todos = (await store.listarImoveis()).filter(publico).sort(ordenar);
    return reply.view('index.ejs', {
      perfil: req.perfil,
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
    return reply.view('imoveis.ejs', {
      perfil: req.perfil,
      titulo: 'Imóveis à venda',
      imoveis: lista,
      locais: locais(todos),
      tipos: TIPOS.filter((t) => todos.some((i) => i.tipo === t)),
      filtro: req.query,
      buscou: Object.values(req.query).some(Boolean),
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

  app.get('/condominios/:local', async (req, reply) => {
    const todos = (await store.listarImoveis()).filter(publico);
    const lista = todos.filter((i) => slug(i.condominio) === req.params.local || slug(i.bairro) === req.params.local).sort(ordenar);
    if (!lista.length) return reply.callNotFound();
    const nome = slug(lista[0].condominio) === req.params.local ? lista[0].condominio : lista[0].bairro;
    return reply.view('condominio.ejs', {
      perfil: req.perfil, titulo: nome, nome, cidade: lista[0].cidade, imoveis: lista,
    });
  });
}
