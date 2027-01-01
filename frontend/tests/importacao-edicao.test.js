import test from "node:test";
import assert from "node:assert/strict";
import { interpretarTexto } from "../src/utils/importacao/interpretarTexto.js";
import { projetar, prepararLotes } from "../src/utils/importacao/conferencia.js";
import { aplicarEdicao, criarRascunho, previaLocal, restaurarOriginal, valoresEdicao } from "../src/utils/importacao/rascunho.js";
import { conferirRascunho } from "../src/services/conferenciaImportacao.js";
import { filtrarItens, situacaoItem } from "../src/utils/importacao/apresentacao.js";

const animal = "Brinco;Nome;Espécie;Sexo\n0012;Lua;Bovino;F";
const repetido = animal + "\n0012;Lua;Bovino;F";
const pesagem = "Pesagens\nBrinco;Peso;Data;Tipo;Método\n0012;abc;31/02/2026;Rotina;Balança";
const criar = (texto = animal) => criarRascunho(interpretarTexto(texto));
const item = (r, i = 0) => r.local.itens[i];
const tem = (registro, codigo) => [...registro.avisos, ...registro.pendencias].some(p => p.codigo === codigo);
function editar(r, campos, i = 0) {
  const resultado = aplicarEdicao(r, item(r, i).idLocal, campos);
  assert.deepEqual(resultado.erros, {});
  return resultado.rascunho;
}

test("A · nome corrigido preserva campos, linha e texto originais", () => {
  const r = criar();
  const antes = structuredClone(r.original);
  const novo = editar(r, { nome: "Luna" });
  assert.equal(item(novo).campos.nome, "Luna");
  assert.equal(item(novo).editado, true);
  assert.deepEqual(novo.original, antes);
  for (const campo of ["textoOriginal", "camposOriginais", "origem", "tipo", "idLocal"]) {
    assert.deepEqual(item(novo)[campo], antes.itens[0][campo]);
  }
});

test("B · zeros à esquerda e correção explícita da identificação", () => {
  const r = editar(criar(), { numero_brinco: "00I2" });
  assert.equal(projetar(item(r)).incerto, true);
  assert.equal(item(r).referenciaAnimal, "00I2");
  const novo = editar(r, { numero_brinco: "00012" });
  assert.equal(projetar(item(novo)).numero_brinco, "00012");
  assert.equal(projetar(item(novo)).incerto, undefined);
});

test("C · apenas espaços externos são removidos do brinco", () => {
  assert.equal(item(editar(criar(), { numero_brinco: "  a-01 B  " })).referenciaAnimal, "a-01 B");
  const r = criar();
  const invalido = aplicarEdicao(r, item(r).idLocal, { numero_brinco: "a".repeat(51) });
  assert.ok(invalido.erros.numero_brinco);
  assert.equal(invalido.rascunho, r);
});

test("D · peso inválido visível, edição inválida rejeitada e 350,5 kg aceito", () => {
  const r = criar(pesagem);
  assert.equal(valoresEdicao(item(r)).peso_kg, "abc");
  const erro = aplicarEdicao(r, item(r).idLocal, { peso_kg: "35x", metodo: "FITA" });
  assert.ok(erro.erros.peso_kg);
  assert.equal(erro.rascunho, r);
  const novo = editar(r, { peso_kg: "350,5 kg" });
  assert.equal(item(novo).campos.peso_kg, 350.5);
  assert.equal(tem(item(novo), "PESO_INVALIDO"), false);
  assert.ok(tem(item(novo), "DATA_INVALIDA"));
  assert.equal(editar(novo, { peso_kg: "350.50" }), novo);
});

test("E · calendário inválido e correção sem deslocamento de dia", () => {
  const r = criar(pesagem);
  assert.equal(valoresEdicao(item(r)).data_pesagem, "31/02/2026");
  assert.ok(aplicarEdicao(r, item(r).idLocal, { data_pesagem: "29/02/2026" }).erros.data_pesagem);
  const novo = editar(r, { data_pesagem: "29/02/2024" });
  assert.equal(item(novo).campos.data_pesagem, "2024-02-29");
  assert.equal(tem(item(novo), "DATA_INVALIDA"), false);
  assert.ok(tem(item(novo), "PESO_INVALIDO"));
});

test("F · remover e preencher obrigatório atualiza Revisar", () => {
  const r = editar(criar(), { sexo: "" });
  assert.ok(tem(item(r), "CAMPO_AUSENTE"));
  assert.equal(previaLocal(r).resumo.revisar, 1);
  const novo = editar(r, { sexo: "M" });
  assert.equal(previaLocal(novo).resumo.revisar, 0);
  assert.equal(item(novo).campos.sexo, "M");
});

