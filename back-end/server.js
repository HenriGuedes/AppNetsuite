import express from "express";
import cors from "cors";
import crypto from "crypto";
import OAuth from "oauth-1.0a";
import "dotenv/config";

const app = express();
app.use(cors());
app.use(express.json());

// ==========================================
// 1. CONFIGURAÇÃO E CONEXÃO COM O NETSUITE
// ==========================================
const urlNetsuite =
  "https://6933886-sb1.restlets.api.netsuite.com/app/site/hosting/restlet.nl?script=6228&deploy=1";

// URL do RESTlet que vai ler a busca salva "Reposição de Estoque" (ID 2993)
const urlReposicaoNetsuite =
  "https://6933886-sb1.restlets.api.netsuite.com/app/site/hosting/restlet.nl?script=6442&deploy=1";

// Autenticação OAuth 1.0a usada para falar com os RESTlets do NetSuite
const oauth = new OAuth({
  consumer: {
    key: process.env.NS_CONSUMER_KEY,
    secret: process.env.NS_CONSUMER_SECRET,
  },
  signature_method: "HMAC-SHA256",
  hash_function(baseString, key) {
    return crypto.createHmac("sha256", key).update(baseString).digest("base64");
  },
});

const token = {
  key: process.env.NS_TOKEN_ID,
  secret: process.env.NS_TOKEN_SECRET,
};

// Função genérica para chamar qualquer URL de RESTlet do NetSuite com OAuth
async function chamarRestletNetsuite(urlCompleta) {
  const requestData = {
    url: urlCompleta,
    method: "GET",
  };

  const authData = oauth.authorize(requestData, token);
  const header = oauth.toHeader(authData);
  const realm = process.env.NS_ACCOUNT_ID?.toUpperCase();
  const authorization = `${header.Authorization},realm="${realm}"`;

  const resposta = await fetch(urlCompleta, {
    method: "GET",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/json",
    },
  });

  const texto = await resposta.text();

  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}

// Consulta do RESTlet antigo (usado pelo /estoque)
async function buscarNoNetsuite(locationId) {
  const urlFinal = `${urlNetsuite}&locationId=${encodeURIComponent(locationId)}`;
  return chamarRestletNetsuite(urlFinal);
}

// ==========================================
// 2. FUNÇÕES DE ESTOQUE (NÃO ALTERADAS)
// ==========================================
function calcularStatusValidade(lotes) {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const limite60d = new Date(hoje);
  limite60d.setDate(limite60d.getDate() + 60);

  let temVencido = false;
  let temVencendo = false;
  let validadeMaisProxima = null;

  for (const l of lotes) {
    if (!l.val || Number(l.qtd) <= 0) continue;

    const dataVal = new Date(`${l.val}T00:00:00`);
    if (Number.isNaN(dataVal.getTime())) continue;

    if (!validadeMaisProxima || dataVal < validadeMaisProxima) {
      validadeMaisProxima = dataVal;
    }

    if (dataVal < hoje) {
      temVencido = true;
    } else if (dataVal <= limite60d) {
      temVencendo = true;
    }
  }

  return {
    temVencido,
    temVencendo,
    validadeMaisProxima: validadeMaisProxima
      ? validadeMaisProxima.toISOString().slice(0, 10)
      : null,
  };
}

function montarEstoque(dadosBrutos) {
  const catalogo = dadosBrutos?.catalogo || {};

  // Descobre automaticamente a chave dos lotes/saldos (ex: estoque, saldos, lotes...)
  const chaveSaldos = Object.keys(dadosBrutos || {}).find(
    (k) =>
      k !== "ok" &&
      k !== "catalogo" &&
      typeof dadosBrutos[k] === "object" &&
      dadosBrutos[k] !== null,
  );
  const mapaSaldos = chaveSaldos ? dadosBrutos[chaveSaldos] : {};

  // Junta todas as descrições de itens que existem no catálogo ou no saldo da unidade
  const nomesItens = new Set([
    ...Object.keys(catalogo),
    ...Object.keys(mapaSaldos),
  ]);

  const itens = [];

  for (const descricao of nomesItens) {
    const info = catalogo[descricao] || {};
    const lotesBrutos = Array.isArray(mapaSaldos[descricao])
      ? mapaSaldos[descricao]
      : [];

    // Mantém apenas lotes com saldo > 0
    const lotes = lotesBrutos.filter((l) => Number(l.qtd) > 0);
    const saldoTotal = lotes.reduce((acc, l) => acc + Number(l.qtd || 0), 0);
    const custo = Number(info.custo || 0);
    const valorTotal = saldoTotal * custo;
    const min = Number(info.min || 0);

    const { temVencido, temVencendo, validadeMaisProxima } =
      calcularStatusValidade(lotes);
    const abaixoMinimo = min > 0 && saldoTotal < min;

    itens.push({
      internalId: info.internalId || null,
      codigo: info.nome || "",
      descricao,
      un: info.un || "un",
      custo,
      min,
      ideal: Number(info.ideal || 0),
      saldoTotal,
      valorTotal,
      qtdLotes: lotes.filter((l) => l.lote).length,
      lotes,
      temVencido,
      temVencendo,
      abaixoMinimo,
      validadeMaisProxima,
    });
  }

  // Filtra itens que têm saldo OU que estão abaixo do mínimo cadastrado
  const itensVisiveis = itens.filter(
    (item) => item.saldoTotal > 0 || item.abaixoMinimo,
  );

  // Ordena: validade mais próxima primeiro; itens sem validade vão para o final
  itensVisiveis.sort((a, b) => {
    if (a.validadeMaisProxima && b.validadeMaisProxima) {
      return a.validadeMaisProxima.localeCompare(b.validadeMaisProxima);
    }
    if (a.validadeMaisProxima) return -1;
    if (b.validadeMaisProxima) return 1;
    return a.descricao.localeCompare(b.descricao);
  });

  const resumo = {
    itensComSaldo: itensVisiveis.filter((i) => i.saldoTotal > 0).length,
    vencem60d: itensVisiveis.filter((i) => i.temVencendo).length,
    vencidos: itensVisiveis.filter((i) => i.temVencido).length,
    tudo: itensVisiveis.length,
    abaixoMinimo: itensVisiveis.filter((i) => i.abaixoMinimo).length,
  };

  return {
    ok: true,
    resumo,
    itens: itensVisiveis,
  };
}

