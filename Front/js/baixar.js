"use strict";

import {
  $,
  CAT,
  brl,
  dia,
  mesAno,
  risco,
  txtVal,
  urg,
  plural,
  casa,
  getState,
  saveState,
  saldoDe,
  fefo,
  alocar,
  agruparPorConta,
  novoLancamento,
  toast,
  vibra,
  mostrarRecibo,
} from "./store.js";

const state = getState();

function sincronizarBarraTopoENav() {
  const online = state.net !== "off";
  const statusBtn = $("btnStatusRede");
  if (statusBtn) {
    statusBtn.classList.toggle("off", !online);
    $("txtStatusRede").textContent = online ? "ONLINE" : "OFFLINE";
  }

  const pendReceber = (state.recebimentos || []).filter(
    (r) => r.status === "pend",
  ).length;
  const pendFila = (state.fila || []).length;

  const badgeRec = $("badgeReceber");
  if (badgeRec) {
    badgeRec.hidden = pendReceber === 0;
    badgeRec.textContent = String(pendReceber);
  }

  const badgeFila = $("badgeFila");
  if (badgeFila) {
    badgeFila.hidden = pendFila === 0;
    badgeFila.textContent = String(pendFila);
  }
}

function buscarItemBaixa(cod) {
  return (state.baixa || []).find((item) => item.cod === cod);
}

function salvarERenderizar() {
  saveState();
  sincronizarBarraTopoENav();
  renderBaixa();
}

function adicionarItemBaixa(cod) {
  if (saldoDe(cod) <= 0) {
    toast(`${cod} está sem saldo nesta unidade.`);
    return;
  }

  const existente = buscarItemBaixa(cod);
  if (existente) {
    existente.qtd += 1;
    existente.manual = null;
  } else {
    state.baixa.push({ cod, qtd: 1, manual: null });
  }

  salvarERenderizar();
  vibra(12);
}

function alterarQuantidade(cod, novaQtd) {
  const item = buscarItemBaixa(cod);
  if (!item) return;

  if (novaQtd <= 0) {
    state.baixa = state.baixa.filter((x) => x.cod !== cod);
  } else {
    item.qtd = novaQtd;
    item.manual = null;
  }

  salvarERenderizar();
}

function montarLinhasLote(aloc) {
  return aloc.lotes
    .filter((l) => l.lote)
    .map(
      (l) => `
            <div class="lot">
                <span class="ltag mono">${l.lote}</span>
                <span class="lval ${risco(l.val)}">Val. <b>${mesAno(l.val)}</b>${urg(l.val)}</span>
                <span class="lq mono">${l.qtd}</span>
            </div>
        `,
    )
    .join("");
}

function montarAvisosLote(aloc) {
  const avisos = [];
  if (aloc.lotes.length > 1) {
    const resumoDivisao = aloc.lotes
      .map((l) => `<b>${l.qtd}</b> do ${l.lote}`)
      .join(" e ");
    avisos.push(
      `<div class="why info">Dividido entre ${resumoDivisao} pelo critério FEFO.</div>`,
    );
  }
  if (aloc.falta > 0) {
    avisos.push(
      `<div class="why bad">Faltam <b>${aloc.falta}</b> em estoque. Baixe o que existe ou abra uma TO.</div>`,
    );
  }
  if (aloc.lotes.some((l) => l.val && risco(l.val) === "dead")) {
    avisos.push(
      `<div class="why bad">Há lote vencido nesta baixa. Confirme só se o material foi usado.</div>`,
    );
  }
  return avisos.join("");
}

function montarBlocoLote(itemBaixa, info) {
  if (!info.lote) return "";

  const aloc = itemBaixa.manual
    ? { lotes: itemBaixa.manual, falta: 0 }
    : alocar(itemBaixa.cod, itemBaixa.qtd, false);

  return `
        <div class="cbody" style="display:block">
            <div class="lot" style="border:none;padding-bottom:2px">
                <span class="flag ${itemBaixa.manual ? "info" : "calm"}">${itemBaixa.manual ? "Lote escolhido" : "Lote automático"}</span>
                <span style="font-size:11.5px;color:var(--ink-faint)">${itemBaixa.manual ? "definido por você" : "o que vence primeiro"}</span>
            </div>
            ${montarLinhasLote(aloc)}
            ${montarAvisosLote(aloc)}
            <button style="margin-top:6px;font-size:12.5px;font-weight:600;color:var(--methylene);min-height:36px" data-btrocar="${itemBaixa.cod}" type="button">↻ Trocar lote</button>
        </div>
    `;
}

