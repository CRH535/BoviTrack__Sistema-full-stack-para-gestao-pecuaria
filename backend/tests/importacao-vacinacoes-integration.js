// Executado pelo runner Supabase local com --importacao.
const assert = require("node:assert/strict");

const aplicacao = { idLocal: "v", tipo: "vacinacao", numero_brinco: "0012",
  dados: { vacina: "Vacina A", data_aplicacao: "2026-12-15" } };

// Somente preparação do banco descartável, antes da comparação das 11 tabelas.
async function prepararVacinacoes({ fixture, chamar, ana, bia, operador, animais }) {
  const { propriedade } = await chamar(ana, "/propriedades", 201, "POST",
    { nome: "Segunda A", cidade: "Teste", estado: "SP", area: 12 });
  await chamar(ana, "/animais", 201, "POST", {
    nome: "Outra", especie: "Bovino", sexo: "F", numero_brinco: "0012", propriedade_id: propriedade.id,
  });
  const cadastrar = async (conta, fabricante) => {
    const { vacina } = await chamar(conta, "/vacinas", 201, "POST", { nome: " Vacina A ", fabricante });
    assert.equal(vacina.nome, "Vacina A");
    return vacina.id;
  };
  const va = await cadastrar(ana, "Lab A");
  const vb = await cadastrar(bia, "Lab B");
  await cadastrar(operador, "Lab Admin");
  await fixture.query(`INSERT INTO vacinas(nome, fabricante, usuario_id) VALUES
    ('Homônima','Norte',$1),('Homônima','Sul',$1),('Homônima','Outro titular',$2),
    ('Só B',NULL,$2),('Dupla','Mesmo',$1),('Dupla','Mesmo',$1),('Sem marca',NULL,$1)`,
  [ana.usuario.id, bia.usuario.id]);
  await fixture.query(`INSERT INTO vacinas(nome, fabricante, usuario_id)
    SELECT 'Muitas', 'Lab ' || n, $1::uuid FROM generate_series(1,100) n
    UNION ALL SELECT 'Produto ' || n, NULL, $1::uuid FROM generate_series(1,200) n`, [ana.usuario.id]);

  const dados = { animal_id: animais[0].id, vacina_id: va, data_aplicacao: "2024-02-29", proxima_dose: "2024-02-28" };
  const { vacinacao } = await chamar(ana, "/vacinacoes", 201, "POST", dados);
  assert.equal(vacinacao.proxima_dose, dados.proxima_dose);
  const url = `/vacinacoes/${vacinacao.id}`;
  const alterados = { ...dados, data_aplicacao: "2026-12-15", proxima_dose: "2027-01-15", observacao: " Ficha A " };
  const edicao = await chamar(ana, url, 200, "PUT", alterados);
  assert.equal(edicao.vacinacao.observacao, "Ficha A");
  const persistida = await chamar(ana, url);
  assert.equal(persistida.data_aplicacao, alterados.data_aplicacao);
  assert.equal(persistida.proxima_dose, alterados.proxima_dose);
  for (const [metodo, rota] of [["POST", "/vacinacoes"], ["PUT", url]]) {
    assert.deepEqual(await chamar(ana, rota, 400, metodo, {}), { mensagem: "Animal inválido" });
    assert.deepEqual(await chamar(ana, rota, 400, metodo, { ...dados, data_aplicacao: "2025-02-29", proxima_dose: "x" }),
      { mensagem: "Data de aplicação inválida" });
    await chamar(ana, rota, 404, metodo, { ...dados, vacina_id: vb });
    await chamar(operador, rota, 400, metodo, { ...dados, vacina_id: vb });
  }
  await chamar(bia, url, 404, "PUT", dados);
  await chamar(bia, "/vacinacoes", 201, "POST",
    { animal_id: animais[1].id, vacina_id: vb, data_aplicacao: "2026-12-16" });
  console.log("OK vacinações individuais: criação, edição, releitura, primeiro erro, calendário e titularidade");
  return { va, vb, outraDeA: propriedade.id };
}

