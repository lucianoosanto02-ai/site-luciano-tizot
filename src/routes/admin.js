// Painel do corretor: entrar com senha, cadastrar imóveis, enviar fotos e editar o perfil.
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { TIPOS, STATUS, slug, publico, linkWhats, precoCurto } from '../util.js';

const DURACAO_SESSAO_MS = 1000 * 60 * 60 * 24 * 14; // 14 dias
const hash = (s) => createHash('sha256').update(String(s)).digest();

export default async function rotasAdmin (app) {
  const { servicos } = app;
  const sessoes = new Map(); // token -> validade
  const tentativas = new Map(); // ip -> { n, ate }

  function logado (req) {
    const bruto = req.cookies.sessao && req.unsignCookie(req.cookies.sessao);
    if (!bruto?.valid) return false;
    const validade = sessoes.get(bruto.value);
    if (!validade || validade < Date.now()) { sessoes.delete(bruto.value); return false; }
    return true;
  }

  app.addHook('preHandler', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Robots-Tag', 'noindex');
    if (req.routeOptions.url === '/painel/entrar') return;
    if (!logado(req)) return reply.redirect('/painel/entrar');
  });

  const irPara = (reply, caminho, msg) => reply.redirect(`${caminho}?msg=${encodeURIComponent(msg)}`);

  // ---------- Entrar e sair ----------
  app.get('/entrar', async (req, reply) => {
    if (logado(req)) return reply.redirect('/painel');
    return reply.view('admin/entrar.ejs', { perfil: req.perfil, erro: null });
  });

  app.post('/entrar', async (req, reply) => {
    const t = tentativas.get(req.ip);
    if (t && t.n >= 5 && t.ate > Date.now()) {
      return reply.code(429).view('admin/entrar.ejs', { perfil: req.perfil, erro: 'Muitas tentativas. Aguarde 10 minutos.' });
    }
    const ok = timingSafeEqual(hash(req.body?.senha ?? ''), hash(app.senhaAdmin));
    if (!ok) {
      tentativas.set(req.ip, { n: (t?.ate > Date.now() ? t.n : 0) + 1, ate: Date.now() + 10 * 60 * 1000 });
      return reply.code(401).view('admin/entrar.ejs', { perfil: req.perfil, erro: 'Senha incorreta.' });
    }
    tentativas.delete(req.ip);
    const token = randomBytes(32).toString('hex');
    sessoes.set(token, Date.now() + DURACAO_SESSAO_MS);
    reply.setCookie('sessao', token, {
      signed: true, httpOnly: true, sameSite: 'lax', path: '/',
      secure: req.protocol === 'https', maxAge: DURACAO_SESSAO_MS / 1000,
    });
    return reply.redirect('/painel');
  });

  app.post('/sair', async (req, reply) => {
    const bruto = req.cookies.sessao && req.unsignCookie(req.cookies.sessao);
    if (bruto?.valid) sessoes.delete(bruto.value);
    reply.clearCookie('sessao', { path: '/' });
    return reply.redirect('/');
  });

  // ---------- Imóveis ----------
  app.get('/', async (req, reply) => {
    const imoveis = await servicos.listar();
    return reply.view('admin/lista.ejs', {
      perfil: req.perfil, titulo: 'Painel', imoveis, STATUS, msg: req.query.msg,
      temExemplos: imoveis.some((i) => i.exemplo),
      mcpAtivo: Boolean(app.tokenMcp),
    });
  });

  async function condominios () {
    const lista = await servicos.listar();
    return [...new Set(lista.map((i) => i.condominio).filter(Boolean))].sort();
  }

  app.get('/novo', async (req, reply) =>
    reply.view('admin/form.ejs', { perfil: req.perfil, titulo: 'Novo imóvel', imovel: null, TIPOS, STATUS, condominios: await condominios() }));

  app.get('/editar/:ref', async (req, reply) => {
    const imovel = (await servicos.listar()).find((i) => i.ref === req.params.ref);
    if (!imovel) return reply.redirect('/painel');
    return reply.view('admin/form.ejs', { perfil: req.perfil, titulo: 'Editar imóvel', imovel, TIPOS, STATUS, condominios: await condominios() });
  });

  // Lê o formulário (texto + fotos); as fotos já são tratadas e salvas
  async function lerFormulario (req, prefixoFoto) {
    const campos = {};
    const fotos = [];
    const porCampo = {};
    for await (const parte of req.parts()) {
      if (parte.type === 'file') {
        const buffer = await parte.toBuffer();
        if (!parte.filename || !/^image\//.test(parte.mimetype) || !buffer.length) continue;
        const id = await servicos.salvarFoto(buffer, prefixoFoto);
        fotos.push(id);
        porCampo[parte.fieldname] = id;
      } else if (campos[parte.fieldname] !== undefined) {
        campos[parte.fieldname] = [].concat(campos[parte.fieldname], parte.value);
      } else {
        campos[parte.fieldname] = parte.value;
      }
    }
    return { campos, fotos, porCampo };
  }

  app.post('/salvar', async (req, reply) => {
    const { campos: c, fotos } = await lerFormulario(req, 'foto');
    // Caixas de seleção desmarcadas não são enviadas pelo navegador
    c.destaque = c.destaque === 'on';
    c.publicado = c.publicado === 'on';
    const imovel = c.ref
      ? await servicos.atualizar(c.ref, c, { novasFotos: fotos, remover: [].concat(c.removerFoto || []), capa: c.capa || undefined })
      : await servicos.criar(c, fotos);
    return irPara(reply, '/painel', `Imóvel ${imovel.ref} salvo.`);
  });

  app.post('/excluir/:ref', async (req, reply) => {
    await servicos.excluir(req.params.ref).catch(() => {});
    return irPara(reply, '/painel', 'Imóvel excluído.');
  });

  app.post('/apagar-exemplos', async (req, reply) => {
    await servicos.apagarExemplos();
    return irPara(reply, '/painel', 'Imóveis de exemplo apagados.');
  });

  // ---------- Alertas de novos imóveis ----------
  // Para cada pedido, mostra os imóveis publicados que combinam e um botão que abre o WhatsApp do cliente já com a mensagem.
  app.get('/alertas', async (req, reply) => {
    const [alertas, imoveis] = await Promise.all([servicos.listarAlertas(), servicos.listar()]);
    const nomeLocal = new Map(imoveis.flatMap((i) => [[slug(i.condominio), i.condominio], [slug(i.bairro), i.bairro]]).filter(([k]) => k));
    const site = `${req.protocol}://${req.host}`;
    const lista = alertas.slice().reverse().map((a) => {
      const combinam = imoveis.filter((i) => publico(i) &&
        (!a.tipo || i.tipo === a.tipo) &&
        (!a.local || slug(i.condominio) === a.local || slug(i.bairro) === a.local) &&
        (!a.precoMax || (i.preco > 0 && i.preco <= a.precoMax)) &&
        (!a.suites || i.suites >= a.suites));
      const novos = combinam.filter((i) => String(i.criadoEm) > a.criadoEm);
      const enviar = (novos.length ? novos : combinam).slice(0, 5);
      const msg = [`Olá, ${a.nome.split(' ')[0]}! Aqui é o ${req.perfil.nome?.split(' ')[0] || ''}. Você pediu para ser avisado de imóveis no seu perfil. Separei estes:`,
        ...enviar.map((i) => `• ${i.titulo} (${precoCurto(i.preco)}): ${site}/imoveis/${i.ref}`)].join('\n');
      return { ...a, localNome: nomeLocal.get(a.local) || a.local, combinam, novos, link: linkWhats(a.whatsapp.length <= 11 ? `55${a.whatsapp}` : a.whatsapp, enviar.length ? msg : '') };
    });
    return reply.view('admin/alertas.ejs', { perfil: req.perfil, titulo: 'Alertas', alertas: lista, msg: req.query.msg });
  });

  app.post('/alertas/excluir/:id', async (req, reply) => {
    await servicos.excluirAlerta(req.params.id);
    return irPara(reply, '/painel/alertas', 'Pedido removido.');
  });

  // ---------- Negócios realizados ----------
  app.get('/vendidos', async (req, reply) =>
    reply.view('admin/vendidos.ejs', { perfil: req.perfil, titulo: 'Vendidos', vendidos: await servicos.listarVendidos(), msg: req.query.msg }));

  app.post('/vendidos', async (req, reply) => {
    // A foto vem crua (sem passar por salvarFoto aqui) para o serviço gravar só se o resto estiver certo
    const campos = {};
    let buffer = null;
    for await (const parte of req.parts()) {
      if (parte.type === 'file') {
        const b = await parte.toBuffer();
        if (parte.filename && /^image\//.test(parte.mimetype) && b.length) buffer = b;
      } else campos[parte.fieldname] = parte.value;
    }
    if (!buffer) return irPara(reply, '/painel/vendidos', 'Escolha uma foto.');
    await servicos.adicionarVendido(campos, buffer);
    return irPara(reply, '/painel/vendidos', 'Vendido adicionado.');
  });

  app.post('/vendidos/destaque/:id', async (req, reply) => {
    try {
      const v = await servicos.destacarVendido(req.params.id, req.body?.destaque === '1');
      return irPara(reply, '/painel/vendidos', v.destaque ? 'Agora aparece na página inicial.' : 'Saiu da página inicial.');
    } catch (e) { return irPara(reply, '/painel/vendidos', e.message); }
  });

  app.post('/vendidos/excluir/:id', async (req, reply) => {
    await servicos.removerVendido(req.params.id).catch(() => {});
    return irPara(reply, '/painel/vendidos', 'Vendido removido.');
  });

  // ---------- Perfil do corretor ----------
  app.get('/perfil', async (req, reply) =>
    reply.view('admin/perfil.ejs', { perfil: req.perfil, titulo: 'Meus dados', msg: req.query.msg }));

  app.post('/perfil', async (req, reply) => {
    const { campos: c, porCampo } = await lerFormulario(req, 'perfil');
    const faq = String(c.faq ?? '').split(/\n\s*\n/).map((bloco) => {
      const [pergunta, ...resposta] = bloco.trim().split('\n');
      return { pergunta, resposta: resposta.join(' ') };
    });
    const depoimentos = String(c.depoimentos ?? '').split(/\n\s*\n/).map((bloco) => {
      const [cabeca = '', ...texto] = bloco.trim().split('\n');
      const [nome, ...local] = cabeca.split(' - ');
      return { nome: nome.trim(), local: local.join(' - ').trim(), texto: texto.join(' ').trim() };
    });
    // Uma linha por vídeo: link | legenda
    const videos = String(c.videos ?? '').split('\n').map((linha) => {
      const [link = '', ...legenda] = linha.split('|');
      return { link: link.trim(), legenda: legenda.join('|').trim() };
    }).filter((v) => v.link);
    await servicos.atualizarPerfil({
      ...c, faq, depoimentos, videos, google: { nota: c.googleNota, total: c.googleTotal, link: c.googleLink },
      escritorio: { nome: c.escritorioNome, endereco: c.escritorioEndereco },
    }, { novaFoto: porCampo.foto, novaCapa: porCampo.capa, removerCapa: c.removerCapa === 'on' });
    return irPara(reply, '/painel/perfil', 'Dados salvos.');
  });
}
