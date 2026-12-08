'use strict';

import { $, CAT, isoHoje, plural, getState, saveState, montarChrome } from './store.js';

const state = getState();

const ESTILO_TO = {
    aprovacao: 'warn',
    atender: '',
    transito: 'violet',
    parcial: 'warn',
    recebida: 'ok',
};

function renderReceber() {
    const chegando = state.tos.filter((t) => t.st === 'transito' || t.st === 'parcial');

    if (chegando.length === 0) {
        $('listaTO').innerHTML = `<div class="empty">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/><path d="M12 3v12M7.5 10.5 12 15l4.5-4.5"/></svg>
      <p><b>Nada chegando agora</b>Quando o armazém expedir uma TO, ela aparece aqui.<br><br>
      Use o painel de teste (⚙) para expedir as aprovadas.</p>
    </div>`;
        return;
    }

    $('listaTO').innerHTML = chegando
        .map((to) => {
            let faltamUnidades = 0;
            for (const linha of to.linhas) {
                faltamUnidades += linha.exp - linha.rec;
            }

            const itensComLote = to.linhas.filter((l) => CAT[l.cod] && CAT[l.cod].lote).length;
            const atrasada = to.emissao < isoHoje();

            return `<button class="card ${ESTILO_TO[to.st] || ''}" style="width:calc(100% - 32px)" data-abrirto="${to.num}" type="button">
        <div class="chead">
          <div class="cl">
            <div class="ccode mono">${to.num}</div>
            <div class="cname">${to.origem} → Unidade Tatuapé</div>
            <div class="cmeta mono">
              <span>${plural(to.linhas.length, 'item', 'itens')} · ${faltamUnidades} un. a receber</span>
              ${atrasada ? '<span class="flag dead">Atrasada</span>' : ''}
              ${itensComLote > 0 ? `<span class="flag info">${itensComLote} c/ lote</span>` : ''}
            </div>
          </div>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--ink-faint)" stroke-width="2.4"><path d="m9 6 6 6-6 6"/></svg>
        </div>
      </button>`;
        })
        .join('');
}

document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-abrirto]');
    if (!btn) return;

    const num = btn.dataset.abrirto;
    const to = state.tos.find((item) => item.num === num);
    if (!to) return;

    state.conf = {
        to: num,
        itens: to.linhas
            .filter((l) => l.exp > l.rec)
            .map((l) => ({ cod: l.cod, esp: l.exp - l.rec, lotes: [] })),
    };
    saveState();
    window.location.href = `conferencia.html?to=${encodeURIComponent(num)}`;
});

montarChrome({ activeTab: 'receber', hasTab: true, onChange: renderReceber });
renderReceber();