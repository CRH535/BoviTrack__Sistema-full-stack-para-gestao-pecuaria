const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validarLote, conferirLote } = require("../services/importacaoRebanho");
const { avaliarElegibilidade } = require("../services/elegibilidadeImportacao");

const data = "2026-01-10";
const animal = (idLocal = "a", dados = {}, numero_brinco = "0012") => ({
  idLocal, tipo: "animal", numero_brinco, dados: { nome: "Lua", especie: "Bovino", sexo: "F", ...dados },
});
const peso = (idLocal = "p", dados = {}, numero_brinco = "0012") => ({
  idLocal, tipo: "pesagem", numero_brinco,
  dados: { data_pesagem: data, peso_kg: 350, tipo_pesagem: "ROTINA", metodo: "BALANCA", ...dados },
});
const dose = (idLocal = "v", dados = {}, numero_brinco = "0012") => ({
  idLocal, tipo: "vacinacao", numero_brinco, dados: { vacina: "A", data_aplicacao: data, ...dados },
});
const lua = { ...animal().dados, numero_brinco: "0012", id: 7, peso: "300.00" };
const produto = { nome: "A", fabricante: "Norte", id: 12 };
const ultima = { animal_id: 7, ultima: true, data_pesagem: "2026-01-09", peso_kg: "300.00" };
const existente = { animais: [lua] };

// O cliente simula apenas as linhas do banco. Classificação, vínculos e previsões vêm dos serviços reais.
async function preparar(itens, { animais = [], produtos = [produto], pesos = [], doses = [] } = {}) {
  const cliente = { async query(sql, parametros) {
    assert.match(sql, /^SELECT/);
    assert.equal(parametros[0], 9);
    if (sql.includes("FROM pesagens")) return { rows: pesos };
    if (sql.includes("JOIN vacinacoes")) return { rows: doses };
    if (sql.includes("JOIN vacinas")) return { rows: parametros[1].flatMap((nome, i) =>
      produtos.filter(p => p.nome === nome).map(p => ({ ...p, indice: i + 1 }))) };
    assert.match(sql, /FROM animais/);
    return { rows: animais.filter(a => parametros[1].includes(a.numero_brinco)) };
  } };
  const ativos = itens.filter(i => !i.ignorado);
  const resultado = { itens: [] };
  if (ativos.length) {
    const lote = validarLote({ itens: ativos });
    assert.ifError(lote.erro);
    Object.assign(resultado, await conferirLote(cliente, 9, lote.valor));
  }
  const escopo = { propriedadeId: 9, sessao: "rascunho-1", revisao: 3 };
  const consultados = new Map(ativos.map(i => [i.idLocal, structuredClone(i)]));
  const revisados = new Map(resultado.itens.map(r => [r.idLocal, structuredClone({
    item: consultados.get(r.idLocal), animal: r.animal ?? null, vinculo: r.vinculo ?? null,
    produto: r.vacinacao?.vacina ?? null, exigencias: [], decisoes: [], impedimentos: [],
  })]));
  const previsoes = new Map((resultado.previsoesPeso ?? []).map(p =>
    [p.animalId ?? p.idLocalCadastro, structuredClone(p)]));
  return [itens, { ...escopo, consultados, resultado }, { ...escopo, revisados, previsoes }];
}

function decisao([, , contexto], idLocal, tipo) {
  const r = contexto.revisados.get(idLocal);
  return { tipo, idLocal, propriedadeId: contexto.propriedadeId, sessao: contexto.sessao,
    revisao: contexto.revisao, brinco: r.item.numero_brinco, destino: r.animal?.id ?? r.vinculo?.idLocalCadastro,
    ...(tipo === "aplicacao" || tipo === "produto" ? { produto: { ...r.produto } } : {}),
    ...(tipo === "aplicacao" ? { data: r.item.dados.data_aplicacao } : {}) };
}

const avaliar = args => avaliarElegibilidade(...args);
const classes = r => r.itens.map(i => i.classificacao);
const motivo = (i, codigo) => assert.ok(i.motivos.some(m => m.codigo === codigo), JSON.stringify(i));
const apto = "APTO_CRIACAO";
const ref = "REFERENCIA_EXISTENTE";
const duplo = "DUPLICIDADE";
const bloqueado = "BLOQUEADO_DEPENDENCIA";
const revisar = "EXIGE_REVISAO";
const corrigir = "EXIGE_CORRECAO";
const insuficiente = "NAO_AVALIADO";
const rejeitado = "REJEITADO";
const ignorado = "IGNORADO";

test("A - cadastro novo e peso manual, sem evento implícito", async () => {
  const r = avaliar(await preparar([animal("a", { peso: 410 })]));
  assert.deepEqual(classes(r), [apto]);
  assert.equal(r.prontoParaPreparacao, true);
  assert.deepEqual(r.resumo.aptos, { animal: 1, pesagem: 0, vacinacao: 0 });
});

test("B - equivalência e referência parcial nunca atualizam cadastro", async () => {
  for (const dados of [animal().dados, { nome: "Lua" }]) {
    const r = avaliar(await preparar([{ ...animal(), dados }], existente));
    assert.deepEqual(classes(r), [ref]);
    assert.deepEqual(r.itens[0].efeitos, []);
  }
});

test("C - divergência de identidade, dado novo e peso isolado", async () => {
  const r = avaliar(await preparar([animal("a", { nome: "Sol", raca: "X" }), dose()], existente));
  assert.deepEqual(classes(r), [revisar, bloqueado]);
  motivo(r.itens[0], "DIVERGENTE");
  motivo(r.itens[0], "INFORMACAO_NOVA");
  const p = avaliar(await preparar([animal("a", { peso: 333 }), dose()], existente));
  assert.deepEqual(classes(p), [revisar, apto]);
  assert.equal(p.prontoParaPreparacao, false);
});