test("G · opcional mantém pendências não relacionadas e não deduz dados", () => {
  const r = criar("Brinco: 00I2 | Nome: Lua | Idade: 4 anos");
  const novo = editar(r, { raca: "Nelore" });
  assert.deepEqual(item(novo).pendencias, item(r).pendencias);
  assert.ok(tem(item(novo), "IDADE_INFORMADA"));
  assert.equal(item(novo).campos.data_nascimento, undefined);
  assert.equal(item(novo).campos.sexo, undefined);
});

test("H · uma correção pode gerar pesagens equivalentes", () => {
  const r = criar("Brinco;Peso;Data;Tipo\n0012;360;15/12/2026;Rotina\n0012;350;15/12/2026;Rotina");
  assert.equal(r.local.resumo.comAvisos, 0);
  assert.ok(editar(r, { peso_kg: "350" }).local.itens.every(i => tem(i, "POSSIVEL_DUPLICIDADE")));
});

test("I · linhas idênticas na origem podem deixar de ser duplicadas", () => {
  const r = criar(repetido);
  assert.ok(r.local.itens.every(i => tem(i, "LINHA_REPETIDA")));
  const novo = editar(r, { numero_brinco: "0013" });
  assert.equal(novo.local.resumo.comAvisos, 0);
  assert.equal(previaLocal(novo).resumo.revisar, 0);
});

test("J · criação e resolução de conflito entre cadastros", () => {
  const r = editar(criar(repetido), { nome: "Luna" });
  assert.ok(r.local.itens.every(i => tem(i, "CADASTRO_CONFLITANTE")));
  const novo = editar(r, { nome: "Luna" }, 1);
  assert.ok(novo.local.itens.every(i => !tem(i, "CADASTRO_CONFLITANTE") && tem(i, "MESMO_BRINCO")));
});

test("K · mudar o brinco recalcula os dois grupos sem levar os eventos junto", () => {
  const r = criar(repetido + "\n0013;Sol;Bovino;M\nPesagens\nBrinco;Peso;Data;Tipo\n0012;360;15/12/2026;Rotina");
  const novo = editar(r, { numero_brinco: "0013" }, 1);
  assert.deepEqual(novo.local.itens.map(i => i.referenciaAnimal), ["0012", "0013", "0013", "0012"]);
  assert.deepEqual(novo.local.itens.map(i => tem(i, "MESMO_BRINCO")), [false, true, true, false]);
  assert.ok(previaLocal(novo).itens.every(i => !i.previsao && !i.conferencia && i.aguardandoConferencia));
});

test("L · dois registros da mesma linha têm edições independentes", () => {
  const r = criar("Brinco;Nome;Espécie;Sexo;Peso;Data da pesagem;Tipo\n0012;Lua;Bovino;F;350;15/12/2026;Rotina");
  const novo = editar(editar(r, { numero_brinco: "0013" }), { peso_kg: "355" }, 1);
  assert.deepEqual(novo.local.itens.map(i => i.idLocal), ["2-animal", "2-pesagem"]);
  assert.equal(item(novo, 1).referenciaAnimal, "0012");
  assert.equal(item(novo, 1).campos.peso_kg, 355);
  assert.equal(item(novo).campos.peso, undefined);
});

test("M · vacina e fabricante manuais atualizam a referência e a projeção", () => {
  const r = criar("Brinco;Vacina;Aplicação\n0012;Vacina A;15/12/2026");
  const novo = editar(r, { vacina: "Vacina B", fabricante: "Lab Norte" });
  assert.equal(item(novo).referenciaVacina, "Vacina B");
  assert.deepEqual(projetar(item(novo)).dados, { vacina: "Vacina B", fabricante: "Lab Norte", data_aplicacao: "2026-12-15" });
});

test("N · incertezas do brinco, produto e aplicação permanecem separadas", () => {
  const r = criar("Brinco: 00I2 | Vacina: A | Vacina: B");
  const novo = editar(r, { observacao: "Revisar" });
  const projecao = projetar(item(novo));
  assert.ok(projecao.incerto && projecao.vacinaIncerta && projecao.aplicacaoIncerta);
  assert.equal(projecao.dados.data_aplicacao, undefined);
  const corrigido = projetar(item(editar(novo, { vacina: "C", data_aplicacao: "2026-12-15" })));
  assert.ok(corrigido.incerto && corrigido.aplicacaoIncerta);
  assert.equal(corrigido.vacinaIncerta, undefined);
});

