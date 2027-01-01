import assert from "node:assert/strict";
import { test } from "node:test";
import { interpretarTexto } from "../src/utils/importacao/interpretarTexto.js";
import { projetar, prepararLotes, validarResposta, consolidar, exigeRevisao, limiteBytes, mensagemFalha } from "../src/utils/importacao/conferencia.js";
import { filtrarItens, mensagensConferencia, situacaoItem } from "../src/utils/importacao/apresentacao.js";

const animais = n => interpretarTexto(["Brinco;Nome;Espécie;Sexo",
  ...Array.from({ length: n }, (_, i) => String(i).padStart(5, "0") + ";Animal " + i + ";Bovino;F")].join("\n"));
const novo = ({ idLocal, tipo }) => ({ idLocal, tipo, codigo: "BRINCO_NAO_ENCONTRADO",
  cadastro: { codigo: "NOVO_CANDIDATO", pendencias: [], comparacoes: [] } });
const evento = (tipo, idLocal, detalhe) => ({
  tipo, idLocal, codigo: "ANIMAL_ENCONTRADO", animal: { id: 8, numero_brinco: "0012", nome: "Lua" },
  vinculo: { codigo: "ANIMAL_EXISTENTE" },
  [tipo]: { codigo: "VALIDA", pendencias: [], avisos: [], ...detalhe },
});

test("projeção usa listas permitidas, omite autoridade e preserva a interpretação", () => {
  const itens = interpretarTexto("Brinco;Nome;Espécie;Sexo;Raça;Peso;Nascimento\n0012;Lua;Bovino;F;Nelore;345,5;15/12/2022").itens;
  Object.assign(itens[0].campos, { animal_id: 1, usuario_id: 2, perfil: "admin", propriedade_id: 1, vacina_id: 2 });
  const copia = structuredClone(itens);
  assert.deepEqual(projetar(itens[0]), { idLocal: "2-animal", tipo: "animal", numero_brinco: "0012",
    dados: { nome: "Lua", especie: "Bovino", sexo: "F", raca: "Nelore", peso: 345.5, data_nascimento: "2022-12-15" } });
  assert.deepEqual(itens, copia);
  assert.equal(projetar(interpretarTexto("texto desconhecido").itens[0]), null);
  const p = interpretarTexto("Pesagens\nBrinco;Peso;Data;Tipo;Método;Observação\n01;x;31/02/2024;Rotina;Balança;Sul").itens[0];
  assert.deepEqual(projetar(p).dados, { tipo_pesagem: "ROTINA", metodo: "BALANCA", observacao: "Sul" });
  assert.equal(p.pendencias.length, 2);
});

test("incertezas de estrutura, brinco, produto e aplicação permanecem independentes", () => {
  const item = interpretarTexto("Brinco: 00I2 | Vacina: A").itens[0];
  const v = projetar(item);
  assert.equal(v.incerto, true);
  assert.equal(v.aplicacaoIncerta, true);
  assert.equal(v.vacinaIncerta, undefined);
  assert.deepEqual(v.dados, { vacina: "A" });
  for (const codigo of ["CABECALHO_AMBIGUO", "ESTRUTURA_AMBIGUA"]) {
    const incerto = projetar({ ...item, pendencias: [{ codigo }] });
    assert.equal(incerto.incerto, true);
    assert.equal(incerto.vacinaIncerta, true);
  }
  const ambigua = projetar({ ...item, pendencias: [{ codigo: "CAMPO_AMBIGUO", campo: "vacina" }] });
  assert.equal(ambigua.vacinaIncerta, true);
  assert.equal(ambigua.incerto, undefined);
  const produto = projetar({ ...item, campos: { vacina: "A", fabricante: "Lab", vacina_id: 1 } });
  assert.deepEqual(produto.dados, { vacina: "A", fabricante: "Lab" });
});

test("1, 200, 201 e 4.999 registros respeitam ambos os limites sem perdas", () => {
  for (const n of [1, 200, 201, 4999]) {
    const { lotes, falhas } = prepararLotes(animais(n).itens);
    assert.equal(falhas.size, 0);
    assert.equal(lotes.length, Math.ceil(n / 200));
    assert.equal(new Set(lotes.flat().map(i => i.idLocal)).size, n);
    for (const itens of lotes) {
      assert.ok(itens.length <= 200);
      assert.ok(Buffer.byteLength(JSON.stringify({ itens })) <= limiteBytes);
    }
  }
});