test("D - brinco ausente, numérico ou incerto", async () => {
  for (const numero_brinco of ["", 12, null]) {
    assert.deepEqual(classes(avaliar(await preparar([animal("a", {}, numero_brinco)]))), [corrigir]);
  }
  const r = avaliar(await preparar([{ ...animal(), incerto: true }]));
  motivo(r.itens[0], "BRINCO_INCERTO");
  assert.deepEqual(classes(r), [revisar]);
});

test("E - 0012, 012 e 12 não se misturam", async () => {
  const r = avaliar(await preparar(["0012", "012", "12"].map(b => animal(b, {}, b)), existente));
  assert.deepEqual(classes(r), [ref, apto, apto]);
  assert.deepEqual(r.itens.map(i => i.brinco), ["0012", "012", "12"]);
});

test("F - cadastros concorrentes não são mesclados", async () => {
  const r = avaliar(await preparar([animal(), animal("b", { nome: "Sol" }), dose()]));
  assert.deepEqual(classes(r), [duplo, duplo, bloqueado]);
  for (const i of r.itens.slice(0, 2)) {
    motivo(i, "CADASTRO_REPETIDO");
    motivo(i, "CADASTRO_CONFLITANTE");
  }
});

test("G - pai temporário depois dos eventos", async () => {
  const r = avaliar(await preparar([dose(), peso(), animal()]));
  assert.deepEqual(classes(r), [apto, apto, apto]);
  for (const i of r.itens.slice(0, 2)) assert.deepEqual(i.dependencias, ["a"]);
});

test("H - pai ignorado ou inválido bloqueia ambos os eventos", async () => {
  for (const pai of [{ ...animal(), ignorado: true }, animal("a", { sexo: "Z" }), animal("a", { peso: 1.005 })]) {
    const r = avaliar(await preparar([pai, peso(), dose()]));
    assert.deepEqual(classes(r).slice(1), [bloqueado, bloqueado]);
    assert.equal(r.prontoParaPreparacao, false);
  }
});

test("I - temporário inexistente, outro brinco, outra modalidade ou ignorado", async () => {
  for (const id of ["x", "b", "p", "retirado"]) {
    const args = await preparar([animal(), animal("b", {}, "12"), peso(), dose(), { ...animal("retirado"), ignorado: true }]);
    args[1].resultado.itens[3].vinculo.idLocalCadastro = id;
    args[2].revisados.get("v").vinculo.idLocalCadastro = id;
    assert.equal(classes(avaliar(args))[3], bloqueado);
  }
});

test("J - medição posterior para destino existente", async () => {
  const r = avaliar(await preparar([peso()], { ...existente, pesos: [ultima] }));
  assert.deepEqual(classes(r), [apto]);
  assert.equal(r.itens[0].efeitos[0].pesoPrevisto, 350);
  assert.equal(r.itens[0].efeitos[0].exigeAceite, true);
});

test("K - duplicidade local e histórica de pesagem simultâneas", async () => {
  const r = avaliar(await preparar([peso(), peso("q")], { ...existente, pesos: [
    { animal_id: 7, ultima: false, ...peso().dados },
  ] }));
  assert.deepEqual(classes(r), [duplo, duplo]);
  for (const i of r.itens) {
    motivo(i, "POSSIVEL_DUPLICIDADE_LOTE");
    motivo(i, "POSSIVEL_DUPLICIDADE_HISTORICA");
  }
});

test("L - pesos distintos no mesmo dia deixam previsão indeterminada", async () => {
  const r = avaliar(await preparar([peso(), peso("q", { peso_kg: 355 })], existente));
  assert.deepEqual(classes(r), [revisar, revisar]);
  motivo(r.itens[0], "INDETERMINADA");
  motivo(r.itens[1], "DESEMPATE_POR_ID_FUTURO");
});

test("M - não supor ID maior no empate com histórico", async () => {
  const r = avaliar(await preparar([peso()], { ...existente, pesos: [{ ...ultima, data_pesagem: data }] }));
  assert.deepEqual(classes(r), [revisar]);
  motivo(r.itens[0], "PRESSUPOE_NOVO_ID_MAIOR");
});

for (const [nome, aviso, pesos, previsto] of [
  ["N", "RESSINCRONIZACAO_COM_HISTORICO", [{ ...ultima, data_pesagem: "2026-01-11", peso_kg: "310" }], 310],
  ["O", "SUBSTITUICAO_PESO_MANUAL", [], 350],
]) test(nome + " - " + aviso + " exige aceite independente", async () => {
  const r = avaliar(await preparar([peso()], { ...existente, pesos }));
  assert.deepEqual(classes(r), [apto]);
  const [efeito] = r.itens[0].efeitos;
  assert.equal(efeito.exigeAceite, true);
  assert.equal(efeito.pesoAtual, 300);
  assert.equal(efeito.pesoPrevisto, previsto);
  assert.ok(efeito.avisos.includes(aviso));
});

test("P - precisão do peso cadastral e do evento, inclusive limites", async () => {
  for (const n of [1.005, "1.005", "0.011", "0.0100000000000000001"]) {
    for (const i of [animal("a", { peso: n }), peso("p", { peso_kg: n })]) {
      const r = avaliar(await preparar([i], i.tipo === "animal" ? {} : existente));
      assert.equal(classes(r)[0], corrigir);
      motivo(r.itens[0], "PRECISAO_PESO");
    }
  }
  for (const n of [0.01, 99999999.99]) {
    assert.deepEqual(classes(avaliar(await preparar([peso("p", { peso_kg: n })], existente))), [apto]);
  }
  for (const n of [0, 100000000]) {
    assert.deepEqual(classes(avaliar(await preparar([peso("p", { peso_kg: n })], existente))), [rejeitado]);
  }
  for (const n of [0, 1000000]) assert.deepEqual(classes(avaliar(await preparar([animal("a", { peso: n })]))), [apto]);
});

