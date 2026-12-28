// Regras do negócio: tudo o que se pode fazer com imóveis, fotos e perfil.
// O painel e o servidor MCP usam estas mesmas funções, então se comportam igual.
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { unlink, readdir, access } from 'node:fs/promises';
import sharp from 'sharp';
import { apenasDigitos, proximaRef, slug, videoEmbed, TIPOS, STATUS } from './util.js';

export class ErroDeUso extends Error {
  constructor (mensagem) { super(mensagem); this.name = 'ErroDeUso'; this.statusCode = 400; }
}

const texto = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const numero = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
  return Number(apenasDigitos(v)) || 0;
};
// "1.800", "1.800,50", "R$ 950" -> reais (inteiro). Números do MCP passam direto.
const reaisInteiros = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
  const limpo = String(v ?? '').replace(/[^\d,.]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  return Math.round(Number.parseFloat(limpo)) || 0;
};
const booleano = (v) => v === true || v === 'on' || v === 'true' || v === 1 || v === '1';
const lista = (v) => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map((s) => texto(s, 200)).filter(Boolean).slice(0, 60);

// Converte dados vindos do painel ou do MCP para o formato salvo.
// Com parcial = true, só os campos enviados são considerados (para atualizar).
export function normalizar (d, { parcial = false } = {}) {
  const tem = (k) => !parcial || d[k] !== undefined;
  const r = {};
  if (tem('titulo')) r.titulo = texto(d.titulo, 120) || (parcial ? undefined : 'Imóvel sem título');
  if (tem('tipo')) r.tipo = TIPOS.includes(d.tipo) ? d.tipo : 'Casa';
  if (tem('status')) r.status = STATUS[d.status] ? d.status : 'disponivel';
  if (tem('condominio')) r.condominio = texto(d.condominio, 80);
  if (tem('bairro')) r.bairro = texto(d.bairro, 80);
  if (tem('cidade')) r.cidade = texto(d.cidade, 60) || 'Cuiabá';
  for (const k of ['preco', 'suites', 'quartos', 'banheiros', 'vagas', 'areaConstruida', 'areaTerreno']) {
    if (tem(k)) r[k] = numero(d[k]);
  }
  if (tem('descricao')) r.descricao = texto(d.descricao, 6000);
  if (tem('itens')) r.itens = lista(d.itens);
  if (tem('video')) r.video = texto(d.video, 300);
  if (tem('taxaCondominio')) r.taxaCondominio = reaisInteiros(d.taxaCondominio);
  if (tem('iptu')) r.iptu = reaisInteiros(d.iptu);
  if (tem('mapa')) r.mapa = texto(d.mapa, 160);
  if (tem('destaque')) r.destaque = booleano(d.destaque);
  if (tem('publicado')) r.publicado = parcial ? booleano(d.publicado) : d.publicado === undefined ? true : booleano(d.publicado);
  for (const k of Object.keys(r)) if (r[k] === undefined) delete r[k];
  return r;
}

