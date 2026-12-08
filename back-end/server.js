import express from "express";
import cors from "cors";
import crypto from "crypto";
import OAuth from "oauth-1.0a";
import "dotenv/config";

const app = express();
app.use(cors());
app.use(express.json());

const urlNetsuite =
  "https://6933886-sb1.restlets.api.netsuite.com/app/site/hosting/restlet.nl?script=6228&deploy=1";

// Conexão com NetSuite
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

async function buscarNoNetsuite(locationId) {
  const urlFinal = `${urlNetsuite}&locationId=${encodeURIComponent(locationId)}`;

  const requestData = {
    url: urlFinal,
    method: "GET",
  };

  const authData = oauth.authorize(requestData, token);
  const header = oauth.toHeader(authData);
  const realm = process.env.NS_ACCOUNT_ID?.toUpperCase();
  const authorization = `${header.Authorization},realm="${realm}"`;

  const resposta = await fetch(urlFinal, {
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

// Estoque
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

app.listen(3003, () => {
  console.log("Server funcionando");
});