test("O · cancelar o formulário ou aplicar sem diferença mantém o rascunho", () => {
  const r = criar();
  const campos = valoresEdicao(item(r));
  campos.nome = "Descartar";
  assert.equal(item(r).campos.nome, "Lua");
  assert.equal(editar(r, { ...campos, nome: " Lua " }), r);
  assert.equal(r.edicoes.size, 0);
});

test("P · restauração afeta somente o idLocal escolhido", () => {
  const r = editar(editar(criar(repetido), { nome: "Luna" }), { numero_brinco: "0023" }, 1);
  const novo = restaurarOriginal(r, item(r).idLocal);
  assert.equal(item(novo).campos.nome, "Lua");
  assert.equal(item(novo, 1).referenciaAnimal, "0023");
  assert.equal(novo.edicoes.size, 1);
  assert.equal(restaurarOriginal(novo, item(r, 1).idLocal).local, r.original);
});

test("Q · edições sucessivas não acumulam avisos", () => {
  let r = criar(repetido);
  for (let i = 0; i < 10; i++) {
    r = editar(r, { raca: "Raça " + i });
    for (const registro of r.local.itens) assert.deepEqual(registro.avisos.map(a => a.codigo), ["MESMO_BRINCO"]);
  }
});

function simular(falhar = false) {
  const envios = [];
  const cliente = { async post(url, corpo) {
    assert.equal(url, "/propriedades/1/importacao/conferir");
    envios.push(corpo);
    if (falhar && envios.length === 1) throw new Error("Rede indisponível");
    return { data: { itens: corpo.itens.map(({ tipo, idLocal }) => ({
      idLocal, tipo, codigo: "BRINCO_NAO_ENCONTRADO", cadastro: {
        codigo: "NOVO_CANDIDATO", pendencias: [], comparacoes: [], referenciaTemporaria: idLocal,
      },
    })) } };
  } };
  return { envios, conferir: r => conferirRascunho(r, 1, new AbortController().signal, () => {}, cliente) };
}

test("R · nova conferência usa o rascunho editado", async () => {
  const api = simular();
  const r = editar(criar(), { nome: "Luna", numero_brinco: "0013" });
  const nova = await api.conferir(r);
  assert.equal(nova.concluidos, 1);
  assert.equal(api.envios[0].itens[0].dados.nome, "Luna");
  assert.equal(api.envios[0].itens[0].numero_brinco, "0013");
  assert.equal(nova.rascunho, r);
});

test("S · falha e nova tentativa mantêm as edições", async () => {
  const api = simular(true);
  const r = editar(criar(), { nome: "Luna" });
  const falha = await api.conferir(r);
  assert.equal(falha.falhas, 1);
  assert.equal(item(falha.rascunho).campos.nome, "Luna");
  const nova = await api.conferir(falha.rascunho);
  assert.equal(nova.falhas, 0);
  assert.deepEqual(api.envios[0], api.envios[1]);
});

test("T · projeção segura e limites de registros e bytes depois da edição", () => {
  const texto = ["Brinco;Nome;Espécie;Sexo", ...Array.from({ length: 401 }, (_, i) => i + ";Lua;Bovino;F")].join("\n");
  const r = editar(criar(texto), { nome: "Luna", animal_id: "1", idLocal: "novo", tipo: "pesagem", usuario_id: "1" });
  const { lotes, falhas } = prepararLotes(r.local.itens);
  assert.equal(falhas.size, 0);
  assert.deepEqual(lotes.map(l => l.length), [200, 200, 1]);
  assert.deepEqual(lotes[0][0], { idLocal: "2-animal", tipo: "animal", numero_brinco: "0",
    dados: { nome: "Luna", especie: "Bovino", sexo: "F" } });
  const longas = ["Brinco;Peso;Data;Tipo;Observação", ...Array.from({ length: 200 }, (_, i) =>
    i + ";300;15/12/2026;Rotina;" + "á".repeat(480))].join("\n");
  const ajuste = editar(criar(longas), { observacao: "é".repeat(500) });
  const grupos = prepararLotes(ajuste.local.itens).lotes;
  assert.ok(grupos.length > 1);
  assert.equal(grupos.flat().length, 200);
  for (const itens of grupos) assert.ok(Buffer.byteLength(JSON.stringify({ itens })) <= 92000);
});

const norte = { codigo: "IDENTIFICADA", id: 71, nome: "Vacina B", fabricante: "Lab Norte" };
const sul = { ...norte, id: 72, fabricante: "Lab Sul" };
const ambigua = { codigo: "VACINA_AMBIGUA", opcoes: [norte, sul] };

