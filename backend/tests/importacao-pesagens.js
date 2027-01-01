const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validarLote, conferirLote } = require("../services/importacaoRebanho");
const { normalizarPesagem } = require("../utils/validacoes");

const base = { data_pesagem: "2026-12-20", peso_kg: 480, tipo_pesagem: "ROTINA", metodo: "BALANCA" };
const medir = (idLocal, dados = {}, numero_brinco = "0012") =>
  ({ tipo: "pesagem", idLocal, numero_brinco, dados: { ...base, ...dados } });
const novo = { tipo: "animal", idLocal: "cad", numero_brinco: "0012",
  dados: { nome: "Lua", especie: "Bovino", sexo: "F", peso: 400 } };
const lua = { id: 7, nome: "Lua", numero_brinco: "0012", peso: "450.00" };
const ultima = { animal_id: 7, ultima: true, data_pesagem: "2026-12-10", peso_kg: "450.00" };

async function conferir(itens, animais = [lua], historico = [ultima]) {
  const lote = validarLote({ itens });
  assert.ifError(lote.erro);
  const cliente = { query: async (sql, params) => {
    assert.equal(params[0], 9);
    if (!sql.includes("FROM pesagens")) return { rows: animais };
    assert.ok(historico, "histórico indevido");
    assert.match(sql, /ORDER BY p\.data_pesagem DESC, p\.id DESC/);
    assert.deepEqual(params[1], [7]);
    return { rows: historico };
  } };
  const originais = structuredClone(itens);
  const resposta = await conferirLote(cliente, 9, lote.valor);
  assert.deepEqual(itens, originais);
  assert.deepEqual(resposta.itens.map((r) => r.idLocal), itens.map((r) => r.idLocal));
  assert.equal(resposta.escopoPrevisao, "REQUISICAO_ATUAL");
  return resposta;
}

test("projeção restrita por tipo, inclusive IDs, lote e vacinação", () => {
  for (const campo of ["id", "animal_id", "usuario_id", "propriedade_id", "responsavel_id", "registrado_por",
    "lote_id", "lote", "numero_brinco", "nome", "__proto__", "perfil", "textoOriginal"]) {
    assert.ok(validarLote({ itens: [medir("p", { [campo]: 1 })] }).erro);
  }
  for (const dados of [[], null, false, "x", 1]) assert.ok(validarLote({ itens: [{ ...medir("a"), dados }] }).erro);
  for (const tipo of ["animal", "vacinacao"]) assert.ok(validarLote({ itens: [{ ...medir("a"), tipo }] }).erro);
});

test("validação oficial preserva o primeiro erro individual e relata cada pendência sem valores padrão", async () => {
  const vazia = { ...medir("ausente"), dados: {} };
  assert.deepEqual(normalizarPesagem({}), { erro: "Peso deve ser um número válido" });
  assert.deepEqual(normalizarPesagem({ ...base, metodo: false, data_pesagem: "x" }), { erro: "Metodo invalido" });
  const ruim = medir("ruim", { data_pesagem: "2025-02-29", peso_kg: -3, tipo_pesagem: "X",
    metodo: "X", observacao: "a".repeat(501) });
  const pesos = [null, "abc", 0, "0.009", -1, true, "100000000"];
  const { itens, previsoesPeso: [previsao] } = await conferir([vazia, ruim,
    ...pesos.map((peso_kg, i) => medir(String(i), { peso_kg })), medir("boa", { data_pesagem: "2024-02-29", metodo: null })]);
  const campos = (item) => item.pesagem.pendencias.map((p) => p.campo).sort();
  assert.deepEqual(campos(itens[0]), ["data_pesagem", "peso_kg", "tipo_pesagem"]);
  assert.deepEqual(campos(itens[1]), ["data_pesagem", "metodo", "observacao", "peso_kg", "tipo_pesagem"]);
  assert.ok(itens[1].pesagem.pendencias.every((p) => p.mensagem && !/[Ã�]/.test(p.mensagem)));
  for (const item of itens.slice(2, -1)) assert.deepEqual(campos(item), ["peso_kg"]);
  assert.equal(itens.at(-1).pesagem.codigo, "VALIDA");
  assert.deepEqual(previsao.consideradas, ["boa"]);
  assert.equal(previsao.codigo, "CONDICIONADA");
});

