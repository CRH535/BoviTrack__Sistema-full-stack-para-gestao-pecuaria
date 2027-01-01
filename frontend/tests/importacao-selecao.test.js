import assert from "node:assert/strict";
import test from "node:test";
import { interpretarTexto } from "../src/utils/importacao/interpretarTexto.js";
import { aplicarEdicao, criarRascunho, previaLocal, restaurarOriginal, selecionar } from "../src/utils/importacao/rascunho.js";
import { alvosDoFiltro, temAlteracoes } from "../src/utils/importacao/selecao.js";
import { filtrarItens, mensagensConferencia, situacaoItem } from "../src/utils/importacao/apresentacao.js";
import { prepararLotes, projetar } from "../src/utils/importacao/conferencia.js";
import { conferirRascunho } from "../src/services/conferenciaImportacao.js";

const animais = "Brinco;Nome;Espécie;Sexo\n0012;Estrela;Bovino;F\n0013;Sol;Bovino;M";
const repetidos = animais + "\n0012;Estrela;Bovino;F";
const eventos = "Brinco;Nome;Espécie;Sexo\n0012;Estrela;Bovino;F\nPesagens\nBrinco;Peso;Data;Tipo\n0012;345;12/12/2026;Rotina\n0012;375;15/12/2026;Rotina";
const criar = (texto = animais) => criarRascunho(interpretarTexto(texto));
const ignorar = (r, ...ids) => selecionar(r, ids, false);
const incluir = (r, ...ids) => selecionar(r, ids, true);
const editar = (r, id, valores) => aplicarEdicao(r, id, valores).rascunho;
const revisar = previa => filtrarItens(previa.itens, "revisar", "").map(i => i.idLocal);
const consulta = (r, post, signal = new AbortController().signal) => conferirRascunho(r, 1, signal, () => {}, { post });
function contagem(previa, incluidos, ignorados, pendentes) {
  const s = previa.resumo;
  assert.equal(s.total, incluidos + ignorados);
  assert.deepEqual([s.incluidos, s.ignorados, s.revisar], [incluidos, ignorados, pendentes]);
  assert.equal(revisar(previa).length, pendentes);
  assert.equal(filtrarItens(previa.itens, "ignorados", "").length, ignorados);
}

// Respostas sintéticas explícitas. A previsão é informada pelo teste.
async function conferir(r, vinculo, peso, comparacoes = []) {
  const previa = await consulta(r, async (_, { itens }) => {
    const existentes = ["ANIMAL_EXISTENTE", "PENDENTE_AMBIGUIDADE"].includes(vinculo);
    const base = existentes ? { codigo: "ANIMAL_ENCONTRADO", animal: { id: 3, numero_brinco: "0012", nome: "Lua" } }
      : { codigo: "BRINCO_NAO_ENCONTRADO" };
    const saida = itens.map(({ tipo, idLocal }) => {
      const comum = { ...base, tipo, idLocal };
      if (tipo === "animal") return { ...comum, cadastro: { comparacoes, pendencias: [],
        ...(existentes ? { codigo: "EXISTENTE" } : { codigo: "NOVO_CANDIDATO", referenciaTemporaria: idLocal }) } };
      return { ...comum, vinculo: vinculo === "TEMPORARIO" ? { codigo: vinculo, idLocalCadastro: "2-animal" } : { codigo: vinculo },
        pesagem: { codigo: peso ? "VALIDA" : "VINCULO_PENDENTE", avisos: [], pendencias: [] } };
    });
    const previsoesPeso = peso ? [{ ...(existentes ? { animalId: 3 } : { idLocalCadastro: "2-animal" }),
      consideradas: itens.filter(i => i.tipo === "pesagem").map(i => i.idLocal), revisar: [], avisos: [],
      codigo: "PREVISTA", pesoPrevisto: peso }] : [];
    return { data: { itens: saida, previsoesPeso, escopoPrevisao: "REQUISICAO_ATUAL" } };
  });
  assert.equal(previa.falhas, 0);
  return previa;
}

test("seleção A · inicialmente todos incluídos, inclusive pendentes e indefinidos", () => {
  const r = criar(animais + "\n\ntexto sem identificação");
  contagem(previaLocal(r), 3, 0, 1);
  assert.equal(temAlteracoes(r), false);
});

