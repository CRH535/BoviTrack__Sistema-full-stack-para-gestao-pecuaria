const { test } = require("node:test");
const assert = require("node:assert/strict");
const { conferirParaRevisao, revalidarLote } = require("../services/revalidacaoImportacao");

const contexto = { id: "autor", perfil: "usuario", sessionId: "login", propriedadeId: 9, sessao: "previa", revisao: 2 };
const animal = (idLocal = "a", numero_brinco = "0012") => ({
  idLocal, numero_brinco, tipo: "animal", dados: { nome: "Lua", especie: "Bovino", sexo: "F" },
});
const peso = { idLocal: "p", numero_brinco: "0012", tipo: "pesagem",
  dados: { peso_kg: 300, data_pesagem: "2026-02-01", tipo_pesagem: "ROTINA" } };
const vacina = { idLocal: "v", numero_brinco: "0012", tipo: "vacinacao",
  dados: { vacina: "A", fabricante: "Norte", data_aplicacao: "2026-02-01" } };
const produto = { codigo: "IDENTIFICADA", nome: "A", fabricante: "Norte", id: 7 };
const selecao = { itens: [animal(), peso, vacina] };
const motivo = (r, codigo) => r.itens.some(i => i.motivos.some(m => m.codigo === codigo));

function cliente() {
  return { async query(sql) {
    if (sql === "SET TRANSACTION READ ONLY") return {};
    assert.match(sql, /^SELECT/);
    let rows = [];
    if (sql.includes("ator_atual")) rows = [{ id: "autor", perfil: "usuario", sessao: "login" }];
    else if (sql.includes("FROM propriedades")) rows = [{ id: 9 }];
    else if (sql.includes("JOIN vacinas")) rows = [{ indice: 1, nome: "A", fabricante: "Norte", id: 7 }];
    else assert.match(sql, /FROM animais/);
    return { rows, rowCount: rows.length, fields: Object.keys(rows[0] ?? {}).map(name => ({ name })) };
  } };
}

function evidencias({ itens }) {
  return { contexto, registros: new Map(itens.filter(i => !i.ignorado).map(i => [i.idLocal, {
    item: structuredClone(i), origem: structuredClone(i), exigencias: [], decisoes: [], impedimentos: [],
  }])) };
}
const previa = (s, e = evidencias(s)) => conferirParaRevisao(cliente(), contexto, s, e);
const conferir = (s, anterior, c = contexto) => revalidarLote(cliente(), c, s, anterior);
const recusa = codigo => ({ codigo });

test("A/Z • duas leituras independentes, vínculos temporários, efeito e fotografia protegida", async () => {
  const s = structuredClone(selecao);
  const e = evidencias(s);
  const anterior = await previa(s, e);
  anterior.resultado.itens.length = 0;
  e.registros.clear();
  s.itens[1].dados.peso_kg = 490;
  const r = await conferir(selecao, anterior);
  assert.equal(r.prontoParaPreparacao, true);
  assert.deepEqual(r.itens.map(i => i.dependencias), [[], ["a"], ["a"]]);
  assert.equal(r.itens[1].efeitos[0].exigeAceite, true);
  assert.equal(r.itens[1].efeitos[0].pesoPrevisto, 300);
});

for (const [chave, valor] of Object.entries({ propriedadeId: 10, sessao: "outra", revisao: 3,
  id: "intruso", sessionId: "outro", perfil: "admin" })) {
  test("G • contexto incompatível em " + chave, async () => {
    await assert.rejects(conferir(selecao, await previa(selecao), { ...contexto, [chave]: valor }),
      recusa(["id", "sessionId", "perfil"].includes(chave) ? "SESSAO_INVALIDA" : "CONTEXTO_INCOMPATIVEL"));
  });
}

test("H • IDs adulterados, ausentes, repetidos e omissão de grupo", async () => {
  const anterior = await previa(selecao);
  for (const itens of [[animal(), peso], [animal("outro"), peso, vacina],
    [animal(), { ...peso, idLocal: "a" }, vacina], [animal(), { ...peso, idLocal: undefined }, vacina]]) {
    await assert.rejects(conferir({ itens }, anterior), /SELECAO_INCOMPATIVEL|PROJECAO_INVALIDA/);
  }
});

