// Monta o site (servidor Fastify). Separado do server.js para poder ser testado.
import Fastify from 'fastify';
import fastifyView from '@fastify/view';
import fastifyStatic from '@fastify/static';
import fastifyFormbody from '@fastify/formbody';
import fastifyMultipart from '@fastify/multipart';
import fastifyCookie from '@fastify/cookie';
import ejs from 'ejs';
import { join, dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

import { criarStore } from './store.js';
import { criarServicos } from './servicos.js';
import rotaMcp from './mcp.js';
import * as util from './util.js';
import rotasPublicas, { rotasExtras } from './routes/public.js';
import rotasGoogle from './routes/google.js';
import rotasAdmin from './routes/admin.js';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function construirApp ({
  pastaDados = join(raiz, 'data'),
  senhaAdmin,
  segredoCookie = randomBytes(32).toString('hex'),
  logger = false,
  tokenMcp = null,
  urlBase = '',
} = {}) {
  if (!senhaAdmin) throw new Error('Defina a senha do painel (variável SENHA_ADMIN).');
  if (tokenMcp && tokenMcp.length < 24) throw new Error('MCP_TOKEN precisa ter pelo menos 24 caracteres.');

  const app = Fastify({ logger, trustProxy: true, bodyLimit: 1024 * 1024 });
  // Caminho relativo (ex.: ./data) é sempre a partir da pasta do site, não de onde a hospedagem liga o Node
  const store = criarStore(isAbsolute(pastaDados) ? pastaDados : resolve(raiz, pastaDados));
  await store.iniciar();

  app.decorate('store', store);
  app.decorate('senhaAdmin', senhaAdmin);
  app.decorate('servicos', criarServicos(store));
  // Em segundo plano, sem atrasar a abertura do site
  app.servicos.completarTamanhos().catch((err) => app.log.warn(err, 'não consegui completar os tamanhos das fotos'));
  app.decorate('tokenMcp', tokenMcp);
  // Endereço público do site, para links completos (prévia do WhatsApp, botão de compartilhar)
  app.addHook('preHandler', async (req, reply) => {
    reply.locals = { ...reply.locals, siteUrl: urlBase.replace(/\/$/, '') || `${req.protocol}://${req.host}` };
  });

  // www.endereço vai para o endereço principal, para o Google não ver dois sites iguais
  const principal = /^https?:\/\//.test(urlBase) ? new URL(urlBase) : null;
  if (principal && !principal.hostname.startsWith('www.')) {
    app.addHook('onRequest', async (req, reply) => {
      if (req.hostname === `www.${principal.hostname}` && ['GET', 'HEAD'].includes(req.method)) {
        return reply.redirect(principal.origin + req.url, 301);
      }
    });
  }

  await app.register(fastifyCookie, { secret: segredoCookie });
  await app.register(fastifyFormbody);
  await app.register(fastifyMultipart, { limits: { fileSize: 25 * 1024 * 1024, files: 40 } });
  await app.register(fastifyView, {
    engine: { ejs },
    root: join(raiz, 'views'),
    defaultContext: { ...util },
  });
  await app.register(fastifyStatic, { root: join(raiz, 'public'), prefix: '/static/', maxAge: '7d' });
  await app.register(fastifyStatic, {
    root: store.pastaFotos, prefix: '/fotos/', decorateReply: false, maxAge: '30d', immutable: true,
  });

  // Cabeçalhos básicos de segurança
  app.addHook('onSend', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('X-Frame-Options', 'SAMEORIGIN');
  });

  // Todas as páginas recebem os dados do corretor
  app.decorateRequest('perfil', null);
  app.addHook('preHandler', async (req) => { req.perfil = await store.lerPerfil(); });

  app.get('/saude', async () => ({ ok: true }));

  await app.register(rotasPublicas);
  await app.register(rotasExtras);
  await app.register(rotasGoogle);
  await app.register(rotasAdmin, { prefix: '/painel' });
  if (tokenMcp) await app.register(rotaMcp, { token: tokenMcp, urlBase: urlBase.replace(/\/$/, '') });

  app.setNotFoundHandler(async (req, reply) => {
    const perfil = req.perfil ?? await store.lerPerfil();
    return reply.code(404).view('404.ejs', { perfil, titulo: 'Página não encontrada' });
  });

  app.setErrorHandler(async (err, req, reply) => {
    const codigo = err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
    if (codigo >= 500) req.log.error(err);
    const msg = err.name === 'ErroDeUso' ? err.message : codigo === 413 ? 'Arquivo grande demais.' : 'Algo deu errado. Tente novamente.';
    return reply.code(codigo).type('text/plain; charset=utf-8').send(msg);
  });

  return app;
}
