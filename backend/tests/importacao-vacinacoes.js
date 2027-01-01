const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validarLote, conferirLote } = require("../services/importacaoRebanho");
const { normalizarDadosVacinacao } = require("../utils/validacaoVacinacao");

const dados = { vacina: "Vacina A", data_aplicacao: "2024-02-29" };
const dose = (idLocal, campos = {}, numero_brinco = "0012") =>
  ({ idLocal, tipo: "vacinacao", numero_brinco, dados: { ...dados, ...campos } });
const cadastro = { idLocal: "cad", tipo: "animal", numero_brinco: "0012",
  dados: { nome: "Lua", sexo: "F", especie: "Bovino" } };
const animais = [{ id: 7, numero_brinco: "0012", nome: "Lua" }, { id: 8, numero_brinco: "12", nome: "Sol" }];
const vacinas = [
  ["Vacina A", "Lab"], ["Dupla", "X"], ["Dupla", "Y"], ["Igual", "Z"], ["Igual", "Z"],
  ["Sem marca", null], ["Produto 10 mg", null],
].map(([nome, fabricante], i) => ({ id: i + 1, nome, fabricante }));

async function conferir(itens, { existentes = animais, historico = [] } = {}) {
  const anterior = structuredClone(itens);
  const chamadas = [];
  const cliente = { query: async (sql, parametros) => {
    assert.equal(parametros[0], 9);
    assert.match(sql, /^SELECT/);
    if (sql.includes("JOIN vacinacoes")) {
      assert.match(sql, /a\.propriedade_id = p\.id/);
      assert.match(sql, /v\.usuario_id = p\.usuario_id/);
      chamadas.push("historico");
      assert.ok(historico, "consulta indevida ao histórico");
      return { rows: historico };
    }
    if (sql.includes("JOIN vacinas")) {
      chamadas.push("catalogo");
      assert.match(sql, /v\.usuario_id = p\.usuario_id/);
      const rows = parametros[1].flatMap((nome, i) =>
        vacinas.filter((v) => v.nome === nome).map((v) => ({ ...v, indice: i + 1 })));
      return { rows };
    }
    chamadas.push("animais");
    return { rows: existentes.filter((a) => parametros[1].includes(a.numero_brinco)) };
  } };
  const lote = validarLote({ itens });
  assert.ifError(lote.erro);
  const r = await conferirLote(cliente, 9, lote.valor);
  assert.deepEqual(itens, anterior);
  assert.deepEqual(r.itens.map((i) => i.idLocal), itens.map((i) => i.idLocal));
  assert.equal(new Set(chamadas).size, chamadas.length);
  assert.ok(!r.previsoesPeso);
  return r.itens;
}

test("A: projeção restrita e incertezas booleanas apenas em vacinação com dados", () => {
  const item = dose("v");
  for (const campo of ["id", "vacina_id", "animal_id", "usuario_id", "propriedade_id", "perfil", "permissoes",
    "responsavel_id", "autorizado", "numero_brinco", "textoOriginal", "avisos", "aplicacaoIncerta", "__proto__"]) {
    assert.ok(validarLote({ itens: [dose("v", { [campo]: true })] }).erro);
  }
  for (const campo of ["aplicacaoIncerta", "vacinaIncerta"]) {
    for (const valor of [null, "false", 1, {}]) assert.ok(validarLote({ itens: [{ ...item, [campo]: valor }] }).erro);
    for (const outro of [cadastro, { tipo: "pesagem", idLocal: "p" }, { tipo: "vacinacao", idLocal: "v" }]) {
      assert.ok(validarLote({ itens: [{ ...outro, [campo]: true }] }).erro);
    }
  }
  for (const valor of [false, "x", null, []]) assert.ok(validarLote({ itens: [{ ...item, dados: valor }] }).erro);
});