test("N • origem incerta exige aplicação além da escolha, mesmo após projeção sem a flag", async () => {
  const e = evidencias(selecao);
  const v = e.registros.get("v");
  v.origem.aplicacaoIncerta = true;
  v.exigencias.push("produto");
  const d = { idLocal: "v", tipo: "produto", produto, propriedadeId: 9, revisao: 2,
    sessao: "previa", brinco: "0012", destino: "a" };
  v.decisoes.push(d);
  for (const alteracao of [null, { revisao: 1 }, { idLocal: "p" }, { destino: "b" },
    { brinco: "012" }, { produto: { ...produto, id: 8 } }, { data: "2026-02-02" }, {}]) {
    v.decisoes.length = 1;
    if (alteracao) v.decisoes.push({ ...d, tipo: "aplicacao", data: "2026-02-01", ...alteracao });
    const r = await conferir(selecao, await previa(selecao, e));
    assert.equal(r.prontoParaPreparacao, !!alteracao && !Object.keys(alteracao).length);
    if (!r.prontoParaPreparacao) assert.ok(motivo(r, "DECISAO_PENDENTE"));
  }
});

test("J • identidade não migra entre eventos, animal ou revisão", async () => {
  const d = { tipo: "identidade", idLocal: "p", propriedadeId: 9, sessao: "previa", revisao: 2,
    brinco: "0012", destino: "a" };
  for (const alteracao of [{ idLocal: "v" }, { destino: "b" }, { revisao: 1 }, { brinco: "12" }]) {
    const e = evidencias(selecao);
    const p = e.registros.get("p");
    p.exigencias.push("identidade");
    p.decisoes.push({ ...d, ...alteracao });
    const r = await conferir(selecao, await previa(selecao, e));
    assert.equal(r.prontoParaPreparacao, false);
    assert.equal(r.itens[1].classificacao, "BLOQUEADO_DEPENDENCIA");
    assert.ok(motivo(r, "DECISAO_PENDENTE"));
  }
});

test("S • uma edição não pode reutilizar a projeção aprovada na captura anterior", async () => {
  const e = evidencias(selecao);
  e.registros.get("p").item.dados.peso_kg = 490;
  await assert.rejects(previa(selecao, e), recusa("SELECAO_INCOMPATIVEL"));
  delete e.registros.get("p").item;
  await assert.rejects(previa(selecao, e), recusa("EVIDENCIA_INCOMPLETA"));
});

test("P • 300 kg revisados não se convertem em 490 kg aceitos", async () => {
  const r = await conferir({ itens: [animal(), { ...peso, dados: { ...peso.dados, peso_kg: 490 } }, vacina] },
    await previa(selecao));
  assert.equal(r.prontoParaPreparacao, false);
  assert.ok(motivo(r, "CONTEUDO_ALTERADO") && motivo(r, "PREVISAO_ALTERADA"));
  assert.deepEqual(r.itens[1].efeitos, []);
});

test("S/T/U • seleção reversível exige revisão própria e não permite perder o pai", async () => {
  const semPai = { itens: [{ ...animal(), ignorado: true }, peso, vacina] };
  const anterior = await previa(semPai);
  await assert.rejects(conferir(selecao, anterior), recusa("SELECAO_INCOMPATIVEL"));
  await assert.rejects(conferir(semPai, await previa(selecao)), recusa("SELECAO_INCOMPATIVEL"));
  const r = await conferir(semPai, anterior);
  assert.equal(r.resumo.ignorados, 1);
  assert.equal(r.resumo.bloqueados, 2);
  assert.equal(r.prontoParaPreparacao, false);
  const nenhum = { itens: [semPai.itens[0], { idLocal: "x", tipo: "indefinido", ignorado: true }] };
  const vazio = await conferir(nenhum, await previa(nenhum));
  assert.equal(vazio.resumo.ignorados, 2);
  assert.equal(vazio.prontoParaPreparacao, false);
  assert.equal((await conferir(selecao, await previa(selecao))).prontoParaPreparacao, true);
});

