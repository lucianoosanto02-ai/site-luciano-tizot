// Servidor MCP: deixa o Claude (ou outro assistente) cuidar dos imóveis do site.
// Endereço: POST /mcp, com o cabeçalho  Authorization: Bearer <MCP_TOKEN>
// Sem MCP_TOKEN definido, o endereço fica desligado.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { createHash, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { TIPOS, STATUS, formatarPreco } from './util.js';
import { ErroDeUso } from './servicos.js';

const TAMANHO_MAX_FOTO = 20 * 1024 * 1024;

// ---------- Esquemas ----------
const camposImovel = {
  titulo: z.string().max(120).describe('Título do anúncio, ex.: "Casa térrea com piscina e 4 suítes"'),
  tipo: z.enum(TIPOS).describe('Tipo do imóvel'),
  status: z.enum(Object.keys(STATUS)).describe('disponivel, reservado ou vendido. Vendidos saem do site.'),
  condominio: z.string().max(80).describe('Nome do condomínio, ex.: "Florais Itália"'),
  bairro: z.string().max(80),
  cidade: z.string().max(60).describe('Padrão: Cuiabá'),
  preco: z.number().int().nonnegative().describe('Preço de venda em reais, só números. Ex.: 4900000'),
  suites: z.number().int().nonnegative(),
  banheiros: z.number().int().nonnegative(),
  vagas: z.number().int().nonnegative(),
  areaConstruida: z.number().nonnegative().describe('Área construída em m²'),
  areaTerreno: z.number().nonnegative().describe('Área do terreno em m²'),
  descricao: z.string().max(6000).describe('Texto do anúncio. Parágrafos separados por linha em branco.'),
  itens: z.array(z.string().max(200)).max(60).describe('Destaques curtos, ex.: ["Piscina aquecida", "Energia solar"]'),
  video: z.string().max(300).describe('Link do YouTube ou do Reels do Instagram (opcional)'),
  taxaCondominio: z.number().int().nonnegative().describe('Taxa de condomínio por mês, em reais (0 = não mostrar)'),
  iptu: z.number().int().nonnegative().describe('IPTU por ano, em reais (0 = não mostrar)'),
  mapa: z.string().max(160).describe('Vazio = mapa mostra o condomínio. Outro texto = local mostrado no mapa. "ocultar" = sem mapa.'),
  destaque: z.boolean().describe('Mostrar entre os destaques da página inicial'),
  publicado: z.boolean().describe('Mostrar no site (false = rascunho escondido)'),
};
const parcial = Object.fromEntries(Object.entries(camposImovel).map(([k, v]) => [k, v.optional()]));
const ref = z.string().regex(/^LT-\d+$/i).describe('Código do imóvel, ex.: LT-1001');

// ---------- Saída ----------
function resumo (i, urlBase) {
  return {
    ref: i.ref, titulo: i.titulo, tipo: i.tipo, status: i.status, publicado: i.publicado !== false, destaque: Boolean(i.destaque),
    condominio: i.condominio, bairro: i.bairro, cidade: i.cidade, preco: i.preco, precoFormatado: formatarPreco(i.preco),
    suites: i.suites, banheiros: i.banheiros, vagas: i.vagas, areaConstruida: i.areaConstruida, areaTerreno: i.areaTerreno,
    fotos: i.fotos, link: urlBase ? `${urlBase}/imoveis/${i.ref}` : `/imoveis/${i.ref}`, exemplo: Boolean(i.exemplo),
  };
}
const resposta = (texto, dados) => ({
  content: [{ type: 'text', text: `${texto}\n\n${JSON.stringify(dados, null, 2)}` }],
  structuredContent: dados,
});
const erro = (texto) => ({ content: [{ type: 'text', text: texto }], isError: true });

// Executa a ferramenta e transforma erros de uso em mensagens claras
const seguro = (fn) => async (args) => {
  try { return await fn(args); } catch (e) {
    if (e instanceof ErroDeUso) return erro(e.message);
    throw e;
  }
};

