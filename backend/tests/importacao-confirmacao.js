const { test } = require("node:test");
const assert = require("node:assert/strict");
const { digest } = require("../services/persistenciaImportacao");
const { detalharParte, resumoAceites } = require("../services/planoImportacao");

const o = { id: "op", plano: digest("plano") };
const efeito = { tipo: "PESO_ATUAL", pesoAtual: 111, pesoPrevisto: 210, exigeAceite: true, avisos: [] };
function parte(destino, efeitos = [efeito, efeito]) {
  const itens = efeitos.map((e, i) => ({ idLocal: "p" + i, tipo: "pesagem", brinco: "0012",
    classificacao: "APTO_CRIACAO", efeitos: [e], motivos: [] }));
  return { linhas: [2,3], selecao: { itens: itens.map(i => ({ idLocal: i.idLocal, dados: {} })) },
    parecer: { itens }, resultado: { itens: itens.map(i => ({ idLocal: i.idLocal, ...destino })) } };
}
const detalhes = (destino, efeitos, op = o) => detalharParte(op, parte(destino, efeitos));
const animal = { animal: { id: 1, nome: "A" } };
test("um efeito por destino mesmo com várias medições", () => {
  const d = detalhes(animal);
  assert.equal(d.efeitos.length, 1);
  assert.equal(d.registros.length, 2);
  assert.equal(d.efeitos[0].brinco, "0012");
  assert.ok(d.efeitos[0].aceite);
});
test("destino temporário, ID oficial, operação e versão de plano não são intercambiáveis", () => {
  const partes = [detalhes(animal), detalhes({ vinculo: { idLocalCadastro: "1" } }),
    detalhes(animal, undefined, { ...o, id: "outra" }), detalhes(animal, undefined, { ...o, plano: digest("novo") })];
  assert.equal(new Set(partes.map(p => p.efeitos[0].aceite)).size, 4);
});
test("efeitos conflitantes para o mesmo destino interrompem a revisão", () => {
  assert.throws(() => detalhes(animal, [efeito, { ...efeito, pesoAtual: 120 }]), { codigo: "EFEITO_INCONSISTENTE" });
});
test("a ordem de aceites não importa, a composição exata importa", () => {
  const a = digest(1), b = digest(2);
  assert.equal(resumoAceites([a,b]), resumoAceites([b,a]));
  assert.notEqual(resumoAceites([a,b]), resumoAceites([a]));
  for (const invalido of [[a,a], ["sim"], true, null, Array(1), [1]]) {
    assert.throws(() => resumoAceites(invalido), { codigo: "ACEITES_INVALIDOS" });
  }
});
