// Pequenas interações do site: visor de fotos, simulador de financiamento e formulário "Encontro seu imóvel".
(() => {
  const reais = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

  // ---------- Visor de fotos ----------
  const visor = document.querySelector('.visor');
  if (visor) {
    const fotos = JSON.parse(visor.querySelector('.visor-fotos').textContent);
    const img = visor.querySelector('img');
    const contador = visor.querySelector('.visor-contador');
    let atual = 0;
    const mostrar = (n) => {
      atual = (n + fotos.length) % fotos.length;
      img.src = fotos[atual];
      img.alt = `Foto ${atual + 1} de ${fotos.length}`;
      contador.textContent = `${atual + 1} / ${fotos.length}`;
    };
    document.querySelectorAll('[data-abrir]').forEach((b) =>
      b.addEventListener('click', () => { mostrar(Number(b.dataset.abrir)); visor.showModal(); }));
    visor.querySelector('.visor-fechar').addEventListener('click', () => visor.close());
    visor.querySelector('.visor-ant').addEventListener('click', () => mostrar(atual - 1));
    visor.querySelector('.visor-prox').addEventListener('click', () => mostrar(atual + 1));
    visor.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') mostrar(atual - 1);
      if (e.key === 'ArrowRight') mostrar(atual + 1);
    });
    let inicioX = null;
    visor.addEventListener('touchstart', (e) => { inicioX = e.touches[0].clientX; }, { passive: true });
    visor.addEventListener('touchend', (e) => {
      if (inicioX === null) return;
      const d = e.changedTouches[0].clientX - inicioX;
      if (Math.abs(d) > 40) mostrar(atual + (d < 0 ? 1 : -1));
      inicioX = null;
    });
  }

  // ---------- Simulador (tabela SAC) ----------
  const sim = document.querySelector('.simulador');
  if (sim) {
    const preco = Number(sim.dataset.preco);
    const calcular = () => {
      const entradaPct = Number(sim.querySelector('[name=entrada]').value) / 100;
      const meses = Number(sim.querySelector('[name=prazo]').value) * 12;
      const jurosAno = Number(String(sim.querySelector('[name=juros]').value).replace(',', '.')) / 100 || 0;
      const jurosMes = Math.pow(1 + jurosAno, 1 / 12) - 1;
      const entrada = preco * entradaPct;
      const financiado = preco - entrada;
      const amortizacao = financiado / meses;
      const primeira = amortizacao + financiado * jurosMes;
      const ultima = amortizacao + amortizacao * jurosMes;
      const r = (k, v) => { sim.querySelector(`[data-r=${k}]`).textContent = reais(v); };
      r('entrada', entrada); r('financiado', financiado); r('primeira', primeira); r('ultima', ultima);
    };
    sim.addEventListener('input', calcular);
    calcular();
  }

  // ---------- Encontro seu imóvel: monta a mensagem e abre o WhatsApp ----------
  const encontro = document.querySelector('.encontro-form');
  if (encontro) {
    encontro.addEventListener('submit', (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(encontro));
      const linhas = [
        `Olá, ${encontro.dataset.nome}! Meu nome é ${d.nome}. Estou procurando um imóvel:`,
        `Tipo: ${d.tipo}`,
        `Investimento até: ${d.valor}`,
        d.locais && `Locais de interesse: ${d.locais}`,
        d.detalhes && `O que não pode faltar: ${d.detalhes}`,
      ].filter(Boolean);
      const numero = encontro.dataset.whats.replace(/\D/g, '');
      window.open(`https://wa.me/${numero}?text=${encodeURIComponent(linhas.join('\n'))}`, '_blank', 'noopener');
    });
  }
})();