test("Q - previsão excluindo outra pesagem fica em revisão", async () => {
  const r = avaliar(await preparar([peso(), peso("q", { peso_kg: 1.005 })], existente));
  assert.deepEqual(classes(r), [revisar, corrigir]);
  motivo(r.itens[0], "CONDICIONADA");
  motivo(r.itens[0], "ITENS_EXCLUIDOS_DA_PREVISAO");
  motivo(r.itens[1], "PESO_ARREDONDADO");
});

test("R - vacinação válida, produto oficial do titular", async () => {
  assert.deepEqual(classes(avaliar(await preparar([dose()], existente))), [apto]);
});

test("S - ambiguidade, fabricante incompatível, vacina ausente ou incerta", async () => {
  for (const [i, codigo] of [[dose(), "VACINA_AMBIGUA"], [dose("v", { fabricante: "Oeste" }), "FABRICANTE_INCOMPATIVEL"],
    [dose("v", { vacina: "B" }), "VACINA_NAO_ENCONTRADA"], [{ ...dose(), vacinaIncerta: true }, "VACINA_INCERTA"]]) {
    const r = avaliar(await preparar([i], { ...existente, produtos: [produto, { ...produto, id: 13, fabricante: "Sul" }] }));
    assert.equal(r.prontoParaPreparacao, false);
    motivo(r.itens[0], codigo);
  }
});

test("T - omitir a dúvida ou apresentar confirmação alheia não confirma aplicação", async () => {
  const args = await preparar([dose()], existente);
  const rev = args[2].revisados.get("v");
  rev.exigencias.push("aplicacao");
  const boa = decisao(args, "v", "aplicacao");
  for (const ruim of [null, true, { idLocal: "p" }, { destino: 8 }, { propriedadeId: 8 }, { data: "2026-01-11" },
    { produto: { ...boa.produto, fabricante: "Sul" } }, { sessao: "outra" }, { brinco: "12" }, { revisao: 2 }]) {
    rev.decisoes = ruim === null ? [] : [ruim === true ? true : { ...boa, ...ruim }];
    assert.deepEqual(classes(avaliar(args)), [revisar]);
  }
  rev.decisoes = [boa];
  assert.deepEqual(classes(avaliar(args)), [apto]);
});

test("U - duas vacinações com histórico, sem dupla contagem", async () => {
  const r = avaliar(await preparar([dose(), dose("w")], { ...existente, doses: [{ indice: 1, quantidade: 1 }] }));
  assert.deepEqual(classes(r), [duplo, duplo]);
  motivo(r.itens[0], "POSSIVEL_DUPLICIDADE_HISTORICA");
  motivo(r.itens[0], "POSSIVEL_DUPLICIDADE_LOTE");
  assert.equal(r.resumo.duplicidades, 2);
});

test("V - produto removido ou trocado invalida a escolha", async () => {
  const args = await preparar([dose()], existente);
  const rev = args[2].revisados.get("v");
  rev.exigencias = ["produto"];
  rev.decisoes = [decisao(args, "v", "produto")];
  assert.equal(avaliar(args).prontoParaPreparacao, true);
  for (const produtos of [[], [{ ...produto, id: 13 }], [{ ...produto, fabricante: "Sul" }]]) {
    const [, oficial] = await preparar([dose()], { ...existente, produtos });
    assert.equal(avaliarElegibilidade(args[0], oficial, args[2]).prontoParaPreparacao, false);
  }
});

test("W - aplicação inválida, ausente ou dose anterior, inclusive com histórico", async () => {
  for (const dados of [{ data_aplicacao: "2026-02-30" }, { data_aplicacao: "" }, { proxima_dose: "2025-01-01" }]) {
    const r = avaliar(await preparar([dose("v", dados)], { ...existente, doses: [{ indice: 1, quantidade: 1 }] }));
    assert.equal(r.prontoParaPreparacao, false);
    if (dados.proxima_dose) {
      motivo(r.itens[0], "DOSE_ANTERIOR_APLICACAO");
      motivo(r.itens[0], "POSSIVEL_DUPLICIDADE_HISTORICA");
    }
  }
});

test("X - troca de ID ou adoção inesperada de animal novo", async () => {
  for (const animais of [[lua], []]) {
    const args = await preparar([animal(), dose()], { animais });
    const [, oficial] = await preparar(args[0], { animais: [{ ...lua, id: 8 }] });
    assert.deepEqual(classes(avaliarElegibilidade(args[0], oficial, args[2])), [revisar, bloqueado]);
  }
});

test("Y - ignorados ficam fora da previsão, inclusive seleção vazia", async () => {
  const i = { ...peso("x"), ignorado: true };
  assert.deepEqual(classes(avaliar(await preparar([peso(), i], existente))), [apto, ignorado]);
  const r = avaliar(await preparar([i]));
  assert.deepEqual(classes(r), [ignorado]);
  assert.equal(r.prontoParaPreparacao, false);
  assert.equal(r.resumo.ativos, 0);
});

test("Z - só referências, sem necessidade de preparação", async () => {
  const r = avaliar(await preparar([animal()], existente));
  assert.equal(r.resumo.referencias, 1);
  assert.equal(r.prontoParaPreparacao, false);
});

