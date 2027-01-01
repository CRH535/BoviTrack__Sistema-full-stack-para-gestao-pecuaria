const assert = require("node:assert/strict");
const { test } = require("node:test");
const { criarAnimal } = require("../services/criarAnimal");
const { criarPesagem } = require("../services/criarPesagem");
const { criarVacinacao } = require("../services/criarVacinacao");
const { ErroCadastro } = require("../services/erroCadastro");

const ator = { id: 7, perfil: "usuario" };
const cadastro = { nome: "Teste", sexo: "F", especie: "Bovino", propriedade_id: 1 };
const medida = { data_pesagem: "2024-02-29", peso_kg: 123.45, tipo_pesagem: "ROTINA" };
const aplicacao = { animal_id: 5, vacina_id: 3, data_aplicacao: "2024-02-29" };

for (const [nome, operacao] of [
  ["animal", db => criarAnimal(db, ator, { ...cadastro, idade: 2 })],
  ["pesagem", db => criarPesagem(db, ator, 5, { ...medida, sincronizar: false })],
  ["vacinação", db => criarVacinacao(db, ator, { ...aplicacao, usuario_id: 9 })],
]) {
  test(nome + " rejeita campos extras antes de consultar o banco", async () => {
    const cliente = { query: () => assert.fail("consulta indevida") };
    await assert.rejects(operacao(cliente), erro => erro instanceof ErroCadastro &&
      erro.codigo === "DADOS_INVALIDOS" && erro.message.startsWith("Campos não permitidos:"));
  });
}

test("criação mantém identificadores e metadados do erro de unicidade para o chamador", async () => {
  const erro = Object.assign(new Error("conflito"), {
    code: "23505", constraint: "animais_propriedade_numero_brinco_uidx",
  });
  const cliente = { async query(sql, args) {
    if (sql.includes("FROM propriedades")) return { rows: [{ id: 1, usuario_id: 7 }] };
    if (sql.includes("FROM animais")) {
      assert.deepEqual(args, [1, "0012"]);
      return { rows: [] };
    }
    assert.match(sql, /INSERT INTO animais/);
    assert.equal(args[1], "0012");
    throw erro;
  } };
  await assert.rejects(criarAnimal(cliente, ator, { ...cadastro, numero_brinco: " 0012 " }), e => e === erro);
});

test("pesagem verifica o identificador antes dos campos e não sincroniza se o INSERT falha", async () => {
  const erro = new Error("inserção recusada");
  const cliente = { async query(sql, args) {
    if (sql.startsWith("SELECT")) {
      assert.match(sql, /FOR UPDATE/);
      return { rows: [{ id: 5, propriedade_id: 1 }] };
    }
    assert.match(sql, /INSERT INTO pesagens/);
    assert.deepEqual(args, [5, "2024-02-29", 123.45, "ROTINA", null, null, null, ator.id]);
    throw erro;
  } };
  await assert.rejects(criarPesagem(cliente, ator, "1e0", {}), { codigo: "ANIMAL_INVALIDO" });
  await assert.rejects(criarPesagem(cliente, ator, "5", medida), e => e === erro);
});

test("vacinação recusa titulares diferentes inclusive para administrador", async () => {
  const cliente = { async query(sql, args) {
    assert.match(sql, /^SELECT/);
    assert.deepEqual(args.slice(1), ["admin", 7]);
    return { rows: [{ usuario_id: args[0] === aplicacao.animal_id ? 1 : 2 }] };
  } };
  await assert.rejects(criarVacinacao(cliente, { ...ator, perfil: "admin" }, aplicacao),
    { codigo: "TITULARES_DIFERENTES" });
});