test("A: calendário puro, dose opcional, comparação exclusiva da prévia e observação", async () => {
  const [valida, igual, anterior, erros, ausente] = await conferir([
    dose("ok", { observacao: "x".repeat(255) }), dose("igual", { proxima_dose: "2024-02-29" }, "12"),
    dose("antes", { proxima_dose: "2024-02-28" }),
    dose("erros", { data_aplicacao: "2025-02-29", proxima_dose: "2026-02-31", observacao: "x".repeat(256) }),
    dose("ausente", { data_aplicacao: undefined }),
  ]);
  assert.deepEqual(valida.vacinacao.pendencias, []);
  assert.equal(igual.vacinacao.codigo, "VALIDA");
  assert.equal(anterior.vacinacao.pendencias[0].codigo, "DOSE_ANTERIOR_APLICACAO");
  assert.deepEqual(erros.vacinacao.pendencias.map((p) => p.campo), ["data_aplicacao", "proxima_dose", "observacao"]);
  assert.equal(ausente.vacinacao.aplicacao, "INCOMPLETA");
  assert.deepEqual(normalizarDadosVacinacao({}).erro, "Animal inválido");
  assert.equal(normalizarDadosVacinacao({ animal_id: 1 }).erro, "Vacina inválida");
  const individual = normalizarDadosVacinacao({ animal_id: "1", vacina_id: 2,
    data_aplicacao: "2024-02-29", proxima_dose: "2024-02-28" });
  assert.equal(individual.valor.proxima_dose, "2024-02-28");
  assert.equal(individual.valor.observacao, null);
});

test("A: erros de produto não impedem outras linhas nem chegam à consulta de histórico", async () => {
  const casos = [
    [{ vacina: null }, "VACINA_AUSENTE"], [{ vacina: "  " }, "VACINA_AUSENTE"],
    [{ vacina: 2 }, "NOME_INVALIDO"], [{ vacina: "x".repeat(101) }, "NOME_INVALIDO"],
    [{ vacina: "A\0B" }, "NOME_INVALIDO"], [{ fabricante: "\ud800" }, "FABRICANTE_INVALIDO"],
    [{ fabricante: false }, "FABRICANTE_INVALIDO"], [{ fabricante: "x".repeat(101) }, "FABRICANTE_INVALIDO"],
  ];
  const saida = await conferir(casos.map(([campos], i) => dose(String(i), campos)), { historico: null });
  assert.deepEqual(saida.map((i) => i.vacinacao.vacina.codigo), casos.map((c) => c[1]));
  assert.ok(saida.every((i) => i.vacinacao.codigo === "PENDENTE"));
});

test("A: menção isolada do interpretador continua incerta após resolver o catálogo", async () => {
  const { interpretarTexto } = await import("../../frontend/src/utils/importacao/interpretarTexto.js");
  for (const texto of ["Vacina A", "Brinco 0012 - Vacina A"]) {
    const [item] = interpretarTexto(texto).itens;
    const { numero_brinco, ...campos } = item.campos;
    const aplicacaoIncerta = item.pendencias.some((p) => p.codigo === "APLICACAO_INCERTA");
    const [r] = await conferir([{ idLocal: item.idLocal, tipo: item.tipo, numero_brinco, dados: campos, aplicacaoIncerta }],
      { historico: null });
    assert.equal(r.vacinacao.vacina.codigo, "IDENTIFICADA");
    assert.equal(r.vacinacao.aplicacao, "INCERTA");
    assert.ok(r.vacinacao.pendencias.some((p) => p.codigo === "APLICACAO_INCERTA"));
  }
  const [aplicacao, produto] = await conferir([{ ...dose("a"), aplicacaoIncerta: true },
    { ...dose("v"), vacinaIncerta: true }], { historico: null });
  assert.equal(aplicacao.vacinacao.codigo, "PENDENTE");
  assert.equal(aplicacao.vacinacao.aplicacao, "INCERTA");
  assert.equal(produto.vacinacao.vacina.codigo, "VACINA_INCERTA");
  assert.equal(produto.vinculo.codigo, "ANIMAL_EXISTENTE");
  assert.equal(produto.vacinacao.aplicacao, "INFORMADA");
});

test("B: catálogo A–H, espaços externos, caixa, grafia, concentração e fabricante exato", async () => {
  const casos = [
    [" Vacina A ", undefined, "IDENTIFICADA"], ["Dupla", undefined, "VACINA_AMBIGUA"],
    ["Dupla", " Y ", "IDENTIFICADA"], ["Igual", "Z", "VACINA_AMBIGUA"],
    ["Somente B", null, "VACINA_NAO_ENCONTRADA"], ["Vacina A", "lab", "FABRICANTE_INCOMPATIVEL"],
    ["vacina A", null, "VACINA_NAO_ENCONTRADA"], ["Vacina", null, "VACINA_NAO_ENCONTRADA"],
    ["Vacina  A", null, "VACINA_NAO_ENCONTRADA"], ["Produto 1 mg", null, "VACINA_NAO_ENCONTRADA"],
    ["Sem marca", "Y", "FABRICANTE_INCOMPATIVEL"], ["Sem marca", "", "IDENTIFICADA"],
  ];
  const saida = await conferir(casos.map(([vacina, fabricante], i) => dose("v" + i, { vacina, fabricante })));
  assert.deepEqual(saida.map((i) => i.vacinacao.vacina.codigo), casos.map((c) => c[2]));
  assert.equal(saida[2].vacinacao.vacina.id, 3);
  assert.equal(saida.at(-1).vacinacao.vacina.fabricante, null);
  for (const r of saida.filter((r) => r.vacinacao.codigo === "PENDENTE")) assert.ok(!r.vacinacao.vacina.id);
});