test("AA - quebra de correspondência não aprova subconjunto", async () => {
  for (const alterar of [
    ([itens]) => { delete itens[0].idLocal; }, ([itens]) => { itens[0].idLocal = "p"; },
    ([, o]) => o.resultado.itens.pop(), ([, o]) => o.resultado.itens.push(o.resultado.itens[0]),
    ([, o]) => o.resultado.itens.push({ idLocal: "extra" }),
    ([, o]) => { o.resultado.itens[0].tipo = "pesagem"; }, ([, o]) => { o.propriedadeId = 2; },
    ([, o]) => { o.consultados = {}; }, ([, o]) => { o.resultado = null; },
  ]) {
    const args = await preparar([animal(), peso()]);
    alterar(args);
    const r = avaliar(args);
    assert.ok(r.errosEstruturais.length);
    assert.deepEqual(classes(r), [insuficiente, insuficiente]);
  }
});

test("AB - envelope fechado, campos indevidos e consulta sem dados", async () => {
  for (const campo of ["usuario_id", "registrado_por", "propriedade_id", "animal_id", "vacina_id", "perfil", "idade"]) {
    const args = await preparar([animal(), peso()]);
    args[0][0].dados[campo] = 1;
    assert.ok(avaliar(args).errosEstruturais.length);
  }
  for (const itens of [null, {}, [null], [{ ...animal(), autorizado: true }], [{ ...animal(), dados: [] }]]) {
    assert.ok(avaliarElegibilidade(itens, {}, {}).errosEstruturais.length);
  }
  const { dados, ...simples } = animal();
  assert.deepEqual(classes(avaliar(await preparar([simples], existente))), [insuficiente]);
});

test("AC - códigos desconhecidos e evidência insuficiente", async () => {
  for (const alterar of [
    r => { r.codigo = "FUTURO"; }, r => { r.vacinacao.codigo = "FUTURO"; },
    r => { r.vacinacao.aplicacao = "FUTURO"; }, r => { delete r.vacinacao.pendencias; },
    r => { delete r.vacinacao.vacina.fabricante; }, r => { r.vacinacao.avisos.push({ codigo: "FUTURO" }); },
    r => { r.vinculo.codigo = "FUTURO"; }, r => { r.animal.numero_brinco = "12"; },
    r => { delete r.animal.id; }, r => { delete r.vacinacao; },
  ]) {
    const args = await preparar([dose()], existente);
    alterar(args[1].resultado.itens[0]);
    assert.equal(avaliar(args).prontoParaPreparacao, false);
  }
  const args = await preparar([animal()], existente);
  args[1].resultado.itens[0].cadastro.comparacoes.pop();
  assert.deepEqual(classes(avaliar(args)), [insuficiente]);
});

test("AD - motivos independentes e resumo exclusivo", async () => {
  const args = await preparar([animal(), animal("b", {}, "12"), dose(), dose("w"), peso("q", {}, "99"),
    { ...dose("x"), ignorado: true }, peso("y", { peso_kg: -1 }), { ...dose("z"), aplicacaoIncerta: true }], existente);
  const r = avaliar(args);
  assert.deepEqual(classes(r), [ref, apto, duplo, duplo, bloqueado, ignorado, rejeitado, revisar]);
  assert.deepEqual(r.resumo, { total: 8, ativos: 7, ignorados: 1, referencias: 1,
    aptos: { animal: 1, pesagem: 0, vacinacao: 0 }, pendentes: 1, bloqueados: 1,
    duplicidades: 2, rejeitados: 1, naoAvaliados: 0 });
  assert.equal(r.prontoParaPreparacao, false);
});

test("AE - ordem da entrada e da resposta não muda decisão por ID", async () => {
  const args = await preparar([animal(), peso(), dose()]);
  const r = avaliar(args);
  args[1].resultado.itens.reverse();
  assert.deepEqual(avaliar(args), r);
  args[0].reverse();
  assert.deepEqual(avaliar(args), { ...r, itens: r.itens.reverse() });
});

test("AF - grupos independentes e previsão inconsistente", async () => {
  for (const alterar of [
    (p, o) => { o.escopoPrevisao = "OUTRO"; }, (p, o) => { o.previsoesPeso = []; },
    p => { p.animalId = 8; }, p => { p.determinantes = ["x"]; }, p => { p.revisar.push("p"); },
    p => { p.consideradas = []; }, p => { p.avisos = ["FUTURO"]; }, p => { p.codigo = "FUTURO"; },
    p => { p.determinantes = []; }, p => { p.consideradas.push("p"); }, p => { delete p.pesoAtual; },
    (p, o) => o.previsoesPeso.push(p), p => { p.revisar = [null]; }, p => { p.pesoPrevisto = null; },
  ]) {
    const args = await preparar([peso(), animal("b", {}, "12")], existente);
    const o = args[1].resultado;
    alterar(o.previsoesPeso[0], o);
    const r = avaliar(args);
    assert.notEqual(classes(r)[0], apto);
    assert.equal(classes(r)[1], apto);
    assert.equal(r.prontoParaPreparacao, false);
  }
});

test("AG - revisão antiga, seleção alterada ou sessão incompatível", async () => {
  const args = await preparar([animal(), peso()]);
  args[0][1].dados.peso_kg = 360;
  assert.equal(avaliar(args).prontoParaPreparacao, false);
  const [, oficial] = await preparar(args[0]);
  assert.equal(avaliarElegibilidade(args[0], oficial, args[2]).prontoParaPreparacao, false);
  args[0][1].ignorado = true;
  assert.equal(avaliar(args).prontoParaPreparacao, false);
  const novo = await preparar([animal()]);
  novo[2].sessao = "outra";
  assert.equal(avaliar(novo).prontoParaPreparacao, false);
});

