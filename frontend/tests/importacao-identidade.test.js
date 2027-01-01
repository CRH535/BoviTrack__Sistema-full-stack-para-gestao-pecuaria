import assert from "node:assert/strict";
import test from "node:test";
import { interpretarTexto } from "../src/utils/importacao/interpretarTexto.js";
import { aplicarEdicao, criarRascunho, decidirLeitura, previaLocal, selecionar } from "../src/utils/importacao/rascunho.js";
import { decidirIdentidade, leituraLiteral, permiteRevisar } from "../src/utils/importacao/identidade.js";
import { exigeRevisao, projetar } from "../src/utils/importacao/conferencia.js";
import { temAlteracoes } from "../src/utils/importacao/selecao.js";
import { conferirRascunho } from "../src/services/conferenciaImportacao.js";
import { exigeLeituraOcr, marcarOrigemOcr } from "../src/utils/importacao/origemOcr.js";

const lista = "Brinco;Nome;Espécie;Sexo\n0030;Estrela;Bovino;F\nPesagens\nBrinco;Peso;Data;Tipo;Método\n" +
  "0030;345;15/12/2026;Rotina;Balança\n0030;360;16/12/2026;Rotina;Balança\nVacinações\nBrinco;Vacina;Aplicação\n0030;Vacina A;15/12/2026";
const cadastro = "2-animal", p1 = "5-pesagem", p2 = "6-pesagem", v = "9-vacinacao";
const criar = (texto = lista) => criarRascunho(interpretarTexto(texto), 1);
const item = (p, id = p1) => p.itens.find(i => i.idLocal === id);
const editar = (r, id, campos) => aplicarEdicao(r, id, campos).rascunho;
const ignorar = (r, id) => selecionar(r, [id], false);
const confirmar = (p, ...ids) => decidirIdentidade(p, ids[0], ids, true);
const desfazer = (p, id) => decidirIdentidade(p, id, [id], false);
const consultar = (r, post, signal = new AbortController().signal, propriedade = 1) =>
  conferirRascunho(r, propriedade, signal, () => {}, { post });

// A identificação e a previsão são respostas sintéticas, validadas pelo cliente real.
const divergente = { codigo: "DIVERGENTE", campo: "nome", atual: "Lua", informado: "Estrela" };
function resposta({ itens }, { id = 30, nome = "Lua", codigo = "ANIMAL_EXISTENTE", novo = false,
  comparacoes = [], historico = false, incerta = false } = {}) {
  const ligado = ["TEMPORARIO", "ANIMAL_EXISTENTE"].includes(codigo);
  const consideradas = [];
  const saida = itens.map(({ tipo, idLocal, numero_brinco }) => {
    const base = { tipo, idLocal, ...(novo ? { codigo: "BRINCO_NAO_ENCONTRADO" } :
      { codigo: "ANIMAL_ENCONTRADO", animal: { id, numero_brinco, nome } }) };
    if (tipo === "animal") {
      const pendencias = novo && !ligado ? [{ codigo: "CADASTRO_CONFLITANTE", campo: "nome",
        idLocalRelacionado: idLocal === cadastro ? "3-animal" : cadastro }] : [];
      return { ...base, cadastro: { pendencias, comparacoes, ...(novo && ligado ?
        { codigo: "NOVO_CANDIDATO", referenciaTemporaria: idLocal } :
        { codigo: novo ? "CADASTRO_REPETIDO" : "EXISTENTE" }) } };
    }
    const vinculo = codigo === "TEMPORARIO" ? { codigo, idLocalCadastro: cadastro } : { codigo };
    const detalhe = { codigo: ligado ? "VALIDA" : "VINCULO_PENDENTE", pendencias: [], avisos: [] };
    if (tipo === "pesagem") {
      if (ligado) consideradas.push(idLocal);
      if (historico) detalhe.avisos.push({ codigo: "POSSIVEL_DUPLICIDADE_HISTORICA" });
      return { ...base, vinculo, pesagem: detalhe };
    }
    return { ...base, vinculo, vacinacao: { ...detalhe, aplicacao: incerta ? "INCERTA" : "INFORMADA",
      vacina: { codigo: "IDENTIFICADA", id: 1, nome: "Vacina A" } } };
  });
  const previsoesPeso = consideradas.length ? [{ ...(novo ? { idLocalCadastro: cadastro } : { animalId: id }),
    codigo: "PREVISTA", pesoPrevisto: 371, consideradas, revisar: [], avisos: [] }] : [];
  return { data: { itens: saida, previsoesPeso, escopoPrevisao: "REQUISICAO_ATUAL" } };
}
async function conferir(r, opcoes) {
  const p = await consultar(r, (_, corpo) => resposta(corpo, opcoes));
  assert.equal(p.falhas, 0);
  return p;
}
const inicial = (r = criar()) => conferir(r, { codigo: "PENDENTE_AMBIGUIDADE", comparacoes: [divergente] });
const pendente = async opcoes => conferir(ignorar((await inicial()).rascunho, cadastro), opcoes);
const aprovada = async () => confirmar(await pendente(), p1, p2, v);
const novos = () => conferir(criar(lista.replace("Pesagens", "0030;Brisa;Bovino;F\nPesagens")),
  { codigo: "PENDENTE_AMBIGUIDADE", novo: true });

