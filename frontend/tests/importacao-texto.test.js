import test from "node:test";
import assert from "node:assert/strict";
import { interpretarTexto } from "../src/utils/importacao/interpretarTexto.js";

const ler = (texto) => interpretarTexto(texto).itens;
const pendente = (item, codigo, campo) => item.pendencias.some(
  (p) => p.codigo === codigo && (!campo || p.campo === campo),
);
const aviso = (item, codigo) => item.avisos.find((a) => a.codigo === codigo);

test("A — preserva as três pesagens e indica a linha repetida e o tipo ausente", () => {
  const { itens, resumo } = interpretarTexto([
    "Brinco;Peso;Data",
    "0012;350,5;15/12/2026",
    "0013;420;15/12/2026",
    "0012;350,5;15/12/2026",
  ].join("\n"));
  assert.deepEqual(resumo, { total: 3, porTipo: { pesagem: 3 }, comPendencias: 3, comAvisos: 2 });
  assert.deepEqual(itens.map((i) => i.referenciaAnimal), ["0012", "0013", "0012"]);
  assert.deepEqual(itens[0].campos, { numero_brinco: "0012", peso_kg: 350.5, data_pesagem: "2026-12-15" });
  assert.equal(itens[0].camposOriginais[1].valor, "350,5");
  assert.ok(itens.every((i) => pendente(i, "CAMPO_AUSENTE", "tipo_pesagem")));
  assert.equal(aviso(itens[2], "LINHA_REPETIDA").linhaRelacionada, 2);
  assert.equal(aviso(itens[0], "POSSIVEL_DUPLICIDADE").linhaRelacionada, 4);
  assert.deepEqual(itens[1].avisos, []);
});

test("B — sexo e peso cadastral sem presumir raça, espécie ou nascimento", () => {
  const itens = ler("Brinco 0045 - Nelore - Fêmea - 280 kg\nBrinco 0046 - Macho - 14 meses");
  assert.deepEqual(itens.map((i) => i.tipo), ["animal", "animal"]);
  assert.deepEqual(itens[0].campos, { numero_brinco: "0045", sexo: "F", peso: 280 });
  assert.deepEqual(itens[1].campos, { numero_brinco: "0046", sexo: "M" });
  assert.equal(itens[0].camposOriginais[1].valor, "Nelore");
  assert.ok(pendente(itens[0], "NAO_RECONHECIDO"));
  assert.ok(pendente(itens[1], "IDADE_INFORMADA"));
  assert.ok(itens.every((i) => pendente(i, "CAMPO_AUSENTE", "nome") && pendente(i, "CAMPO_AUSENTE", "especie")));
});

test("C — aplicações candidatas sem IDs nem próxima dose inferida", () => {
  const itens = ler("Vacinação\nBrinco 0012 - Vacina A - 10/12/2026\nBrinco 0013 - Vacina A - 10/12/2026");
  assert.deepEqual(itens.map((i) => i.referenciaAnimal), ["0012", "0013"]);
  for (const i of itens) {
    assert.equal(i.tipo, "vacinacao");
    assert.equal(i.referenciaVacina, "Vacina A");
    assert.deepEqual(i.campos, { numero_brinco: i.referenciaAnimal, vacina: "Vacina A", data_aplicacao: "2026-12-10" });
    assert.equal(i.situacao, "interpretado");
  }
});

test("D — mantém linhas incertas independentes sem corrigir letras ou inventar valores", () => {
  const texto = "Brinco 00I2\nPeso ilegível\nData 03/04/26";
  const itens = ler(texto);
  assert.deepEqual(itens.map((i) => i.textoOriginal), texto.split("\n"));
  assert.equal(itens[0].referenciaAnimal, "00I2");
  assert.ok(pendente(itens[0], "BRINCO_INCERTO"));
  assert.ok(pendente(itens[1], "PESO_INVALIDO"));
  assert.ok(pendente(itens[2], "DATA_INVALIDA"));
  assert.deepEqual(itens[1].campos, {});
  assert.deepEqual(itens[2].campos, {});
  assert.ok(itens.every((i) => i.situacao === "revisar"));
});

test("E — um cadastro e dois eventos históricos distintos ligados por texto", () => {
  const texto = [
    "Animais", "Brinco;Nome;Espécie;Sexo", "0007;Estrela;Bovino;F", "",
    "Pesagens", "Brinco;Peso;Data;Tipo", "0007;280;10/10/2026;Rotina", "0007;310;10/11/2026;Rotina",
  ].join("\n");
  const { itens, resumo } = interpretarTexto(texto);
  assert.deepEqual(resumo.porTipo, { animal: 1, pesagem: 2 });
  assert.deepEqual(itens.map((i) => i.origem.linha), [3, 7, 8]);
  assert.deepEqual(itens.slice(1).map((i) => i.campos.peso_kg), [280, 310]);
  assert.ok(itens.every((i) => i.referenciaAnimal === "0007" && !("animal_id" in i.campos)));
  assert.equal(resumo.comAvisos + resumo.comPendencias, 0);
});