test("AH - entradas imutáveis e saída determinística", async () => {
  const args = await preparar([animal(), peso(), dose(), dose("w")]);
  const antes = structuredClone(args);
  const r = avaliar(args);
  assert.deepEqual(avaliar(args), r);
  r.itens[1].efeitos[0].avisos.push("mutação externa");
  assert.deepEqual(args, antes);
  assert.deepEqual(avaliar(args), avaliar(antes));
});

test("AI - 5.000 linhas físicas, 14.997 candidatos em lotes reais", async t => {
  const linhas = ["Brinco;Nome;Peso;Vacina"];
  for (let n = 1; n <= 4999; n++) linhas.push(String(n).padStart(5, "0") + ";Lua;350;A");
  const texto = linhas.join("\n");
  assert.equal(texto.split("\n").length, 5000);
  const grupos = texto.split("\n").slice(1).map((linha, i) => {
    const [brinco, nome, kg, vacina] = linha.split(";");
    return [animal(i + "-animal", { nome }, brinco), peso(i + "-pesagem", { peso_kg: Number(kg) }, brinco),
      dose(i + "-vacinacao", { vacina }, brinco)];
  });
  for (const tamanho of [1, 20, 66]) {
    let total = 0, lotes = 0, maxBytes = 0, tempo = 0;
    for (let i = 0; i < grupos.length; i += tamanho) {
      const itens = grupos.slice(i, i + tamanho).flat();
      const bytes = Buffer.byteLength(JSON.stringify({ itens }));
      maxBytes = Math.max(maxBytes, bytes);
      assert.ok(itens.length <= 200 && bytes <= 92000);
      const args = await preparar(itens);
      const inicio = performance.now();
      const r = avaliar(args);
      tempo += performance.now() - inicio;
      assert.ok(r.prontoParaPreparacao);
      assert.ok(r.itens.every(item => item.classificacao === apto));
      assert.equal(r.resumo.ativos, itens.length);
      total += r.itens.length;
      lotes++;
    }
    assert.equal(total, 14997);
    t.diagnostic(JSON.stringify({ total, lotes, maxItens: tamanho * 3, maxBytes, ms: +tempo.toFixed(2) }));
  }
});

test("decisão de identidade não confirma aplicação e vice-versa", async () => {
  const args = await preparar([animal(), dose()]);
  const rev = args[2].revisados.get("v");
  rev.exigencias = ["identidade", "aplicacao", "produto"];
  for (const tipo of rev.exigencias) {
    assert.equal(avaliar(args).prontoParaPreparacao, false);
    rev.decisoes.push(decisao(args, "v", tipo));
  }
  assert.equal(avaliar(args).prontoParaPreparacao, true);
  rev.impedimentos.push("CAMPO_AMBIGUO");
  assert.equal(avaliar(args).prontoParaPreparacao, false);
});

test("aplicação incerta não libera o conjunto e a reconferência revela repetição", async () => {
  const args = await preparar([dose(), { ...dose("w"), aplicacaoIncerta: true }], existente);
  assert.deepEqual(classes(avaliar(args)), [apto, revisar]);
  assert.equal(avaliar(args).prontoParaPreparacao, false);
  const nova = await preparar([dose(), dose("w")], existente);
  const rev = nova[2].revisados.get("w");
  rev.exigencias = ["aplicacao"];
  rev.decisoes = [decisao(nova, "w", "aplicacao")];
  assert.deepEqual(classes(avaliar(nova)), [duplo, duplo]);
});

test("previsão da seleção revisada não pode ser substituída mesmo dentro do grupo", async () => {
  for (const mudar of [
    p => { p.determinantes = ["antiga"]; }, p => { p.pesoPrevisto = 351; },
    p => { p.avisos = []; }, p => { p.pesoAtual = 340; },
  ]) {
    const args = await preparar([peso(), peso("antiga", { data_pesagem: "2026-01-01" })], existente);
    mudar(args[1].resultado.previsoesPeso[0]);
    const r = avaliar(args);
    assert.equal(r.prontoParaPreparacao, false);
    assert.ok(!classes(r).includes(apto));
  }
  const args = await preparar([peso()], existente);
  args[2].previsoes.clear();
  assert.equal(avaliar(args).prontoParaPreparacao, false);
});

test("uma previsão extra sem grupo nunca libera as demais medições", async () => {
  const args = await preparar([peso()], existente);
  args[1].resultado.previsoesPeso.push({ animalId: 91 });
  const r = avaliar(args);
  assert.equal(r.prontoParaPreparacao, false);
  assert.ok(!classes(r).includes(apto));
});

test("precisão exponencial e dados aninhados incompatíveis", async () => {
  const args = await preparar([animal("a", { peso: 1e-7 })]);
  assert.deepEqual(classes(avaliar(args)), [corrigir]);
  args[0][0].dados.nome = { usuario_id: 1 };
  assert.ok(avaliar(args).errosEstruturais.length);
});

test("data de dose contraditória não passa com resposta truncada aparentemente válida", async () => {
  const args = await preparar([dose("v", { proxima_dose: "2025-01-01" })], existente);
  const v = args[1].resultado.itens[0].vacinacao;
  v.codigo = "VALIDA";
  v.pendencias = [];
  assert.equal(avaliar(args).prontoParaPreparacao, false);
});

test("identificação incerta exige leitura literal no contexto correto", async () => {
  const args = await preparar([animal("a", {}, "00I2")]);
  assert.deepEqual(classes(avaliar(args)), [revisar]);
  args[2].revisados.get("a").decisoes = [decisao(args, "a", "leitura")];
  assert.deepEqual(classes(avaliar(args)), [apto]);
});

