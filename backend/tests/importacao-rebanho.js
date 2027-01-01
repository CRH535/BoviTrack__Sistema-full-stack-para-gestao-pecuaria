const { test } = require("node:test");
const assert = require("node:assert/strict");
const { LIMITE_ITENS, validarLote, conferirBrincos } = require("../services/importacaoRebanho");

const item = { idLocal: "2-animal", tipo: "animal", numero_brinco: "0012" };
const lote = (n) => Array.from({ length: n }, (_, i) => ({ ...item, idLocal: i + "-animal" }));

test("D: rejeita corpo, lista e itens malformados, inclusive IDs repetidos", () => {
  for (const corpo of [undefined, null, 1, "x", [], {}, { itens: [] }, { itens: {} }, { itens: [item, item] }]) {
    assert.ok(validarLote(corpo).erro);
  }
  for (const invalido of [null, [], "x", {}, 123, { tipo: "animal" },
    ...[null, "", " ", "a b", 12, {}, [], "x".repeat(65)].map((idLocal) => ({ ...item, idLocal })),
    ...[null, "", "indefinido", "lote", ["animal"]].map((tipo) => ({ ...item, tipo })),
    ...[null, 0, "false", {}].map((incerto) => ({ ...item, incerto })),
  ]) {
    assert.ok(validarLote({ itens: [invalido] }).erro);
  }
});

test("D: permite apenas campos da projeção, sem autoridade nem texto bruto do cliente", () => {
  for (const campo of ["usuario_id", "perfil", "propriedade_id", "animal_id", "animal", "proprietario",
    "permissoes", "autorizado", "textoOriginal", "campos", "situacao", "__proto__"]) {
    assert.ok(validarLote({ itens: [item], [campo]: true }).erro);
    assert.ok(validarLote({ itens: [{ ...item, [campo]: true }] }).erro);
  }
});

test("D: admite o limite sem truncar e respeita os 100 KB do Express", () => {
  const itens = lote(LIMITE_ITENS).map((i) => ({
    idLocal: i.idLocal.padEnd(64, "x"), tipo: "vacinacao", numero_brinco: "\u0001".repeat(50), incerto: false,
  }));
  assert.equal(validarLote({ itens }).valor.length, LIMITE_ITENS);
  assert.ok(Buffer.byteLength(JSON.stringify({ itens })) < 100 * 1024);
  assert.ok(validarLote({ itens: lote(LIMITE_ITENS + 1) }).erro);
});

test("A: referências inválidas e incertas não geram consulta nem interrompem a lista", async () => {
  const itens = [undefined, null, "", "   ", 12, {}, [], "Z".repeat(51), "a\0b", "\ud800", "0012"]
    .map((numero_brinco, i) => ({ idLocal: String(i), tipo: "pesagem", numero_brinco, incerto: i === 10 }));
  const dados = validarLote({ itens });
  const resposta = await conferirBrincos({ query: () => assert.fail("Consulta indevida") }, 7, dados.valor);
  assert.deepEqual(resposta.map((i) => i.codigo), [
    ...Array(4).fill("BRINCO_AUSENTE"), ...Array(6).fill("BRINCO_INVALIDO"), "BRINCO_INCERTO",
  ]);
  assert.ok(resposta.every((i) => !("animal" in i) && i.mensagem));
});

test("A/D: mantém texto, ordem e repetições, com uma única consulta parametrizada", async () => {
  const tags = ["0012", "12", "ABC-012", "abc-012", "A  B:#%_+", "9".repeat(50)];
  const itens = [...tags, " 0012 ", "0012", "inexistente"].map((numero_brinco, i) => ({
    idLocal: String(i), tipo: ["animal", "pesagem", "vacinacao"][i % 3], numero_brinco, incerto: i === 7,
  }));
  let consultas = 0;
  const cliente = { query: async (sql, parametros) => {
    consultas++;
    assert.match(sql, /WHERE propriedade_id = \$1 AND numero_brinco = ANY\(\$2::text\[\]\)/);
    assert.deepEqual(parametros, [9, [...tags, "inexistente"]]);
    return { rows: tags.map((numero_brinco, id) => ({ numero_brinco, id: id + 1, nome: "Lua", peso: 99 })).reverse() };
  } };
  const resposta = await conferirBrincos(cliente, 9, validarLote({ itens }).valor);
  assert.equal(consultas, 1);
  assert.deepEqual(resposta.map((r) => r.idLocal), itens.map((i) => i.idLocal));
  assert.deepEqual(resposta.map((r) => r.tipo), itens.map((i) => i.tipo));
  assert.deepEqual(resposta.map((r) => r.animal?.id), [1, 2, 3, 4, 5, 6, 1, undefined, undefined]);
  assert.deepEqual(resposta[6].animal, { id: 1, nome: "Lua", numero_brinco: "0012" });
  assert.equal(resposta[7].codigo, "BRINCO_INCERTO");
  assert.equal(resposta[8].codigo, "BRINCO_NAO_ENCONTRADO");
});

