import assert from "node:assert/strict";
import test from "node:test";
import { interpretarTexto } from "../src/utils/importacao/interpretarTexto.js";
import { aplicarEdicao, criarRascunho, escolherVacina, previaLocal, restaurarOriginal, selecionar } from "../src/utils/importacao/rascunho.js";
import { decidirAplicacao, distinguivel, itensParaConferencia } from "../src/utils/importacao/decisoesVacinacao.js";
import { acaoComparacao, acaoVacinacao, historico, registrosRelacionados } from "../src/utils/importacao/comparacao.js";
import { decidirIdentidade } from "../src/utils/importacao/identidade.js";
import { prepararLotes, projetar, exigeRevisao } from "../src/utils/importacao/conferencia.js";
import { temAlteracoes } from "../src/utils/importacao/selecao.js";
import { filtrarItens } from "../src/utils/importacao/apresentacao.js";
import { conferirRascunho } from "../src/services/conferenciaImportacao.js";

const texto = "Brinco;Vacina;Data\n0012;Vacina B;01/01/2026";
const informada = texto.replace(";Data", ";Aplicação");
const id = "2-vacinacao";
const norte = { id: 1, nome: "Vacina B", fabricante: "Lab Norte" };
const sul = { ...norte, id: 2, fabricante: "Lab Sul" };
const identificado = { ...norte, codigo: "IDENTIFICADA" };
const ambigua = { codigo: "VACINA_AMBIGUA", opcoes: [norte, sul], haMais: false };
const criar = (t = texto) => criarRascunho(interpretarTexto(t), 1);
const editar = (r, valores, alvo = id) => aplicarEdicao(r, alvo, valores).rascunho;
const ignorar = (r, alvo = id) => selecionar(r, [alvo], false);
const incluir = (r, alvo = id) => selecionar(r, [alvo], true);
const enviar = (r, post, signal = new AbortController().signal, propriedade = 1) =>
  conferirRascunho(r, propriedade, signal, () => {}, { post });
const projecao = r => projetar(itensParaConferencia(r).find(i => i.idLocal === id));
const confirmar = (p, alvo = id) => decidirAplicacao(p, alvo, true);
const vinculo = { codigo: "ANIMAL_EXISTENTE" };

// Respostas sintéticas. A decisão de consultar o histórico é testada com Express no executor integrado.
function resposta({ itens }, { produto = identificado, animalId = 12, novo = false, conflito = false,
  avisos = [], aplicacao, pendencias = [] } = {}) {
  const saida = itens.map(i => {
    const base = { tipo: i.tipo, idLocal: i.idLocal, ...(novo ? { codigo: "BRINCO_NAO_ENCONTRADO" } :
      { codigo: "ANIMAL_ENCONTRADO", animal: { id: animalId, nome: "Sol", numero_brinco: i.numero_brinco } }) };
    if (i.tipo === "animal") return { ...base, cadastro: { pendencias: [],
      comparacoes: conflito ? [{ campo: "nome", codigo: "DIVERGENTE", informado: "Estrela", atual: "Sol" }] : [],
      ...(novo ? { codigo: "NOVO_CANDIDATO", referenciaTemporaria: i.idLocal } : { codigo: "EXISTENTE" }) } };
    const vacina = typeof produto === "function" ? produto(i) : produto;
    const problemas = [...pendencias];
    if (i.aplicacaoIncerta) problemas.push({ codigo: "APLICACAO_INCERTA", campo: "data_aplicacao" });
    if (vacina.codigo !== "IDENTIFICADA") problemas.push({ codigo: vacina.codigo, campo: "vacina" });
    return { ...base, vinculo: conflito ? { codigo: "PENDENTE_AMBIGUIDADE" } :
      novo ? { codigo: "TEMPORARIO", idLocalCadastro: "2-animal" } : vinculo, vacinacao: {
        vacina, pendencias: problemas, avisos,
        codigo: problemas.length ? "PENDENTE" : avisos.length ? "REVISAR" : "VALIDA",
        aplicacao: aplicacao ?? (i.aplicacaoIncerta ? "INCERTA" : "INFORMADA"),
      } };
  });
  return { data: { itens: saida } };
}
async function conferir(r, opcoes) {
  const p = await enviar(r, (_, corpo) => resposta(corpo, opcoes));
  assert.equal(p.falhas, 0);
  return p;
}
const escolher = async (t = texto) => escolherVacina(await conferir(criar(t), { produto: ambigua }), id, norte.id);
const confirmada = async () => conferir(confirmar(await conferir(await escolher())));

