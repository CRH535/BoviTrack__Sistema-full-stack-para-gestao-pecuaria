const { comAtorSupabase, identidadeDaRequisicao } = require("../database/contextoRls");
const { operacao, leitura, conferirValidade } = require("./operacoesImportacao");
const { exigir } = require("./persistenciaImportacao");
const { estabilizar } = require("./confirmacaoImportacao");
const { revalidarParaAceite } = require("./revalidacaoImportacao");
const { evidenciaLote, seloLote, detalharParte } = require("./planoImportacao");
const { registrarExecucao } = require("./registroExecucao");
const { gravarLote } = require("./gravarLoteImportacao");
const { ErroCadastro } = require("./erroCadastro");
const { UUID } = require("./supabaseAuth");

function validarPedido(id, revisao, numero) {
  exigir(typeof id === "string" && UUID.test(id) && Number.isInteger(revisao) && revisao > 0 &&
    Number.isInteger(numero) && numero > 0 && numero <= 5000, "PEDIDO_INVALIDO");
}

async function localizar(db, id, revisao, numero, bloquear) {
  const o = await operacao(db, id, bloquear);
  exigir(o.revisao === revisao, "REVISAO_INCOMPATIVEL");
  exigir(numero <= o.manifesto.length, "PARTE_INESPERADA");
  return o;
}

// Uma única fotografia para o último número confirmado e o recibo solicitado.
// A chave de repetição inclui sempre o número, inclusive depois de um timeout.
async function progresso(db, o, numero) {
  const { rows: [r] } = await db.query(`SELECT a.selo, e.resultado, e.concluido_em,
      (SELECT max(numero) FROM bovitrack_app.execucao_lotes WHERE operacao=$1) AS ultimo,
      bovitrack_app.revisao_superada($1) AS superada
    FROM bovitrack_app.autorizacoes_lote a
    LEFT JOIN bovitrack_app.execucao_lotes e USING (operacao,numero)
    WHERE a.operacao=$1 AND a.numero=$2`, [o.id, numero]);
  exigir(r, "NOVA_AUTORIZACAO_NECESSARIA");
  const concluidos = r.ultimo ?? 0;
  const fim = concluidos === o.manifesto.length;
  const estado = o.encerrada_em ? o.estado : o.vencida ? "EXPIRADA" : r.superada ? "SUPERADA" :
    fim ? "CONCLUIDA" : concluidos ? "PARCIAL" : "AUTORIZADA";
  const recibo = r.resultado ? { operacao: o.id, revisao: o.revisao, numero,
    concluidoEm: r.concluido_em.toISOString(), ...r.resultado } : null;
  exigir((numero <= concluidos) === Boolean(recibo));
  return { selo: r.selo, estado, concluidos, recibo,
    proximo: fim || o.encerrada_em || o.vencida || r.superada ? null : concluidos + 1 };
}

async function consultar(req, id, revisao, numero) {
  validarPedido(id, revisao, numero);
  return leitura(req, async db => {
    const o = await localizar(db, id, revisao, numero, false);
    const { estado, concluidos, proximo, recibo } = await progresso(db, o, numero);
    return { estado, concluidos, proximo, recibo };
  });
}

async function bloquearDestinos(db, ator, o, numero) {
  await estabilizar(db, ator, o, numero);
  // Entre importações, reservar também chaves ausentes, em ordem global.
  // No INSERT a unicidade continua arbitrando a corrida com o cadastro individual.
  await db.query(`SELECT pg_advisory_xact_lock(chave) FROM (
    SELECT DISTINCT hashtextextended('brinco:' || $3::text || ':' || brinco,0) AS chave
    FROM bovitrack_app.importacao_itens WHERE operacao=$1 AND numero=$2
      AND NOT ignorado AND tipo='animal' AND destino IS NULL ORDER BY chave
    ) chaves`, [o.id, numero, o.propriedade]);
  const { rows: [propriedade] } = await db.query(
    "SELECT id,nome FROM propriedades WHERE id=$1 AND usuario_id=$2", [o.propriedade, o.titular]);
  exigir(propriedade, "PROPRIEDADE_INDISPONIVEL");
  return propriedade;
}

// Cada chamada identifica uma única parte. A rota não aceita dados de negócio.
// A chamada seguinte, mesmo após perda do COMMIT, sempre passa pela trava
// da operação e pela consulta do recibo antes de qualquer criação.
async function executar(req, id, revisao, numero, {comMetadados=false,propriedadeId}={}) {
  validarPedido(id, revisao, numero);
  const identidade = identidadeDaRequisicao(req);
  let aguardandoCommit = false;
  try {
    return await comAtorSupabase(req, async (db, ator) => {
      const o = await operacao(db,id,true);
      exigir(propriedadeId===undefined || o.propriedade===propriedadeId,"OPERACAO_INDISPONIVEL");
      exigir(o.revisao===revisao,"REVISAO_INCOMPATIVEL");
      exigir(numero<=o.manifesto.length,"PARTE_INESPERADA");
      exigir(o.confirmada_em, "CONFIRMACAO_NECESSARIA");
      await db.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,
        [["revisao", o.autor, o.propriedade, o.rascunho].join(":")]);
      const p = await progresso(db, o, numero);
      if (p.recibo) return comMetadados ? { recibo:p.recibo, novo:false } : p.recibo;
      conferirValidade(o);
      exigir(o.estado === "CONFIRMADA" && p.estado !== "SUPERADA", "REVISAO_SUPERADA");
      exigir(numero === p.proximo, "LOTE_FORA_DE_ORDEM");
      const propriedade = await bloquearDestinos(db, ator, o, numero);
      const parte = await revalidarParaAceite(db, identidade, o.id, numero);
      exigir(!parte.parecer.errosEstruturais.length && parte.parecer.itens.every(i =>
        ["APTO_CRIACAO","REFERENCIA_EXISTENTE","IGNORADO"].includes(i.classificacao)), "REVISAO_NECESSARIA");
      const detalhes = detalharParte(o, parte);
      exigir(p.selo === seloLote(o, propriedade, numero, evidenciaLote(parte, detalhes)), "REVISAO_NECESSARIA");
      const resultado = await gravarLote(db, ator, o, parte, detalhes);
      await registrarExecucao(db, o, numero, resultado);
      const salvo = await progresso(db, o, numero);
      exigir(salvo.recibo && salvo.concluidos === numero);
      aguardandoCommit = true;
      return comMetadados ? { recibo:salvo.recibo, novo:true } : salvo.recibo;
    });
  } catch (erro) {
    if (aguardandoCommit) exigir(false, "RESULTADO_DESCONHECIDO");
    if (erro instanceof ErroCadastro || ["23505","23514","23503"].includes(erro.code)) {
      exigir(false, "REVISAO_NECESSARIA");
    }
    if (erro.codigo) throw erro;
    exigir(false, "FALHA_TRANSITORIA");
  }
}

module.exports = { executar, consultar };