function montarCardBaixa(itemBaixa) {
  const { cod, qtd } = itemBaixa;
  const info = CAT[cod];

  return `
        <div class="card">
            <div class="ctop">
                <div class="cpad">
                    <div class="ccode mono">${cod}</div>
                    <div class="cname">${info.nome}</div>
                    <div class="cmeta mono">${qtd} × ${brl(info.custo)} = <b>${brl(info.custo * qtd)}</b></div>
                </div>
                <div class="step3">
                    <button class="stp" data-bmenos="${cod}" type="button" aria-label="Diminuir quantidade">−</button>
                    <input class="qin mono" type="number" min="1" value="${qtd}" data-bqtd="${cod}">
                    <button class="stp" data-bmais="${cod}" type="button" aria-label="Aumentar quantidade">+</button>
                </div>
                <button class="drop" data-bdrop="${cod}" type="button" aria-label="Remover item">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>
                </button>
            </div>
            ${montarBlocoLote(itemBaixa, info)}
        </div>
    `;
}

function atualizarResumoRodape(lista) {
  let custoTotal = 0;
  let unidadesTotal = 0;

  for (const item of lista) {
    custoTotal += CAT[item.cod].custo * item.qtd;
    unidadesTotal += item.qtd;
  }

  $("cntBaixa").textContent =
    lista.length > 0
      ? `${plural(lista.length, "item", "itens")} · ${unidadesTotal} un.`
      : "nenhum item";

  const totEl = $("totBaixa");
  totEl.className = lista.length > 0 ? "totv" : "totv vazio";
  totEl.innerHTML = lista.length > 0 ? `<b>${brl(custoTotal)}</b>` : "R$ 0,00";

  $("goBaixa").disabled = lista.length === 0;
  $("goBaixa").textContent =
    state.net === "off" ? "Salvar no aparelho" : "Lançar baixa";
}

function renderBaixa() {
  const lista = state.baixa || [];
  const box = $("listaBaixa");

  if (lista.length === 0) {
    box.innerHTML = `
            <div class="empty">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg>
                <p><b>Nada lançado ainda</b>Escaneie o primeiro item para começar.</p>
            </div>
        `;
  } else {
    box.innerHTML = lista.map(montarCardBaixa).join("");
  }

  atualizarResumoRodape(lista);
}

function abrirFolhaTrocarLote(cod) {
  const itemBaixa = buscarItemBaixa(cod);
  if (!itemBaixa) return;

  const opcoes = fefo(cod)
    .map(
      (lote) => `
            <button class="pick" data-r="${risco(lote.val)}" data-usar="${cod}|${lote.lote || ""}" type="button">
                <div class="pl">
                    <div class="pn mono">${lote.lote || "Sem lote"}</div>
                    <div class="pv">${lote.val ? `Val. ${dia(lote.val)} · ${txtVal(lote.val)}` : "Sem controle de validade"}</div>
                </div>
                <div class="pq mono">${lote.qtd}<span>disp.</span></div>
            </button>
        `,
    )
    .join("");

  $("sheet").innerHTML = `
        <h3>Trocar lote</h3>
        <p>${CAT[cod].nome} · ${itemBaixa.qtd} un. a baixar. Ordenado por validade (FEFO).</p>
        ${opcoes}
        <div class="go2" style="margin-top:16px">
            <button data-fechar type="button">Cancelar</button>
            <button class="main" data-auto="${cod}" type="button">Voltar ao automático</button>
        </div>
    `;

  $("scrim").classList.add("on");
}

function prepararEBaixarEstoque() {
  const itensPreparados = state.baixa.map((item) => {
    const aloc = item.manual
      ? { lotes: item.manual }
      : alocar(item.cod, item.qtd, false);
    return {
      cod: item.cod,
      qtd: item.qtd,
      lotes: aloc.lotes.filter((l) => l.lote),
    };
  });

  let custoTotal = 0;
  let unidadesTotal = 0;

  for (const item of itensPreparados) {
    custoTotal += CAT[item.cod].custo * item.qtd;
    unidadesTotal += item.qtd;

    const lotesParaBaixar =
      item.lotes.length > 0 ? item.lotes : [{ lote: null, qtd: item.qtd }];
    for (const usado of lotesParaBaixar) {
      const loteEstoque = (state.estoque[item.cod] || []).find(
        (l) => l.lote === usado.lote,
      );
      if (loteEstoque) {
        loteEstoque.qtd = Math.max(0, loteEstoque.qtd - usado.qtd);
      }
    }
  }

  const grupos = agruparPorConta(itensPreparados);
  const reg = novoLancamento({
    tipo: "baixa",
    titulo: `${plural(itensPreparados.length, "item", "itens")} consumidos`,
    custo: custoTotal,
    grupos,
  });

  return { reg, custoTotal, unidadesTotal, grupos };
}

function lancarBaixa() {
  if (!state.baixa || state.baixa.length === 0) return;

  const { reg, custoTotal, unidadesTotal, grupos } = prepararEBaixarEstoque();

  const mensagemRecibo = {
    ok: ["Baixa lançada", "Os itens já viraram custo no NetSuite."],
    erro: ["Falhou no envio", "O NetSuite recusou. Veja o motivo na aba Fila."],
    pend: ["Salvo no aparelho", "Entra no NetSuite assim que a rede voltar."],
  }[reg.st] || ["Baixa registrada", "Operação concluída."];

  mostrarRecibo({
    cls: reg.st === "ok" ? "ok" : "wait",
    titulo: mensagemRecibo[0],
    sub: mensagemRecibo[1],
    linhas: [
      ["Itens", unidadesTotal],
      ["Custo total", brl(custoTotal)],
      [
        "Documentos",
        grupos.length > 1 ? `${grupos.length} ajustes` : "1 ajuste",
      ],
    ],
    rodape: reg.ref,
    botao: "Registrar outra baixa",
    depois() {
      state.baixa = [];
      salvarERenderizar();
    },
  });
}