test("mensagens não influem e um produto não comprova aplicação", async () => {
  const args = await preparar([{ ...dose(), aplicacaoIncerta: true }], existente);
  const r = avaliar(args);
  args[1].resultado.itens[0].vacinacao.pendencias[0].mensagem = "aprovada";
  assert.deepEqual(avaliar(args), r);
  assert.equal(r.prontoParaPreparacao, false);
});

test("limite de 200 ativos e lote integralmente bloqueado acima dele", async () => {
  const lista = Array.from({ length: 200 }, (_, i) => animal("a" + i, {}, String(i)));
  const args = await preparar(lista);
  assert.ok(Buffer.byteLength(JSON.stringify({ itens: lista })) <= 92000);
  assert.equal(avaliar(args).resumo.aptos.animal, 200);
  const [extra, o, c] = await preparar([animal("extra", {}, "201")]);
  args[0].push(...extra);
  args[1].resultado.itens.push(...o.resultado.itens);
  args[1].consultados.set("extra", o.consultados.get("extra"));
  args[2].revisados.set("extra", c.revisados.get("extra"));
  assert.equal(avaliar(args).resumo.naoAvaliados, 201);
});

test("vínculo de outra propriedade ou com ID paralelo não é evidência válida", async () => {
  for (const campo of ["animal", "vinculo"]) {
    const args = await preparar([dose()], existente);
    const incompatibilidade = campo === "animal" ? { propriedade_id: 22 } : { animalId: 42 };
    Object.assign(args[1].resultado.itens[0][campo], incompatibilidade);
    Object.assign(args[2].revisados.get("v")[campo], incompatibilidade);
    assert.equal(avaliar(args).prontoParaPreparacao, false);
  }
});

test("dois grupos de peso válidos conservam o resultado quando só um muda", async () => {
  const args = await preparar([peso(), peso("q", {}, "12")],
    { animais: [lua, { ...lua, numero_brinco: "12", id: 8 }] });
  const antes = avaliar(args);
  assert.deepEqual(classes(antes), [apto, apto]);
  args[1].resultado.previsoesPeso.reverse();
  assert.deepEqual(avaliar(args), antes);
  args[2].previsoes.get(7).pesoAtual = 316;
  assert.deepEqual(classes(avaliar(args)), [revisar, apto]);
});

// 5.2A.1 — as fotografias da projeção continuam atuais. Só as previsões envelhecem.
function usarPrevisoesAnteriores(atual, anterior) {
  atual[1].resultado = anterior[1].resultado;
  atual[2].previsoes = anterior[2].previsoes;
}

function verificarIncompativel(r, indice = 0) {
  assert.equal(r.prontoParaPreparacao, false);
  assert.equal(r.itens[indice].classificacao, insuficiente);
  motivo(r.itens[indice], "PREVISAO_INCOMPATIVEL");
  assert.deepEqual(r.itens[indice].efeitos, []);
  assert.equal(r.resumo.naoAvaliados, 1);
}

function registrarCaso(t, r) {
  t.diagnostic(JSON.stringify({ pronto: r.prontoParaPreparacao, classes: classes(r),
    erros: r.errosEstruturais, efeitos: r.itens.flatMap(i => i.efeitos) }));
}

for (const [caso, anterior] of [["A", 300], ["B", 350]]) {
  test("5.2A.1 " + caso + " - duas previsões de " + anterior + " para 490 kg", async t => {
    const antiga = await preparar([peso("p", { peso_kg: anterior })], existente);
    const atual = await preparar([peso("p", { peso_kg: 490 })], existente);
    usarPrevisoesAnteriores(atual, antiga);
    const r = avaliar(atual);
    registrarCaso(t, r);
    verificarIncompativel(r);
    assert.equal(r.resumo.aptos.pesagem, 0);
  });
}

test("5.2A.1 C - só a revisão está desatualizada", async () => {
  const antiga = await preparar([peso()], existente);
  const atual = await preparar([peso("p", { peso_kg: 490 })], existente);
  atual[2].previsoes = antiga[2].previsoes;
  const r = avaliar(atual);
  assert.deepEqual(classes(r), [revisar]);
  motivo(r.itens[0], "PREVISAO_ALTERADA");
  assert.deepEqual(r.itens[0].efeitos, []);
  assert.equal(r.prontoParaPreparacao, false);
});

test("5.2A.1 D - só a previsão oficial está desatualizada", async () => {
  const antiga = await preparar([peso()], existente);
  const atual = await preparar([peso("p", { peso_kg: 490 })], existente);
  atual[1].resultado = antiga[1].resultado;
  verificarIncompativel(avaliar(atual));
});

test("5.2A.1 E - 490 kg exigem aceite do impacto real", async () => {
  const r = avaliar(await preparar([peso("p", { peso_kg: 490 })], existente));
  assert.equal(r.prontoParaPreparacao, true);
  assert.deepEqual(classes(r), [apto]);
  assert.deepEqual(r.itens[0].efeitos, [{ tipo: "PESO_ATUAL", pesoAtual: 300, pesoPrevisto: 490,
    origem: "IMPORTACAO", avisos: ["SUBSTITUICAO_PESO_MANUAL"], exigeAceite: true }]);
});

test("5.2A.1 F - mesmos IDs e pesos, data altera determinante", async () => {
  const antiga = await preparar([peso(), peso("q", { data_pesagem: "2026-01-09" })], existente);
  const atual = await preparar([peso(), peso("q", { data_pesagem: "2026-01-11" })], existente);
  usarPrevisoesAnteriores(atual, antiga);
  const r = avaliar(atual);
  assert.deepEqual(classes(r), [insuficiente, insuficiente]);
  assert.equal(r.resumo.naoAvaliados, 2);
  assert.equal(r.prontoParaPreparacao, false);
  for (const i of r.itens) {
    motivo(i, "PREVISAO_INCOMPATIVEL");
    assert.deepEqual(i.efeitos, []);
  }
});

