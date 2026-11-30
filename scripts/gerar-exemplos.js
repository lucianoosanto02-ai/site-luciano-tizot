// Cria os dados e as imagens de EXEMPLO do site (perfil, imóveis e fotos ilustrativas).
// Uso:  npm run exemplos      (apaga e recria os exemplos na pasta de dados)
import sharp from 'sharp';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const pastaDados = process.env.PASTA_DADOS || join(raiz, 'data');
const pastaFotos = join(pastaDados, 'fotos');
await mkdir(pastaFotos, { recursive: true });

const L = 1600; const A = 1100;

// Gerador pseudoaleatório previsível, para as imagens saírem iguais sempre
function aleatorio (semente) {
  let s = semente;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

const CEUS = {
  entardecer: ['#2E3B55', '#8B6A72', '#E7A867', '#F4CF94'],
  dourado: ['#5C86A8', '#9DB8C9', '#E9D2A6', '#F2D9A8'],
  azul: ['#0F1C2E', '#1F3756', '#3E5E80', '#6E8AA3'],
  dia: ['#4E86B8', '#79A7CF', '#B9D2E4', '#DCE7EE'],
};

function defsCeu (ceu) {
  const [a, b, c, d] = CEUS[ceu];
  return `<linearGradient id="ceu" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${a}"/><stop offset=".45" stop-color="${b}"/><stop offset=".8" stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>
  <linearGradient id="vidro" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7C57A"/><stop offset="1" stop-color="#C9813A"/></linearGradient>
  <linearGradient id="vidroFrio" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9FB6C4"/><stop offset="1" stop-color="#506B7C"/></linearGradient>
  <linearGradient id="agua" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5FB3C2"/><stop offset="1" stop-color="#1F6F80"/></linearGradient>
  <linearGradient id="grama" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4E6B3E"/><stop offset="1" stop-color="#2D4227"/></linearGradient>
  <linearGradient id="madeira" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8A5A36"/><stop offset="1" stop-color="#B07A4B"/></linearGradient>
  <linearGradient id="sombra" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
  <filter id="brilho" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18"/></filter>
  <filter id="leve"><feGaussianBlur stdDeviation="2"/></filter>`;
}

function arvores (rnd, y, cor, n = 14, escala = 1) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const x = rnd() * L; const r = (40 + rnd() * 70) * escala;
    s += `<ellipse cx="${x}" cy="${y - r * 0.6}" rx="${r}" ry="${r * 0.8}" fill="${cor}"/>`;
  }
  return s;
}

function palmeira (x, base, h, cor = '#1E2A1E') {
  let folhas = '';
  for (let a = -160; a <= -20; a += 28) {
    const rad = (a * Math.PI) / 180; const fx = x + Math.cos(rad) * 120; const fy = base - h + Math.sin(rad) * 60 + 50;
    folhas += `<path d="M${x} ${base - h} Q${(x + fx) / 2} ${base - h - 40} ${fx} ${fy}" stroke="${cor}" stroke-width="14" fill="none" stroke-linecap="round"/>`;
  }
  return `<path d="M${x - 6} ${base} Q${x + 18} ${base - h / 2} ${x} ${base - h}" stroke="${cor}" stroke-width="12" fill="none"/>${folhas}`;
}

// Fachada de vidro com caixilhos
function vidros (x, y, w, h, n, fill = 'url(#vidro)') {
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
  for (let i = 1; i < n; i++) s += `<rect x="${x + (w / n) * i - 2}" y="${y}" width="4" height="${h}" fill="#2A2622"/>`;
  return s + `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#2A2622" stroke-width="5"/>`;
}

function ripas (x, y, w, h) {
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#madeira)"/>`;
  for (let i = x + 10; i < x + w; i += 16) s += `<rect x="${i}" y="${y}" width="3" height="${h}" fill="#5E3B22" opacity=".55"/>`;
  return s;
}