test("seleção B · inclusão reversível por idLocal, preservando ordem e origem", () => {
  const r = criar();
  const fora = ignorar(r, "2-animal", "inexistente");
  contagem(previaLocal(fora), 1, 1, 0);
  assert.equal(projetar(fora.local.itens[0]), null);
  assert.equal(ignorar(fora, "2-animal"), fora);
  assert.equal(incluir(fora, "2-animal").local, r.original);
});

test("seleção C · ignorar e recuperar item editado", () => {
  const r = editar(criar(), "2-animal", { nome: "Nuvem" });
  const fora = ignorar(r, "2-animal");
  assert.equal(fora.local.itens[0].campos.nome, "Nuvem");
  const volta = incluir(fora, "2-animal");
  assert.equal(projetar(volta.local.itens[0]).dados.nome, "Nuvem");
  assert.equal(volta.original.itens[0].campos.nome, "Estrela");
});

test("seleção D · candidatos da mesma linha independentes", () => {
  const r = criar("Brinco;Nome;Espécie;Sexo;Peso;Data da pesagem;Tipo\n0012;Lua;Bovino;F;350;15/12/2026;Rotina");
  const fora = ignorar(r, "2-pesagem");
  assert.deepEqual(prepararLotes(fora.local.itens).lotes.flat().map(i => i.idLocal), ["2-animal"]);
});

test("seleção E · ação no filtro completo, com busca e várias páginas", () => {
  const r = criar(animais + "\n" + Array.from({ length: 45 }, (_, i) => "A" + i + ";Lua;Bovino;F").join("\n"));
  const filtro = filtrarItens(r.local.itens, "animal", "lua");
  const alvos = alvosDoFiltro(filtro);
  const fora = selecionar(r, alvos.ignorar, false);
  contagem(previaLocal(fora), 2, 45, 0);
  assert.deepEqual(prepararLotes(fora.local.itens).lotes.flat().map(i => i.numero_brinco), ["0012", "0013"]);
  const recuperar = alvosDoFiltro(filtrarItens(fora.local.itens, "ignorados", "Lua"));
  assert.equal(selecionar(fora, recuperar.incluir, true).local, r.original);
});

test("seleção F · fotografia de Revisar não encolhe durante a ação", () => {
  const r = criar(repetidos);
  const ids = revisar(previaLocal(r));
  assert.deepEqual(ids, ["2-animal", "4-animal"]);
  contagem(previaLocal(selecionar(r, ids, false)), 1, 2, 0);
});

test("seleção G · editar e restaurar outro registro preserva os ignorados", () => {
  const fora = ignorar(criar(), "2-animal");
  const mudanca = editar(fora, "3-animal", { nome: "Luz" });
  assert.deepEqual([...mudanca.ignorados], ["2-animal"]);
  contagem(previaLocal(restaurarOriginal(mudanca, "3-animal")), 1, 1, 0);
});

test("seleção H · ignorar uma cópia remove somente avisos derivados", () => {
  const r = criar(repetidos + "\n0014;Lua;Bovino;");
  const previa = previaLocal(ignorar(r, "2-animal"));
  assert.deepEqual(revisar(previa), ["5-animal"]);
  assert.ok(previa.itens.every(i => !i.avisos.length));
});

test("seleção I · reinclusão recalcula referências sem acúmulo", () => {
  const r = criar(repetidos);
  const volta = incluir(ignorar(r, "2-animal"), "2-animal");
  assert.deepEqual(volta.local.itens.map(i => i.avisos.map(a => a.linhaRelacionada)), [[4, 4], [], [2, 2]]);
});

