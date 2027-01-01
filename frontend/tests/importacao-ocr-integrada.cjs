// E2E local do OCR, Express e PostgreSQL descartável.
const assert = require("node:assert/strict");
const { readFileSync, mkdirSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { chromium, expect } = require("@playwright/test");

const fixtureDir = resolve(__dirname, "fixtures/importacao-ocr");

function pngCabecalho(width, height, bytes = 24) {
  const buffer = Buffer.alloc(bytes);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer);
  if (bytes >= 24) {
    buffer.write("IHDR", 12, "ascii");
    buffer.writeUInt32BE(width, 16);
    buffer.writeUInt32BE(height, 20);
  }
  return buffer;
}

module.exports = async function testar({ fixture, snapshot, propriedade, ana, senhaConta, capturas, api, site }) {
  const browser = await chromium.launch();
  mkdirSync(capturas, { recursive: true });
  try {
    const animaisExistentes = await fixture.query(
      "INSERT INTO animais(nome,especie,sexo,numero_brinco,propriedade_id) VALUES ('Ocr original','Bovino','F','0015',$1),('Ocr semelhante','Bovino','F','0O15',$1) RETURNING id,numero_brinco",
      [propriedade.id],
    );
    const animal0015 = animaisExistentes.rows.find(animal => animal.numero_brinco === "0015");
    const animal0O15 = animaisExistentes.rows.find(animal => animal.numero_brinco === "0O15");
    assert.ok(animal0015 && animal0O15);
    const antes = await snapshot();
    for (const perfil of [
      { width: 390, height: 844, mobile: true },
      { width: 1366, height: 768, mobile: false },
    ]) {
      const page = await browser.newPage({
        viewport: { width: perfil.width, height: perfil.height },
        isMobile: perfil.mobile,
        hasTouch: perfil.mobile,
        reducedMotion: "reduce",
        timezoneId: "America/Sao_Paulo",
        serviceWorkers: "block",
      });
      const erros = [];
      const externos = [];
      const conferencias = [];
      const execucoes = [];
      let perderRespostaExecucao = true;
      const confirmacoesSaida = [];
      let recusarSaida = false;
      let bloquearModelo = false;
      let bloquearWasm = false;
      let liberarWorker;
      let cancelamentoWorker = false;
      let respostaWorkerAposCancelamento = false;
      let concluirRotaWorker;
      const rotaWorkerConcluida = new Promise(resolve => { concluirRotaWorker = resolve; });
      page.on("pageerror", erro => erros.push(erro.message));
      page.on("dialog", async dialogo => {
        confirmacoesSaida.push(dialogo.message());
        if (recusarSaida && dialogo.message().startsWith("Sair da importação")) await dialogo.dismiss();
        else await dialogo.accept();
      });
      page.on("request", requisicao => {
        if (requisicao.method() === "POST" && requisicao.url().startsWith(api) &&
            requisicao.url().endsWith("/importacao/conferir")) conferencias.push(requisicao.postDataJSON());
      });
      page.on("response", resposta => {
        if (cancelamentoWorker && resposta.url().endsWith("/ocr/importacao-73/ocr-worker.mjs")) {
          respostaWorkerAposCancelamento = true;
        }
      });
      await page.route("**/*", async route => {
        const requisicao = route.request();
        if (requisicao.method() === "POST" && requisicao.url().startsWith(api) &&
            requisicao.url().endsWith("/executar")) {
          execucoes.push(requisicao.postDataJSON());
          if (perderRespostaExecucao) {
            perderRespostaExecucao = false;
            const respostaDoExpress = await route.fetch();
            assert.equal(respostaDoExpress.status(), 200, "o Express conclui o lote antes de a resposta se perder");
            await respostaDoExpress.dispose();
            return route.abort("failed");
          }
        }
        if (new URL(requisicao.url()).hostname === "127.0.0.1") return route.continue();
        externos.push(requisicao.url());
        return route.abort();
      });
      await page.route("**/ocr/importacao-73/por.traineddata", route => {
        if (bloquearModelo) return route.fulfill({ status: 404, body: "modelo local de teste indisponível" });
        return route.continue();
      });
      await page.route("**/ocr/importacao-73/ocr-core.mjs", route => {
        if (bloquearWasm) return route.fulfill({ status: 404, body: "WASM local de teste indisponível" });
        return route.continue();
      });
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

      const imagem = page.locator(".importacao-imagem input[type=file]").first();
      await expect(imagem).toBeEnabled({ timeout: 15000 });
      await imagem.setInputFiles({ name: "invalida.png", mimeType: "image/png", buffer: Buffer.from("não é uma imagem") });
      await expect(page.getByRole("alert")).toContainText("imagem PNG ou JPEG válida");
      await imagem.setInputFiles({ name: "tipo-invalido.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg/>") });
      await expect(page.getByRole("alert")).toContainText("Selecione uma imagem PNG ou JPEG.");
      await imagem.setInputFiles({ name: "vazia.png", mimeType: "image/png", buffer: Buffer.alloc(0) });
      await expect(page.getByRole("alert")).toContainText("imagem PNG ou JPEG válida");
      await imagem.setInputFiles({ name: "acima-10-mib.png", mimeType: "image/png", buffer: pngCabecalho(1, 1, 10 * 1024 * 1024 + 1) });
      await expect(page.getByRole("alert")).toContainText("excede o limite de 10 MiB");
      await imagem.setInputFiles({ name: "acima-8-milhoes.png", mimeType: "image/png", buffer: pngCabecalho(5000, 2000) });
      await expect(page.getByRole("alert")).toContainText("excede o limite de 8 milhões de pixels");
      assert.equal(conferencias.length, 0);
      assert.deepEqual(await snapshot(), antes, "arquivo inválido não grava registros");
      const imageBytes = readFileSync(join(fixtureDir, "07-glyph-parecidos.png"));
      await imagem.setInputFiles({ name: "brincos-ambiguos.png", mimeType: "image/png", buffer: imageBytes });
      await expect(page.getByRole("img", { name: "Imagem original: brincos-ambiguos.png" })).toBeVisible();

      // Um recurso local indisponível deve produzir erro recuperável sem alcançar a API.
      bloquearModelo = true;
      await page.getByRole("button", { name: "Ler imagem", exact: true }).click();
      await expect(page.getByRole("alert")).toContainText("modelo local", { timeout: 30000 });
      bloquearModelo = false;

      // Cancelamento durante o carregamento lazy do worker não pode preencher a transcrição.
      let liberar;
      const gate = new Promise(resolve => { liberar = resolve; });
      await page.route("**/ocr/importacao-73/ocr-worker.mjs", async route => {
        liberarWorker = () => route.continue().catch(() => {});
        await gate;
        try { await liberarWorker?.(); } finally { concluirRotaWorker(); }
      });
      await page.getByRole("button", { name: "Ler imagem", exact: true }).click();
      await expect(page.locator(".importacao-imagem").getByRole("status"))
        .toContainText("Carregando o OCR local", { timeout: 10000 });
      await page.getByRole("button", { name: "Cancelar OCR", exact: true }).click();
      cancelamentoWorker = true;
      liberar();
      await rotaWorkerConcluida;
      await expect(page.getByRole("alert")).toHaveText("Leitura cancelada.");
      await expect(page.getByLabel("Texto extraído e editável")).toHaveValue("");
      console.log(`OCR cancelado: resposta tardia do módulo worker ${respostaWorkerAposCancelamento ? "chegou" : "não chegou antes do aborto da requisição"}; transcrição vazia`);
      await page.unroute("**/ocr/importacao-73/ocr-worker.mjs");

      bloquearWasm = true;
      await page.getByRole("button", { name: "Ler imagem", exact: true }).click();
      await expect(page.getByRole("alert")).toContainText("Não foi possível iniciar o leitor local", { timeout: 30000 });
      bloquearWasm = false;

      // Trocar de arquivo substitui canvas e leitura anterior; a próxima leitura é explícita.
      await page.getByLabel("Selecionar outra imagem").setInputFiles({ name: "alternativa.png", mimeType: "image/png",
        buffer: readFileSync(join(fixtureDir, "01-nitido-0012-0007.png")) });
      await expect(page.getByRole("img", { name: "Imagem original: alternativa.png" })).toBeVisible();
      await page.getByLabel("Selecionar outra imagem").setInputFiles({ name: "brincos-ambiguos.png", mimeType: "image/png", buffer: imageBytes });
      await expect(page.getByRole("img", { name: "Imagem original: brincos-ambiguos.png" })).toBeVisible();
      await page.getByRole("button", { name: "Ler imagem", exact: true }).click();
      const transcricao = page.getByLabel("Texto extraído e editável");
      const revisaoGeral = page.getByRole("checkbox", {
        name: "Revisei a transcrição, os brincos e a correspondência de cada linha com a imagem.",
      });
      const gerarPrevia = page.getByRole("button", { name: "Gerar prévia do texto corrigido" });
      const previa = page.locator(".importacao-previa");
      await expect(transcricao).toHaveValue(/0015/, { timeout: 30000 });
      assert.equal(conferencias.length, 0, "OCR não inicia conferência");

      if (!perfil.mobile) {
        // Smoke adicional da matriz anterior: linhas de lista, colunas estreitas e imagem vazia.
        for (const [nome, arquivo] of [
          ["impressa.png", "01-nitido-0012-0007.png"],
          ["lista.jpg", "02-lista-jpg-simulada.jpg"],
          ["colunas.png", "03-colunas-apertadas.png"],
        ]) {
          await page.getByLabel("Selecionar outra imagem").setInputFiles({ name: nome,
            mimeType: nome.endsWith(".jpg") ? "image/jpeg" : "image/png", buffer: readFileSync(join(fixtureDir, arquivo)) });
          await expect(page.getByRole("img", { name: `Imagem original: ${nome}` })).toBeVisible();
          await page.getByRole("button", { name: "Ler imagem", exact: true }).click();
          if (arquivo === "01-nitido-0012-0007.png") {
            await expect(transcricao).toHaveValue(/0012[\s\S]*0007/, { timeout: 30000 });
            const textoImpressa = await transcricao.inputValue();
            assert.match(textoImpressa, /0012/);
            assert.match(textoImpressa, /0007/);
          } else if (arquivo === "02-lista-jpg-simulada.jpg") {
            await expect(transcricao).toHaveValue(/1042[\s\S]*2087[\s\S]*3301/, { timeout: 30000 });
            const textoFoto = await transcricao.inputValue();
            for (const numero of ["1042", "2087", "3301"]) assert.ok(textoFoto.includes(numero), `foto precisa manter ${numero}`);
          } else {
            await expect(transcricao).toHaveValue(/0012[\s\S]*0007/, { timeout: 30000 });
            const textoColunas = await transcricao.inputValue();
            assert.match(textoColunas, /0012\s+384\s+12\/03\/2024/);
            assert.match(textoColunas, /0007\s+291\s+05\/11\/2023/);
            await revisaoGeral.check();
            await gerarPrevia.click();
            await expect(page.getByRole("alert")).toBeVisible();
            await expect(previa).toHaveCount(0);
            assert.equal(conferencias.length, 0, "colunas apertadas não liberam vínculo por confirmação geral");
            assert.deepEqual(await snapshot(), antes, "colunas ambíguas continuam sem escrita antes do vínculo manual");
          }
        }
        await page.getByLabel("Selecionar outra imagem").setInputFiles({ name: "sem-texto.png", mimeType: "image/png",
          buffer: readFileSync(join(fixtureDir, "10-sem-texto.png")) });
        await page.getByRole("button", { name: "Ler imagem", exact: true }).click();
        await expect(page.getByRole("alert")).toContainText("Não foi encontrado texto legível", { timeout: 30000 });
        await expect(transcricao).toHaveValue("");
        await page.getByLabel("Selecionar outra imagem").setInputFiles({ name: "brincos-ambiguos.png", mimeType: "image/png", buffer: imageBytes });
        await page.getByRole("button", { name: "Ler imagem", exact: true }).click();
        await expect(transcricao).toHaveValue(/0015/, { timeout: 30000 });
        assert.deepEqual(await snapshot(), antes, "smoke de imagens não grava registros");
        assert.equal(conferencias.length, 0, "smoke de imagens não inicia conferência");
      }

      // A imagem tem brinco legível, mas não cabeçalhos/campos suficientes para gerar candidatos.
      const leituraOriginal = await transcricao.inputValue();
      const brincoObservado = leituraOriginal.match(/\b0015\b/)?.[0];
      assert.equal(brincoObservado, "0015", "a fixture 07 precisa observar o zero-padded 0015");
      await revisaoGeral.focus();
      await page.keyboard.press("Space");
      await gerarPrevia.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(previa).toHaveCount(0);
      assert.equal(conferencias.length, 0, "texto bruto sem campos não gera POST");
      assert.deepEqual(await snapshot(), antes, "texto bruto sem campos não gera candidatos nem grava dados");

      // Cabeçalhos e dados abaixo são sintéticos; só o brinco 0015 veio da imagem.
      await transcricao.fill(`Animais\nBrinco;Nome;Espécie;Sexo\n${brincoObservado};Sintético;Bovino;F`);
      await revisaoGeral.focus();
      await page.keyboard.press("Space");
      await gerarPrevia.focus();
      await page.keyboard.press("Enter");
      await expect(previa).toBeVisible();
      await expect(page.getByRole("img", { name: "Imagem original: brincos-ambiguos.png" })).toBeVisible();
      await expect(previa).toContainText("transcrição da imagem");
      await expect(previa).toContainText("compare o brinco com a imagem");
      await expect(page.getByRole("button", { name: "Conferir alterações", exact: true })).toBeDisabled();
      assert.equal(conferencias.length, 0, "revisão geral não vincula brincos");
      assert.deepEqual(await snapshot(), antes, "OCR e prévia não gravam registros");
      if (perfil.mobile) {
        await page.screenshot({ path: join(capturas, `ocr-${perfil.width}-previa-pendente.png`), fullPage: true });
        assert.deepEqual(erros, []);
        assert.deepEqual(externos, []);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const ampliar = page.getByRole("button", { name: "Ampliar imagem", exact: true });
        await expect(ampliar).toHaveAttribute("aria-expanded", "false");
        await ampliar.click();
        const ajustar = page.getByRole("button", { name: "Ajustar imagem ao painel", exact: true });
        await expect(ajustar).toHaveAttribute("aria-expanded", "true");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "imagem ampliada não cria overflow horizontal");
        await ajustar.click();
        recusarSaida = true;
        await page.getByRole("link", { name: "Voltar para animais" }).click();
        assert.ok(confirmacoesSaida.some(mensagem => mensagem.startsWith("Sair da importação")), "navegação avisa sobre descarte");
        await expect(page.getByRole("img", { name: "Imagem original: brincos-ambiguos.png" })).toBeVisible();
        await expect(previa).toBeVisible();
        assert.deepEqual(await snapshot(), antes, "cancelar navegação mantém OCR sem gravar dados");
        recusarSaida = false;
        await page.getByRole("button", { name: "Voltar à transcrição" }).click();
        await page.getByRole("button", { name: "Remover imagem", exact: true }).click();
        await expect(page.getByRole("img", { name: /Imagem original/ })).toHaveCount(0);
        assert.deepEqual(await snapshot(), antes, "descarte da imagem não grava registros");
        await page.goto(`${site}/animais`);
        await expect(page.getByRole("heading", { name: "Gestão de animais", exact: true })).toBeVisible();
        assert.deepEqual(await snapshot(), antes, "navegar para fora do OCR não grava registros");
        await page.close();
        console.log(`OK OCR ${perfil.width}x${perfil.height}: leitura local, brinco 0015 observado; campos da prévia são sintéticos`);
        continue;
      }

      recusarSaida = true;
      await page.getByRole("button", { name: "Sair", exact: true }).click();
      assert.ok(confirmacoesSaida.some(mensagem => mensagem.startsWith("Sair da importação")),
        "sair pela ação da conta avisa antes de descartar o rascunho OCR");
      await expect(page.getByRole("img", { name: "Imagem original: brincos-ambiguos.png" })).toBeVisible();
      await expect(previa).toBeVisible();
      assert.deepEqual(await snapshot(), antes, "recusar logout preserva a prévia OCR sem gravar");
      recusarSaida = false;

      // Mantém a saída observada pelo OCR e corrige só o brinco antes da conferência.
      await page.getByRole("button", { name: "Voltar à transcrição" }).click();
      const editavel = page.getByLabel("Texto extraído e editável");
      await editavel.fill("Pesagens\nBrinco;Peso;Data;Tipo\n0O15;330;01/01/2026;Rotina");
      await page.getByRole("checkbox", {
        name: "Revisei a transcrição, os brincos e a correspondência de cada linha com a imagem.",
      }).check();
      await page.getByRole("button", { name: "Gerar prévia do texto corrigido" }).click();
      await expect(page.getByRole("button", { name: "Conferir alterações", exact: true })).toBeDisabled();
      const linhasBrinco = previa.getByRole("row").filter({ hasText: "0O15" });
      await expect(linhasBrinco).toHaveCount(1);
      await linhasBrinco.getByRole("button", { name: "Revisar identidade" }).click();
      const dialogoLeitura = page.getByRole("dialog");
      await expect(dialogoLeitura).toContainText("0O15");
      const ignorarLinha = dialogoLeitura.getByRole("button", { name: /^Ignorar linha \d+$/ });
      const acaoIgnorar = await ignorarLinha.innerText();
      const numeroLinha = acaoIgnorar.match(/\d+$/)?.[0];
      assert.ok(numeroLinha, "a linha OCR apresenta número de origem para ignorar e reincluir");
      await dialogoLeitura.getByRole("button", { name: "Confirmar leitura de 0O15" }).click();
      await expect(page.getByRole("button", { name: "Conferir alterações", exact: true })).toBeEnabled();
      await linhasBrinco.getByRole("button", { name: "Revisar identidade" }).click();
      await ignorarLinha.click();
      await expect(previa.getByText(/Todos os registros foram ignorados/)).toBeVisible();
      assert.equal(conferencias.length, 0, "ignorar a linha ainda não confere nem grava");
      await previa.getByRole("button", { name: "Incluir lista inteira (1)", exact: true }).click();
      await expect(page.getByRole("button", { name: "Conferir alterações", exact: true })).toBeDisabled();
      assert.equal(conferencias.length, 0, "reincluir a linha ainda não confere nem grava");
      await linhasBrinco.getByRole("button", { name: "Revisar identidade" }).click();
      await dialogoLeitura.getByRole("button", { name: "Confirmar leitura de 0O15" }).click();
      assert.equal(conferencias.length, 0, "correção individual ainda exige conferência oficial");
      await expect(page.getByRole("button", { name: "Conferir alterações", exact: true })).toBeEnabled();
      await expect(page.getByRole("button", { name: "Preparar plano definitivo" })).toBeDisabled();
      assert.deepEqual(await snapshot(), antes);
      await page.getByRole("button", { name: "Revisar identidade" }).click();
      await page.getByRole("dialog").getByRole("button", { name: `Corrigir linha ${numeroLinha}` }).click();
      const editorBrinco = page.getByRole("dialog");
      await editorBrinco.getByLabel("Número do brinco").fill("0O16");
      await editorBrinco.getByRole("button", { name: "Aplicar alterações" }).click();
      await expect(page.getByRole("button", { name: "Conferir alterações", exact: true })).toBeDisabled();
      assert.equal(conferencias.length, 0, "editar brinco após leitura invalida a conferência");
      assert.deepEqual(await snapshot(), antes);
      await page.getByRole("button", { name: "Revisar identidade" }).click();
      const dialogoEdicaoRetorno = page.getByRole("dialog");
      await expect(dialogoEdicaoRetorno).toContainText("0O16");
      await dialogoEdicaoRetorno.getByRole("button", { name: `Corrigir linha ${numeroLinha}` }).click();
      const editorBrincoRetorno = page.getByRole("dialog");
      await editorBrincoRetorno.getByLabel("Número do brinco").fill("0O15");
      await editorBrincoRetorno.getByRole("button", { name: "Aplicar alterações" }).click();
      await page.getByRole("button", { name: "Revisar identidade" }).click();
      const dialogoLeituraFinal = page.getByRole("dialog");
      await expect(dialogoLeituraFinal).toContainText("0O15");
      await dialogoLeituraFinal.getByRole("button", { name: "Confirmar leitura de 0O15" }).click();
      await expect(page.getByRole("button", { name: "Conferir alterações", exact: true })).toBeEnabled();
      assert.equal(conferencias.length, 0, "a grafia restaurada ainda aguarda conferência oficial");
      assert.deepEqual(await snapshot(), antes);
      await page.screenshot({ path: join(capturas, `ocr-${perfil.width}-revisao-identidade.png`), fullPage: true });

      const conferir = page.getByRole("button", { name: "Conferir alterações", exact: true });
      await expect(conferir).toBeEnabled();
      await conferir.click();
      await expect.poll(() => conferencias.length).toBeGreaterThan(0);
      for (const corpo of conferencias) {
        assert.ok(corpo.itens.some(item => item.numero_brinco === "0O15"), "POST conserva a leitura corrigida literalmente");
        assert.ok(corpo.itens.every(item => item.numero_brinco !== "0015"), "POST nunca envia o identificador semelhante 0015");
        assert.ok(corpo.itens.every(item => !Object.hasOwn(item, "origem")));
      }
      assert.deepEqual(await snapshot(), antes);
      const preparar = page.getByRole("button", { name: "Preparar plano definitivo" });
      await expect(preparar).toBeDisabled();
      await page.getByRole("button", { name: "Revisar identidade" }).click();
      const dialogoVinculo = page.getByRole("dialog");
      await expect(dialogoVinculo).toContainText("Ocr semelhante");
      await expect(dialogoVinculo.getByRole("checkbox", { name: /Pesagem · Linha/ })).toBeVisible();
      await dialogoVinculo.getByRole("checkbox", { name: /Pesagem · Linha/ }).check();
      await dialogoVinculo.getByRole("button", { name: /Confirmar identidade/ }).click();
      await expect(preparar).toBeEnabled();
      await preparar.click();
      await page.getByRole("button", { name: "Preparar plano", exact: true }).click();
      const confirmar = page.getByRole("button", { name: "Confirmar autorização do plano" });
      const partes = page.getByRole("navigation", { name: "Partes do plano" });
      const comPartes = await partes.count() > 0;
      const quantidade = comPartes ? Number((await partes.innerText()).match(/de (\d+)/)?.[1] || 1) : 1;
      for (let numero = 1; numero <= quantidade; numero++) {
        const reg = page.getByRole("region", { name: `Registros da parte ${numero}` });
        await expect(reg).toBeVisible();
        const aceitesDaParte = reg.getByRole("checkbox", { name: "Aceito este efeito" });
        await expect.poll(() => aceitesDaParte.count()).toBeGreaterThan(0);
        for (const aceite of await aceitesDaParte.all()) await aceite.check();
        if (numero < quantidade) await partes.getByRole("button", { name: "Próxima parte" }).click();
      }
      await page.screenshot({ path: join(capturas, `ocr-${perfil.width}-plano-aceites.png`), fullPage: true });
      console.log(`Plano antes de confirmar ${perfil.width}:\n${await page.locator(".importacao-plano").ariaSnapshot()}`);
      await expect(confirmar).toBeEnabled();
      await confirmar.click();
      await expect(page.getByText(/Plano confirmado para execução futura/)).toBeVisible();
      assert.deepEqual(await snapshot(), antes);
      await page.getByRole("button", { name: "Acompanhar execução" }).click();
      await page.getByRole("button", { name: "Iniciar execução" }).click();
      await expect(page.getByText(/resultado do lote ainda não foi confirmado/i)).toBeVisible();
      assert.equal(execucoes.length, 1, "o primeiro POST ao Express é executado uma única vez");
      await page.getByRole("button", { name: "Consultar resultado", exact: true }).click();
      await expect(page.getByText(/Todos os lotes foram concluídos/i)).toBeVisible();
      assert.equal(execucoes.length, 1, "consultar o recibo recupera o resultado sem repetir o POST");
      const final = await fixture.query(`SELECT a.id,a.numero_brinco,p.id AS pesagem_id,p.peso_kg::text,p.data_pesagem::text
        FROM animais a LEFT JOIN pesagens p ON p.animal_id=a.id
        WHERE a.propriedade_id=$1 AND a.numero_brinco IN ('0015','0O15') ORDER BY a.numero_brinco,p.id`, [propriedade.id]);
      const original = final.rows.filter(linha => linha.numero_brinco === "0015");
      const corrigido = final.rows.filter(linha => linha.numero_brinco === "0O15");
      assert.equal(original.length, 1, "o animal 0015 original permanece único");
      assert.equal(original[0].id, animal0015.id);
      assert.equal(original[0].pesagem_id, null, "a pesagem OCR não foi associada ao animal 0015");
      assert.equal(corrigido.length, 1, "o animal 0O15 existente recebeu o evento");
      assert.equal(corrigido[0].id, animal0O15.id);
      assert.ok(corrigido[0].pesagem_id, "a pesagem está vinculada ao animal 0O15" );
      assert.equal(corrigido[0].peso_kg, "330.00");
      assert.equal(corrigido[0].data_pesagem, "2026-01-01");
      assert.deepEqual(erros, []);
      assert.deepEqual(externos, []);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: join(capturas, `ocr-${perfil.width}-concluido.png`), fullPage: true });
      console.log(`OK OCR ${perfil.width}x${perfil.height}: brinco 0015 observado e corrigido para 0O15; campos de negócio sintéticos; conferência e execução explícitas`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
};