// ==========================================
// 3. FUNÇÕES DE SOLICITAÇÃO DE REPOSIÇÃO
// ==========================================

// 3A. Busca os resultados da busca salva via RESTlet no NetSuite
async function buscarBuscaSalvaReposicao(locationId, searchId = "COLE_AQUI_O_ID_REAL") {
  const urlFinal = `${urlReposicaoNetsuite}&locationId=${encodeURIComponent(
    locationId,
  )}&searchId=${encodeURIComponent(searchId)}`;

  const resposta = await chamarRestletNetsuite(urlFinal);

  console.log(
    "RETORNO BRUTO DO NETSUITE (TOTAL):",
    resposta?.total ?? 0,
    "| TÍTULO:",
    resposta?.titulo,
  );

  if (Array.isArray(resposta)) return resposta;
  if (Array.isArray(resposta?.linhas)) return resposta.linhas;
  return [];
}

// 3B. Padroniza cada linha da busca salva para o formato que a tela "Solicitar" precisa
// 3B. Padroniza cada item para o formato que a tela "Solicitar" precisa
function formatarItemReposicao(linha) {
  const saldo = Number(linha?.saldo ?? 0) || 0;
  const ponto = Number(linha?.ponto ?? 0) || 0;
  const seguranca = Number(linha?.seguranca ?? 0) || 0;

  const limiteReferencia = ponto > 0 ? ponto : seguranca;
  const ideal =
    seguranca > ponto
      ? seguranca
      : ponto > 0
        ? ponto * 2
        : seguranca > 0
          ? seguranca
          : 0;

  const precisaRepor =
    limiteReferencia > 0 ? saldo <= limiteReferencia : saldo === 0 && ideal > 0;

  const diferencaIdeal = Math.max(ideal - saldo, limiteReferencia - saldo);
  const sugestao = precisaRepor ? Math.max(diferencaIdeal, 1) : 0;

  return {
    id: String(linha?.internalid ?? linha?.codigo ?? "").trim(),
    codigo: String(linha?.codigo ?? "").trim(),
    nome: String(linha?.nome ?? "").trim(),
    localidade: String(linha?.localidade ?? "").trim(),
    localidadeId: String(linha?.localidadeId ?? "").trim(),
    status: precisaRepor ? "Urgente" : "OK",
    saldo,
    ponto,
    seguranca,
    aCaminho: 0,
    ideal,
    sugestao,
  };
}
// 3C. Calcula os totais dos 3 boxes do topo da tela "Solicitar"
function montarResumoReposicao(itens) {
  return {
    zerados: itens.filter((i) => i.saldo === 0).length,
    sugeridos: itens.filter((i) => i.ponto > 0 && i.saldo <= i.ponto).length,
    aCaminho: itens.filter((i) => i.aCaminho > 0).length,
  };
}
// ==========================================
// 4. ROTAS DA API (EXPRESS)
// ==========================================

// Rota de Estoque
app.get("/estoque", async (req, res) => {
  try {
    const locationId = req.query.locationId;

    if (!locationId) {
      return res.status(400).json({ erro: "Informe o locationId na URL." });
    }

    const dadosBrutos = await buscarNoNetsuite(locationId);
    const dadosProntos = montarEstoque(dadosBrutos);

    res.json(dadosProntos);
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// Rota de Solicitação de Reposição
app.get("/reposicao", async (req, res) => {
  try {
    const locationId = req.query.locationId;
    const searchId = req.query.searchId || "2993";

    if (!locationId) {
      return res.status(400).json({ erro: "Informe o locationId na URL." });
    }

    const linhasBrutas = await buscarBuscaSalvaReposicao(locationId, searchId);
    const itens = linhasBrutas.map(formatarItemReposicao);
    const resumo = montarResumoReposicao(itens);

    res.json({
      ok: true,
      resumo,
      itens,
    });
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// ==========================================
// 5. INICIALIZAÇÃO DO SERVIDOR
// ==========================================
app.listen(3003, () => {
  console.log("Server funcionando");
});