test("todos os tipos e métodos oficiais, extremos válidos e decimais do NUMERIC(10,2)", async () => {
  const tipos = ["NASCIMENTO", "ROTINA", "PRE_DESMAMA", "DESMAMA", "POS_DESMAMA", "SOBREANO", "OUTRA"];
  const metodos = [undefined, "balanca", "FITA", "estimativa", " OUTRO "];
  const validas = tipos.flatMap((tipo_pesagem, i) => metodos.map((metodo, j) =>
    medir(i + "-" + j, { tipo_pesagem, metodo, peso_kg: i * 10 + j + 0.01, observacao: "a".repeat(500) })));
  validas.push(medir("max", { peso_kg: "99999999.99" }));
  assert.ok((await conferir(validas)).itens.every((i) => i.pesagem.codigo === "VALIDA"));
  const { itens } = await conferir([medir("precisao", { peso_kg: 1.005 }), medir("outra", { peso_kg: 1.01 })]);
  assert.equal(itens[0].pesagem.avisos[0].pesoKg, 1.01);
  assert.equal(itens[1].pesagem.avisos[0].idLocalRelacionado, "precisao");
});

test("A/B/G: o histórico vence apenas datas anteriores e pode corrigir o peso manual divergente", async () => {
  const antiga = medir("antiga", { data_pesagem: "2026-10-10", peso_kg: 390 });
  const historico = [{ ...ultima, data_pesagem: "2026-12-20" }];
  const [a, b, g] = await Promise.all([conferir([medir("nova")]), conferir([antiga], [lua], historico),
    conferir([antiga], [{ ...lua, peso: "500" }], historico)]).then((rs) => rs.map((r) => r.previsoesPeso[0]));
  assert.deepEqual([a.pesoPrevisto, a.alteraPeso, a.determinantes], [480, true, ["nova"]]);
  assert.deepEqual([b.pesoPrevisto, b.alteraPeso, b.origem], [450, false, "HISTORICO"]);
  assert.deepEqual([g.pesoPrevisto, g.alteraPeso, g.origem], [450, true, "HISTORICO"]);
  assert.ok(g.avisos.includes("RESSINCRONIZACAO_COM_HISTORICO"));
});

test("C/F: primeira pesagem pode substituir o peso manual, inclusive antes do cadastro temporário", async () => {
  const p = medir("p", { peso_kg: 390, data_pesagem: "2026-10-10" });
  for (const r of [await conferir([p], [lua], []), await conferir([p, novo], [], null)]) {
    const [prev] = r.previsoesPeso;
    assert.equal(prev.pesoPrevisto, 390);
    assert.equal(prev.ultimaPesagem, null);
    assert.ok(prev.avisos.includes("SUBSTITUICAO_PESO_MANUAL"));
    assert.equal(prev.pesoAtual, prev.animalId ? 450 : 400);
    if (!prev.animalId) assert.equal(prev.idLocalCadastro, novo.idLocal);
  }
});

test("D: a previsão de janeiro a março independe da posição das linhas", async () => {
  const eventos = [280, 310, 350].map((peso_kg, i) => medir("p" + i, { peso_kg, data_pesagem: `2026-0${i + 1}-10` }));
  for (const ordem of [eventos, [...eventos].reverse(), [eventos[1], eventos[2], eventos[0]]]) {
    const { previsoesPeso: [p] } = await conferir([...ordem, novo], [], null);
    assert.deepEqual([p.codigo, p.pesoPrevisto, p.determinantes], ["PREVISTA", 350, ["p2"]]);
  }
});

test("E: medições distintas no último dia dependem dos IDs futuros, sem duplicidade", async () => {
  const { itens, previsoesPeso: [p] } = await conferir([medir("a"), medir("b", { peso_kg: 490 })]);
  assert.ok(itens.every((i) => i.pesagem.avisos.length === 0));
  assert.deepEqual([p.codigo, p.pesoPrevisto, p.alteraPeso], ["INDETERMINADA", null, null]);
  assert.ok(p.avisos.includes("DESEMPATE_POR_ID_FUTURO"));
  const mesmoDia = await conferir([medir("p", { data_pesagem: ultima.data_pesagem })]);
  assert.equal(mesmoDia.previsoesPeso[0].codigo, "CONDICIONADA");
  assert.ok(mesmoDia.previsoesPeso[0].avisos.includes("PRESSUPOE_NOVO_ID_MAIOR"));
});