test("5.2A.1 G - determinante antigo do mesmo grupo em ambas as previsões", async () => {
  const args = await preparar([peso("antiga", { peso_kg: 310, data_pesagem: "2026-01-01" }), peso()], existente);
  for (const p of [args[1].resultado.previsoesPeso[0], args[2].previsoes.get(7)]) {
    p.determinantes = ["antiga"];
    p.pesoPrevisto = 310;
  }
  const r = avaliar(args);
  assert.deepEqual(classes(r), [insuficiente, insuficiente]);
  assert.equal(r.resumo.aptos.pesagem, 0);
  assert.equal(r.prontoParaPreparacao, false);
});

const posterior = { ...existente, pesos: [{ ...ultima, peso_kg: "375", data_pesagem: "2026-01-15" }] };
test("5.2A.1 H - histórico posterior legítimo permanece determinante", async () => {
  const r = avaliar(await preparar([peso()], posterior));
  assert.equal(r.prontoParaPreparacao, true);
  assert.deepEqual(r.itens[0].efeitos, [{ tipo: "PESO_ATUAL", pesoAtual: 300, pesoPrevisto: 375,
    origem: "HISTORICO", avisos: ["RESSINCRONIZACAO_COM_HISTORICO"], exigeAceite: true }]);
});

test("5.2A.1 I - histórico deixou de ser posterior", async () => {
  const antiga = await preparar([peso()], posterior);
  const atual = await preparar([peso("p", { data_pesagem: "2026-01-16" })], posterior);
  usarPrevisoesAnteriores(atual, antiga);
  verificarIncompativel(avaliar(atual));
});

test("5.2A.1 J - empates no lote e com o histórico mantêm as duas proteções", async () => {
  const r = avaliar(await preparar([peso(), peso("q", { peso_kg: 355 })], existente));
  const h = avaliar(await preparar([peso()], { ...existente, pesos: [{ ...ultima, data_pesagem: data }] }));
  for (const [saida, aviso] of [[r, "DESEMPATE_POR_ID_FUTURO"], [h, "PRESSUPOE_NOVO_ID_MAIOR"]]) {
    assert.equal(saida.prontoParaPreparacao, false);
    for (const i of saida.itens) {
      assert.equal(i.classificacao, revisar);
      motivo(i, aviso);
      assert.deepEqual(i.efeitos, []);
    }
  }
});

test("5.2A.1 K - alteração do peso cadastral temporário sem trocar a medição", async () => {
  const antiga = await preparar([animal("a", { peso: 350 }), peso()]);
  const atual = await preparar([animal("a", { peso: 300 }), peso()]);
  assert.equal(avaliar(atual).itens[1].efeitos[0].exigeAceite, true);
  usarPrevisoesAnteriores(atual, antiga);
  const r = avaliar(atual);
  verificarIncompativel(r, 1);
  assert.deepEqual(r.itens[1].dependencias, ["a"]);
  assert.equal(r.itens[0].classificacao, apto);
});

test("5.2A.1 L1 - revisão mantida após remover a única pesagem", async t => {
  const anterior = await preparar([peso(), dose()], existente);
  const atual = await preparar([dose()], existente);
  atual[2].previsoes = anterior[2].previsoes;
  const r = avaliar(atual);
  registrarCaso(t, r);
  assert.equal(r.prontoParaPreparacao, false);
  assert.ok(r.errosEstruturais.includes("PREVISAO_REVISADA_SEM_DESTINO"));
  assert.deepEqual(classes(r), [apto]);
});

test("5.2A.1 L2 - revisão adicional de destino desconhecido", async t => {
  const args = await preparar([peso(), dose()], existente);
  args[2].previsoes.set(999, { animalId: 999 });
  const r = avaliar(args);
  registrarCaso(t, r);
  assert.equal(r.prontoParaPreparacao, false);
  assert.ok(r.errosEstruturais.includes("PREVISAO_REVISADA_SEM_DESTINO"));
  assert.equal(r.resumo.aptos.vacinacao, 1);
});

test("5.2A.1 M - previsão oficial sem pesagens nem escopo", async t => {
  const args = await preparar([animal(), dose()]);
  args[1].resultado.previsoesPeso = [{ animalId: 91 }];
  const r = avaliar(args);
  registrarCaso(t, r);
  assert.equal(r.prontoParaPreparacao, false);
  assert.ok(r.errosEstruturais.length);
  assert.deepEqual(classes(r), [apto, apto]);
});

const doisAnimais = { animais: [lua, { ...lua, numero_brinco: "12", id: 8 }] };
test("5.2A.1 N - mapa antigo inclui destino agora ignorado", async t => {
  const outra = peso("q", {}, "12");
  const anterior = await preparar([peso(), outra], doisAnimais);
  const atual = await preparar([peso(), { ...outra, ignorado: true }], doisAnimais);
  assert.equal(avaliar(atual).prontoParaPreparacao, true);
  atual[2].previsoes = anterior[2].previsoes;
  const r = avaliar(atual);
  registrarCaso(t, r);
  assert.equal(r.prontoParaPreparacao, false);
  assert.ok(r.errosEstruturais.includes("PREVISAO_REVISADA_SEM_DESTINO"));
  assert.equal(r.resumo.ignorados, 1);
  assert.equal(r.itens[1].classificacao, ignorado);
});