test("resoluções A · fabricante escolhido usa só campos permitidos e exige ID compatível", async () => {
  const r = await escolher(informada);
  assert.deepEqual(projecao(r).dados, { vacina: "Vacina B", fabricante: "Lab Norte", data_aplicacao: "2026-01-01" });
  assert.ok(!JSON.stringify(projecao(r)).includes("vacina_id"));
  assert.equal(previaLocal(r).resumo.revisar, 1);
  const p = await conferir(r);
  assert.ok(p.itens[0].escolhaConfirmada);
  assert.equal(p.resumo.revisar, 0);
  assert.equal(escolherVacina(p, id, null).local, r.original);
  assert.equal(restaurarOriginal(r, id).escolhas.size, 0);
});
test("resoluções B · sem escolha ou com opção de fora do catálogo o rascunho fica intacto", async () => {
  const p = await conferir(criar(), { produto: ambigua });
  for (const opcao of [null, undefined, 999]) assert.equal(escolherVacina(p, id, opcao), p.rascunho);
  assert.equal(temAlteracoes(p.rascunho), false);
});
test("resoluções C · outro ID, nova ambiguidade ou perda do produto bloqueiam confirmação", async () => {
  for (const produto of [{ ...identificado, id: 99 }, { codigo: "VACINA_NAO_ENCONTRADA" },
    { ...ambigua, opcoes: [norte, { ...norte, id: 90 }] }]) {
    const p = await conferir(await escolher(informada), { produto });
    assert.equal(p.resumo.revisar, 1);
    assert.ok(p.itens[0].escolhaInvalidada);
    assert.ok((await conferir(p.rascunho)).itens[0].escolhaInvalidada);
  }
});
test("resoluções D · opções iguais e ausência de fabricante não permitem desambiguação", async () => {
  const opcoes = [norte, { ...norte, id: 5 }, { ...sul, fabricante: null }];
  const p = await conferir(criar(), { produto: { ...ambigua, opcoes } });
  for (const o of opcoes) {
    assert.equal(distinguivel(o, opcoes), false);
    assert.equal(escolherVacina(p, id, o.id), p.rascunho);
  }
});
test("resoluções E · catálogo parcial preserva haMais", async () => {
  const p = await conferir(criar(), { produto: { ...ambigua, haMais: true } });
  assert.equal(p.itens[0].conferencia.vacinacao.vacina.haMais, true);
  assert.equal(acaoVacinacao(p.itens[0]), "Escolher vacina");
});
test("resoluções F · produto ausente ou incompatível pode ser corrigido ou ignorado", async () => {
  for (const codigo of ["VACINA_NAO_ENCONTRADA", "FABRICANTE_INCOMPATIVEL", "VACINA_INCERTA"]) {
    const p = await conferir(criar(), { produto: { codigo } });
    assert.equal(acaoVacinacao(p.itens[0]), "Revisar vacinação");
    assert.equal(confirmar(p), p.rascunho);
    assert.equal(previaLocal(ignorar(p.rascunho)).resumo.revisar, 0);
    assert.equal(projecao(editar(p.rascunho, { fabricante: "Lab Norte" })).dados.fabricante, "Lab Norte");
  }
});
test("resoluções G · escolher e validar o produto preserva a dúvida de aplicação", async () => {
  const r = await escolher();
  assert.equal(projecao(r).aplicacaoIncerta, true);
  const p = await conferir(r);
  assert.ok(p.itens[0].escolhaConfirmada && exigeRevisao(p.itens[0]));
  assert.equal(p.rascunho.aplicacoes.size, 0);
});
test("resoluções H · bloqueia data inválida, ausente ou ambiguidade estrutural", async () => {
  for (const t of [texto.replace("01/01/2026", "31/02/2026"), texto.replace("01/01/2026", "")]) {
    const p = await conferir(criar(t));
    assert.equal(confirmar(p), p.rascunho);
  }
  const r = criar();
  r.local.itens[0].pendencias.push({ codigo: "CAMPO_AMBIGUO", campo: "data" });
  const p = await conferir(r);
  assert.equal(confirmar(p), p.rascunho);
  assert.equal(projecao(r).aplicacaoIncerta, true);
});
test("resoluções I · aplicação individual aguardando conferência, sem descarte silencioso", async () => {
  const r = confirmar(await conferir(criar()));
  assert.ok(temAlteracoes(r));
  assert.equal(projecao(r).aplicacaoIncerta, undefined);
  assert.ok(projetar(r.local.itens[0]).aplicacaoIncerta);
  assert.equal(previaLocal(r).resumo.revisar, 1);
  const p = await conferir(r);
  assert.equal(p.resumo.revisar, 0);
  assert.ok(p.itens[0].aplicacaoConfirmada);
  const incompatível = await conferir(r, { aplicacao: "INCERTA" });
  assert.equal(incompatível.rascunho.aplicacoes.size, 0);
  assert.equal(incompatível.resumo.revisar, 1);
});
test("resoluções J · desfazer restaura a dúvida sem perder o produto", async () => {
  const r = decidirAplicacao(await confirmada(), id, false);
  assert.equal(projecao(r).aplicacaoIncerta, true);
  assert.equal(r.escolhas.size, 1);
  assert.equal((await conferir(r)).resumo.revisar, 1);
});
test("resoluções K · troca de data, produto, fabricante, brinco ou destino invalida", async () => {
  const { rascunho: r } = await confirmada();
  for (const campos of [{ data_aplicacao: "2026-02-10" }, { vacina: "C" }, { fabricante: "Lab Sul" }, { numero_brinco: "012" }]) {
    const alterado = editar(r, campos);
    assert.equal(alterado.aplicacoes.size, 0);
    assert.ok(projecao(editar(alterado, { numero_brinco: "0012", fabricante: "Lab Norte", vacina: "Vacina B",
      data_aplicacao: "2026-01-01" })).aplicacaoIncerta);
  }
  for (const opcoes of [{ animalId: 19 }, { produto: { ...identificado, id: 55 } }]) {
    const p = await conferir(r, opcoes);
    assert.equal(p.rascunho.aplicacoes.size, 0);
    assert.ok(projecao(p.rascunho).aplicacaoIncerta);
  }
});
test("resoluções L · observação e próxima dose preservam a decisão, erro independente permanece", async () => {
  const r = editar((await confirmada()).rascunho, { observacao: "Dose", proxima_dose: "2025-12-31" });
  const p = await conferir(r, { pendencias: [{ codigo: "DOSE_ANTERIOR_APLICACAO", campo: "proxima_dose" }] });
  assert.ok(p.itens[0].aplicacaoConfirmada && p.itens[0].escolhaConfirmada);
  assert.equal(p.resumo.revisar, 1);
  assert.equal(escolherVacina(p, id, null).local.itens[0].campos.observacao, "Dose");
});
const repeticao = { codigo: "POSSIVEL_DUPLICIDADE_HISTORICA", quantidade: 1, divergencias: ["observacao"] };
test("resoluções M · histórico após confirmação continua em revisão", async () => {
  const p = await conferir(confirmar(await conferir(criar())), { avisos: [repeticao] });
  assert.equal(acaoComparacao(p.itens[0]), "Revisar histórico");
  assert.equal(historico(p.itens[0]).quantidade, 1);
  assert.ok(p.itens[0].aplicacaoConfirmada);
  assert.equal(p.resumo.revisar, 1);
});
const par = informada + "\n0012;Vacina B;01/01/2026";
const trio = par + "\n0012;Vacina B;01/01/2026";
test("resoluções N · ignorar um par e reincluir recalcula só os ativos", async () => {
  const p = await conferir(criar(par));
  assert.equal(p.resumo.revisar, 2);
  const r = ignorar(p.rascunho);
  assert.equal((await conferir(r)).resumo.revisar, 0);
  assert.equal((await conferir(incluir(r))).resumo.revisar, 2);
});
test("resoluções O · em um trio as duas linhas restantes continuam relacionadas", async () => {
  const p = await conferir(criar(trio));
  assert.equal(registrosRelacionados(p.itens[0], p.itens).length, 3);
  const q = await conferir(ignorar(p.rascunho));
  assert.equal(q.resumo.revisar, 2);
  assert.deepEqual(registrosRelacionados(q.itens[1], q.itens).map(i => i.origem.linha), [3, 4]);
});
test("resoluções P · fabricantes diferentes não se confundem", async () => {
  let r = editar(criar(trio), { fabricante: "Lab Norte" });
  for (const i of ["3-vacinacao", "4-vacinacao"]) r = editar(r, { fabricante: "Lab Sul" }, i);
  const p = await conferir(r, { produto: i => i.idLocal === id ? identificado : { ...sul, codigo: "IDENTIFICADA" } });
  assert.equal(p.resumo.revisar, 2);
  assert.equal(acaoComparacao(p.itens[0]), undefined);
  assert.deepEqual(registrosRelacionados(p.itens[1], p.itens).map(i => i.origem.linha), [3, 4]);
});
test("resoluções Q · pesagem repetida, correção para pesos divergentes e referência da previsão", async () => {
  const t = "Brinco;Peso;Data;Tipo;Método\n0012;345;01/01/2026;Rotina;Balança\n0012;345;01/01/2026;Rotina;Balança";
  const r = criar(t);
  const local = previaLocal(r);
  assert.equal(acaoComparacao(local.itens[0]), "Comparar registros");
  const outro = "3-pesagem";
  const corrigida = editar(r, { peso_kg: "375" }, outro);
  const p = await enviar(corrigida, (_, { itens }) => ({ data: {
    itens: itens.map(({ idLocal, tipo }) => ({ idLocal, tipo, codigo: "ANIMAL_ENCONTRADO",
      animal: { id: 12, nome: "Sol", numero_brinco: "0012" }, vinculo,
      pesagem: { codigo: "VALIDA", pendencias: [], avisos: [] } })),
    escopoPrevisao: "REQUISICAO_ATUAL", previsoesPeso: [{ animalId: 12, codigo: "INDETERMINADA",
      consideradas: ["2-pesagem", outro], determinantes: ["2-pesagem", outro], revisar: [],
      avisos: ["DESEMPATE_POR_ID_FUTURO"], pesoPrevisto: null }],
  } }));
  assert.equal(acaoComparacao(p.itens[0]), "Comparar registros");
  assert.equal(p.resumo.revisar, 2);
  assert.deepEqual(registrosRelacionados(p.itens[0], p.itens).map(i => i.campos.peso_kg), [345, 375]);
  const nova = previaLocal(ignorar(corrigida, "2-pesagem"));
  assert.equal(nova.itens[1].campos.peso_kg, 375);
  assert.ok(!nova.itens[1].previsao);
});
test("resoluções R · repetição textual sem brinco atravessa páginas e lotes", async () => {
  const linha = ";Vacina B;01/01/2026";
  const r = criar(["Brinco;Vacina;Aplicação", linha, ...Array.from({ length: 200 }, (_, i) => ";Outra " + i + ";01/01/2026"), linha].join("\n"));
  const lotes = [];
  const p = await enviar(r, (_, { itens }) => {
    lotes.push(itens);
    return { data: { itens: itens.map(({ idLocal, tipo }) => ({ idLocal, tipo, codigo: "BRINCO_AUSENTE",
      vinculo: { codigo: "PENDENTE_IDENTIFICACAO" }, vacinacao: { vacina: { codigo: "VACINA_NAO_ENCONTRADA" },
        codigo: "PENDENTE", aplicacao: "INFORMADA", pendencias: [], avisos: [] } })) } };
  });
  assert.equal(p.falhas, 0);
  assert.deepEqual(lotes.map(l => l.length), [200, 2]);
  assert.deepEqual(registrosRelacionados(p.itens[0], p.itens).map(i => i.origem.linha), [2, 203]);
  assert.equal(acaoComparacao(previaLocal(ignorar(r)).itens.at(-1)), undefined);
  // O contrato preserva grupos de um mesmo brinco mesmo se as linhas estiverem distantes.
  const identificado = criar(["Brinco;Vacina;Aplicação", "0012" + linha,
    ...Array.from({ length: 200 }, (_, i) => "A" + i + linha), "0012" + linha].join("\n"));
  const enviados = prepararLotes(identificado.local.itens).lotes;
  assert.deepEqual(enviados.map(l => l.filter(i => i.numero_brinco === "0012").length), [2, 0]);
});
test("resoluções S · reinclusão não reativa decisões antigas", async () => {
  const p = await conferir(incluir(ignorar((await confirmada()).rascunho)));
  assert.equal(p.rascunho.aplicacoes.size, 0);
  assert.ok(p.itens[0].escolhaInvalidada && !p.itens[0].podeConfirmarAplicacao);
  assert.equal(p.resumo.revisar, 1);
});
test("resoluções T · brincos 0012, 012 e 12 mantêm identidade textual", () => {
  const r = criar(informada + "\n012;Vacina B;01/01/2026\n12;Vacina B;01/01/2026");
  assert.deepEqual(r.local.itens.map(i => projetar(i).numero_brinco), ["0012", "012", "12"]);
  assert.ok(r.local.itens.every(i => !acaoComparacao(i)));
});
const comCadastro = "Brinco;Nome;Espécie;Sexo\n0012;Estrela;Bovino;F\n" + texto;
const evento = "4-vacinacao";
test("resoluções U · perder vínculo temporário invalida aplicação", async () => {
  const p = await conferir(criar(comCadastro), { novo: true });
  const r = confirmar(p, evento);
  assert.equal(r.aplicacoes.get(evento).animal, "2-animal");
  const nova = incluir(ignorar(r, "2-animal"), "2-animal");
  assert.equal(nova.aplicacoes.size, 0);
  assert.ok(projetar(itensParaConferencia(nova)[1]).aplicacaoIncerta);
});
test("resoluções V · rede, resposta incompleta e retorno tardio não confirmam", async () => {
  const r = confirmar(await conferir(await escolher()));
  for (const post of [async () => { throw new Error("offline"); }, () => ({ data: { itens: [] } })]) {
    const p = await enviar(r, post);
    assert.ok(p.falhas && !p.itens[0].aplicacaoConfirmada && p.itens[0].aplicacaoAConferir);
    assert.ok((await conferir(p.rascunho)).itens[0].aplicacaoConfirmada);
  }
  const controle = new AbortController();
  let responder;
  const atrasada = enviar(r, (_, corpo) => new Promise(resolve => { responder = () => resolve(resposta(corpo)); }), controle.signal);
  controle.abort();
  const nova = await conferir(editar(r, { data_aplicacao: "2026-05-11" }));
  responder();
  assert.equal(await atrasada, undefined);
  assert.ok(!nova.itens[0].aplicacaoConfirmada);
});
test("resoluções W · isolamento por propriedade, sessão e substituição do texto", async () => {
  const { rascunho: r } = await confirmada();
  assert.equal(await enviar(r, assert.fail, undefined, 2), null);
  const nova = criar();
  assert.equal(temAlteracoes(nova), false);
  const outra = { ...r, sessao: nova.sessao };
  assert.ok(projecao(outra).aplicacaoIncerta);
  assert.equal((await conferir(outra)).rascunho.aplicacoes.size, 0);
});
test("resoluções X · 5.000 linhas mistas, duplicidades, ambiguidades e decisões", async t => {
  const linhas = [...texto.split("\n"), "0012;Vacina B;01/01/2026", "Brinco;Nome;Espécie;Sexo",
    ...Array.from({ length: 4996 }, (_, i) => "A" + i + ";Lua;Bovino;F")];
  assert.equal(linhas.length, 5000);
  const inicio = performance.now();
  const r = criar(linhas.join("\n"));
  let chamadas = 0;
  const consultar = rascunho => enviar(rascunho, (_, corpo) => {
    chamadas++;
    assert.ok(corpo.itens.length <= 200 && Buffer.byteLength(JSON.stringify(corpo)) <= 92000);
    const retorno = resposta({ itens: corpo.itens.filter(i => i.tipo === "vacinacao") },
      { produto: i => i.dados.fabricante ? identificado : ambigua });
    for (const { tipo, idLocal } of corpo.itens) if (tipo === "animal") {
      retorno.data.itens.push({ tipo, idLocal, codigo: "BRINCO_NAO_ENCONTRADO",
        cadastro: { codigo: "NOVO_CANDIDATO", referenciaTemporaria: idLocal, comparacoes: [], pendencias: [] } });
    }
    return retorno;
  });
  const p = await consultar(r);
  assert.equal(p.resumo.revisar, 2);
  assert.equal(p.lotes, 25);
  const antes = performance.now();
  assert.equal(registrosRelacionados(p.itens[0], p.itens).length, 2);
  const aberto = performance.now();
  const q = await consultar(escolherVacina(p, id, norte.id));
  const a = await consultar(confirmar(q));
  assert.ok(a.itens[0].aplicacaoConfirmada && a.resumo.revisar === 2);
  const desfeita = await consultar(decidirAplicacao(a, id, false));
  assert.equal(desfeita.resumo.revisar, 2);
  assert.equal(desfeita.rascunho.aplicacoes.size, 0);
  assert.equal(chamadas, 100);
  t.diagnostic(JSON.stringify({ chamadas, compararMs: Math.round(aberto - antes), totalMs: Math.round(performance.now() - inicio) }));
});
test("resoluções · identidade, produto, aplicação e histórico são independentes", async () => {
  const p = await conferir(criar(comCadastro), { conflito: true, produto: ambigua });
  const r = escolherVacina(p, evento, norte.id);
  const q = await conferir(ignorar(r, "2-animal"));
  assert.ok(q.itens[1].identidadePendente && q.itens[1].escolhaConfirmada);
  assert.equal(confirmar(q, evento), q.rascunho);
  const aceita = decidirIdentidade(q, evento, [evento], true);
  assert.equal(aceita.resumo.revisar, 1);
  const final = await conferir(confirmar(aceita, evento), { avisos: [repeticao] });
  assert.ok(final.itens[1].aplicacaoConfirmada && final.itens[1].identidadeConfirmada);
  assert.equal(final.resumo.revisar, 1);
  const desfeita = decidirIdentidade(final, evento, [evento], false);
  assert.equal(desfeita.rascunho.aplicacoes.size, 0);
  assert.ok(desfeita.itens[1].identidadePendente && !desfeita.itens[1].aplicacaoConfirmada);
  assert.equal(desfeita.rascunho.escolhas.size, 1);
});

