import { montarChrome } from './store.js';

const API_URL = "http://localhost:3003/estoque";
const LOCATION_ID = "102";

let itens = [];
let filtroAtual = "tudo";
let termoBusca = "";

const listaEl = document.getElementById("listaEst");
const buscaEl = document.getElementById("qEst");

function formatarDataBR(iso) {
  if (!iso) return "Sem val.";
  const [a, m, d] = String(iso).split("-");
  return a && m && d ? `${d}/${m}/${a}` : iso;
}

function formatarBRL(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function normalizarItem(item) {
  return {
    cod: item.codigo || "S/ CÓD",
    nome: item.descricao || "",
    saldo: Number(item.saldoTotal ?? 0),
    min: Number(item.min ?? 0),
    un: item.un || "un",
    lotes: Array.isArray(item.lotes) ? item.lotes : [],
    validadeMaisProxima: item.validadeMaisProxima || null,
    valorTotal: Number(item.valorTotal ?? 0),
    temVencendo: Boolean(item.temVencendo),
    temVencido: Boolean(item.temVencido),
    abaixoMinimo: Boolean(item.abaixoMinimo),
  };
}

function passaNoFiltro(item) {
  if (filtroAtual === "near" && !item.temVencendo) return false;
  if (filtroAtual === "dead" && !item.temVencido) return false;
  if (filtroAtual === "min" && !item.abaixoMinimo) return false;

  if (termoBusca) {
    const busca = termoBusca.toLowerCase();
    const bateNome = item.nome.toLowerCase().includes(busca);
    const bateCod = item.cod.toLowerCase().includes(busca);
    const bateLote = item.lotes.some((l) =>
      String(l.lote || "")
        .toLowerCase()
        .includes(busca),
    );
    if (!bateNome && !bateCod && !bateLote) return false;
  }

  return true;
}

function montarCard(item) {
  const linhasLote = item.lotes.length
    ? item.lotes
        .map((l) => {
          const loteTxt = l.lote ? `Lote ${l.lote}` : "Sem lote";
          const valTxt = l.val
            ? `val ${formatarDataBR(l.val)}`
            : "sem validade";
          return `<div style="font-size:12px;opacity:.85">${loteTxt} · ${valTxt} · <b>${l.qtd}</b> ${item.un || "un"}</div>`;
        })
        .join("")
    : `<div style="font-size:12px;opacity:.7">Sem detalhe de lote</div>`;

  return `
        <div class="card">
            <div class="chead">
                <div class="cl">
                    <div class="ccode mono">${item.cod}</div>
                    <div class="cname">${item.nome}</div>
                </div>
                <div class="cr">
                    <div class="cq mono">${item.saldo}</div>
                    <div class="cu">${item.un || "un"}</div>
                </div>
            </div>
            <div style="margin-top:8px;margin-left:5px;padding-top:8px;border-top:1px solid rgba(0,0,0,.08)">
                ${linhasLote}
                <div style="margin-top:6px;margin-left:5px;font-size:12px;font-weight:600">
                    Próx. validade: ${formatarDataBR(item.validadeMaisProxima)} 
                </div>
            </div>
        </div>
    `;
}

function atualizarContadores() {
  document.getElementById("eTot").textContent = itens.filter(
    (i) => i.saldo > 0,
  ).length;
  document.getElementById("eNear").textContent = itens.filter(
    (i) => i.temVencendo,
  ).length;
  document.getElementById("eDead").textContent = itens.filter(
    (i) => i.temVencido,
  ).length;

  document.getElementById("fTudo").textContent = itens.length;
  document.getElementById("fNear").textContent = itens.filter(
    (i) => i.temVencendo,
  ).length;
  document.getElementById("fDead").textContent = itens.filter(
    (i) => i.temVencido,
  ).length;
  document.getElementById("fMin").textContent = itens.filter(
    (i) => i.abaixoMinimo,
  ).length;
}

function renderEstoque() {
  const filtrados = itens.filter(passaNoFiltro);

  atualizarContadores();

  if (filtrados.length === 0) {
    listaEl.innerHTML = '<p style="padding:16px">Nenhum item encontrado.</p>';
    return;
  }

  listaEl.innerHTML = filtrados.map(montarCard).join("");
}

async function carregarEstoque() {
  listaEl.innerHTML = '<p style="padding:16px">Carregando estoque...</p>';

  try {
    const resposta = await fetch(
      `${API_URL}?locationId=${encodeURIComponent(LOCATION_ID)}`,
    );
    const dados = await resposta.json();

    if (!resposta.ok || !dados.ok) {
      throw new Error(dados.erro || "Erro ao consultar /estoque");
    }

    itens = (dados.itens || []).map(normalizarItem);
    renderEstoque();
  } catch (erro) {
    listaEl.innerHTML = `<p style="padding:16px">Erro ao carregar: ${erro.message}</p>`;
  }
}

function aoDigitarBusca(event) {
  termoBusca = event.target.value.trim();
  renderEstoque();
}

function aoClicarChip(event) {
  const chip = event.target.closest(".chip");
  if (!chip) return;

  document.querySelectorAll(".chip").forEach((btn) => {
    btn.setAttribute("aria-pressed", "false");
  });

  chip.setAttribute("aria-pressed", "true");
  filtroAtual = chip.dataset.f;
  renderEstoque();
}

buscaEl.addEventListener("input", aoDigitarBusca);
document.addEventListener("click", aoClicarChip);

montarChrome({ activeTab: 'estoque', hasTab: true, onChange: renderEstoque });
carregarEstoque();