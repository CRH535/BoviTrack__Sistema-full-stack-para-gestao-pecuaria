const { createHmac } = require("node:crypto");
const { exigir } = require("./persistenciaImportacao");

// Uso interno, depois do aceite (número zero) ou da gravação. O MAC cobre os
// bytes enviados ao SQL e a transação atual. Não é um comprovante reutilizável.
async function registrarExecucao(db, o, numero, dados) {
  const chave = process.env.CONFIRMACAO_IMPORTACAO_CHAVE;
  exigir(/^[a-f0-9]{64}$/.test(chave || ""), "CONFIRMACAO_INDISPONIVEL");
  const subchave = createHmac("sha256", Buffer.from(chave, "hex")).update("importacao-sql-v1").digest();
  const { rows: [{ xid }] } = await db.query("SELECT pg_current_xact_id()::text AS xid");
  const corpo = JSON.stringify(dados);
  const mensagem = ["execucao-sql-v1", xid, o.id, o.revisao, o.aceite_ref, numero, corpo].join(":");
  const assinatura = createHmac("sha256", subchave).update(mensagem).digest();
  const { rows: [r] } = await db.query(
    "SELECT bovitrack_app.registrar_execucao($1,$2,$3,$4) AS instante", [o.id, numero, corpo, assinatura]);
  exigir(r?.instante, "REVISAO_NECESSARIA");
}

module.exports = { registrarExecucao };
