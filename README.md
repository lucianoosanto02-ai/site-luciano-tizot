# Site Luciano Tizot

Site de imóveis de alto padrão em Node.js (Fastify + EJS), com painel do corretor e servidor MCP
para o Claude cuidar dos imóveis.

## Como está organizado

```
src/
  server.js       liga o site (npm start)
  app.js          monta o site: páginas, painel e MCP
  servicos.js     regras dos imóveis, fotos e perfil (usado pelo painel e pelo MCP)
  store.js        guarda os dados em arquivos JSON
  mcp.js          servidor MCP pela internet (POST /mcp)
  mcp-local.js    servidor MCP pelo computador (stdio)
  routes/         páginas públicas e painel
views/            páginas (EJS)
public/           visual (CSS), scripts e ícones
scripts/          gerador dos exemplos
test/             testes automáticos (npm test)
data/             imóveis, perfil e fotos (criada sozinha, fora do Git)
```

## Rodar no computador

1. Instale o Node.js 22 ou mais novo.
2. Nesta pasta: `npm install`
3. Exemplos (opcional): `npm run exemplos`
4. Ligue: `npm start` e abra http://localhost:3000
5. Painel: http://localhost:3000/painel (senha de teste `demo123`)

## Configuração

Copie `.env.example` para `.env` e preencha, ou defina as variáveis na hospedagem:

| Variável | Para que serve |
|---|---|
| `SENHA_ADMIN` | Senha do painel. Obrigatória em produção. |
| `SEGREDO_COOKIE` | Texto longo e aleatório que protege o login. |
| `MCP_TOKEN` | Liga o MCP em `/mcp`. Mínimo 24 caracteres. Sem ele, o MCP fica desligado. |
| `URL_DO_SITE` | Endereço público, ex.: `https://lucianotizot.com.br` (usado nos links que o MCP devolve). |
| `PASTA_DADOS` | Onde ficam imóveis, perfil e fotos. Em produção, um disco permanente. |
| `PORT` | Porta (padrão 3000). |

Para gerar um token: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

## MCP: deixar o Claude cuidar dos imóveis

Ferramentas disponíveis:

| Ferramenta | O que faz |
|---|---|
| `listar_imoveis` | Lista imóveis, com filtro por situação, tipo ou texto |
| `ver_imovel` | Mostra todos os dados de um imóvel |
| `cadastrar_imovel` | Cria um imóvel e devolve o código (LT-1001...) |
| `atualizar_imovel` | Muda só os campos informados |
| `alterar_situacao` | Disponível, reservado ou vendido (vendido sai do site) |
| `adicionar_foto` | Adiciona foto por link https ou base64, já otimizada |
| `organizar_fotos` | Escolhe a capa e remove fotos |
| `excluir_imovel` | Apaga de vez (pede `confirmar: true`) |
| `ver_perfil` / `atualizar_perfil` | Dados do corretor: WhatsApp, CRECI, textos, perguntas |

**Pela internet** (site publicado): conector MCP remoto no endereço `https://SEU-SITE/mcp`,
com o cabeçalho `Authorization: Bearer SEU_MCP_TOKEN`.

**Pelo computador** (Claude Desktop, mesma pasta de dados), em `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "site-luciano": {
      "command": "node",
      "args": ["/caminho/para/site-luciano/src/mcp-local.js"],
      "env": { "PASTA_DADOS": "/caminho/para/site-luciano/data" }
    }
  }
}
```

## Testes

`npm test` (site, painel e MCP)