test("D: projeção de uma interpretação real mantém pendência de brinco e de estrutura", async () => {
  const { interpretarTexto } = await import("../../frontend/src/utils/importacao/interpretarTexto.js");
  const { itens } = interpretarTexto([
    "Brinco;Nome;Espécie;Sexo", "0012;Lua;Bovino;F", "Nome;Brinco;Bovino;F",
    "Pesagens", "Brinco;Peso;Data", "00I2;350;15/12/2026",
    "Vacinação", "Brinco 0012 - Vacina A - 10/12/2026",
  ].join("\n"));
  const projecao = itens.map(({ idLocal, tipo, referenciaAnimal, pendencias }) => ({
    idLocal, tipo, numero_brinco: referenciaAnimal,
    incerto: pendencias.some((p) => p.campo === "numero_brinco" || p.codigo === "CABECALHO_AMBIGUO"),
  }));
  const cliente = { query: async (_, valores) => {
    assert.deepEqual(valores, [1, ["0012"]]);
    return { rows: [{ id: 2, nome: "Lua", numero_brinco: "0012" }] };
  } };
  const resultado = await conferirBrincos(cliente, 1, validarLote({ itens: projecao }).valor);
  assert.deepEqual(resultado.map((r) => [r.idLocal, r.codigo]), [
    ["2-animal", "ANIMAL_ENCONTRADO"], ["3-animal", "BRINCO_INCERTO"],
    ["6-pesagem", "BRINCO_INCERTO"], ["8-vacinacao", "ANIMAL_ENCONTRADO"],
  ]);
});

const basico = { nome: "Lua", especie: "Bovino", sexo: "F" };
const candidato = { ...item, dados: basico };
const evento = { idLocal: "p", tipo: "pesagem", numero_brinco: "0012" };
const existente = { ...basico, id: 5, numero_brinco: "0012", peso: "100.00", data_nascimento: "2024-02-29", raca: null };

async function conferir(itens, rows = []) {
  const lote = validarLote({ itens });
  assert.ifError(lote.erro);
  const originais = structuredClone(itens);
  const resposta = await conferirBrincos({ query: async () => ({ rows }) }, 7, lote.valor);
  assert.deepEqual(itens, originais);
  assert.deepEqual(resposta.map((r) => r.idLocal), itens.map((i) => i.idLocal));
  return resposta;
}

test("A/D: dados cadastrais apenas em animal, uma fonte de brinco e nenhuma autoridade ou relação", () => {
  for (const dados of [null, false, 1, "x", [], ...["numero_brinco", "usuario_id", "perfil", "propriedade_id",
    "mae_id", "animal_id", "lote_id", "id", "textoOriginal", "__proto__", "constructor"].map((campo) => ({ [campo]: 1 }))]) {
    assert.ok(validarLote({ itens: [{ ...item, dados }] }).erro);
  }
  for (const tipo of ["pesagem", "vacinacao"]) {
    assert.ok(validarLote({ itens: [{ ...candidato, tipo }] }).erro);
  }
});