test("V • sem evidências internas completas ou com origem incompatível não há aprovação", async () => {
  for (const mudar of [e => e.registros.delete("p"), e => e.registros.set("extra", {}),
    e => delete e.registros.get("v").origem, e => delete e.registros.get("p").decisoes,
    e => { e.registros.get("v").origem = peso; }, e => { e.contexto = { ...contexto, revisao: 1 }; }]) {
    const e = evidencias(selecao);
    mudar(e);
    await assert.rejects(previa(selecao, e), /EVIDENCIA_INCOMPLETA|CONTEXTO_INCOMPATIVEL/);
  }
  for (const falso of [undefined, {}, { resultado: (await previa(selecao)).resultado }]) {
    await assert.rejects(conferir(selecao, falso), recusa("EVIDENCIA_INCOMPLETA"));
  }
});

test("V • falha, resposta truncada e recuperação não substituem a revisão", async () => {
  const anterior = await previa(selecao);
  for (const retorno of [null, {}, { rows: [], rowCount: 1, fields: [] },
    { rows: [{ id: 4, nome: "Lua" }], rowCount: 1, fields: [{ name: "numero_brinco" }] }]) {
    const db = cliente();
    const original = db.query;
    db.query = sql => {
      if (!sql.includes("FROM animais")) return original(sql);
      if (!retorno) throw new Error("falha simulada");
      return retorno;
    };
    await assert.rejects(revalidarLote(db, contexto, selecao, anterior), /falha simulada|CONSULTA_INCOMPLETA/);
  }
  assert.equal((await conferir(selecao, anterior)).prontoParaPreparacao, true);
});

test("W • 200 ativos e 92.000 bytes exatos com envelope UTF-8, sem fracionamento", async () => {
  const itens = Array.from({ length: 200 }, (_, i) => animal("a" + i, "00" + i));
  assert.equal((await conferir({ itens }, await previa({ itens }))).resumo.aptos.animal, 200);
  await assert.rejects(previa({ itens: [...itens, animal("extra")] }), recusa("PROJECAO_INVALIDA"));
  const eventos = itens.map(i => ({ ...peso, idLocal: i.idLocal, dados: { ...peso.dados, observacao: "" } }));
  const bytes = () => Buffer.byteLength(JSON.stringify({ itens: eventos }));
  let falta = 92000 - bytes();
  for (const i of eventos) {
    const n = Math.min(400, falta);
    i.dados.observacao = "á".repeat(Math.floor(n / 2)) + "x".repeat(n % 2);
    falta -= n;
  }
  assert.equal(bytes(), 92000);
  const s = { itens: [...eventos, { ...animal("fora"), ignorado: true }] };
  const anterior = await previa(s);
  assert.equal((await conferir(s, anterior)).resumo.ativos, 200);
  eventos[0].dados.observacao += "x";
  assert.equal(bytes(), 92001);
  await assert.rejects(conferir(s, anterior), recusa("LIMITE_BYTES"));
});

test("X • motivos independentes não se perdem no lote misto", async () => {
  const e = evidencias(selecao);
  e.registros.get("v").impedimentos.push("REPETICAO_TEXTUAL", "COLUNAS_IRREGULARES");
  const r = await conferir(selecao, await previa(selecao, e));
  assert.equal(r.prontoParaPreparacao, false);
  assert.equal(r.resumo.aptos.animal, 1);
  assert.equal(r.resumo.duplicidades, 1);
  assert.ok(motivo(r, "REPETICAO_TEXTUAL") && motivo(r, "COLUNAS_IRREGULARES"));
});

test("Y • cliente não fornece resultados, aprovações, escopo ou IDs oficiais", async () => {
  const anterior = await previa(selecao);
  for (const extra of [{ prontoParaPreparacao: true }, { perfil: "admin" }, { resultado: anterior.resultado },
    { previsoesPeso: [] }, { decisoes: [] }, { ignorado: "false" }, { animal_id: 1 }]) {
    await assert.rejects(conferir({ ...selecao, ...extra }, anterior), recusa("PROJECAO_INVALIDA"));
    await assert.rejects(conferir({ itens: [{ ...animal(), ...extra }, peso, vacina] }, anterior), recusa("PROJECAO_INVALIDA"));
  }
  await assert.rejects(conferir({ itens: [animal(), peso, { ...vacina, dados: { ...vacina.dados, vacina_id: 1 } }] },
    anterior), recusa("PROJECAO_INVALIDA"));
});