test("resoluções V · falha em outro lote suspende sem apagar uma aplicação compatível", async () => {
  const complemento = Array.from({ length: 200 }, (_, i) => "A" + i + ";Lua;Bovino;F");
  const r = criar([texto, "Brinco;Nome;Espécie;Sexo", ...complemento].join("\n"));
  function responder(corpo, produto) {
    const retorno = resposta({ itens: corpo.itens.filter(i => i.tipo === "vacinacao") }, { produto });
    for (const { tipo, idLocal } of corpo.itens) if (tipo === "animal") {
      retorno.data.itens.push({ tipo, idLocal, codigo: "BRINCO_NAO_ENCONTRADO",
        cadastro: { codigo: "NOVO_CANDIDATO", referenciaTemporaria: idLocal, comparacoes: [], pendencias: [] } });
    }
    return retorno;
  }
  const inicio = await enviar(r, (_, corpo) => responder(corpo, ambigua));
  const escolhida = await enviar(escolherVacina(inicio, id, 1), (_, corpo) => responder(corpo, identificado));
  const parcial = await enviar(confirmar(escolhida), (_, corpo) => corpo.itens.length < 200 ?
    { data: {} } : responder(corpo, identificado));
  assert.equal(parcial.falhas, 1);
  assert.ok(!parcial.itens[0].aplicacaoConfirmada);
  assert.equal(parcial.rascunho.aplicacoes.size, 1);
  const completa = await enviar(parcial.rascunho, (_, corpo) => responder(corpo, identificado));
  assert.ok(completa.itens[0].aplicacaoConfirmada);
});