// ---------- Baixar foto de um link, com cuidado ----------
function ipPrivado (ip) {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return ipPrivado(v.slice(7));
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function baixarImagem (endereco) {
  let url;
  try { url = new URL(endereco); } catch { throw new ErroDeUso('Link de foto inválido.'); }
  if (url.protocol !== 'https:') throw new ErroDeUso('Use um link https para a foto.');
  const enderecos = await lookup(url.hostname, { all: true }).catch(() => []);
  if (!enderecos.length || enderecos.some((e) => ipPrivado(e.address))) throw new ErroDeUso('Esse endereço de foto não é permitido.');
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!r?.ok) throw new ErroDeUso('Não consegui baixar a foto desse link.');
  if (!/^image\//.test(r.headers.get('content-type') || '')) throw new ErroDeUso('O link não aponta para uma imagem.');
  if (Number(r.headers.get('content-length')) > TAMANHO_MAX_FOTO) throw new ErroDeUso('Foto grande demais (máximo 20 MB).');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > TAMANHO_MAX_FOTO) throw new ErroDeUso('Foto grande demais (máximo 20 MB).');
  return buf;
}

// ---------- Ferramentas ----------
export function criarServidorMcp (servicos, { urlBase = '' } = {}) {
  const mcp = new McpServer({ name: 'site-luciano-tizot', version: '1.0.0' }, {
    instructions: 'Ferramentas para gerenciar o site de imóveis de alto padrão de Luciano Tizot (Cuiabá). ' +
      'Imóveis têm código LT-NNNN. Preços em reais, sem centavos. Antes de excluir, confirme com o corretor. ' +
      'Para tirar um imóvel do ar sem apagar, use alterar_situacao com vendido ou atualizar_imovel com publicado=false.',
  });

  mcp.registerTool('listar_imoveis', {
    title: 'Listar imóveis',
    description: 'Lista os imóveis cadastrados, do mais novo para o mais antigo. Pode filtrar por situação, tipo ou texto.',
    inputSchema: {
      status: z.enum(Object.keys(STATUS)).optional(),
      tipo: z.enum(TIPOS).optional(),
      texto: z.string().max(80).optional().describe('Busca no código, título, condomínio, bairro ou cidade'),
    },
    annotations: { readOnlyHint: true },
  }, seguro(async (filtros) => {
    const lista = (await servicos.listar(filtros)).map((i) => resumo(i, urlBase));
    return resposta(`${lista.length} imóvel(is) encontrado(s).`, { imoveis: lista });
  }));

  mcp.registerTool('ver_imovel', {
    title: 'Ver imóvel',
    description: 'Mostra todos os dados de um imóvel, incluindo descrição, destaques e fotos.',
    inputSchema: { ref },
    annotations: { readOnlyHint: true },
  }, seguro(async ({ ref }) => {
    const i = await servicos.obter(ref);
    return resposta(`Imóvel ${i.ref}.`, { ...resumo(i, urlBase), descricao: i.descricao, itens: i.itens, video: i.video, taxaCondominio: i.taxaCondominio, iptu: i.iptu, mapa: i.mapa, criadoEm: i.criadoEm });
  }));

  mcp.registerTool('cadastrar_imovel', {
    title: 'Cadastrar imóvel',
    description: 'Cria um imóvel novo e devolve o código gerado. Fotos são adicionadas depois com adicionar_foto.',
    inputSchema: { ...parcial, titulo: camposImovel.titulo, tipo: camposImovel.tipo, preco: camposImovel.preco },
  }, seguro(async (dados) => {
    const i = await servicos.criar(dados);
    return resposta(`Imóvel ${i.ref} cadastrado.`, resumo(i, urlBase));
  }));

  mcp.registerTool('atualizar_imovel', {
    title: 'Atualizar imóvel',
    description: 'Altera os campos informados de um imóvel. Campos não enviados ficam como estão.',
    inputSchema: { ref, ...parcial },
    annotations: { idempotentHint: true },
  }, seguro(async ({ ref, ...dados }) => {
    const i = await servicos.atualizar(ref, dados);
    return resposta(`Imóvel ${i.ref} atualizado.`, resumo(i, urlBase));
  }));

  mcp.registerTool('alterar_situacao', {
    title: 'Alterar situação',
    description: 'Marca um imóvel como disponível, reservado ou vendido. Vendidos saem do site, mas continuam no painel.',
    inputSchema: { ref, status: camposImovel.status },
    annotations: { idempotentHint: true },
  }, seguro(async ({ ref, status }) => {
    const i = await servicos.atualizar(ref, { status });
    return resposta(`Imóvel ${i.ref} agora está ${STATUS[i.status].toLowerCase()}.`, resumo(i, urlBase));
  }));

  mcp.registerTool('adicionar_foto', {
    title: 'Adicionar foto',
    description: 'Adiciona uma foto ao imóvel, a partir de um link https de imagem ou do conteúdo em base64. A foto é otimizada automaticamente.',
    inputSchema: {
      ref,
      link: z.string().url().optional().describe('Link https direto para a imagem'),
      base64: z.string().max(28_000_000).optional().describe('Imagem em base64 (JPG, PNG ou WebP), sem o prefixo data:'),
      capa: z.boolean().optional().describe('Usar como foto de capa'),
    },
  }, seguro(async ({ ref, link, base64, capa }) => {
    if (!link === !base64) throw new ErroDeUso('Envie um link ou um base64, apenas um dos dois.');
    await servicos.obter(ref);
    const buffer = link ? await baixarImagem(link) : Buffer.from(base64.replace(/^data:[^,]+,/, ''), 'base64');
    if (buffer.length > TAMANHO_MAX_FOTO) throw new ErroDeUso('Foto grande demais (máximo 20 MB).');
    const id = await servicos.salvarFoto(buffer, ref);
    const i = await servicos.atualizar(ref, {}, { novasFotos: [id], capa: capa ? id : undefined });
    return resposta(`Foto ${id} adicionada ao imóvel ${i.ref}.`, { foto: id, fotos: i.fotos });
  }));

  mcp.registerTool('organizar_fotos', {
    title: 'Organizar fotos',
    description: 'Escolhe a foto de capa e/ou remove fotos de um imóvel. Use os códigos de foto que aparecem em ver_imovel.',
    inputSchema: {
      ref,
      capa: z.string().optional().describe('Código da foto que vira a capa'),
      remover: z.array(z.string()).optional().describe('Códigos das fotos para apagar'),
    },
    annotations: { destructiveHint: true },
  }, seguro(async ({ ref, capa, remover = [] }) => {
    const i = await servicos.atualizar(ref, {}, { remover, capa });
    return resposta(`Fotos do imóvel ${i.ref} organizadas.`, { fotos: i.fotos });
  }));

  mcp.registerTool('excluir_imovel', {
    title: 'Excluir imóvel',
    description: 'Apaga o imóvel e todas as fotos, sem volta. Confirme com o corretor antes. Para só tirar do site, prefira alterar_situacao.',
    inputSchema: { ref, confirmar: z.literal(true).describe('Precisa ser true, depois de o corretor confirmar') },
    annotations: { destructiveHint: true },
  }, seguro(async ({ ref }) => {
    const i = await servicos.excluir(ref);
    return resposta(`Imóvel ${i.ref} excluído.`, { ref: i.ref, titulo: i.titulo });
  }));

  mcp.registerTool('ver_perfil', {
    title: 'Ver perfil do corretor',
    description: 'Mostra os dados do corretor usados no site: nome, CRECI, WhatsApp, textos e perguntas frequentes.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, seguro(async () => resposta('Perfil do corretor.', await servicos.lerPerfil())));

  mcp.registerTool('atualizar_perfil', {
    title: 'Atualizar perfil do corretor',
    description: 'Altera os dados do corretor no site. Campos não enviados ficam como estão.',
    inputSchema: {
      nome: z.string().max(80).optional(),
      titulo: z.string().max(120).optional().describe('Frase abaixo do nome'),
      creci: z.string().max(40).optional(),
      whatsapp: z.string().max(30).optional().describe('Com DDD, ex.: +55 65 99999-0000'),
      email: z.string().max(120).optional(),
      instagram: z.string().max(60).optional(),
      cidade: z.string().max(80).optional(),
      bio: z.string().max(3000).optional().describe('Texto da seção Sobre'),
      faq: z.array(z.object({ pergunta: z.string(), resposta: z.string() })).max(20).optional(),
      google: z.object({ nota: z.string(), total: z.number(), link: z.string() }).optional(),
      escritorio: z.object({ nome: z.string(), endereco: z.string() }).optional()
        .describe('Escritório onde atende: nome como aparece no Google Maps e endereço. Aparece no site com mapa e botão "Como chegar".'),
      depoimentos: z.array(z.object({ nome: z.string(), local: z.string().optional(), texto: z.string() })).max(12).optional()
        .describe('Depoimentos de clientes (só com autorização deles). local = condomínio, opcional.'),
      videos: z.array(z.object({ link: z.string(), legenda: z.string().optional() })).max(8).optional()
        .describe('Depoimentos em vídeo: links do Reels do Instagram ou do YouTube, com legenda (ex.: "Fernanda e Sérgio, Belvedere I").'),
    },
    annotations: { idempotentHint: true },
  }, seguro(async (dados) => resposta('Perfil atualizado.', await servicos.atualizarPerfil(dados))));

  mcp.registerTool('listar_vendidos', {
    title: 'Listar negócios realizados',
    description: 'Mostra os imóveis vendidos exibidos como prova social (foto, local, mês e link do post).',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, seguro(async () => resposta('Negócios realizados.', { vendidos: await servicos.listarVendidos() })));

  mcp.registerTool('adicionar_vendido', {
    title: 'Adicionar negócio realizado',
    description: 'Adiciona um imóvel vendido à seção "Negócios realizados" do site. Não mostra valores. ' +
      'Não use fotos com crianças ou com o rosto de clientes sem autorização.',
    inputSchema: {
      foto: z.string().url().optional().describe('Link https direto da foto (ex.: og:image do post do Instagram)'),
      base64: z.string().max(28_000_000).optional().describe('Foto em base64, se não houver link'),
      local: z.string().max(80).describe('Condomínio ou bairro, ex.: "Belvedere II". Vazio se não souber.'),
      data: z.string().regex(/^\d{4}-\d{2}$/).describe('Mês da venda, formato AAAA-MM'),
      link: z.string().max(300).optional().describe('Link do post no Instagram'),
      tipo: z.string().max(40).optional().describe('Ex.: Casa, Apartamento'),
    },
  }, seguro(async ({ foto, base64, ...dados }) => {
    if (!foto === !base64) throw new ErroDeUso('Envie a foto por link ou por base64, apenas um dos dois.');
    const buffer = foto ? await baixarImagem(foto) : Buffer.from(base64.replace(/^data:[^,]+,/, ''), 'base64');
    const v = await servicos.adicionarVendido(dados, buffer);
    return resposta('Negócio realizado adicionado.', v);
  }));

  mcp.registerTool('destacar_vendido', {
    title: 'Destacar negócio realizado na página inicial',
    description: 'Liga ou desliga o destaque de um vendido. A página inicial mostra só os destacados (máximo 6); todos continuam em /vendidos.',
    inputSchema: { id: z.string().max(20), destaque: z.boolean() },
    annotations: { idempotentHint: true },
  }, seguro(async ({ id, destaque }) => resposta(destaque ? 'Destacado.' : 'Destaque removido.', await servicos.destacarVendido(id, destaque))));

  mcp.registerTool('remover_vendido', {
    title: 'Remover negócio realizado',
    inputSchema: { id: z.string().max(20) },
    annotations: { destructiveHint: true },
  }, seguro(async ({ id }) => resposta('Removido.', await servicos.removerVendido(id))));

  mcp.registerTool('listar_alertas', {
    title: 'Listar pedidos de alerta',
    description: 'Mostra os visitantes que pediram pelo site para ser avisados de novos imóveis (nome, WhatsApp e o que procuram).',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, seguro(async () => {
    const alertas = await servicos.listarAlertas();
    return resposta(`${alertas.length} pedido(s) de alerta.`, { alertas });
  }));

  return mcp;
}

// ---------- Rota HTTP no Fastify ----------
export default async function rotaMcp (app, { token, urlBase }) {
  const esperado = createHash('sha256').update(token).digest();
  const autorizado = (req) => {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
    return Boolean(m) && timingSafeEqual(createHash('sha256').update(m[1].trim()).digest(), esperado);
  };

  app.post('/mcp', { bodyLimit: 30 * 1024 * 1024 }, async (req, reply) => {
    if (!autorizado(req)) {
      return reply.code(401).header('WWW-Authenticate', 'Bearer').send({ jsonrpc: '2.0', error: { code: -32001, message: 'Não autorizado' }, id: null });
    }
    // Modo sem sessão: um servidor novo por pedido, simples e seguro para um site pequeno
    const servidor = criarServidorMcp(app.servicos, { urlBase });
    const transporte = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    reply.hijack();
    reply.raw.on('close', () => { transporte.close(); servidor.close(); });
    await servidor.connect(transporte);
    await transporte.handleRequest(req.raw, reply.raw, req.body);
  });

  const naoPermitido = async (req, reply) => reply.code(405).header('Allow', 'POST')
    .send({ jsonrpc: '2.0', error: { code: -32000, message: 'Use POST.' }, id: null });
  app.get('/mcp', naoPermitido);
  app.delete('/mcp', naoPermitido);
}
