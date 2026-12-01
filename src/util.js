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

// Aceita links do YouTube (watch, youtu.be, shorts) e devolve o endereço para incorporar na página.
export function videoEmbed (url) {
  if (!url) return null;
  const m = String(url).match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([\w-]{11})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : null;
}

export function plural (n, um, varios) { return `${n} ${Number(n) === 1 ? um : varios}`; }

// Próximo código de referência: LT-1001, LT-1002...
export function proximaRef (imoveis) {
  const max = imoveis.reduce((m, i) => Math.max(m, Number(String(i.ref).replace(/\D/g, '')) || 1000), 1000);
  return `LT-${max + 1}`;
}

export const publico = (i) => i.status !== 'vendido' && i.publicado !== false;

// Lista de tamanhos da foto para o navegador escolher (srcset)
// Larguras contadas como se a foto fosse vertical (3:4), o caso mais comum de celular:
// assim o navegador nunca escolhe uma versão menor do que a tela precisa.
export const fotoSrcset = (id) => `/fotos/${id}-p.webp 750w, /fotos/${id}-m.webp 1200w, /fotos/${id}.webp 1920w`;
