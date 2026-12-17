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
      const u = fotos[atual];
      // Celular baixa a versão média (1400px); telas grandes, a grande
      img.srcset = `${u.replace(/\.webp$/, '-m.webp')} 1400w, ${u} 2000w`;
      img.sizes = '100vw';
      img.src = u;
      // Já deixa a próxima foto a caminho, para trocar sem espera
      const prox = new Image();
      prox.sizes = '100vw';
      prox.srcset = `${fotos[(atual + 1) % fotos.length].replace(/\.webp$/, '-m.webp')} 1400w, ${fotos[(atual + 1) % fotos.length]} 2000w`;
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

  // ---------- Encontro seu imóvel e Seleção Privada: monta a mensagem e abre o WhatsApp ----------
  document.querySelectorAll('.encontro-form').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(form));
      const assunto = form.dataset.assunto;
      const abertura = {
        comprar: 'Vim pela Seleção Privada do seu site. Procuro um imóvel, com discrição:',
        vender: 'Vim pela Seleção Privada do seu site. Quero vender meu imóvel sem anúncio público:',
      }[assunto] || 'Estou procurando um imóvel:';
      const linhas = [
        `Olá, ${form.dataset.nome}! Meu nome é ${d.nome}. ${abertura}`,
        d.tipo && `Tipo: ${d.tipo}`,
        d.valor && `Investimento até: ${d.valor}`,
        d.locais && `${assunto === 'vender' ? 'Local' : 'Locais de interesse'}: ${d.locais}`,
        d.detalhes && `${assunto === 'vender' ? 'Detalhes' : 'O que não pode faltar'}: ${d.detalhes}`,
      ].filter(Boolean);
      const numero = form.dataset.whats.replace(/\D/g, '');
      window.open(`https://wa.me/${numero}?text=${encodeURIComponent(linhas.join('\n'))}`, '_blank', 'noopener');
    });
  });

  // ---------- Busca: trocar a ordem já atualiza a lista ----------
  const ordem = document.querySelector('.busca select[name=ordem]');
  if (ordem) ordem.addEventListener('change', () => ordem.form.submit());
})();
