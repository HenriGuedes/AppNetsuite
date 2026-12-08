'use strict';

import { $, CAT, casa, getState, saveState, saldoDe, aCaminho, vibra, montarChrome } from './store.js';

const state = getState();

function buscarItemPedido(cod) {
    return state.pedido.find((item) => item.cod === cod);
}

// Calcula quais itens atingiram o ponto de reposição e quanto falta pedir
function calcularSugestoes() {
    const lista = [];

    for (const cod of Object.keys(CAT)) {
        const info = CAT[cod];
        const saldo = saldoDe(cod);
        const vindo = aCaminho(cod);
        const sugerido = Math.max(0, Math.ceil(info.ideal - saldo - vindo));

        if (saldo <= info.min && sugerido > 0) {
            lista.push({
                cod,
                saldo,
                ponto: info.min,
                ideal: info.ideal,
                aCaminho: vindo,
                sugerido,
                zerado: saldo === 0,
            });
        }
    }

    return lista.sort((a, b) => {
        if (a.zerado && !b.zerado) return -1;
        if (!a.zerado && b.zerado) return 1;
        return a.saldo / (a.ponto || 1) - b.saldo / (b.ponto || 1);
    });
}

function atualizarResumoRodape() {
    const itens = state.pedido || [];
    let totalUnidades = 0;
    for (const item of itens) {
        totalUnidades += item.qtd;
    }

    const el = $('totSol');
    if (itens.length === 0) {
        el.className = 'totv vazio';
        el.textContent = 'nenhum item';
    } else {
        el.className = 'totv';
        el.innerHTML = `<b>${itens.length}</b> ${itens.length === 1 ? 'item' : 'itens'} · <b>${totalUnidades}</b> un.`;
    }

    $('goSol').disabled = itens.length === 0;
}

function renderSolicitar() {
    const sugestoes = calcularSugestoes();

    if (sugestoes.length === 0) {
        $('listaSug').innerHTML = `<div class="empty">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m5 13 4.5 4.5L19 7"/></svg>
      <p><b>Nada a repor agora</b>Nenhum item chegou ao ponto de reposição ou o saldo já está a caminho.</p>
    </div>`;
    } else {
        $('listaSug').innerHTML = sugestoes
            .map((s) => {
                const info = CAT[s.cod];
                const noPedido = buscarItemPedido(s.cod);

                const flags = [];
                if (s.zerado) flags.push('<span class="flag zero">Zerado</span>');
                if (s.aCaminho > 0) flags.push(`<span class="flag calm">${s.aCaminho} a caminho</span>`);

                const explicacao =
                    s.aCaminho > 0
                        ? `<div class="why calm">Ideal <b>${s.ideal}</b> − saldo <b>${s.saldo}</b> − <b>${s.aCaminho}</b> a caminho = <b>${s.sugerido}</b></div>`
                        : `<div class="why">Ideal <b>${s.ideal}</b> − saldo <b>${s.saldo}</b> = repor <b>${s.sugerido}</b> ${info.un}${s.sugerido === 1 ? '' : 's'}</div>`;

                const controleQtd = noPedido
                    ? `<div class="step3">
              <button class="stp" data-smenos="${s.cod}" type="button">−</button>
              <input class="qin mono" type="number" min="1" value="${noPedido.qtd}" data-sqtd="${s.cod}">
              <button class="stp" data-smais="${s.cod}" type="button">+</button>
            </div>`
                    : `<button class="plus" data-sadd="${s.cod}" type="button" aria-label="Adicionar">+</button>`;

                return `<div class="card ${s.zerado ? 'bad' : ''}">
          <div class="ctop">
            <div class="cpad">
              <div class="ccode mono">${s.cod}</div>
              <div class="cname">${info.nome}</div>
              <div class="cmeta mono"><span>Saldo <b>${s.saldo}</b> · ponto <b>${s.ponto}</b></span>${flags.join('')}</div>
            </div>
            ${controleQtd}
          </div>
          ${explicacao}
        </div>`;
            })
            .join('');
    }

    $('gZero').textContent = String(sugestoes.filter((s) => s.zerado).length);
    $('gSug').textContent = String(sugestoes.length);
    $('gVindo').textContent = String(sugestoes.filter((s) => s.aCaminho > 0).length);

    atualizarResumoRodape();
}

$('qSol').addEventListener('input', (e) => {
    const termo = e.target.value.trim();
    if (termo.length < 2) {
        $('resSol').innerHTML = '';
        return;
    }

    const jaSugeridos = calcularSugestoes().map((s) => s.cod);
    const hits = Object.keys(CAT)
        .filter(
            (cod) =>
                (casa(CAT[cod].nome, termo) || casa(cod, termo)) &&
                !buscarItemPedido(cod) &&
                !jaSugeridos.includes(cod)
        )
        .slice(0, 5);

    $('resSol').innerHTML = hits
        .map((cod) => {
            const info = CAT[cod];
            return `<button class="ritem" data-sadd="${cod}" type="button">
        <div style="flex:1;min-width:0">
          <div class="ccode mono">${cod}</div>
          <div style="font-size:15px;font-weight:500">${info.nome}</div>
          <div class="mono" style="font-size:12px;color:var(--ink-soft);margin-top:2px">Saldo ${saldoDe(cod)} · ideal ${info.ideal}</div>
        </div>
        <span style="font-size:24px;color:var(--methylene)">+</span>
      </button>`;
        })
        .join('');
});

document.addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-sadd]');
    if (addBtn) {
        const cod = addBtn.dataset.sadd;
        const sugItem = calcularSugestoes().find((x) => x.cod === cod);
        const qtdPadrao = sugItem ? sugItem.sugerido : Math.max(1, CAT[cod].ideal - saldoDe(cod));

        state.pedido.push({ cod, qtd: qtdPadrao });
        saveState();
        $('qSol').value = '';
        $('resSol').innerHTML = '';
        renderSolicitar();
        vibra(12);
        return;
    }

    const maisBtn = e.target.closest('[data-smais]');
    if (maisBtn) {
        const item = buscarItemPedido(maisBtn.dataset.smais);
        if (item) {
            item.qtd += 1;
            saveState();
            renderSolicitar();
        }
        return;
    }

    const menosBtn = e.target.closest('[data-smenos]');
    if (menosBtn) {
        const cod = menosBtn.dataset.smenos;
        const item = buscarItemPedido(cod);
        if (item) {
            if (item.qtd > 1) {
                item.qtd -= 1;
            } else {
                state.pedido = state.pedido.filter((x) => x.cod !== cod);
            }
            saveState();
            renderSolicitar();
        }
    }
});

document.addEventListener('input', (e) => {
    const cod = e.target.dataset.sqtd;
    if (!cod) return;
    const item = buscarItemPedido(cod);
    if (!item) return;
    item.qtd = Math.max(1, parseInt(e.target.value, 10) || 1);
    saveState();
    atualizarResumoRodape();
});

$('goSol').addEventListener('click', () => {
    if (state.pedido.length === 0) return;
    window.location.href = 'revisar-pedido.html';
});

montarChrome({ activeTab: 'solicitar', hasTab: true, onChange: renderSolicitar });
renderSolicitar();