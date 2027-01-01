// Executar da raiz com node scripts/test-supabase-isolated.cjs --importacao-ui
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium, expect } = require("@playwright/test");

const lista = `Animais
Brinco;Nome;Espécie;Sexo;Raça
0050;Aurora;Bovino;F;Nelore
0030;Estrela;Bovino;F;Angus
Pesagens
Brinco;Peso;Data;Tipo;Método
0012;480;15/12/2026;Rotina;Balança
0050;310,5;15/12/2026;Rotina;Balança
0012;100;01/01/2026;Rotina;Balança
Vacinações
Brinco;Vacina;Aplicação;Próxima dose
0050;Vacina A;15/12/2026;15/01/2027
0012;Vacina B;15/12/2026;15/01/2027
0012;Vacina A;01/01/2026;
0012;Vacina C;12/12/2026;`;

async function conferirFabricantes(page, destino, snapshot, antes) {
  const tabela = page.locator(".importacao-previa tbody tr");
  const resultados = [];
  for (const fabricantes of [["Lab Norte", "Lab Sul"], ["Lab Norte", "Lab Sul", "Lab Sul"]]) {
    const texto = ["Brinco;Vacina;Aplicação", ...fabricantes.map(() => "0012;Vacina B;15/12/2026")].join("\n");
    await page.getByLabel("Lista do rebanho").fill(texto);
    await page.getByRole("button", { name: "Analisar lista" }).click();
    await expect(tabela).toHaveCount(fabricantes.length);
    for (const [i, fabricante] of fabricantes.entries()) {
      await tabela.nth(i).getByRole("button", { name: "Editar" }).click();
      await page.getByLabel("Fabricante", { exact: true }).fill(fabricante);
      await page.getByRole("button", { name: "Aplicar alterações" }).click();
    }
    const retorno = page.waitForResponse(r => r.url() === destino && r.request().method() === "POST");
    await page.getByRole("button", { name: "Conferir alterações" }).click();
    const resposta = await retorno;
    assert.equal(resposta.status(), 200);
    const { itens } = await resposta.json();
    const eventos = fabricantes.map((_, i) => itens.find(r => r.idLocal === (i + 2) + "-vacinacao").vacinacao);
    assert.deepEqual(eventos.map(e => e.vacina.fabricante), fabricantes);
    assert.ok(eventos.every(e => e.vacina.codigo === "IDENTIFICADA"));
    assert.notEqual(eventos[0].vacina.id, eventos[1].vacina.id);
    if (eventos.length === 3) assert.equal(eventos[1].vacina.id, eventos[2].vacina.id);
    assert.deepEqual(eventos.map(e => e.codigo), eventos.length === 2 ? ["VALIDA", "VALIDA"] : ["VALIDA", "REVISAR", "REVISAR"]);
    await expect(page.getByText(/Conferência concluída/)).toBeVisible();
    const referencias = await tabela.evaluateAll(linhas => linhas.map(linha =>
      [...linha.querySelectorAll(".importacao-linha")].map(b => b.textContent)));
    await page.getByRole("tab", { name: /^Revisar/ }).click();
    const revisar = await tabela.locator(".importacao-tipo small").allTextContents();
    assert.deepEqual(await snapshot(), antes);
    console.log("Fabricantes", JSON.stringify({ ids: eventos.map(e => e.vacina.id), api: eventos.map(e => e.codigo),
      referencias, revisar, tabelasIguais: Object.keys(antes).length }));
    resultados.push({ referencias, revisar });
    page.once("dialog", d => d.accept());
    await page.getByRole("button", { name: "Limpar" }).click();
  }
  assert.deepEqual(resultados, [
    { referencias: [[], []], revisar: [] },
    { referencias: [[], ["Ver linha 4"], ["Ver linha 3"]], revisar: ["Linha 3", "Linha 4"] },
  ]);
}