const CENAS = {
  terrea ({ ceu, semente }) {
    const r = aleatorio(semente); const chao = 760;
    return `<rect width="${L}" height="${A}" fill="url(#ceu)"/>
      ${arvores(r, chao, '#26331F', 16)}
      <rect y="${chao}" width="${L}" height="${A - chao}" fill="url(#grama)"/>
      <rect x="180" y="${chao - 20}" width="1240" height="30" fill="#C9C2B4"/>
      <rect x="240" y="${chao - 260}" width="1120" height="240" fill="#E9E4DA"/>
      ${vidros(300, chao - 230, 560, 210, 6)}
      ${ripas(880, chao - 230, 220, 210)}
      ${vidros(1120, chao - 230, 200, 210, 2)}
      <ellipse cx="580" cy="${chao - 120}" rx="260" ry="90" fill="#FFD9A0" opacity=".45" filter="url(#brilho)"/>
      <rect x="160" y="${chao - 290}" width="1290" height="34" fill="#F2EEE6"/>
      <rect x="160" y="${chao - 256}" width="1290" height="14" fill="url(#sombra)"/>
      <rect x="120" y="${chao + 60}" width="1100" height="150" fill="url(#agua)"/>
      <rect x="300" y="${chao + 70}" width="560" height="60" fill="#F7C57A" opacity=".35" filter="url(#leve)"/>
      <rect x="110" y="${chao + 50}" width="1120" height="12" fill="#DCD6CA"/>
      ${palmeira(1440, chao + 10, 360)}${palmeira(90, chao + 20, 300)}`;
  },
  sobrado ({ ceu, semente }) {
    const r = aleatorio(semente); const chao = 800;
    return `<rect width="${L}" height="${A}" fill="url(#ceu)"/>
      ${arvores(r, chao, '#23301E', 14)}
      <rect y="${chao}" width="${L}" height="${A - chao}" fill="url(#grama)"/>
      <rect x="260" y="${chao - 250}" width="900" height="250" fill="#DAD3C6"/>
      ${vidros(320, chao - 220, 520, 200, 5)}
      ${ripas(860, chao - 220, 260, 200)}
      <rect x="420" y="${chao - 520}" width="980" height="250" fill="#F1EDE5"/>
      ${vidros(480, chao - 490, 640, 200, 6)}
      <rect x="1140" y="${chao - 490}" width="220" height="200" fill="#3A3A36"/>
      <rect x="400" y="${chao - 545}" width="1020" height="28" fill="#FBF8F2"/>
      <rect x="400" y="${chao - 270}" width="1020" height="20" fill="#FBF8F2"/>
      <rect x="400" y="${chao - 250}" width="1020" height="16" fill="url(#sombra)"/>
      <ellipse cx="800" cy="${chao - 380}" rx="320" ry="90" fill="#FFD9A0" opacity=".35" filter="url(#brilho)"/>
      <rect x="0" y="${chao + 70}" width="1000" height="140" fill="url(#agua)"/>
      <rect x="0" y="${chao + 58}" width="1010" height="14" fill="#DCD6CA"/>
      ${palmeira(1480, chao + 20, 420)}`;
  },
  apartamento ({ ceu, semente }) {
    const r = aleatorio(semente); const chao = 1000;
    let andares = '';
    for (let i = 0; i < 14; i++) {
      const y = 140 + i * 60; const aceso = r() > 0.45;
      andares += `<rect x="560" y="${y}" width="480" height="44" fill="${aceso ? 'url(#vidro)' : 'url(#vidroFrio)'}"/>
        <rect x="540" y="${y + 44}" width="520" height="12" fill="#ECE8E0"/>
        <rect x="548" y="${y + 24}" width="504" height="3" fill="#ECE8E0" opacity=".7"/>`;
    }
    return `<rect width="${L}" height="${A}" fill="url(#ceu)"/>
      <rect x="120" y="520" width="200" height="480" fill="#22303F"/><rect x="1240" y="440" width="240" height="560" fill="#1D2A38"/>
      <rect x="1300" y="380" width="120" height="80" fill="#1D2A38"/>
      <rect x="560" y="120" width="480" height="${chao - 120}" fill="#3B4855"/>
      ${andares}
      <rect x="520" y="100" width="560" height="26" fill="#ECE8E0"/>
      ${arvores(r, chao + 20, '#1A2619', 10, 0.8)}
      <rect y="${chao}" width="${L}" height="${A - chao}" fill="#1A2619"/>`;
  },
  terreno ({ ceu, semente }) {
    const r = aleatorio(semente); const horiz = 640;
    return `<rect width="${L}" height="${A}" fill="url(#ceu)"/>
      <path d="M0 ${horiz} Q400 ${horiz - 80} 800 ${horiz - 30} T1600 ${horiz - 60} V${horiz + 40} H0z" fill="#56706A" opacity=".7"/>
      ${arvores(r, horiz + 40, '#2E4029', 18, 0.7)}
      <rect y="${horiz + 30}" width="${L}" height="${A - horiz}" fill="url(#grama)"/>
      <path d="M0 ${A} L700 ${horiz + 60} L900 ${horiz + 60} L1600 ${A}z" fill="#6E8A55" opacity=".5"/>
      <rect x="760" y="${horiz + 70}" width="8" height="70" fill="#E8E2D2"/><rect x="740" y="${horiz + 60}" width="48" height="26" fill="#D29B2A"/>
      ${palmeira(220, A - 120, 380)}${palmeira(1380, A - 160, 340)}`;
  },
  sala ({ semente }) {
    const r = aleatorio(semente);
    return `<rect width="${L}" height="${A}" fill="#E8E2D8"/>
      <rect x="200" y="80" width="1200" height="720" fill="url(#ceu)"/>
      ${arvores(r, 720, '#3D5533', 12, 0.9)}
      <rect x="200" y="700" width="1200" height="100" fill="#557046"/>
      ${[0, 1, 2, 3, 4].map((i) => `<rect x="${200 + i * 240 - 4}" y="80" width="8" height="720" fill="#2A2622"/>`).join('')}
      <rect x="196" y="76" width="1208" height="728" fill="none" stroke="#2A2622" stroke-width="8"/>
      <rect x="0" y="800" width="${L}" height="${A - 800}" fill="#B98C5E"/>
      ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<rect x="0" y="${810 + i * 38}" width="${L}" height="2" fill="#8F653D" opacity=".5"/>`).join('')}
      <rect x="380" y="760" width="840" height="150" rx="14" fill="#D8D0C2"/>
      <rect x="380" y="700" width="840" height="90" rx="14" fill="#CFC6B6"/>
      <rect x="420" y="720" width="160" height="80" rx="10" fill="#9C6B4E"/>
      <rect x="1020" y="720" width="160" height="80" rx="10" fill="#4A5D4C"/>
      <rect x="560" y="940" width="480" height="40" rx="4" fill="#2E2A26"/>
      <ellipse cx="800" cy="1060" rx="640" ry="40" fill="#000" opacity=".08"/>
      <rect x="0" y="0" width="${L}" height="76" fill="#F3EFE8"/>`;
  },
  piscina ({ ceu, semente }) {
    const r = aleatorio(semente); const chao = 560;
    return `<rect width="${L}" height="${A}" fill="url(#ceu)"/>
      ${arvores(r, chao, '#26331F', 16)}
      <rect y="${chao}" width="${L}" height="${A - chao}" fill="#D9D2C4"/>
      <path d="M200 ${A} L640 ${chao + 40} L1180 ${chao + 40} L1500 ${A}z" fill="url(#agua)"/>
      <path d="M560 ${chao + 70} L1150 ${chao + 70}" stroke="#BFE6EA" stroke-width="6" opacity=".6"/>
      <path d="M470 ${chao + 160} L1210 ${chao + 160}" stroke="#BFE6EA" stroke-width="5" opacity=".4"/>
      <rect x="1180" y="${chao - 200}" width="420" height="200" fill="#EFEAE1"/>
      ${vidros(1220, chao - 170, 360, 170, 3)}
      <rect x="1150" y="${chao - 225}" width="460" height="28" fill="#FBF8F2"/>
      <rect x="60" y="${chao + 120}" width="140" height="40" rx="6" fill="#F1ECE3"/><rect x="40" y="${chao + 160}" width="180" height="14" fill="#B9AE9C"/>
      ${palmeira(320, chao + 20, 300)}`;
  },
};

async function gerarFoto (id, cena, opcoes) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${L}" height="${A}" viewBox="0 0 ${L} ${A}"><defs>${defsCeu(opcoes.ceu || 'dourado')}</defs>${CENAS[cena](opcoes)}
    <text x="${L - 24}" y="${A - 24}" text-anchor="end" font-family="Arial, sans-serif" font-size="22" fill="#fff" opacity=".75">Imagem ilustrativa</text></svg>`;
  const img = sharp(Buffer.from(svg));
  await img.clone().webp({ quality: 82 }).toFile(join(pastaFotos, `${id}.webp`));
  await img.clone().resize({ width: 900 }).webp({ quality: 76 }).toFile(join(pastaFotos, `${id}-p.webp`));
  return id;
}

