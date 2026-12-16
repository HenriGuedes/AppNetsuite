'use strict';

import { $, CAT, getState, saveState, saldoDe as saldoStore, aCaminho as aCaminhoStore, vibra, montarChrome } from './store.js';

// ============================================================================
// 1. CONFIGURAÇÃO E ESTADO INICIAL
// ============================================================================

const API_URL = 'http://localhost:3003';
// Deixe '' para mostrar todas as localidades vindas da API ou coloque o ID (ex.: '102')
const LOCATION_ID = '102';

const state = getState();
if (!Array.isArray(state.pedido)) state.pedido = [];

const catalogoAtivo = { ...CAT };
const saldosApi = {};
const aCaminhoApi = {};
const sugestaoApi = {};
const urgenteApi = {};
let usandoApi = false;

// ============================================================================
// 2. HELPERS DE CHAVE E LEITURA DE DADOS
// ============================================================================

function chaveItem(cod, localidadeId = '') {
    const c = String(cod || '').trim();
    const l = String(localidadeId || '').trim();
    return l ? `${c}__${l}` : c;
}

function buscarItemPedido(chave) {
    return state.pedido.find((item) => (item.chave || item.cod) === chave);
}

function getSaldo(chave) {
    if (usandoApi && chave in saldosApi) return saldosApi[chave];
    const baseCod = catalogoAtivo[chave]?.codExibicao || chave.split('__')[0];
    return saldoStore(baseCod);
}

function getACaminho(chave) {
    if (usandoApi && chave in aCaminhoApi) return aCaminhoApi[chave];
    const baseCod = catalogoAtivo[chave]?.codExibicao || chave.split('__')[0];
    return aCaminhoStore(baseCod);
}

// ============================================================================
// 3. INTEGRAÇÃO COM A API (/reposicao)
// ============================================================================

function aplicarDadosReposicao(dadosApi) {
    const itensBrutos = Array.isArray(dadosApi?.itens) ? dadosApi.itens : [];
    // Se a API voltou vazia (ex.: TOTAL: 0), não faz nada para não limpar a tela
    if (!dadosApi?.ok || itensBrutos.length === 0) return;

    const itensFiltrados = LOCATION_ID
        ? itensBrutos.filter((i) => !i.localidadeId || String(i.localidadeId) === String(LOCATION_ID))
        : itensBrutos;

    if (itensFiltrados.length === 0) return;

    usandoApi = true;

    for (const item of itensFiltrados) {
        const idReal = String(item.id || item.codigo || '').trim();
        if (!idReal) continue;

        const locId = String(item.localidadeId || '').trim();
        const locNome = String(item.localidade || '').trim();
        const chave = chaveItem(idReal, locId);

        const nomeCompleto = String(item.codigo || item.nome || idReal).trim();
        const refSecundaria = String(item.nome || '').trim();
        const codExibicao =
            refSecundaria && refSecundaria !== nomeCompleto
                ? `${idReal} · ${refSecundaria}`
                : idReal;

        const base = catalogoAtivo[chave] || catalogoAtivo[idReal] || {};
        const ponto = Number(item.ponto ?? base.min ?? 0) || 0;
        const seguranca = Number(item.seguranca ?? base.seguranca ?? 0) || 0;
        const idealBruto = Number(item.ideal ?? base.ideal ?? 0) || 0;
        const ideal =
            idealBruto > 0
                ? idealBruto
                : seguranca > ponto
                  ? seguranca
                  : ponto > 0
                    ? ponto * 2
                    : 0;

        catalogoAtivo[chave] = {
            ...base,
            id: idReal,
            codExibicao,
            nome: nomeCompleto,
            localidade: locNome || base.localidade || '',
            localidadeId: locId || base.localidadeId || '',
            un: item.un || base.un || 'un',
            min: ponto,
            seguranca,
            ideal,
        };

        saldosApi[chave] = Number(item.saldo ?? 0) || 0;
        aCaminhoApi[chave] = Number(item.aCaminho ?? 0) || 0;
        sugestaoApi[chave] = Number(item.sugestao ?? 0) || 0;
        urgenteApi[chave] = String(item.status || '').toLowerCase() === 'urgente';
    }
}