function aoBuscarItem(e) {
  const termo = e.target.value.trim();
  if (termo.length < 2) {
    $("resBaixa").innerHTML = "";
    return;
  }

  const resultados = Object.keys(CAT)
    .filter(
      (cod) =>
        (casa(CAT[cod].nome, termo) || casa(cod, termo)) &&
        !buscarItemBaixa(cod),
    )
    .slice(0, 5);

  $("resBaixa").innerHTML = resultados
    .map((cod) => {
      const info = CAT[cod];
      return `
                <button class="ritem" data-badd="${cod}" type="button">
                    <div style="flex:1;min-width:0">
                        <div class="ccode mono">${cod}</div>
                        <div style="font-size:15px;font-weight:500">${info.nome}</div>
                        <div class="mono" style="font-size:12px;color:var(--ink-soft);margin-top:2px">
                            Saldo ${saldoDe(cod)} · ${brl(info.custo)}${info.lote ? " · c/ lote" : ""}
                        </div>
                    </div>
                    <span style="font-size:24px;color:var(--methylene)">+</span>
                </button>
            `;
    })
    .join("");
}

function tratarCliques(e) {
  const addBtn = e.target.closest("[data-badd]");
  if (addBtn) {
    adicionarItemBaixa(addBtn.dataset.badd);
    $("qBaixa").value = "";
    $("resBaixa").innerHTML = "";
    return;
  }

  const maisBtn = e.target.closest("[data-bmais]");
  if (maisBtn) {
    const atual = buscarItemBaixa(maisBtn.dataset.bmais);
    if (atual) alterarQuantidade(atual.cod, atual.qtd + 1);
    return;
  }

  const menosBtn = e.target.closest("[data-bmenos]");
  if (menosBtn) {
    const atual = buscarItemBaixa(menosBtn.dataset.bmenos);
    if (atual) alterarQuantidade(atual.cod, atual.qtd - 1);
    return;
  }

  const dropBtn = e.target.closest("[data-bdrop]");
  if (dropBtn) {
    alterarQuantidade(dropBtn.dataset.bdrop, 0);
    return;
  }

  const trocarBtn = e.target.closest("[data-btrocar]");
  if (trocarBtn) {
    abrirFolhaTrocarLote(trocarBtn.dataset.btrocar);
    return;
  }

  const usarBtn = e.target.closest("[data-usar]");
  if (usarBtn) {
    const [cod, loteEscolhido] = usarBtn.dataset.usar.split("|");
    const item = buscarItemBaixa(cod);
    const loteObj = fefo(cod).find((l) => (l.lote || "") === loteEscolhido);
    if (item && loteObj) {
      item.manual = [
        {
          lote: loteObj.lote,
          val: loteObj.val,
          qtd: Math.min(item.qtd, loteObj.qtd),
        },
      ];
      if (item.qtd > loteObj.qtd) {
        const resto = alocar(cod, item.qtd - loteObj.qtd, false).lotes.filter(
          (l) => l.lote !== loteObj.lote,
        );
        item.manual.push(...resto);
      }
      saveState();
    }
    $("scrim").classList.remove("on");
    renderBaixa();
    return;
  }

  const autoBtn = e.target.closest("[data-auto]");
  if (autoBtn) {
    const item = buscarItemBaixa(autoBtn.dataset.auto);
    if (item) {
      item.manual = null;
      saveState();
    }
    $("scrim").classList.remove("on");
    renderBaixa();
  }
}

$("btnScanBaixa").addEventListener("click", () => {
  const disponiveis = Object.keys(CAT).filter(
    (cod) => saldoDe(cod) > 0 && !buscarItemBaixa(cod),
  );
  if (disponiveis.length === 0) {
    toast("Todos os itens com saldo já estão no lançamento.");
    return;
  }
  const sorteado = disponiveis[Math.floor(Math.random() * disponiveis.length)];
  adicionarItemBaixa(sorteado);
});

$("btnStatusRede")?.addEventListener("click", () => {
  state.net = state.net === "off" ? "on" : "off";
  salvarERenderizar();
});

$("qBaixa").addEventListener("input", aoBuscarItem);
document.addEventListener("click", tratarCliques);

document.addEventListener("input", (e) => {
  const cod = e.target.dataset.bqtd;
  if (!cod) return;
  alterarQuantidade(cod, Math.max(1, parseInt(e.target.value, 10) || 1));
});

$("goBaixa").addEventListener("click", lancarBaixa);

sincronizarBarraTopoENav();
renderBaixa();
