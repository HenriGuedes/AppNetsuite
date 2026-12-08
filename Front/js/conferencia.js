'use strict';

import {
    $, CAT, dia, dias, risco, urg, plural,
    getState, saveState, novoLancamento, toast, montarChrome, mostrarRecibo
} from './store.js';

const state = getState();
const params = new URLSearchParams(window.location.search);
const numParam = params.get('to');

// Se o usuário recarregou a página direto com ?to=TO..., reconstrói a conferência
if (!state.conf && numParam) {
    const to = state.tos.find((item) => item.num === numParam);
    if (to) {
        state.conf = {
            to: to.num,
            itens: to.linhas
                .filter((l) => l.exp > l.rec)
                .map((l) => ({ cod: l.cod, esp: l.exp - l.rec, lotes: [] })),
        };
        saveState();
    }
}

if (!state.conf) {
    window.location.href = 'receber.html';
}

function totalRecebidoItem(itemConf) {
    let soma = 0;
    for (const l of itemConf.lotes) {
        soma += l.qtd;
    }
    return soma;
}

// Retorna 'pend' (não conferido), 'ok' (bateu com esperado) ou 'div' (divergente)
function statusItemConf(itemConf) {
    if (itemConf.lotes.length === 0) return 'pend';
    if (totalRecebidoItem(itemConf) === itemConf.esp) return 'ok';
    return 'div';
}

function renderConf() {
    const conf = state.conf;
    if (!conf) return;

    const toObj = state.tos.find((item) => item.num === conf.to);
    $('confN').textContent = conf.to;
    $('confR').textContent = `${toObj ? toObj.origem : 'MATRIZ'} → Unidade Tatuapé`;

    $('listaConf').innerHTML = conf.itens
        .map((itemConf, indice) => {
            const info = CAT[itemConf.cod];
            const st = statusItemConf(itemConf);
            const qtdRec = totalRecebidoItem(itemConf);

            const listaLotes = itemConf.lotes
                .map((l) =>
                    l.lote
                        ? `<div class="lot">
                <span class="ltag mono">${l.lote}</span>
                <span class="lval ${risco(l.val)}">Val. <b>${dia(l.val)}</b>${urg(l.val)}</span>
                <span class="lq mono">${l.qtd}</span>
              </div>`
                        : `<div class="lot"><span class="lval" style="flex:1">Sem controle de lote</span><span class="lq mono">${l.qtd}</span></div>`
                )
                .join('');

            const avisoDivergencia =
                st === 'div'
                    ? `<div class="why warn">Recebido <b>${qtdRec}</b> de <b>${itemConf.esp}</b>. Saldo de <b>${itemConf.esp - qtdRec}</b> volta como “Recebida parcial”.</div>`
                    : '';

            const corBorda = st === 'ok' ? 'ok' : st === 'div' ? 'warn' : 'mute';

            return `<div class="card ${corBorda}">
        <button class="chead" data-conf="${indice}" type="button">
          <div class="cl">
            <div class="ccode mono">${itemConf.cod}</div>
            <div class="cname">${info.nome}</div>
            <div class="cmeta mono">Esperado ${itemConf.esp}${info.lote ? ' · exige lote e validade' : ''}</div>
          </div>
          <div class="cr">
            <div class="cq mono" style="${st === 'pend' ? 'color:var(--rule-strong)' : ''}">${st === 'pend' ? '—' : qtdRec}</div>
            <div class="cu">${st === 'pend' ? 'a conferir' : st === 'ok' ? 'conferido' : 'divergente'}</div>
          </div>
        </button>
        ${itemConf.lotes.length > 0 ? `<div class="cbody" style="display:block">
          ${listaLotes}
          ${info.lote ? `<button style="margin-top:7px;width:100%;min-height:42px;border:1px dashed var(--rule-strong);border-radius:9px;font-size:13px;font-weight:600;color:var(--methylene)" data-conf="${indice}" type="button">+ Outro lote deste item</button>` : ''}
          ${avisoDivergencia}
        </div>` : ''}
      </div>`;
        })
        .join('');

    const conferidos = conf.itens.filter((x) => statusItemConf(x) !== 'pend').length;
    const pct = Math.round((conferidos / conf.itens.length) * 100);
    $('progT').textContent = `${conferidos} de ${conf.itens.length} itens conferidos`;
    $('progP').textContent = pct + '%';
    $('progF').style.width = pct + '%';

    const divergentes = conf.itens.filter((x) => statusItemConf(x) === 'div').length;
    $('divConf').innerHTML =
        divergentes > 0 ? `<b>${divergentes}</b> ${divergentes === 1 ? 'item' : 'itens'}` : 'nenhuma';

    const faltamConferir = conf.itens.length - conferidos;
    $('goConf').disabled = faltamConferir > 0;
    if (faltamConferir > 0) {
        $('goConf').textContent = `Faltam ${faltamConferir} itens`;
    } else if (divergentes > 0) {
        $('goConf').textContent = 'Receber com divergência';
    } else {
        $('goConf').textContent = 'Receber no NetSuite';
    }
}

