// Guarda os dados do site em arquivos JSON simples dentro da pasta de dados.
// - imoveis.json: lista de imóveis
// - perfil.json: dados do corretor (nome, WhatsApp, CRECI, textos)
// - alertas.json: pedidos de aviso de novos imóveis (nome, WhatsApp, o que procura)
// - vendidos.json: negócios realizados (foto, local, mês, link do post) para a prova social
// - fotos/: fotos enviadas pelo painel
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export function criarStore (pastaDados) {
  const arqImoveis = join(pastaDados, 'imoveis.json');
  const arqPerfil = join(pastaDados, 'perfil.json');
  const arqAlertas = join(pastaDados, 'alertas.json');
  const arqVendidos = join(pastaDados, 'vendidos.json');
  const pastaFotos = join(pastaDados, 'fotos');

  async function ler (arquivo, padrao) {
    try {
      return JSON.parse(await readFile(arquivo, 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return padrao;
      throw err;
    }
  }

  // Grava primeiro num arquivo temporário e depois troca, para nunca corromper os dados.
  let fila = Promise.resolve();
  function gravar (arquivo, dados) {
    fila = fila.then(async () => {
      const tmp = `${arquivo}.${process.pid}.tmp`;
      await writeFile(tmp, JSON.stringify(dados, null, 2));
      await rename(tmp, arquivo);
    });
    return fila;
  }

  return {
    pastaFotos,
    async iniciar () { await mkdir(pastaFotos, { recursive: true }); },
    listarImoveis: () => ler(arqImoveis, []),
    salvarImoveis: (lista) => gravar(arqImoveis, lista),
    lerPerfil: () => ler(arqPerfil, {}),
    salvarPerfil: (perfil) => gravar(arqPerfil, perfil),
    listarAlertas: () => ler(arqAlertas, []),
    salvarAlertas: (lista) => gravar(arqAlertas, lista),
    listarVendidos: () => ler(arqVendidos, []),
    salvarVendidos: (lista) => gravar(arqVendidos, lista),
  };
}
