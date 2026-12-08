/**
 * Recebimento de Ordem de Transferência — é aqui que lote e validade entram no sistema.
 *
 * SEM ESTE PASSO, A BAIXA COM FEFO NÃO TEM DE ONDE ESCOLHER. O estoque da unidade só
 * conhece lote e validade se alguém informou na conferência da TO.
 *
 * O QUE MUDA EM RELAÇÃO AO AJUSTE DE ESTOQUE
 * ------------------------------------------
 * 1. NÃO se cria um Item Receipt do zero. Ele nasce TRANSFORMANDO a TO:
 *       POST /record/v1/transferOrder/{id}/!transform/itemReceipt
 *    Criar solto desamarraria o recebimento da TO, e o Kanban deixaria de enxergar o saldo.
 *
 * 2. Quantidade é POSITIVA. É entrada de estoque. O campo do lote é
 *    `receiptInventoryNumber` (texto, porque o lote pode ainda não existir), não
 *    `issueInventoryNumber`, que é o da saída.
 *
 * 3. A soma tem que fechar em DOIS lugares. O NetSuite valida
 *    `inventoryDetail.quantity` contra a soma das atribuições E contra a quantidade da
 *    linha. É de onde vem o erro "The total inventory detail quantity must be N".
 *
 * 4. Linha não recebida leva `itemReceive: false`. O saldo volta para a TO, que cai na
 *    coluna "Recebida parcial — saldo a enviar" do Kanban. Não inventamos estado novo:
 *    é o fluxo nativo que o quadro já lê.
 */

const { chamar, suiteQL, sqlTexto, CAMPOS } = require('./netsuite');
const { MEMOS, montarMemo } = require('./config-contabil');
const { hojeSP } = require('./baixa');

const EPS = 0.00001;

// ────────────────────────────────────────────────────────────────
// Consulta: o que está chegando
// ────────────────────────────────────────────────────────────────

/**
 * TOs a caminho desta unidade.
 *
 * O critério é o mesmo do Kanban: TO aprovada ou em trânsito, com destino nesta
 * localidade e saldo a receber. `quantityshiprecv` é o que foi expedido;
 * `quantityreceived`, o que já chegou.
 */
async function listarTOsAReceber(localidade) {
  const linhas = await suiteQL(`
    SELECT t.id, t.tranid AS numero, t.trandate AS emissao, t.memo,
           t.custbody_kb_data_aprovacao AS aprovada_em,
           BUILTIN.DF(t.location) AS origem,
           BUILTIN.DF(tl.transferlocation) AS destino,
           t.status,
           COUNT(*) AS linhas,
           SUM(NVL(tl.quantityshiprecv,0) - NVL(tl.quantityreceived,0)) AS a_receber
      FROM transaction t
      JOIN transactionline tl ON tl.transaction = t.id
     WHERE t.recordtype = 'transferorder'
       AND tl.transferlocation = ${Number(localidade)}
       AND tl.mainline = 'F'
       AND NVL(tl.quantityshiprecv,0) > NVL(tl.quantityreceived,0)
     GROUP BY t.id, t.tranid, t.trandate, t.memo, t.custbody_kb_data_aprovacao,
              t.location, tl.transferlocation, t.status
     ORDER BY t.trandate ASC`);

  const hoje = hojeSP();
  return linhas.map((r) => ({
    toId: String(r.id),
    numero: r.numero,
    emissao: r.emissao,
    origem: r.origem,
    destino: r.destino,
    memo: r.memo || '',
    linhas: Number(r.linhas),
    aReceber: Number(r.a_receber),
    // "Atrasada" aqui é a mesma leitura do Kanban: expedida e ainda não recebida.
    atrasada: r.emissao < hoje,
  }));
}

/**
 * Linhas de uma TO para a tela de conferência.
 *
 * Traz, por linha: o que foi expedido, o que já foi recebido, o que falta, e se o item
 * exige lote. O `orderLine` é a chave para casar a conferência de volta com a TO.
 */
