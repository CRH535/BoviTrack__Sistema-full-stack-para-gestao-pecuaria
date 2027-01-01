import test from "node:test";
import assert from "node:assert/strict";
import { limitesXlsx, xlsxInternos } from "../src/utils/importacao/lerXlsx.js";

test("converte datas seriais Excel 1900 sem aceitar o dia fictício", () => {
  assert.equal(xlsxInternos.decimalParaData(1, false), "1900-01-01");
  assert.equal(xlsxInternos.decimalParaData(59, false), "1900-02-28");
  assert.equal(xlsxInternos.decimalParaData(60, false), null);
  assert.equal(xlsxInternos.decimalParaData(61, false), "1900-03-01");
});

test("converte datas seriais Excel 1904 como datas civis", () => {
  assert.equal(xlsxInternos.decimalParaData(0, true), "1904-01-01");
  assert.equal(xlsxInternos.decimalParaData(1, true), "1904-01-02");
});

test("mantém limites explícitos de arquivo e materialização", () => {
  assert.deepEqual(limitesXlsx, {
    arquivo: 5 * 1024 * 1024,
    entradas: 256,
    descompactado: 32 * 1024 * 1024,
    xml: 8 * 1024 * 1024,
    xmlTotal: 32 * 1024 * 1024,
    linhas: 5_000,
    colunas: 64,
    celula: 4_096,
    texto: 512_000,
  });
});

test("resolve destinos internos absolutos e relativos sem sair da pasta", () => {
  assert.equal(xlsxInternos.alvoInterno("xl/workbook.xml", "/xl/worksheets/sheet1.xml"), "xl/worksheets/sheet1.xml");
  assert.equal(xlsxInternos.alvoInterno("xl/workbook.xml", "worksheets/sheet1.xml"), "xl/worksheets/sheet1.xml");
  assert.throws(() => xlsxInternos.alvoInterno("xl/workbook.xml", "//host/sheet.xml"), { codigo: "XLSX_RELACIONAMENTO_EXTERNO" });
  assert.throws(() => xlsxInternos.alvoInterno("xl/workbook.xml", "../../outside.xml"), { codigo: "XLSX_PARTE_INVALIDA" });
});