async function testarVacinacoes({ consultar, consultas, ana, bia, operador, a, b, catalogo, mista, temporario, medida }) {
  const { va, vb, outraDeA } = catalogo;
  const produto = (vacina, fabricante) => ({ ...aplicacao, dados: { ...aplicacao.dados, vacina, fabricante } });
  const consultarUm = async (conta, id, evento = aplicacao) => (await consultar(conta, id, [evento])).itens[0].vacinacao;
  const duplicada = await consultarUm(ana, a);
  assert.deepEqual(await consultarUm(ana, a), duplicada);
  assert.equal(duplicada.codigo, "REVISAR");
  assert.deepEqual(duplicada.avisos, [{
    codigo: "POSSIVEL_DUPLICIDADE_HISTORICA", quantidade: 1,
    mensagem: "Já existe registro para o animal, vacina e data. Confira a aplicação.",
    divergencias: ["proxima_dose", "observacao"],
  }]);
  const igual = await consultarUm(ana, a, { ...aplicacao, dados: {
    ...aplicacao.dados, proxima_dose: "2027-01-15", observacao: " Ficha A ",
  } });
  assert.deepEqual(igual.avisos[0].divergencias, []);
  for (const [conta, propriedade, vacina, lab] of [[ana, a, va, "Lab A"], [bia, b, vb, "Lab B"],
    [operador, a, va, "Lab A"], [operador, b, vb, "Lab B"], [ana, outraDeA, va, "Lab A"], [operador, outraDeA, va, "Lab A"]]) {
    const r = await consultarUm(conta, propriedade);
    assert.deepEqual(r.vacina, { codigo: "IDENTIFICADA", id: vacina, nome: "Vacina A", fabricante: lab });
    assert.deepEqual(r.avisos, propriedade === a ? duplicada.avisos : []);
    const diaB = await consultarUm(conta, propriedade, {
      ...aplicacao, dados: { ...aplicacao.dados, data_aplicacao: "2026-12-16" },
    });
    assert.equal(diaB.avisos.length, propriedade === b ? 1 : 0);
  }
  for (const conta of [ana, operador]) {
    const ambigua = await consultarUm(conta, a, produto("Homônima"));
    assert.equal(ambigua.vacina.codigo, "VACINA_AMBIGUA");
    assert.equal(ambigua.vacina.haMais, false);
    assert.deepEqual(ambigua.vacina.opcoes.map((v) => v.fabricante), ["Norte", "Sul"]);
    assert.equal((await consultarUm(conta, a, produto("Só B"))).vacina.codigo, "VACINA_NAO_ENCONTRADA");
  }
  for (const [nome, fabricante, codigo] of [
    [" Homônima ", " Sul ", "IDENTIFICADA"], ["Dupla", "Mesmo", "VACINA_AMBIGUA"],
    ["Sem marca", undefined, "IDENTIFICADA"], ["Sem marca", "Sul", "FABRICANTE_INCOMPATIVEL"],
    ["Vacina A", "Lab B", "FABRICANTE_INCOMPATIVEL"], ["vacina a", undefined, "VACINA_NAO_ENCONTRADA"],
    ["Vacina", undefined, "VACINA_NAO_ENCONTRADA"], ["Muitas", "Lab 100", "IDENTIFICADA"],
  ]) assert.equal((await consultarUm(ana, a, produto(nome, fabricante))).vacina.codigo, codigo);
  const muitas = (await consultarUm(ana, a, produto("Muitas"))).vacina;
  assert.equal(muitas.opcoes.length, 5);
  assert.equal(muitas.haMais, true);
  assert.ok(!muitas.id);
  for (const campo of ["animal_id", "vacina_id", "usuario_id", "propriedade_id", "perfil", "permissoes"]) {
    await consultar(ana, a, [{ ...aplicacao, dados: { ...aplicacao.dados, [campo]: vb } }], 400);
  }
  const invertida = await consultar(ana, a, [...mista].reverse());
  assert.deepEqual(invertida.previsoesPeso, temporario.previsoesPeso);
  assert.equal(invertida.itens[0].vacinacao.codigo, "VALIDA");
  const semDadosVacinais = await consultar(ana, a, mista.map((i) => {
    if (i.tipo !== "vacinacao") return i;
    return { idLocal: i.idLocal, tipo: i.tipo, numero_brinco: i.numero_brinco };
  }));
  consultas.length = 0;
  const conjunto = await consultar(ana, a, mista);
  assert.deepEqual(conjunto.previsoesPeso, semDadosVacinais.previsoesPeso);
  assert.deepEqual(conjunto.itens.map((i) => i.idLocal), ["3-animal", "7-pesagem", "8-pesagem", "12-vacinacao"]);
  for (const i of conjunto.itens.slice(1)) assert.deepEqual(i.vinculo, { codigo: "TEMPORARIO", idLocalCadastro: "3-animal" });
  assert.equal(conjunto.itens[3].vacinacao.vacina.id, va);
  assert.equal(conjunto.itens[3].vacinacao.codigo, "VALIDA");
  assert.equal(conjunto.previsoesPeso[0].pesoPrevisto, 310);
  assert.ok(!consultas.some((q) => /JOIN vacinacoes/.test(q.sql)));
  const custoTemporario = consultas.length;
  const conflito = { idLocal: "conf", tipo: "animal", numero_brinco: "0012", dados: { nome: "Outro" } };
  const bloqueada = await consultar(ana, a, [aplicacao, conflito]);
  assert.equal(bloqueada.itens[0].vinculo.codigo, "PENDENTE_AMBIGUIDADE");
  assert.ok(!consultas.some((q) => /JOIN vacinacoes/.test(q.sql)));
  console.log("OK catálogo: titulares A, B e admin, 2 propriedades de A, 100 homônimas, histórico e lote misto");

  const distintas = Array.from({ length: 200 }, (_, i) => ({
    ...produto("Produto " + (i + 1)), numero_brinco: "P-" + (i + 1), idLocal: "v" + i,
  }));
  const repetidas = distintas.map((e) => ({ ...aplicacao, idLocal: e.idLocal }));
  const custos = [];
  for (const itens of [[aplicacao], distintas, repetidas, [...mista, medida, aplicacao]]) {
    consultas.length = 0;
    const resposta = await consultar(ana, a, itens);
    assert.deepEqual(resposta.itens.map((i) => i.idLocal), itens.map((i) => i.idLocal));
    if (itens === distintas) assert.ok(resposta.itens.every((i) => i.vacinacao.codigo === "VALIDA"));
    if (itens === repetidas) assert.ok(resposta.itens.every((i) => i.vacinacao.avisos.length === 2));
    assert.equal(consultas.filter((q) => q.sql.includes("JOIN vacinacoes")).length, 1);
    assert.equal(consultas.filter((q) => q.sql.includes(") catalogo")).length, 1);
    assert.ok(consultas.some(({ sql }) => sql === "SET TRANSACTION READ ONLY"));
    assert.ok(consultas.every(({ sql }) => /^(BEGIN|SELECT|SET |COMMIT)/.test(sql)));
    custos.push(consultas.length);
  }
  assert.equal(new Set(custos.slice(0, 3)).size, 1);
  assert.equal(custos[3], custos[0] + 1);
  console.log("OK SQL vacinações [1, 200 distintas, 200 iguais, misto com histórico] e misto temporário:", custos, custoTemporario);
}

module.exports = { prepararVacinacoes, testarVacinacoes, aplicacao };
