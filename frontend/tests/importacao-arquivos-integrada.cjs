// E2E com Express, Chromium e PostgreSQL descartável do runner isolado.
const assert = require("node:assert/strict");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");
const { chromium, expect } = require("@playwright/test");

const csv = (brinco, nome, vacina) => Buffer.concat([
  Buffer.from([0xef, 0xbb, 0xbf]),
  Buffer.from([
    "Animais",
    "Brinco,Nome,Espécie,Sexo",
    `${brinco},${campoCsv(nome)},Bovino,F`,
    "Pesagens",
    "Brinco,Peso,Data,Tipo,Método",
    `${brinco},312.5,15/12/2026,Rotina,Balança`,
    `${brinco},312.5,15/12/2026,Rotina,Balança`,
    "Brinco,Peso,Data,Tipo,Método",
    "0012,100,01/01/2026,Rotina,Balança",
    "Vacinações",
    "Brinco,Vacina,Aplicação,Próxima dose",
    `${brinco},${campoCsv(vacina)},15/12/2026,15/01/2027`,
  ].join("\r\n"), "utf8"),
]);

function campoCsv(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

async function xlsx(brinco, nome, vacina) {
  const { BlobWriter, TextReader, ZipWriter } = await import("@zip.js/zip.js");
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  const partes = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Importar" sheetId="1" r:id="rId1"/><sheet name="Não selecionar" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Auxiliar" sheetId="3" r:id="rId3"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="23" uniqueCount="23">${[
      "Animais", "Brinco", "Nome", "Espécie", "Sexo", brinco, nome,
      "Pesagens", "Peso", "Data", "Tipo", "Método", "312.5", "Rotina", "Balança",
      "Vacinações", "Vacina", vacina, "Aplicação", "Próxima dose", "0012", "Bovino", "F",
    ].map(value => `<si><t>${xml(value)}</t></si>`).join("")}</sst>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2">${cells(["A2", "B2", "C2", "D2"], [1, 2, 3, 4])}</row><row r="3">${cells(["A3", "B3", "C3", "D3"], [5, 6, 21, 22])}</row><row r="4"><c r="A4" t="s"><v>7</v></c></row><row r="5">${cells(["A5", "B5", "C5", "D5", "E5"], [1, 8, 9, 10, 11])}</row><row r="6">${cells(["A6", "B6"], [5, 12])}<c r="C6" s="1"><v>46371</v></c>${cells(["D6", "E6"], [13, 14])}</row><row r="7">${cells(["A7"], [20])}<c r="B7"><v>100</v></c><c r="C7" s="1"><v>46023</v></c>${cells(["D7", "E7"], [13, 14])}</row><row r="8"><c r="A8" t="s"><v>15</v></c></row><row r="9">${cells(["A9", "B9", "C9", "D9"], [1, 16, 18, 19])}</row><row r="10">${cells(["A10", "B10"], [5, 17])}<c r="C10" s="1"><v>46371</v></c><c r="D10" s="1"><v>46402</v></c></row></sheetData></worksheet>`,
    "xl/worksheets/sheet2.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Não deve ser importado</t></is></c></row></sheetData></worksheet>`,
    "xl/worksheets/sheet3.xml": `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Outra aba visível</t></is></c></row></sheetData></worksheet>`,
  };
  partes["xl/worksheets/sheet1.xml"] = partes["xl/worksheets/sheet1.xml"].replace("</sheetData>",
    `<row r="11"><c r="A11" t="s"><v>7</v></c></row><row r="12">${cells(["A12", "B12", "C12", "D12", "E12"], [1, 8, 9, 10, 11])}</row><row r="13">${cells(["A13", "B13"], [5, 12])}<c r="C13" s="1"><v>46371</v></c>${cells(["D13", "E13"], [13, 14])}</row></sheetData>`);
  for (const [path, data] of Object.entries(partes)) await writer.add(path, new TextReader(data));
  const arquivo = await writer.close();
  return Buffer.from(await arquivo.arrayBuffer());
}

function xml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function cells(coords, indexes) {
  return coords.map((coordinate, index) => `<c r="${coordinate}" t="s"><v>${indexes[index]}</v></c>`).join("");
}