test("brincos são textos exatos, inclusive espaços internos, hífen, caixa e notação científica aparente", () => {
  const valores = ["0012", "12", "ABC-012", "abc-012", "A  B", "01E2"];
  const itens = ler("Brinco;Sexo\n" + valores.map((b) => "  " + b + "  ;M").join("\n"));
  assert.deepEqual(itens.map((i) => i.referenciaAnimal), valores);
  assert.equal(itens[0].camposOriginais[0].valor, "  0012  ");
  assert.ok(itens.every((i) => !i.avisos.length && !pendente(i, "BRINCO_INCERTO")));
});

test("rótulos com dois pontos, acentos, caixa e espaços não alteram os valores originais", () => {
  const [item] = ler("Nº Brinco: 0012 | Nome do animal: Estrela | Sexo: Femea | RAÇA: Nelore | especie: Bovino");
  assert.deepEqual(item.campos, { numero_brinco: "0012", nome: "Estrela", sexo: "F", raca: "Nelore", especie: "Bovino" });
  assert.equal(item.camposOriginais[1].valor, " Estrela ");
  assert.equal(item.situacao, "interpretado");
});

test("calendário brasileiro e ISO, ano bissexto e datas impossíveis ou incompletas", () => {
  const valores = ["29/02/2024", "2024-02-29", "29/02/2025", "31/02/2026", "03/04/26", "2026-13-15", "15/12", "2026-04-31"];
  const itens = ler("Brinco;Nascimento\n" + valores.map((v, n) => n + ";" + v).join("\n"));
  assert.deepEqual(itens.slice(0, 2).map((i) => i.campos.data_nascimento), ["2024-02-29", "2024-02-29"]);
  assert.ok(itens.slice(2).every((i) => pendente(i, "DATA_INVALIDA") && !i.campos.data_nascimento));
});

test("BOM, CRLF, linhas vazias, tabulações e cabeçalhos repetidos mantêm a origem", () => {
  const titulo = "NÚMERO  DO  BRINCO\tPeso (kg)\tData da Pesagem\tTipo de Pesagem\tMétodo\tObservacao";
  const texto = "\uFEFF" + titulo + "\r\n0\t350.5\t2026-12-15\tPré-desmama\tBalança\tok\r\n\r\n" + titulo + "\r\n1\t420\t2026-12-16\tRotina\t\t";
  const { itens, textoOriginal } = interpretarTexto(texto);
  assert.equal(textoOriginal, texto);
  assert.deepEqual(itens.map((i) => [i.origem.linha, i.origem.linhaCabecalho]), [[2, 1], [5, 4]]);
  assert.deepEqual(itens[0].campos, { numero_brinco: "0", peso_kg: 350.5, data_pesagem: "2026-12-15", tipo_pesagem: "PRE_DESMAMA", metodo: "BALANCA", observacao: "ok" });
  assert.equal(itens[1].campos.metodo, undefined);
});

test("campos de data e nome dependem da seção, e mudança de separador não desloca colunas", () => {
  const itens = ler("Vacinações:\nBrinco;Nome;Data;Próxima dose\n01;Vacina A;10/12/2026;10/01/2027\nPesagens\nBrinco\tPeso kg\tData\tTipo\n01\t350\t10/12/2026\tRotina");
  assert.equal(itens[0].referenciaVacina, "Vacina A");
  assert.equal(itens[0].campos.proxima_dose, "2027-01-10");
  assert.equal(itens[1].campos.data_pesagem, "2026-12-10");
  assert.deepEqual(itens.map((i) => i.avisos), [[], []]);
});

test("campos genéricos sem contexto e colunas desconhecidas ficam para revisão", () => {
  const [item] = ler("Nome;Data;Tipo;Outro\nLua;2026-01-01;X;observação livre");
  assert.equal(item.tipo, "indefinido");
  assert.ok(pendente(item, "CAMPO_AMBIGUO", "data"));
  assert.ok(pendente(item, "CAMPO_AMBIGUO", "nome_generico"));
  assert.ok(pendente(item, "NAO_RECONHECIDO"));
  assert.equal(item.camposOriginais[3].valor, "observação livre");
});

test("células vazias preservam posição, contagens irregulares não recebem mapeamento arriscado", () => {
  const [vazio, curto, longo] = ler("Brinco;Peso;Data\n012;;15/12/2026\n013;15/12/2026\n014;350;15/12/2026;extra");
  assert.ok(pendente(vazio, "CAMPO_AUSENTE", "peso_kg"));
  assert.equal(vazio.campos.data_pesagem, "2026-12-15");
  for (const i of [curto, longo]) {
    assert.ok(pendente(i, "COLUNAS_IRREGULARES"));
    assert.deepEqual(i.campos, {});
  }
  assert.equal(longo.camposOriginais[3].valor, "extra");
});