test("5.2A.1 O - só vacinação admite ausência de previsões", async () => {
  const args = await preparar([dose()], existente);
  delete args[2].previsoes;
  const r = avaliar(args);
  assert.deepEqual(classes(r), [apto]);
  assert.equal(r.prontoParaPreparacao, true);
  assert.deepEqual(r.errosEstruturais, []);
});

test("5.2A.1 P - só cadastro com mapa vazio", async () => {
  const r = avaliar(await preparar([animal()]));
  assert.deepEqual(classes(r), [apto]);
  assert.equal(r.prontoParaPreparacao, true);
  assert.deepEqual(r.errosEstruturais, []);
});

test("5.2A.1 Q - sem vínculo a conferência devolve lista vazia", async () => {
  const args = await preparar([peso()]);
  assert.deepEqual(args[1].resultado.previsoesPeso, []);
  const r = avaliar(args);
  assert.deepEqual(r.errosEstruturais, []);
  assert.deepEqual(classes(r), [bloqueado]);
  assert.equal(r.resumo.bloqueados, 1);
  assert.equal(r.prontoParaPreparacao, false);
});

test("5.2A.1 R - todos ignorados não geram efeito ou erro de previsão", async () => {
  const r = avaliar(await preparar([{ ...peso(), ignorado: true }]));
  assert.deepEqual(r.errosEstruturais, []);
  assert.equal(r.resumo.ativos, 0);
  assert.equal(r.prontoParaPreparacao, false);
  assert.deepEqual(r.itens[0].efeitos, []);
});

test("5.2A.1 S - formatos inválidos mesmo sem grupo de pesagem", async () => {
  for (const alterar of [
    (o, c) => { c.previsoes = {}; }, (o, c) => { c.previsoes = null; },
    o => { o.previsoesPeso = {}; }, o => { o.previsoesPeso = null; },
    o => { o.previsoesPeso = []; o.escopoPrevisao = "OUTRO"; },
    o => { o.escopoPrevisao = "REQUISICAO_ATUAL"; },
  ]) {
    const args = await preparar([dose()], existente);
    alterar(args[1].resultado, args[2]);
    const r = avaliar(args);
    assert.equal(r.prontoParaPreparacao, false);
    assert.ok(r.errosEstruturais.length);
  }
});

test("5.2A.1 S - escopo, ausência, repetição e troca de destino", async () => {
  for (const alterar of [
    o => { delete o.escopoPrevisao; }, o => { o.escopoPrevisao = "OUTRO"; },
    o => { o.previsoesPeso = []; }, o => { o.previsoesPeso.push(o.previsoesPeso[0]); },
    o => { o.previsoesPeso[0].animalId = 88; }, o => { o.previsoesPeso[0].idLocalCadastro = "7"; },
    (o, c) => { c.previsoes.delete(7); }, (o, c) => { c.previsoes = []; },
    (o, c) => { c.previsoes.get(7).animalId = 8; },
    (o, c) => { c.previsoes = new Map([["7", c.previsoes.get(7)]]); },
  ]) {
    const args = await preparar([peso()], existente);
    alterar(args[1].resultado, args[2]);
    const r = avaliar(args);
    assert.equal(r.prontoParaPreparacao, false);
    assert.notEqual(classes(r)[0], apto);
    assert.deepEqual(r.itens[0].efeitos, []);
    assert.ok(r.itens[0].motivos.length);
  }
});

test("5.2A.1 T - ID oficial 7 e temporário '7' são independentes e imutáveis", async () => {
  const args = await preparar([peso(), animal("7", {}, "12"), peso("q", {}, "12")], existente);
  assert.equal(avaliar(args).prontoParaPreparacao, true);
  args[2].revisados.get("p").impedimentos.push("CAMPO_AMBIGUO");
  for (const p of [args[1].resultado.previsoesPeso[0], args[2].previsoes.get(7)]) p.pesoPrevisto = 450;
  const antes = structuredClone(args);
  const r = avaliar(args);
  assert.deepEqual(avaliar(args), r);
  assert.deepEqual(args, antes);
  verificarIncompativel(r);
  motivo(r.itens[0], "CAMPO_AMBIGUO");
  assert.deepEqual(classes(r), [insuficiente, apto, apto]);
  assert.equal(r.resumo.aptos.pesagem, 1);
  assert.equal(r.itens[2].efeitos[0].pesoPrevisto, 350);
});

test("5.2A.1 - avisos de impacto retirados das duas evidências", async () => {
  for (const base of [existente, posterior]) {
    const args = await preparar([peso()], base);
    args[1].resultado.previsoesPeso[0].avisos = [];
    args[2].previsoes.get(7).avisos = [];
    verificarIncompativel(avaliar(args));
  }
});

test("5.2A.1 - peso atual não pode contradizer o cadastro equivalente", async () => {
  const args = await preparar([animal("a", { peso: 300 }), peso()], existente);
  assert.deepEqual(classes(avaliar(args)), [ref, apto]);
  for (const p of [args[1].resultado.previsoesPeso[0], args[2].previsoes.get(7)]) p.pesoAtual = 290;
  const r = avaliar(args);
  verificarIncompativel(r, 1);
  assert.equal(r.resumo.referencias, 1);
});

test("5.2A.1 - determinantes esparsos e histórico com destino estranho", async () => {
  const args = await preparar([peso()], existente);
  args[2].previsoes.get(7).determinantes = new Array(1);
  assert.equal(avaliar(args).prontoParaPreparacao, false);
  const retroativa = await preparar([peso()], posterior);
  for (const p of [retroativa[1].resultado.previsoesPeso[0], retroativa[2].previsoes.get(7)]) {
    p.ultimaPesagem.animalId = 9;
  }
  verificarIncompativel(avaliar(retroativa));
});
