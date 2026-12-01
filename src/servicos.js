// Regras do negócio: tudo o que se pode fazer com imóveis, fotos e perfil.
// O painel e o servidor MCP usam estas mesmas funções, então se comportam igual.
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { unlink, readdir, readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { apenasDigitos, proximaRef, slug, TIPOS, STATUS } from './util.js';

export class ErroDeUso extends Error {
  constructor (mensagem) { super(mensagem); this.name = 'ErroDeUso'; this.statusCode = 400; }
}

const texto = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const numero = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
  return Number(apenasDigitos(v)) || 0;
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
  // Cada foto vira três versões em WebP de alta qualidade: grande (2560px), média (1600px, celulares)
  // e miniatura (1000px, cards). O navegador escolhe a menor que fica nítida na tela (srcset).
  // Guardamos também uma cópia quase sem perda do arquivo enviado (-o), para poder refazer as
  // versões no futuro sem perder qualidade.
  const TAMANHOS = [
    { sufixo: '', lado: 2560, qualidade: 90 },
    { sufixo: '-m', lado: 1600, qualidade: 86 },
    { sufixo: '-p', lado: 1000, qualidade: 84 },
  ];
  const ORIGINAL = { sufixo: '-o', lado: 4032, qualidade: 95 };
  const VERSAO_FOTOS = '3';
  const gravarVersao = (img, id, { sufixo, lado, qualidade }) =>
    img.clone().resize({ width: lado, height: lado, fit: 'inside', withoutEnlargement: true, kernel: 'lanczos3' })
      .sharpen(sufixo === '-o' ? undefined : { sigma: 0.5, m1: 0.4, m2: 1.2 })
      .webp({ quality: qualidade, effort: 5, smartSubsample: true, preset: 'photo' })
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
      await gravarVersao(base, id, ORIGINAL);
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
    for (const t of [...TAMANHOS, ORIGINAL]) await unlink(join(store.pastaFotos, `${id}${t.sufixo}.webp`)).catch(() => {});
  }

  // Fotos enviadas antes desta versão: refaz a média e a miniatura com a qualidade nova,
  // a partir da melhor cópia que existir (original guardado, senão a versão grande).
  async function completarTamanhos () {
    const marca = join(store.pastaFotos, '.versao-fotos');
    const atual = await readFile(marca, 'utf8').catch(() => '');
    if (atual.trim() === VERSAO_FOTOS) return;
    const arquivos = await readdir(store.pastaFotos).catch(() => []);
    for (const nome of arquivos) {
      if (!nome.endsWith('.webp') || /-(p|m|o)\.webp$/.test(nome)) continue;
      const id = nome.slice(0, -5);
      const temOriginal = arquivos.includes(`${id}-o.webp`);
      const fonte = sharp(join(store.pastaFotos, temOriginal ? `${id}-o.webp` : nome));
      for (const t of TAMANHOS.slice(temOriginal ? 0 : 1)) await gravarVersao(fonte, id, t).catch(() => {});
    }
    await writeFile(marca, VERSAO_FOTOS);
  }

  // Troca fotos já publicadas por versões melhores do mesmo arquivo (ex.: o original do celular).
  // Pasta: <pasta>/<REF>/*.jpg. Cada arquivo substitui a foto do imóvel que for visivelmente a
  // mesma imagem (comparando miniaturas); se nenhuma for parecida, nada muda. O nome (id) não muda.
  const assinatura = async (entrada) => sharp(entrada).rotate().resize(16, 16, { fit: 'fill' })
    .greyscale().raw().toBuffer();
  const distancia = (a, b) => { let s = 0; for (let k = 0; k < a.length; k++) s += (a[k] - b[k]) ** 2; return s / a.length; };
  async function trocarPorOriginais (pasta) {
    const refs = await readdir(pasta).catch(() => []);
    const trocadas = [];
    for (const ref of refs) {
      const arquivos = (await readdir(join(pasta, ref)).catch(() => [])).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
      if (!arquivos.length) continue;
      const marca = join(store.pastaFotos, `.originais-${slug(ref)}-${arquivos.length}`);
      if (await readFile(marca, 'utf8').then(() => true, () => false)) continue;
      const imovel = (await store.listarImoveis()).find((i) => i.ref === ref.toUpperCase());
      if (!imovel) continue;
      const atuais = [];
      for (const id of imovel.fotos) {
        const sig = await assinatura(join(store.pastaFotos, `${id}.webp`)).catch(() => null);
        if (sig) atuais.push({ id, sig });
      }
      for (const nome of arquivos) {
        const buffer = await readFile(join(pasta, ref, nome));
        const sig = await assinatura(buffer).catch(() => null);
        if (!sig) continue;
        const melhor = atuais.map((f) => ({ ...f, d: distancia(sig, f.sig) })).sort((x, y) => x.d - y.d)[0];
        if (!melhor || melhor.d > 120 || trocadas.includes(melhor.id)) continue; // não é a mesma foto
        const base = sharp(buffer).rotate();
        await gravarVersao(base, melhor.id, ORIGINAL);
        for (const t of TAMANHOS) await gravarVersao(base, melhor.id, t);
        trocadas.push(melhor.id);
      }
      await writeFile(marca, `${trocadas.length}`);
    }
    return trocadas;
  }

  return {
    salvarFoto,
    trocarPorOriginais,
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
