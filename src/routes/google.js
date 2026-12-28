// robots.txt e sitemap.xml: ajudam o Google a encontrar todas as páginas.
import { slug, publico, MAPAS, SIGILO, mapaCondominio } from '../util.js';

const xml = (s) => String(s).replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

export default async function rotasGoogle (app) {
  app.get('/robots.txt', async (req, reply) => {
    const { siteUrl } = reply.locals;
    return reply.type('text/plain; charset=utf-8')
      .send(`User-agent: *\nDisallow: /painel\nDisallow: /mcp\n\nSitemap: ${siteUrl}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', async (req, reply) => {
    const { siteUrl } = reply.locals;
    const imoveis = (await app.store.listarImoveis()).filter(publico);
    // Um endereço por condomínio, mesmo que o nome esteja escrito de jeitos diferentes
    const condominios = new Set(MAPAS.map((m) => slug(m.nome)));
    for (const i of imoveis) {
      const nome = mapaCondominio(i.condominio)?.nome || i.condominio || i.bairro;
      if (slug(nome)) condominios.add(slug(nome));
    }
    const paginas = ['/', '/imoveis', '/mapas', SIGILO.caminho];
    if ((await app.servicos.listarVendidos()).length) paginas.push('/vendidos');

    const urls = [
      ...paginas.map((caminho) => ({ caminho })),
      ...[...condominios].sort().map((c) => ({ caminho: `/condominios/${c}` })),
      ...imoveis.map((i) => ({ caminho: `/imoveis/${i.ref}`, data: i.atualizadoEm || i.criadoEm })),
    ];
    const itens = urls.map(({ caminho, data }) =>
      `  <url><loc>${xml(siteUrl + caminho)}</loc>${data ? `<lastmod>${xml(data)}</lastmod>` : ''}</url>`);
    return reply.type('application/xml; charset=utf-8').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${itens.join('\n')}\n</urlset>\n`);
  });
}
