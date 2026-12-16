'use strict';

import { $, CAT, isoHoje, plural, getState, saveState, montarChrome, mostrarRecibo } from './store.js';

const state = getState();
const ROTULO_URGENCIA = {
    rotina: 'Rotina',
    semanal: 'Semanal',
    urgente: 'Urgente',
    emergencia: 'Emergência',
};

if (!state.pedido || state.pedido.length === 0) {
    window.location.href = 'solicitar.html';
}

// Busca o nome do item sem quebrar caso ele venha só da API/busca salva e não esteja no CAT local
function nomeDoItem(item) {
    if (item?.nome) return item.nome;
    if (CAT[item?.cod]?.nome) return CAT[item.cod].nome;
    return item?.cod || 'Item';
}

function renderRevisar() {
    const itens = state.pedido || [];
    $('revSub').textContent = `${plural(itens.length, 'item', 'itens')} · do armazém`;

    $('listaRev').innerHTML = itens
        .map(
            (item) => `<div style="display:flex;gap:12px;padding:10px 16px;border-bottom:1px dashed var(--rule);align-items:baseline">
        <span class="mono" style="font-size:11px;font-weight:600;color:var(--methylene);flex:none;width:74px">${item.cod}</span>
        <span style="flex:1;min-width:0;font-size:14.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${nomeDoItem(item)}</span>
        <span class="mono" style="font-weight:700;flex:none">${item.qtd}</span>
      </div>`
        )
        .join('');

    let totalUnidades = 0;
    for (const item of itens) {
        totalUnidades += Number(item.qtd || 0);
    }
    $('totRev').innerHTML = `<b>${itens.length}</b> ${itens.length === 1 ? 'item' : 'itens'} · <b>${totalUnidades}</b> un.`;

    const urgAtual = state.urgencia || 'rotina';
    for (const btn of document.querySelectorAll('#urg button')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.u === urgAtual));
    }

    $('obsSol').value = state.obsSol || '';
}

document.querySelector('#urg').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-u]');
    if (!btn) return;
    state.urgencia = btn.dataset.u;
    saveState();
    renderRevisar();
});

$('obsSol').addEventListener('input', (e) => {
    state.obsSol = e.target.value;
    saveState();
});

$('goEnviar').addEventListener('click', () => {
    const urgKey = state.urgencia || 'rotina';
    const numTO = 'TO' + ++state.seq.to;

    state.tos.push({
        num: numTO,
        st: 'aprovacao',
        origem: 'MATRIZ',
        emissao: isoHoje(),
        urg: ROTULO_URGENCIA[urgKey],
        obs: ($('obsSol').value || '').trim(),
        linhas: state.pedido.map((item) => ({
            cod: item.cod,
            nome: nomeDoItem(item),
            ped: item.qtd,
            exp: 0,
            rec: 0,
        })),
    });

    const qtdItens = state.pedido.length;
    let qtdUnidades = 0;
    for (const item of state.pedido) {
        qtdUnidades += Number(item.qtd || 0);
    }

    state.pedido = [];
    state.obsSol = '';
    state.urgencia = 'rotina';
    saveState();

    mostrarRecibo({
        cls: 'wait',
        titulo: 'Pedido enviado',
        sub:
            urgKey === 'emergencia'
                ? 'Marcado como emergência. O armazém é notificado na aprovação.'
                : 'Aguardando aprovação do armazém.',
        linhas: [
            ['TO', numTO],
            ['Itens', `${qtdItens} · ${qtdUnidades} un.`],
            ['Urgência', ROTULO_URGENCIA[urgKey]],
        ],
        rodape: 'Acompanhe na aba Receber quando for expedida',
        botao: 'Voltar para Solicitar',
        depois() {
            window.location.href = 'solicitar.html';
        },
    });
});

montarChrome({ activeTab: 'solicitar', hasTab: false, onChange: renderRevisar });
renderRevisar();