// 4.3B.3.1 — verificar o conjunto exato em ordem de origem, não apenas seu tamanho.
const modelos = {
  vacinacao: ["Brinco;Vacina;Aplicação", "0030;Vacina A;01/01/2026"],
  pesagem: ["Brinco;Peso;Data;Tipo;Método", "0030;350;01/01/2026;Rotina;Balança"],
};
const modalidades = Object.keys(modelos);
function grupo(tipo, quantidade, linha = modelos[tipo][1]) {
  return criar([modelos[tipo][0], ...Array(quantidade).fill(linha)].join("\n"));
}

const idsDoGrupo = (origem, itens) => registrosRelacionados(origem, itens).map(i => i.idLocal);
function verificarGrupo(itens, indices, aberturas = indices) {
  for (const indice of aberturas) {
    const esperados = [indice, ...indices.filter(i => i !== indice)].map(i => itens[i].idLocal);
    assert.deepEqual(idsDoGrupo(itens[indice], itens), esperados, "Abertura por " + itens[indice].idLocal);
  }
}

for (const [letra, tipo] of [["A", "vacinacao"], ["B", "pesagem"]]) {
  test("grupos " + letra + " · trio de " + tipo + " por todas as ocorrências", t => {
    const { itens } = grupo(tipo, 3).local;
    const aberturas = itens.map(i => idsDoGrupo(i, itens));
    t.diagnostic(JSON.stringify({ tipo, aberturas }));
    assert.deepEqual(aberturas, [[2, 3, 4], [3, 2, 4], [4, 2, 3]].map(linhas => linhas.map(l => l + "-" + tipo)));
  });
  for (const n of [4, 6, 21, 50]) {
    test("grupos C · " + tipo + " com " + n + " ocorrências", () => {
      const { itens } = grupo(tipo, n).local;
      verificarGrupo(itens, itens.map((_, i) => i));
    });
  }
  test("grupos D · ignorar primeira, intermediária ou última de " + tipo, () => {
    const r = grupo(tipo, 6);
    for (const indice of [0, 2, 5]) {
      const { itens } = ignorar(r, r.local.itens[indice].idLocal).local;
      verificarGrupo(itens, [0, 1, 2, 3, 4, 5].filter(i => i !== indice));
    }
  });
  test("grupos E · reincluir sem repetir " + tipo, () => {
    const r = grupo(tipo, 6);
    for (const indice of [0, 2, 5]) {
      const alvo = r.local.itens[indice].idLocal;
      verificarGrupo(incluir(ignorar(r, alvo), alvo).local.itens, [0, 1, 2, 3, 4, 5]);
    }
  });
  test("grupos F · editar e restaurar " + tipo, () => {
    const r = grupo(tipo, 4);
    const alvo = r.local.itens[1].idLocal;
    const mudou = editar(r, tipo === "pesagem" ? { peso_kg: "418" } : { vacina: "Outra" }, alvo);
    verificarGrupo(mudou.local.itens, [0, 2, 3]);
    verificarGrupo(mudou.local.itens, [1]);
    verificarGrupo(restaurarOriginal(mudou, alvo).local.itens, [0, 1, 2, 3]);
  });
}