function fabricantes(...valores) {
  const r = criar(["Brinco;Vacina;Aplicação", ...valores.map(() => "0012;Vacina B;15/12/2026")].join("\n"));
  return valores.reduce((atual, fabricante, i) => editar(atual, { fabricante }, i), r);
}

async function catalogo(r, produtos, detalhes = []) {
  const cliente = { async post(_, { itens }) {
    return { data: { itens: itens.map(({ idLocal, tipo }, i) => ({
      idLocal, tipo, codigo: "ANIMAL_ENCONTRADO", animal: { id: 5, numero_brinco: "0012", nome: "Sol" },
      vinculo: { codigo: "ANIMAL_EXISTENTE" },
      vacinacao: { codigo: "VALIDA", aplicacao: "INFORMADA", vacina: produtos[i],
        pendencias: [], avisos: [], ...detalhes[i] },
    })).reverse() } };
  } };
  const previa = await conferirRascunho(r, 1, new AbortController().signal, () => {}, cliente);
  assert.equal(previa.falhas, 0);
  return previa;
}

function conferirLinhas(previa, referencias, revisar) {
  const avisos = previa.itens.map(i => i.avisos.filter(a => a.codigo === "POSSIVEL_DUPLICIDADE").map(a => a.linhaRelacionada));
  assert.deepEqual(avisos, referencias.map(l => l ? [l] : []));
  assert.equal(previa.resumo.revisar, revisar.length);
  assert.deepEqual(filtrarItens(previa.itens, "revisar", "").map(i => i.origem.linha), revisar);
}

const duplicada = linha => ({ codigo: "REVISAR", avisos: [
  { codigo: "POSSIVEL_DUPLICIDADE_LOTE", idLocalRelacionado: linha + "-vacinacao" },
] });

test("fabricantes A · IDs diferentes eliminam o falso positivo", async () => {
  const r = fabricantes("Lab Norte", "Lab Sul");
  const previa = await catalogo(r, [norte, sul]);
  conferirLinhas(previa, [null, null], []);
  assert.ok(previa.itens.every(i => situacaoItem(i)[1] === "Vacinação conferida"));
  const local = previaLocal(r);
  conferirLinhas(local, [null, null], []);
  assert.ok(local.itens.every(i => situacaoItem(i)[1] === "A conferir"));
});

test("fabricantes B · mesmo ID mantém os dois avisos oficiais e locais", async () => {
  const detalhes = [duplicada(3), duplicada(2)];
  const previa = await catalogo(fabricantes("Lab Sul", "Lab Sul"), [sul, sul], detalhes);
  conferirLinhas(previa, [3, 2], [2, 3]);
  assert.deepEqual(previa.itens.map(i => i.conferencia.vacinacao.avisos), detalhes.map(d => d.avisos));
});

test("fabricantes C · só o par Sul se referencia, mesmo com a resposta invertida", async () => {
  const r = fabricantes("Lab Norte", "Lab Sul", "Lab Sul");
  const previa = await catalogo(r, [norte, sul, sul], [{}, duplicada(4), duplicada(3)]);
  conferirLinhas(previa, [null, 4, 3], [3, 4]);
  assert.equal(previa.itens[0].avisos.length, 0);
  assert.ok(previa.itens.slice(1).every(i => i.avisos.every(a => a.linhaRelacionada !== 2)));
});

for (const [posicao, referencias, revisar] of [
  [0, [null, 4, 3], [3, 4]], [1, [4, null, 2], [2, 4]], [2, [3, 2, null], [2, 3]],
]) {
  test("fabricantes D · Norte na linha " + (posicao + 2), async () => {
    const produtos = [sul, sul, sul];
    produtos[posicao] = norte;
    const r = fabricantes(...produtos.map(p => p.fabricante));
    const previa = await catalogo(r, produtos, referencias.map(l => l ? duplicada(l) : {}));
    conferirLinhas(previa, referencias, revisar);
    conferirLinhas(previaLocal(r), referencias, revisar);
  });
}

test("fabricantes E · dado ausente admite ambiguidade ou confirmação do mesmo produto", async () => {
  const r = fabricantes("Lab Norte", "");
  conferirLinhas(previaLocal(r), [3, 2], [2, 3]);
  const incerta = await catalogo(r, [norte, ambigua], [{}, { codigo: "PENDENTE", pendencias: [{ codigo: "VACINA_AMBIGUA" }] }]);
  conferirLinhas(incerta, [3, 2], [2, 3]);
  const mesma = await catalogo(r, [norte, norte], [duplicada(3), duplicada(2)]);
  conferirLinhas(mesma, [3, 2], [2, 3]);
});

