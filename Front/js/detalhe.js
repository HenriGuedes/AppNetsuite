'use strict';

import { $, CAT, brl, getState, saveState, confirmarNoNS, toast, montarChrome } from './store.js';

const state = getState();
const params = new URLSearchParams(window.location.search);
const idParam = params.get('id');
const lancamento = state.fila.find((item) => item.id === idParam);

if (!lancamento) {
    window.location.href = 'fila.html';
}

function montarBotoesAcao(item) {
    if (item.st === 'ok') {
        return `<div class="go2">
      <button id="btnCompartilhar" type="button">Compartilhar</button>
      <button class="danger" id="btnEstornar" type="button">Estornar</button>
    </div>`;
    }

    if (item.st === 'erro') {
        return `<div class="go2">
      <button class="danger" id="btnDescartar" type="button">Descartar</button>
      <button class="main" id="btnReenviar" type="button">Corrigir e reenviar</button>
    </div>`;
    }

    return `<div class="go2">
    <button class="danger" id="btnDescartar" type="button">Descartar</button>
    <button class="main" id="btnReenviar" type="button">Enviar agora</button>
  </div>`;
}

function renderDetalhe() {
    if (!lancamento) return;

    $('detId').textContent = lancamento.ref;
    $('detTitulo').textContent = lancamento.titulo;
    $('detSub').textContent =
        `${lancamento.tipo} · hoje às ${lancamento.quando}` +
        (lancamento.custo != null ? ` · ${brl(lancamento.custo)}` : '');

    if (lancamento.st === 'ok') {
        $('detHead').style.background = 'var(--verdigris)';
        $('detHead').style.color = '#fff';
    } else if (lancamento.st === 'erro') {
        $('detHead').style.background = 'var(--crimson)';
        $('detHead').style.color = '#fff';
    } else {
        $('detHead').style.background = 'var(--sodium)';
        $('detHead').style.color = '#231A02';
    }

    const blocoErro = lancamento.erro
        ? `<div class="note bad" style="margin:14px 16px 0">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 9v5M12 17.5v.01"/><path d="M10.3 3.9 2.4 17.4A2 2 0 0 0 4.1 20.4h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
        <div><b>O NetSuite recusou este lançamento</b>${lancamento.erro}</div>
      </div>`
        : '';

    const blocosGrupo = (lancamento.grupos || [])
        .map((grupo, idx) => {
            const idNS = lancamento.nsIds && lancamento.nsIds[idx] ? lancamento.nsIds[idx].id : '';
            const tituloGrupo = grupo.conta ? `Conta ${grupo.conta}` : 'Itens';

            const linhasItens = grupo.itens
                .map((it) => {
                    const info = CAT[it.cod];
                    const detalheLote =
                        it.lotes && it.lotes.length > 0
                            ? ' · lote ' + it.lotes.map((l) => `${l.lote} (${l.qtd})`).join(', ')
                            : '';

                    return `<div style="display:flex;gap:12px;padding:10px 16px;border-bottom:1px dashed var(--rule);align-items:flex-start">
            <div style="flex:1;min-width:0">
              <div class="ccode mono">${it.cod}</div>
              <div style="font-size:14.5px">${info.nome}</div>
              <div class="mono" style="font-size:12px;color:var(--ink-soft);margin-top:3px">
                ${it.qtd} × ${brl(info.custo)}${detalheLote}
              </div>
            </div>
            <div class="mono" style="font-weight:700;flex:none">${brl(info.custo * it.qtd)}</div>
          </div>`;
                })
                .join('');

            return `<div class="slab" style="padding-top:16px">${tituloGrupo}${idNS ? `<span class="mono">${idNS}</span>` : ''}</div>${linhasItens}`;
        })
        .join('');

    const avisoMultiAjuste =
        lancamento.grupos && lancamento.grupos.length > 1
            ? `<div class="note info" style="margin:14px 16px 0">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/></svg>
          <div><b>${lancamento.grupos.length} ajustes no NetSuite</b>Contas de CBV diferentes geram documentos separados.</div>
        </div>`
            : '';

    const trilhaHtml = lancamento.trilha
        .map((passo) => `<div class="tstep ${passo.c}"><b>${passo.t}</b><span>${passo.s}</span></div>`)
        .join('');

    $('detCorpo').innerHTML = `${blocoErro}${blocosGrupo}${avisoMultiAjuste}
    <div class="slab" style="padding-top:18px">Trilha do registro</div>
    <div style="padding:0 16px"><div class="trail">${trilhaHtml}</div></div>
    <div style="padding:18px 16px calc(18px + env(safe-area-inset-bottom))">${montarBotoesAcao(lancamento)}</div>`;
}

document.addEventListener('click', (e) => {
    if (!lancamento) return;

    if (e.target.closest('#btnCompartilhar')) {
        toast(`Referência ${lancamento.ref} copiada para o fluxo.`);
        return;
    }

    if (e.target.closest('#btnEstornar')) {
        toast('Estorno disponível via ajuste inverso no NetSuite.');
        return;
    }

    if (e.target.closest('#btnReenviar')) {
        if (state.net === 'off') {
            toast('Sem conexão. Fique online no painel de teste.');
            return;
        }
        confirmarNoNS(lancamento);
        saveState();
        toast(`Enviado: ${lancamento.nsIds.map((x) => x.id).join(', ')}`);
        renderDetalhe();
        return;
    }

    if (e.target.closest('#btnDescartar')) {
        state.fila = state.fila.filter((x) => x.id !== lancamento.id);
        saveState();
        toast('Lançamento descartado.');
        window.location.href = 'fila.html';
    }
});

montarChrome({ activeTab: 'fila', hasTab: false, onChange: renderDetalhe });
renderDetalhe();