test("C: data, produto e animal distinguem eventos, inclusive 0012 e 12", async () => {
  const saida = await conferir([dose("a"), dose("b", { vacina: "Sem marca" }),
    dose("c", { data_aplicacao: "2024-03-01" }), dose("d", {}, "12")]);
  assert.ok(saida.every((r) => r.vacinacao.codigo === "VALIDA" && !r.vacinacao.avisos.length));
  assert.notEqual(saida[0].animal.id, saida[3].animal.id);
});

test("C: múltiplas repetições mantêm referências limitadas e destacam divergência de ambos os campos", async () => {
  const itens = Array.from({ length: 200 }, (_, i) => dose(String(i),
    { observacao: i === 199 ? "Nota" : null, proxima_dose: i === 198 ? "2025-01-01" : null }));
  const saida = await conferir(itens);
  for (const r of saida) {
    const avisos = r.vacinacao.avisos;
    assert.equal(r.vacinacao.codigo, "REVISAR");
    assert.equal(avisos.length, 3);
    assert.equal(avisos[0].codigo, "POSSIVEL_DUPLICIDADE_LOTE");
    assert.deepEqual(avisos.slice(1).map((a) => a.campo), ["proxima_dose", "observacao"]);
    assert.ok(avisos.every((a) => a.idLocalRelacionado !== r.idLocal && a.mensagem));
  }
});

test("C: repetição textual de vacina ambígua não confirma aplicação duplicada", async () => {
  const saida = await conferir(["a", "b"].map((id) => dose(id, { vacina: "Dupla" })), { historico: null });
  for (const r of saida) {
    assert.equal(r.vacinacao.vacina.codigo, "VACINA_AMBIGUA");
    assert.deepEqual(r.vacinacao.avisos.map((a) => a.codigo), ["REPETICAO_TEXTUAL"]);
  }
});

test("C/D: eventos temporários antes e depois do cadastro usam apenas o idLocal", async () => {
  const [a, c, b] = await conferir([dose("a"), cadastro, dose("b", { fabricante: "Lab" })],
    { existentes: [], historico: null });
  for (const r of [a, b]) {
    assert.deepEqual(r.vinculo, { codigo: "TEMPORARIO", idLocalCadastro: c.idLocal });
    assert.ok(!r.animal);
    assert.equal(r.vacinacao.avisos[0].codigo, "POSSIVEL_DUPLICIDADE_LOTE");
  }
});

test("D: sem histórico quando o vínculo está pendente, inclusive com cadastro conflitante identificado", async () => {
  for (const [grupo, existentes, codigo] of [
    [[], [], "SEM_CADASTRO_NO_LOTE"], [[{ ...cadastro, dados: {} }], [], "PENDENTE_CADASTRO"],
    [[cadastro, { ...cadastro, idLocal: "outro" }], [], "PENDENTE_AMBIGUIDADE"],
    [[{ ...cadastro, dados: { nome: "Diferente" } }], animais, "PENDENTE_AMBIGUIDADE"],
  ]) {
    const [r] = await conferir([dose("a"), ...grupo], { existentes, historico: null });
    assert.equal(r.vinculo.codigo, codigo);
    assert.equal(r.vacinacao.codigo, "PENDENTE");
  }
  const sem = await conferir([dose("a", {}, null), dose("b", {}, null), { ...dose("c"), incerto: true }],
    { historico: null });
  assert.ok(sem.every((r) => r.vinculo.codigo === "PENDENTE_IDENTIFICACAO" && !r.vacinacao.avisos.length));
});

test("D/F: pendências cadastrais continuam separadas e consulta simples não inclui vacinação candidata", async () => {
  const [c, v, simples] = await conferir([{ ...cadastro, dados: { sexo: "X" } }, dose("v"),
    { idLocal: "s", tipo: "vacinacao", numero_brinco: "0012" }]);
  assert.equal(c.cadastro.pendencias[0].campo, "sexo");
  assert.deepEqual(v.vacinacao.pendencias, []);
  assert.ok(!simples.vacinacao);
  assert.deepEqual(simples.vinculo, { codigo: "ANIMAL_EXISTENTE" });
});