test("cabeçalhos duplicados não sobrescrevem valores", () => {
  const [item] = ler("Brinco;Nº brinco;Peso;Data\n01;02;500;10/10/2026");
  assert.equal(item.referenciaAnimal, null);
  assert.ok(pendente(item, "CAMPO_REPETIDO", "numero_brinco"));
  assert.deepEqual(item.camposOriginais.slice(0, 2).map((o) => o.valor), ["01", "02"]);
});

test("reconhece pesos sem decidir unidade ausente nem converter outras unidades", () => {
  const valores = ["350", "350,5", "350.5", "350 kg", "350,50 kg", "3.500", "1,000.50", "100 lb", "ilegível"];
  const itens = ler("Pesagens\nBrinco;Peso\n" + valores.map((v, n) => n + ";" + v).join("\n"));
  assert.deepEqual(itens.slice(0, 5).map((i) => i.campos.peso_kg), [350, 350.5, 350.5, 350, 350.5]);
  assert.ok(itens.slice(5, 7).every((i) => pendente(i, "PESO_AMBIGUO")));
  assert.ok(itens.slice(7).every((i) => pendente(i, "PESO_INVALIDO")));
  assert.ok(itens.every((i) => pendente(i, "CAMPO_AUSENTE", "data_pesagem")));
  assert.ok(pendente(ler("Brinco: 01 | Peso: 350")[0], "PESO_SEM_CONTEXTO"));
});

test("vacina mencionada isoladamente não comprova aplicação", () => {
  const [item] = ler("Vacina: Vacina A");
  assert.ok(pendente(item, "APLICACAO_INCERTA"));
  assert.equal(item.campos.data_aplicacao, undefined);
  assert.equal(item.referenciaVacina, "Vacina A");
});

test("eventos equivalentes normalizados recebem aviso mesmo com texto diferente", () => {
  const itens = ler([
    "Brinco;Nome da vacina;Data de aplicação", "02;A;02/01/2026", "02;A;2026-01-02", "02;A;03/01/2026",
    "Brinco;Peso;Data;Tipo", "02;350,5;02/01/2026;Rotina", "02;350.50;2026-01-02;ROTINA",
    "02;351;02/01/2026;Rotina", "02;350,5;03/01/2026;Rotina",
  ].join("\n"));
  assert.equal(aviso(itens[1], "POSSIVEL_DUPLICIDADE").linhaRelacionada, 2);
  assert.equal(aviso(itens[4], "POSSIVEL_DUPLICIDADE").linhaRelacionada, 6);
  assert.ok(itens.every((i) => !aviso(i, "LINHA_REPETIDA")));
  for (const indice of [2, 5, 6]) assert.deepEqual(itens[indice].avisos, []);
});

test("cadastros com mesmo brinco distinguem complemento e conflito", () => {
  const [a, b, c] = ler("Brinco;Nome;Sexo\n01;Lua;F\n01;;F\n01;Sol;F");
  assert.equal(aviso(b, "MESMO_BRINCO").linhaRelacionada, 2);
  assert.ok(!pendente(b, "CADASTRO_CONFLITANTE"));
  for (const i of [a, c]) assert.ok(pendente(i, "CADASTRO_CONFLITANTE", "nome"));
});

test("sem brinco não há correspondência, mesmo quando a linha se repete", () => {
  const itens = ler("Brinco;Peso;Data\n;310;01/01/2026\n;310;01/01/2026\nBrinco;Sexo\n;M\n;F");
  assert.equal(itens.length, 4);
  assert.ok(itens.every((i) => i.referenciaAnimal === null && !aviso(i, "POSSIVEL_DUPLICIDADE") && !aviso(i, "MESMO_BRINCO")));
  assert.ok(pendente(itens[0], "CAMPO_AUSENTE", "numero_brinco"));
  assert.ok(aviso(itens[1], "LINHA_REPETIDA"));
});

test("cadastro e pesagem explícita compartilham apenas a origem e o brinco", () => {
  const [animal, evento] = ler("Brinco;Nome do animal;Sexo;Espécie;Peso;Data da pesagem;Tipo\n01;Lua;F;Bovina;380;20/05/2026;Rotina");
  assert.deepEqual(animal.origem, evento.origem);
  assert.notEqual(animal.idLocal, evento.idLocal);
  assert.deepEqual(animal.campos, { numero_brinco: "01", nome: "Lua", sexo: "F", especie: "Bovina" });
  assert.deepEqual(evento.campos, { numero_brinco: "01", peso_kg: 380, data_pesagem: "2026-05-20", tipo_pesagem: "ROTINA" });
});

test("linhas desconhecidas e tabelas sem cabeçalho mantêm a informação", () => {
  const [a, b] = ler("conteúdo não identificado\nX;Y;Z");
  assert.equal(a.tipo, "indefinido");
  assert.ok(pendente(a, "NAO_RECONHECIDO"));
  assert.equal(a.textoOriginal, "conteúdo não identificado");
  assert.ok(pendente(b, "SEM_CABECALHO"));
  assert.equal(b.camposOriginais.length, 3);
});

