// Pequenas funções de apoio usadas nas páginas.

export const TIPOS = ['Casa', 'Apartamento', 'Terreno'];
export const STATUS = { disponivel: 'Disponível', reservado: 'Reservado', vendido: 'Vendido' };

export function slug (texto) {
  return String(texto || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
    .slice(0, 80);
}

export const apenasDigitos = (s) => String(s ?? '').replace(/\D/g, '');

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
// Preço 0 (ou vazio) aparece como "Sob consulta"
export const formatarPreco = (v) => (Number(v) > 0 ? reais.format(Number(v)) : 'Sob consulta');

// "R$ 4,9 mi" para os cartões
export function precoCurto (v) {
  const n = Number(v) || 0;
  if (n <= 0) return 'Sob consulta';
  if (n >= 1_000_000) return `R$ ${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} mi`;
  if (n >= 1_000) return `R$ ${Math.round(n / 1_000).toLocaleString('pt-BR')} mil`;
  return formatarPreco(n);
}

export const formatarArea = (m2) => `${Number(m2).toLocaleString('pt-BR')} m²`;

export function linkWhats (numero, texto) {
  const n = apenasDigitos(numero);
  return `https://wa.me/${n}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}

// Aceita links do YouTube (watch, youtu.be, shorts) e do Instagram (reel ou post) e devolve
// { url, vertical } para incorporar na página. Reels do Instagram são verticais.
export function videoEmbed (url) {
  if (!url) return null;
  const yt = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([\w-]{11})/);
  if (yt) return { url: `https://www.youtube-nocookie.com/embed/${yt[1]}`, vertical: /shorts\//.test(url) };
  const ig = String(url).match(/instagram\.com\/(?:[\w.]+\/)?(reel|reels|p|tv)\/([\w-]{5,40})/);
  if (ig) return { url: `https://www.instagram.com/${ig[1] === 'p' ? 'p' : 'reel'}/${ig[2]}/embed`, vertical: true };
  return null;
}

// Mapa da região (Google Maps sem chave). Mostra o condomínio ou bairro, nunca o endereço exato da casa,
// a não ser que o corretor escreva outro local no campo "mapa". "ocultar" tira o mapa da página.
export function mapaEmbed (i) {
  const manual = String(i.mapa || '').trim();
  if (/^(ocultar|nao|não|-)$/i.test(manual)) return null;
  const local = manual || [i.condominio && `Condomínio ${i.condominio}`, i.bairro, i.cidade, 'MT'].filter(Boolean).join(', ');
  if (!i.condominio && !i.bairro && !manual) return null;
  return `https://maps.google.com/maps?q=${encodeURIComponent(local)}&z=14&output=embed`;
}

// Nome da área de imóveis vendidos com sigilo (off-market)
export const SIGILO = { nome: 'Seleção Privada', caminho: '/selecao-privada' };

export function plural (n, um, varios) { return `${n} ${Number(n) === 1 ? um : varios}`; }

// Próximo código de referência: LT-1001, LT-1002...
export function proximaRef (imoveis) {
  const max = imoveis.reduce((m, i) => Math.max(m, Number(String(i.ref).replace(/\D/g, '')) || 1000), 1000);
  return `LT-${max + 1}`;
}

export const publico = (i) => i.status !== 'vendido' && i.publicado !== false;

// Lista de tamanhos da foto para o navegador escolher (srcset)
export const fotoSrcset = (id) => `/fotos/${id}-p.webp 900w, /fotos/${id}-m.webp 1400w, /fotos/${id}.webp 2000w`;

// Valores mensais/anuais pequenos (condomínio, IPTU) com centavos quando houver
export const formatarValor = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0).replace(',00', '');

export const ORDENS = {
  '': 'Destaques',
  recentes: 'Mais recentes',
  'menor-preco': 'Menor preço',
  'maior-preco': 'Maior preço',
  'maior-area': 'Maior área',
};

// "2026-12" -> "dez. 2026"
const MESES = ['jan.', 'fev.', 'mar.', 'abr.', 'mai.', 'jun.', 'jul.', 'ago.', 'set.', 'out.', 'nov.', 'dez.'];
export function mesAno (aaaamm) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(aaaamm || ''));
  return m ? `${MESES[Number(m[2]) - 1]} ${m[1]}` : '';
}

// Mapas de implantação oficiais dos condomínios (loteadora Ginco), em public/img/mapas/<arquivo>.webp.
// "nomes" são as formas como o corretor escreve o condomínio no cadastro.
export const MAPAS = [
  { arquivo: 'belvedere', nome: 'Belvedere', nomes: ['belvedere', 'belvedere-i', 'belvedere-1'] },
  { arquivo: 'belvedere-ii', nome: 'Belvedere II', nomes: ['belvedere-ii', 'belvedere-2'] },
  { arquivo: 'florais-chapada', nome: 'Florais Chapada', nomes: ['florais-chapada', 'florais-da-chapada'] },
  { arquivo: 'florais-cuiaba', nome: 'Florais Cuiabá', nomes: ['florais-cuiaba'] },
  { arquivo: 'florais-da-mata', nome: 'Florais da Mata', nomes: ['florais-da-mata'] },
  { arquivo: 'florais-do-parque', nome: 'Florais do Parque', nomes: ['florais-do-parque'] },
  { arquivo: 'florais-dos-lagos', nome: 'Florais dos Lagos', nomes: ['florais-dos-lagos'] },
  { arquivo: 'florais-do-valle', nome: 'Florais do Valle', nomes: ['florais-do-valle', 'florais-do-vale'] },
  { arquivo: 'florais-italia', nome: 'Florais Itália', nomes: ['florais-italia'] },
  { arquivo: 'florais-esmeralda', nome: 'Florais Esmeralda', nomes: ['florais-esmeralda'] },
  { arquivo: 'florais-safira', nome: 'Florais Safira', nomes: ['florais-safira'] },
  { arquivo: 'primor-das-torres', nome: 'Primor das Torres', nomes: ['primor-das-torres'] },
  { arquivo: 'supremo-italia', nome: 'Supremo Itália', nomes: ['supremo-italia', 'supremo'] },
  { arquivo: 'villa-jardim', nome: 'Villa Jardim', nomes: ['villa-jardim', 'vila-jardim'] },
];

// Acha o mapa pelo nome do condomínio ("Belvedere I", "Condomínio Florais do Valle"...)
export function mapaCondominio (nome) {
  const s = slug(nome).replace(/^(condominio|residencial)-/, '');
  if (!s) return null;
  return MAPAS.find((m) => m.nomes.includes(s)) || null;
}

// Escritório: mapa e link de rota do Google Maps (sem chave de API)
export function escritorioMapa (e) {
  if (!e || !e.endereco) return null;
  const q = encodeURIComponent([e.nome, e.endereco].filter(Boolean).join(', '));
  return { embed: `https://maps.google.com/maps?q=${q}&z=16&output=embed`, rota: `https://www.google.com/maps/dir/?api=1&destination=${q}` };
}

// Muda a cada vez que o servidor inicia: força o navegador a baixar o CSS/JS novo depois de cada publicação
export const VERSAO = Date.now().toString(36);

// Mensagem pronta para mandar um imóvel a um cliente pelo WhatsApp (o link gera a prévia com a foto)
export function mensagemImovel (i, url) {
  const onde = i.condominio || i.bairro;
  return `${i.titulo}${onde ? ` (${onde})` : ''}. ${formatarPreco(i.preco)}.\nVeja fotos e detalhes: ${url}`;
}
