const { test } = require("node:test");
const assert = require("node:assert/strict");
const { digest, validarOperacao, identificacao } = require("../services/persistenciaImportacao");

test("5.3 • canônico por campos, sensível à ordem da origem e aos tipos", () => {
  const dados = { brinco: "0012", data: "2024-02-29", peso: 100.75, incerto: false };
  assert.equal(digest({ dados }), digest({ dados: Object.fromEntries(Object.entries(dados).reverse()) }));
  assert.notEqual(digest([1, "1"]), digest(["1", 1]));
  const valores = [{}, { v: false }, { v: null }, { v: "0012" }, { v: "012" }, { v: "12" }, { v: 12 }];
  assert.equal(new Set(valores.map(v => digest(v))).size, valores.length);
});

for (const [caso, valor] of [
  ["indefinido explícito", undefined], ["número não finito", Infinity], ["NaN", NaN],
  ["inteiro impreciso", Number.MAX_SAFE_INTEGER + 1], ["zero negativo", -0],
  ["data com horário", new Date(0)], ["mapa sem conversão", new Map()], ["NUL", "\0"],
  ["Unicode malformado", "\ud800"], ["vetor esparso", Array(2)], ["BigInt", 3n],
]) {
  test("5.3 • rejeita " + caso, () => {
    assert.throws(() => digest({ valor }), { codigo: "VALOR_INVALIDO" });
  });
}

test("5.3 • limite medido em bytes com envelope e caracteres multibyte", () => {
  const item = { observacao: "á🐂" };
  const bytes = Buffer.byteLength(JSON.stringify(item));
  assert.equal(digest(item, bytes), digest(item));
  assert.throws(() => digest(item, bytes - 1), { codigo: "EVIDENCIA_EXCESSIVA" });
});

test("5.3 • mudança de escopo, manifesto ou versão invalida o conteúdo", () => {
  const o = { contrato: 1, revisao: 1, autor: "a", perfil: "usuario", propriedade: 1,
    titular: "a", sessao_ref: "s", rascunho: "r", manifesto: [digest("a"), digest("b")] };
  o.abertura = digest([identificacao(o), o.manifesto]);
  validarOperacao(o);
  for (const campos of [{ titular: "b" }, { autor: "b" }, { revisao: 2 }, { manifesto: o.manifesto.slice(1) },
    { manifesto: o.manifesto.toReversed() }, { propriedade: 2 }, { sessao_ref: "outra" }]) {
    assert.throws(() => validarOperacao({ ...o, ...campos }), { codigo: "REVISAO_INCONSISTENTE" });
  }
  assert.throws(() => validarOperacao({ ...o, contrato: 2 }), { codigo: "VERSAO_INCOMPATIVEL" });
});
