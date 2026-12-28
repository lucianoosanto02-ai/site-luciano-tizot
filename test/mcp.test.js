import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { construirApp } from '../src/app.js';

const TOKEN = 'token-de-teste-com-mais-de-24-caracteres';

async function montar (t) {
  const pasta = await mkdtemp(join(tmpdir(), 'mcp-'));
  await writeFile(join(pasta, 'perfil.json'), JSON.stringify({ nome: 'Luciano Tizot', whatsapp: '+55 65 99999-0000' }));
  const app = await construirApp({ pastaDados: pasta, senhaAdmin: 'x', tokenMcp: TOKEN, urlBase: 'https://exemplo.com.br' });
  const endereco = await app.listen({ port: 0, host: '127.0.0.1' });
  t.after(async () => { await app.close(); await rm(pasta, { recursive: true, force: true }); });
  return { app, endereco };
}

async function conectar (t, endereco, token = TOKEN) {
  const cliente = new Client({ name: 'teste', version: '1.0.0' });
  const transporte = new StreamableHTTPClientTransport(new URL(`${endereco}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await cliente.connect(transporte);
  t.after(() => cliente.close());
  return cliente;
}

test('MCP recusa quem não tem o token', async (t) => {
  const { endereco } = await montar(t);
  const r = await fetch(`${endereco}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 401);
  await assert.rejects(conectar(t, endereco, 'errado'));
});

test('MCP fica desligado sem MCP_TOKEN', async (t) => {
  const app = await construirApp({ pastaDados: await mkdtemp(join(tmpdir(), 'mcp-')), senhaAdmin: 'x' });
  t.after(() => app.close());
  assert.equal((await app.inject({ method: 'POST', url: '/mcp', payload: {} })).statusCode, 404);
});

test('MCP cadastra, edita, adiciona foto, vende e exclui', async (t) => {
  const { app, endereco } = await montar(t);
  const c = await conectar(t, endereco);

  const { tools } = await c.listTools();
  const nomes = tools.map((x) => x.name).sort();
  assert.deepEqual(nomes, ['adicionar_foto', 'alterar_situacao', 'atualizar_imovel', 'cadastrar_imovel', 'excluir_imovel',
    'listar_alertas', 'listar_imoveis', 'listar_vendidos', 'adicionar_vendido', 'destacar_vendido', 'remover_vendido', 'organizar_fotos', 'atualizar_perfil', 'ver_imovel', 'ver_perfil'].sort());

  const criado = await c.callTool({ name: 'cadastrar_imovel', arguments: {
    titulo: 'Casa no Florais', tipo: 'Casa', preco: 4900000, condominio: 'Florais Itália', suites: 4, itens: ['Piscina'],
  } });
  assert.equal(criado.isError, undefined);
  assert.equal(criado.structuredContent.ref, 'LT-1001');
  assert.equal(criado.structuredContent.link, 'https://exemplo.com.br/imoveis/LT-1001');
  assert.match((await app.inject('/imoveis')).body, /Casa no Florais/);

  const atualizado = await c.callTool({ name: 'atualizar_imovel', arguments: { ref: 'LT-1001', preco: 4750000 } });
  assert.equal(atualizado.structuredContent.preco, 4750000);
  assert.equal(atualizado.structuredContent.suites, 4, 'campos não enviados continuam iguais');

  const png = (await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#333' } }).png().toBuffer()).toString('base64');
  const foto = await c.callTool({ name: 'adicionar_foto', arguments: { ref: 'LT-1001', base64: png, capa: true } });
  assert.equal(foto.structuredContent.fotos.length, 1);
  assert.equal((await app.inject(`/fotos/${foto.structuredContent.foto}-p.webp`)).statusCode, 200);

  const linkLocal = await c.callTool({ name: 'adicionar_foto', arguments: { ref: 'LT-1001', link: 'https://127.0.0.1/x.jpg' } });
  assert.equal(linkLocal.isError, true, 'não baixa de endereços internos');

  await c.callTool({ name: 'alterar_situacao', arguments: { ref: 'LT-1001', status: 'vendido' } });
  assert.doesNotMatch((await app.inject('/imoveis')).body, /Casa no Florais/);

  const lista = await c.callTool({ name: 'listar_imoveis', arguments: { status: 'vendido' } });
  assert.equal(lista.structuredContent.imoveis.length, 1);

  const inexistente = await c.callTool({ name: 'ver_imovel', arguments: { ref: 'LT-9999' } });
  assert.equal(inexistente.isError, true);

  const excluido = await c.callTool({ name: 'excluir_imovel', arguments: { ref: 'LT-1001', confirmar: true } });
  assert.equal(excluido.isError, undefined);
  assert.equal((await app.servicos.listar()).length, 0);
});

test('MCP atualiza o perfil do corretor', async (t) => {
  const { app, endereco } = await montar(t);
  const c = await conectar(t, endereco);
  await c.callTool({ name: 'atualizar_perfil', arguments: { whatsapp: '+55 65 98888-7777', creci: 'CRECI-MT 12345-F' } });
  const perfil = await app.servicos.lerPerfil();
  assert.equal(perfil.whatsapp, '+55 65 98888-7777');
  assert.equal(perfil.nome, 'Luciano Tizot');
  assert.equal(perfil.exemplo, false);
});