test("A: cadastro completo, raça opcional, zeros preservados e consulta simples sem candidatura", async () => {
  const [completo, minimo, simples] = await conferir([
    { ...candidato, dados: { ...basico, nome: " Lua ", sexo: " f ", raca: "Nelore", data_nascimento: "2024-02-29", peso: 0 } },
    { ...candidato, idLocal: "outro", numero_brinco: "12" }, { ...item, idLocal: "busca" },
  ]);
  for (const resultado of [completo, minimo]) {
    assert.deepEqual(resultado.cadastro, { codigo: "NOVO_CANDIDATO", referenciaTemporaria: resultado.idLocal,
      pendencias: [], comparacoes: [] });
    assert.equal(resultado.codigo, "BRINCO_NAO_ENCONTRADO");
    assert.ok(!resultado.animal);
  }
  assert.ok(!simples.cadastro);
});

test("A: pendências simultâneas, limites, datas reais e futuras, peso e campos obrigatórios", async () => {
  for (const [dados, campos] of [
    [{}, ["nome", "especie", "sexo"]],
    [{ sexo: "X", peso: -1, data_nascimento: "2025-02-29" }, ["nome", "especie", "sexo", "data_nascimento", "peso"]],
    [{ ...basico, peso: "abc", data_nascimento: "2999-01-01" }, ["data_nascimento", "peso"]],
    [{ ...basico, nome: "x".repeat(101), especie: "x".repeat(51), raca: "x".repeat(51), peso: 1000001 },
      ["nome", "especie", "raca", "peso"]],
  ]) {
    const [{ cadastro }, pesagem] = await conferir([{ ...item, dados }, evento]);
    assert.equal(cadastro.codigo, "CADASTRO_INVALIDO");
    assert.deepEqual(cadastro.pendencias.map((p) => p.campo), campos);
    assert.ok(cadastro.pendencias.every((p) => p.codigo === "CAMPO_INVALIDO" && p.mensagem));
    assert.ok(!cadastro.referenciaTemporaria);
    assert.deepEqual(pesagem.vinculo, { codigo: "PENDENTE_CADASTRO" });
  }
});

test("B: equivalência oficial, omissão, informação nova, divergência e erro sem apagar valores", async () => {
  for (const dados of [{}, { nome: null, especie: "", sexo: " " }, { nome: " Lua ", sexo: " f ",
    data_nascimento: " 2024-02-29 ", peso: "100.0" }]) {
    const [{ cadastro, animal }, pesagem] = await conferir([{ ...item, dados }, evento], [existente]);
    assert.deepEqual(animal, { id: 5, numero_brinco: "0012", nome: "Lua" });
    assert.equal(cadastro.codigo, "EXISTENTE");
    assert.deepEqual(cadastro.pendencias, []);
    assert.deepEqual(cadastro.comparacoes, (dados.peso ? ["nome", "sexo", "data_nascimento", "peso"] : [])
      .map((campo) => ({ campo, codigo: "EQUIVALENTE" })));
    assert.equal(pesagem.vinculo.codigo, "ANIMAL_EXISTENTE");
  }
  const [{ cadastro }, pesagem] = await conferir([{ ...item, dados: {
    nome: "lua", sexo: "m", raca: " Angus ", peso: "Ruim",
  } }, evento], [existente]);
  assert.deepEqual(cadastro.comparacoes, [
    { campo: "nome", codigo: "DIVERGENTE", atual: "Lua", informado: "lua" },
    { campo: "sexo", codigo: "DIVERGENTE", atual: "F", informado: "M" },
    { campo: "raca", codigo: "INFORMACAO_NOVA", atual: null, informado: "Angus" },
  ]);
  assert.deepEqual(cadastro.pendencias.map((p) => p.campo), ["peso"]);
  assert.equal(pesagem.vinculo.codigo, "PENDENTE_AMBIGUIDADE");
  const [, comPeso] = await conferir([{ ...item, dados: { peso: 0 } }, evento], [existente]);
  assert.equal(comPeso.vinculo.codigo, "ANIMAL_EXISTENTE");
});