test("texto vazio não produz registros", () => {
  for (const texto of ["", "\n \r\n\t", "\uFEFF"]) {
    const { itens, resumo, erros } = interpretarTexto(texto);
    assert.deepEqual(itens, []);
    assert.equal(resumo.total, 0);
    assert.deepEqual(erros, []);
  }
});

test("limites recusam o texto inteiro sem prévia parcial nem perda do original", () => {
  for (const [texto, codigo] of [
    ["a".repeat(512001), "LIMITE_TEXTO"],
    ["a\n".repeat(5000), "LIMITE_LINHAS"],
    ["Brinco 01\n" + "a".repeat(4097), "LIMITE_LINHA"],
    ["a;".repeat(64), "LIMITE_COLUNAS"],
  ]) {
    const saida = interpretarTexto(texto);
    assert.deepEqual(saida.itens, []);
    assert.equal(saida.erros[0].codigo, codigo);
    assert.equal(saida.textoOriginal, texto);
  }
});

test("HTML, JavaScript e fórmulas ficam inertes sem rede, log ou alteração global", (t) => {
  const log = t.mock.method(console, "log", () => assert.fail("log indevido"));
  const rede = t.mock.method(globalThis, "fetch", () => assert.fail("acesso à rede"));
  const texto = "Brinco;Nome;Sexo\nA;<script>globalThis.injetado = 1</script>;F\nB;=SOMA(1+2);M";
  const [a, b] = ler(texto);
  assert.equal(globalThis.injetado, undefined);
  assert.equal(a.campos.nome, "<script>globalThis.injetado = 1</script>");
  assert.equal(b.campos.nome, "=SOMA(1+2)");
  assert.equal(log.mock.callCount() + rede.mock.callCount(), 0);
});

test("resultado determinístico e serializável sem estado de chamadas anteriores", () => {
  const texto = "Brinco;Peso;Data\nA;42;01/01/2026\nA;42;01/01/2026";
  const saida = interpretarTexto(texto);
  interpretarTexto("Vacinação\nBrinco A - Vacina B - 01/01/2026");
  assert.deepEqual(interpretarTexto(texto), saida);
  assert.deepEqual(JSON.parse(JSON.stringify(saida)), saida);
});

test("5.000 linhas com repetições distantes conservam referências de tamanho limitado", () => {
  const linhas = Array.from({ length: 4999 }, (_, n) => (n === 1 ? "042" : "0042") + ";M");
  const itens = ler("Brinco;Sexo\n" + linhas.join("\n"));
  assert.equal(itens.length, 4999);
  assert.equal(aviso(itens.at(-1), "MESMO_BRINCO").linhaRelacionada, 2);
  assert.deepEqual(itens[1].avisos, []);
  assert.ok(itens.every((i) => i.avisos.length <= 2));
});

test("nome genérico sob Vacinação continua sendo vacina mesmo sem próxima dose", () => {
  const [vacina, pesagem] = ler("Vacinação\nBrinco;Nome;Data\n01;A;01/01/2026\nBrinco;Peso;Data\n02;300;01/01/2026");
  assert.equal(vacina.tipo, "vacinacao");
  assert.equal(vacina.referenciaVacina, "A");
  assert.equal(vacina.campos.data_aplicacao, "2026-01-01");
  assert.equal(pesagem.tipo, "pesagem");
});

test("valor textual igual a rótulo não inicia outro cabeçalho", () => {
  const itens = ler("Brinco;Peso;Data\nPeso;325;10/12/2026\n012;500;10/12/2026");
  assert.deepEqual(itens.map((i) => i.referenciaAnimal), ["Peso", "012"]);
  assert.deepEqual(itens.map((i) => i.campos.peso_kg), [325, 500]);
  assert.equal(ler("Brinco A:01 - Fêmea")[0].referenciaAnimal, "A:01");
});

test("colunas mistas vazias não criam candidatos sem dados", () => {
  const itens = ler("Animais\nBrinco;Nome;Espécie;Sexo;Peso;Data da pesagem;Tipo\n00;Lua;Bovino;F;;;\n02;;;;312;01/01/2025;Rotina");
  assert.deepEqual(itens.map((i) => i.tipo), ["animal", "pesagem"]);
  assert.equal(itens[0].campos.nome, "Lua");
  assert.equal(itens[1].campos.peso_kg, 312);
  assert.ok(itens.every((i) => i.situacao === "interpretado"));
});

test("2.1.1 — brinco rotulado com hífen não fornece o sexo ausente", () => {
  const texto = "Brinco: AB - F | Nome: Lua | Espécie: Bovino";
  const [item] = ler(texto);
  assert.equal(item.campos.numero_brinco, "AB - F");
  assert.equal(item.referenciaAnimal, "AB - F");
  assert.equal(item.textoOriginal, texto);
  assert.deepEqual(item.campos, { numero_brinco: "AB - F", nome: "Lua", especie: "Bovino" });
  assert.ok(pendente(item, "CAMPO_AUSENTE", "sexo"));
  assert.equal(item.situacao, "revisar");
});