test("OCR mantém a leitura pendente após correção e bloqueia a conferência sem revisão individual", async () => {
  const transcricao = "Pesagens\nBrinco;Peso;Data;Tipo\n0015;345;15/12/2026;Rotina";
  const inicial = criarRascunho(marcarOrigemOcr(interpretarTexto(transcricao)), 1);
  const id = inicial.local.itens[0].idLocal;
  const post = () => assert.fail("A conferência recebeu uma linha OCR sem revisão individual.");
  assert.ok(exigeLeituraOcr(inicial.local.itens[0]));
  assert.equal(await consultar(inicial, post), null);
  const corrigido = editar(inicial, id, { numero_brinco: "0O15" });
  assert.equal(corrigido.local.itens[0].referenciaAnimal, "0O15");
  assert.ok(exigeLeituraOcr(corrigido.local.itens[0]));
  assert.equal(await consultar(corrigido, post), null);
  const lido = decidirLeitura(corrigido, id, true);
  assert.ok(!exigeLeituraOcr(lido.local.itens[0]));
  const conferido = await consultar(lido, (_, corpo) => {
    assert.equal(corpo.itens[0].numero_brinco, "0O15");
    return resposta(corpo);
  });
  assert.ok(item(conferido, id).identidadePendente);
  const confirmado = confirmar(conferido, id);
  assert.ok(item(confirmado, id).identidadeConfirmada);
  const alterado = editar(confirmado.rascunho, id, { numero_brinco: "0015" });
  assert.ok(exigeLeituraOcr(alterado.local.itens[0]));
  assert.ok(!alterado.decisoes.has(id));
  assert.equal(await consultar(alterado, post), null);
});