export function criarServicos (store) {
  // Uma alteração por vez, para duas ações ao mesmo tempo não apagarem uma à outra.
  let fila = Promise.resolve();
  function alterar (fn) {
    const tarefa = fila.then(async () => {
      const imoveis = await store.listarImoveis();
      const resultado = await fn(imoveis);
      await store.salvarImoveis(imoveis);
      return resultado;
    });
    fila = tarefa.catch(() => {});
    return tarefa;
  }

  function achar (imoveis, ref) {
    const i = imoveis.find((x) => x.ref === String(ref).toUpperCase());
    if (!i) throw new ErroDeUso(`Imóvel ${ref} não encontrado.`);
    return i;
  }

  // ---------- Fotos ----------
  // Cada foto vira três versões leves em WebP: grande (2000px), média (1400px, celulares) e miniatura (900px).
  // O navegador escolhe a menor que fica nítida na tela do cliente (srcset), então a página abre rápido.
  const TAMANHOS = [
    { sufixo: '', lado: 2000, qualidade: 78 },
    { sufixo: '-m', lado: 1400, qualidade: 76 },
    { sufixo: '-p', lado: 900, qualidade: 72 },
  ];
  const gravarVersao = (img, id, { sufixo, lado, qualidade }) =>
    img.clone().resize({ width: lado, height: lado, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: qualidade, effort: 5, smartSubsample: true })
      .toFile(join(store.pastaFotos, `${id}${sufixo}.webp`));

  async function salvarFoto (buffer, prefixo = 'foto') {
    let base;
    try {
      base = sharp(buffer, { failOn: 'error' }).rotate();
      await base.metadata();
    } catch {
      throw new ErroDeUso('O arquivo enviado não é uma imagem válida.');
    }
    const id = `${slug(prefixo) || 'foto'}-${randomBytes(4).toString('hex')}`;
    try {
      for (const t of TAMANHOS) await gravarVersao(base, id, t);
    } catch {
      await apagarFoto(id);
      // Ex.: fotos HEIC do iPhone, que a hospedagem não sabe abrir
      throw new ErroDeUso('Não consegui abrir essa foto. Envie em JPG, PNG ou WebP (fotos HEIC do iPhone: exporte como JPG).');
    }
    return id;
  }

  async function apagarFoto (id) {
    if (!/^[a-z0-9-]+$/.test(id)) return;
    for (const t of TAMANHOS) await unlink(join(store.pastaFotos, `${id}${t.sufixo}.webp`)).catch(() => {});
  }

  // Fotos enviadas antes da versão média existir: cria a versão média que faltar
  async function completarTamanhos () {
    const arquivos = await readdir(store.pastaFotos).catch(() => []);
    for (const nome of arquivos) {
      if (!nome.endsWith('.webp') || /-(p|m)\.webp$/.test(nome)) continue;
      const id = nome.slice(0, -5);
      const existe = await access(join(store.pastaFotos, `${id}-m.webp`)).then(() => true, () => false);
      if (!existe) await gravarVersao(sharp(join(store.pastaFotos, nome)), id, TAMANHOS[1]).catch(() => {});
    }
  }

  return {
    salvarFoto,
    apagarFoto,
    completarTamanhos,

    async listar ({ status, tipo, texto: busca } = {}) {
      const q = slug(busca);
      return (await store.listarImoveis())
        .filter((i) => (!status || i.status === status) && (!tipo || i.tipo === tipo) &&
          (!q || slug(`${i.ref} ${i.titulo} ${i.condominio} ${i.bairro} ${i.cidade}`).includes(q)))
        .sort((a, b) => String(b.criadoEm).localeCompare(String(a.criadoEm)));
    },

    async obter (ref) { return achar(await store.listarImoveis(), ref); },

    criar (dados, fotos = []) {
      return alterar((imoveis) => {
        const imovel = { ref: proximaRef(imoveis), ...normalizar(dados), fotos: [...fotos], criadoEm: new Date().toISOString() };
        imoveis.push(imovel);
        return imovel;
      });
    },

    // remover: ids de fotos para apagar · capa: id da foto que vira a primeira
    atualizar (ref, dados, { novasFotos = [], remover = [], capa } = {}) {
      return alterar(async (imoveis) => {
        const imovel = achar(imoveis, ref);
        for (const id of remover) {
          if (imovel.fotos.includes(id)) await apagarFoto(id);
        }
        imovel.fotos = imovel.fotos.filter((f) => !remover.includes(f)).concat(novasFotos);
        Object.assign(imovel, normalizar(dados, { parcial: true }), { atualizadoEm: new Date().toISOString() });
        if (capa) {
          if (!imovel.fotos.includes(capa)) throw new ErroDeUso(`A foto ${capa} não pertence ao imóvel ${imovel.ref}.`);
          imovel.fotos = [capa, ...imovel.fotos.filter((f) => f !== capa)];
        }
        return imovel;
      });
    },

    excluir (ref) {
      return alterar(async (imoveis) => {
        const imovel = achar(imoveis, ref);
        for (const id of imovel.fotos) await apagarFoto(id);
        imoveis.splice(imoveis.indexOf(imovel), 1);
        return imovel;
      });
    },

    apagarExemplos () {
      return alterar(async (imoveis) => {
        const exemplos = imoveis.filter((i) => i.exemplo);
        for (const i of exemplos) for (const id of i.fotos) await apagarFoto(id);
        imoveis.splice(0, imoveis.length, ...imoveis.filter((i) => !i.exemplo));
        return exemplos.length;
      });
    },

    lerPerfil: () => store.lerPerfil(),

    // ---------- Alertas de novos imóveis ----------
    // Visitante deixa nome, WhatsApp e o que procura; o corretor vê no painel quais imóveis combinam.
    async criarAlerta (d) {
      const whatsapp = apenasDigitos(d.whatsapp);
      if (!texto(d.nome, 60) || whatsapp.length < 10 || whatsapp.length > 13) {
        throw new ErroDeUso('Informe seu nome e um WhatsApp com DDD.');
      }
      const alerta = {
        id: randomBytes(6).toString('hex'),
        nome: texto(d.nome, 60),
        whatsapp,
        tipo: TIPOS.includes(d.tipo) ? d.tipo : '',
        local: slug(d.local).slice(0, 80),
        precoMax: numero(d.precoMax),
        suites: Math.min(numero(d.suites), 10),
        criadoEm: new Date().toISOString(),
      };
      const lista = await store.listarAlertas();
      // Mesmo WhatsApp de novo: troca o pedido antigo pelo novo
      const restantes = lista.filter((a) => a.whatsapp !== whatsapp);
      if (restantes.length >= 1000) throw new ErroDeUso('Não foi possível registrar agora. Fale pelo WhatsApp.');
      restantes.push(alerta);
      await store.salvarAlertas(restantes);
      return alerta;
    },

    listarAlertas: () => store.listarAlertas(),

    // ---------- Negócios realizados (imóveis vendidos, prova social) ----------
    // Lista à parte dos imóveis à venda: só foto, local, mês e o link do post do Instagram. Sem valores.
    async listarVendidos () {
      return (await store.listarVendidos()).sort((a, b) => String(b.data).localeCompare(String(a.data)));
    },

    async adicionarVendido (d, buffer) {
      const data = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(d.data || '')) ? d.data : '';
      const link = texto(d.link, 300);
      if (link && !/^https:\/\//.test(link)) throw new ErroDeUso('Use um link https.');
      const lista = await store.listarVendidos();
      if (link && lista.some((v) => v.link === link)) throw new ErroDeUso('Esse post já está na lista de vendidos.');
      if (lista.length >= 200) throw new ErroDeUso('Limite de 200 vendidos atingido.');
      const foto = buffer ? await salvarFoto(buffer, 'vendido') : null;
      const vendido = { id: randomBytes(5).toString('hex'), foto, local: texto(d.local, 80), tipo: texto(d.tipo, 40), data, link, criadoEm: new Date().toISOString() };
      lista.push(vendido);
      await store.salvarVendidos(lista);
      return vendido;
    },

    // Destaque = aparece na página inicial (máximo 6)
    async destacarVendido (id, destaque) {
      const lista = await store.listarVendidos();
      const v = lista.find((x) => x.id === id);
      if (!v) throw new ErroDeUso('Vendido não encontrado.');
      if (destaque && !v.destaque && lista.filter((x) => x.destaque).length >= 6) {
        throw new ErroDeUso('A página inicial mostra no máximo 6 vendidos. Tire o destaque de outro antes.');
      }
      v.destaque = Boolean(destaque);
      await store.salvarVendidos(lista);
      return v;
    },

    async removerVendido (id) {
      const lista = await store.listarVendidos();
      const v = lista.find((x) => x.id === id);
      if (!v) throw new ErroDeUso('Vendido não encontrado.');
      if (v.foto) await apagarFoto(v.foto);
      await store.salvarVendidos(lista.filter((x) => x.id !== id));
      return v;
    },

    async excluirAlerta (id) {
      const lista = await store.listarAlertas();
      await store.salvarAlertas(lista.filter((a) => a.id !== id));
    },

    async atualizarPerfil (d, { novaFoto, novaCapa, removerCapa } = {}) {
      const atual = await store.lerPerfil();
      const tem = (k) => d[k] !== undefined;
      const novo = { ...atual, exemplo: false };
      for (const [k, max] of [['nome', 80], ['titulo', 120], ['creci', 40], ['whatsapp', 30], ['email', 120], ['cidade', 80], ['bio', 3000]]) {
        if (tem(k)) novo[k] = texto(d[k], max);
      }
      if (!novo.nome) novo.nome = atual.nome;
      if (tem('instagram')) novo.instagram = texto(d.instagram, 60).replace(/^@/, '');
      if (tem('google')) {
        novo.google = { nota: texto(d.google?.nota, 4), total: numero(d.google?.total), link: texto(d.google?.link, 300) };
      }
      if (tem('escritorio')) {
        novo.escritorio = { nome: texto(d.escritorio?.nome, 100), endereco: texto(d.escritorio?.endereco, 200) };
      }
      if (tem('depoimentos')) {
        novo.depoimentos = (d.depoimentos || []).map((x) => ({ nome: texto(x.nome, 60), local: texto(x.local, 80), texto: texto(x.texto, 800) }))
          .filter((x) => x.nome && x.texto).slice(0, 12);
      }
      if (tem('videos')) {
        novo.videos = (d.videos || []).map((v) => ({ link: texto(v.link, 300), legenda: texto(v.legenda, 120) }))
          .filter((v) => videoEmbed(v.link)).slice(0, 8);
      }
      if (tem('faq')) {
        novo.faq = (d.faq || []).map((f) => ({ pergunta: texto(f.pergunta, 200), resposta: texto(f.resposta, 1500) }))
          .filter((f) => f.pergunta && f.resposta).slice(0, 20);
      }
      if (novaFoto) {
        if (atual.foto) await apagarFoto(atual.foto);
        novo.foto = novaFoto;
      }
      if (novaCapa || removerCapa) {
        if (atual.capa && atual.capa !== novo.foto) await apagarFoto(atual.capa);
        novo.capa = novaCapa || null;
      }
      await store.salvarPerfil(novo);
      return novo;
    },
  };
}
