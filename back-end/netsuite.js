/**
 * Camada NetSuite — autenticação OAuth 2.0 M2M e chamadas REST/SuiteQL.
 *
 * Observações de ambiente (NetSuite Brasil PT):
 * - Os IDs internos de registros e campos permanecem em INGLÊS mesmo com a interface em
 *   português. 'inventoryadjustment', 'adjustqtyby', 'inventorydetail' não mudam.
 *   O que muda é o RÓTULO exibido e o texto retornado por getText()/campos *_display.
 * - Datas no REST seguem ISO (YYYY-MM-DD). Não envie dd/mm/aaaa.
 * - O fuso da conta importa para trandate. Enviamos a data no fuso de São Paulo.
 */

const axios = require('axios');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const crypto = require('crypto');

const CFG = {
  dominio:   process.env.NETSUITE_DOMAIN,          // 1234567-sb1.suitetalk.api.netsuite.com
  clientId:  process.env.NETSUITE_CLIENT_ID,
  certId:    process.env.NETSUITE_CERT_ID,         // kid do certificado enviado ao NetSuite
  chavePath: process.env.NETSUITE_PRIVATE_KEY_PATH,
  algoritmo: process.env.NETSUITE_JWT_ALG || 'PS256',
  fuso:      'America/Sao_Paulo',
};

const CAMPOS = {
  // Campos custom que precisam ser criados no NetSuite (ver PASSO-A-PASSO-SANDBOX.md).
  // Obrigatórios:
  origemFila:  process.env.NS_CAMPO_ORIGEM_FILA  || 'custbody_app_fila_id',
  usuarioApp:  process.env.NS_CAMPO_USUARIO_APP  || 'custbody_app_usuario',
  // Opcional: separa baixa de consumo de ajuste de contagem em relatório.
  // Deixe a variável vazia se o campo não for criado — o código simplesmente não o envia.
  origemApp:   process.env.NS_CAMPO_ORIGEM_APP   || 'custbody_app_origem',
};

let _token = null; // { valor, expiraEm }

// ────────────────────────────────────────────────────────────────
// Autenticação
// ────────────────────────────────────────────────────────────────

/**
 * Lê a chave privada uma vez e guarda em memória.
 *
 * Dois caminhos, porque a hospedagem decide qual usar:
 *  - arquivo montado  → Secret Manager como volume no Cloud Run (o preferido)
 *  - variável         → NETSUITE_PRIVATE_KEY com o PEM inteiro, para quem não tem volume
 *
 * Nunca embutir a chave na imagem do container: quem baixar a imagem teria acesso de
 * escrita ao estoque de todas as unidades.
 */
let _chave = null;
function lerChave() {
  if (_chave) return _chave;
  if (process.env.NETSUITE_PRIVATE_KEY) {
    // Em painéis que não aceitam quebra de linha, o PEM costuma vir com \n escapado.
    _chave = process.env.NETSUITE_PRIVATE_KEY.replace(/\\n/g, '\n');
  } else if (CFG.chavePath) {
    _chave = fs.readFileSync(CFG.chavePath, 'utf8');
  } else {
    throw new Error('Defina NETSUITE_PRIVATE_KEY_PATH ou NETSUITE_PRIVATE_KEY.');
  }
  if (!/BEGIN (RSA )?PRIVATE KEY/.test(_chave)) {
    throw new Error('A chave privada não parece um PEM válido.');
  }
  return _chave;
}

function gerarAssertion() {
  const chave = lerChave();
  const agora = Math.floor(Date.now() / 1000);
  return jwt.sign(
    {
      iss: CFG.clientId,
      scope: ['restlets', 'rest_webservices'],
      aud: `https://${CFG.dominio}/services/rest/auth/oauth2/v1/token`,
      iat: agora,
      exp: agora + 3600,
    },
    chave,
    { algorithm: CFG.algoritmo, header: { kid: CFG.certId } }
  );
}

async function obterToken() {
  if (_token && _token.expiraEm > Date.now() + 60_000) return _token.valor;

  const corpo = new URLSearchParams({
    grant_type: 'client_credentials',
    client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
    client_assertion: gerarAssertion(),
  });

  const { data } = await axios.post(
    `https://${CFG.dominio}/services/rest/auth/oauth2/v1/token`,
    corpo.toString(),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 20000 }
  );

  _token = { valor: data.access_token, expiraEm: Date.now() + (data.expires_in - 60) * 1000 };
  return _token.valor;
}