test("C: eventos antes e depois do cadastro, sem misturar 0012 e 12 ou guardar estado", async () => {
  const vacinacao = { ...evento, tipo: "vacinacao", idLocal: "v" };
  const [p, v, animal, p2, sem] = await conferir([evento, vacinacao, candidato, { ...evento, idLocal: "p2" },
    { ...evento, idLocal: "p3", numero_brinco: "12" }]);
  for (const linha of [p, v, p2]) {
    assert.deepEqual(linha.vinculo, { codigo: "TEMPORARIO", idLocalCadastro: animal.idLocal });
    assert.ok(!linha.animal);
  }
  assert.equal(sem.vinculo.codigo, "SEM_CADASTRO_NO_LOTE");
  const [, outro] = await conferir([item, evento]);
  assert.equal(outro.vinculo.codigo, "SEM_CADASTRO_NO_LOTE");
});

test("A/C: nenhum agrupamento sem brinco, nenhum vínculo inválido ou incerto", async () => {
  for (const [referencia, codigo] of [[{ numero_brinco: null }, "SEM_BRINCO"],
    [{ numero_brinco: 12 }, "IDENTIFICACAO_PENDENTE"], [{ incerto: true }, "IDENTIFICACAO_PENDENTE"]]) {
    const itens = [{ ...candidato, ...referencia }, { ...evento, ...referencia }];
    if (codigo === "SEM_BRINCO") itens.push({ ...itens[0], idLocal: "segundo" });
    const saida = await conferirBrincos({ query: () => assert.fail("Consulta indevida") }, 7, itens);
    for (const { cadastro } of saida.filter((r) => r.tipo === "animal")) {
      assert.equal(cadastro.codigo, codigo);
      assert.deepEqual(cadastro.pendencias.map((p) => p.campo), ["numero_brinco"]);
      if (codigo === "SEM_BRINCO") assert.equal(cadastro.pendencias[0].codigo, "REVISAO_IDENTIDADE");
      assert.ok(!cadastro.referenciaTemporaria);
    }
    assert.equal(saida[1].vinculo.codigo, "PENDENTE_IDENTIFICACAO");
  }
  const [incerto, pesagem] = await conferir([{ ...candidato, incerto: true }, evento], [existente]);
  assert.ok(!incerto.animal);
  assert.equal(pesagem.vinculo.codigo, "PENDENTE_AMBIGUIDADE");
});

test("C: repetição idêntica, parcial ou incerta bloqueia qualquer escolha temporária", async () => {
  for (const extra of [{ dados: basico }, { dados: { nome: " Lua " } }, { dados: basico, incerto: true }]) {
    const repetido = { ...item, idLocal: "outro", numero_brinco: " 0012 ", ...extra };
    const [a, p, b] = await conferir([repetido, evento, candidato]);
    for (const { cadastro } of [a, b]) {
      assert.ok(cadastro.pendencias.some((p) => p.codigo === "CADASTRO_REPETIDO"));
      assert.ok(!cadastro.pendencias.some((p) => p.codigo === "CADASTRO_CONFLITANTE"));
      assert.ok(!cadastro.referenciaTemporaria);
    }
    assert.deepEqual(p.vinculo, { codigo: "PENDENTE_AMBIGUIDADE" });
  }
});

test("B/C: conflito entre três candidatos sem mescla, inclusive com animal identificado", async () => {
  const a = { ...candidato, dados: { ...basico, peso: "100.00" } };
  const b = { ...candidato, idLocal: "b", dados: { ...basico, nome: "Sol", peso: 100 } };
  const c = { ...candidato, idLocal: "c", dados: { ...basico, raca: "Angus" } };
  for (const rows of [[], [existente]]) {
    const [p, ...animais] = await conferir([evento, a, b, c], rows);
    assert.equal(p.vinculo.codigo, "PENDENTE_AMBIGUIDADE");
    assert.equal(p.animal?.id, rows[0]?.id);
    for (const linha of animais) {
      assert.equal(linha.cadastro.codigo, rows.length ? "EXISTENTE" : "CADASTRO_REPETIDO");
      const conflitos = linha.cadastro.pendencias.filter((p) => p.codigo === "CADASTRO_CONFLITANTE");
      assert.deepEqual(conflitos.map((p) => p.campo), ["nome"]);
      assert.equal(conflitos[0].idLocalRelacionado, linha.idLocal === "b" ? a.idLocal : "b");
    }
  }
  const [p] = await conferir([evento, a, c], [existente]);
  assert.equal(p.vinculo.codigo, "ANIMAL_EXISTENTE");
});
