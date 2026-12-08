'use strict';

export const HOJE = new Date(2026, 10, 26); // 26/11/2026
const CHAVE_STORAGE = 'estoque_unidades_prototipo_v1';

// Atalho simples para pegar elemento pelo id
export function $(id) {
    return document.getElementById(id);
}

// Formata número como moeda brasileira
export function brl(valor) {
    const num = Number(valor || 0);
    return 'R$ ' + num.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

// Formata AAAA-MM-DD para DD/MM/AAAA
export function dia(iso) {
    if (!iso) return '—';
    const partes = iso.split('-');
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

// Formata AAAA-MM-DD para MM/AAAA
export function mesAno(iso) {
    if (!iso) return '—';
    const partes = iso.split('-');
    return `${partes[1]}/${partes[0]}`;
}

// Quantos dias faltam (ou passaram, se negativo) até a validade
export function dias(iso) {
    if (!iso) return 9999;
    const alvo = new Date(iso + 'T12:00:00');
    return Math.round((alvo - HOJE) / 86400000);
}

// Classifica o risco da validade: 'dead' (vencido), 'near' (até 60 dias) ou 'ok'
export function risco(iso) {
    if (!iso) return 'ok';
    const d = dias(iso);
    if (d < 0) return 'dead';
    if (d <= 60) return 'near';
    return 'ok';
}

export function txtVal(iso) {
    const d = dias(iso);
    if (d < 0) return `vencido há ${-d} d`;
    if (d <= 60) return `vence em ${d} d`;
    return `vence ${mesAno(iso)}`;
}

// Só mostra complemento de validade quando há alerta
export function urg(iso) {
    return risco(iso) === 'ok' ? '' : ' · ' + txtVal(iso);
}

export function isoHoje() {
    return HOJE.toISOString().slice(0, 10);
}

export function hhmm() {
    return new Date().toTimeString().slice(0, 5);
}

export function plural(qtd, singular, pluralTxt) {
    return `${qtd} ${qtd === 1 ? singular : pluralTxt}`;
}

// Remove acentos para facilitar busca rápida
function semAcento(texto) {
    return String(texto).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function casa(texto, termo) {
    return semAcento(texto).includes(semAcento(termo));
}

export const CAT = {
    'REA-1120': { nome: 'Reagente Hemoglobina 500 ml', un: 'frasco', custo: 189.0, min: 6, ideal: 12, lote: true, conta: '5-0001 Consumo Laboratório' },
    'REA-1133': { nome: 'Reagente Glicose 1 L', un: 'frasco', custo: 142.0, min: 4, ideal: 10, lote: true, conta: '5-0001 Consumo Laboratório' },
    'REA-1140': { nome: 'Reagente Colesterol 250 ml', un: 'frasco', custo: 96.0, min: 4, ideal: 10, lote: true, conta: '5-0001 Consumo Laboratório' },
    'QUI-0847': { nome: 'Álcool 70% — 1000 ml', un: 'frasco', custo: 12.5, min: 20, ideal: 40, lote: true, conta: '5-0014 Material de Apoio' },
    'CON-0310': { nome: 'Tubo EDTA 4 ml', un: 'unidade', custo: 1.4, min: 300, ideal: 900, lote: true, conta: '5-0001 Consumo Laboratório' },
    'CON-0311': { nome: 'Ponteira 200 µl — cx 1000', un: 'caixa', custo: 74.0, min: 12, ideal: 24, lote: false, conta: '5-0014 Material de Apoio' },
    'MAT-2301': { nome: 'Luva nitrílica M — par', un: 'par', custo: 0.85, min: 150, ideal: 400, lote: false, conta: '5-0014 Material de Apoio' },
    'MAT-2302': { nome: 'Luva nitrílica G — par', un: 'par', custo: 0.85, min: 60, ideal: 160, lote: false, conta: '5-0014 Material de Apoio' },
    'EPI-4501': { nome: 'Máscara N95 — unidade', un: 'unidade', custo: 8.3, min: 30, ideal: 60, lote: false, conta: '5-0014 Material de Apoio' },
};

function estadoInicial() {
    return {
        net: 'on',
        falharProximo: false,
        urgencia: 'rotina',
        obsSol: '',
        baixa: [], // array de { cod, qtd, manual }
        pedido: [], // array de { cod, qtd }
        conf: null,
        seq: { to: 2925, fila: 400, ns: 48300 },
        estoque: {
            'REA-1120': [
                { lote: 'A23F91', val: '2026-12-18', qtd: 4, bin: 'A-04-02' },
                { lote: 'B41K07', val: '2027-04-30', qtd: 9, bin: 'A-04-03' },
            ],
            'REA-1133': [
                { lote: 'G77D12', val: '2026-10-31', qtd: 2, bin: 'A-05-01' },
                { lote: 'H02E55', val: '2027-02-28', qtd: 6, bin: 'A-05-02' },
            ],
            'QUI-0847': [
                { lote: 'Q1188', val: '2026-12-05', qtd: 12, bin: 'B-01-04' },
                { lote: 'Q1204', val: '2027-06-30', qtd: 33, bin: 'B-01-05' },
            ],
            'CON-0310': [
                { lote: 'T5519', val: '2027-09-30', qtd: 480, bin: 'C-02-01' },
                { lote: 'T5603', val: '2028-01-31', qtd: 900, bin: 'C-02-02' },
            ],
            'CON-0311': [{ lote: null, val: null, qtd: 9, bin: 'C-03-01' }],
            'MAT-2301': [{ lote: null, val: null, qtd: 280, bin: 'D-01-01' }],
            'EPI-4501': [{ lote: null, val: null, qtd: 12, bin: 'D-02-01' }],
            'MAT-2302': [{ lote: null, val: null, qtd: 64, bin: 'D-01-02' }],
            'REA-1140': [],
        },
        tos: [
            {
                num: 'TO2899', st: 'transito', origem: 'MATRIZ', emissao: '2026-11-24', urg: 'PEDIDO DA SEMANA',
                linhas: [
                    { cod: 'REA-1120', ped: 6, exp: 6, rec: 0 },
                    { cod: 'CON-0310', ped: 600, exp: 600, rec: 0 },
                    { cod: 'MAT-2301', ped: 200, exp: 200, rec: 0 },
                    { cod: 'EPI-4501', ped: 20, exp: 20, rec: 0 },
                ],
            },
            {
                num: 'TO2915', st: 'transito', origem: 'MATRIZ', emissao: '2026-11-25', urg: 'Pedido de urgência IMUNOLOGIA',
                linhas: [
                    { cod: 'REA-1133', ped: 4, exp: 4, rec: 0 },
                    { cod: 'CON-0311', ped: 6, exp: 6, rec: 0 },
                ],
            },
            {
                num: 'TO2918', st: 'atender', origem: 'MATRIZ', emissao: '2026-11-25', urg: 'Pedido de rotina',
                linhas: [{ cod: 'QUI-0847', ped: 24, exp: 0, rec: 0 }],
            },
        ],
        fila: [],
    };
}

function carregarEstado() {
    try {
        const salvo = localStorage.getItem(CHAVE_STORAGE);
        if (!salvo) return estadoInicial();
        return Object.assign(estadoInicial(), JSON.parse(salvo));
    } catch (err) {
        return estadoInicial();
    }
}

let state = carregarEstado();

export function getState() {
    return state;
}

export function saveState() {
    try {
        localStorage.setItem(CHAVE_STORAGE, JSON.stringify(state));
    } catch (err) {
        // Se o navegador bloquear storage, segue em memória
    }
    atualizarBadges();
}

export function resetState() {
    state = estadoInicial();
    saveState();
}

// Lotes com saldo maior que zero
export function lotesDe(cod) {
    const lista = state.estoque[cod] || [];
    return lista.filter((lote) => lote.qtd > 0);
}

// Soma total do saldo do item na unidade
export function saldoDe(cod) {
    let total = 0;
    for (const lote of lotesDe(cod)) {
        total += lote.qtd;
    }
    return total;
}

// Ordena lotes por validade mais próxima (FEFO: First Expired, First Out)
export function fefo(cod) {
    return [...lotesDe(cod)].sort((a, b) => {
        const valA = a.val || '9999-12-31';
        const valB = b.val || '9999-12-31';
        return valA.localeCompare(valB);
    });
}

// Risco geral do item: 'zero', 'dead', 'near' ou 'ok'
export function riscoDe(cod) {
    const lotes = lotesDe(cod);
    if (lotes.length === 0) return 'zero';

    let temVencido = false;
    let temProximo = false;

    for (const lote of lotes) {
        const r = risco(lote.val);
        if (r === 'dead') temVencido = true;
        if (r === 'near') temProximo = true;
    }

    if (temVencido) return 'dead';
    if (temProximo) return 'near';
    return 'ok';
}

// Separa a quantidade desejada entre os lotes disponíveis
export function alocar(cod, qtdDesejada, permitirVencido = false) {
    const escolhidos = [];
    let faltando = qtdDesejada;

    for (const lote of fefo(cod)) {
        if (faltando <= 0) break;
        if (!permitirVencido && lote.val && risco(lote.val) === 'dead') continue;

        const usar = Math.min(faltando, lote.qtd);
        escolhidos.push({ lote: lote.lote, val: lote.val, qtd: usar });
        faltando -= usar;
    }

    return { lotes: escolhidos, falta: faltando };
}

// Quantidade do item que já está em TO aberta (não recebida/cancelada)
export function aCaminho(cod) {
    let total = 0;
    for (const to of state.tos) {
        if (to.st === 'recebida' || to.st === 'cancelada') continue;
        for (const linha of to.linhas) {
            if (linha.cod === cod) {
                total += Math.max(0, linha.ped - linha.rec);
            }
        }
    }
    return total;
}

// Agrupa itens por conta contábil para gerar ajustes separados no NetSuite
export function agruparPorConta(itens) {
    const grupos = [];

    for (const item of itens) {
        const conta = CAT[item.cod].conta;
        let grupo = grupos.find((g) => g.conta === conta);
        if (!grupo) {
            grupo = { conta: conta, itens: [] };
            grupos.push(grupo);
        }
        grupo.itens.push(item);
    }

    return grupos;
}

export function confirmarNoNS(reg) {
    reg.st = 'ok';
    const baseGrupos = reg.grupos && reg.grupos.length > 0 ? reg.grupos : [{ conta: null, itens: [] }];

    reg.nsIds = baseGrupos.map((g) => ({
        id: 'IA-' + ++state.seq.ns,
        conta: g.conta,
        itens: g.itens,
    }));

    reg.ref = reg.nsIds.map((x) => `NETSUITE ${x.id}`).join(' · ');
    reg.trilha = reg.trilha.filter((passo) => passo.c === 'done');
    reg.trilha.push({ c: 'done', t: 'Enviado ao NetSuite', s: `Hoje, ${hhmm()}` });
    reg.trilha.push({
        c: 'done',
        t: `Confirmado — ${reg.nsIds.map((x) => x.id).join(', ')}`,
        s: 'Custo contabilizado',
    });
}

export function novoLancamento({ tipo, titulo, detalhe, custo, grupos }) {
    const id = 'F-' + ++state.seq.fila;
    const offline = state.net === 'off';

    let statusInicial = 'ok';
    if (offline) {
        statusInicial = 'pend';
    } else if (state.falharProximo) {
        statusInicial = 'erro';
    }

    const reg = {
        id,
        tipo,
        titulo,
        detalhe,
        custo,
        grupos,
        quando: hhmm(),
        ref: `FILA ${id}`,
        st: statusInicial,
        nsIds: [],
        trilha: [
            { c: 'done', t: 'Capturado no aparelho', s: `Hoje, ${hhmm()} · Tablet 02` },
            { c: 'done', t: 'Salvo na fila local', s: `Hoje, ${hhmm()}${offline ? ' · sem conexão' : ''}` },
        ],
    };

    if (reg.st === 'ok') {
        confirmarNoNS(reg);
    } else if (reg.st === 'erro') {
        state.falharProximo = false;
        reg.erro = 'O NetSuite recusou: o item REA-1133 foi desativado em 14/07 e não aceita movimentação.';
        reg.trilha.push({ c: 'done', t: 'Enviado ao NetSuite', s: `Hoje, ${hhmm()} · 1 tentativa` });
        reg.trilha.push({ c: 'bad', t: 'Recusado pelo NetSuite', s: `Hoje, ${hhmm()} · item inativo` });
    } else {
        reg.trilha.push({ c: 'now', t: 'Aguardando envio', s: 'Sem conexão' });
        reg.trilha.push({ c: 'wait', t: 'Envio ao NetSuite', s: 'Automático quando a rede voltar' });
    }

    state.fila.push(reg);
    saveState();
    return reg;
}

let timerToast;
export function toast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(timerToast);
    timerToast = setTimeout(() => el.classList.remove('on'), 2600);
}

export function vibra(padrao) {
    if (navigator.vibrate) navigator.vibrate(padrao);
}

export function atualizarBadges() {
    document.body.dataset.net = state.net;
    if ($('netTxt')) {
        $('netTxt').textContent = state.net === 'on' ? 'Online' : 'Offline';
    }

    const chegando = state.tos.filter((t) => t.st === 'transito' || t.st === 'parcial').length;
    if ($('bdgReceber')) {
        $('bdgReceber').textContent = chegando > 0 ? String(chegando) : '';
        $('bdgReceber').dataset.n = String(chegando);
    }

    const pendentes = state.fila.filter((f) => f.st !== 'ok').length;
    if ($('bdgFila')) {
        $('bdgFila').textContent = pendentes > 0 ? String(pendentes) : '';
        $('bdgFila').dataset.n = String(pendentes);
    }
}

function executarAcaoDemo(acao, onChange) {
    $('dpanel').classList.remove('on');

    if (acao === 'online' || acao === 'offline') {
        state.net = acao === 'online' ? 'on' : 'off';
        saveState();
        if (onChange) onChange();
        toast(acao === 'online' ? 'Conectado.' : 'Modo offline. Os lançamentos ficam na fila.');
        return;
    }

    if (acao === 'aprovar') {
        let qtdAprovadas = 0;
        for (const to of state.tos) {
            if (to.st === 'aprovacao') {
                to.st = 'atender';
                qtdAprovadas += 1;
            }
        }
        saveState();
        if (onChange) onChange();
        toast(qtdAprovadas > 0 ? `${plural(qtdAprovadas, 'TO aprovada', 'TOs aprovadas')} pelo armazém.` : 'Nenhuma TO pendente.');
        return;
    }

    if (acao === 'expedir') {
        const aprovadas = state.tos.filter((t) => t.st === 'atender');
        for (const to of aprovadas) {
            to.st = 'transito';
            for (const linha of to.linhas) {
                linha.exp = linha.ped;
            }
        }
        saveState();
        if (onChange) onChange();
        toast(aprovadas.length > 0 ? `${plural(aprovadas.length, 'TO expedida', 'TOs expedidas')}. Veja em Receber.` : 'Nenhuma TO aprovada.');
        return;
    }

    if (acao === 'sync') {
        if (state.net === 'off') {
            toast('Sem conexão. Fique online primeiro.');
            return;
        }
        const pendentes = state.fila.filter((f) => f.st !== 'ok');
        for (const item of pendentes) {
            confirmarNoNS(item);
        }
        saveState();
        if (onChange) onChange();
        toast(pendentes.length > 0 ? `${plural(pendentes.length, 'lançamento sincronizado', 'lançamentos sincronizados')}.` : 'Nada pendente.');
        return;
    }

    if (acao === 'falhar') {
        state.falharProximo = true;
        saveState();
        toast('O próximo envio vai falhar para testar o erro.');
        return;
    }

    if (acao === 'reset') {
        resetState();
        if (onChange) onChange();
        toast('Estado reiniciado.');
    }
}

export function montarChrome({ activeTab, hasTab = true, onChange }) {
    const shell = document.querySelector('.shell');
    if (!shell) return;

    const topbar = document.createElement('header');
    topbar.className = 'topbar';
    topbar.innerHTML = `
    <div class="unit">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>
      <div>Unidade Tatuapé<div class="who">ANA.RIBEIRO · Tablet 02</div></div>
    </div>
    <div class="sync"><i class="dot"></i><span id="netTxt">Online</span></div>`;

    const hazard = document.createElement('div');
    hazard.className = 'hazard';
    hazard.innerHTML = `<div class="hazard-in">
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#8A5D02" stroke-width="2.2" style="flex:none;margin-top:1px"><path d="M12 9v5M12 17.5v.01"/><path d="M10.3 3.9 2.4 17.4A2 2 0 0 0 4.1 20.4h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>
    <div><b>Sem conexão</b><p>Os lançamentos ficam no aparelho e entram no NetSuite quando a rede voltar.</p></div>
  </div>`;

    shell.prepend(hazard);
    shell.prepend(topbar);

    if (hasTab) {
        const nav = document.createElement('nav');
        nav.className = 'tabs';
        nav.setAttribute('aria-label', 'Navegação principal');

        const abas = [
            { href: 'index.html', key: 'baixar', label: 'Baixar', icon: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>' },
            { href: 'receber.html', key: 'receber', label: 'Receber', icon: '<path d="M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/><path d="M12 3v12M7.5 10.5 12 15l4.5-4.5"/>', badge: 'bdgReceber', bcls: 'blue' },
            { href: 'estoque.html', key: 'estoque', label: 'Estoque', icon: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>' },
            { href: 'solicitar.html', key: 'solicitar', label: 'Solicitar', icon: '<path d="M12 5v14M5 12h14"/>' },
            { href: 'fila.html', key: 'fila', label: 'Fila', icon: '<path d="M6 17.5A4.5 4.5 0 0 1 6.6 8.6a6 6 0 0 1 11.5 1.5A3.9 3.9 0 0 1 17.5 17.5"/><path d="M12 12v8M8.5 16.5 12 20l3.5-3.5"/>', badge: 'bdgFila', bcls: '' },
        ];

        nav.innerHTML = abas
            .map((aba) => {
                const atual = activeTab === aba.key ? 'aria-current="page"' : '';
                const badgeHtml = aba.badge ? `<i class="bdg ${aba.bcls}" id="${aba.badge}"></i>` : '';
                return `<a class="tab" href="${aba.href}" ${atual}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${aba.icon}</svg>
          ${aba.label}
          ${badgeHtml}
        </a>`;
            })
            .join('');

        shell.append(nav);
    }

    const overlays = document.createElement('div');
    overlays.innerHTML = `
    <button class="demo ${hasTab ? '' : 'no-tab'}" id="btnDemo" type="button" aria-label="Painel de teste">
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/></svg>
    </button>
    <div class="dpanel" id="dpanel"><div class="dbox">
      <h3>Painel de teste</h3>
      <p>Simula eventos do armazém, rede e NetSuite para testar o fluxo completo.</p>
      <div class="dgrp"><b>Conexão</b><div class="dbtns">
        <button data-d="online" type="button">Ficar online</button>
        <button data-d="offline" type="button">Simular offline</button>
      </div></div>
      <div class="dgrp"><b>Fluxo das TOs</b><div class="dbtns">
        <button data-d="aprovar" type="button">Armazém aprova pendentes</button>
        <button data-d="expedir" type="button">Armazém expede aprovadas</button>
      </div></div>
      <div class="dgrp"><b>Sincronização</b><div class="dbtns">
        <button data-d="sync" type="button">Sincronizar fila agora</button>
        <button data-d="falhar" type="button">Forçar falha no próximo envio</button>
      </div></div>
      <div class="dgrp"><b>Estado</b><div class="dbtns">
        <button data-d="reset" class="warn" type="button">Reiniciar tudo</button>
        <button data-d="fechar" type="button">Fechar painel</button>
      </div></div>
    </div></div>
    <div class="scrim" id="scrim"><div class="sheet" id="sheet"></div></div>
    <div class="scrim mid" id="scrimR"><div class="receipt" id="receipt"></div></div>
    <div class="toast" id="toast"></div>`;

    document.body.append(overlays);

    $('btnDemo').addEventListener('click', () => {
        $('dpanel').classList.add('on');
    });

    $('dpanel').addEventListener('click', (e) => {
        if (e.target.id === 'dpanel' || e.target.closest('[data-d="fechar"]')) {
            $('dpanel').classList.remove('on');
            return;
        }
        const btn = e.target.closest('[data-d]');
        if (btn) {
            executarAcaoDemo(btn.dataset.d, onChange);
        }
    });

    $('scrim').addEventListener('click', (e) => {
        if (e.target.id === 'scrim' || e.target.closest('[data-fechar]')) {
            $('scrim').classList.remove('on');
        }
    });

    atualizarBadges();
}

let callbackRecibo = null;

export function mostrarRecibo({ cls, titulo, sub, linhas, rodape, botao, depois }) {
    const icone =
        cls === 'ok'
            ? '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"><path d="m5 13 4.5 4.5L19 7"/></svg>'
            : '<svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>';

    $('receipt').innerHTML = `
    <div class="seal ${cls}">${icone}</div>
    <h3>${titulo}</h3>
    <p>${sub}</p>
    <hr class="rrule">
    ${linhas.map((linha) => `<div class="rrow"><span>${linha[0]}</span><b class="mono">${linha[1]}</b></div>`).join('')}
    <p class="mono" style="font-size:10.5px;color:var(--ink-faint);letter-spacing:.05em;margin:13px 0 0">${rodape}</p>
    <button id="btnReciboOk" type="button">${botao}</button>`;

    callbackRecibo = depois;
    $('scrimR').classList.add('on');
    vibra([14, 50, 14]);
}

document.addEventListener('click', (e) => {
    if (e.target.closest('#btnReciboOk')) {
        $('scrimR').classList.remove('on');
        if (callbackRecibo) {
            const cb = callbackRecibo;
            callbackRecibo = null;
            cb();
        }
    }
});