// Regras do negócio: tudo o que se pode fazer com imóveis, fotos e perfil.
// O painel e o servidor MCP usam estas mesmas funções, então se comportam igual.
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { unlink } from 'node:fs/promises';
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
  // Cada foto vira duas versões leves: grande (2000px) e miniatura (900px)
  async function salvarFoto (buffer, prefixo = 'foto') {
    let base;
    try {
      base = sharp(buffer, { failOn: 'error' }).rotate();
      await base.metadata();
    } catch {
      throw new ErroDeUso('O arquivo enviado não é uma imagem válida.');
    }
    const id = `${slug(prefixo) || 'foto'}-${randomBytes(4).toString('hex')}`;
    await base.clone().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 }).toFile(join(store.pastaFotos, `${id}.webp`));
    await base.clone().resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 74 }).toFile(join(store.pastaFotos, `${id}-p.webp`));
    return id;
  }

  async function apagarFoto (id) {
    if (!/^[a-z0-9-]+$/.test(id)) return;
    for (const f of [`${id}.webp`, `${id}-p.webp`]) await unlink(join(store.pastaFotos, f)).catch(() => {});
  }

  return {
    salvarFoto,
    apagarFoto,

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
