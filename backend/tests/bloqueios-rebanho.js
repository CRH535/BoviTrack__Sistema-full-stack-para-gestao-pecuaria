const { test } = require("node:test");
const assert = require("node:assert/strict");
const { bloquearAnimais, estabilizarImportacao } = require("../services/bloqueiosRebanho");

const ator = { id: "titular", perfil: "usuario" };
const alvo = { propriedadeId: 1, titular: ator.id, animais: [{ id: 9, numero_brinco: "0012" }], produtos: [8, 4, 8] };

test("bloqueia por ID oficial crescente em uma consulta, sem duplicar candidatos", async () => {
  const db = { query: async (sql, args) => {
    assert.match(sql, /ORDER BY a.id FOR UPDATE OF a/);
    assert.deepEqual(args[0], [2, 10]);
    return { rows: [{ id: 2 }, { id: 10 }] };
  } };
  assert.equal((await bloquearAnimais(db, ator, [10, 2, 10])).length, 2);
});

test("ordem propriedade, catálogo, animais e produtos, sem controle da transação", async () => {
  const sqls = [];
  const db = { async query(sql, args) {
    sqls.push(sql);
    if (sql.includes("FROM propriedades")) return { rows: [{ usuario_id: ator.id }] };
    if (sql.includes("FROM animais")) return { rows: [{ ...alvo.animais[0], propriedade_id: 1 }] };
    if (sql.includes("FROM vacinas")) {
      assert.deepEqual(args[0], [4, 8]);
      return { rows: [{ id: 4 }, { id: 8 }] };
    }
    return { rows: [] };
  } };
  await estabilizarImportacao(db, ator, alvo);
  assert.equal(sqls.length, 4);
  assert.match(sqls[0], /FOR SHARE/);
  assert.match(sqls[1], /pg_advisory_xact_lock_shared/);
  assert.match(sqls[2], /FOR UPDATE OF a/);
  assert.match(sqls[3], /ORDER BY id FOR SHARE/);
});

test("não aceita titular diferente, nem para admin", async () => {
  const db = { query: async () => ({ rows: [{ usuario_id: "outro" }] }) };
  await assert.rejects(estabilizarImportacao(db, { ...ator, perfil: "admin" }, alvo),
    { codigo: "PROPRIEDADE_NAO_ENCONTRADA" });
});

for (const [motivo, animal] of [
  ["brinco", { id: 9, numero_brinco: "12", propriedade_id: 1 }],
  ["ID", { id: 10, numero_brinco: "0012", propriedade_id: 1 }],
  ["propriedade", { id: 9, numero_brinco: "0012", propriedade_id: 2 }],
]) test("interrompe antes de usar o produto quando muda " + motivo, async () => {
  const db = { async query(sql) {
    assert.doesNotMatch(sql, /FROM vacinas/);
    return { rows: sql.includes("FROM animais") ? [animal] : [{ usuario_id: ator.id }] };
  } };
  await assert.rejects(estabilizarImportacao(db, ator, alvo), { codigo: "IDENTIDADE_ALTERADA" });
});