const sol = { ...animal("x"), ignorado: true, dados: { ...animal().dados, nome: "Sol" } };
const medida = { ...peso, idLocal: "x", ignorado: true };
const dose = { ...vacina, idLocal: "x", ignorado: true };
const indefinido = { tipo: "indefinido", idLocal: "x", ignorado: true };
const comIgnorados = (...ignorados) => ({ itens: [animal(), peso, ...ignorados] });
const alterarDados = (i, campos) => ({ ...i, dados: { ...i.dados, ...campos } });

function comIdentidade(s, c = contexto) {
  const e = evidencias(s);
  e.contexto = c;
  const p = e.registros.get("p");
  p.exigencias = ["identidade"];
  p.decisoes = [{ tipo: "identidade", idLocal: "p", propriedadeId: c.propriedadeId, sessao: c.sessao,
    revisao: c.revisao, brinco: "0012", destino: "a" }];
  return e;
}

for (const [caso, antes, depois] of [
  ["A nome", sol, alterarDados(sol, { nome: "Mel" })],
  ["B brinco", sol, { ...sol, numero_brinco: "12" }],
  ["C modalidade", sol, dose],
  ["D peso", medida, alterarDados(medida, { peso_kg: 490 })],
  ["D data da pesagem", medida, alterarDados(medida, { data_pesagem: "2026-03-01" })],
  ["E produto", dose, alterarDados(dose, { vacina: "B" })],
  ["E fabricante", dose, alterarDados(dose, { fabricante: "Sul" })],
  ["E data da aplicação", dose, alterarDados(dose, { data_aplicacao: "2026-03-01" })],
  ["F brinco incerto", sol, { ...sol, incerto: true }],
  ["F vacina incerta", { ...dose, vacinaIncerta: true }, { ...dose, vacinaIncerta: false }],
  ["F aplicação ausente ou falsa", dose, { ...dose, aplicacaoIncerta: false }],
  ["F observação retirada", alterarDados(dose, { observacao: "Ficha" }), dose],
  ["G indefinido", sol, indefinido],
  ["G identificado", indefinido, sol],
]) {
  test("5.2B.1 " + caso + " do ignorado exige nova revisão", async t => {
    const s = comIgnorados(antes);
    const anterior = await previa(s, comIdentidade(s));
    await assert.rejects(async () => {
      const r = await conferir(comIgnorados(depois), anterior);
      t.diagnostic(caso + " prontoParaPreparacao=" + r.prontoParaPreparacao + " pesagem=" + r.itens[1].classificacao);
    }, recusa("SELECAO_INCOMPATIVEL"));
  });
}

test("5.2B.1 H • cobertura exata dos IDs ignorados e contrato fechado", async () => {
  const s = comIgnorados(sol);
  const anterior = await previa(s);
  const outro = { ...sol, idLocal: "y" };
  for (const itens of [[], [sol, outro], [outro]]) {
    await assert.rejects(conferir(comIgnorados(...itens), anterior), recusa("SELECAO_INCOMPATIVEL"));
  }
  for (const i of [{ ...sol, autorizado: true }, alterarDados(sol, { animal_id: 7 }), { ...indefinido, dados: {} }]) {
    await assert.rejects(conferir(comIgnorados(i), anterior), recusa("PROJECAO_INVALIDA"));
  }
});

test("5.2B.1 I/J • ordem dos itens e dos campos não altera a seleção", async () => {
  const outra = { ...dose, idLocal: "y" };
  const s = comIgnorados(sol, outra);
  const anterior = await previa(s, comIdentidade(s));
  const inverter = obj => Object.fromEntries(Object.entries(obj).reverse());
  const itens = [...s.itens].reverse().map(i => inverter({ ...i, dados: inverter(i.dados) }));
  const r = await conferir({ itens }, anterior);
  assert.equal(r.prontoParaPreparacao, true);
  assert.deepEqual(r.itens, (await conferir(s, anterior)).itens.reverse());
});

