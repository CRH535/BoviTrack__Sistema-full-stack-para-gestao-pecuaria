const assert = require("node:assert/strict");
const { test } = require("node:test");
const { tiposCompativeis, pesoArmazenado } = require("../services/conferenciaPesagens");
const { divergenciasAplicacao } = require("../services/conferenciaVacinacoes");
const { novaColisao } = require("../services/confirmacaoEvento");

const peso = { animal_id: 7, data_pesagem: "2026-02-01", peso_kg: "1.01", tipo_pesagem: "ROTINA", metodo: "FITA" };
const dose = { animal_id: 7, vacina_id: 12, data_aplicacao: "2026-02-01" };
test("compatibilidade parcial não torna dois métodos diferentes equivalentes", () => {
  assert.ok(tiposCompativeis({ tipo: "A" }, { tipo: "A", metodo: "FITA" }));
  assert.ok(tiposCompativeis({}, { tipo: "B", metodo: "FITA" }));
  assert.ok(!tiposCompativeis({ metodo: "BALANCA" }, { metodo: "FITA" }));
  assert.ok(!tiposCompativeis({ tipo: "A" }, { tipo: "B" }));
});
test("precisão de armazenamento preserva meia unidade decimal", () => {
  assert.equal(pesoArmazenado(1.005), 1.01);
  assert.equal(pesoArmazenado(1.004), 1);
});
test("só pede confirmação ao introduzir nova correspondência importada", () => {
  assert.ok(novaColisao("pesagem", { ...peso, metodo: "BALANCA" }, peso));
  assert.ok(!novaColisao("pesagem", { ...peso, metodo: null }, peso));
  assert.ok(!novaColisao("pesagem", { ...peso, observacao: "Outra" }, peso));
});
test("transferência, data e produto mudam a chave da aplicação", () => {
  for (const mudanca of [{ animal_id: 8 }, { vacina_id: 13 }, { data_aplicacao: "2026-02-02" }]) {
    assert.ok(novaColisao("vacinacao", { ...dose, ...mudanca }, dose));
  }
  assert.ok(!novaColisao("vacinacao", { ...dose, proxima_dose: "2026-03-01" }, dose));
});
test("divergências complementares não alteram a identidade da dose", () => {
  assert.deepEqual(divergenciasAplicacao({ proxima_dose: true, observacao: false }), ["proxima_dose"]);
  assert.deepEqual(divergenciasAplicacao({ proxima_dose: true, observacao: true }), ["proxima_dose", "observacao"]);
});
