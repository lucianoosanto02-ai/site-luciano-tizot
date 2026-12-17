// Painel: confirmação antes de excluir e prévia das fotos escolhidas.
document.querySelectorAll('form[data-confirmar]').forEach((f) =>
  f.addEventListener('submit', (e) => { if (!window.confirm(f.dataset.confirmar)) e.preventDefault(); }));

const entrada = document.querySelector('input[type=file][name=fotos]');
const previas = document.querySelector('.previas');
if (entrada && previas) {
  entrada.addEventListener('change', () => {
    previas.replaceChildren(...[...entrada.files].map((arq) => {
      const img = document.createElement('img');
      img.src = URL.createObjectURL(arq);
      img.alt = arq.name;
      return img;
    }));
  });
}

// Formata o preço enquanto digita: 4900000 -> 4.900.000
const preco = document.querySelector('input[name=preco]');
if (preco) {
  preco.addEventListener('input', () => {
    const n = preco.value.replace(/\D/g, '');
    preco.value = n ? Number(n).toLocaleString('pt-BR') : '';
  });
}

// Fotos do iPhone (HEIC) e fotos muito grandes: converte para JPG no próprio navegador
// antes de enviar. Assim a hospedagem sempre recebe um formato que sabe abrir, e o envio fica leve.
const LADO_MAX = 2400;
const ehHeic = (arq) => /heic|heif/i.test(arq.type) || /\.(heic|heif)$/i.test(arq.name);
let conversor = null;

// Biblioteca heic-to 1.6.7 (LGPL-3.0, arquivo sem modificações), carregada só quando precisa
function carregarConversor () {
  if (conversor) return conversor;
  conversor = new Promise((ok, falha) => {
    const s = document.createElement('script');
    s.src = '/static/js/heic-to.js';
    s.onload = () => ok(window.HeicTo);
    s.onerror = () => { conversor = null; falha(new Error('sem conversor')); };
    document.head.append(s);
  });
  return conversor;
}

async function abrirImagem (arq) {
  try {
    return await createImageBitmap(arq, { imageOrientation: 'from-image' });
  } catch (e) {
    if (!ehHeic(arq)) throw e;
    // Navegadores que não abrem HEIC sozinhos (ex.: Chrome): usa o conversor
    const heicTo = await carregarConversor();
    return heicTo({ blob: arq, type: 'bitmap', options: { imageOrientation: 'from-image' } });
  }
}

async function prepararFoto (arq) {
  if (!ehHeic(arq) && arq.size < 4 * 1024 * 1024) return arq;
  const img = await abrirImagem(arq);
  const escala = Math.min(1, LADO_MAX / Math.max(img.width, img.height));
  const tela = document.createElement('canvas');
  tela.width = Math.round(img.width * escala);
  tela.height = Math.round(img.height * escala);
  tela.getContext('2d').drawImage(img, 0, 0, tela.width, tela.height);
  const blob = await new Promise((ok) => tela.toBlob(ok, 'image/jpeg', 0.88));
  if (!blob) throw new Error('falha ao converter');
  return new File([blob], arq.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
}

document.querySelectorAll('form[enctype="multipart/form-data"]').forEach((form) => {
  form.addEventListener('submit', async (e) => {
    if (form.dataset.pronto) return;
    const entradas = [...form.querySelectorAll('input[type=file]')].filter((i) => i.files.length);
    if (!entradas.length) return;
    e.preventDefault();
    const botao = form.querySelector('button[type=submit], button:not([type])');
    const textoBotao = botao?.textContent;
    if (botao) { botao.disabled = true; botao.textContent = 'Preparando fotos...'; }
    try {
      for (const entrada of entradas) {
        const dt = new DataTransfer();
        for (const arq of entrada.files) dt.items.add(await prepararFoto(arq));
        entrada.files = dt.files;
      }
      if (botao) botao.textContent = 'Enviando...';
      form.dataset.pronto = '1';
      form.submit();
    } catch {
      if (botao) { botao.disabled = false; botao.textContent = textoBotao; }
      window.alert('Não consegui preparar uma das fotos. Tente exportá-la como JPG e enviar de novo.');
    }
  });
});

// Copiar o link do imóvel para mandar ao cliente
document.querySelectorAll('[data-copiar]').forEach((b) => b.addEventListener('click', async () => {
  const texto = b.textContent;
  try { await navigator.clipboard.writeText(b.dataset.copiar); b.textContent = 'Link copiado!'; } catch { window.prompt('Copie o link:', b.dataset.copiar); }
  setTimeout(() => { b.textContent = texto; }, 2000);
}));