async function porFabricante(ordem) {
  let r = criar(["Brinco;Vacina;Aplicação", ...ordem.map(() => "0012;Vacina B;01/01/2026")].join("\n"));
  for (const [i, o] of ordem.entries()) {
    if (o) r = editar(r, { fabricante: o.fabricante }, r.local.itens[i].idLocal);
  }
  const p = await conferir(r, { produto: i => {
    const produto = ordem[parseInt(i.idLocal, 10) - 2];
    return produto ? { ...produto, codigo: "IDENTIFICADA" } : ambigua;
  } });
  return [r.local.itens, p.itens];
}

test("grupos G · Norte, desconhecido e Sul em todas as permutações", async () => {
  for (const [a, b] of [[norte, sul], [sul, norte]]) {
    for (const ordem of [[null, a, b], [a, null, b], [a, b, null]]) {
      for (const itens of await porFabricante(ordem)) {
        for (const [i, o] of ordem.entries()) {
          const aceitos = [0, 1, 2].filter(j => !o || !ordem[j] || ordem[j] === o);
          verificarGrupo(itens, aceitos, [i]);
        }
      }
    }
  }
});

test("grupos H · dois trios oficiais e uma ocorrência ambígua", async () => {
  for (const itens of await porFabricante([norte, sul, norte, null, sul, norte, sul])) {
    verificarGrupo(itens, [0, 2, 3, 5], [0, 2, 5]);
    verificarGrupo(itens, [1, 3, 4, 6], [1, 4, 6]);
    verificarGrupo(itens, [0, 1, 2, 3, 4, 5, 6], [3]);
  }
});

test("grupos I · ausência de tipo ou método não une valores incompatíveis", () => {
  for (const campos of [["Rotina;Balança", "Rotina;", "Rotina;Fita"], ["Rotina;Balança", ";Balança", "Desmama;Balança"]]) {
    const [a, vazio, b] = campos;
    const { itens } = criar([modelos.pesagem[0], ...[a, b, vazio, a, b].map(c => "0030;350;01/01/2026;" + c)].join("\n")).local;
    verificarGrupo(itens, [0, 2, 3], [0, 3]);
    verificarGrupo(itens, [1, 2, 4], [1, 4]);
    verificarGrupo(itens, [0, 1, 2, 3, 4], [2]);
  }
});

test("grupos J · separar brincos, datas e valores mesmo com avisos simultâneos", () => {
  for (const tipo of modalidades) {
    const [cabecalho, linha] = modelos[tipo];
    const diferentes = ["0012", "012", "12"].map(b => linha.replace("0030", b));
    diferentes.push(diferentes[0].replace("01/01", "02/01"), diferentes[0].replace(/350|Vacina A/, tipo === "pesagem" ? "400" : "Outra"));
    const { itens } = criar([cabecalho, ...diferentes, ...diferentes].join("\n")).local;
    for (let i = 0; i < 5; i++) verificarGrupo(itens, [i, i + 5]);
  }
});

test("grupos K · linha mista preserva modalidade e idLocal", () => {
  const { itens } = criar(["Brinco;Peso;Data da pesagem;Tipo de pesagem;Método;Vacina;Aplicação",
    ...Array(3).fill("0030;350;01/01/2026;Rotina;Balança;Vacina A;01/01/2026")].join("\n")).local;
  assert.equal(itens.length, 6);
  verificarGrupo(itens, [0, 2, 4]);
  verificarGrupo(itens, [1, 3, 5]);
});

test("grupos L · linhas 2, 202 e 402 sem brinco em três lotes", async () => {
  const r = criar([modelos.vacinacao[0], ...Array.from({ length: 401 }, (_, i) =>
    ";" + (i % 200 ? "Vacina " + i : "Vacina A") + ";01/01/2026")].join("\n"));
  const lotes = [];
  const p = await enviar(r, (_, { itens }) => {
    lotes.push(itens.length);
    return { data: { itens: itens.map(({ idLocal, tipo }) => ({ idLocal, tipo, codigo: "BRINCO_AUSENTE",
      vinculo: { codigo: "PENDENTE_IDENTIFICACAO" }, vacinacao: { vacina: { codigo: "VACINA_NAO_ENCONTRADA" },
        codigo: "PENDENTE", aplicacao: "INFORMADA", pendencias: [], avisos: [] } })) } };
  });
  assert.deepEqual(lotes, [200, 200, 1]);
  assert.equal(p.falhas, 0);
  assert.ok(p.itens.every(i => !i.referenciaAnimal && !i.conferencia.animal));
  verificarGrupo(p.itens, [0, 200, 400]);
  assert.deepEqual(p.itens.filter(acaoComparacao).map(i => i.idLocal), ["2-vacinacao", "202-vacinacao", "402-vacinacao"]);
  assert.deepEqual(p.itens.filter(acaoComparacao).map(referencias), [[202], [2], [2]]);
});

