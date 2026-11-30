// Painel do corretor: entrar com senha, cadastrar imóveis, enviar fotos e editar o perfil.
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { TIPOS, STATUS } from '../util.js';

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

  // ---------- Perfil do corretor ----------
  app.get('/perfil', async (req, reply) =>
    reply.view('admin/perfil.ejs', { perfil: req.perfil, titulo: 'Meus dados', msg: req.query.msg }));

  app.post('/perfil', async (req, reply) => {
    const { campos: c, porCampo } = await lerFormulario(req, 'perfil');
    const faq = String(c.faq ?? '').split(/\n\s*\n/).map((bloco) => {
      const [pergunta, ...resposta] = bloco.trim().split('\n');
      return { pergunta, resposta: resposta.join(' ') };
    });
    await servicos.atualizarPerfil({
      ...c, faq, google: { nota: c.googleNota, total: c.googleTotal, link: c.googleLink },
    }, { novaFoto: porCampo.foto, novaCapa: porCampo.capa, removerCapa: c.removerCapa === 'on' });
    return irPara(reply, '/painel/perfil', 'Dados salvos.');
  });
}