module.exports = async function testarPrevia({ fixture, snapshot, propriedade, ana, senhaConta, capturas, api, site }) {
  // A preparação termina antes da fotografia das tabelas e do login no navegador.
  await fixture.query("UPDATE animais SET nome='Sol', numero_brinco='0012', peso=450 WHERE propriedade_id=$1", [propriedade.id]);
  await fixture.query(`INSERT INTO animais(nome,especie,sexo,raca,numero_brinco,propriedade_id)
    VALUES ('Lua','Bovino','F','Nelore','0030',$1)`, [propriedade.id]);
  if (process.argv.includes("--resolucoes")) {
    // A aplicação sintética de 01/01/2026 já referencia a primeira vacina.
    await fixture.query("UPDATE vacinas SET nome='Vacina B', fabricante='Lab Norte' WHERE usuario_id=$1", [ana.usuario.id]);
    await fixture.query("INSERT INTO vacinas(nome,fabricante,usuario_id) VALUES ('Vacina A','Lab Centro',$1), ('Vacina B','Lab Sul',$1)", [ana.usuario.id]);
  } else {
    await fixture.query("UPDATE vacinas SET nome='Vacina A', fabricante='Lab Centro' WHERE usuario_id=$1", [ana.usuario.id]);
    await fixture.query("INSERT INTO vacinas(nome,fabricante,usuario_id) VALUES ('Vacina B','Lab Norte',$1), ('Vacina B','Lab Sul',$1)", [ana.usuario.id]);
  }
  const antes = await snapshot();
  const browser = await chromium.launch();
  const destino = api + "/propriedades/" + propriedade.id + "/importacao/conferir";
  const erros = [];
  const escritas = [];
  try {
    for (const [width, height] of [[1366, 768], [390, 844], [360, 800], [768, 1024], [1920, 1080]]) {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 640,
        hasTouch: width < 640, reducedMotion: "reduce", timezoneId: "America/Sao_Paulo", serviceWorkers: "block" });
      let simularFalha = false;
      let interromperRede = false;
      page.on("pageerror", e => erros.push(e.message));
      page.on("console", m => {
        if (["error", "warning"].includes(m.type()) && !(simularFalha && m.text().includes("503"))) erros.push(m.text());
      });
      await page.route("**/*", route => {
        const req = route.request();
        if (new URL(req.url()).hostname !== "127.0.0.1") {
          erros.push("Requisição externa bloqueada");
          return route.abort();
        }
        if (req.url().startsWith(api + "/") && !["GET", "OPTIONS"].includes(req.method())) {
          if (req.method() !== "POST" || req.url() !== destino) {
            escritas.push(req.method());
            return route.abort();
          }
          if (interromperRede) return route.abort("internetdisconnected");
          if (simularFalha) return route.fulfill({ status: 503, headers: { "access-control-allow-origin": site }, json: {} });
        }
        return route.continue();
      });
      await page.goto(site + "/login");
      await page.getByLabel("Email", { exact: true }).fill(ana.usuario.email);
      await page.getByLabel("Senha", { exact: true }).fill(senhaConta);
      await page.getByRole("button", { name: "Entrar", exact: true }).click();
      await page.getByRole("button", { name: "Agora não", exact: true }).click({ timeout: 3500 })
        .catch(e => { if (e.name !== "TimeoutError") throw e; });
      await page.goto(site + "/animais");
      await page.getByRole("link", { name: "Importar rebanho" }).click();
      if (process.argv.includes("--linhas-repetidas")) {
        await testarLinhasRepetidas({ page, destino, snapshot, antes, width });
        await page.close();
        continue;
      }
      if (process.argv.includes("--resolucoes")) {
        await testarResolucoes({ page, destino, snapshot, antes, capturas, width });
        await page.close();
        continue;
      }
      if (process.argv.includes("--identidade")) {
        await testarIdentidade({ page, destino, snapshot, antes, capturas, width });
        await page.close();
        continue;
      }
      if (process.argv.includes("--selecao")) {
        await testarSelecao({ page, destino, snapshot, antes, capturas, width });
        await page.close();
        continue;
      }
      if (width === 1366) {
        await conferirFabricantes(page, destino, snapshot, antes);
        if (process.argv.includes("--fabricantes")) {
          await page.close();
          break;
        }
      }
      await page.getByLabel("Lista do rebanho").fill(lista);
      const retorno = page.waitForResponse(r => r.url() === destino && r.request().method() === "POST");
      await page.getByRole("button", { name: "Analisar lista" }).click();
      const resposta = await retorno;
      assert.equal(resposta.status(), 200);
      const corpo = resposta.request().postDataJSON();
      assert.deepEqual(Object.keys(corpo), ["itens"]);
      assert.equal(corpo.itens.length, 9);
      assert.doesNotMatch(JSON.stringify(corpo), /textoOriginal|camposOriginais|usuario_id|animal_id|vacina_id|propriedade_id|perfil/);
      const json = await resposta.json();
      assert.equal(json.itens.find(i => i.idLocal === "8-pesagem").vinculo.idLocalCadastro, "3-animal");
      assert.equal(json.itens.find(i => i.idLocal === "12-vacinacao").vinculo.idLocalCadastro, "3-animal");
      assert.equal(json.previsoesPeso.find(p => p.animalId).pesoPrevisto, 480);
      const previa = page.locator(".importacao-previa");
      await expect(previa).toContainText("Conferência concluída");
      await expect(previa).toContainText("Novo animal");
      await expect(previa).toContainText("Vacina não encontrada");
      await expect(previa).toContainText("Lab Centro");
      await expect(page.getByText("Possível duplicidade no histórico")).toHaveCount(2);
      const foto = async (nome, alvo = page) => {
        await page.mouse.move(1, 1);
        await page.evaluate(() => document.fonts.ready);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
        await alvo.screenshot({ path: path.join(capturas, nome + "-" + width + ".png"), animations: "disabled",
          ...(alvo === page ? { fullPage: !nome.startsWith("editor-") } : {}) });
      };
      await page.mouse.wheel(0, -5000);
      await page.waitForTimeout(150);
      await foto("previa");
      const tabela = page.locator(".importacao-previa table");
      await page.getByText("Comparar cadastro").click();
      await expect(previa).toContainText("Atual · Lua");
      if (width === 1366) await foto("comparacao", tabela);
      await page.getByText("Comparar cadastro").click();
      await page.getByText("Previsão condicionada").click();
      await expect(page.getByText("Peso previsto · 480 kg")).toBeVisible();
      if (width === 1366) await foto("peso", tabela);
      await page.getByText("Previsão condicionada").click();
      await page.getByText("Vacinas compatíveis").click();
      await expect(page.getByText(/Lab Norte/)).toBeVisible();
      if (width === 1366 || width === 360) await foto("vacinas", tabela);
      await page.getByRole("searchbox", { name: "Buscar na prévia" }).fill("duplicidade no histórico");
      await expect(tabela.locator("tbody tr")).toHaveCount(2);
      if (width === 1366) await foto("historico", previa);
      assert.deepEqual(await snapshot(), antes);
      console.log("OK navegador", width, height, "POST 200, 9 candidatos, bytes", Buffer.byteLength(resposta.request().postData()),
        "tabelas inalteradas", Object.keys(antes).length);
      if (width === 1366) {
        simularFalha = true;
        await page.getByRole("button", { name: "Corrigir texto" }).click();
        await page.getByRole("button", { name: "Analisar lista" }).click();
        await expect(page.getByRole("button", { name: "Tentar novamente" })).toBeVisible();
        await foto("falha", previa);
        simularFalha = false;
        await page.getByRole("button", { name: "Tentar novamente" }).click();
        await expect(previa).toContainText("Conferência concluída");
      }
      await page.getByRole("searchbox", { name: "Buscar na prévia" }).fill("");
      const modal = page.getByRole("dialog");
      const editar = async (indice, nome) => {
        const botao = tabela.locator("tbody tr").nth(indice).getByRole("button", { name: "Editar" });
        if (width < 640) await botao.tap();
        else await botao.click();
        await expect(modal.getByLabel("Número do brinco")).toBeFocused();
        const dimensoes = await modal.evaluate(el => {
          const corpo = el.querySelector(".editor-corpo");
          const rodape = el.querySelector("footer").getBoundingClientRect();
          return el.scrollWidth <= el.clientWidth && corpo.scrollWidth <= corpo.clientWidth &&
            rodape.bottom <= window.innerHeight && rodape.top > 0;
        });
        assert.ok(dimensoes, "Editor acessível em " + width);
        if (nome) await foto("editor-" + nome);
      };
      const aplicar = () => modal.getByRole("button", { name: "Aplicar alterações" }).click();
      await editar(0, "animal");
      await modal.getByLabel("Número do brinco").fill("0051");
      await aplicar();
      await expect(previa).toContainText("Conferência desatualizada");
      await expect(previa.locator(".importacao-extra")).toHaveCount(0);
      await editar(2, "pesagem");
      await modal.getByLabel("Peso (kg)").fill("490,5");
      await aplicar();
      await editar(3);
      await modal.getByLabel("Número do brinco").fill("0051");
      await aplicar();
      await editar(6, "vacinacao");
      await modal.getByLabel("Fabricante").fill("Lab Norte");
      await aplicar();
      await expect(previa.getByText("Editado", { exact: true })).toHaveCount(4);
      await foto("editado", previa);
      const testarRede = width === 1366 || width === 360;
      let interrompido;
      if (testarRede) {
        interromperRede = true;
        const falhou = page.waitForEvent("requestfailed", r => r.url() === destino && r.method() === "POST");
        await page.getByRole("button", { name: "Conferir alterações" }).click();
        const tentativa = await falhou;
        assert.match(tentativa.failure().errorText, /ERR_INTERNET_DISCONNECTED/);
        interrompido = tentativa.postDataJSON();
        await expect(page.getByRole("alert")).toContainText("Não foi possível conectar");
        await expect(previa.getByText("Editado", { exact: true })).toHaveCount(4);
        assert.equal(erros.length, 1);
        assert.match(erros.shift(), /ERR_INTERNET_DISCONNECTED/);
        interromperRede = false;
      }
      const nova = page.waitForResponse(r => r.url() === destino && r.request().method() === "POST");
      await page.getByRole("button", { name: testarRede ? "Tentar novamente" : "Conferir alterações" }).click();
      const segunda = await nova;
      assert.equal(segunda.status(), 200);
      if (testarRede) {
        assert.deepEqual(segunda.request().postDataJSON(), interrompido);
        console.log("OK rede interrompida de forma simulada e reenvio idêntico", width);
      }
      const enviados = segunda.request().postDataJSON().itens;
      assert.equal(enviados.length, 9);
      assert.doesNotMatch(JSON.stringify(enviados), /textoOriginal|camposOriginais|usuario_id|animal_id|vacina_id|editado/);
      const enviado = id => enviados.find(i => i.idLocal === id);
      assert.equal(enviado("3-animal").numero_brinco, "0051");
      assert.equal(enviado("8-pesagem").numero_brinco, "0051");
      assert.equal(enviado("7-pesagem").dados.peso_kg, 490.5);
      assert.equal(enviado("12-vacinacao").numero_brinco, "0050");
      const revisao = await segunda.json();
      const registro = id => revisao.itens.find(i => i.idLocal === id);
      assert.equal(registro("8-pesagem").vinculo.idLocalCadastro, "3-animal");
      assert.equal(registro("12-vacinacao").vinculo.codigo, "SEM_CADASTRO_NO_LOTE");
      assert.equal(registro("13-vacinacao").vacinacao.vacina.fabricante, "Lab Norte");
      assert.equal(revisao.previsoesPeso.find(p => p.animalId).pesoPrevisto, 490.5);
      await expect(previa).toContainText("Conferência concluída");
      await page.getByText("Previsão condicionada").click();
      await expect(page.getByText("Peso previsto · 490,5 kg")).toBeVisible();
      await foto("reconferida", previa);
      assert.deepEqual(await snapshot(), antes);
      console.log("OK edição", width, height, "POST 200, 0051 temporário, 0050 sem cadastro, Lab Norte, 490,5 kg, tabelas inalteradas", Object.keys(antes).length);
      await page.close();
    }
    assert.deepEqual(await snapshot(), antes);
    assert.deepEqual(escritas, []);
    assert.deepEqual(erros, []);
    console.log("OK sem escrita, sem erros inesperados, tabelas", Object.keys(antes).join(", "), "capturas", capturas);
  } finally {
    await browser.close();
  }
};

