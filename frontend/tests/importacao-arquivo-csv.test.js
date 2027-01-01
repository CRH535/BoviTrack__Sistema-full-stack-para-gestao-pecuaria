import test from "node:test";
import assert from "node:assert/strict";
import { ErroCsv, lerCsv } from "../src/utils/importacao/arquivoCsv.js";
import { interpretarLinhasArquivo, recalcularRelacoes } from "../src/utils/importacao/interpretarTexto.js";
import { aplicarEdicao, criarRascunho, valoresEdicao } from "../src/utils/importacao/rascunho.js";

const bytes = texto => new TextEncoder().encode(texto);

test("CSV preserva BOM, zeros, células originais e a linha física de registros multilinha", () => {
  const texto = "\uFEFFAnimais\nBrinco;Nome;Espécie;Sexo\r\n0007;\"Ana; \"\"Bela\"\"\nCampo\";Bovino;F\r\n";
  const lido = lerCsv(bytes(texto));
  assert.equal(lido.separador, ";");
  assert.deepEqual(lido.linhas.map(l => l.linha), [1, 2, 3]);
  assert.equal(lido.linhas[2].celulas[0].valor, "0007");
  assert.equal(lido.linhas[2].celulas[1].valor, "Ana; \"Bela\"\nCampo");
  assert.equal(lido.linhas[2].textoOriginal, "0007;\"Ana; \"\"Bela\"\"\nCampo\";Bovino;F");
  const interpretado = interpretarLinhasArquivo(lido.linhas, {
    fonte: "csv", arquivo: "rebanho.csv", textoOriginal: lido.textoOriginal,
  });
  assert.equal(interpretado.itens[0].referenciaAnimal, "0007");
  assert.equal(interpretado.itens[0].origem.linha, 3);
  assert.equal(interpretado.itens[0].origem.arquivo, "rebanho.csv");
  assert.equal(interpretado.itens[0].camposOriginais[0].valor, "0007");
});

test("detecta vírgula, ponto e vírgula e tabulação, inclusive seções com larguras diferentes", () => {
  for (const [separador, conteudo] of [
    [",", "Brinco,Nome,Espécie,Sexo\n0012,Lua,Bovino,F"],
    [";", "Brinco;Peso;Data;Tipo\n0012;350;15/12/2026;Rotina"],
    ["\t", "Brinco\tNome\tEspécie\tSexo\n0013\tSol\tBovino\tM"],
  ]) assert.equal(lerCsv(conteudo).separador, separador);

  const misto = "Animais\nBrinco;Nome;Espécie;Sexo\n0001;Lua;Bovino;F\nPesagens\nBrinco;Peso;Data;Tipo\n0001;300;15/12/2026;Rotina";
  const lido = lerCsv(misto);
  assert.equal(lido.separador, ";");
  const resultado = interpretarLinhasArquivo(lido.linhas, { fonte: "csv", textoOriginal: misto });
  assert.deepEqual(resultado.itens.map(i => i.tipo), ["animal", "pesagem"]);
});

test("fixture mista CSV aceita aspas, nomes de seção acentuados e tabelas de larguras diferentes", () => {
  const texto = [
    "Animais", "Brinco,Nome,Espécie,Sexo", '00390,"Lua, ""Bela""",Bovino,F',
    "Pesagens", "Brinco,Peso,Data,Tipo,Método", "00390,312.5,15/12/2026,Rotina,Balança",
    "Vacinações", "Brinco,Vacina,Aplicação,Próxima dose", "00390,Vacina A,15/12/2026,15/01/2027",
  ].join("\r\n");
  const leitura = lerCsv(texto);
  assert.equal(leitura.separador, ",");
  const resultado = interpretarLinhasArquivo(leitura.linhas, { fonte: "csv", textoOriginal: texto });
  assert.deepEqual(resultado.itens.map(i => i.tipo), ["animal", "pesagem", "vacinacao"]);
  assert.equal(resultado.itens[0].campos.nome, 'Lua, "Bela"');
  assert.equal(resultado.itens[2].campos.data_aplicacao, "2026-12-15");
});

test("cabeçalho com coluna desconhecida mapeia só os campos reconhecidos", () => {
  const texto = "Brinco;Nome;Espécie;Sexo;Notas\n0012;Lua;Bovino;F;revisar origem";
  const lido = lerCsv(texto);
  const resultado = interpretarLinhasArquivo(lido.linhas, { fonte: "csv", textoOriginal: texto });
  const item = resultado.itens[0];
  assert.equal(item.campos.nome, "Lua");
  assert.equal(item.campos.especie, "Bovino");
  assert.equal(item.camposOriginais[4].campo, null);
  assert.equal(item.camposOriginais[4].valor, "revisar origem");
});

