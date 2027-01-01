import { test, expect } from "@playwright/test";
import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";

const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

async function gerarXlsx({ sheet, shared = "", styles = "", workbookPr = "", tipoPasta = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml", sheets = '<sheet name="Dados" sheetId="1" r:id="rId1"/>', workbookRels = '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' }) {
  const writer = new ZipWriter(new BlobWriter("application/zip"));
  const entradas = {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipoPasta}"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    "xl/workbook.xml": `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_REL}">${workbookPr}<sheets>${sheets}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRels}</Relationships>`,
    "xl/worksheets/sheet1.xml": sheet,
  };
  if (shared) entradas["xl/sharedStrings.xml"] = shared;
  if (styles) entradas["xl/styles.xml"] = styles;
  for (const [nome, texto] of Object.entries(entradas)) await writer.add(nome, new TextReader(texto));
  const blob = await writer.close();
  return [...new Uint8Array(await blob.arrayBuffer())];
}

async function lerNoBrowser(page, bytes, nomeAba = "Dados") {
  return page.evaluate(async ({ bytes, nomeAba }) => {
    const { abrirXlsx } = await import("/src/utils/importacao/lerXlsx.js");
    const arquivo = new File([new Uint8Array(bytes)], "dados.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const inicio = performance.now();
    const leitor = await abrirXlsx(arquivo);
    try {
      const dados = await leitor.lerPlanilha(nomeAba);
      return { planilhas: leitor.planilhas, dados, tempoMs: Math.round(performance.now() - inicio) };
    } finally {
      await leitor.fechar();
    }
  }, { bytes, nomeAba });
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("lê shared strings, inline strings e preserva zero por formato explícito", async ({ page }) => {
  const bytes = await gerarXlsx({
    shared: '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Brinco</t></si><si><t>Nome</t></si><si><t>0012</t></si></sst>',
    styles: '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0000"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>',
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" s="1"><v>12</v></c><c r="B2" t="inlineStr"><is><t>Vaca &amp; cria</t></is></c></row></sheetData></worksheet>',
  });
  const result = await lerNoBrowser(page, bytes);
  expect(result.dados.registros[0].celulas[0].valor).toBe("Brinco");
  expect(result.dados.registros[1].celulas[0].valor).toBe("0012");
  expect(result.dados.registros[1].celulas[1].valor).toBe("Vaca & cria");
});

test("deixa brinco numérico sem máscara e fórmula em revisão", async ({ page }) => {
  const bytes = await gerarXlsx({
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Brinco</t></is></c><c r="B1" t="inlineStr"><is><t>Nome</t></is></c></row><row r="2"><c r="A2"><v>12</v></c><c r="B2"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>',
  });
  const result = await lerNoBrowser(page, bytes);
  const celulas = result.dados.registros[1].celulas;
  expect(celulas[0].problema.codigo).toBe("IDENTIFICADOR_NUMERICO_INCERTO");
  expect(celulas[1].problema.codigo).toBe("FORMULA_NAO_AVALIADA");
  expect(celulas[1].valor).toBe("=1+1");
  expect(celulas[1].valorBruto).toBe("2");
});

test("converte serial somente em coluna de data e sinaliza dia fictício", async ({ page }) => {
  const bytes = await gerarXlsx({
    styles: '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>',
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Data de nascimento</t></is></c></row><row r="2"><c r="A2" s="1"><v>61</v></c></row><row r="3"><c r="A3" s="1"><v>60</v></c></row><row r="4"><c r="A4" s="1"><v>6.1E+1</v></c></row></sheetData></worksheet>',
  });
  const result = await lerNoBrowser(page, bytes);
  expect(result.dados.registros[1].celulas[0].valor).toBe("1900-03-01");
  expect(result.dados.registros[2].celulas[0].problema.codigo).toBe("DATA_PLANILHA_AMBIGUA");
  expect(result.dados.registros[3].celulas[0].problema.codigo).toBe("DATA_PLANILHA_AMBIGUA");
});

test("converte data serial no sistema 1904 sem fuso local", async ({ page }) => {
  const bytes = await gerarXlsx({
    workbookPr: '<workbookPr date1904="1"/>',
    styles: '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>',
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Data de nascimento</t></is></c></row><row r="2"><c r="A2" s="1"><v>0</v></c></row></sheetData></worksheet>',
  });
  const result = await lerNoBrowser(page, bytes);
  expect(result.dados.registros[1].celulas[0].valor).toBe("1904-01-01");
});

test("ignora linha e coluna ocultas sem perder alinhamento, marca mesclagem", async ({ page }) => {
  const bytes = await gerarXlsx({
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="2" max="2" hidden="1"/></cols><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Brinco</t></is></c><c r="B1" t="inlineStr"><is><t>Nome</t></is></c><c r="C1" t="inlineStr"><is><t>Sexo</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>0012</t></is></c><c r="B2" t="inlineStr"><is><t>oculto</t></is></c><c r="C2" t="inlineStr"><is><t>Fêmea</t></is></c></row><row r="3" hidden="1"><c r="A3" t="inlineStr"><is><t>0020</t></is></c></row></sheetData><mergeCells count="1"><mergeCell ref="C2:D2"/></mergeCells></worksheet>',
  });
  const result = await lerNoBrowser(page, bytes);
  expect(result.dados.registros).toHaveLength(2);
  expect(result.dados.registros[1].celulas[0].valor).toBe("0012");
  expect(result.dados.registros[1].celulas[1].valor).toBe("");
  expect(result.dados.registros[1].celulas[3].problema.codigo).toBe("MESCLAGEM_CELULA");
  expect(result.dados.problemasGlobais.map((item) => item.codigo)).toContain("COLUNAS_OCULTAS");
  expect(result.dados.problemasGlobais.map((item) => item.codigo)).toContain("LINHA_OCULTA");
});

test("lista abas ocultas e recusa selecioná-las", async ({ page }) => {
  const bytes = await gerarXlsx({
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Brinco</t></is></c></row></sheetData></worksheet>',
    sheets: '<sheet name="Dados" sheetId="1" r:id="rId1"/><sheet name="Oculta" sheetId="2" state="veryHidden" r:id="rId2"/>',
    workbookRels: '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
  });
  const result = await lerNoBrowser(page, bytes);
  expect(result.planilhas).toEqual([{ nome: "Dados", visivel: true, estado: "visible" }, { nome: "Oculta", visivel: false, estado: "veryHidden" }]);
  const error = await page.evaluate(async (bytes) => {
    const { abrirXlsx } = await import("/src/utils/importacao/lerXlsx.js");
    const reader = await abrirXlsx(new File([new Uint8Array(bytes)], "dados.xlsx"));
    try { await reader.lerPlanilha("Oculta"); } catch (e) { return e.codigo; } finally { await reader.fechar(); }
  }, bytes);
  expect(error).toBe("XLSX_PLANILHA_INDISPONIVEL");
});

test("uma linha com valores Sexo/Peso não vira cabeçalho e não remove pendência do brinco", async ({ page }) => {
  const bytes = await gerarXlsx({
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Brinco</t></is></c><c r="B1" t="inlineStr"><is><t>Nome</t></is></c></row><row r="2"><c r="A2"><v>12</v></c><c r="B2" t="inlineStr"><is><t>Sexo</t></is></c></row><row r="3"><c r="A3"><v>13</v></c><c r="B3" t="inlineStr"><is><t>Peso</t></is></c></row></sheetData></worksheet>',
  });
  const result = await lerNoBrowser(page, bytes);
  expect(result.dados.registros[1].celulas[0].problema.codigo).toBe("IDENTIFICADOR_NUMERICO_INCERTO");
  expect(result.dados.registros[2].celulas[0].problema.codigo).toBe("IDENTIFICADOR_NUMERICO_INCERTO");
});

test("recusa relações externas e coordenadas de célula duplicadas", async ({ page }) => {
  const external = await gerarXlsx({
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>',
    workbookRels: '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="https://example.invalid/sheet.xml" TargetMode="External"/>',
  });
  const externalError = await page.evaluate(async (bytes) => {
    const { abrirXlsx } = await import("/src/utils/importacao/lerXlsx.js");
    try { await abrirXlsx(new File([new Uint8Array(bytes)], "dados.xlsx")); } catch (e) { return e.codigo; }
  }, external);
  expect(externalError).toBe("XLSX_RELACIONAMENTO_EXTERNO");

  const duplicate = await gerarXlsx({
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>1</v></c><c r="A1"><v>2</v></c></row></sheetData></worksheet>',
  });
  const duplicateError = await page.evaluate(async (bytes) => {
    const { abrirXlsx } = await import("/src/utils/importacao/lerXlsx.js");
    const reader = await abrirXlsx(new File([new Uint8Array(bytes)], "dados.xlsx"));
    try { await reader.lerPlanilha("Dados"); } catch (e) { return e.codigo; } finally { await reader.fechar(); }
  }, duplicate);
  expect(duplicateError).toBe("XLSX_XML_INVALIDO");
});

test("limite de arquivo é recusado antes da descompactação", async ({ page }) => {
  const error = await page.evaluate(async () => {
    const { abrirXlsx } = await import("/src/utils/importacao/lerXlsx.js");
    const arquivo = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "grande.xlsx");
    try { await abrirXlsx(arquivo); } catch (e) { return e.codigo; }
  });
  expect(error).toBe("XLSX_LIMITE_ARQUIVO");
});

test("preserva representação do brinco acima de 15 dígitos e exige revisão", async ({ page }) => {
  const bytes = await gerarXlsx({
    styles: '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="00000000000000000"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>',
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Brinco</t></is></c></row><row r="2"><c r="A2" s="1"><v>1234567890123456</v></c></row></sheetData></worksheet>',
  });
  const { dados } = await lerNoBrowser(page, bytes);
  expect(dados.registros[1].celulas[0]).toMatchObject({
    valorBruto: "1234567890123456",
    problema: { codigo: "IDENTIFICADOR_NUMERICO_INCERTO" },
  });
});

test("recusa planilha vazia, arquivo errado e XLSM renomeado", async ({ page }) => {
  const sheet = '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>';
  const vazio = await gerarXlsx({ sheet });
  const macro = await gerarXlsx({ sheet, tipoPasta: "application/vnd.ms-excel.sheet.macroEnabled.main+xml" });
  await expect(lerNoBrowser(page, vazio)).rejects.toThrow("A planilha selecionada está vazia");
  await expect(lerNoBrowser(page, [65, 44, 66, 10])).rejects.toThrow(/ZIP|XLSX/);
  await expect(lerNoBrowser(page, macro)).rejects.toThrow("Arquivos XLSM ou pastas com macros");
});

test("recusa XML inválido e mais de 5.000 linhas sem retorno parcial", async ({ page }) => {
  const malformed = await gerarXlsx({
    sheet: '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row></worksheet>',
  });
  const malformedError = await page.evaluate(async (bytes) => {
    const { abrirXlsx } = await import("/src/utils/importacao/lerXlsx.js");
    const reader = await abrirXlsx(new File([new Uint8Array(bytes)], "dados.xlsx"));
    try { await reader.lerPlanilha("Dados"); } catch (e) { return e.codigo; } finally { await reader.fechar(); }
  }, malformed);
  expect(malformedError).toBe("XLSX_XML_INVALIDO");

  const rows = Array.from({ length: 5_001 }, (_, index) => `<row r="${index + 1}"><c r="A${index + 1}" t="inlineStr"><is><t>x</t></is></c></row>`);
  const sheet = (linhas) => `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${linhas.join("")}</sheetData></worksheet>`;
  const noLimite = await gerarXlsx({ sheet: sheet(rows.slice(0, 5_000)) });
  const medicao = await lerNoBrowser(page, noLimite);
  expect(medicao.dados.registros).toHaveLength(5_000);
  console.log(`Leitura XLSX de 5.000 linhas: ${medicao.tempoMs} ms (${noLimite.length} bytes).`);

  const tooMany = await gerarXlsx({ sheet: sheet(rows) });
  const limitError = await page.evaluate(async (bytes) => {
    const { abrirXlsx } = await import("/src/utils/importacao/lerXlsx.js");
    const reader = await abrirXlsx(new File([new Uint8Array(bytes)], "dados.xlsx"));
    try { await reader.lerPlanilha("Dados"); } catch (e) { return e.codigo; } finally { await reader.fechar(); }
  }, tooMany);
  expect(limitError).toBe("XLSX_LIMITE_LINHAS");
});