const perfil = {
  exemplo: true,
  nome: 'Luciano Tizot',
  titulo: 'Corretor de imóveis de alto padrão',
  creci: 'CRECI-MT 00000-F (exemplo)',
  whatsapp: '+55 65 99999-0000',
  email: 'contato@exemplo.com.br',
  instagram: 'lucianotizot.exemplo',
  cidade: 'Cuiabá e Várzea Grande',
  bio: 'Texto de exemplo: sou corretor especializado em imóveis de alto padrão em Cuiabá, com atendimento próximo e discreto do primeiro contato até a entrega das chaves.\nConheço cada condomínio da região e ajudo você a comparar opções com clareza, negociar bem e comprar com segurança jurídica.',
  foto: null,
  google: { nota: '', total: 0, link: '' },
  faq: [
    { pergunta: 'Você atende em quais regiões?', resposta: 'Cuiabá e Várzea Grande, com foco nos condomínios horizontais e nos bairros nobres da capital.' },
    { pergunta: 'Consigo visitar um imóvel ainda esta semana?', resposta: 'Sim. Chame no WhatsApp com o código do imóvel e combinamos o melhor dia e horário para você.' },
    { pergunta: 'Você tem imóveis que não estão no site?', resposta: 'Sim. Muitos proprietários preferem vender com discrição. Conte o que você procura e eu apresento as opções disponíveis.' },
    { pergunta: 'Posso usar financiamento ou meu imóvel atual na negociação?', resposta: 'Pode. Eu acompanho a simulação com os bancos e avalio com o proprietário a possibilidade de permuta.' },
    { pergunta: 'Quero vender meu imóvel. Como funciona?', resposta: 'Faço uma avaliação de mercado, produzo fotos e vídeo profissionais e apresento o imóvel para compradores qualificados, com ou sem anúncio público.' },
  ],
};