test("2.1.1 — barras delimitam valores rotulados, inclusive nomes e observações com hífen", () => {
  for (const [brinco, nome] of [["AB - 012", "Lua"], ["0012", "Estrela - Sul"], ["0012", "Lua"]]) {
    const [item] = ler("Brinco: " + brinco + " | Nome: " + nome + " | Espécie: Bovino | Sexo: F");
    assert.deepEqual(item.campos, { numero_brinco: brinco, nome, especie: "Bovino", sexo: "F" });
    assert.equal(item.situacao, "interpretado");
  }
  const [evento] = ler("Brinco: 01 | Peso: 350 | Data da pesagem: 2026-12-15 | Observação: Sul - F");
  assert.equal(evento.campos.observacao, "Sul - F");
  assert.equal(evento.camposOriginais.length, 4);
  const [misto] = ler("Origem: Norte | Brinco: AB - F | Nome: Lua | Espécie: Bovino");
  assert.equal(misto.referenciaAnimal, "AB - F");
  assert.ok(pendente(misto, "CAMPO_AUSENTE", "sexo"));
});

test("2.1.1 — hífen ambíguo após rótulo isolado não inventa outro campo", () => {
  const [item] = ler("Brinco: AB - F");
  assert.equal(item.referenciaAnimal, "AB - F");
  assert.equal(item.campos.sexo, undefined);
  assert.equal(item.situacao, "revisar");
});

test("2.1.2 — dois valores semelhantes a rótulos não substituem o cabeçalho ativo", () => {
  const itens = ler("Brinco;Nome;Espécie;Sexo\n0012;Lua;Bovino;F\nNome;Brinco;Bovino;F\n0023;Sol;Bovino;M");
  assert.equal(itens.length, 3);
  assert.deepEqual(itens.map((i) => [i.origem.linha, i.origem.linhaCabecalho, i.referenciaAnimal, i.campos.nome]), [
    [2, 1, "0012", "Lua"], [3, 1, "Nome", "Brinco"], [4, 1, "0023", "Sol"],
  ]);
  assert.equal(itens[1].textoOriginal, "Nome;Brinco;Bovino;F");
  assert.ok(pendente(itens[1], "CABECALHO_AMBIGUO"));
  assert.equal(itens[1].situacao, "revisar");
  assert.equal(itens[2].situacao, "interpretado");
});

test("2.1.2 — respeita cabeçalho repetido, desconhecidos, reordenação e mudança de tabela", () => {
  const itens = ler([
    "Brinco;Nome;Espécie;Sexo;Origem", "Nome;Lua;Bovino;F;Sul",
    "Brinco;Nome;Especie;Sexo;Origem", "AA;Foz;Bovino;M;Sul",
    "Nome;Brinco;Sexo;Espécie;Origem", "Sol;BB;F;Bovino;Norte",
    "Peso;Data;Brinco;Tipo", "310;15/12/2026;BB;Rotina",
    "Vacinações", "Brinco;Vacina;Aplicação;Extra", "AA;A;15/12/2026;x",
  ].join("\n"));
  assert.deepEqual(itens.map((i) => [i.origem.linha, i.origem.linhaCabecalho, i.referenciaAnimal]), [
    [2, 1, "Nome"], [4, 3, "AA"], [6, 5, "BB"], [8, 7, "BB"], [11, 10, "AA"],
  ]);
  assert.equal(itens[2].campos.nome, "Sol");
  assert.ok(pendente(itens[2], "NAO_RECONHECIDO"));
  assert.equal(itens[3].campos.peso_kg, 310);
  assert.equal(itens[4].referenciaVacina, "A");
});

const tabelaPesagens = "Brinco;Peso;Data;Tipo;Método\n";

function conferirPares(pares) {
  const itens = ler(tabelaPesagens + pares.map((par) => "0012;350;15/12/2026;" + par).join("\n"));
  assert.equal(itens.length, pares.length);
  for (const item of itens) {
    const avisos = item.avisos.filter((a) => a.codigo === "POSSIVEL_DUPLICIDADE");
    assert.equal(avisos.length, 1, "Linha " + item.origem.linha);
    const outro = itens[avisos[0].linhaRelacionada - 2];
    assert.ok(outro && outro !== item);
    for (const campo of ["tipo_pesagem", "metodo"]) {
      if (item.campos[campo] && outro.campos[campo]) assert.equal(item.campos[campo], outro.campos[campo]);
    }
    assert.equal(pendente(item, "CAMPO_AUSENTE", "tipo_pesagem"), !item.campos.tipo_pesagem);
  }
  return itens;
}

test("2.1.3 — método e tipo ausentes não ocultam pesagens compatíveis em nenhuma ordem", () => {
  const pares = ["Rotina;Balança", "Rotina;", ";"];
  for (const ordem of [pares, pares.toReversed(), [pares[1], pares[0], pares[2]]]) {
    const itens = conferirPares(ordem);
    assert.ok(itens.every((i) => aviso(i, "POSSIVEL_DUPLICIDADE").comparacao === "incompleta"));
    assert.deepEqual(itens.map((i) => i.campos.metodo), ordem.map((par) => par.endsWith("Balança") ? "BALANCA" : undefined));
  }
});