test("recusa delimitador ambíguo até o usuário escolher explicitamente", () => {
  const texto = "Brinco,Nome;Sexo\n0012,Lua;F";
  assert.throws(() => lerCsv(texto), erro => erro instanceof ErroCsv &&
    erro.codigo === "SEPARADOR_AMBIGUO" && erro.alternativas.length > 1);
  assert.equal(lerCsv(texto, { separador: "," }).linhas[0].celulas.length, 2);
});

test("um cabeçalho com identificador repetido suspende vínculos até aparecer cabeçalho válido", () => {
  const texto = "Brinco;Nome;Espécie;Sexo\n0012;Lua;Bovino;F\nBrinco;Nome;Brinco;Sexo\n0099;Sol;0001;M\nBrinco;Nome;Espécie;Sexo\n0013;Céu;Bovino;F";
  const lido = lerCsv(texto, { separador: ";" });
  const resultado = interpretarLinhasArquivo(lido.linhas, { fonte: "csv", textoOriginal: texto });
  const suspenso = resultado.itens.find(item => item.origem.linha === 4);
  assert.equal(suspenso.referenciaAnimal, null);
  assert.ok(suspenso.pendencias.some(p => p.codigo === "CABECALHO_AMBIGUO"));
  assert.deepEqual(resultado.itens.filter(i => i.referenciaAnimal).map(i => i.referenciaAnimal), ["0012", "0013"]);
});

test("repetição dentro do CSV mantém a linha de origem relacionada", () => {
  const texto = "Brinco;Peso;Data;Tipo;Método\n0012;350;15/12/2026;Rotina;Balança\n0012;350;15/12/2026;Rotina;Balança";
  const lido = lerCsv(texto);
  const resultado = interpretarLinhasArquivo(lido.linhas, { fonte: "csv", textoOriginal: texto });
  assert.equal(resultado.itens.length, 2);
  for (const item of resultado.itens) {
    assert.ok(item.avisos.some(aviso => aviso.linhaRelacionada === (item.origem.linha === 2 ? 3 : 2)));
  }
});

test("separador escolhido permite linha irregular para revisão, sem associação de coluna", () => {
  const texto = "Brinco;Nome;Espécie;Sexo\n0012;Lua;Bovino\n0013;Sol;Bovino;F";
  assert.throws(() => lerCsv(texto), { codigo: "SEPARADOR_NAO_IDENTIFICADO" });
  const leitura = lerCsv(texto, { separador: ";" });
  assert.equal(leitura.linhas[1].celulas.length, 3);
  const resultado = interpretarLinhasArquivo(leitura.linhas, { fonte: "csv", textoOriginal: texto });
  assert.ok(resultado.itens[0].pendencias.some(p => p.codigo === "COLUNAS_IRREGULARES"));
  assert.equal(resultado.itens[0].referenciaAnimal, null);
  assert.equal(resultado.itens[1].referenciaAnimal, "0013");
});

test("valida UTF-8, sintaxe, limites de bytes, células, colunas e linhas sem truncar", () => {
  assert.throws(() => lerCsv(new Uint8Array([0xff, 0xfe])), { codigo: "CODIFICACAO_INVALIDA" });
  assert.throws(() => lerCsv('"Brinco;Nome'), { codigo: "SINTAXE_INVALIDA" });
  assert.throws(() => lerCsv("Brinco;Nome\n" + "x".repeat(4097), { separador: ";" }), { codigo: "LIMITE_CELULA" });
  assert.throws(() => lerCsv(Array(66).fill("x").join(";"), { separador: ";" }), { codigo: "LIMITE_COLUNAS" });
  assert.throws(() => lerCsv("Brinco;Nome\n" + Array(65).fill("x").join(";")), { codigo: "LIMITE_COLUNAS" });
  assert.throws(() => lerCsv("Brinco;Nome\n" + "x".repeat(2 * 1024 * 1024), { separador: ";" }), { codigo: "LIMITE_ARQUIVO" });
  assert.throws(() => lerCsv("Brinco;Nome\n" + "x;y\n".repeat(5000), { separador: ";" }), { codigo: "LIMITE_LINHAS" });
  assert.equal(lerCsv("Brinco;Nome\n" + "x;y\n".repeat(4999), { separador: ";" }).linhas.length, 5000);
});