test("UTF-8, aspas, barras e quebras são medidos no corpo serializado", () => {
  const { itens } = animais(120);
  for (const i of itens) i.campos.nome = 'áç😀"\\\n'.repeat(100);
  const { lotes } = prepararLotes(itens);
  assert.ok(lotes.length > 1);
  assert.equal(lotes.flat().length, 120);
  for (const itens of lotes) assert.ok(Buffer.byteLength(JSON.stringify({ itens })) <= limiteBytes);
  assert.ok(Buffer.byteLength(JSON.stringify({ itens: [...lotes[0], lotes[1][0]] })) > limiteBytes);
});

test("agrupa eventos distantes antes do cadastro, respeita caixa e zeros, separa ausentes", () => {
  const { itens } = animais(202);
  const p = interpretarTexto("Pesagens\nBrinco;Peso;Data;Tipo\n00201;350;10/10/2025;Rotina").itens[0];
  const { lotes } = prepararLotes([p, ...itens]);
  assert.deepEqual(lotes[0].slice(0, 2).map(i => i.tipo), ["pesagem", "animal"]);
  assert.equal(lotes[0][1].numero_brinco, "00201");
  const referencias = ["0012", "12", "ABC-012", "abc-012"];
  itens.forEach((i, indice) => { i.referenciaAnimal = referencias[indice] ?? null; });
  assert.deepEqual(prepararLotes(itens).lotes[0].slice(0, 4).map(i => i.numero_brinco), referencias);
  itens.forEach(i => { i.referenciaAnimal = null; });
  assert.deepEqual(prepararLotes(itens).lotes.map(l => l.length), [200, 2]);
});

test("grupo excessivo em quantidade ou bytes fica inteiro na revisão e os outros seguem", () => {
  for (const n of [201, 50]) {
    const local = animais(n + 1);
    for (const i of local.itens.slice(0, n)) {
      i.referenciaAnimal = "A";
      if (n === 50) i.campos.nome = "Á".repeat(1200);
    }
    const { lotes, falhas } = prepararLotes(local.itens);
    assert.equal(falhas.size, n);
    assert.equal(lotes.flat().length, 1);
    const resposta = validarResposta(lotes[0], { itens: lotes[0].map(novo) });
    const previa = consolidar(local, [resposta], falhas);
    assert.equal(previa.resumo.revisar, n);
    assert.equal(previa.resumo.novos, 1);
    assert.equal(previa.itens.length, n + 1);
  }
});

test("consolida por idLocal, rejeita omissões, repetição, troca de tipo e resultados inesperados", () => {
  const local = animais(2);
  const lote = prepararLotes(local.itens).lotes[0];
  const [a, b] = lote.map(novo);
  for (const itens of [[], [a], [a, a], [a, null], [a, { ...b, idLocal: undefined }],
    [a, { ...b, tipo: "pesagem" }], [a, { ...b, idLocal: "extra" }], [a, { ...b, cadastro: null }]]) {
    assert.equal(validarResposta(lote, { itens }), null);
  }
  const original = structuredClone(local);
  const saida = consolidar(local, [validarResposta(lote, { itens: [b, a] })], new Map());
  assert.deepEqual(saida.itens.map(i => i.conferencia), [a, b]);
  assert.deepEqual(local, original);
  assert.equal(saida.itens[0].camposOriginais, local.itens[0].camposOriginais);
});

test("repetições e pendências locais impedem novo confirmado mesmo com retorno favorável", () => {
  const local = interpretarTexto("Brinco;Nome;Espécie;Sexo\n001;Lua;Bovino;F\n001;Sol;Bovino;M");
  const lote = prepararLotes(local.itens).lotes[0];
  const previa = consolidar(local, [validarResposta(lote, { itens: lote.map(novo) })], new Map());
  assert.equal(previa.resumo.novos, 0);
  assert.equal(previa.resumo.revisar, 2);
  assert.equal(filtrarItens(previa.itens, "revisar", "").length, 2);
  assert.ok(previa.itens.every(i => i.avisos.length && i.pendencias.length));
});