test("2.1.3 — compatibilidade não é transitiva, inclusive com ausências cruzadas", () => {
  const completos = ["Rotina;Balança", "Desmama;Fita"];
  for (const ordem of [[";", ...completos], [...completos, ";"], ["Rotina;", ";Balança", "Desmama;Balança"]]) {
    conferirPares(ordem);
  }
});

test("2.1.3 — brinco, peso, data e complementos divergentes impedem correspondências falsas", () => {
  const itens = ler(tabelaPesagens + [
    "0012;350;15/12/2026;Rotina;Balança", "0012;350;15/12/2026;Rotina;Fita",
    "0012;350;15/12/2026;Desmama;Balança", "12;350;15/12/2026;;",
    "0012;351;15/12/2026;;", "0012;350;16/12/2026;;",
  ].join("\n"));
  assert.equal(itens.length, 6);
  assert.ok(itens.every((i) => !aviso(i, "POSSIVEL_DUPLICIDADE")));
  const iguais = conferirPares(["Rotina;Balança", "ROTINA;BALANCA"]);
  assert.ok(iguais.every((i) => aviso(i, "POSSIVEL_DUPLICIDADE").comparacao === "equivalente"));
});

function conferirConflitos(itens, campo) {
  for (const item of itens) {
    const conflitos = item.pendencias.filter((p) => p.codigo === "CADASTRO_CONFLITANTE" && p.campo === campo);
    assert.equal(conflitos.length, item.campos[campo] === undefined ? 0 : 1, campo + " na linha " + item.origem.linha);
    if (conflitos.length) {
      const outro = itens[conflitos[0].linhaRelacionada - 2];
      assert.equal(outro.referenciaAnimal, item.referenciaAnimal);
      assert.notEqual(outro.campos[campo], undefined);
      assert.notEqual(outro.campos[campo], item.campos[campo]);
    }
  }
}

test("2.1.4 — todo nome informado aponta para um valor divergente, sem conflitar com raça omitida", () => {
  for (const nomes of [["Lua", "Sol", "Lua"], ["Lua", "Lua", "Sol"], ["Lua", "Sol", "Estrela"], ["Lua", "", "Sol"]]) {
    const itens = ler("Brinco;Nome;Sexo;Raça\n" + nomes.map((nome, n) => "01;" + nome + ";F;" + (n === 2 ? "Nelore" : "")).join("\n"));
    assert.equal(itens.length, 3);
    conferirConflitos(itens, "nome");
    assert.ok(itens.every((i) => aviso(i, "MESMO_BRINCO") && !pendente(i, "CADASTRO_CONFLITANTE", "raca")));
  }
});

test("2.1.4 — informações complementares não conflitam e divergências são independentes por campo", () => {
  const cabecalho = "Brinco;Nome;Sexo;Raça\n";
  const complementos = ler(cabecalho + "01;Lua;;\n01;;F;\n01;;;Nelore");
  assert.ok(complementos.every((i) => aviso(i, "MESMO_BRINCO") && !pendente(i, "CADASTRO_CONFLITANTE")));
  const itens = ler(cabecalho + "01;Lua;F;Nelore\n01;Lua;M;Angus\n01;Sol;F;Nelore");
  for (const campo of ["nome", "sexo", "raca"]) conferirConflitos(itens, campo);
});

test("2.1.4 — milhares de ocorrências do mesmo brinco mantêm uma referência por campo conflitante", () => {
  const linhas = Array.from({ length: 4999 }, (_, n) => n === 4998 ? "01;Sol;F" : "01;Lua;F");
  const itens = ler("Brinco;Nome;Sexo\n" + linhas.join("\n"));
  assert.equal(itens.length, 4999);
  conferirConflitos(itens, "nome");
  assert.ok(itens.every((i) => i.pendencias.length === 2 && i.avisos.length <= 2));
});

test("2.2 A — a coluna desconhecida não impede a troca de nome e brinco", () => {
  const itens = ler("Brinco;Nome;Espécie;Sexo\n0012;Lua;Bovino;F\nNome;Brinco;Espécie;Gênero\nSol;0023;Bovino;M");
  const sol = itens.at(-1);
  assert.equal(sol.referenciaAnimal, "0023");
  assert.equal(sol.campos.nome, "Sol");
  assert.equal(sol.campos.sexo, undefined);
  assert.equal(sol.origem.linhaCabecalho, 3);
  assert.deepEqual(sol.camposOriginais[3], { rotulo: "Gênero", campo: null, valor: "M" });
  assert.ok(pendente(sol, "NAO_RECONHECIDO"));
  assert.equal(sol.situacao, "revisar");
});

