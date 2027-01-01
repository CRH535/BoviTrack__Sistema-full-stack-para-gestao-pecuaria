// Manutenção explícita no runner local descartável. Não abre conexão nem
// disponibiliza privilégios de limpeza ao usuário da API.
const { PRAZOS } = require("../services/operacoesImportacao");

module.exports = async function limpar(db) {
  const { rows: [banco] } = await db.query("SELECT current_database() nome, inet_server_addr()::text endereco");
  if (!/^bovitrack_supabase_test_[0-9a-f]{16}$/.test(banco.nome) ||
      !["127.0.0.1/32", "::1/128"].includes(banco.endereco)) throw new Error("Banco fora do runner isolado");
  await db.query("BEGIN");
  try {
    const { rows } = await db.query(`SELECT id FROM bovitrack_app.importacoes o
      WHERE (expira_em<=now() OR encerrada_em IS NOT NULL)
        AND (encerrada_em IS NULL OR encerrada_em<=now()-$1::interval OR
          EXISTS (SELECT FROM bovitrack_app.importacao_lotes l WHERE l.operacao=o.id))
      ORDER BY expira_em LIMIT 100 FOR UPDATE SKIP LOCKED`, [PRAZOS.recibo]);
    const ids = rows.map(r => r.id);
    await db.query(`UPDATE bovitrack_app.importacoes SET estado='EXPIRADA',encerrada_em=expira_em
      WHERE id=ANY($1::uuid[]) AND encerrada_em IS NULL`, [ids]);
    const lotes = await db.query("DELETE FROM bovitrack_app.importacao_lotes WHERE operacao=ANY($1::uuid[])", [ids]);
    const recibos = await db.query(`DELETE FROM bovitrack_app.importacoes
      WHERE id=ANY($1::uuid[]) AND encerrada_em<=now()-$2::interval`, [ids, PRAZOS.recibo]);
    await db.query("COMMIT");
    return { lotes: lotes.rowCount, recibos: recibos.rowCount };
  } catch (erro) {
    await db.query("ROLLBACK");
    throw erro;
  }
};
