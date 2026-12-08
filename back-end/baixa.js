/**
 * Baixa de estoque — monta e grava o Ajuste de Estoque (Inventory Adjustment).
 *
 * REGRAS QUE O NETSUITE EXIGE E QUE QUEBRAM SILENCIOSAMENTE SE IGNORADAS
 * ---------------------------------------------------------------------
 * 1. SINAL NEGATIVO EM DOIS LUGARES. A quantidade da linha (adjustQtyBy) e a quantidade de
 *    CADA atribuição do inventoryDetail precisam ser negativas, e a soma das atribuições
 *    tem que bater exatamente com a quantidade da linha. Se divergir, o NetSuite recusa o
 *    registro inteiro — não grava parcialmente.
 *
 * 2. UM AJUSTE POR CONTA DE CBV. A conta do ajuste vem do campo cogsaccount do item, não de
 *    um motivo escolhido pelo usuário. Itens com contas diferentes não cabem no mesmo
 *    ajuste, então uma baixa de 5 itens pode virar 2 ou 3 documentos no NetSuite.
 *    (Mesma regra do Suitelet kb_sl_kanban_ordens_transferencia.js.)
 *
 * 3. IDEMPOTÊNCIA. O app funciona offline e reenvia. Se a primeira chamada gravou mas a
 *    resposta se perdeu, um reenvio duplicaria o custo. Antes de gravar, procuramos um
 *    ajuste já existente com o mesmo ID da fila local.
 *
 * 4. ROLLBACK. Se o segundo ajuste de um grupo falhar, o primeiro já está gravado. Desfazemos
 *    os criados e devolvemos erro, para a baixa ser tudo ou nada.
 */

const { chamar, suiteQL, sqlTexto, contasCBV, subsidiariaDaLocalidade, CAMPOS } = require('./netsuite');
const { CONTAS, MEMOS, montarMemo } = require('./config-contabil');

const EPS = 0.00001;

/** Data de hoje no fuso de São Paulo, em ISO (o NetSuite espera YYYY-MM-DD). */
function hojeSP() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
}

// ────────────────────────────────────────────────────────────────
// 1. Idempotência
// ────────────────────────────────────────────────────────────────

/** Ajustes já gravados com este ID de fila. Vazio = pode gravar. */
async function jaGravado(filaId) {
  const linhas = await suiteQL(`
    SELECT id, tranid
      FROM transaction
     WHERE recordtype = 'inventoryadjustment'
       AND ${CAMPOS.origemFila} = ${sqlTexto(filaId)}`);
  return linhas.map((r) => ({ id: String(r.id), numero: r.tranid }));
}

// ────────────────────────────────────────────────────────────────
// 2. Montagem das linhas
// ────────────────────────────────────────────────────────────────

/**
 * Monta uma linha do ajuste a partir de um item e das suas atribuições de lote.
 *
 * @param item   { itemId, qtd, lotes:[{ lote, loteId, qtd, bin, binId, status, statusId }] }
 * @param ctx    { localidade, departamento, classe, exigeDetalhe }
 */
function montarLinha(item, ctx) {
  const qtd = Math.abs(Number(item.qtd));
  if (!(qtd > 0)) throw new Error(`Quantidade inválida para o item ${item.codigo || item.itemId}.`);

  const linha = {
    item: { id: String(item.itemId) },
    // ── sinal negativo: é uma SAÍDA de estoque ──
    adjustQtyBy: -qtd,
    location: { id: String(ctx.localidade) },
  };
  if (ctx.departamento) linha.department = { id: String(ctx.departamento) };
  if (ctx.classe)       linha.class      = { id: String(ctx.classe) };
  if (item.memo)        linha.memo       = item.memo;

  const atribs = (item.lotes || []).filter((l) => Number(l.qtd) > 0);

  if (!atribs.length) {
    if (item.exigeLote) {
      throw new Error(
        `O item ${item.codigo || item.itemId} é controlado por lote e nenhum lote foi informado.`
      );
    }
    return linha;
  }

  // A soma das atribuições tem que fechar com a quantidade da linha.
  const soma = atribs.reduce((s, l) => s + Math.abs(Number(l.qtd)), 0);
  if (Math.abs(soma - qtd) > EPS) {
    throw new Error(
      `Item ${item.codigo || item.itemId}: os lotes somam ${soma}, mas a baixa é de ${qtd}. ` +
      `A soma precisa ser exata.`
    );
  }

  linha.inventoryDetail = {
    inventoryAssignment: {
      items: atribs.map((l) => {
        const a = {
          // Na SAÍDA o campo é issueInventoryNumber (não receiptInventoryNumber, que é entrada).
          issueInventoryNumber: l.loteId
            ? { id: String(l.loteId) }
            : { refName: String(l.lote) },
          // ── sinal negativo também aqui ──
          quantity: -Math.abs(Number(l.qtd)),
        };
        if (l.binId)    a.binNumber      = { id: String(l.binId) };
        if (l.statusId) a.inventoryStatus = { id: String(l.statusId) };
        // Localização Brasil + Lot Auto Numbering acrescentam Origem e Nº de Controle FCI
        // ao detalhe de estoque. Na saída o NetSuite herda do próprio lote; só preencha
        // se a sua conta exigir explicitamente (ver guia de implantação).
        if (l.origemId) a.custrecord_bra_origin = { id: String(l.origemId) };
        return a;
      }),
    },
  };
  return linha;
}