async function carregarReposicaoDaApi() {
    try {
        const params = new URLSearchParams();
        if (LOCATION_ID) params.set('locationId', LOCATION_ID);
        const url = `${API_URL}/reposicao${params.toString() ? `?${params.toString()}` : ''}`;

        const resp = await fetch(url);
        if (!resp.ok) return;

        const dados = await resp.json();
        aplicarDadosReposicao(dados);
    } catch (err) {
        console.warn('Não foi possível carregar /reposicao, usando dados locais:', err);
    }
}

// ============================================================================
// 4. CÁLCULO DE SUGESTÕES DE REPOSIÇÃO
// ============================================================================

function calcularSugestoes() {
    const lista = [];

    for (const chave of Object.keys(catalogoAtivo)) {
        const info = catalogoAtivo[chave];
        const saldo = getSaldo(chave);
        const vindo = getACaminho(chave);
        const ponto = Number(info.min || 0);
        const ideal = Number(info.ideal || 0);
        const limite = ponto > 0 ? ponto : Number(info.seguranca || 0);

        const sugApi = usandoApi && chave in sugestaoApi ? sugestaoApi[chave] : 0;
        const calculado = Math.max(0, Math.ceil(ideal - saldo - vindo));
        const sugeridoBase = sugApi > 0 ? Math.max(0, sugApi - vindo) : calculado;
        // Se o item está zerado (saldo === 0) e sem nada a caminho, garante sugestão >= 1
        const sugerido = sugeridoBase > 0 ? sugeridoBase : saldo === 0 && vindo === 0 ? 1 : 0;

        const atingiuLimite =
            (limite > 0 && saldo <= limite) ||
            (usandoApi && urgenteApi[chave]) ||
            saldo === 0;

        if (atingiuLimite && sugerido > 0) {
            lista.push({
                chave,
                cod: info.codExibicao || info.id || chave,
                nome: info.nome || chave,
                localidade: info.localidade || '',
                saldo,
                ponto,
                ideal,
                aCaminho: vindo,
                sugerido,
                zerado: saldo === 0,
            });
        }
    }

    return lista.sort((a, b) => {
        if (a.zerado && !b.zerado) return -1;
        if (!a.zerado && b.zerado) return 1;
        const baseA = a.ponto || a.ideal || 1;
        const baseB = b.ponto || b.ideal || 1;
        return a.saldo / baseA - b.saldo / baseB;
    });
}

// ============================================================================
// 5. RENDERIZAÇÃO DA TELA
// ============================================================================