// node scripts/test-supabase-isolated.cjs --importacao-ui --selecao
async function testarSelecao({ page, destino, snapshot, antes, capturas, width }) {
  const texto = `Animais
Brinco;Nome;Espécie;Sexo;Raça
0050;Aurora;Bovino;F;Nelore
0030;Estrela;Bovino;F;Nelore
Pesagens
Brinco;Peso;Data;Tipo;Método
0050;345;10/12/2026;Rotina;Balança
0050;375;15/12/2026;Rotina;Balança
0030;345;15/12/2026;Rotina;Balança
Vacinações
Brinco;Vacina;Aplicação
0050;Vacina A;15/12/2026
0050;Vacina A;15/12/2026
0030;Vacina A;15/12/2026`;
  const previa = page.locator(".importacao-previa");
  const linhas = previa.locator("tbody tr");
  const linha = n => linhas.filter({ has: page.getByText("Linha " + n, { exact: true }) });
  const aba = nome => page.getByRole("tab", { name: new RegExp("^" + nome) }).click();
  const botao = name => page.getByRole("button", { name, exact: true }).click();
  const marcar = async n => {
    const caixa = linha(n).getByRole("checkbox");
    if (width < 640) await caixa.tap();
    else await caixa.click();
  };
  const foto = async nome => {
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    assert.ok(await previa.evaluate(el => el.scrollWidth <= el.clientWidth));
    await previa.screenshot({ path: path.join(capturas, nome + "-" + width + ".png"), animations: "disabled" });
  };
  const ids = [3, 4, 7, 8, 9, 12, 13, 14];
  const conferir = async (ignorados, inicial = false) => {
    const retorno = page.waitForResponse(r => r.url() === destino && r.request().method() === "POST");
    await botao(inicial ? "Analisar lista" : "Conferir alterações");
    const resposta = await retorno;
    assert.equal(resposta.status(), 200);
    const dados = resposta.request().postDataJSON();
    assert.doesNotMatch(JSON.stringify(dados), /ignorado|editado|divergencias|identidadePendente|textoOriginal/);
    const enviados = dados.itens.map(i => parseInt(i.idLocal, 10)).sort((a, b) => a - b);
    assert.deepEqual(enviados, ids.filter(n => !ignorados.includes(n)));
    const json = await resposta.json();
    await expect(previa).toContainText("Conferência concluída");
    await expect(linhas).toHaveCount(8);
    assert.deepEqual(await snapshot(), antes);
    const evento = n => json.itens.find(i => parseInt(i.idLocal, 10) === n);
    const peso = json.previsoesPeso?.find(p => p.idLocalCadastro === "3-animal")?.pesoPrevisto;
    console.log("Seleção", width, JSON.stringify({ enviados, peso, vinculo7: evento(7)?.vinculo.codigo,
      vinculo9: evento(9)?.vinculo.codigo, tabelasIguais: Object.keys(antes).length }));
    return { evento, peso };
  };
  await page.getByLabel("Lista do rebanho").fill(texto);
  const primeira = await conferir([], true);
  assert.equal(primeira.peso, 375);
  assert.equal(primeira.evento(9).vinculo.codigo, "PENDENTE_AMBIGUIDADE");
  assert.ok(primeira.evento(12).vacinacao.avisos.some(a => a.codigo === "POSSIVEL_DUPLICIDADE_LOTE"));
  await foto("selecao");
  await marcar(8);
  await expect(linha(8)).toContainText("Ignorado");
  await expect(previa.locator(".importacao-extra")).toHaveCount(0);
  await foto("ignorado");
  await aba("Ignorados");
  await expect(linhas).toHaveCount(1);
  await foto("aba-ignorados");
  await aba("Todos");
  await marcar(13);
  await marcar(4);
  const segunda = await conferir([4, 8, 13]);
  assert.equal(segunda.peso, 345);
  assert.equal(segunda.evento(9).vinculo.codigo, "ANIMAL_EXISTENTE");
  assert.equal(segunda.evento(9).animal.nome, "Lua");
  for (const n of [9, 14]) {
    await expect(linha(n)).toContainText("Identidade pendente");
    await expect(linha(n)).toContainText("Animal · Lua");
    await expect(linha(n).locator(".importacao-extra")).toHaveCount(0);
  }
  assert.equal(segunda.evento(12).vacinacao.avisos.length, 0);
  await expect(linha(12)).toContainText("Vacinação conferida");
  await linha(7).getByText(/Previsão/).click();
  await expect(linha(7)).toContainText("Peso previsto · 345 kg");
  await foto("previsao-recalculada");
  await aba("Revisar");
  await expect(linhas.locator(".importacao-tipo small")).toHaveText(["Linha 9", "Linha 14"]);
  await foto("identidade");
  await aba("Todos");
  await marcar(3);
  await expect(linha(7)).toContainText("Vínculo a conferir");
  const semCadastro = await conferir([3, 4, 8, 13]);
  for (const n of [7, 12]) {
    assert.equal(semCadastro.evento(n).vinculo.codigo, "SEM_CADASTRO_NO_LOTE");
    await expect(linha(n)).toContainText("Animal não identificado");
  }
  await foto("cadastro-ignorado");
  await marcar(3);
  const retorno = await conferir([4, 8, 13]);
  for (const n of [7, 12]) assert.equal(retorno.evento(n).vinculo.idLocalCadastro, "3-animal");
  await expect(linha(9)).toContainText("Identidade pendente");
  await aba("Pesagens");
  await page.getByRole("searchbox", { name: "Buscar na prévia" }).fill("0050");
  await expect(linhas).toHaveCount(2);
  await foto("filtro");
  await botao("Ignorar do filtro (1)");
  await expect(linhas.locator("input:checked")).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Buscar na prévia" }).fill("");
  await aba("Todos");
  const semPesos = await conferir([4, 7, 8, 13]);
  assert.equal(semPesos.peso, undefined);
  await expect(previa.getByText(/Peso previsto/)).toHaveCount(0);
  await botao("Incluir lista inteira (4)");
  await expect(previa.getByRole("checkbox", { checked: true })).toHaveCount(8);
  const final = await conferir([]);
  assert.equal(final.peso, 375);
  assert.ok(final.evento(13).vacinacao.avisos.some(a => a.codigo === "POSSIVEL_DUPLICIDADE_LOTE"));
  console.log("OK seleção", width, "identidade pendente, duplicidade restaurada, previsões 375/345/375, sem escrita");
}