test("seleção J · vacinas homônimas ignoradas não interferem na comparação oficial", async () => {
  let r = criar("Brinco;Vacina;Aplicação\n" + Array(3).fill("0012;Vacina B;15/12/2026").join("\n"));
  for (const [i, fabricante] of ["Norte", "Sul", "Sul"].entries()) r = editar(r, (i + 2) + "-vacinacao", { fabricante });
  const fora = ignorar(r, "4-vacinacao");
  const previa = await consulta(fora, async (_, { itens }) => {
    assert.deepEqual(itens.map(i => i.dados.fabricante), ["Norte", "Sul"]);
    return { data: { itens: itens.map(({ tipo, idLocal, dados }, i) => ({
      tipo, idLocal, codigo: "ANIMAL_ENCONTRADO", animal: { id: 3, numero_brinco: "0012", nome: "Lua" },
      vinculo: { codigo: "ANIMAL_EXISTENTE" }, vacinacao: { codigo: "VALIDA", avisos: [], pendencias: [],
        aplicacao: "INFORMADA", vacina: { codigo: "IDENTIFICADA", id: i + 7, nome: dados.vacina, fabricante: dados.fabricante } },
    })) } };
  });
  contagem(previa, 2, 1, 0);
  assert.equal(previa.itens[2].conferencia, undefined);
  assert.ok(previa.itens.every(i => !i.avisos.length));
  assert.deepEqual(revisar(previaLocal(incluir(fora, "4-vacinacao"))), ["3-vacinacao", "4-vacinacao"]);
});

test("seleção K · retirar cadastro novo mantém os eventos sem o vínculo antigo", async () => {
  const primeira = await conferir(criar(eventos), "TEMPORARIO", 375);
  const fora = ignorar(primeira.rascunho, "2-animal");
  const local = previaLocal(fora);
  contagem(local, 2, 1, 2);
  assert.ok(local.itens.slice(1).every(i => i.cadastroIgnorado && !i.conferencia && !i.previsao));
  const nova = await conferir(fora, "SEM_CADASTRO_NO_LOTE");
  assert.ok(nova.itens.slice(1).every(i => i.conferencia.vinculo.codigo === "SEM_CADASTRO_NO_LOTE"));
});

test("seleção L · incluir novamente permite restaurar o vínculo temporário", async () => {
  const fora = ignorar(criar(eventos), "2-animal");
  const volta = await conferir(incluir(fora, "2-animal"), "TEMPORARIO", 375);
  assert.ok(volta.itens.slice(1).every(i => i.conferencia.vinculo.idLocalCadastro === "2-animal"));
  contagem(volta, 3, 0, 0);
});

test("seleção M · divergência conhecida de identidade permanece após retirada, edição e reconsulta", async () => {
  const inicial = await conferir(criar(eventos), "PENDENTE_AMBIGUIDADE", null,
    [{ campo: "nome", codigo: "DIVERGENTE", atual: "Lua", informado: "Estrela" }]);
  const fora = ignorar(inicial.rascunho, "2-animal");
  const segunda = await conferir(fora, "ANIMAL_EXISTENTE", 375);
  contagem(segunda, 2, 1, 2);
  const editada = editar(segunda.rascunho, "5-pesagem", { peso_kg: "355" });
  const terceira = await conferir(editada, "ANIMAL_EXISTENTE", 375);
  for (const item of terceira.itens.slice(1)) {
    assert.equal(situacaoItem(item)[1], "Identidade pendente");
    assert.ok(mensagensConferencia(item).includes("Animal · Lua"));
    assert.equal(item.previsao, undefined);
  }
  const outro = editar(terceira.rascunho, "5-pesagem", { numero_brinco: "0013" });
  assert.deepEqual(revisar(previaLocal(outro)), ["6-pesagem"]);
  assert.equal(previaLocal(restaurarOriginal(outro, "5-pesagem")).itens[1].identidadePendente, true);
});

test("seleção M · peso divergente e repetição idêntica não criam decisão de identidade", async () => {
  const inicial = await conferir(criar(eventos), "ANIMAL_EXISTENTE", 375,
    [{ campo: "peso", codigo: "DIVERGENTE", atual: 300, informado: 330 }]);
  const segunda = await conferir(ignorar(inicial.rascunho, "2-animal"), "ANIMAL_EXISTENTE", 375);
  contagem(segunda, 2, 1, 0);
  assert.equal(segunda.itens[1].previsao.pesoPrevisto, 375);
  assert.equal(previaLocal(criar(repetidos)).rascunho.divergencias.size, 0);
  const conflito = previaLocal(criar(repetidos.replace("0012;Estrela", "0012;Outra")));
  assert.deepEqual([...conflito.rascunho.divergencias], ["0012"]);
});

