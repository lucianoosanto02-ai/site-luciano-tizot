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