test("grupos O · histórico, pendências e escolha explícita permanecem intactos", async () => {
  let r = criar([texto, "0012;Vacina B;01/01/2026", "0012;Vacina B;01/01/2026"].join("\n"));
  for (const i of r.local.itens) {
    const p = await conferir(r, { produto: j => j.dados.fabricante ? identificado : ambigua });
    r = escolherVacina(p, i.idLocal, norte.id);
    r = confirmar(await conferir(r, { produto: j => j.dados.fabricante ? identificado : ambigua }), i.idLocal);
  }
  const p = await conferir(r, { avisos: [repeticao], pendencias: [{ codigo: "CAMPO_INVALIDO", campo: "observacao" }] });
  const antes = structuredClone(p.itens);
  verificarGrupo(p.itens, [0, 1, 2]);
  assert.deepEqual(p.itens, antes);
  assert.equal(p.resumo.revisar, 3);
  assert.ok(p.itens.every(i => historico(i) && i.aplicacaoConfirmada && i.escolhaConfirmada));
});

test("grupos P · custo por abertura e referências compactas até 5.000 linhas físicas", t => {
  for (const tipo of modalidades) {
    for (const n of [999, 2499, 4999]) {
      const { itens } = grupo(tipo, n).local;
      assert.equal(itens.length, n);
      const avisos = itens.reduce((s, i) => s + i.avisos.length, 0);
      assert.ok(avisos <= 2 * n);
      let acessos = 0;
      const lista = new Proxy(itens, { get(alvo, chave) {
        if (typeof chave === "string" && /^\d+$/.test(chave)) acessos++;
        return alvo[chave];
      } });
      const ultimo = itens.at(-1);
      const resultado = registrosRelacionados(ultimo, lista);
      assert.ok(acessos <= n * 2);
      const tempos = [];
      for (let i = 0; i < 9; i++) {
        const inicio = performance.now();
        registrosRelacionados(ultimo, itens);
        tempos.push(performance.now() - inicio);
      }
      const medianaMs = +tempos.sort((a, b) => a - b)[4].toFixed(3);
      t.diagnostic(JSON.stringify({ tipo, linhas: n + 1, avisos, acessos, exibidos: resultado.length, medianaMs }));
      assert.equal(resultado.length, n);
      assert.equal(resultado[0], ultimo);
      for (let i = 1; i < n; i++) assert.equal(resultado[i], itens[i - 1]);
    }
  }
});

// Simular as referências compactas oficiais sem alterar os serviços nem o agrupamento local.
async function conferirRepetidos(r, tipo) {
  const p = await enviar(r, (_, { itens }) => {
    const iguais = itens.filter(i => tipo === "pesagem" ? i.dados.peso_kg === 350 : i.dados.vacina === "Vacina A");
    const saida = itens.map(i => {
      const outro = iguais[0] === i ? iguais[1] : iguais[0];
      const duplicada = tipo === "pesagem" ? i.dados.peso_kg === 350 : i.dados.vacina === "Vacina A";
      const avisos = duplicada && outro ? [{ codigo: "POSSIVEL_DUPLICIDADE_LOTE", idLocalRelacionado: outro.idLocal }] : [];
      const detalhe = { codigo: avisos.length ? "REVISAR" : "VALIDA", avisos, pendencias: [] };
      return { tipo, idLocal: i.idLocal, codigo: "ANIMAL_ENCONTRADO", vinculo,
        animal: { id: 30, nome: "Lua", numero_brinco: "0030" },
        ...(tipo === "pesagem" ? { pesagem: detalhe } : { vacinacao: { ...detalhe, aplicacao: "INFORMADA",
          vacina: { codigo: "IDENTIFICADA", nome: i.dados.vacina, id: duplicada ? 1 : 2 } } }) };
    });
    const consideradas = itens.filter(i => i.dados.peso_kg === 418).map(i => i.idLocal);
    return { data: { itens: saida.reverse(), escopoPrevisao: "REQUISICAO_ATUAL", previsoesPeso: tipo !== "pesagem" ? [] :
      [{ animalId: 30, codigo: consideradas.length ? "CONDICIONADA" : "INDETERMINADA", consideradas,
        pesoPrevisto: consideradas.length ? 418 : null, revisar: iguais.map(i => i.idLocal), avisos: ["ITENS_EXCLUIDOS_DA_PREVISAO"] }] } };
  });
  assert.equal(p.falhas, 0);
  return p;
}

for (const tipo of modalidades) {
  test("grupos Q · " + tipo + " local, conferida, editada, ignorada e reincluída", async () => {
    const r = grupo(tipo, 6);
    const alvo = r.local.itens[1].idLocal;
    const corrigido = editar(r, tipo === "pesagem" ? { peso_kg: "418" } : { vacina: "Outra" }, alvo);
    const excluido = ignorar(corrigido, r.local.itens[3].idLocal);
    const reincluido = incluir(excluido, r.local.itens[3].idLocal);
    for (const [estado, indices] of [[r, [0, 1, 2, 3, 4, 5]], [corrigido, [0, 2, 3, 4, 5]],
      [excluido, [0, 2, 4, 5]], [reincluido, [0, 2, 3, 4, 5]], [restaurarOriginal(reincluido, alvo), [0, 1, 2, 3, 4, 5]]]) {
      const p = await conferirRepetidos(estado, tipo);
      const antes = structuredClone(p.itens);
      verificarGrupo(estado.local.itens, indices);
      verificarGrupo(p.itens, indices);
      assert.deepEqual(p.itens, antes);
    }
  });
}

test("grupos I · método e tipo ausentes não propagam o desempate de outras pesagens", () => {
  const { itens } = criar([modelos.pesagem[0], ...["Rotina;Balança", "Desmama;Balança", "Rotina;Fita", ";"]
    .map(c => "0030;350;01/01/2026;" + c)].join("\n")).local;
  for (const i of [0, 1, 2]) verificarGrupo(itens, [i, 3], [i]);
  verificarGrupo(itens, [0, 1, 2, 3], [3]);
  const previsao = { avisos: ["DESEMPATE_POR_ID_FUTURO"], determinantes: ["2-pesagem", "3-pesagem"] };
  const comPrevisao = itens.map(i => ({ ...i, previsao }));
  verificarGrupo(comPrevisao, [0, 1, 3], [0, 1]);
  verificarGrupo(comPrevisao, [2, 3], [2]);
});

test("grupos I · texto igual sob cabeçalhos diferentes não supera método incompatível", () => {
  const linha = "0030;350;01/01/2026;Rotina;Fita;Balança";
  const { itens } = criar(["Brinco;Peso;Data;Tipo;Método;Observação", linha, linha,
    "Brinco;Peso;Data;Tipo;Observação;Método", linha, linha].join("\n")).local;
  assert.deepEqual(itens.map(i => i.campos.metodo), ["FITA", "FITA", "BALANCA", "BALANCA"]);
  verificarGrupo(itens, [0, 1]);
  verificarGrupo(itens, [2, 3]);
});