// node scripts/test-supabase-isolated.cjs --importacao-ui --identidade
async function testarIdentidade({ page, destino, snapshot, antes, capturas, width }) {
  const texto = `Animais
Brinco;Nome;Espécie;Sexo;Raça;Peso
0030;Estrela;Bovino;F;Nelore;
0050;Aurora;Bovino;F;Nelore;
0050;Brisa;Bovino;F;Nelore;
0012;Sol;;;;330
Pesagens
Brinco;Peso;Data;Tipo;Método
0030;345;15/12/2026;Rotina;Balança
0050;310;15/12/2026;Rotina;Balança
0012;460;15/12/2026;Rotina;Balança
00I2;410;15/12/2026;Rotina;Balança
Vacinações
Brinco;Vacina;Aplicação
0030;Vacina B;15/12/2026`;
  const previa = page.locator(".importacao-previa");
  const linha = n => previa.locator("tbody tr").filter({ has: page.getByText("Linha " + n, { exact: true }) });
  const modal = page.getByRole("dialog");
  const clicar = async (name, onde = page) => {
    const botao = onde.getByRole("button", { name, exact: true });
    if (width < 640) await botao.tap();
    else await botao.click();
  };
  const revisar = n => clicar("Revisar identidade", linha(n));
  const foto = async (nome, aberto = false) => {
    await page.mouse.move(1, 1);
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    assert.ok(await previa.evaluate(el => el.scrollWidth <= el.clientWidth));
    if (aberto) assert.ok(await modal.evaluate(el => [el, el.querySelector(".editor-corpo")].every(x =>
      x.scrollWidth <= x.clientWidth && x.clientHeight > 0) && el.offsetHeight <= innerHeight));
    await (aberto ? page : previa).screenshot({ path: path.join(capturas, nome + "-" + width + ".png"), animations: "disabled" });
  };
  let chamadas = 0;
  page.on("request", req => { if (req.url() === destino && req.method() === "POST") chamadas++; });
  const conferir = async inicial => {
    const retorno = page.waitForResponse(r => r.url() === destino && r.request().method() === "POST");
    await clicar(inicial ? "Analisar lista" : "Conferir alterações");
    const resposta = await retorno;
    assert.equal(resposta.status(), 200);
    const dados = resposta.request().postDataJSON();
    assert.doesNotMatch(JSON.stringify(dados), /ignorado|editado|divergencias|identidade|textoOriginal|decisoes|evidencias|sessao|leituraConfirmada/i);
    const json = await resposta.json();
    await expect(previa).toContainText("Conferência concluída");
    assert.deepEqual(await snapshot(), antes);
    return n => json.itens.find(i => parseInt(i.idLocal, 10) === n);
  };
  const confirmar = async n => {
    await revisar(n);
    const caixa = modal.getByRole("checkbox", { name: new RegExp("Linha " + n + "$") });
    await expect(caixa).not.toBeChecked();
    await caixa.check();
    await clicar("Confirmar identidade (1)", modal);
    await expect(linha(n)).toContainText("Identidade confirmada");
  };

  assert.equal(Object.keys(antes).length, 11);
  await page.getByLabel("Lista do rebanho").fill(texto);
  const inicial = await conferir(true);
  for (const n of [9, 10, 15]) assert.equal(inicial(n).vinculo.codigo, "PENDENTE_AMBIGUIDADE");
  assert.equal(inicial(12).codigo, "BRINCO_INCERTO");
  assert.deepEqual(inicial(6).cadastro.comparacoes.filter(c => c.codigo === "DIVERGENTE").map(c => c.campo), ["peso"]);
  assert.equal(inicial(11).vinculo.codigo, "ANIMAL_EXISTENTE");
  await expect(linha(11)).not.toContainText("Revisar identidade");
  await revisar(9);
  await expect(modal).toContainText("Lua");
  await expect(modal).toContainText("Estrela");
  await expect(modal.getByRole("checkbox")).toHaveCount(0);
  await foto("comparacao", true);
  await clicar("Ignorar linha 3", modal);
  await revisar(10);
  await clicar("Ignorar linha 5", modal);
  await revisar(12);
  await foto("leitura", true);
  await clicar("Confirmar leitura de 00I2", modal);
  await expect(linha(12)).toContainText("Grafia do brinco confirmada");
  await expect(previa).toContainText("Conferência desatualizada");
  assert.equal(chamadas, 1);
  const atual = await conferir(false);
  assert.equal(atual(12).codigo, "BRINCO_NAO_ENCONTRADO");
  assert.equal(atual(10).vinculo.codigo, "TEMPORARIO");
  assert.equal(atual(10).vinculo.idLocalCadastro, "4-animal");
  assert.equal(atual(15).vacinacao.vacina.codigo, "VACINA_AMBIGUA");
  for (const n of [9, 15]) {
    assert.equal(atual(n).animal.nome, "Lua");
    assert.equal(atual(n).animal.numero_brinco, "0030");
    assert.equal(atual(n).vinculo.codigo, "ANIMAL_EXISTENTE");
    await expect(linha(n)).toContainText("Identidade pendente");
  }
  await expect(linha(9).locator(".importacao-extra")).toHaveCount(0);
  await foto("pendente");
  await revisar(9);
  await expect(modal).toContainText("Linha 3 · Ignorado");
  await expect(modal.getByRole("checkbox")).toHaveCount(2);
  await expect(modal.locator("input:checked")).toHaveCount(0);
  await foto("dialogo", true);
  await modal.getByRole("checkbox", { name: /Pesagem/ }).check();
  await modal.locator(".editor-corpo").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await foto("eventos", true);
  await clicar("Confirmar identidade (1)", modal);
  await expect(linha(9)).toContainText("Identidade confirmada");
  await expect(linha(9).getByText(/Previsão/)).toBeVisible();
  await expect(linha(15)).toContainText("Identidade pendente");
  await confirmar(15);
  await expect(linha(15)).toContainText("Revisão necessária");
  await confirmar(10);
  await foto("confirmada");
  await revisar(9);
  await clicar("Desfazer confirmação da linha 9", modal);
  await expect(linha(9)).toContainText("Identidade pendente");
  await expect(linha(15)).toContainText("Identidade confirmada");
  await foto("desfeita");
  await confirmar(9);
  assert.equal(chamadas, 2);
  await revisar(9);
  await clicar("Corrigir linha 9", modal);
  await modal.getByLabel("Número do brinco").fill("0012");
  await clicar("Aplicar alterações", modal);
  await expect(previa).not.toContainText("Identidade confirmada");
  const corrigida = await conferir(false);
  assert.equal(corrigida(9).animal.nome, "Sol");
  await expect(linha(9)).not.toContainText("Identidade confirmada");
  await clicar("Editar", linha(9));
  await modal.getByLabel("Número do brinco").fill("0030");
  await clicar("Aplicar alterações", modal);
  await conferir(false);
  await expect(linha(9)).toContainText("Identidade pendente");
  await expect(linha(15)).toContainText("Identidade confirmada");
  assert.equal(chamadas, 4);
  assert.deepEqual(await snapshot(), antes);
  console.log("OK identidade", width, "Lua/Estrela, temporário, só peso, leitura, parcial, vacina ambígua, desfazer, troca e retorno, 4 POST de conferência, 11 tabelas iguais");
}