test("fabricantes F · fabricante incompatível mantém a pendência oficial", async () => {
  const problema = { codigo: "FABRICANTE_INCOMPATIVEL", campo: "fabricante" };
  const previa = await catalogo(fabricantes("Inexistente"), [problema], [{ codigo: "PENDENTE", pendencias: [problema] }]);
  conferirLinhas(previa, [null], [2]);
  assert.deepEqual(previa.itens[0].conferencia.vacinacao.pendencias, [problema]);
});

test("fabricantes G · identificar o produto não confirma a aplicação", async () => {
  const r = criar("Brinco: 0012 | Vacina: Vacina B");
  const novo = editar(r, { fabricante: "Lab Norte", data_aplicacao: "2026-12-15" });
  const previa = await catalogo(novo, [norte], [{ codigo: "PENDENTE", aplicacao: "INCERTA",
    pendencias: [{ codigo: "APLICACAO_INCERTA" }] }]);
  assert.ok(tem(previa.itens[0], "APLICACAO_INCERTA"));
  assert.equal(situacaoItem(previa.itens[0])[1], "Aplicação incerta");
  conferirLinhas(previa, [null], [1]);
});

test("fabricantes H · alternar, restaurar e reconferir sem acumular referências", async () => {
  let r = fabricantes("Lab Norte", "Lab Sul");
  for (let i = 0; i < 3; i++) {
    conferirLinhas(previaLocal(r), [null, null], []);
    r = editar(r, { fabricante: "Lab Sul" });
    conferirLinhas(previaLocal(r), [3, 2], [2, 3]);
    r = editar(r, { fabricante: "Lab Norte" });
  }
  r = restaurarOriginal(r, "2-vacinacao");
  conferirLinhas(previaLocal(r), [3, 2], [2, 3]);
  r = restaurarOriginal(r, "3-vacinacao");
  assert.equal(r.local, r.original);
  conferirLinhas(await catalogo(r, [ambigua, ambigua]), [3, 2], [2, 3]);
});

test("fabricantes I · histórico e datas inválidas continuam em revisão", async () => {
  const r = fabricantes("Lab Norte", "Lab Sul");
  const historico = { codigo: "POSSIVEL_DUPLICIDADE_HISTORICA", quantidade: 1 };
  const previa = await catalogo(r, [norte, sul], [{ codigo: "REVISAR", avisos: [historico] }]);
  conferirLinhas(previa, [null, null], [2]);
  assert.equal(situacaoItem(previa.itens[0])[1], "Possível duplicidade no histórico");
  const invalido = criar("Brinco;Vacina;Aplicação;Próxima dose\n0012;Vacina B;15/12/2026;31/02/2027\n0012;Vacina B;15/12/2026;");
  const corrigido = editar(editar(invalido, { fabricante: "Lab Norte" }), { fabricante: "Lab Sul" }, 1);
  const resultado = await catalogo(corrigido, [norte, sul]);
  conferirLinhas(resultado, [null, null], [2]);
  assert.ok(tem(resultado.itens[0], "DATA_INVALIDA"));
});

test("fabricantes J · falha de rede preserva o rascunho e a nova tentativa usa os dois fabricantes", async () => {
  const r = fabricantes("Lab Norte", "Lab Sul");
  const falha = await simular(true).conferir(r);
  assert.equal(falha.falhas, 2);
  assert.equal(falha.rascunho, r);
  assert.deepEqual(falha.itens.map(i => i.campos.fabricante), ["Lab Norte", "Lab Sul"]);
  conferirLinhas(await catalogo(falha.rascunho, [norte, sul]), [null, null], []);
});

test("fabricantes E · uma identidade pendente não une IDs diferentes num trio", async () => {
  const r = fabricantes("Lab Norte", "", "Lab Sul");
  const previa = await catalogo(r, [norte, ambigua, sul], [{}, { codigo: "PENDENTE", pendencias: [{ codigo: "VACINA_AMBIGUA" }] }]);
  conferirLinhas(previa, [3, 2, 3], [2, 3, 4]);
});

test("fabricantes A · a resposta oficial prevalece sobre a comparação provisória", async () => {
  const r = fabricantes("", "Lab Sul");
  const local = structuredClone(r.local);
  const previa = await catalogo(r, [norte, sul]);
  conferirLinhas(previa, [null, null], []);
  assert.equal(previa.resumo.comAvisos, 0);
  assert.ok(previa.itens.every(i => i.situacao === "interpretado"));
  assert.deepEqual(r.local, local);
  conferirLinhas(previaLocal(r), [3, 2], [2, 3]);
});