function abrirFolhaLote(indice, preenchido) {
    const itemConf = state.conf.itens[indice];
    const info = CAT[itemConf.cod];
    const falta = Math.max(0, itemConf.esp - totalRecebidoItem(itemConf));

    const camposLote = info.lote
        ? `<div class="fld" style="padding-left:0;padding-right:0">
        <label for="fLote">Lote</label>
        <input class="mono" id="fLote" value="${preenchido?.lote || ''}" placeholder="A23F91" autocapitalize="characters">
      </div>
      <div class="row2" style="padding:0">
        <div class="fld" style="padding-left:0;padding-right:0">
          <label for="fVal">Validade</label>
          <input type="date" id="fVal" value="${preenchido?.val || ''}">
        </div>
        <div class="fld" style="padding-left:0;padding-right:0">
          <label for="fQtd">Quantidade</label>
          <input type="number" class="mono" id="fQtd" value="${preenchido?.qtd ?? falta}" min="0">
        </div>
      </div>
      <div class="note warn" style="margin:12px 0 0;display:none" id="fWarn"><span></span></div>`
        : `<div class="fld" style="padding-left:0;padding-right:0">
        <label for="fQtd">Quantidade recebida</label>
        <input type="number" class="mono" id="fQtd" value="${falta}" min="0">
      </div>`;

    $('sheet').innerHTML = `
    <h3>${info.nome}</h3>
    <p class="mono" style="font-size:12.5px">${itemConf.cod} · esperado ${itemConf.esp} · falta conferir ${falta}</p>
    ${camposLote}
    <div class="go2" style="margin-top:16px">
      <button data-fechar type="button">Cancelar</button>
      <button class="main" data-salvarlote="${indice}" type="button">Confirmar item</button>
    </div>`;

    $('scrim').classList.add('on');

    const campoValidade = $('fVal');
    if (campoValidade) {
        campoValidade.addEventListener('change', () => {
            const aviso = $('fWarn');
            const r = risco(campoValidade.value);
            if (r === 'ok') {
                aviso.style.display = 'none';
                return;
            }
            aviso.style.display = 'flex';
            aviso.className = 'note ' + (r === 'dead' ? 'bad' : 'warn');
            aviso.querySelector('span').textContent =
                r === 'dead'
                    ? 'Este lote está vencido. Receber marca para quarentena.'
                    : `Vence em ${dias(campoValidade.value)} dias. Será priorizado nas baixas.`;
        });
    }
}