test("animal existente com divergência, catálogo ambíguo e duplicidade histórica contam uma vez por item", () => {
  const local = interpretarTexto("Brinco;Nome;Espécie;Sexo\n0012;Sol;Bovino;F\nVacinações\nBrinco;Vacina;Aplicação\n0012;A;12/01/2026\n0012;B;12/01/2026");
  const lote = prepararLotes(local.itens).lotes[0];
  const a = evento("vacinacao", lote[1].idLocal, { codigo: "PENDENTE", aplicacao: "INFORMADA",
    vacina: { codigo: "VACINA_AMBIGUA", opcoes: [{ id: 1, nome: "A", fabricante: "Norte" },
      { id: 2, nome: "A", fabricante: "Sul" }], haMais: false },
    pendencias: [{ codigo: "VACINA_AMBIGUA", mensagem: "Várias opções." }] });
  const b = evento("vacinacao", lote[2].idLocal, { codigo: "REVISAR", aplicacao: "INFORMADA",
    vacina: { codigo: "IDENTIFICADA", id: 3, nome: "B" }, avisos: [{ codigo: "POSSIVEL_DUPLICIDADE_HISTORICA" }] });
  const cadastro = { ...novo(lote[0]), codigo: a.codigo, animal: a.animal, cadastro: { codigo: "EXISTENTE", pendencias: [],
    comparacoes: [{ campo: "nome", codigo: "DIVERGENTE", atual: "Lua", informado: "Sol" }] } };
  const previa = consolidar(local, [validarResposta(lote, { itens: [b, a, cadastro] })], new Map());
  assert.equal(previa.resumo.existentes, 1);
  assert.equal(previa.resumo.revisar, 3);
  assert.equal(previa.resumo.porTipo.vacinacao, 2);
  assert.equal(situacaoItem(previa.itens[0])[1], "Dados divergentes");
  assert.equal(filtrarItens(previa.itens, "revisar", "historico").length, 1);
});

test("previsão indeterminada preserva empate sem peso inventado e recusa referências incompletas", () => {
  const local = interpretarTexto("Pesagens\nBrinco;Peso;Data;Tipo\n0012;350;15/12/2026;Rotina\n0012;400;15/12/2026;Rotina");
  const lote = prepararLotes(local.itens).lotes[0];
  const p = { animalId: 8, codigo: "INDETERMINADA", pesoPrevisto: null, pesoAtual: 300, consideradas: lote.map(i => i.idLocal),
    revisar: [], avisos: ["DESEMPATE_POR_ID_FUTURO", "SUBSTITUICAO_PESO_MANUAL"] };
  const resposta = { itens: lote.map(i => evento("pesagem", i.idLocal)), escopoPrevisao: "REQUISICAO_ATUAL", previsoesPeso: [p] };
  const previa = consolidar(local, [validarResposta(lote, resposta)], new Map());
  assert.equal(previa.resumo.existentes, 1);
  assert.equal(previa.resumo.revisar, 2);
  assert.ok(previa.itens.every(i => i.previsao === p && i.previsao.pesoPrevisto === null));
  assert.equal(validarResposta(lote, { ...resposta, previsoesPeso: [] }), null);
  assert.equal(validarResposta(lote, { ...resposta, previsoesPeso: [{ ...p, animalId: 9 }] }), null);
});

test("evento sem animal e falhas de rede exigem revisão sem expor detalhes internos", () => {
  const r = { codigo: "BRINCO_NAO_ENCONTRADO", vinculo: { codigo: "SEM_CADASTRO_NO_LOTE" },
    pesagem: { codigo: "VINCULO_PENDENTE", pendencias: [], avisos: [] } };
  const item = { conferencia: r, tipo: "pesagem", pendencias: [], avisos: [] };
  assert.equal(exigeRevisao(item), true);
  assert.match(mensagensConferencia(item)[0], /não identificado/);
  for (const status of [400, 401, 403, 404, 413, 500, 503]) {
    assert.doesNotMatch(mensagemFalha({ response: { status, data: "SQL" } }), /SQL/);
  }
  assert.match(mensagemFalha({ code: "ECONNABORTED" }), /demorou/);
  assert.match(mensagemFalha({}), /conexão/);
});