// ────────────────────────────────────────────────────────────────
// 3. Agrupamento por conta de CBV
// ────────────────────────────────────────────────────────────────

async function agruparPorConta(itens) {
  // A contabilidade pode optar por uma conta única para o consumo do app. Nesse caso não
  // há o que agrupar: tudo vai num ajuste só.
  if (CONTAS.consumoForcada) {
    return [{ conta: CONTAS.consumoForcada, contaNome: 'Conta de consumo do app', itens }];
  }

  const contas = await contasCBV(itens.map((i) => i.itemId));

  const semConta = itens.filter((i) => !contas[String(i.itemId)]);
  if (semConta.length) {
    throw new Error(
      'Itens sem Conta de CBV no cadastro: ' +
      semConta.map((i) => i.codigo || i.itemId).join(', ') +
      '. Preencha o cadastro antes de dar baixa.'
    );
  }

  const grupos = new Map();
  itens.forEach((i) => {
    const c = contas[String(i.itemId)];
    if (!grupos.has(c.conta)) grupos.set(c.conta, { conta: c.conta, contaNome: c.contaNome, itens: [] });
    grupos.get(c.conta).itens.push(i);
  });
  return [...grupos.values()];
}

// ────────────────────────────────────────────────────────────────
// 4. Gravação
// ────────────────────────────────────────────────────────────────

async function criarAjuste(grupo, ctx) {
  const corpo = {
    account:    { id: String(grupo.conta) },
    adjLocation:{ id: String(ctx.localidade) },
    trandate:   hojeSP(),
    memo: ctx.memo || montarMemo(MEMOS.consumo, {
      unidade: ctx.unidadeNome || ctx.localidade,
      usuario: ctx.usuario, aparelho: ctx.aparelho,
      data: hojeSP().split('-').reverse().join('/'),
      fila: ctx.filaId, itens: grupo.itens.length, conta: grupo.contaNome,
    }),
    inventory:  { items: grupo.itens.map((i) => montarLinha(i, ctx)) },
  };
  // Só existe em conta OneWorld; vem da própria localidade (TO comum = uma subsidiária só).
  if (ctx.subsidiaria)  corpo.subsidiary = { id: String(ctx.subsidiaria) };
  if (ctx.departamento) corpo.department = { id: String(ctx.departamento) };
  if (ctx.classe)       corpo.class      = { id: String(ctx.classe) };

  // Rastreabilidade: o usuário de integração é sempre o mesmo, então quem lançou
  // de verdade vai num campo custom.
  corpo[CAMPOS.origemFila] = ctx.filaId;
  corpo[CAMPOS.usuarioApp] = ctx.usuario;
  if (CAMPOS.origemApp) corpo[CAMPOS.origemApp] = 'baixa';

  const resp = await chamar('POST', '/record/v1/inventoryadjustment', corpo);
  const location = resp.headers.location || '';
  const id = location.split('/').pop();
  if (!id) throw new Error('O NetSuite aceitou o ajuste mas não devolveu o ID.');
  return id;
}