test("grupos H · IDs oficiais diferentes com o mesmo nome e fabricante", async () => {
  const p = await conferir(criar(trio), { produto: i => ({ ...identificado, id: i.idLocal === id ? 1 : 2 }) });
  verificarGrupo(p.itens, [0]);
  verificarGrupo(p.itens, [1, 2]);
  assert.equal(acaoComparacao(p.itens[0]), undefined);
  assert.deepEqual(p.itens.map(referencias), [[], [4], [3]]);
});

test("grupos L · mesmo texto sem brinco com edições diferentes mantém os grupos separados", () => {
  let r = grupo("vacinacao", 6, ";Vacina A;01/01/2026");
  for (const i of [1, 3, 5]) r = editar(r, { observacao: "Outra origem" }, r.local.itens[i].idLocal);
  verificarGrupo(r.local.itens, [0, 2, 4]);
  verificarGrupo(r.local.itens, [1, 3, 5]);
});

const cabecalhoMisto = "Brinco;Peso;Data da pesagem;Tipo de pesagem;Método;Vacina;Aplicação";
const semBrinco = ";350;01/01/2026;Rotina;Balança;Vacina A;01/01/2026";
const semData = "0030;350;01/01/2026;Rotina;Balança;Vacina A;";
const misturar = (linha, n = 3) => [cabecalhoMisto, ...Array(n).fill(linha)].join("\n");
const metodosTrocados = (n = 1) => {
  const linhas = Array(n).fill("0030;350;01/01/2026;Rotina;Fita;Balança");
  return ["Brinco;Peso;Data;Tipo;Método;Observação", ...linhas,
    "Brinco;Peso;Data;Tipo;Observação;Método", ...linhas].join("\n");
};

const referencias = i => i.avisos.filter(a => a.codigo === "LINHA_REPETIDA").map(a => a.linhaRelacionada);
function conferirRevisao(p, ids) {
  assert.equal(p.resumo.revisar, ids.length);
  assert.deepEqual(p.itens.filter(exigeRevisao).map(i => i.idLocal), ids);
  assert.deepEqual(filtrarItens(p.itens, "revisar", "").map(i => i.idLocal), ids);
}

function verificarMista(p, fora, editado) {
  const ids = [2, 3, 4].flatMap(n => [n + "-pesagem", n + "-vacinacao"]);
  assert.deepEqual(p.itens.map(i => i.idLocal), ids);
  conferirRevisao(p, ids.filter(id => id !== fora));
  assert.equal(p.resumo.ignorados, fora ? 1 : 0);
  assert.equal(p.resumo.comAvisos, fora || editado ? 5 : 6);
  for (const item of p.itens) {
    const grupo = ids.filter(id => id.endsWith(item.tipo) && id !== fora && id !== editado);
    const outros = grupo.filter(id => id !== item.idLocal);
    const compara = grupo.includes(item.idLocal);
    assert.equal(acaoComparacao(item), compara ? "Comparar registros" : undefined, item.idLocal);
    assert.deepEqual(referencias(item), compara ? [Number(outros[0].split("-")[0])] : []);
    assert.deepEqual(idsDoGrupo(item, p.itens), item.idLocal === fora ? [] :
      [item.idLocal, ...(compara ? outros : [])]);
  }
}

for (const [caso, linha] of [["A", semBrinco], ["B", semData]]) {
  test("linhas repetidas " + caso + " · seis ocorrências e duas modalidades", () => {
    const p = previaLocal(criar(misturar(linha)));
    verificarMista(p);
    for (const item of p.itens) {
      if (linha === semBrinco) assert.equal(item.referenciaAnimal, null);
      if (linha === semBrinco || item.tipo === "vacinacao") {
        assert.ok(item.pendencias.some(a => a.campo === (linha === semBrinco ? "numero_brinco" : "data_aplicacao")));
      }
    }
  });
}

for (const [letra, tipo] of [["C", "pesagem"], ["D", "vacinacao"]]) {
  test("linhas repetidas " + letra + "/E/O · alternar só uma " + tipo, () => {
    let r = criar(misturar(semBrinco));
    for (const n of [3, 2, 4, 3]) {
      const alvo = n + "-" + tipo;
      r = ignorar(r, alvo);
      verificarMista(previaLocal(r), alvo);
      r = incluir(r, alvo);
      verificarMista(previaLocal(r));
    }
  });
}

async function conferirMetodos(r, comHistorico = false) {
  const p = await enviar(r, (_, { itens }) => ({ data: {
    itens: itens.map(({ tipo, idLocal }) => ({ tipo, idLocal, codigo: "ANIMAL_ENCONTRADO", vinculo,
      animal: { id: 30, nome: "Lua", numero_brinco: "0030" },
      pesagem: { codigo: "VALIDA", pendencias: [], avisos: comHistorico && idLocal === "2-pesagem" ? [repeticao] : [] } })),
    escopoPrevisao: "REQUISICAO_ATUAL", previsoesPeso: [{ animalId: 30, codigo: "PREVISTA", pesoPrevisto: 350,
      consideradas: itens.map(i => i.idLocal), revisar: [], avisos: [] }],
  } }));
  assert.equal(p.falhas, 0);
  return p;
}

test("linhas repetidas F/O · dois métodos válidos sem comparação vazia", async () => {
  const r = criar(metodosTrocados());
  const alterado = editar(r, { observacao: "Outra" }, "2-pesagem");
  for (const p of [previaLocal(r), previaLocal(alterado), await conferirMetodos(r)]) {
    assert.deepEqual(p.itens.map(i => i.campos.metodo), ["FITA", "BALANCA"]);
    assert.equal(p.resumo.comAvisos, 0);
    conferirRevisao(p, []);
    for (const i of p.itens) {
      assert.equal(acaoComparacao(i), undefined);
      assert.deepEqual(i.avisos, []);
    }
  }
});

test("linhas repetidas G · cada par aponta somente para o mesmo método", () => {
  const { itens } = criar(metodosTrocados(2)).local;
  assert.deepEqual(itens.map(referencias), [[3], [2], [6], [5]]);
  verificarGrupo(itens, [0, 1]);
  verificarGrupo(itens, [2, 3]);
});