function duasVacinas() {
  const local = interpretarTexto("Brinco;Vacina;Aplicação\n0012;Vacina A;15/12/2026\n0012;Vacina B;16/12/2026");
  const lote = local.itens.map(projetar);
  const itens = lote.map((item, i) => evento("vacinacao", item.idLocal, {
    aplicacao: "INFORMADA", vacina: { codigo: "IDENTIFICADA", id: i + 1, nome: item.dados.vacina, fabricante: "Lab" },
  }));
  for (const r of itens) r.animal.id = 3;
  assert.ok(validarResposta(lote, { itens }));
  return { local, lote, itens };
}

test("A · rejeita troca de produtos que preserva os IDs locais", () => {
  const { lote, itens } = duasVacinas();
  itens[0].vacinacao.vacina = itens[1].vacinacao.vacina;
  assert.equal(validarResposta(lote, { itens }), null);
});

test("A · comparação exata após trim da entrada, fabricante opcional e opções coerentes", () => {
  const { lote, itens } = duasVacinas();
  lote[0].dados.vacina = "  Vacina A\t";
  assert.ok(validarResposta(lote, { itens }));
  lote[0].dados.fabricante = " Lab ";
  assert.ok(validarResposta(lote, { itens }));
  for (const fabricante of ["lab", "Láb", null, "Outro"]) {
    itens[0].vacinacao.vacina.fabricante = fabricante;
    assert.equal(validarResposta(lote, { itens }), null);
  }
  itens[0].vacinacao.vacina.fabricante = "Lab";
  for (const nome of ["vacina A", "Vacína A", "Vacina  A", "Vacina B"]) {
    itens[0].vacinacao.vacina.nome = nome;
    assert.equal(validarResposta(lote, { itens }), null);
  }
  const opcoes = [{ id: 1, nome: "Vacina A", fabricante: "Lab" }, { id: 4, nome: "Vacina A", fabricante: "Lab" }];
  itens[0].vacinacao = { codigo: "PENDENTE", aplicacao: "INFORMADA", avisos: [],
    pendencias: [{ codigo: "VACINA_AMBIGUA" }], vacina: { codigo: "VACINA_AMBIGUA", opcoes, haMais: false } };
  assert.ok(validarResposta(lote, { itens }));
  opcoes[1].nome = "Outra";
  assert.equal(validarResposta(lote, { itens }), null);
  opcoes[1].nome = "Vacina A";
  opcoes[1].fabricante = "Outro";
  assert.equal(validarResposta(lote, { itens }), null);
});

test("B · mesmo brinco não pode identificar os animais 3 e 8", () => {
  const { lote, itens } = duasVacinas();
  itens[1].animal.id = 8;
  assert.equal(validarResposta(lote, { itens }), null);
});

test("B · identidade inversa, ausência e incerteza respeitam o brinco textual", () => {
  for (const [a, b] of [["0012", "12"], ["ABC-012", "abc-012"]]) {
    const { lote, itens } = duasVacinas();
    lote[0].numero_brinco = itens[0].animal.numero_brinco = a;
    lote[1].numero_brinco = itens[1].animal.numero_brinco = b;
    assert.equal(validarResposta(lote, { itens }), null);
    itens[1].animal.id = 8;
    assert.ok(validarResposta(lote, { itens }));
  }
  const { lote, itens } = duasVacinas();
  delete itens[1].animal;
  itens[1].codigo = "BRINCO_NAO_ENCONTRADO";
  itens[1].vinculo = { codigo: "SEM_CADASTRO_NO_LOTE" };
  itens[1].vacinacao.codigo = "PENDENTE";
  assert.equal(validarResposta(lote, { itens }), null);
  itens[1].codigo = "BRINCO_INCERTO";
  itens[1].vinculo = { codigo: "PENDENTE_IDENTIFICACAO" };
  lote[1].incerto = true;
  assert.ok(validarResposta(lote, { itens }));
});