async function detalharTO(toId, localidade) {
  const linhas = await suiteQL(`
    SELECT tl.linesequencenumber AS order_line,
           tl.item AS item_id,
           i.itemid AS codigo,
           BUILTIN.DF(tl.item) AS nome,
           NVL(tl.quantity,0)          AS pedida,
           NVL(tl.quantityshiprecv,0)  AS expedida,
           NVL(tl.quantityreceived,0)  AS recebida,
           BUILTIN.DF(tl.units) AS unidade,
           NVL(i.islotitem,'F')    AS lote,
           NVL(i.isserialitem,'F') AS serie
      FROM transactionline tl
      JOIN item i ON i.id = tl.item
     WHERE tl.transaction = ${Number(toId)}
       AND tl.mainline = 'F'
       AND tl.transferlocation = ${Number(localidade)}
     ORDER BY tl.linesequencenumber`);

  if (!linhas.length) {
    throw Object.assign(
      new Error('Esta TO não tem linhas para esta unidade. Confira o destino.'),
      { status: 404 }
    );
  }

  return linhas.map((r) => {
    const expedida = Number(r.expedida);
    const recebida = Number(r.recebida);
    return {
      orderLine: Number(r.order_line),
      itemId: String(r.item_id),
      codigo: r.codigo,
      nome: r.nome,
      unidade: r.unidade || 'un',
      pedida: Number(r.pedida),
      expedida,
      recebida,
      aReceber: Math.max(expedida - recebida, 0),
      exigeLote: r.lote === 'T' || r.serie === 'T',
    };
  });
}

// ────────────────────────────────────────────────────────────────
// Montagem das linhas do recebimento
// ────────────────────────────────────────────────────────────────

/**
 * Monta uma linha do Item Receipt.
 *
 * @param l { orderLine, itemId, codigo, qtd, exigeLote,
 *            lotes:[{ lote, validade, qtd, binId, statusId }] }
 */
function montarLinhaRecebimento(l, ctx) {
  const qtd = Number(l.qtd);

  // Linha não conferida ou recusada: o saldo volta para a TO.
  if (!(qtd > 0)) {
    return { orderLine: Number(l.orderLine), itemReceive: false };
  }

  const linha = {
    orderLine: Number(l.orderLine),
    itemReceive: true,
    quantity: qtd,
    location: { id: String(ctx.localidade) },
  };
  if (l.memo) linha.memo = l.memo;

  const atribs = (l.lotes || []).filter((x) => Number(x.qtd) > 0);

  if (!atribs.length) {
    if (l.exigeLote) {
      throw Object.assign(new Error(
        `O item ${l.codigo} é controlado por lote. Informe lote e validade antes de receber.`
      ), { status: 400 });
    }
    return linha;
  }

  // A soma precisa fechar exatamente. É daqui que vem o erro
  // "The total inventory detail quantity must be N".
  const soma = atribs.reduce((s, x) => s + Number(x.qtd), 0);
  if (Math.abs(soma - qtd) > EPS) {
    throw Object.assign(new Error(
      `Item ${l.codigo}: os lotes somam ${soma}, mas a linha recebe ${qtd}. ` +
      `A soma precisa ser exata.`
    ), { status: 400 });
  }

  // Lote repetido na mesma linha confunde o NetSuite: consolidamos antes de enviar.
  const porLote = new Map();
  for (const a of atribs) {
    const chave = `${a.lote}|${a.validade || ''}`;
    if (porLote.has(chave)) porLote.get(chave).qtd += Number(a.qtd);
    else porLote.set(chave, { ...a, qtd: Number(a.qtd) });
  }

  linha.inventoryDetail = {
    // O NetSuite valida este total contra a soma das atribuições E contra a quantidade
    // da linha. Enviar os três coerentes evita o erro mais comum deste endpoint.
    quantity: qtd,
    inventoryAssignment: {
      items: [...porLote.values()].map((a) => {
        // Na ENTRADA o lote vai como texto: ele pode ainda não existir no NetSuite.
        const item = { quantity: Number(a.qtd), receiptInventoryNumber: String(a.lote) };
        if (a.validade)  item.expirationDate   = a.validade;   // ISO, AAAA-MM-DD
        if (a.binId)     item.binNumber        = { id: String(a.binId) };
        if (a.statusId)  item.inventoryStatus  = { id: String(a.statusId) };
        return item;
      }),
    },
  };
  return linha;
}

// ────────────────────────────────────────────────────────────────
// Idempotência
// ────────────────────────────────────────────────────────────────

async function jaRecebido(filaId) {
  const r = await suiteQL(`
    SELECT id, tranid FROM transaction
     WHERE recordtype = 'itemreceipt'
       AND ${CAMPOS.origemFila} = ${sqlTexto(filaId)}`);
  return r.map((x) => ({ id: String(x.id), numero: x.tranid }));
}

// ────────────────────────────────────────────────────────────────
// Gravação
// ────────────────────────────────────────────────────────────────

/**
 * Grava o recebimento de uma TO.
 *
 * @param p.filaId      chave de idempotência (a conferência inteira)
 * @param p.toId        ID da Ordem de Transferência
 * @param p.localidade  localidade de destino (vem do aparelho, não do pedido)
 * @param p.linhas      [{ orderLine, itemId, codigo, qtd, exigeLote, lotes:[...] }]
 *                      Linhas com qtd 0 são enviadas como não recebidas, de propósito:
 *                      é o que devolve o saldo para a TO.
 */