test("seleção N · apenas a API informa a nova previsão", async () => {
  const r = criar(eventos);
  const inicial = await conferir(r, "TEMPORARIO", 375);
  assert.equal(inicial.itens[1].previsao.pesoPrevisto, 375);
  const fora = ignorar(r, "6-pesagem");
  assert.ok(previaLocal(fora).itens.every(i => !i.previsao));
  const nova = await conferir(fora, "TEMPORARIO", 345);
  assert.equal(nova.itens[1].previsao.pesoPrevisto, 345);
  assert.equal(nova.itens[2].previsao, undefined);
  const nenhuma = await conferir(ignorar(fora, "5-pesagem"), "TEMPORARIO");
  assert.ok(nenhuma.itens.every(i => !i.previsao));
});

test("seleção O · todos ignorados, nenhuma requisição", async () => {
  let chamadas = 0;
  const previa = await consulta(ignorar(criar(), "2-animal", "3-animal"), () => chamadas++);
  contagem(previa, 0, 2, 0);
  assert.equal(chamadas, 0);
});

test("seleção P · só indefinidos incluídos, nenhuma requisição", async () => {
  let chamadas = 0;
  const r = criar(animais + "\n\nanotação sem estrutura");
  const previa = await consulta(ignorar(r, "2-animal", "3-animal"), () => chamadas++);
  contagem(previa, 1, 2, 1);
  assert.equal(chamadas, 0);
  assert.equal(previa.resumo.conferiveis, 0);
});

test("seleção Q · rede indisponível preserva alterações e seleção", async () => {
  const r = ignorar(editar(criar(eventos), "5-pesagem", { peso_kg: "350,5" }), "6-pesagem");
  const falha = await consulta(r, async () => { throw new Error("offline"); });
  assert.equal(falha.falhas, 2);
  assert.equal(falha.itens[2].falha, undefined);
  const nova = await conferir(falha.rascunho, "TEMPORARIO", 350.5);
  assert.equal(nova.itens[1].campos.peso_kg, 350.5);
  assert.equal(nova.itens[2].ignorado, true);
});

test("seleção R · resposta tardia cancelada não substitui nova seleção", async () => {
  const controle = new AbortController();
  const r = criar();
  let responder;
  const emCurso = consulta(r, () => new Promise(resolve => { responder = resolve; }), controle.signal);
  const nova = ignorar(r, "2-animal");
  controle.abort();
  responder({ data: { itens: [] } });
  assert.equal(await emCurso, undefined);
  contagem(previaLocal(nova), 1, 1, 0);
});

test("seleção S · proteção de descarte e isolamento entre rascunhos de sessões e propriedades", () => {
  const primeira = ignorar(criar(), "2-animal");
  assert.equal(temAlteracoes(primeira), true);
  const outra = criar();
  assert.equal(temAlteracoes(outra), false);
  assert.equal(outra.ignorados.size, 0);
  assert.equal(temAlteracoes(incluir(primeira, "2-animal")), false);
  assert.equal(temAlteracoes(null), false);
});

test("seleção T · 5.000 linhas físicas, lotes de 200 e 92.000 bytes", () => {
  const texto = ["Brinco;Nome;Espécie;Sexo", ...Array.from({ length: 4999 }, (_, i) =>
    String(i).padStart(5, "0") + ";Animal " + i + ";Bovino;F")].join("\n");
  const r = criar(texto);
  assert.equal(r.local.itens.length, 4999);
  const fora = ignorar(r, "5000-animal");
  const { lotes } = prepararLotes(fora.local.itens);
  assert.equal(lotes.length, 25);
  assert.equal(lotes.flat().length, 4998);
  assert.ok(lotes.flat().every(i => i.idLocal !== "5000-animal"));
  for (const itens of lotes) {
    assert.ok(itens.length > 0 && itens.length <= 200);
    assert.ok(Buffer.byteLength(JSON.stringify({ itens })) <= 92000);
  }
  const nenhum = selecionar(fora, alvosDoFiltro(fora.local.itens).ignorar, false);
  contagem(previaLocal(nenhum), 0, 4999, 0);
});