test("B · vínculo temporário só aponta para o cadastro novo do próprio brinco", () => {
  const { lote, itens } = duasVacinas();
  const animal = { idLocal: "4-animal", tipo: "animal", numero_brinco: "0012", dados: { nome: "Lua", especie: "Bovino", sexo: "F" } };
  lote.push(animal);
  const cadastro = novo(animal);
  cadastro.cadastro.referenciaTemporaria = animal.idLocal;
  itens.push(cadastro);
  for (const r of itens.slice(0, 2)) r.vinculo = { codigo: "TEMPORARIO", idLocalCadastro: animal.idLocal };
  assert.equal(validarResposta(lote, { itens }), null);
  for (const r of itens.slice(0, 2)) {
    r.codigo = "BRINCO_NAO_ENCONTRADO";
    delete r.animal;
  }
  assert.ok(validarResposta(lote, { itens }));
  animal.numero_brinco = "12";
  assert.equal(validarResposta(lote, { itens }), null);
  animal.numero_brinco = "0012";
  cadastro.cadastro.codigo = "CADASTRO_INVALIDO";
  assert.equal(validarResposta(lote, { itens }), null);
  cadastro.cadastro.codigo = "NOVO_CANDIDATO";
  cadastro.cadastro.referenciaTemporaria = "inexistente";
  assert.equal(validarResposta(lote, { itens }), null);
});

test("C · vacina identificada sem ID não pode ser conferida", () => {
  const { lote, itens } = duasVacinas();
  delete itens[0].vacinacao.vacina.id;
  assert.equal(validarResposta(lote, { itens }), null);
});

test("C · IDs de animais, produtos e opções devem ser números inteiros positivos de 32 bits", () => {
  for (const alvo of ["animal", "produto", "opcao"]) {
    const { lote, itens } = duasVacinas();
    const v = itens[0].vacinacao;
    const opcao = { id: 7, nome: "Vacina A", fabricante: "Sul" };
    if (alvo === "opcao") {
      v.codigo = "PENDENTE";
      v.pendencias.push({ codigo: "VACINA_AMBIGUA" });
      v.vacina = { codigo: "VACINA_AMBIGUA", opcoes: [opcao, { id: 8, nome: "Vacina A", fabricante: "Norte" }], haMais: false };
    }
    const alterar = id => {
      if (alvo === "animal") itens.forEach(i => { i.animal.id = id; });
      else if (alvo === "produto") v.vacina.id = id;
      else opcao.id = id;
    };
    alterar(2147483647);
    assert.ok(validarResposta(lote, { itens }));
    for (const id of [undefined, null, "", " ", "3", "x", 0, -1, 1.5, 2147483648, true, {}, []]) {
      alterar(id);
      assert.equal(validarResposta(lote, { itens }), null, alvo + " " + String(id));
    }
  }
});

test("D · cadastro estranho em vacinação não chega à consolidação", () => {
  const { local, lote, itens } = duasVacinas();
  itens[0].cadastro = {};
  const resultado = validarResposta(lote, { itens });
  if (resultado) consolidar(local, [resultado], new Map());
  assert.equal(resultado, null);
});

test("D · combinações de modalidades, problemas, referências e comparações inválidas", () => {
  for (const alterar of [
    r => { r.pesagem = {}; },
    r => { r.vacinacao.avisos = [null]; },
    r => { r.vacinacao.pendencias = {}; },
    r => { r.vacinacao.pendencias = [{ codigo: "CAMPO_INVALIDO", campo: {} }]; },
    r => { r.vacinacao.avisos = [{ codigo: "DIVERGENCIA_LOTE", mensagem: {} }]; },
    r => { r.vacinacao.avisos = [{ codigo: "POSSIVEL_DUPLICIDADE_HISTORICA", divergencias: "observacao" }]; },
    r => { r.vacinacao.avisos = [{ codigo: "REPETICAO_TEXTUAL", idLocalRelacionado: "ausente" }]; },
    r => { r.vacinacao.avisos = [{ codigo: "REPETICAO_TEXTUAL", idLocalRelacionado: r.idLocal }]; },
    r => { r.vacinacao.avisos = [{ codigo: "POSSIVEL_DUPLICIDADE_LOTE" }]; },
    r => { r.vinculo.codigo = "DESCONHECIDO"; },
    r => { r.vacinacao.vacina.fabricante = {}; },
    r => { r.animal.nome = {}; },
  ]) {
    const { lote, itens } = duasVacinas();
    alterar(itens[0]);
    assert.equal(validarResposta(lote, { itens }), null, String(alterar));
  }
  const [animal] = animais(1).itens.map(projetar);
  const a = { ...novo(animal), codigo: "ANIMAL_ENCONTRADO", animal: { id: 1, nome: "Lua", numero_brinco: animal.numero_brinco } };
  a.cadastro.codigo = "EXISTENTE";
  assert.ok(validarResposta([animal], { itens: [a] }));
  assert.equal(validarResposta([animal], { itens: [{ ...a, cadastro: { ...a.cadastro, avisos: {} } }] }), null);
  for (const chave of ["pesagem", "vacinacao", "vinculo"]) {
    assert.equal(validarResposta([animal], { itens: [{ ...a, [chave]: {} }] }), null);
  }
  for (const c of [null, {}, { codigo: "DIVERGENTE", campo: "nome", atual: {}, informado: "Lua" },
    { codigo: "DIVERGENTE", campo: "nome" }, { codigo: "EQUIVALENTE", campo: "inexistente" }]) {
    a.cadastro.comparacoes = [c];
    assert.equal(validarResposta([animal], { itens: [a] }), null);
  }
});

