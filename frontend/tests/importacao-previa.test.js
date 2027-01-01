import assert from "node:assert/strict";
import { test } from "node:test";
import { interpretarTexto } from "../src/utils/importacao/interpretarTexto.js";
import { contarLinhas, dadosExibidos, filtrarItens, mensagemRevisao, mensagensRevisao, situacaoItem } from "../src/utils/importacao/apresentacao.js";

test("prévia conta linhas físicas incluindo linhas vazias, independentemente dos registros", () => {
  assert.equal(contarLinhas(""), 0);
  assert.equal(contarLinhas("A\r\n\r\nB\rC\n"), 5);
  const texto = "Brinco;Nome;Espécie;Sexo;Peso;Data da pesagem;Tipo\n0012;Lua;Bovino;F;350;15/12/2026;Rotina";
  const { itens } = interpretarTexto(texto);
  assert.deepEqual(itens.map((i) => i.origem.linha), [2, 2]);
  assert.equal(contarLinhas(texto), 2);
});

test("prévia apresenta números e datas brasileiros sem alterar a interpretação", () => {
  const { itens } = interpretarTexto("Pesagens\nBrinco;Peso;Data;Tipo;Método\n0012;350.5;2024-02-29;Pré-desmama;Balança");
  const original = structuredClone(itens);
  assert.deepEqual(dadosExibidos(itens[0]).slice(0, 4), ["350,5 kg", "29/02/2024", "Pré-desmama", "Balança"]);
  assert.deepEqual(filtrarItens(itens, "pesagem", "balanca"), itens);
  assert.deepEqual(filtrarItens(itens, "todos", "350,5"), itens);
  assert.deepEqual(itens, original);
});

test("prévia distingue avisos de pendências e preserva as referências", () => {
  const { itens, resumo } = interpretarTexto("Brinco;Nome;Espécie;Sexo\n001;Lua;Bovino;F\n001;Lua;Bovino;F\n00I2;Sol;Bovino;F\n004;Flor;;");
  assert.equal(situacaoItem(itens[0])[0], "repetido");
  assert.equal(itens[0].avisos[0].linhaRelacionada, 3);
  assert.equal(situacaoItem(itens[2])[0], "incerto");
  assert.equal(situacaoItem(itens[3])[0], "erro");
  assert.equal(filtrarItens(itens, "pendencias", "").length, resumo.comPendencias);
  assert.match(mensagemRevisao(itens[3].pendencias[0]), /Espécie/);
  assert.equal(filtrarItens(itens, "vacinacao", "Lua").length, 0);
});

test("prévia busca fora da primeira página e mantém distinção entre brincos", () => {
  const linhas = Array.from({ length: 50 }, (_, n) => n + ";Animal " + n + ";Bovino;F");
  const { itens } = interpretarTexto(["Brinco;Nome;Espécie;Sexo", ...linhas, "0012;Lótus;Bovino;M"].join("\n"));
  assert.deepEqual(filtrarItens(itens, "animal", "lotus").map((i) => i.referenciaAnimal), ["0012"]);
  assert.deepEqual(filtrarItens(itens, "todos", "0012").map((i) => i.origem.linha), [52]);
});

test("prévia resume repetições equivalentes e preserva histórico e pendências", () => {
  const { itens } = interpretarTexto("Brinco;Peso;Data;Tipo\n0012;330;01/01/2026;Rotina\n0012;330;01/01/2026;Rotina");
  const item = { ...itens[0], conferencia: { vinculo: { codigo: "SEM_CADASTRO_NO_LOTE" },
    pesagem: { pendencias: [], avisos: [{ codigo: "POSSIVEL_DUPLICIDADE_LOTE" },
      { codigo: "POSSIVEL_DUPLICIDADE_HISTORICA", divergencias: ["observacao"] }] } } };
  const antes = structuredClone(item);
  assert.deepEqual(mensagensRevisao(item), ["Linha repetida. Confira o tipo ou método de pesagem ausente.",
    "Animal não identificado. Confira o brinco ou inclua o cadastro.",
    "Já há uma pesagem compatível no histórico.", "Diferenças no histórico · Observação"]);
  assert.deepEqual(item, antes);
});

test("prévia mantém o nome oficial quando difere do nome da lista", () => {
  const [item] = interpretarTexto("Brinco;Nome;Espécie;Sexo\n0012;Lua;Bovino;F").itens;
  const exibir = nome => mensagensRevisao({ ...item, conferencia: { animal: { nome } } });
  assert.deepEqual(exibir("Lua"), []);
  assert.deepEqual(exibir("Sol"), ["Animal · Sol"]);
});