test("identidade A · mantém a comparação Lua e Estrela e a linha de origem", async () => {
  const p = await inicial();
  assert.deepEqual(p.rascunho.evidencias.get("0030")[0].comparacoes, [divergente]);
  assert.equal(item(p, cadastro).origem.linha, 2);
  assert.ok(permiteRevisar(item(p, cadastro)));
  assert.ok(item(p).identidadePendente);
});
test("identidade B · ignorar Estrela não autoriza Lua", async () => {
  const p = await pendente();
  assert.ok(item(p, cadastro).ignorado);
  assert.equal(item(p).conferencia.animal.nome, "Lua");
  assert.ok(item(p).identidadePendente);
  assert.equal(p.rascunho.evidencias.get("0030")[0].linha, 2);
  assert.equal(p.resumo.revisar, 3);
});
test("identidade C · decisão explícita restrita aos eventos, resposta original intacta", async () => {
  const p = await pendente();
  const oficial = structuredClone(item(p).conferencia);
  const nova = confirmar(p, p1, p2, v);
  assert.equal(nova.resumo.revisar, 0);
  assert.equal(nova.rascunho.decisoes.get(p1).id, 30);
  assert.deepEqual(item(nova).conferencia, oficial);
  assert.equal(item(nova, cadastro).campos.nome, "Estrela");
  assert.ok(item(p).identidadePendente);
  assert.equal(confirmar(p, p1, "inexistente"), p);
});
test("identidade D · desfazer é individual", async () => {
  const p = desfazer(await aprovada(), p1);
  assert.ok(item(p).identidadePendente);
  assert.ok(item(p, p2).identidadeConfirmada);
  assert.equal(p.resumo.revisar, 1);
});
test("identidade E · bloqueios da API, ID inválido e conferência desatualizada", async () => {
  for (const codigo of ["PENDENTE_AMBIGUIDADE", "PENDENTE_CADASTRO", "PENDENTE_IDENTIFICACAO", "SEM_CADASTRO_NO_LOTE"]) {
    const p = await pendente({ codigo });
    assert.equal(confirmar(p, p1), p);
  }
  const r = (await pendente()).rascunho;
  const contraditoria = await consultar(r, (_, corpo) => {
    const retorno = resposta(corpo);
    retorno.data.itens[1].animal.nome = "Outro";
    return retorno;
  });
  assert.ok(contraditoria.falhas);
  for (const p of [previaLocal(r), contraditoria, await consultar(r, (_, corpo) => resposta(corpo, { id: 0 }))]) {
    assert.equal(confirmar(p, p1), p);
    assert.ok(!item(p).destinoIdentidade);
  }
});
test("identidade F · referência temporária única, edição e retirada do cadastro", async () => {
  const r = ignorar((await novos()).rascunho, "3-animal");
  const p = await conferir(r, { codigo: "TEMPORARIO", novo: true });
  const aprovar = confirmar(p, "6-pesagem").rascunho;
  assert.equal(aprovar.decisoes.get("6-pesagem").id, cadastro);
  assert.equal(editar(aprovar, cadastro, { nome: "Luna" }).decisoes.size, 0);
  assert.equal(ignorar(aprovar, cadastro).decisoes.size, 0);
  assert.equal(selecionar(aprovar, ["3-animal"], true).decisoes.size, 0);
});
test("identidade G · dois novos conflitantes permanecem bloqueados", async () => {
  const p = await novos();
  assert.equal(confirmar(p, "6-pesagem"), p);
  assert.equal(p.rascunho.evidencias.get("0030").length, 2);
});
test("identidade H · trocar o brinco e voltar não recupera aprovação", async () => {
  const r = editar((await aprovada()).rascunho, p1, { numero_brinco: "30" });
  assert.ok(!r.decisoes.has(p1));
  assert.ok(item(await conferir(editar(r, p1, { numero_brinco: "0030" }))).identidadePendente);
});
test("identidade I · mesmo brinco com outro ID ou nome exige nova decisão", async () => {
  for (const opcoes of [{ id: 31 }, { nome: "Luna" }]) {
    const p = await conferir((await aprovada()).rascunho, opcoes);
    assert.equal(p.rascunho.decisoes.size, 0);
    assert.ok(item(await conferir(p.rascunho)).identidadePendente);
  }
});
test("identidade J · só peso ou observação suspende até a revalidação", async () => {
  for (const mudanca of [{ peso_kg: "390" }, { observacao: "Revisada" }]) {
    const r = editar((await aprovada()).rascunho, p1, mudanca);
    assert.ok(item(previaLocal(r)).identidadePendente);
    assert.ok(item(await conferir(r)).identidadeConfirmada);
  }
});
test("identidade K · leitura literal, nova consulta e proteção de outras dúvidas", async () => {
  const texto = "Brinco;Peso;Data;Tipo\n00I2;abc;31/02/2026;Rotina";
  const r = criar(texto);
  const antes = r.local.itens[0];
  const lida = decidirLeitura(r, antes.idLocal, true);
  const depois = lida.local.itens[0];
  assert.equal(depois.textoOriginal, antes.textoOriginal);
  assert.equal(depois.referenciaAnimal, "00I2");
  assert.ok(projetar(antes).incerto && !projetar(depois).incerto);
  assert.deepEqual(depois.pendencias, antes.pendencias.filter(i => i.codigo !== "BRINCO_INCERTO"));
  assert.ok(depois.pendencias.length >= 2);
  assert.ok(previaLocal(lida).desatualizada);
  assert.equal(lida.decisoes.size, 0);
  assert.equal((await conferir(lida)).itens[0].conferencia.animal.numero_brinco, "00I2");
  assert.ok(projetar(decidirLeitura(lida, antes.idLocal, false).local.itens[0]).incerto);
  for (const codigo of ["NAO_RECONHECIDO", "COLUNAS_IRREGULARES", "ESTRUTURA_AMBIGUA"]) {
    assert.equal(leituraLiteral({ ...antes, pendencias: [...antes.pendencias, { codigo }] }), false);
  }
});
test("identidade L · a grafia não normaliza números, letras nem hífens", () => {
  const valores = ["0012", "12", "00O2", "00I2", "ABC-001", "abc-001", "0012-A"];
  let r = criar(["Brinco;Nome;Espécie;Sexo", ...valores.map(b => b + ";Lua;Bovino;F")].join("\n"));
  for (const i of r.local.itens.filter(leituraLiteral)) r = decidirLeitura(r, i.idLocal, true);
  assert.equal(r.leituras.size, 2);
  assert.deepEqual(r.local.itens.map(i => projetar(i).numero_brinco), valores);
});
test("identidade M · ausência de brinco exige correção, sem inferência pelo nome", async () => {
  const r = criar("Brinco;Peso;Data;Tipo\n;345;15/12/2026;Rotina");
  const p = await consultar(r, (_, { itens }) => ({ data: { itens: itens.map(({ tipo, idLocal }) => ({
    tipo, idLocal, codigo: "BRINCO_AUSENTE", vinculo: { codigo: "PENDENTE_IDENTIFICACAO" },
    pesagem: { codigo: "VINCULO_PENDENTE", pendencias: [], avisos: [] },
  })), previsoesPeso: [], escopoPrevisao: "REQUISICAO_ATUAL" } }));
  assert.equal(p.falhas, 0);
  assert.equal(p.resumo.revisar, 1);
  const id = p.itens[0].idLocal;
  assert.equal(confirmar(p, id), p);
  assert.equal(decidirLeitura(r, id, true), r);
  assert.equal(editar(r, id, { numero_brinco: "0030" }).local.itens[0].referenciaAnimal, "0030");
});
test("identidade N · duplicidade histórica permanece, uma entrada por evento em Revisar", async () => {
  const p = confirmar(await pendente({ historico: true }), p1, p2, v);
  assert.equal(p.resumo.revisar, 2);
  assert.equal(item(p).conferencia.pesagem.avisos[0].codigo, "POSSIVEL_DUPLICIDADE_HISTORICA");
  assert.ok(item(p).identidadeConfirmada && exigeRevisao(item(p)));
});
test("identidade O · aplicação incerta continua pendente", async () => {
  const p = confirmar(await pendente({ incerta: true }), p1, p2, v);
  assert.equal(p.resumo.revisar, 1);
  assert.ok(item(p, v).identidadeConfirmada && exigeRevisao(item(p, v)));
});
test("identidade P · decisão parcial não se estende ao restante", async () => {
  const p = confirmar(await pendente(), p2, v);
  assert.ok(item(p).identidadePendente);
  assert.deepEqual([...p.rascunho.decisoes.keys()], [p2, v]);
});
test("identidade Q · reincluir um evento não reaproveita a confirmação", async () => {
  const r = ignorar((await aprovada()).rascunho, v);
  const p = await conferir(selecionar(r, [v], true));
  assert.ok(item(p, v).identidadePendente && item(p).identidadeConfirmada);
});
test("identidade R · evento fora da seleção original não herda decisão", async () => {
  const r = ignorar((await pendente()).rascunho, p2);
  const p = confirmar(await conferir(r), p1, v);
  const nova = await conferir(selecionar(p.rascunho, [p2], true));
  assert.ok(item(nova, p2).identidadePendente && item(nova).identidadeConfirmada);
  assert.equal(item(nova).previsao, undefined);
});
test("identidade S · falha, cancelamento e resposta tardia não liberam o vínculo", async () => {
  const r = (await aprovada()).rascunho;
  const falha = await consultar(r, async () => { throw new Error("offline"); });
  assert.ok(falha.falhas && item(falha).identidadePendente);
  assert.equal(confirmar(falha, p1), falha);
  assert.equal(item(falha).previsao, undefined);
  const controle = new AbortController();
  let entregar;
  const atrasada = consultar(r, (_, corpo) => new Promise(resolve => { entregar = () => resolve(resposta(corpo)); }), controle.signal);
  controle.abort();
  entregar();
  assert.equal(await atrasada, undefined);
  assert.equal(await consultar(r, async () => { throw { code: "ERR_CANCELED" }; }), null);
});
test("identidade T · propriedade diferente, sessão encerrada e nova lista", async () => {
  const r = (await aprovada()).rascunho;
  assert.equal(await consultar(r, assert.fail, undefined, 2), null);
  const nova = criar();
  assert.notEqual(nova.sessao, r.sessao);
  assert.equal(nova.decisoes.size, 0);
  assert.equal(nova.evidencias.size, 0);
  const isolada = await conferir({ ...r, sessao: nova.sessao });
  assert.equal(isolada.rascunho.decisoes.size, 0);
  assert.ok(item(isolada).identidadePendente);
});
test("identidade U · somente a previsão da API e só com todas as pesagens resolvidas", async () => {
  const p = await pendente();
  const oficial = item(p).previsaoOficial;
  assert.equal(oficial.pesoPrevisto, 371);
  const parcial = confirmar(p, p1);
  assert.equal(item(parcial).previsao, undefined);
  const completa = confirmar(parcial, p2);
  assert.equal(item(completa).previsao, oficial);
  assert.equal(item(completa, p2).previsao, oficial);
  assert.equal(item(desfazer(completa, p2)).previsao, undefined);
  assert.equal(item(previaLocal(ignorar(completa.rascunho, p2))).previsao, undefined);
});
test("identidade V · desfazer preserva edição, origem e seleção", async () => {
  const r = editar((await pendente()).rascunho, p1, { peso_kg: "410" });
  const p = desfazer(confirmar(await conferir(r), p1), p1);
  assert.equal(item(p).campos.peso_kg, 410);
  assert.ok(item(p).textoOriginal.includes("345") && item(p, cadastro).ignorado);
});
test("identidade W · proteção contra descarte mesmo sem edições nem exclusões", async () => {
  const r = criar("Brinco;Peso;Data;Tipo\n00I2;345;15/12/2026;Rotina");
  assert.ok(temAlteracoes(decidirLeitura(r, "2-pesagem", true)));
  const nova = criar(lista.replace("Estrela", "Lua"));
  const anterior = await inicial(nova);
  const p = confirmar(await conferir(anterior.rascunho), p1);
  assert.equal(p.rascunho.edicoes.size + p.rascunho.ignorados.size, 0);
  assert.ok(temAlteracoes(p.rascunho));
  assert.equal(temAlteracoes(desfazer(p, p1).rascunho), false);
});
test("identidade X · 5.000 linhas, decisão em grupo e desfazer em passagens lineares", async t => {
  const linhas = lista.split("\n").slice(0, 4);
  for (let i = 0; i < 4996; i++) linhas.push((i < 150 ? "0030" : String(10000 + i)) + ";345;15/12/2026;Rotina;Balança");
  const inicio = performance.now();
  const r = criar(linhas.join("\n"));
  assert.equal(r.local.itens.length, 4997);
  let chamadas = 0;
  const simular = (_, corpo) => {
    chamadas++;
    const grupo = corpo.itens.filter(i => i.numero_brinco === "0030");
    const cadastroIncluido = grupo.some(i => i.tipo === "animal");
    const retorno = resposta({ itens: grupo }, cadastroIncluido ?
      { codigo: "PENDENTE_AMBIGUIDADE", comparacoes: [divergente] } : {});
    for (const i of corpo.itens) if (i.numero_brinco !== "0030") {
      retorno.data.itens.push({ tipo: i.tipo, idLocal: i.idLocal, codigo: "BRINCO_NAO_ENCONTRADO",
        vinculo: { codigo: "SEM_CADASTRO_NO_LOTE" }, pesagem: { codigo: "VINCULO_PENDENTE", avisos: [], pendencias: [] } });
    }
    return retorno;
  };
  const primeira = await consultar(r, simular);
  const p = await consultar(ignorar(primeira.rascunho, cadastro), simular);
  assert.equal(primeira.falhas + p.falhas, 0);
  const ids = p.itens.filter(i => i.destinoIdentidade).map(i => i.idLocal);
  assert.equal(ids.length, 150);
  const antes = performance.now();
  let visitas = 0;
  const itens = new Proxy(p.itens, { get(alvo, chave) {
    if (typeof chave === "string" && /^\d+$/.test(chave)) visitas++;
    return alvo[chave];
  } });
  const nova = confirmar({ ...p, itens }, ...ids);
  assert.equal(nova.rascunho.decisoes.size, 150);
  assert.ok(visitas <= 3 * itens.length);
  assert.equal(desfazer(nova, p1).rascunho.decisoes.size, 149);
  const fim = performance.now();
  t.diagnostic(JSON.stringify({ chamadas, visitas, totalMs: Math.round(fim - inicio), decidirEDesfazerMs: Math.round(fim - antes) }));
});