async function receberTO(p) {
  if (!p.filaId)     throw Object.assign(new Error('filaId é obrigatório.'), { status: 400 });
  if (!p.toId)       throw Object.assign(new Error('toId é obrigatório.'), { status: 400 });
  if (!p.localidade) throw Object.assign(new Error('localidade é obrigatória.'), { status: 400 });

  // 1. Reenvio offline não duplica recebimento
  const existentes = await jaRecebido(p.filaId);
  if (existentes.length) return { recebimentos: existentes, jaExistia: true };

  // 2. Confere a conferência contra a TO de verdade, não contra o que o app mandou.
  //    Entre a abertura da tela e a confirmação, o armazém pode ter expedido mais.
  const daTO = await detalharTO(p.toId, p.localidade);
  const porLinha = new Map(daTO.map((x) => [x.orderLine, x]));

  const linhas = (p.linhas || []).map((l) => {
    const ref = porLinha.get(Number(l.orderLine));
    if (!ref) {
      throw Object.assign(new Error(
        `A linha ${l.orderLine} não existe mais nesta TO. Atualize a tela e confira de novo.`
      ), { status: 409 });
    }
    const qtd = Number(l.qtd) || 0;
    if (qtd > ref.aReceber + EPS) {
      throw Object.assign(new Error(
        `Item ${ref.codigo}: você conferiu ${qtd}, mas só há ${ref.aReceber} a receber. ` +
        `Se chegou a mais, avise o armazém — o excedente não entra por aqui.`
      ), { status: 409 });
    }
    return { ...l, codigo: ref.codigo, exigeLote: ref.exigeLote, qtd };
  });

  // Linhas da TO que o app não mandou entram como não recebidas, devolvendo o saldo.
  const mandadas = new Set(linhas.map((l) => Number(l.orderLine)));
  daTO.forEach((ref) => {
    if (!mandadas.has(ref.orderLine)) {
      linhas.push({ orderLine: ref.orderLine, codigo: ref.codigo, qtd: 0 });
    }
  });

  if (!linhas.some((l) => Number(l.qtd) > 0)) {
    throw Object.assign(new Error('Nenhum item conferido. Confira ao menos um item para receber.'),
      { status: 400 });
  }

  // 3. Valida todas as linhas antes de enviar qualquer coisa
  const ctx = { localidade: p.localidade };
  const itens = linhas.map((l) => montarLinhaRecebimento(l, ctx));

  // 4. Transforma a TO em Item Receipt
  const corpo = {
    tranDate: hojeSP(),
    memo: montarMemo(MEMOS.recebimento, {
      to: p.numeroTO || p.toId,
      unidade: p.unidadeNome || p.localidade,
      usuario: p.usuario,
      data: hojeSP().split('-').reverse().join('/'),
      fila: p.filaId,
    }),
    item: { items: itens },
  };
  corpo[CAMPOS.origemFila] = p.filaId;
  corpo[CAMPOS.usuarioApp] = p.usuario;
  // "Origem do App" não se aplica ao Recebimento: o campo só existe no Ajuste de Estoque,
  // onde serve para separar baixa de consumo de ajuste de contagem.

  const resp = await chamar(
    'POST', `/record/v1/transferOrder/${Number(p.toId)}/!transform/itemReceipt`, corpo
  );
  const id = (resp.headers.location || '').split('/').pop();
  if (!id) {
    throw new Error('O NetSuite aceitou o recebimento mas não devolveu o ID. Confira na TO.');
  }

  // 5. Estado da TO depois do recebimento, para o app dizer o que aconteceu com o saldo
  const restante = await detalharTO(p.toId, p.localidade).catch(() => []);
  const saldo = restante.reduce((s, x) => s + x.aReceber, 0);

  const num = await suiteQL(`SELECT tranid FROM transaction WHERE id = ${Number(id)}`);

  return {
    jaExistia: false,
    recebimentos: [{ id, numero: (num[0] && num[0].tranid) || id }],
    saldoRestante: saldo,
    // O Kanban passa a mostrar a TO nesta coluna. Dizer isso na tela evita o técnico
    // achar que algo deu errado quando a TO não some do quadro.
    situacaoTO: saldo > EPS ? 'Recebida parcial — saldo a enviar' : 'Recebida',
    itensComSaldo: restante.filter((x) => x.aReceber > 0)
      .map((x) => ({ codigo: x.codigo, nome: x.nome, aReceber: x.aReceber })),
  };
}

module.exports = {
  listarTOsAReceber, detalharTO, receberTO, montarLinhaRecebimento, jaRecebido,
};
