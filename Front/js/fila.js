'use strict';

import { $, brl, plural, getState, montarChrome } from './store.js';

const state = getState();

const BADGE_FILA = {
    pend: { rot: 'Aguardando', cls: 'warn', flag: 'near' },
    erro: { rot: 'Falhou', cls: 'bad', flag: 'dead' },
    ok: { rot: 'No NetSuite', cls: 'ok', flag: 'calm' },
};

function montarCardFila(itemFila) {
    const cfg = BADGE_FILA[itemFila.st] || BADGE_FILA.pend;
    const custoHtml =
        itemFila.custo != null
            ? `<div class="cq mono" style="font-size:14px;margin-top:5px">${brl(itemFila.custo)}</div>`
            : '';

    return `<button class="card ${cfg.cls}" style="width:calc(100% - 32px)" data-detalhe="${itemFila.id}" type="button">
    <div class="chead">
      <div class="cl">
        <div class="ccode mono">${itemFila.quando} · ${itemFila.tipo.toUpperCase()}</div>
        <div class="cname">${itemFila.titulo}</div>
        <div class="cmeta mono">${itemFila.ref}</div>
      </div>
      <div class="cr">
        <span class="flag ${cfg.flag}">${cfg.rot}</span>
        ${custoHtml}
      </div>
    </div>
  </button>`;
}

function renderFila() {
    const pendentes = state.fila.filter((f) => f.st !== 'ok');
    const offline = state.net === 'off';

    let classeAviso = 'info';
    let tituloAviso = 'Nada pendente';
    let textoAviso = 'Tudo que foi lançado já chegou ao NetSuite.';

    if (pendentes.length > 0) {
        tituloAviso = plural(pendentes.length, 'lançamento aguardando', 'lançamentos aguardando');
        if (offline) {
            classeAviso = 'warn';
            textoAviso = 'Sem conexão. O envio recomeça quando a rede voltar.';
        } else {
            textoAviso = 'Conectado. Use o painel de teste (⚙) para sincronizar agora.';
        }
    }

    $('boxFila').innerHTML = `<div class="note ${classeAviso}" style="margin:14px 16px 0">
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>
    <div><b>${tituloAviso}</b>${textoAviso}</div>
  </div>`;

    $('listaFila').innerHTML =
        pendentes.length > 0
            ? pendentes.map(montarCardFila).join('')
            : '<div class="empty" style="padding:28px 24px"><p>Nenhum lançamento aguardando.</p></div>';

    const historico = state.fila.filter((f) => f.st === 'ok').slice().reverse();
    $('cntHist').textContent = historico.length > 0 ? String(historico.length) : '—';
    $('listaHist').innerHTML =
        historico.length > 0
            ? historico.map(montarCardFila).join('')
            : '<div class="empty" style="padding:28px 24px"><p>Nada enviado ainda.</p></div>';
}

document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-detalhe]');
    if (!btn) return;
    window.location.href = `detalhe.html?id=${encodeURIComponent(btn.dataset.detalhe)}`;
});

montarChrome({ activeTab: 'fila', hasTab: true, onChange: renderFila });
renderFila();