test("D · pesagem rejeita detalhes de outro tipo e previsão com conteúdo inválido", () => {
  const lote = [{ idLocal: "p", tipo: "pesagem", numero_brinco: "0012", dados: {} }];
  const r = evento("pesagem", "p");
  const p = { animalId: 8, codigo: "PREVISTA", pesoAtual: 300, pesoPrevisto: 400, consideradas: ["p"],
    revisar: [], determinantes: ["p"], avisos: [] };
  const validar = (registro, previsao) => validarResposta(lote, { itens: [registro], escopoPrevisao: "REQUISICAO_ATUAL", previsoesPeso: [previsao] });
  assert.ok(validar(r, p));
  for (const chave of ["cadastro", "vacinacao"]) assert.equal(validar({ ...r, [chave]: {} }, p), null);
  for (const extra of [{ avisos: [{}] }, { determinantes: ["ausente"] }, { ultimaPesagem: { data_pesagem: {} } },
    { pesoAtual: {} }, { idLocalCadastro: "outro" }]) assert.equal(validar(r, { ...p, ...extra }), null);
});

function grupoEmBytes(total, quantidade = 200) {
  const itens = animais(quantidade).itens;
  itens.forEach(i => { i.referenciaAnimal = "0012"; i.campos.nome = 'Á"\\'; });
  const medir = () => Buffer.byteLength(JSON.stringify({ itens: itens.map(projetar) }));
  const resto = total - medir();
  itens.forEach((i, n) => { i.campos.nome += "x".repeat(Math.floor(resto / quantidade) + Number(n < resto % quantidade)); });
  assert.equal(medir(), total);
  return itens;
}

for (const tamanho of [91999, 92000, 92001]) {
  test("E · grupo de 200 registros com " + tamanho + " bytes exatos", () => {
    const { lotes, falhas } = prepararLotes(grupoEmBytes(tamanho));
    assert.deepEqual(lotes.map(l => l.length), tamanho > 92000 ? [] : [200]);
    assert.equal(falhas.size, tamanho > 92000 ? 200 : 0);
    if (lotes.length) assert.equal(Buffer.byteLength(JSON.stringify({ itens: lotes[0] })), tamanho);
  });
}

test("E · separadores entre grupos e transição de lote por bytes ou quantidade", () => {
  for (const tamanho of [92000, 92001]) {
    const itens = grupoEmBytes(tamanho);
    itens[199].referenciaAnimal = "0013";
    const { lotes } = prepararLotes(itens);
    assert.deepEqual(lotes.map(l => l.length), tamanho === 92000 ? [200] : [199, 1]);
    for (const lote of lotes) assert.ok(Buffer.byteLength(JSON.stringify({ itens: lote })) <= limiteBytes);
  }
  const outros = animais(2).itens;
  outros.forEach((i, n) => { i.idLocal = "outro-" + n; });
  const misto = [outros[0], ...grupoEmBytes(92000), outros[1]];
  assert.deepEqual(prepararLotes(misto).lotes.map(l => l.length), [1, 200, 1]);
});