const agora = Date.now();
const dia = 86400000;
const exemplos = [
  {
    ref: 'LT-1001', titulo: 'Casa térrea com piscina e quatro suítes', tipo: 'Casa', condominio: 'Florais Itália', bairro: 'Jardim Itália', cidade: 'Cuiabá',
    preco: 4900000, suites: 4, banheiros: 6, vagas: 4, areaConstruida: 382, areaTerreno: 600, destaque: true,
    descricao: 'Texto de exemplo. Casa térrea de arquitetura contemporânea, com ambientes integrados abertos para a área de lazer e pé-direito duplo na sala.\nAs quatro suítes ficam em uma ala reservada, com a suíte principal voltada para o jardim. Pronta para morar.',
    itens: ['Sala com pé-direito duplo', 'Cozinha gourmet integrada', 'Piscina com prainha', 'Automação de iluminação', 'Energia solar', 'Móveis planejados'],
    fotos: [['terrea', { ceu: 'entardecer', semente: 11 }], ['sala', { ceu: 'dourado', semente: 12 }], ['piscina', { ceu: 'dourado', semente: 13 }], ['terrea', { ceu: 'dia', semente: 14 }]],
  },
  {
    ref: 'LT-1002', titulo: 'Sobrado contemporâneo com vista para o lago', tipo: 'Casa', condominio: 'Alphaville Cuiabá', bairro: 'Alphaville', cidade: 'Cuiabá',
    preco: 6800000, suites: 5, banheiros: 7, vagas: 6, areaConstruida: 520, areaTerreno: 800, destaque: true,
    descricao: 'Texto de exemplo. Sobrado com volumes em balanço, grandes panos de vidro e área de lazer completa com piscina aquecida.\nNo térreo, salas amplas e escritório. No andar superior, cinco suítes com varanda.',
    itens: ['Piscina aquecida', 'Escritório', 'Elevador', 'Adega climatizada', 'Home theater', 'Vista para o lago'],
    fotos: [['sobrado', { ceu: 'entardecer', semente: 21 }], ['piscina', { ceu: 'entardecer', semente: 22 }], ['sala', { ceu: 'entardecer', semente: 23 }]],
  },
  {
    ref: 'LT-1003', titulo: 'Apartamento alto com varanda gourmet', tipo: 'Apartamento', condominio: '', bairro: 'Goiabeiras', cidade: 'Cuiabá',
    preco: 2950000, suites: 4, banheiros: 5, vagas: 4, areaConstruida: 286, areaTerreno: 0, destaque: true,
    descricao: 'Texto de exemplo. Apartamento em andar alto, com varanda gourmet integrada à sala e vista aberta para a cidade.\nUm apartamento por andar, com hall privativo.',
    itens: ['Um apartamento por andar', 'Varanda gourmet', 'Quatro vagas de garagem', 'Lazer completo no condomínio'],
    fotos: [['apartamento', { ceu: 'azul', semente: 31 }], ['sala', { ceu: 'azul', semente: 32 }]],
  },
  {
    ref: 'LT-1004', titulo: 'Casa com área gourmet e jardim amplo', tipo: 'Casa', condominio: 'Florais dos Lagos', bairro: 'Ribeirão do Lipa', cidade: 'Cuiabá',
    preco: 3600000, suites: 4, banheiros: 5, vagas: 4, areaConstruida: 340, areaTerreno: 450, destaque: false,
    descricao: 'Texto de exemplo. Casa em condomínio arborizado, com área gourmet coberta, piscina e jardim de fácil manutenção.',
    itens: ['Área gourmet com churrasqueira', 'Piscina', 'Jardim paisagístico', 'Closet na suíte principal'],
    fotos: [['terrea', { ceu: 'dourado', semente: 41 }], ['piscina', { ceu: 'dia', semente: 42 }]],
  },
  {
    ref: 'LT-1005', titulo: 'Terreno plano em condomínio fechado', tipo: 'Terreno', condominio: 'Alphaville Cuiabá', bairro: 'Alphaville', cidade: 'Cuiabá',
    preco: 1250000, suites: 0, banheiros: 0, vagas: 0, areaConstruida: 0, areaTerreno: 720, destaque: false,
    descricao: 'Texto de exemplo. Terreno plano, de esquina, pronto para construir, em uma das ruas mais tranquilas do condomínio.',
    itens: ['Terreno plano', 'Esquina', 'Próximo à área de lazer'],
    fotos: [['terreno', { ceu: 'dia', semente: 51 }]],
  },
  {
    ref: 'LT-1006', titulo: 'Casa térrea pronta para morar', tipo: 'Casa', condominio: 'Florais da Mata', bairro: 'Mirante do Pary', cidade: 'Várzea Grande',
    preco: 2890000, suites: 3, banheiros: 5, vagas: 4, areaConstruida: 260, areaTerreno: 405, destaque: false,
    descricao: 'Texto de exemplo. Casa térrea com acabamento de alto padrão, ambientes integrados e área de lazer com piscina.',
    itens: ['Pé-direito duplo na sala', 'Piscina', 'Ar-condicionado em todos os ambientes'],
    fotos: [['terrea', { ceu: 'entardecer', semente: 61 }], ['sala', { ceu: 'dourado', semente: 62 }]],
  },
  {
    ref: 'LT-1007', titulo: 'Sobrado com piscina no Florais Itália', tipo: 'Casa', condominio: 'Florais Itália', bairro: 'Jardim Itália', cidade: 'Cuiabá',
    preco: 5200000, suites: 4, banheiros: 6, vagas: 4, areaConstruida: 410, areaTerreno: 500, destaque: false, status: 'vendido',
    descricao: 'Texto de exemplo. Imóvel vendido, aparece só no painel.', itens: [],
    fotos: [['sobrado', { ceu: 'dourado', semente: 71 }]],
  },
];

const imoveis = [];
for (const [n, e] of exemplos.entries()) {
  const fotos = [];
  for (const [k, [cena, op]] of e.fotos.entries()) fotos.push(await gerarFoto(`exemplo-${e.ref.toLowerCase()}-${k + 1}`, cena, op));
  imoveis.push({
    ...e, status: e.status || 'disponivel', video: '', publicado: true, exemplo: true, fotos,
    criadoEm: new Date(agora - n * dia).toISOString(),
  });
}

// Mantém imóveis reais que já existam, troca só os de exemplo
let atuais = [];
try { atuais = JSON.parse(await readFile(join(pastaDados, 'imoveis.json'), 'utf8')); } catch {}
await writeFile(join(pastaDados, 'imoveis.json'), JSON.stringify([...atuais.filter((i) => !i.exemplo), ...imoveis], null, 2));

let perfilAtual = null;
try { perfilAtual = JSON.parse(await readFile(join(pastaDados, 'perfil.json'), 'utf8')); } catch {}
if (!perfilAtual || perfilAtual.exemplo) await writeFile(join(pastaDados, 'perfil.json'), JSON.stringify(perfil, null, 2));

console.log(`Exemplos criados: ${imoveis.length} imóveis em ${pastaDados}`);
