// MCP pelo computador (stdio): para conectar o Claude Desktop direto à pasta de dados,
// sem passar pela internet. Uso:  node src/mcp-local.js   (PASTA_DADOS opcional)
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarStore } from './store.js';
import { criarServicos } from './servicos.js';
import { criarServidorMcp } from './mcp.js';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const store = criarStore(process.env.PASTA_DADOS || join(raiz, 'data'));
await store.iniciar();
const servidor = criarServidorMcp(criarServicos(store), { urlBase: process.env.URL_DO_SITE || '' });
await servidor.connect(new StdioServerTransport());