test("2.2 B — sinônimos mantêm a identidade das colunas em outra ordem", () => {
  const itens = ler("Brinco;Nome;Origem\n0012;Lua;Sul\nNome;Nº Brinco;Origem\nSol;0023;Norte");
  const sol = itens.at(-1);
  assert.equal(sol.referenciaAnimal, "0023");
  assert.equal(sol.campos.nome, "Sol");
  assert.equal(sol.camposOriginais[1].rotulo, "Nº Brinco");
  assert.deepEqual(sol.camposOriginais[2], { rotulo: "Origem", campo: null, valor: "Norte" });
  assert.ok(pendente(sol, "NAO_RECONHECIDO"));
  assert.equal(itens.length, 2);
});

test("2.2 C — mudança de modalidade com coluna extra não usa a vacina como peso", () => {
  const itens = ler("Brinco;Peso;Data;Extra\n0012;310;10/12/2026;x\nBrinco;Vacina;Aplicação;Lote\n0013;A;12/12/2026;Sul");
  const vacina = itens.at(-1);
  assert.equal(vacina.tipo, "vacinacao");
  assert.equal(vacina.referenciaAnimal, "0013");
  assert.equal(vacina.referenciaVacina, "A");
  assert.equal(vacina.campos.data_aplicacao, "2026-12-12");
  assert.equal(vacina.campos.peso_kg, undefined);
  assert.ok(!pendente(vacina, "PESO_INVALIDO"));
  assert.equal(vacina.camposOriginais[3].valor, "Sul");
  assert.equal(vacina.situacao, "revisar");
});

test("2.2 D — preserva a troca de vacina e brinco sem deduzir a data da dose", () => {
  const itens = ler("Brinco;Vacina;Aplicação\n0012;A;01/01/2026\nVacina;Brinco;Data da dose\nA;0013;01/02/2026");
  const vacina = itens.at(-1);
  assert.equal(vacina.referenciaAnimal, "0013");
  assert.equal(vacina.referenciaVacina, "A");
  assert.equal(vacina.campos.data_aplicacao, undefined);
  assert.deepEqual(vacina.camposOriginais[2], { rotulo: "Data da dose", campo: null, valor: "01/02/2026" });
  assert.ok(pendente(vacina, "NAO_RECONHECIDO"));
  assert.equal(vacina.situacao, "revisar");
});

test("2.2 E — valores de dados ao lado de rótulos preservam o mapeamento anterior", () => {
  const itens = ler("Brinco;Nome;Espécie;Sexo\n0012;Lua;Bovino;F\nNome;Brinco;Bovino;F\n0023;Sol;Bovino;M");
  assert.deepEqual(itens.map((i) => i.origem.linha), [2, 3, 4]);
  assert.ok(pendente(itens[1], "CABECALHO_AMBIGUO"));
  assert.equal(itens[1].textoOriginal, "Nome;Brinco;Bovino;F");
  assert.equal(itens[2].origem.linhaCabecalho, 1);
  assert.equal(itens[2].referenciaAnimal, "0023");
  assert.equal(itens[2].campos.nome, "Sol");
});

for (const [caso, texto] of [
  ["F", "Brinco: 0012 - Nome: Lua - Espécie: Bovino - Sexo: F"],
  ["G", "Brinco: 0012 - Nome: Lua | Espécie: Bovino | Sexo: F"],
]) {
  test("2.2 " + caso + " — hífen antes de rótulo reconhecido delimita outro campo", () => {
    const [animal] = ler(texto);
    assert.deepEqual(animal.campos, { numero_brinco: "0012", nome: "Lua", especie: "Bovino", sexo: "F" });
    assert.equal(animal.situacao, "interpretado");
    assert.equal(animal.textoOriginal, texto);
  });
}

test("2.2 H — hífens internos preservados em identificadores e nomes", () => {
  const [a, b] = ler("Brinco: AB - F | Nome: Lua | Espécie: Bovino\nBrinco: AB - 012 | Nome: Estrela - Sul | Espécie: Bovino | Sexo: F");
  assert.equal(a.referenciaAnimal, "AB - F");
  assert.equal(a.campos.sexo, undefined);
  assert.ok(pendente(a, "CAMPO_AUSENTE", "sexo"));
  assert.equal(b.referenciaAnimal, "AB - 012");
  assert.equal(b.campos.nome, "Estrela - Sul");
  assert.equal(b.situacao, "interpretado");
});

test("2.2 I — dois-pontos em célula textual preservam ambas as linhas e a tabela", () => {
  for (const separador of [";", "\t"]) {
    const texto = "Brinco;Nome;Espécie;Sexo\nPeso:123;Lua;Bovino;F\n0012;Sol;Bovino;M".replaceAll(";", separador);
    const itens = ler(texto);
    assert.deepEqual(itens.map((i) => [i.referenciaAnimal, i.campos.nome, i.origem.linhaCabecalho]), [
      ["Peso:123", "Lua", 1], ["0012", "Sol", 1],
    ]);
    assert.ok(itens.every((i) => i.situacao === "interpretado"));
  }
});