async function chamar(metodo, caminho, corpo, opcoes = {}) {
  const token = await obterToken();
  try {
    const resp = await axios({
      method: metodo,
      url: `https://${CFG.dominio}/services/rest${caminho}`,
      data: corpo,
      timeout: opcoes.timeout || 60000,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(opcoes.headers || {}),
      },
      validateStatus: (s) => s < 500,
    });
    if (resp.status >= 400) throw erroNetSuite(resp);
    return resp;
  } catch (e) {
    if (e.ehNetSuite) throw e;
    const err = new Error('Falha de comunicação com o NetSuite: ' + (e.message || e));
    err.transitorio = true;  // vale tentar de novo
    throw err;
  }
}

/** Traduz o erro do NetSuite para algo que o técnico da unidade entenda. */
function erroNetSuite(resp) {
  const d = resp.data || {};
  const detalhe = (d['o:errorDetails'] && d['o:errorDetails'][0]) || {};
  const bruto = detalhe.detail || d.title || JSON.stringify(d).slice(0, 400);
  const codigo = detalhe['o:errorCode'] || d.type || String(resp.status);

  const mapa = [
    [/INVALID_KEY_OR_REF|Invalid.*item/i,
      'O item não existe mais ou foi desativado no NetSuite.'],
    [/INSUFFICIENT_QUANTITY|not enough|quantidade/i,
      'O NetSuite não tem saldo suficiente deste item ou lote nesta localidade.'],
    [/inventory detail|detalhe de estoque/i,
      'O detalhe de estoque (lote, bin ou status) não confere com o que existe na localidade.'],
    [/INSUFFICIENT_PERMISSION/i,
      'A função da integração não tem permissão para esta operação.'],
    [/USER_ERROR.*unit|unidade de medida/i,
      'A unidade de medida não corresponde à unidade principal do item.'],
  ];
  const amigavel = (mapa.find(([re]) => re.test(bruto)) || [])[1];

  const err = new Error(amigavel || bruto);
  err.ehNetSuite = true;
  err.codigo = codigo;
  err.bruto = bruto;
  err.status = resp.status;
  // 400 é definitivo: reenviar não resolve. 429/5xx vale tentar de novo.
  err.transitorio = resp.status === 429 || resp.status >= 500;
  return err;
}

// ────────────────────────────────────────────────────────────────
// SuiteQL
// ────────────────────────────────────────────────────────────────

async function suiteQL(sql, limite = 1000) {
  const linhas = [];
  let offset = 0;
  for (;;) {
    const resp = await chamar('POST', `/query/v1/suiteql?limit=${limite}&offset=${offset}`,
      { q: sql }, { headers: { Prefer: 'transient' } });
    linhas.push(...(resp.data.items || []));
    if (!resp.data.hasMore) break;
    offset += limite;
    if (offset > 50000) break; // trava de segurança
  }
  return linhas;
}

const sqlTexto = (v) => `'${String(v).replace(/'/g, "''")}'`;

// ────────────────────────────────────────────────────────────────
// Consultas de estoque
// ────────────────────────────────────────────────────────────────

/**
 * Saldo por item e por lote numa localidade, com validade e bin.
 *
 * Os nomes de tabela/coluna variam conforme os recursos ativos na conta
 * (Lotes, Bins Avançados, Status do Estoque). Por isso tentamos variações,
 * no mesmo espírito do Suitelet do Kanban, que remove colunas recusadas.
 */