test("H: equivalência no lote e banco, seleção condicionada e avisos limitados por item", async () => {
  const repetidas = Array.from({ length: 199 }, (_, i) => medir(String(i), { peso_kg: "480.00", tipo_pesagem: " rotina " }));
  const { itens, previsoesPeso: [p] } = await conferir([...repetidas, medir("ok", { peso_kg: 510 })], [lua],
    [ultima, { ...base, animal_id: 7, ultima: false }]);
  for (const item of itens.slice(0, -1)) {
    const { avisos } = item.pesagem;
    assert.equal(avisos.length, 2);
    assert.notEqual(avisos[0].idLocalRelacionado, item.idLocal);
    assert.equal(avisos[0].comparacao, "equivalente");
    assert.equal(avisos[1].codigo, "POSSIVEL_DUPLICIDADE_HISTORICA");
  }
  assert.deepEqual([p.codigo, p.pesoPrevisto, p.consideradas, p.revisar.length], ["CONDICIONADA", 510, ["ok"], 199]);
});

test("ausências são compatíveis, valores explícitos diferentes não são transitivos", async () => {
  for (const [campo, diferente] of [["metodo", "FITA"], ["tipo_pesagem", "DESMAMA"]]) {
    const a = medir("a"), b = medir("b", { [campo]: diferente });
    const distintos = await conferir([a, b]);
    assert.ok(distintos.itens.every((i) => !i.pesagem.avisos.length));
    const { itens, previsoesPeso } = await conferir([a, b, medir("c", { [campo]: undefined }), novo], [], null);
    for (const i of itens.slice(0, 2)) {
      assert.equal(i.pesagem.avisos[0].comparacao, "incompleta");
      assert.equal(i.pesagem.avisos[0].idLocalRelacionado, "c");
    }
    assert.equal(previsoesPeso[0].pesoPrevisto, null);
    if (campo === "tipo_pesagem") assert.equal(itens[2].pesagem.codigo, "INVALIDA");
  }
});

test("vínculos pendentes não consultam histórico, mesmo com animal visível", async () => {
  for (const [cadastros, animais, codigo] of [
    [[], [], "SEM_CADASTRO_NO_LOTE"], [[{ ...novo, dados: {} }], [], "PENDENTE_CADASTRO"],
    [[novo, { ...novo, idLocal: "segundo" }], [], "PENDENTE_AMBIGUIDADE"],
    [[{ ...novo, dados: { nome: "Sol" } }], [lua], "PENDENTE_AMBIGUIDADE"],
  ]) {
    const { itens, previsoesPeso } = await conferir([medir("p"), ...cadastros], animais, null);
    assert.equal(itens[0].vinculo.codigo, codigo);
    assert.equal(itens[0].pesagem.codigo, "VINCULO_PENDENTE");
    assert.deepEqual(previsoesPeso, []);
  }
  const sem = await conferir([medir("a", {}, null), medir("b", {}, null), { ...medir("c"), incerto: true }], [], null);
  assert.ok(sem.itens.every((i) => i.pesagem.avisos.length === 0 && i.vinculo.codigo === "PENDENTE_IDENTIFICACAO"));
});

test("mesmo peso em datas diferentes e cadastro sem peso inicial não criam duplicidades nem zero", async () => {
  const cadastro = { ...novo, dados: { ...novo.dados, peso: undefined } };
  const { itens, previsoesPeso: [p] } = await conferir([
    medir("a", { data_pesagem: "2026-01-01" }, " 0012 "), medir("b"), cadastro,
  ], [], null);
  assert.ok(itens.slice(0, 2).every((i) => i.pesagem.avisos.length === 0));
  assert.equal(p.pesoAtual, null);
  assert.equal(p.pesoPrevisto, 480);
  assert.deepEqual(p.determinantes, ["b"]);
});

test("erros do cadastro existente ficam separados e condicionam a previsão", async () => {
  const cadastro = { ...novo, dados: { sexo: "X", data_nascimento: "2026-02-31" } };
  const { itens: [c, p], previsoesPeso } = await conferir([cadastro, medir("p")]);
  assert.deepEqual(c.cadastro.pendencias.map((e) => e.campo), ["sexo", "data_nascimento"]);
  assert.equal(p.vinculo.codigo, "ANIMAL_EXISTENTE");
  assert.deepEqual(p.pesagem.pendencias, []);
  assert.equal(previsoesPeso[0].codigo, "CONDICIONADA");
  assert.ok(previsoesPeso[0].avisos.includes("REVISAR_CADASTRO"));
});