test("5.2B.1 K/N • ignorados incompletos, inválidos ou conflitantes não executam nem resolvem identidade", async () => {
  const s = comIgnorados(sol, { ...medida, idLocal: "y", dados: { peso_kg: -1 } },
    { ...dose, idLocal: "z", dados: {} });
  const e = comIdentidade(s);
  const anterior = await previa(s, e);
  assert.deepEqual(anterior.resultado.itens.map(i => i.idLocal), ["a", "p"]);
  const r = await conferir(s, anterior);
  assert.equal(r.prontoParaPreparacao, true);
  assert.deepEqual(r.itens[1].dependencias, ["a"]);
  assert.equal(r.resumo.ignorados, 3);
  assert.ok(r.itens.slice(2).every(i => i.classificacao === "IGNORADO" && !i.efeitos.length));
  e.registros.get("p").decisoes = [];
  const pendente = await conferir(s, await previa(s, e));
  assert.equal(pendente.prontoParaPreparacao, false);
  assert.ok(motivo(pendente, "DECISAO_PENDENTE"));
});

test("5.2B.1 L/M • mutação da entrada não muda a fotografia e nova revisão aceita edição", async () => {
  const s = structuredClone(comIgnorados(sol));
  const anterior = await previa(s, comIdentidade(s));
  s.itens[2].dados.nome = "Mel";
  await assert.rejects(conferir(s, anterior), recusa("SELECAO_INCOMPATIVEL"));
  assert.equal((await conferir(comIgnorados(sol), anterior)).prontoParaPreparacao, true);
  const nova = { ...contexto, revisao: 3 };
  const revisao = await conferirParaRevisao(cliente(), nova, s, comIdentidade(s, nova));
  assert.equal((await conferir(s, revisao, nova)).prontoParaPreparacao, true);
});

test("5.2B.1 O • 200 ativos, ignorados além de 92 kB e parâmetros SQL idênticos", async () => {
  const ativos = Array.from({ length: 200 }, (_, n) => animal("a" + n, "00" + n));
  const extras = [{ ...sol, numero_brinco: "excluido" }, { ...dose, idLocal: "y", numero_brinco: "outro" },
    { ...medida, idLocal: "z", dados: { ...medida.dados, observacao: "á".repeat(46001) } }];
  async function executar(itens) {
    const db = cliente();
    const consultar = db.query;
    const consultas = [];
    db.query = (sql, parametros) => {
      consultas.push([sql, parametros]);
      return consultar(sql, parametros);
    };
    const s = { itens };
    const anterior = await conferirParaRevisao(db, contexto, s, evidencias(s));
    const r = await revalidarLote(db, contexto, s, anterior);
    assert.equal(r.prontoParaPreparacao, true);
    assert.equal(r.resumo.aptos.animal, 200);
    assert.equal(r.resumo.ignorados, itens.length - 200);
    return consultas;
  }
  const base = await executar(ativos);
  assert.equal(base.filter(([sql]) => sql.includes("FROM animais")).length, 2);
  assert.deepEqual(await executar([...ativos, ...extras]), base);
});

test("5.2B.1 P • divergências de ativos conservam efeitos, classificações e motivos próprios", async () => {
  const extras = [sol, { ...medida, idLocal: "y" }];
  const s = comIgnorados(...extras);
  const anterior = await previa(s);
  const base = await previa(comIgnorados());
  for (const kg of [300, 490]) {
    const ativos = [animal(), alterarDados(peso, { peso_kg: kg })];
    const r = await conferir({ itens: [...ativos, ...extras] }, anterior);
    assert.deepEqual(r.itens.slice(0, 2), (await conferir({ itens: ativos }, base)).itens);
    if (kg === 300) assert.equal(r.itens[1].efeitos[0].pesoPrevisto, 300);
    else assert.ok(motivo(r, "CONTEUDO_ALTERADO") && motivo(r, "PREVISAO_ALTERADA"));
  }
});