// node scripts/test-supabase-isolated.cjs --importacao-ui --resolucoes
async function testarResolucoes({ page, destino, snapshot, antes, capturas, width }) {
  const texto = `Brinco;Nome;Espécie;Sexo
0012;Estrela;Bovino;F
Brinco;Vacina;Data
0012;Vacina B;01/01/2026
Brinco;Vacina;Aplicação
0030;Vacina A;10/12/2026
0030;Vacina A;10/12/2026
0030;Vacina A;10/12/2026
Brinco;Peso;Data;Tipo;Método
0030;333;11/12/2026;Rotina;Balança
0030;355;11/12/2026;Rotina;Balança
Brinco;Nome;Espécie;Sexo
0050;Aurora;Bovino;F
Brinco;Peso;Data;Tipo;Método
0050;310;10/12/2026;Rotina;Balança`;
  const previa = page.locator(".importacao-previa");
  const linha = n => previa.locator("tbody tr").filter({ has: page.getByText("Linha " + n, { exact: true }) });
  const modal = page.getByRole("dialog");
  const clicar = async (name, base = modal) => {
    const botao = base.getByRole("button", { name, exact: true });
    if (width < 640) await botao.tap();
    else await botao.click();
  };
  const foto = async (nome, largura) => {
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    assert.ok(await previa.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.ok(await modal.evaluate(el => [el, el.querySelector(".editor-corpo")].every(x =>
      x.scrollWidth <= x.clientWidth && x.clientHeight > 0) && el.offsetHeight <= innerHeight));
    if (largura === width) await page.screenshot({ path: path.join(capturas, nome + "-" + width + ".png"), animations: "disabled" });
  };
  const historico = r => r.vacinacao.avisos.find(a => a.codigo === "POSSIVEL_DUPLICIDADE_HISTORICA");
  let chamadas = 0;
  page.on("request", r => { if (r.url() === destino && r.method() === "POST") chamadas++; });
  const conferir = async (incerta, inicial = false) => {
    const inicio = Date.now();
    const retorno = page.waitForResponse(r => r.url() === destino && r.request().method() === "POST");
    await clicar(inicial ? "Analisar lista" : "Conferir alterações", page);
    const resposta = await retorno;
    assert.equal(resposta.status(), 200);
    const corpo = resposta.request().postDataJSON();
    assert.doesNotMatch(JSON.stringify(corpo), /vacina_id|vacinaId|decisoes|escolhas|sessao|aplicacoes|textoOriginal/i);
    const envio = corpo.itens.find(i => i.idLocal === "4-vacinacao");
    assert.equal(envio.numero_brinco, "0012");
    assert.equal(envio.dados.data_aplicacao, "2026-01-01");
    assert.equal(envio.aplicacaoIncerta, incerta ? true : undefined);
    if (!inicial) assert.equal(envio.dados.fabricante, "Lab Norte");
    assert.equal(corpo.itens.find(i => i.idLocal === "15-pesagem").dados.peso_kg, inicial ? 310 : 312);
    const json = await resposta.json();
    assert.equal(json.itens.find(i => i.idLocal === "13-animal").cadastro.codigo, "NOVO_CANDIDATO");
    assert.equal(json.itens.find(i => i.idLocal === "15-pesagem").vinculo.idLocalCadastro, "13-animal");
    await expect(previa).toContainText("Conferência concluída");
    console.log("Prévia integrada", width, "POST", chamadas, "até o resultado em ms", Date.now() - inicio);
    assert.deepEqual(await snapshot(), antes);
    return json.itens.find(i => i.idLocal === "4-vacinacao");
  };
  assert.equal(Object.keys(antes).length, 11);
  await page.getByLabel("Lista do rebanho").fill(texto);
  const inicial = await conferir(true, true);
  assert.equal(inicial.vinculo.codigo, "PENDENTE_AMBIGUIDADE");
  assert.equal(inicial.vacinacao.aplicacao, "INCERTA");
  assert.equal(inicial.vacinacao.vacina.codigo, "VACINA_AMBIGUA");
  const norte = inicial.vacinacao.vacina.opcoes.find(o => o.fabricante === "Lab Norte");
  await clicar("Escolher vacina", linha(4));
  await expect(modal.getByRole("radio")).toHaveCount(2);
  await expect(modal.locator(":checked")).toHaveCount(0);
  await modal.getByRole("radio", { name: /Lab Norte/ }).check();
  await modal.locator(".editor-corpo").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await foto("produto", 390);
  await clicar("Usar esta vacina");
  await expect(linha(4)).toContainText("Produto escolhido");
  await clicar("Editar", linha(15));
  await modal.getByLabel("Peso (kg)", { exact: true }).fill("312");
  await clicar("Aplicar alterações");
  await expect(linha(15)).toContainText("Editado");
  const produto = await conferir(true);
  assert.equal(produto.vacinacao.vacina.id, norte.id);
  assert.equal(produto.vacinacao.aplicacao, "INCERTA");
  assert.equal(produto.vinculo.codigo, "PENDENTE_AMBIGUIDADE");
  assert.ok(!historico(produto));
  await clicar("Revisar identidade", linha(4));
  await clicar("Ignorar linha 2");
  const identificado = await conferir(true);
  assert.equal(identificado.animal.nome, "Sol");
  assert.equal(identificado.vinculo.codigo, "ANIMAL_EXISTENTE");
  await expect(linha(4)).toContainText("Identidade pendente");
  await expect(linha(4)).not.toContainText("Confirmar aplicação");
  await clicar("Revisar identidade", linha(4));
  await modal.getByRole("checkbox", { name: /Vacinação/ }).check();
  await clicar("Confirmar identidade (1)");
  await clicar("Confirmar aplicação", linha(4));
  await expect(modal).toContainText("01/01/2026");
  await expect(modal).toContainText("Lab Norte");
  await foto("aplicacao", 1366);
  await clicar("Sim, foi aplicada");
  await expect(linha(4)).toContainText("Aplicação aguardando nova conferência");
  const aplicada = await conferir(false);
  assert.equal(aplicada.vacinacao.aplicacao, "INFORMADA");
  assert.equal(historico(aplicada).quantidade, 1);
  await expect(linha(4)).toContainText("Aplicação confirmada por você e conferida");
  await clicar("Revisar histórico", linha(4));
  await expect(modal).toContainText("Ocorrências no histórico");
  await foto("historico", 768);
  await clicar("Manter em revisão");
  await clicar("Comparar registros", linha(6));
  await expect(modal.locator(".identidade-bloco")).toHaveCount(3);
  await foto("repetidas", 360);
  await clicar("Ignorar linha 7");
  await expect(linha(7)).toContainText("Ignorado");
  await expect(linha(6)).toContainText("Comparar registros");
  await expect(linha(8)).toContainText("Comparar registros");
  await conferir(false);
  await linha(7).getByRole("checkbox").check();
  await conferir(false);
  await clicar("Comparar registros", linha(10));
  await expect(modal).toContainText("333 kg");
  await expect(modal).toContainText("355 kg");
  await foto("pesagens", 1920);
  await clicar("Manter em revisão");
  await clicar("Rever aplicação", linha(4));
  await clicar("Desfazer confirmação");
  const desfeita = await conferir(true);
  assert.ok(!historico(desfeita));
  assert.equal(desfeita.vacinacao.aplicacao, "INCERTA");
  await expect(linha(4)).toContainText("Aplicação incerta");
  assert.equal(chamadas, 7);
  assert.deepEqual(await snapshot(), antes);
  console.log("OK resoluções", width, "Aurora nova, pesagem temporária 310/312, Norte entre 2, identidade Sol, aplicação INCERTA/INFORMADA/INCERTA, histórico 0/1/0, trio 3/2/3, pesos divergentes, 7 POST de conferência, 11 tabelas iguais");
}

// node scripts/test-supabase-isolated.cjs --importacao-ui --linhas-repetidas
async function testarLinhasRepetidas({ page, destino, snapshot, antes, width }) {
  const tabela = page.locator(".importacao-previa tbody tr");
  const comparar = page.getByRole("button", { name: "Comparar registros", exact: true });
  async function analisar(linhas) {
    await page.getByLabel("Lista do rebanho").fill(linhas.join("\n"));
    const retorno = page.waitForResponse(r => r.url() === destino && r.request().method() === "POST");
    await page.getByRole("button", { name: "Analisar lista" }).click();
    const resposta = await retorno;
    assert.equal(resposta.status(), 200);
    await expect(page.getByText(/Conferência concluída/)).toBeVisible();
    assert.deepEqual(await snapshot(), antes);
    return (await resposta.json()).itens;
  }
  const mistas = await analisar(["Brinco;Peso;Data da pesagem;Tipo de pesagem;Método;Vacina;Aplicação",
    ...Array(3).fill(";350;01/01/2026;Rotina;Balança;Vacina A;01/01/2026")]);
  assert.equal(mistas.length, 6);
  assert.ok(mistas.every(i => i.codigo === "BRINCO_AUSENTE" && !i.animal));
  await expect(comparar).toHaveCount(6);
  await tabela.nth(1).getByRole("button", { name: "Comparar registros" }).click();
  await expect(page.getByRole("dialog").locator(".identidade-bloco > strong")).toHaveText(
    [2, 3, 4].map(n => "Linha " + n + " · Vacinação"));
  await page.keyboard.press("Escape");
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Limpar", exact: true }).click();

  const linha = "0030;350;01/01/2026;Rotina;Fita;Balança";
  const pesagens = await analisar(["Brinco;Peso;Data;Tipo;Método;Observação", linha,
    "Brinco;Peso;Data;Tipo;Observação;Método", linha]);
  assert.deepEqual(pesagens.map(i => i.pesagem.codigo), ["VALIDA", "VALIDA"]);
  assert.ok(pesagens.every(i => !i.pesagem.avisos.length));
  await expect(tabela).toHaveCount(2);
  await expect(comparar).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Revisar 0" })).toBeVisible();
  console.log("OK linhas repetidas", width, "6 comparações sem brinco, 2 pesagens válidas, Revisar 0, tabelas iguais", Object.keys(antes).length);
}