async function estoquePorLote(localidadeId) {
  const local = Number(localidadeId);

  const variacoes = [
    // Com bin e status do estoque
    `SELECT i.id AS item_id, i.itemid AS codigo, BUILTIN.DF(i.id) AS nome,
            i.averagecost AS custo,
            inv.inventorynumber AS lote,
            inv.expirationdate AS validade,
            inl.quantityonhand AS qtd,
            BUILTIN.DF(inl.binnumber) AS bin,
            BUILTIN.DF(inl.status) AS status_estoque
       FROM inventorynumber inv
       JOIN inventorynumberbin inl ON inl.inventorynumber = inv.id
       JOIN item i ON i.id = inv.item
      WHERE inl.location = ${local} AND inl.quantityonhand > 0`,

    // Sem bin
    `SELECT i.id AS item_id, i.itemid AS codigo, BUILTIN.DF(i.id) AS nome,
            i.averagecost AS custo,
            inv.inventorynumber AS lote,
            inv.expirationdate AS validade,
            inl.quantityonhand AS qtd,
            NULL AS bin, NULL AS status_estoque
       FROM inventorynumber inv
       JOIN inventorynumberlocation inl ON inl.inventorynumber = inv.id
       JOIN item i ON i.id = inv.item
      WHERE inl.location = ${local} AND inl.quantityonhand > 0`,
  ];

  let lotes = [];
  for (const sql of variacoes) {
    try { lotes = await suiteQL(sql); break; }
    catch (e) { console.warn('[estoque] variação recusada:', e.message); }
  }

  // Itens sem controle de lote
  const semLote = await suiteQL(`
    SELECT i.id AS item_id, i.itemid AS codigo, BUILTIN.DF(i.id) AS nome,
           i.averagecost AS custo, il.quantityonhand AS qtd
      FROM item i
      JOIN inventoryitemlocations il ON il.item = i.id
     WHERE il.location = ${local} AND il.quantityonhand > 0
       AND NVL(i.islotitem, 'F') = 'F'`);

  const porItem = new Map();
  const pegar = (r) => {
    const id = String(r.item_id);
    if (!porItem.has(id)) {
      porItem.set(id, {
        itemId: id, codigo: r.codigo, nome: r.nome,
        custo: Number(r.custo) || 0, lotes: [],
      });
    }
    return porItem.get(id);
  };

  lotes.forEach((r) => pegar(r).lotes.push({
    lote: r.lote, validade: r.validade || null,
    qtd: Number(r.qtd) || 0, bin: r.bin || null, status: r.status_estoque || null,
  }));
  semLote.forEach((r) => pegar(r).lotes.push({
    lote: null, validade: null, qtd: Number(r.qtd) || 0, bin: null, status: null,
  }));

  // FEFO: o que vence primeiro no começo da lista
  const itens = [...porItem.values()];
  itens.forEach((it) => {
    it.lotes.sort((a, b) => (a.validade || '9999-12-31').localeCompare(b.validade || '9999-12-31'));
    it.qtdTotal = it.lotes.reduce((s, l) => s + l.qtd, 0);
  });
  return itens;
}

/**
 * Subsidiária de uma localidade.
 *
 * A operação usa Ordem de Transferência comum (mesma subsidiária em origem e destino), então
 * a subsidiária do ajuste é sempre a da localidade. O app não precisa mandá-la — e, não
 * mandando, não tem como mandar errado.
 *
 * Em conta sem OneWorld não existe subsidiária; devolvemos null e o ajuste é gravado sem ela.
 */
const _cacheSub = new Map();
async function subsidiariaDaLocalidade(localidadeId) {
  const id = String(localidadeId);
  if (_cacheSub.has(id)) return _cacheSub.get(id);
  let sub = null;
  try {
    const r = await suiteQL(`SELECT subsidiary FROM location WHERE id = ${Number(id)}`);
    sub = r[0] && r[0].subsidiary ? String(r[0].subsidiary) : null;
  } catch (e) {
    console.warn('[estoque] conta sem OneWorld ou sem subsidiária na localidade:', e.message);
  }
  _cacheSub.set(id, sub);
  return sub;
}

/** Conta de CBV (cogsaccount) de cada item — define a conta do ajuste. */
async function contasCBV(itemIds) {
  const ids = [...new Set(itemIds.map(Number))].filter(Boolean);
  if (!ids.length) return {};
  const linhas = await suiteQL(`
    SELECT id, cogsaccount, BUILTIN.DF(cogsaccount) AS conta_nome
      FROM item WHERE id IN (${ids.join(',')})`);
  const out = {};
  linhas.forEach((r) => {
    if (r.cogsaccount) out[String(r.id)] = { conta: String(r.cogsaccount), contaNome: r.conta_nome };
  });
  return out;
}

module.exports = {
  CFG, CAMPOS, chamar, suiteQL, sqlTexto,
  estoquePorLote, contasCBV, obterToken, subsidiariaDaLocalidade,
};