for (const [campo, a, b, linha, esperado] of [
  ["numero_brinco", "Brinco;Observação;Vacina;Aplicação", "Observação;Brinco;Vacina;Aplicação",
    "0012;012;Vacina A;01/01/2026", ["0012", "012"]],
  ["data_aplicacao", "Brinco;Vacina;Aplicação;Próxima dose", "Brinco;Vacina;Próxima dose;Aplicação",
    "0030;Vacina A;01/01/2026;02/02/2026", ["2026-01-01", "2026-02-02"]],
  ["vacina", "Brinco;Vacina;Observação;Aplicação", "Brinco;Observação;Vacina;Aplicação",
    "0030;Vacina A;Vacina B;01/01/2026", ["Vacina A", "Vacina B"]],
]) {
  test("linhas repetidas H · troca de " + campo, () => {
    const r = criar([a, linha, b, linha].join("\n"));
    for (const estado of [r, editar(r, { observacao: "Corrigida" }, "4-vacinacao")]) {
      const p = previaLocal(estado);
      assert.deepEqual(p.itens.map(i => i.campos[campo]), esperado);
      assert.ok(p.itens.every(i => !acaoComparacao(i) && !referencias(i).length));
      conferirRevisao(p, []);
    }
  });
}

test("linhas repetidas I · sinônimos e campos iguais sem brinco", () => {
  const linha = ";Vacina A;01/01/2026";
  const { itens } = criar(["Brinco;Vacina;Aplicação", linha, "Número do brinco;Nome da vacina;Data de aplicação", linha].join("\n")).local;
  assert.deepEqual(itens.map(referencias), [[4], [2]]);
  verificarGrupo(itens, [0, 1]);
});

test("linhas repetidas J · cadastro, pesagem e vacinação têm referências próprias", () => {
  const linha = "Lua;F;Bovino;" + semBrinco;
  const r = criar(["Nome do animal;Sexo;Espécie;" + cabecalhoMisto, linha, linha].join("\n"));
  assert.deepEqual(r.local.itens.map(i => i.idLocal), [2, 3].flatMap(n => ["animal", "pesagem", "vacinacao"].map(t => n + "-" + t)));
  assert.deepEqual(r.local.itens.map(referencias), [[3], [3], [3], [2], [2], [2]]);
  for (const i of [1, 2]) verificarGrupo(r.local.itens, [i, i + 3]);
  assert.deepEqual(ignorar(r, "3-animal").local.itens.map(referencias), [[], [3], [3], [], [2], [2]]);
});

test("linhas repetidas L · editar pesagem, restaurar e reconferir sem vincular", async () => {
  const r = criar(misturar(semBrinco));
  const alterado = editar(r, { peso_kg: "410" }, "2-pesagem");
  for (const estado of [alterado, restaurarOriginal(alterado, "2-pesagem")]) {
    const p = await enviar(estado, (_, { itens }) => ({ data: { escopoPrevisao: "REQUISICAO_ATUAL", previsoesPeso: [],
      itens: itens.map(({ tipo, idLocal }) => ({ tipo, idLocal, codigo: "BRINCO_AUSENTE",
        vinculo: { codigo: "PENDENTE_IDENTIFICACAO" }, [tipo]: { codigo: "VINCULO_PENDENTE", avisos: [], pendencias: [],
          ...(tipo === "vacinacao" && { aplicacao: "INFORMADA", vacina: { codigo: "IDENTIFICADA", nome: "Vacina A", id: 1 } }) } })) } }));
    assert.equal(p.falhas, 0);
    assert.ok(p.itens.every(i => !i.referenciaAnimal && !i.conferencia.animal));
    verificarMista(p, undefined, estado === alterado ? "2-pesagem" : undefined);
  }
});

test("linhas repetidas M · só o histórico mantém a primeira pesagem em revisão", async () => {
  const p = await conferirMetodos(criar(metodosTrocados()), true);
  assert.deepEqual(p.itens.map(acaoComparacao), ["Revisar histórico", undefined]);
  conferirRevisao(p, ["2-pesagem"]);
});

test("linhas repetidas N · pendências de identificação, data, peso, produto e aplicação continuam", async () => {
  const linha = "00I2;abc;31/02/2026;Rotina;Fita;Balança";
  const p = previaLocal(criar(metodosTrocados().replaceAll("0030;350;01/01/2026;Rotina;Fita;Balança", linha)));
  conferirRevisao(p, ["2-pesagem", "4-pesagem"]);
  for (const i of p.itens) {
    for (const codigo of ["BRINCO_INCERTO", "DATA_INVALIDA", "PESO_INVALIDO"]) assert.ok(i.pendencias.some(a => a.codigo === codigo));
    assert.equal(acaoComparacao(i), undefined);
  }
  const q = await conferir(criar(texto), { produto: ambigua });
  assert.equal(acaoVacinacao(q.itens[0]), "Escolher vacina");
  assert.ok(q.itens[0].pendencias.some(a => a.codigo === "APLICACAO_INCERTA"));
  conferirRevisao(q, [id]);
});

test("linhas repetidas P · 5.000 linhas físicas mistas, uma referência por evento", t => {
  for (const n of [1250, 2500, 5000]) {
    const entrada = misturar(semBrinco, n - 1);
    const inicio = performance.now();
    const r = criar(entrada);
    const meio = performance.now();
    const p = previaLocal(ignorar(r, "3-pesagem"));
    const fim = performance.now();
    const avisos = p.itens.flatMap(referencias).length;
    const grupo = idsDoGrupo(p.itens[1], p.itens);
    t.diagnostic(JSON.stringify({ linhas: n, itens: p.itens.length, avisos, leituraMs: meio - inicio, reconstruirMs: fim - meio }));
    assert.equal(r.local.resumo.comAvisos, 2 * (n - 1));
    assert.equal(avisos, 2 * (n - 1) - 1);
    assert.equal(p.resumo.revisar, avisos);
    assert.deepEqual(grupo, Array.from({ length: n - 1 }, (_, i) => (i + 2) + "-vacinacao"));
  }
});

test("linhas repetidas H · produto incerto sem data não une dois IDs oficiais", async () => {
  const r = criar(["Brinco;Vacina;Aplicação", ...Array(5).fill("0012;Vacina B;")].join("\n"));
  const produtos = [identificado, { ...identificado, id: 2 }, ambigua];
  const p = await conferir(r, { aplicacao: "INCOMPLETA", produto: i => produtos[(parseInt(i.idLocal, 10) - 2) % 3] });
  verificarGrupo(p.itens, [0, 2, 3], [0, 3]);
  verificarGrupo(p.itens, [1, 2, 4], [1, 4]);
  verificarGrupo(p.itens, [0, 1, 2, 3, 4], [2]);
  assert.deepEqual(p.itens.map(referencias), [[5], [6], [2], [2], [3]]);
  assert.deepEqual(r.local.itens.map(referencias), [[3], [2], [2], [2], [2]]);
});