test("2.2 J — texto semiestruturado com ou sem dois-pontos não vira um brinco longo", () => {
  for (const inicio of ["Brinco ", "Brinco: "]) {
    const texto = inicio + "0045 - Nelore - Fêmea - 280 kg";
    const [animal] = ler(texto);
    assert.equal(animal.referenciaAnimal, "0045");
    assert.equal(animal.campos.sexo, "F");
    assert.equal(animal.campos.peso, 280);
    assert.equal(animal.textoOriginal, texto);
    assert.ok(pendente(animal, "NAO_RECONHECIDO"));
  }
  const [vacina] = ler("Vacinação\nBrinco: 0012 - Vacina A - 10/12/2026");
  assert.equal(vacina.referenciaAnimal, "0012");
  assert.equal(vacina.referenciaVacina, "Vacina A");
  assert.equal(vacina.campos.data_aplicacao, "2026-12-10");
});

test("2.2 matriz — delimitadores, sinônimos e posições em três modalidades", () => {
  for (const separador of [";", "\t"]) {
    for (const inverter of [false, true]) {
      const linha = (a, b, ...resto) => (inverter ? [b, a, ...resto] : [a, b, ...resto]).join(separador);
      const itens = ler([
        linha("Brinco", "Nome", "Espécie", "Sexo"), linha("Peso:01", "Lua", "Bovino", "F"),
        linha("Peso (kg)", "Nº Brinco", "Data da pesagem", "Extra"), linha("325", "0020", "15/01/2026", "X"),
        linha("Número do brinco", "Nome da vacina", "Data de aplicação", "Origem"), linha("0030", "B", "16/01/2026", "Sul"),
        linha("Nome do animal", "Brinco", "Especie", "Sexo"), linha("Luz", "0040", "Bovino", "F"),
      ].join("\n"));
      assert.deepEqual(itens.map((i) => [i.tipo, i.referenciaAnimal, i.origem.linhaCabecalho]), [
        ["animal", "Peso:01", 1], ["pesagem", "0020", 3], ["vacinacao", "0030", 5], ["animal", "0040", 7],
      ]);
      assert.equal(itens[1].campos.peso_kg, 325);
      assert.equal(itens[2].referenciaVacina, "B");
      assert.equal(itens[3].campos.nome, "Luz");
    }
  }
});

test("2.2 estrutura duvidosa suspende associações até cabeçalho ou seção inequívoca", () => {
  for (const retomada of ["Nome;Brinco;Espécie;Sexo", "Animais\nNome;Brinco;Espécie;Sexo"]) {
    const itens = ler([
      "Brinco;Nome;Espécie;Sexo", "001;Lua;Bovino;F", "Nome;Brinco;Grupo;Setor",
      "Sol;002;Bovino;M", "Luz;003;Bovino;F", retomada, "Céu;004;Bovino;F",
    ].join("\n"));
    assert.equal(itens.length, 5);
    for (const item of itens.slice(1, 4)) {
      assert.equal(item.situacao, "revisar");
      assert.equal(item.referenciaAnimal, null);
      assert.ok(pendente(item, "CABECALHO_AMBIGUO"));
    }
    assert.equal(itens[2].textoOriginal, "Sol;002;Bovino;M");
    assert.equal(itens.at(-1).referenciaAnimal, "004");
    assert.equal(itens.at(-1).situacao, "interpretado");
  }
});

test("2.2 delimitador interno não substitui o separador de uma tabela ativa", () => {
  const itens = ler("Brinco;Nome;Espécie;Sexo\n01;Lua\tSul;Bovino;F\n02;Estrela | Nome: Sul;Bovino;F");
  assert.deepEqual(itens.map((i) => [i.referenciaAnimal, i.campos.nome]), [
    ["01", "Lua\tSul"], ["02", "Estrela | Nome: Sul"],
  ]);
  const [rotulado] = ler("Brinco: 01 | Peso: 350 | Data da pesagem: 2026-12-15 | Observação: Sul; tarde");
  assert.equal(rotulado.referenciaAnimal, "01");
  assert.equal(rotulado.campos.observacao, "Sul; tarde");
});

test("2.2 evidência insuficiente não reaproveita posições nem produz brinco confiável", () => {
  for (const coluna of ["", "Grupo 2", "1º grupo"]) {
    const itens = ler("Brinco;Nome;Espécie;Sexo\n01;Lua;Bovino;F\nNome;Brinco;Espécie;" + coluna + "\nSol;002;Bovino;M");
    const ultimo = itens.at(-1);
    assert.equal(ultimo.situacao, "revisar");
    assert.ok(ultimo.referenciaAnimal === null || ultimo.referenciaAnimal === "002");
    assert.equal(ultimo.textoOriginal, "Sol;002;Bovino;M");
  }
  const [indefinido] = ler("Brinco: AB - região - entrada");
  assert.equal(indefinido.referenciaAnimal, null);
  assert.ok(pendente(indefinido, "ESTRUTURA_AMBIGUA"));
});
