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

// ---------- Mapa do condomínio com zoom (roda do mouse, botões, arrastar e pinça) ----------
(() => {
  document.querySelectorAll('[data-mapa-zoom]').forEach((caixa) => {
    const area = caixa.querySelector('.mapa-zoom-area');
    const img = area.querySelector('img');
    let escala = 1; let x = 0; let y = 0;
    const MAX = 6;
    const pontos = new Map();
    let inicioPinca = null;

    const limitar = () => {
      const w = area.clientWidth; const h = area.clientHeight;
      const sobraX = (w * escala - w) / 2; const sobraY = (h * escala - h) / 2;
      x = Math.min(sobraX, Math.max(-sobraX, x));
      y = Math.min(sobraY, Math.max(-sobraY, y));
    };
    const aplicar = () => {
      limitar();
      img.style.transform = `translate(${x}px, ${y}px) scale(${escala})`;
      caixa.classList.toggle('ampliado', escala > 1.01);
    };
    // Zoom mantendo fixo o ponto (px, py) relativo ao centro da área
    const zoom = (nova, px = 0, py = 0) => {
      nova = Math.min(MAX, Math.max(1, nova));
      const f = nova / escala;
      x = px - (px - x) * f; y = py - (py - y) * f;
      escala = nova; aplicar();
    };
    const relativo = (cx, cy) => {
      const r = area.getBoundingClientRect();
      return [cx - r.left - r.width / 2, cy - r.top - r.height / 2];
    };

    area.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoom(escala * (e.deltaY < 0 ? 1.2 : 1 / 1.2), ...relativo(e.clientX, e.clientY));
    }, { passive: false });
    area.addEventListener('dblclick', (e) => zoom(escala > 1.01 ? 1 : 2.5, ...relativo(e.clientX, e.clientY)));

    area.addEventListener('pointerdown', (e) => {
      area.setPointerCapture(e.pointerId);
      pontos.set(e.pointerId, [e.clientX, e.clientY]);
      if (pontos.size === 2) {
        const [a, b] = [...pontos.values()];
        inicioPinca = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), escala };
      }
    });
    area.addEventListener('pointermove', (e) => {
      if (!pontos.has(e.pointerId)) return;
      const antes = pontos.get(e.pointerId);
      pontos.set(e.pointerId, [e.clientX, e.clientY]);
      if (pontos.size === 2 && inicioPinca) {
        const [a, b] = [...pontos.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        zoom(inicioPinca.escala * d / inicioPinca.d, ...relativo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2));
      } else if (pontos.size === 1 && escala > 1) {
        x += e.clientX - antes[0]; y += e.clientY - antes[1]; aplicar();
      }
    });
    const soltar = (e) => { pontos.delete(e.pointerId); if (pontos.size < 2) inicioPinca = null; };
    area.addEventListener('pointerup', soltar);
    area.addEventListener('pointercancel', soltar);

    area.addEventListener('keydown', (e) => {
      const passo = 60;
      if (e.key === '+' || e.key === '=') zoom(escala * 1.3);
      else if (e.key === '-') zoom(escala / 1.3);
      else if (e.key === '0') zoom(1);
      else if (e.key === 'ArrowLeft') { x += passo; aplicar(); } else if (e.key === 'ArrowRight') { x -= passo; aplicar(); } else if (e.key === 'ArrowUp') { y += passo; aplicar(); } else if (e.key === 'ArrowDown') { y -= passo; aplicar(); } else return;
      e.preventDefault();
    });

    caixa.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', () => {
      const acao = b.dataset.zoom;
      if (acao === 'mais') zoom(escala * 1.5);
      else if (acao === 'menos') zoom(escala / 1.5);
      else if (acao === 'inicio') { x = 0; y = 0; zoom(1); } else if (acao === 'tela') {
        if (document.fullscreenElement) document.exitFullscreen();
        else if (caixa.requestFullscreen) caixa.requestFullscreen();
        else caixa.classList.toggle('tela-cheia'); // iPhone não tem fullscreen em div
      }
    }));
    document.addEventListener('fullscreenchange', () => { x = 0; y = 0; zoom(1); });
  });
})();

// Botão "Compartilhar este imóvel": menu do celular; no computador, copia o link
document.querySelectorAll('[data-compartilhar]').forEach((b) => b.addEventListener('click', async () => {
  const { url, titulo, texto } = b.dataset;
  if (navigator.share) { try { await navigator.share({ title: titulo, text: texto.replace(url, '').trim(), url }); } catch {} return; }
  const original = b.textContent;
  try { await navigator.clipboard.writeText(url); b.textContent = 'Link copiado!'; } catch { window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank'); }
  setTimeout(() => { b.textContent = original; }, 2000);
}));