module.exports = async function testar({ fixture, snapshot, propriedade, ana, senhaConta, capturas, api, site }) {
  const browser = await chromium.launch();
  mkdirSync(capturas, { recursive: true });
  try {
    await fixture.query("UPDATE animais SET numero_brinco='0012' WHERE propriedade_id=$1", [propriedade.id]);
    await fixture.query("UPDATE pesagens SET metodo='BALANCA',tipo_pesagem='ROTINA' WHERE animal_id=(SELECT id FROM animais WHERE propriedade_id=$1 AND numero_brinco='0012') AND data_pesagem='2026-01-01'", [propriedade.id]);
    for (const [width, height, formato] of [[1366, 768, "csv"], [390, 844, "csv"], [1366, 768, "xlsx"], [390, 844, "xlsx"]]) {
      const mobile = width < 640;
      const brinco = formato === "csv" ? (mobile ? "00391" : "00390") : (mobile ? "00401" : "00400");
      const nome = formato === "csv" ? 'Lua, <img src=x onerror="window.__arquivoXss=1">' : 'Lua Excel <img src=x onerror="window.__arquivoXss=1">';
      const vacina = "Fixture";
      const antes = await snapshot();
      const page = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
        reducedMotion: "reduce", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" });
      const erros = [];
      const conferencias = [];
      page.on("pageerror", erro => erros.push(erro.message));
      page.on("request", req => {
        if (req.method() === "POST" && req.url().startsWith(api) && req.url().endsWith("/importacao/conferir")) {
          conferencias.push(req.postDataJSON());
        }
      });
      await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
      await page.goto(`${site}/login`);
      await page.getByLabel("Email", { exact: true }).fill(ana.usuario.email);
      await page.getByLabel("Senha", { exact: true }).fill(senhaConta);
      const login = page.waitForResponse(r => r.url().includes("/auth/v1/token?grant_type=password") && r.ok());
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await login;
      await page.getByRole("button", { name: "Agora não", exact: true }).click({ timeout: 3500 }).catch(erro => {
        if (erro.name !== "TimeoutError") throw erro;
      });
      await page.goto(`${site}/animais/importar`);
      const bytes = formato === "csv" ? csv(brinco, nome, vacina) : await xlsx(brinco, nome, vacina);
      if (formato === "xlsx") {
        let liberar;
        let requisicaoVista;
        const pausado = new Promise(resolve => { requisicaoVista = resolve; });
        const continuar = new Promise(resolve => { liberar = resolve; });
        const modulo = /\/src\/utils\/importacao\/lerXlsx\.js(?:\?|$)/;
        await page.route(modulo, async route => {
          requisicaoVista();
          await continuar;
          await route.continue();
        });
        const requisicao = page.waitForRequest(request => modulo.test(new URL(request.url()).pathname));
        await page.getByLabel("Arquivo CSV ou XLSX").setInputFiles({
          name: "leitura-cancelada.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: bytes,
        });
        await requisicao;
        await pausado;
        await page.getByRole("button", { name: "Cancelar leitura" }).click();
        await expect(page.getByRole("button", { name: "Cancelar leitura" })).toHaveCount(0);
        liberar();
        await page.unroute(modulo);
      }
      await page.getByLabel("Arquivo CSV ou XLSX").setInputFiles({
        name: formato === "csv" ? "rascunho-antigo.csv" : "teste.xlsx",
        mimeType: formato === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: bytes,
      });
      if (formato === "xlsx") {
        const aba = page.getByLabel("Planilha");
        await expect(aba).toBeVisible();
        await expect(aba.locator("option")).toHaveCount(4);
        await expect(aba.locator('option[value="Não selecionar"]')).toHaveJSProperty("disabled", true);
        await expect(aba.locator('option[value="Auxiliar"]')).toBeEnabled();
        await aba.focus();
        await aba.press("ArrowDown");
        await aba.press("Enter");
        await expect(aba).toHaveValue("Importar");
      } else {
        await expect(page.locator(".importacao-arquivo > .importacao-arquivo-nome")).toContainText("rascunho-antigo.csv");
        await page.getByLabel("Arquivo CSV ou XLSX").setInputFiles({
          name: "teste.csv", mimeType: "text/csv", buffer: bytes,
        });
        await expect(page.locator(".importacao-arquivo > .importacao-arquivo-nome")).toContainText("teste.csv");
      }
      const botaoAnalise = page.getByRole("button", { name: "Analisar arquivo" });
      await botaoAnalise.evaluate(element => element.addEventListener("click", () => {
        window.__inicioPreviaArquivo = performance.now();
      }, { once: true }));
      await botaoAnalise.click();
      const previa = page.locator(".importacao-previa");
      await expect(previa).toBeVisible().catch(async erro => {
        const alerta = await page.locator(".importacao-arquivo [role=alert]").textContent({ timeout: 1000 }).catch(() => "");
        throw new Error(`${formato} ${width}, prévia ausente. ${alerta}\n${erro.message}`);
      });
      const msAtePrevia = await page.evaluate(() => Math.round(performance.now() - window.__inicioPreviaArquivo));
      await expect(previa).toContainText(brinco);
      await expect(previa).toContainText("Possível duplicidade no histórico");
      await expect(previa.getByText("Possível repetição", { exact: true })).toHaveCount(2);
      assert.ok(conferencias.some(({ itens }) => itens.some(item => item.numero_brinco === brinco)));
      for (const corpo of conferencias) {
        assert.deepEqual(Object.keys(corpo), ["itens"]);
        for (const item of corpo.itens) {
          assert.ok(!Object.keys(item).some(chave => ["arquivo", "planilha", "camposOriginais", "textoOriginal"].includes(chave)));
        }
      }
      await expect(previa).toContainText("<img src=x onerror=\"window.__arquivoXss=1\">");
      await expect(previa.locator('img[onerror*="arquivoXss"]')).toHaveCount(0);
      assert.equal(await page.evaluate(() => window.__arquivoXss), undefined, "HTML da célula é texto inerte");
      await expect(previa).toContainText(`teste.${formato}`);
      if (formato === "xlsx") await expect(previa).toContainText("Planilha Importar");
      if (formato === "xlsx") await expect(previa).not.toContainText("Não deve ser importado");
      await page.screenshot({ path: join(capturas, `arquivo-${formato}-${width}-previa.png`), fullPage: true });
      const registroAnimal = previa.locator("tbody tr").filter({ hasText: brinco })
        .filter({ has: page.getByRole("checkbox", { name: /^Incluir animal da linha/ }) });
      const original = registroAnimal.locator("details.importacao-origem");
      await original.locator("summary").click();
      await expect(original.locator("pre")).toContainText(formato === "csv" ? campoCsv(nome) : nome);
      await expect(original.locator("pre")).toContainText("Bovino");
      if (formato === "xlsx") {
        const origemPeso = previa.locator("tbody tr").filter({ hasText: brinco })
          .filter({ has: page.getByRole("checkbox", { name: "Incluir pesagem da linha 6", exact: true }) })
          .locator("details.importacao-origem");
        await origemPeso.locator("summary").click();
        await expect(origemPeso.locator(".importacao-valores-armazenados")).toContainText("46371");
      }
      assert.deepEqual(await snapshot(), antes, `${formato} ${width}: ler/prévia não grava tabelas`);
      const tabela = previa.locator("tbody");
      const duplicidade = tabela.getByRole("row").filter({ hasText: "0012" });
      const excluir = duplicidade.getByRole("checkbox").first();
      await excluir.press("Space");
      const ignorados = page.getByRole("tab", { name: /^Ignorados 1$/ });
      await expect(ignorados).toBeVisible();
      await ignorados.press("Enter");
      await expect(excluir).not.toBeChecked();
      await excluir.press("Space");
      await page.getByRole("tab", { name: /^Todos/ }).press("Enter");
      await expect(excluir).toBeChecked();
      await excluir.press("Space");
      await expect(ignorados).toBeVisible();
      const linhaDuplicada = formato === "csv" ? 7 : 13;
      const excluirDuplicata = tabela.getByRole("checkbox", { name: `Incluir pesagem da linha ${linhaDuplicada}`, exact: true });
      await excluirDuplicata.press("Space");
      await expect(page.getByRole("tab", { name: /^Ignorados 2$/ })).toBeVisible();
      await registroAnimal.getByRole("button", { name: "Editar" }).click();
      const editor = page.getByRole("dialog");
      await editor.getByLabel("Nome").fill(`${nome} revisada`);
      await editor.getByRole("button", { name: "Aplicar alterações" }).click();
      await page.getByRole("button", { name: "Conferir alterações" }).click();
      await expect(previa).toContainText(`${nome} revisada`);
      assert.deepEqual(await snapshot(), antes, `${formato} ${width}: conferência continua sem escrita`);
      const preparar = page.getByRole("button", { name: "Preparar plano definitivo" });
      await expect(preparar).toBeEnabled();
      await preparar.press("Enter");
      await page.getByRole("button", { name: "Preparar plano", exact: true }).click();
      const confirmar = page.getByRole("button", { name: "Confirmar autorização do plano" });
      const partes = page.getByRole("navigation", { name: "Partes do plano" });
      const proxima = partes.getByRole("button", { name: "Próxima parte" });
      await expect(page.getByRole("region", { name: "Registros da parte 1" })).toBeVisible();
      const quantidade = await partes.count() ? Number((await partes.innerText()).match(/de (\d+)/)?.[1]) : 1;
      assert.ok(quantidade > 0);
      for (let numero = 1; numero <= quantidade; numero++) {
        const reg = page.getByRole("region", { name: `Registros da parte ${numero}` });
        for (const aceite of await reg.getByRole("checkbox", { name: "Aceito este efeito" }).all()) await aceite.press("Space");
        if (numero < quantidade) await proxima.click();
      }
      await expect(confirmar).toBeEnabled();
      await confirmar.click();
      await expect(page.getByText(/Plano confirmado para execução futura/)).toBeVisible();
      assert.deepEqual(await snapshot(), antes, `${formato} ${width}: confirmar o plano não grava negócio`);
      await page.getByRole("button", { name: "Acompanhar execução" }).click();
      const iniciar = page.getByRole("button", { name: "Iniciar execução" });
      await expect(iniciar).toBeEnabled();
      assert.deepEqual(await snapshot(), antes, `${formato} ${width}: abrir execução não grava negócio`);
      await iniciar.press("Enter");
      await expect(page.getByText(/Todos os lotes foram concluídos/i)).toBeVisible();
      const relatorio = page.getByRole("region", { name: "Detalhes dos registros" });
      await expect(relatorio.locator(".execucao-importacao-registros > li").filter({ hasText: brinco })).toHaveCount(3);
      const dados = await fixture.query(`SELECT a.numero_brinco,a.nome,p.peso_kg::text,p.data_pesagem::text,
        v.data_aplicacao::text,v.proxima_dose::text FROM animais a
        JOIN pesagens p ON p.animal_id=a.id JOIN vacinacoes v ON v.animal_id=a.id
        WHERE a.propriedade_id=$1 AND a.numero_brinco=$2`, [propriedade.id, brinco]);
      assert.equal(dados.rows.length, 1);
      assert.equal(dados.rows[0].nome, `${nome} revisada`);
      assert.equal(Number(dados.rows[0].peso_kg), 312.5);
      assert.equal(dados.rows[0].data_pesagem, "2026-12-15");
      assert.equal(dados.rows[0].data_aplicacao, "2026-12-15");
      assert.equal(dados.rows[0].proxima_dose, "2027-01-15");
      const fim = await snapshot();
      for (const tabelaNegocio of ["animais", "pesagens", "vacinacoes"]) {
        assert.equal(fim[tabelaNegocio].length, antes[tabelaNegocio].length + 1);
      }
      assert.deepEqual(erros, []);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: join(capturas, `arquivo-${formato}-${width}-concluido.png`), fullPage: true });
      console.log(`OK ${formato.toUpperCase()} ${width}x${height}: ${bytes.length} bytes, prévia ${msAtePrevia} ms, revisão, confirmação, escrita por lote e vínculo independente`);
      await page.close();
    }
  } catch (erro) {
    console.error(erro.message);
    throw erro;
  } finally {
    await browser.close();
  }
};