/** Confere se a conta gravada é mesmo a de CBV — workflows da conta podem trocá-la no save. */
async function conferirConta(ajusteId, grupo) {
  const linhas = await suiteQL(`
    SELECT account FROM transaction WHERE id = ${Number(ajusteId)}`);
  const gravada = linhas[0] && String(linhas[0].account || '');
  if (gravada && gravada !== String(grupo.conta)) {
    throw new Error(
      `O NetSuite gravou o ajuste na conta ${gravada} em vez da Conta de CBV ` +
      `${grupo.contaNome}. Alguma regra da conta (workflow, script ou motivo de ajuste) ` +
      `está trocando a conta.`
    );
  }
}

async function excluirAjuste(id) {
  try {
    await chamar('DELETE', `/record/v1/inventoryadjustment/${id}`);
    return true;
  } catch (e) {
    console.error('[baixa] não foi possível desfazer o ajuste', id, e.message);
    return false;
  }
}

// ────────────────────────────────────────────────────────────────
// Entrada principal
// ────────────────────────────────────────────────────────────────

/**
 * Grava uma baixa. Tudo ou nada.
 *
 * @param {Object} p
 *   p.filaId       ID do lançamento na fila local do app — chave de idempotência.
 *   p.usuario      e-mail ou matrícula de quem lançou (vai para o campo custom).
 *   p.localidade   ID da localidade de onde sai o estoque.
 *   p.departamento / p.classe  opcionais.
 *
 * A subsidiária NÃO é parâmetro: vem da localidade. A operação usa TO comum, então origem e
 * destino estão sempre na mesma subsidiária, e deixar o app enviá-la só criaria uma chance
 * a mais de divergência.
 *   p.itens        [{ itemId, codigo, qtd, exigeLote, memo,
 *                     lotes:[{ lote, loteId, qtd, binId, statusId }] }]
 *
 * @returns { ajustes:[{id, numero, conta}], jaExistia:boolean }
 */
async function darBaixa(p) {
  if (!p.filaId)     throw new Error('filaId é obrigatório (idempotência).');
  if (!p.localidade) throw new Error('localidade é obrigatória.');
  if (!p.itens || !p.itens.length) throw new Error('Nenhum item para baixar.');

  // 1. Já foi gravado antes? Reenvio não duplica.
  const existentes = await jaGravado(p.filaId);
  if (existentes.length) {
    return { ajustes: existentes, jaExistia: true };
  }

  // 2. Agrupa por conta de CBV
  const grupos = await agruparPorConta(p.itens);

  // 3. Valida todas as linhas ANTES de gravar qualquer coisa
  const ctx = {
    localidade: p.localidade,
    subsidiaria: await subsidiariaDaLocalidade(p.localidade),
    departamento: p.departamento, classe: p.classe,
    filaId: p.filaId, usuario: p.usuario, aparelho: p.aparelho,
    memo: p.memo, unidadeNome: p.unidadeNome,
    memoLinha: MEMOS.linha ? montarMemo(MEMOS.linha, { usuario: p.usuario }) : null,
  };
  grupos.forEach((g) => g.itens.forEach((i) => montarLinha(i, ctx)));

  // 4. Grava, desfazendo tudo se algum falhar
  const criados = [];
  try {
    for (const g of grupos) {
      const id = await criarAjuste(g, ctx);
      criados.push({ id, conta: g.contaNome });
      await conferirConta(id, g);
    }
  } catch (e) {
    const naoDesfeitos = [];
    for (const c of criados) {
      if (!(await excluirAjuste(c.id))) naoDesfeitos.push(c.id);
    }
    const aviso = naoDesfeitos.length
      ? ` ATENÇÃO: não foi possível desfazer o(s) ajuste(s) ${naoDesfeitos.join(', ')}; verifique no NetSuite.`
      : '';
    const err = new Error('Baixa não realizada: ' + e.message + aviso);
    err.transitorio = e.transitorio;
    err.codigo = e.codigo;
    throw err;
  }

  // 5. Busca os números dos documentos para mostrar ao usuário
  const ids = criados.map((c) => Number(c.id)).join(',');
  const nums = await suiteQL(`SELECT id, tranid FROM transaction WHERE id IN (${ids})`);
  const porId = Object.fromEntries(nums.map((r) => [String(r.id), r.tranid]));

  return {
    jaExistia: false,
    ajustes: criados.map((c) => ({ id: c.id, numero: porId[c.id] || c.id, conta: c.conta })),
  };
}

module.exports = { darBaixa, jaGravado, montarLinha, agruparPorConta, hojeSP };