function confirmarRecebimentoTO() {
    const conf = state.conf;
    const to = state.tos.find((item) => item.num === conf.to);
    let teveDivergencia = false;
    let totalUnidades = 0;

    for (const itemConf of conf.itens) {
        const qtdRec = totalRecebidoItem(itemConf);
        totalUnidades += qtdRec;

        const linhaTO = to.linhas.find((l) => l.cod === itemConf.cod);
        if (linhaTO) linhaTO.rec += qtdRec;
        if (qtdRec < itemConf.esp) teveDivergencia = true;

        if (!state.estoque[itemConf.cod]) {
            state.estoque[itemConf.cod] = [];
        }

        for (const loteRec of itemConf.lotes) {
            const loteExistente = state.estoque[itemConf.cod].find((l) => l.lote === loteRec.lote);
            if (loteExistente) {
                loteExistente.qtd += loteRec.qtd;
            } else {
                state.estoque[itemConf.cod].push({
                    lote: loteRec.lote,
                    val: loteRec.val,
                    qtd: loteRec.qtd,
                    bin: '—',
                });
            }
        }
    }

    let saldoRestanteTO = 0;
    for (const linha of to.linhas) {
        saldoRestanteTO += linha.exp - linha.rec;
    }
    to.st = saldoRestanteTO > 0 ? 'parcial' : 'recebida';

    const itensRecebidos = conf.itens
        .filter((x) => totalRecebidoItem(x) > 0)
        .map((x) => ({ cod: x.cod, qtd: totalRecebidoItem(x), lotes: x.lotes }));

    const reg = novoLancamento({
        tipo: 'recebimento',
        titulo: `${conf.to} · ${plural(conf.itens.length, 'item', 'itens')}`,
        custo: null,
        grupos: [{ conta: null, itens: itensRecebidos }],
    });

    state.conf = null;
    saveState();

    mostrarRecibo({
        cls: reg.st === 'ok' ? 'ok' : 'wait',
        titulo: reg.st === 'ok' ? 'Recebimento lançado' : 'Salvo no aparelho',
        sub: teveDivergencia
            ? `Saldo de ${saldoRestanteTO} un. volta para a TO como “Recebida parcial”.`
            : 'Lote e validade entraram no estoque da unidade.',
        linhas: [
            ['TO', conf.to],
            ['Unidades recebidas', totalUnidades],
            ['Situação da TO', saldoRestanteTO > 0 ? 'Recebida parcial' : 'Recebida'],
        ],
        rodape: reg.ref,
        botao: 'Voltar para Receber',
        depois() {
            window.location.href = 'receber.html';
        },
    });
}

$('btnScanGs1').addEventListener('click', () => {
    const idxPendente = state.conf.itens.findIndex((x) => statusItemConf(x) === 'pend');
    if (idxPendente < 0) {
        toast('Todos os itens já foram conferidos.');
        return;
    }

    const itemAtual = state.conf.itens[idxPendente];
    if (!CAT[itemAtual.cod].lote) {
        abrirFolhaLote(idxPendente);
        return;
    }

    const letras = ['K', 'L', 'M', 'N', 'P'];
    const validades = ['2027-03-31', '2027-08-31', '2026-12-20', '2028-05-31'];
    const letra = letras[Math.floor(Math.random() * letras.length)];
    const numero = Math.floor(Math.random() * 9000 + 1000);
    const valAleatoria = validades[Math.floor(Math.random() * validades.length)];

    abrirFolhaLote(idxPendente, {
        lote: letra + numero,
        val: valAleatoria,
        qtd: itemAtual.esp,
    });
});

document.addEventListener('click', (e) => {
    const confBtn = e.target.closest('[data-conf]');
    if (confBtn) {
        abrirFolhaLote(Number(confBtn.dataset.conf));
        return;
    }

    const salvarBtn = e.target.closest('[data-salvarlote]');
    if (salvarBtn) {
        const idx = Number(salvarBtn.dataset.salvarlote);
        const itemConf = state.conf.itens[idx];
        const info = CAT[itemConf.cod];
        const qtd = Math.max(0, parseInt($('fQtd').value, 10) || 0);

        if (info.lote) {
            const loteTxt = ($('fLote').value || '').trim().toUpperCase();
            const valTxt = $('fVal').value;
            if (!loteTxt || !valTxt || qtd <= 0) {
                toast('Preencha lote, validade e quantidade.');
                return;
            }
            itemConf.lotes.push({ lote: loteTxt, val: valTxt, qtd });
        } else {
            itemConf.lotes = [{ lote: null, val: null, qtd }];
        }

        saveState();
        $('scrim').classList.remove('on');
        renderConf();
    }
});

$('goConf').addEventListener('click', confirmarRecebimentoTO);

montarChrome({ activeTab: 'receber', hasTab: false, onChange: renderConf });
renderConf();