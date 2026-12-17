"use strict";

import {
  $,
  CAT,
  isoHoje,
  plural,
  getState,
  saveState,
  novoLancamento,
  montarChrome,
  mostrarRecibo,
} from "./store.js";

const state = getState();
const ROTULO_URGENCIA = {
  rotina: "Rotina",
  semanal: "Semanal",
  urgente: "Urgente",
  emergencia: "Emergência",
};

if (!state.pedido || state.pedido.length === 0) {
  window.location.href = "solicitar.html";
}

// Busca o nome do item sem quebrar caso ele venha só da API/busca salva e não esteja no CAT local
function nomeDoItem(item) {
  if (item?.nome) return item.nome;
  if (CAT[item?.cod]?.nome) return CAT[item.cod].nome;
  return item?.cod || "Item";
}

function renderRevisar() {
  const itens = state.pedido || [];
  $("revSub").textContent =
    `${plural(itens.length, "item", "itens")} · do armazém`;

  $("listaRev").innerHTML = itens
    .map(
      (
        item,
      ) => `<div style="display:flex;gap:12px;padding:10px 16px;border-bottom:1px dashed var(--rule);align-items:baseline">
        <span class="mono" style="font-size:11px;font-weight:600;color:var(--methylene);flex:none;width:74px">${item.cod}</span>
        <span style="flex:1;min-width:0;font-size:14.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${nomeDoItem(item)}</span>
        <span class="mono" style="font-weight:700;flex:none">${item.qtd}</span>
      </div>`,
    )
    .join("");

  let totalUnidades = 0;
  for (const item of itens) {
    totalUnidades += Number(item.qtd || 0);
  }
  $("totRev").innerHTML =
    `<b>${itens.length}</b> ${itens.length === 1 ? "item" : "itens"} · <b>${totalUnidades}</b> un.`;

  const urgAtual = state.urgencia || "rotina";
  for (const btn of document.querySelectorAll("#urg button")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.u === urgAtual));
  }

  $("obsSol").value = state.obsSol || "";
}

document.querySelector("#urg").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-u]");
  if (!btn) return;
  state.urgencia = btn.dataset.u;
  saveState();
  renderRevisar();
});

$("obsSol").addEventListener("input", (e) => {
  state.obsSol = e.target.value;
  saveState();
});

$("goEnviar").addEventListener("click", () => {
  const urgKey = state.urgencia || "rotina";
  const numTO = "TO" + ++state.seq.to;
  const itensEnviados = state.pedido.map((item) => ({
    cod: item.cod,
    nome: nomeDoItem(item),
    qtd: Number(item.qtd || 0),
  }));

  const qtdItens = itensEnviados.length;
  const qtdUnidades = itensEnviados.reduce((soma, item) => soma + item.qtd, 0);
  const obs = ($("obsSol").value || "").trim();

  state.tos.push({
    num: numTO,
    st: "aprovacao",
    origem: "MATRIZ",
    emissao: isoHoje(),
    urg: ROTULO_URGENCIA[urgKey],
    obs,
    linhas: itensEnviados.map((item) => ({
      cod: item.cod,
      nome: item.nome,
      ped: item.qtd,
      exp: 0,
      rec: 0,
    })),
  });

  // Registra a solicitação na Fila e histórico (store.js)
  const reg = novoLancamento({
    tipo: "solicitacao",
    titulo: `Solicitação · ${numTO}`,
    detalhe: `${plural(qtdItens, "item", "itens")} · ${qtdUnidades} un. · ${ROTULO_URGENCIA[urgKey]}${obs ? ` · ${obs}` : ""}`,
    custo: 0,
    grupos: [{ conta: "Reposição", itens: itensEnviados }],
  });

  state.pedido = [];
  state.obsSol = "";
  state.urgencia = "rotina";
  saveState();

  mostrarRecibo({
    cls: reg.st === "ok" ? "ok" : "wait",
    titulo: reg.st === "ok" ? "Pedido enviado" : "Pedido na fila",
    sub:
      reg.st === "ok"
        ? urgKey === "emergencia"
          ? "Marcado como emergência. O armazém é notificado na aprovação."
          : "Registrado em Fila e histórico e aguardando aprovação do armazém."
        : "Sem conexão agora. Ficou em Aguardando envio na aba Fila.",
    linhas: [
      ["TO", numTO],
      ["Fila", reg.id],
      ["Itens", `${qtdItens} · ${qtdUnidades} un.`],
      ["Urgência", ROTULO_URGENCIA[urgKey]],
    ],
    rodape: "Acompanhe na aba Fila ou em Receber quando for expedida",
    botao: "Ver na Fila",
    depois() {
      window.location.href = "fila.html";
    },
  });
});

montarChrome({
  activeTab: "solicitar",
  hasTab: false,
  onChange: renderRevisar,
});
renderRevisar();