test("identificador incerto fica fora da conferência e a edição resolve só sua própria pendência", () => {
  const texto = "Brinco,Nome,Espécie,Sexo\n0012,Lua,Bovino,F";
  const resultado = interpretarLinhasArquivo([
    { linha: 1, celulas: ["Brinco", "Nome", "Espécie", "Sexo"].map(valor => ({ valor })) },
    { linha: 2, celulas: [
      { valor: "0012", problema: { codigo: "IDENTIFICADOR_NUMERICO_INCERTO", mensagem: "Confirme o brinco." } },
      { valor: "Lua", valorBruto: "001234", tipo: "numero", estilo: "000000", problema: { codigo: "ERRO_CELULA", mensagem: "Revise o nome." } },
      { valor: "Bovino" },
      { valor: "F" },
    ] },
  ], { fonte: "xlsx", arquivo: "rebanho.xlsx", planilha: "Animais", textoOriginal: texto,
    problemasGlobais: [{ codigo: "LINHA_OCULTA", mensagem: "Há linhas ocultas." }] });
  const item = resultado.itens[0];
  assert.equal(item.referenciaAnimal, null);
  assert.ok(item.pendencias.some(p => p.codigo === "BRINCO_INCERTO"));
  assert.equal(item.campos.nome, undefined);
  assert.ok(resultado.erros.some(p => p.codigo === "LINHA_OCULTA"));
  assert.equal(item.camposOriginais[0].valor, "0012");
  assert.deepEqual({ valorBruto: item.camposOriginais[1].valorBruto, tipo: item.camposOriginais[1].tipo,
    estilo: item.camposOriginais[1].estilo }, { valorBruto: "001234", tipo: "numero", estilo: "000000" });
  const rascunho = criarRascunho(resultado, 1);
  assert.equal(valoresEdicao(item).numero_brinco, "");
  assert.equal(valoresEdicao(item).nome, "");
  const corrigido = aplicarEdicao(rascunho, item.idLocal, { ...valoresEdicao(item), nome: "Lua Nova" }).rascunho;
  const atualizado = corrigido.local.itens[0];
  assert.equal(atualizado.referenciaAnimal, null);
  assert.equal(atualizado.campos.nome, "Lua Nova");
  assert.ok(atualizado.pendencias.some(p => p.codigo === "IDENTIFICADOR_NUMERICO_INCERTO"));
  assert.ok(!atualizado.pendencias.some(p => p.codigo === "ERRO_CELULA" && p.campo === "nome"));
  assert.ok(corrigido.local.erros.some(p => p.codigo === "LINHA_OCULTA"));
  const brincoCorrigido = aplicarEdicao(corrigido, item.idLocal,
    { ...valoresEdicao(atualizado), numero_brinco: "0012" }).rascunho.local.itens[0];
  assert.equal(brincoCorrigido.referenciaAnimal, "0012");
  assert.ok(!brincoCorrigido.pendencias.some(p => p.codigo === "IDENTIFICADOR_NUMERICO_INCERTO"));
});

test("o limite agregado recusa células cujo total materializado excede 512.000 unidades", () => {
  const linhas = [1, 2].map(linha => ({ linha, celulas: Array.from({ length: 64 }, () => ({ valor: "x".repeat(4096) })) }));
  const resultado = interpretarLinhasArquivo(linhas, { fonte: "csv", textoOriginal: "origem" });
  assert.equal(resultado.erros[0].codigo, "LIMITE_TEXTO");
  assert.equal(resultado.itens.length, 0);
});

test("recalcular relações mantém origem e problemas gerais de arquivo", () => {
  const original = interpretarLinhasArquivo([
    { linha: 1, celulas: ["Brinco", "Nome", "Espécie", "Sexo"].map(valor => ({ valor })) },
    { linha: 2, celulas: ["0012", "Lua", "Bovino", "F"].map(valor => ({ valor })) },
  ], { fonte: "csv", arquivo: "lote.csv", textoOriginal: "Brinco,Nome,Espécie,Sexo\n0012,Lua,Bovino,F",
    problemasGlobais: [{ codigo: "COLUNA_OCULTA", mensagem: "Há coluna oculta." }] });
  const atualizado = recalcularRelacoes(original, original.itens);
  assert.equal(atualizado.fonte, "csv");
  assert.equal(atualizado.arquivo, "lote.csv");
  assert.ok(atualizado.erros.some(p => p.codigo === "COLUNA_OCULTA"));
});