function atualizarResumoRodape() {
    const itens = state.pedido || [];
    let totalUnidades = 0;
    for (const item of itens) {
        totalUnidades += Number(item.qtd || 0);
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
                const info = catalogoAtivo[s.chave] || {};
                const un = info.un || 'un';
                const noPedido = buscarItemPedido(s.chave);

                const flags = [];
                if (s.localidade) flags.push(`<span class="flag calm">${s.localidade}</span>`);
                if (s.zerado) flags.push('<span class="flag zero">Zerado</span>');
                if (s.aCaminho > 0) flags.push(`<span class="flag calm">${s.aCaminho} a caminho</span>`);

                const explicacao =
                    s.aCaminho > 0
                        ? `<div class="why calm">Ideal <b>${s.ideal}</b> − saldo <b>${s.saldo}</b> − <b>${s.aCaminho}</b> a caminho = <b>${s.sugerido}</b></div>`
                        : `<div class="why">Ideal <b>${s.ideal}</b> − saldo <b>${s.saldo}</b> = repor <b>${s.sugerido}</b> ${un}${s.sugerido === 1 ? '' : 's'}</div>`;

                const controleQtd = noPedido
                    ? `<div class="step3">
              <button class="stp" data-smenos="${s.chave}" type="button">−</button>
              <input class="qin mono" type="number" min="1" value="${noPedido.qtd}" data-sqtd="${s.chave}">
              <button class="stp" data-smais="${s.chave}" type="button">+</button>
            </div>`
                    : `<button class="plus" data-sadd="${s.chave}" type="button" aria-label="Adicionar">+</button>`;

                return `<div class="card ${s.zerado ? 'bad' : ''}">
          <div class="ctop">
            <div class="cpad">
              <div class="ccode mono">${s.cod}</div>
              <div class="cname">${s.nome}</div>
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

// ============================================================================
// 6. BUSCA E EVENTOS DE INTERAÇÃO
// ============================================================================

$('qSol').addEventListener('input', (e) => {
    const termo = e.target.value.trim();
    if (termo.length < 2) {
        $('resSol').innerHTML = '';
        return;
    }

    const jaSugeridos = calcularSugestoes().map((s) => s.chave);
    const hits = Object.keys(catalogoAtivo)
        .filter((chave) => {
            const info = catalogoAtivo[chave];
            const codExib = info.codExibicao || info.id || chave;
            return (
                (casa(info.nome, termo) || casa(codExib, termo) || casa(info.localidade, termo)) &&
                !buscarItemPedido(chave) &&
                !jaSugeridos.includes(chave)
            );
        })
        .slice(0, 5);

    $('resSol').innerHTML = hits
        .map((chave) => {
            const info = catalogoAtivo[chave];
            const codExib = info.codExibicao || info.id || chave;
            const locLabel = info.localidade ? ` · ${info.localidade}` : '';
            return `<button class="ritem" data-sadd="${chave}" type="button">
        <div style="flex:1;min-width:0">
          <div class="ccode mono">${codExib}${locLabel}</div>
          <div style="font-size:15px;font-weight:500">${info.nome}</div>
          <div class="mono" style="font-size:12px;color:var(--ink-soft);margin-top:2px">Saldo ${getSaldo(chave)} · ideal ${info.ideal || 0}</div>
        </div>
        <span style="font-size:24px;color:var(--methylene)">+</span>
      </button>`;
        })
        .join('');
});

document.addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-sadd]');
    if (addBtn) {
        const chave = addBtn.dataset.sadd;
        const info = catalogoAtivo[chave] || {};
        const sugItem = calcularSugestoes().find((x) => x.chave === chave);
        const qtdPadrao = sugItem
            ? sugItem.sugerido
            : Math.max(1, (info.ideal || 0) - getSaldo(chave));

        state.pedido.push({
            chave,
            cod: info.codExibicao || info.id || chave,
            nome: info.nome || chave,
            localidade: info.localidade || '',
            qtd: qtdPadrao,
        });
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
        const chave = menosBtn.dataset.smenos;
        const item = buscarItemPedido(chave);
        if (item) {
            if (item.qtd > 1) {
                item.qtd -= 1;
            } else {
                state.pedido = state.pedido.filter((x) => (x.chave || x.cod) !== chave);
            }
            saveState();
            renderSolicitar();
        }
    }
});

document.addEventListener('input', (e) => {
    const chave = e.target.dataset.sqtd;
    if (!chave) return;
    const item = buscarItemPedido(chave);
    if (!item) return;
    item.qtd = Math.max(1, parseInt(e.target.value, 10) || 1);
    saveState();
    atualizarResumoRodape();
});

$('goSol').addEventListener('click', () => {
    if (state.pedido.length === 0) return;
    window.location.href = 'revisar-pedido.html';
});

// ============================================================================
// 7. INICIALIZAÇÃO
// ============================================================================

async function iniciar() {
    montarChrome({ activeTab: 'solicitar', hasTab: true, onChange: renderSolicitar });
    renderSolicitar();
    await carregarReposicaoDaApi();
    renderSolicitar();
}

iniciar();