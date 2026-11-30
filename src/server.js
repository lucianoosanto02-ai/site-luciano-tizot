// Liga o site. Para rodar no seu computador:  npm start
import closeWithGrace from 'close-with-grace';

// Lê o arquivo .env, se existir (no computador). Na hospedagem, as variáveis vêm do painel dela.
try { process.loadEnvFile(); } catch {}
import { construirApp } from './app.js';

const senhaAdmin = process.env.SENHA_ADMIN || (process.env.NODE_ENV === 'production' ? null : 'demo123');
if (!process.env.SENHA_ADMIN && senhaAdmin) {
  console.warn('Aviso: usando a senha de teste "demo123" no painel. Defina SENHA_ADMIN antes de publicar.');
}

const app = await construirApp({
  pastaDados: process.env.PASTA_DADOS,
  senhaAdmin,
  segredoCookie: process.env.SEGREDO_COOKIE,
  tokenMcp: process.env.MCP_TOKEN || null,
  urlBase: process.env.URL_DO_SITE || '',
  logger: { level: process.env.LOG_LEVEL || 'info' },
});

closeWithGrace({ delay: 10_000 }, async ({ signal, err }) => {
  if (err) app.log.error(err, 'erro inesperado, desligando');
  else app.log.info(`${signal} recebido, desligando`);
  await app.close();
});

await app.listen({ port: Number(process.env.PORT) || 3000, host: process.env.HOST || (process.env.NODE_ENV === 'production' || process.env.PORT ? '0.0.0.0' : '127.0.0.1') });
