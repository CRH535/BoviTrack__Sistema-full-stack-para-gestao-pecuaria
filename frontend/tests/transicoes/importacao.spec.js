import { expect, test } from "@playwright/test";
import { interpretarTexto } from "../../src/utils/importacao/interpretarTexto.js";
import { projetar } from "../../src/utils/importacao/conferencia.js";

test.use({ timezoneId: "America/Sao_Paulo" });

const fazenda = { id: 1, nome: "Fazenda Santa Clara", cidade: "Campinas", estado: "SP", area: 125 };
const animal = { id: 1, nome: "Estrela", numero_brinco: "0012", sexo: "F", especie: "Bovino", raca: "Nelore",
  propriedade_id: 1, propriedade: fazenda.nome, peso: 350, data_nascimento: "2024-01-15", lotes: [] };
const rota = "/animais/importar";
const mista = `Animais
Brinco;Nome;Espécie;Sexo;Raça
0012;Lua;Bovino;F;Nelore
0013;Sol;Bovino;M;Angus

Pesagens
Brinco;Peso;Data;Tipo;Método
0012;350,5;15/12/2026;Rotina;Balança
0013;420;16/12/2026;Rotina;Fita

Vacinações
Brinco;Vacina;Aplicação;Próxima dose
0012;Vacina A;15/12/2026;15/01/2027`;
const problemas = `Pesagens
Brinco;Peso;Data;Tipo
0012;350;15/12/2026;Rotina
0012;350;15/12/2026;Rotina
00I3;420;16/12/2026;Rotina
0014;abc;31/02/2026;Rotina

revisar anotação`;

function simularConferencia(itens) {
  const previsoesPeso = [];
  const resposta = itens.map(({ idLocal, tipo, numero_brinco, dados, incerto }) => {
    const r = { idLocal, tipo, codigo: incerto ? "BRINCO_INCERTO" : "BRINCO_NAO_ENCONTRADO" };
    if (numero_brinco === "0013") {
      r.codigo = "ANIMAL_ENCONTRADO";
      r.animal = { id: 13, nome: "Sol", numero_brinco };
    }
    if (tipo === "animal") {
      r.cadastro = { codigo: r.animal ? "EXISTENTE" : "NOVO_CANDIDATO", pendencias: [], comparacoes: [] };
      if (!r.animal) r.cadastro.referenciaTemporaria = idLocal;
      return r;
    }
    const novo = itens.find(i => i.tipo === "animal" && i.numero_brinco === numero_brinco);
    r.vinculo = r.animal ? { codigo: "ANIMAL_EXISTENTE" } : novo ?
      { codigo: "TEMPORARIO", idLocalCadastro: novo.idLocal } : { codigo: "SEM_CADASTRO_NO_LOTE" };
    const detalhe = { codigo: r.animal || novo ? "VALIDA" : "VINCULO_PENDENTE", avisos: [], pendencias: [] };
    if (tipo === "pesagem") {
      r.pesagem = detalhe;
      if (novo || r.animal) previsoesPeso.push({
        ...(r.animal ? { animalId: 13 } : { idLocalCadastro: novo.idLocal }),
        codigo: "PREVISTA", pesoAtual: 300, pesoPrevisto: dados.peso_kg, avisos: [], consideradas: [idLocal], revisar: [],
      });
    } else {
      r.vacinacao = { ...detalhe, aplicacao: "INFORMADA",
        vacina: { codigo: "IDENTIFICADA", id: 1, nome: dados.vacina, fabricante: "Lab A" } };
    }
    return r;
  });
  return { itens: resposta.reverse(), escopoPrevisao: "REQUISICAO_ATUAL", previsoesPeso };
}

async function ambiente(page, { propriedades = [fazenda], admin = false, logado = true, falhar, segundaConta = false, conferir } = {}) {
  const usuario = {
    id: segundaConta ? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    email: segundaConta ? "outra@example.test" : "teste@example.test", aud: "authenticated",
    role: "authenticated", user_metadata: { nome: "Conta de teste" },
    app_metadata: { bovitrack_perfil: admin ? "admin" : "usuario" }, created_at: "2026-01-01T00:00:00Z",
  };
  if (logado) {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const codificar = (valor) => Buffer.from(JSON.stringify(valor)).toString("base64url");
    const token = [codificar({ alg: "HS256", typ: "JWT" }), codificar({ exp, sub: usuario.id }), "fixture"].join(".");
    await page.addInitScript(({ user, token, exp }) => {
      if (localStorage.getItem("bovitrack_preferences")) return;
      localStorage.setItem("bovitrack_preferences", JSON.stringify({
        tutorialByUser: { [user.id]: { status: "skipped", step: 0 } },
      }));
      localStorage.setItem("bovitrack-supabase-auth.bovitrack.test", JSON.stringify({
        user, access_token: token, expires_at: exp, refresh_token: "fixture", token_type: "bearer", expires_in: 3600,
      }));
    }, { user: usuario, token, exp });
  }
  const chamadas = [];
  const envios = [];
  const erros = [];
  const headers = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "*" };
  page.on("pageerror", (e) => erros.push(e.message));
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type()) && !(falhar && m.text().includes("503"))) erros.push(m.text());
  });
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === "127.0.0.1" && req.method() === "GET") return route.continue();
    if (req.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    if (url.hostname === "auth.bovitrack.test") return route.fulfill({ headers, json: usuario });
    if (url.hostname !== "api.bovitrack.test") {
      erros.push("Destino inesperado " + url.hostname);
      return route.abort();
    }
    chamadas.push(req.method() + " " + url.pathname + url.search);
    if (req.method() === "POST" && propriedades.some(p => url.pathname === "/propriedades/" + p.id + "/importacao/conferir")) {
      const corpo = req.postDataJSON();
      expect(Object.keys(corpo)).toEqual(["itens"]);
      expect(Buffer.byteLength(req.postData())).toBeLessThanOrEqual(92000);
      expect(corpo.itens.length).toBeLessThanOrEqual(200);
      expect(corpo.itens.length).toBeGreaterThan(0);
      expect(req.headers().authorization).toMatch(/^Bearer /);
      envios.push(corpo.itens);
      const resposta = simularConferencia(corpo.itens);
      const ajuste = await conferir?.(resposta, envios.length);
      return route.fulfill({ headers, json: resposta, ...ajuste });
    }
    if (req.method() !== "GET") {
      erros.push("Escrita indevida " + url.pathname);
      return route.abort();
    }
    if (url.pathname === "/propriedades" && falhar?.()) {
      return route.fulfill({ headers, status: 503, json: { mensagem: "Indisponível" } });
    }
    const dados = {
      "/propriedades": propriedades, "/animais": [animal], "/animais/1": animal,
      "/animais/1/pesagens/resumo": { resumo: {}, evolucao: [] },
      "/animais/1/producoes-leiteiras/resumo": { resumo: { total_litros: 0, media_diaria: 0 }, evolucao: [] },
      "/animais/1/desmamas": { eventos: [] },
    };
    return route.fulfill({ headers, json: dados[url.pathname] ?? [] });
  });
  return { chamadas, erros, envios };
}

async function analisar(page, texto) {
  await page.getByLabel("Lista do rebanho").fill(texto);
  await page.getByRole("button", { name: "Analisar lista" }).click();
  await expect(page.getByRole("heading", { name: "Prévia da lista" })).toBeFocused();
}

const campo = (page) => page.getByLabel("Lista do rebanho");
const botao = (page, name) => page.getByRole("button", { name, exact: true });
const propriedade = (page) => page.getByRole("combobox", { name: "Propriedade", exact: true });
const linhas = (page) => page.locator(".importacao-previa tbody tr");

test("entrada CSV mantém a prévia ao cancelar a leitura e ao recusar a substituição", async ({ page }, testInfo) => {
  const rede = await ambiente(page);
  await page.addInitScript(() => {
    const ler = Blob.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      if (this.name === "leitura-lenta.csv") {
        await new Promise(resolve => { window.concluirLeituraCsv = resolve; });
      }
      return ler.call(this);
    };
  });
  await page.goto(rota);
  await analisar(page, mista);
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();

  const entrada = page.getByLabel("Arquivo CSV ou XLSX");
  const selecionar = (name, body) => entrada.setInputFiles({
    name, mimeType: "text/csv", buffer: Buffer.from(body),
  });
  const csv = "Brinco;Nome;Espécie;Sexo\n0017;Aurora;Bovino;F";
  await selecionar("leitura-lenta.csv", csv);
  await botao(page, "Analisar arquivo").focus();
  await page.keyboard.press("Enter");
  await botao(page, "Cancelar leitura").focus();
  await page.keyboard.press("Enter");
  await expect(entrada).toBeFocused();
  await page.evaluate(() => window.concluirLeituraCsv());
  await selecionar("malformado.csv", 'Brinco;Nome\n0017;"sem fechamento');
  await botao(page, "Analisar arquivo").click();
  await expect(page.locator(".importacao-arquivo").getByRole("alert")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Prévia da lista" })).toBeVisible();
  expect(rede.envios).toHaveLength(1);

  await selecionar("ambiguo.csv", "Brinco,Nome;Sexo\n0012,Lua;F");
  await botao(page, "Analisar arquivo").click();
  const separador = page.getByRole("combobox", { name: "Separador do CSV" });
  await expect(separador).toBeFocused();
  await expect(botao(page, "Analisar arquivo")).toBeDisabled();
  await separador.selectOption(",");
  await expect(botao(page, "Analisar arquivo")).toBeEnabled();
  expect(rede.envios).toHaveLength(1);

  await selecionar("aurora.csv", csv);
  const cancelado = page.waitForEvent("dialog").then(dialog => dialog.dismiss());
  await botao(page, "Analisar arquivo").click();
  await cancelado;
  await expect(linhas(page).filter({ hasText: "0012" }).first()).toBeVisible();
  expect(rede.envios).toHaveLength(1);

  const aceito = page.waitForEvent("dialog").then(dialog => dialog.accept());
  await botao(page, "Analisar arquivo").click();
  await aceito;
  await expect(page.getByRole("heading", { name: "Prévia da lista" })).toBeFocused();
  await expect(page.locator(".importacao-previa .importacao-arquivo-nome")).toHaveText(/aurora\.csv/);
  await expect(linhas(page).filter({ hasText: "0017" })).toBeVisible();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios).toHaveLength(2);
  await page.screenshot({ path: testInfo.outputPath("previa-arquivo.png"), fullPage: true });
  await verificarRedeELayout(page, rede);
  const voltar = page.getByRole("link", { name: "Voltar para animais" });
  const manter = page.waitForEvent("dialog").then(dialog => dialog.dismiss());
  await voltar.press("Enter");
  await manter;
  await expect(linhas(page).filter({ hasText: "0017" })).toBeVisible();
  const descartar = page.waitForEvent("dialog").then(dialog => dialog.accept());
  await voltar.press("Enter");
  await descartar;
  await expect(page).toHaveURL(/\/animais$/);
});

async function verificarRedeELayout(page, { chamadas, erros }) {
  expect(erros).toEqual([]);
  expect(chamadas).toContain("GET /propriedades?page=1&limit=100");
  expect([...new Set(chamadas.filter(c => !/^POST \/propriedades\/\d+\/importacao\/conferir$/.test(c)))])
    .toEqual(["GET /propriedades?page=1&limit=100"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test("a rota direta exige autenticação", async ({ page }) => {
  const { chamadas } = await ambiente(page, { logado: false });
  await page.goto(rota);
  await expect(page).toHaveURL(/\/login$/);
  await expect(campo(page)).toHaveCount(0);
  expect(chamadas).toEqual([]);
});

test("acesso pela gestão, retorno, ficha individual e cadastro", async ({ page }) => {
  const { chamadas, erros, envios } = await ambiente(page);
  await page.goto("/animais");
  await page.getByRole("link", { name: "Importar rebanho" }).click();
  await expect(page).toHaveURL(/\/animais\/importar$/);
  await expect(campo(page)).toBeVisible();
  await analisar(page, mista);
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  await expect(page.getByText("Novo animal", { exact: true })).toBeVisible();
  await expect(page.getByText("Animal já cadastrado", { exact: true })).toBeVisible();
  expect(envios).toHaveLength(1);
  expect(envios[0].filter(i => i.numero_brinco === "0012").map(i => i.tipo)).toEqual(["animal", "pesagem", "vacinacao"]);
  await page.getByRole("link", { name: "Voltar para animais" }).click();
  await expect(page).toHaveURL(/\/animais$/);
  await page.getByText("Ver ficha", { exact: true }).click();
  await expect(page).toHaveURL(/\/animais\/1$/);
  await expect(page.getByRole("heading", { level: 1, name: "Estrela" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Informações do animal" })).toBeVisible();
  await page.goto("/animais?novo=1");
  await expect(page.getByLabel("Nome", { exact: true })).toBeVisible();
  expect(chamadas.every(r => r.startsWith("GET ") || r === "POST /propriedades/1/importacao/conferir")).toBe(true);
  expect(erros).toEqual([]);
});

test("orienta quem ainda não possui propriedades", async ({ page }) => {
  const rede = await ambiente(page, { propriedades: [] });
  await page.goto(rota);
  await expect(page.getByRole("link", { name: "Cadastrar propriedade" })).toHaveAttribute("href", "/propriedades?novo=1");
  await expect(campo(page)).toHaveCount(0);
  await verificarRedeELayout(page, rede);
});

test("permite tentar novamente e seleciona a única propriedade", async ({ page }) => {
  let indisponivel = true;
  const rede = await ambiente(page, { falhar: () => indisponivel });
  await page.goto(rota);
  await expect(page.getByRole("alert")).toContainText("Não foi possível carregar");
  indisponivel = false;
  await botao(page, "Tentar novamente").click();
  await expect(propriedade(page)).toHaveValue("1");
  await verificarRedeELayout(page, rede);
});

test("outra conta comum vê apenas a sua propriedade e começa sem rascunho", async ({ page }) => {
  const rede = await ambiente(page, { segundaConta: true, propriedades: [{ id: 2, nome: "Sítio Azul" }] });
  await page.goto(rota);
  await expect(propriedade(page)).toHaveValue("2");
  await expect(propriedade(page).locator("option")).toHaveText(["Selecione uma propriedade", "Sítio Azul"]);
  await expect(campo(page)).toHaveValue("");
  await verificarRedeELayout(page, rede);
});

test("administrador escolhe entre as opções recebidas, troca de propriedade e limpa com confirmação", async ({ page }) => {
  const rede = await ambiente(page, { admin: true, propriedades: [fazenda, { id: 2, nome: "Sítio Azul" }] });
  await page.goto(rota);
  const seletor = propriedade(page);
  await expect(seletor).toHaveValue("");
  await expect(seletor.locator("option")).toHaveText(["Selecione uma propriedade", fazenda.nome, "Sítio Azul"]);
  await expect(botao(page, "Analisar lista")).toBeDisabled();
  await seletor.selectOption("1");
  await botao(page, "Analisar lista").click();
  await expect(page.getByText(/Cole ou digite/)).toBeVisible();
  await expect(campo(page)).toBeFocused();
  const ajuda = page.getByText("Ver exemplos de listas");
  await expect(page.getByText(/Dados fictícios/)).toBeHidden();
  await ajuda.click();
  await expect(page.getByText(/Dados fictícios/)).toBeVisible();
  await expect(page.locator(".importacao-exemplos pre")).toHaveCount(3);
  await expect(campo(page)).toHaveValue("");
  await ajuda.click();
  await analisar(page, mista);
  await seletor.selectOption("2");
  await expect(campo(page)).toHaveValue(mista);
  await expect(linhas(page)).toHaveCount(0);
  await expect(page.getByText(/Lista mantida/)).toBeVisible();
  await analisar(page, mista);
  page.once("dialog", (dialog) => dialog.dismiss());
  await botao(page, "Limpar").click();
  await expect(linhas(page)).toHaveCount(5);
  page.once("dialog", (dialog) => dialog.accept());
  await botao(page, "Limpar").click();
  await expect(campo(page)).toHaveValue("");
  await expect(seletor).toHaveValue("2");
  await verificarRedeELayout(page, rede);
});

test("prévia mista por teclado, origem, busca e datas locais", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, mista);
  await expect(page.getByText("5 registros em 13 linhas de texto")).toBeVisible();
  await expect(page.getByRole("tablist", { name: "Registros da prévia" })).toBeVisible();
  await expect(linhas(page)).toHaveCount(5);
  await expect(linhas(page).first()).toContainText("0012");
  await expect(linhas(page).nth(2)).toContainText("350,5 kg");
  await expect(linhas(page).last()).toContainText("15/12/2026 · Próxima dose 15/01/2027");
  await page.keyboard.press("Tab");
  const busca = page.getByRole("searchbox", { name: "Buscar na prévia" });
  await expect(busca).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tab", { name: /^Todos/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  const animais = page.getByRole("tab", { name: /^Animais/ });
  await expect(animais).toBeFocused();
  expect(await animais.evaluate((el) => {
    const estilo = getComputedStyle(el);
    return el.matches(":focus-visible") && (estilo.outlineStyle !== "none" || estilo.boxShadow !== "none");
  })).toBe(true);
  await expect(linhas(page)).toHaveCount(2);
  await busca.fill("Nelore");
  await expect(linhas(page)).toHaveCount(1);
  await page.getByText("Ver original").click();
  await expect(page.locator(".importacao-origem pre")).toHaveText("0012;Lua;Bovino;F;Nelore");
  await botao(page, "Corrigir linha 3").click();
  await expect(campo(page)).toHaveValue(mista);
  await campo(page).fill(mista.replace("Lua", "Nuvem"));
  await expect(linhas(page)).toHaveCount(0);
  await botao(page, "Analisar lista").click();
  await expect(linhas(page).first()).toContainText("Nuvem");
  await verificarRedeELayout(page, rede);
});

test("repetições apontam para a linha relacionada e pendências contam itens únicos", async ({ page, hasTouch }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, problemas);
  await expect(page.getByText("Possível repetição")).toHaveCount(2);
  await expect(page.getByText("Informação incerta")).toBeVisible();
  await expect(linhas(page).nth(2)).toContainText("00I3");
  await expect(linhas(page).nth(3)).toContainText("Peso inválido");
  await expect(linhas(page).nth(3)).toContainText("Data inválida");
  await expect(linhas(page).last()).toContainText("revisar anotação");
  await expect(linhas(page).last()).toContainText("Não reconhecido");
  await page.getByRole("tab", { name: /^Revisar 5/ }).click();
  await expect(linhas(page)).toHaveCount(5);
  await page.getByRole("tab", { name: /^Todos/ }).click();
  const origem = botao(page, "Ver linha 4");
  if (hasTouch) await origem.tap();
  else await origem.click();
  await expect(campo(page)).toBeFocused();
  expect(await campo(page).evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(problemas.split("\n")[3]);
  await verificarRedeELayout(page, rede);
});

test("planilha, campos identificados e WhatsApp com HTML e fórmulas inertes", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  const html = "<img src=x onerror=alert(1)>";
  await analisar(page, "Brinco\tNome\tEspécie\tSexo\n0003\t" + html + "\tBovino\tF\n0004\t=1+2\tBovino\tM");
  await expect(linhas(page).first()).toContainText(html);
  await expect(linhas(page).last()).toContainText("=1+2");
  await expect(page.locator(".importacao img[src=x]")).toHaveCount(0);
  await botao(page, "Corrigir texto").click();
  await analisar(page, "Brinco: 01 | Peso: 350 | Data da pesagem: 2026-12-15 | Observação: Sul - F");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("350 kg");
  await botao(page, "Corrigir texto").click();
  await analisar(page, "Vacinação\nBrinco 0012 - Vacina A - 10/12/2026");
  await expect(linhas(page)).toContainText("Vacina A");
  await verificarRedeELayout(page, rede);
});

test("o rascunho não persiste após recarga ou saída", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  const nome = "TesteRascunhoLocal";
  await analisar(page, mista.replace("Lua", nome));
  await expect(linhas(page).first()).toContainText(nome);
  expect(await page.evaluate((nome) => [localStorage, sessionStorage, document.cookie]
    .some((s) => JSON.stringify(s).includes(nome)), nome)).toBe(false);
  await page.reload();
  await expect(campo(page)).toHaveValue("");
  await campo(page).fill(nome);
  const menu = botao(page, "Abrir menu");
  if (await menu.isVisible()) await menu.click();
  await botao(page, "Sair").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(campo(page)).toHaveCount(0);
  await verificarRedeELayout(page, rede);
});

// Insere em bloco, sem a emulação de digitação de milhares de quebras pelo Chromium.
async function inserirBloco(page, texto) {
  await campo(page).focus();
  await campo(page).evaluate((el, texto) => {
    el.setRangeText(texto, 0, el.value.length, "end");
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
  }, texto);
}

test("os limites recusam o conteúdo integral, sem truncar o rascunho", async ({ page }) => {
  test.setTimeout(60000);
  const rede = await ambiente(page);
  await page.goto(rota);
  for (const [texto, aviso] of [
    ["x;".repeat(64) + "x", "64 campos por linha"],
    ["x\n".repeat(5000), "5.000 linhas"],
    ["x".repeat(4097), "4.096 caracteres por linha"],
    [("x".repeat(511) + "\n").repeat(1000) + "x", "512.000 caracteres"],
  ]) {
    await inserirBloco(page, texto);
    await botao(page, "Analisar lista").click();
    await expect(page.locator("#mensagem-lista")).toContainText(aviso);
    await expect(linhas(page)).toHaveCount(0);
    expect(await campo(page).inputValue() === texto).toBe(true);
  }
  await verificarRedeELayout(page, rede);
});

test("5.000 linhas físicas com paginação, filtros e busca no conjunto todo", async ({ page }, info) => {
  test.setTimeout(60000);
  const rede = await ambiente(page);
  await page.goto(rota);
  const lista = ["Brinco;Nome;Espécie;Sexo", ...Array.from({ length: 4999 }, (_, i) =>
    String(i).padStart(5, "0") + ";Animal " + i + ";Bovino;F")].join("\n");
  await inserirBloco(page, lista);
  await expect(linhas(page)).toHaveCount(0);
  const inicio = Date.now();
  await botao(page, "Analisar lista").click();
  await expect(page.getByRole("heading", { name: "Prévia da lista" })).toBeFocused();
  console.log(info.project.name, "5.000 linhas, clique até o foco em ms", Date.now() - inicio);
  expect(rede.envios.map(lote => lote.length)).toEqual([...Array(24).fill(200), 199]);
  await expect(page.getByText("4999 registros em 5000 linhas de texto")).toBeVisible();
  await expect(linhas(page)).toHaveCount(10);
  const caixa = linhas(page).first().getByRole("checkbox");
  const individual = Date.now();
  await caixa.uncheck();
  await expect(page.getByRole("tab", { name: /^Ignorados 1$/ })).toBeVisible();
  console.log(info.project.name, "seleção individual até contador (ms)", Date.now() - individual);
  const massa = Date.now();
  await botao(page, "Ignorar do filtro (4998)").click();
  await expect(page.getByText(/Todos os registros foram ignorados/)).toBeVisible();
  console.log(info.project.name, "ignorar 4998 até atualização (ms)", Date.now() - massa);
  await expect(botao(page, "Conferir alterações")).toHaveCount(0);
  const restaurar = Date.now();
  await botao(page, "Incluir lista inteira (4999)").click();
  await expect(page.getByRole("tab", { name: /^Ignorados 0$/ })).toBeVisible();
  console.log(info.project.name, "reincluir 4999 até atualização (ms)", Date.now() - restaurar);
  expect(rede.envios).toHaveLength(25);
  await botao(page, "Próxima página").click();
  await expect(linhas(page).first()).toContainText("Animal 10");
  await page.getByLabel("Por página").selectOption("25");
  await expect(linhas(page)).toHaveCount(25);
  const filtro = Date.now();
  await page.getByRole("tab", { name: /^Pesagens/ }).click();
  await expect(linhas(page)).toHaveCount(0);
  await page.getByRole("tab", { name: /^Animais/ }).click();
  await expect(linhas(page)).toHaveCount(25);
  console.log(info.project.name, "alternar dois filtros (ms)", Date.now() - filtro);
  await page.getByRole("searchbox", { name: "Buscar na prévia" }).fill("Animal 4998");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("Linha 5000");
  const abrir = Date.now();
  const editor = await editarRegistro(page, 0);
  console.log(info.project.name, "abrir editor até foco (ms)", Date.now() - abrir);
  await editor.getByLabel("Raça").fill("Angus");
  const aplicar = Date.now();
  await botao(editor, "Aplicar alterações").click();
  await expect(linhas(page)).toContainText("Editado");
  console.log(info.project.name, "aplicar até indicador (ms)", Date.now() - aplicar);
  await editarRegistro(page, 0);
  await botao(editor, "Restaurar original").click();
  await expect(linhas(page)).not.toContainText("Editado");
  expect(rede.envios).toHaveLength(25);
  await page.getByText("Ver original").click();
  await botao(page, "Corrigir linha 5000").click();
  await expect(campo(page)).toBeFocused();
  expect(await campo(page).evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1)).toBe(true);
  expect(await campo(page).evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toContain("Animal 4998");
  await verificarRedeELayout(page, rede);
});

test("sem candidatos conferíveis não há POST", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, "revisar anotação");
  await expect(page.getByText(/Só há itens/)).toBeVisible();
  await expect(linhas(page)).toHaveCount(1);
  expect(rede.envios).toHaveLength(0);
  await verificarRedeELayout(page, rede);
});

test("cancelamento, edição e troca de propriedade descartam respostas atrasadas", async ({ page }) => {
  const liberar = [];
  const rede = await ambiente(page, {
    propriedades: [fazenda, { id: 2, nome: "Sítio Azul" }],
    conferir: async (_, numero) => {
      if (numero <= 3) await new Promise(resolve => liberar.push(resolve));
    },
  });
  await page.goto(rota);
  await propriedade(page).selectOption("1");
  await campo(page).fill(mista);
  for (let i = 1; i <= 3; i++) {
    await botao(page, "Analisar lista").click();
    await expect(page.getByText(/Conferindo registros/)).toBeVisible();
    await expect(botao(page, "Analisar lista")).toBeDisabled();
    await expect.poll(() => liberar.length).toBe(i);
    if (i === 1) await propriedade(page).selectOption("2");
    if (i === 2) await botao(page, "Cancelar").click();
    if (i === 3) await campo(page).fill("alteração");
    await expect(botao(page, "Analisar lista")).toBeEnabled();
    await expect(linhas(page)).toHaveCount(0);
  }
  await analisar(page, "Brinco;Nome;Espécie;Sexo\n0007;Nuvem;Bovino;F");
  liberar.reverse().forEach(resolver => resolver());
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("Nuvem");
  await expect(propriedade(page)).toHaveValue("2");
  expect(rede.envios).toHaveLength(4);
  await verificarRedeELayout(page, rede);
});

test("lote intermediário com falha preserva os demais e permite nova conferência", async ({ page }) => {
  const rede = await ambiente(page, { falhar: () => false, conferir: (_, n) =>
    n === 2 ? { status: 503, json: { mensagem: "SQL privado" } } : undefined });
  await page.goto(rota);
  const texto = ["Brinco;Nome;Espécie;Sexo", ...Array.from({ length: 401 }, (_, i) =>
    (i + 50) + ";Animal " + i + ";Bovino;F")].join("\n");
  await inserirBloco(page, texto);
  await botao(page, "Analisar lista").click();
  await expect(page.getByRole("alert")).toContainText("2 de 3 lotes");
  await expect(page.locator(".importacao-resumo")).toContainText("contagem parcial");
  await expect(page.locator(".importacao-nota")).not.toContainText("Conferência concluída");
  await page.getByRole("tab", { name: /^Revisar 200/ }).click();
  await expect(linhas(page).first()).toContainText("Animal 200");
  await expect(page.getByText("SQL privado")).toHaveCount(0);
  await botao(page, "Tentar novamente").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  await expect(page.getByRole("tab", { name: /^Revisar 0/ })).toBeVisible();
  await botao(page, "Corrigir texto").click();
  await expect(campo(page)).toHaveValue(texto);
  expect(rede.envios).toHaveLength(6);
  await verificarRedeELayout(page, rede);
});

test("resposta incompleta mantém o texto e permite refazer a conferência sem perder avisos locais", async ({ page }) => {
  const rede = await ambiente(page, { conferir: (resposta, n) => {
    if (n === 1) resposta.itens.pop();
  } });
  await page.goto(rota);
  await analisar(page, problemas);
  await expect(page.getByRole("alert")).toContainText("Resposta incompleta");
  await expect(linhas(page)).toHaveCount(5);
  await expect(page.getByText("Peso inválido")).toBeVisible();
  await botao(page, "Tentar novamente").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  await expect(page.getByText("Peso inválido")).toBeVisible();
  await botao(page, "Corrigir texto").click();
  await expect(campo(page)).toHaveValue(problemas);
  expect(rede.envios).toHaveLength(2);
  await verificarRedeELayout(page, rede);
});

test("comparação, previsão e catálogo distinguem conflitos e divergências", async ({ page }) => {
  const rede = await ambiente(page, { conferir: (resposta) => {
    const evento = resposta.itens.find(r => r.vacinacao?.vacina.nome === "Vacina A");
    evento.vacinacao = { codigo: "PENDENTE", aplicacao: "INFORMADA", avisos: [],
      pendencias: [{ codigo: "VACINA_AMBIGUA", mensagem: "Há mais de uma vacina compatível." }],
      vacina: { codigo: "VACINA_AMBIGUA", opcoes: [{ id: 1, nome: "Vacina A", fabricante: "Lab Norte" },
        { id: 2, nome: "Vacina A", fabricante: "Lab Sul" }] } };
    const outro = resposta.itens.find(r => r.vacinacao && r !== evento);
    outro.vacinacao = { codigo: "PENDENTE", aplicacao: "INFORMADA", avisos: [], vacina: { codigo: "VACINA_NAO_ENCONTRADA" },
      pendencias: [{ codigo: "VACINA_NAO_ENCONTRADA", mensagem: "Vacina não encontrada no catálogo." }] };
    const cadastro = resposta.itens.find(r => r.cadastro && r.animal);
    cadastro.cadastro.comparacoes.push({ codigo: "DIVERGENTE", campo: "peso", atual: 300, informado: 330 });
    const medida = resposta.itens.find(r => r.pesagem && r.animal);
    medida.pesagem.avisos.push({ codigo: "POSSIVEL_DUPLICIDADE_HISTORICA" });
    Object.assign(resposta.previsoesPeso.find(p => p.animalId), {
      codigo: "INDETERMINADA", pesoPrevisto: null, consideradas: [], revisar: [medida.idLocal],
    });
  } });
  await page.goto(rota);
  await analisar(page, mista.replace("Raça", "Raça;Peso").replace("Nelore", "Nelore;").replace("Angus", "Angus;330") +
    "\n0012;Outra;13/12/2026;15/01/2027");
  await page.getByText("Comparar cadastro").click();
  await expect(page.getByText("Atual · 300 kg", { exact: true })).toBeVisible();
  await page.getByText("Previsão de peso", { exact: true }).click();
  await expect(page.getByText("Peso previsto · 350,5 kg")).toBeVisible();
  await expect(page.getByText("Possível duplicidade no histórico")).toBeVisible();
  await page.getByText("Peso indeterminado").click();
  await expect(page.getByText(/Ainda não é possível prever/)).toBeVisible();
  await page.getByText("Vacinas compatíveis").click();
  await expect(page.getByText(/Lab Norte/)).toBeVisible();
  await expect(page.getByText(/Vacina não encontrada/)).toBeVisible();
  await page.getByRole("tab", { name: /^Revisar 4/ }).click();
  await expect(linhas(page)).toHaveCount(4);
  await verificarRedeELayout(page, rede);
});

for (const [caso, corromper] of [
  ["produto incompatível", (a, b) => { a.vacinacao.vacina = b.vacinacao.vacina; }],
  ["identidade contraditória", (_, b) => { b.animal.id = 8; }],
  ["produto sem identificador", a => { delete a.vacinacao.vacina.id; }],
  ["estrutura de outro tipo", a => { a.cadastro = {}; }],
]) {
  test("integridade da conferência · " + caso, async ({ page }) => {
    const texto = "Brinco;Vacina;Aplicação\n0012;Vacina A;15/12/2026\n0012;Vacina B;16/12/2026";
    const rede = await ambiente(page, { conferir: (resposta, tentativa) => {
      for (const r of resposta.itens) {
        r.codigo = "ANIMAL_ENCONTRADO";
        r.animal = { id: 3, nome: "Lua", numero_brinco: "0012" };
        r.vinculo = { codigo: "ANIMAL_EXISTENTE" };
        r.vacinacao.codigo = "VALIDA";
        r.vacinacao.vacina.id = r.idLocal === "2-vacinacao" ? 1 : 2;
      }
      if (tentativa === 1) corromper(resposta.itens[1], resposta.itens[0]);
    } });
    await page.goto(rota);
    await analisar(page, texto);
    await expect(page.getByRole("alert")).toContainText("Conferência incompleta", { timeout: 2000 });
    await expect(page.locator(".importacao-resumo")).toContainText("0 já cadastrados");
    await page.getByRole("tab", { name: /^Revisar 2/ }).click();
    await expect(linhas(page)).toHaveCount(2);
    await expect(linhas(page).first()).toContainText("Vacina A");
    await expect(linhas(page).last()).toContainText("Vacina B");
    await expect(page.getByText("Vacinação conferida")).toHaveCount(0);
    expect(rede.envios).toHaveLength(1);
    await botao(page, "Tentar novamente").click();
    await expect(page.getByText("Vacinação conferida")).toHaveCount(2);
    await expect(page.locator(".importacao-resumo")).toContainText("1 já cadastrado");
    await expect(page.getByRole("tab", { name: /^Revisar 0/ })).toBeVisible();
    await botao(page, "Corrigir texto").click();
    await expect(campo(page)).toHaveValue(texto);
    expect(rede.envios).toHaveLength(2);
    await verificarRedeELayout(page, rede);
  });
}

test("integridade da conferência · somente o lote inconsistente volta para revisão", async ({ page }) => {
  const rede = await ambiente(page, { conferir: (resposta, n) => {
    if (n === 2) resposta.itens[0].pesagem = {};
  } });
  await page.goto(rota);
  const texto = ["Brinco;Nome;Espécie;Sexo", ...Array.from({ length: 201 }, (_, i) =>
    (i + 100) + ";Animal " + i + ";Bovino;F")].join("\n");
  await inserirBloco(page, texto);
  await botao(page, "Analisar lista").click();
  await expect(page.getByRole("alert")).toContainText("1 de 2 lotes", { timeout: 2500 });
  await expect(page.locator(".importacao-resumo")).toContainText("200 novos");
  await page.getByRole("tab", { name: /^Revisar 1$/ }).click();
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("Animal 200");
  expect(rede.envios.map(l => l.length)).toEqual([200, 1]);
  await verificarRedeELayout(page, rede);
});

test("integridade da conferência · 92.000 bytes geram um único POST não vazio", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  const montar = (extra) => ["Brinco;Vacina;Aplicação;Observação", ...Array.from({ length: 200 }, (_, i) =>
    "0013;Vacina A;15/12/2026;Á" + "x".repeat(Math.floor(extra / 200) + Number(i < extra % 200)))].join("\n");
  const medir = texto => Buffer.byteLength(JSON.stringify({ itens: interpretarTexto(texto).itens.map(projetar) }));
  const texto = montar(92000 - medir(montar(0)));
  expect(medir(texto)).toBe(92000);
  await inserirBloco(page, texto);
  await botao(page, "Analisar lista").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios.map(l => l.length)).toEqual([200]);
  expect(rede.chamadas.filter(c => c.startsWith("POST"))).toHaveLength(1);
  await verificarRedeELayout(page, rede);
});

async function editarRegistro(page, indice) {
  await botao(linhas(page).nth(indice), "Editar").click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByLabel("Número do brinco")).toBeFocused();
  return editor;
}

test("editor individual por teclado, cancelamento e restauração sem alterar a origem", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, mista);
  const acao = botao(linhas(page).first(), "Editar");
  await acao.focus();
  await page.keyboard.press("Enter");
  const editor = page.getByRole("dialog");
  await expect(editor.getByLabel("Número do brinco")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(editor.getByLabel("Nome")).toBeFocused();
  await editor.getByLabel("Nome").fill("Descartar");
  await page.keyboard.press("Escape");
  await expect(acao).toBeFocused();
  await editarRegistro(page, 0);
  await expect(editor.getByLabel("Nome")).toHaveValue("Lua");
  await botao(editor, "Aplicar alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  await editarRegistro(page, 0);
  await editor.getByLabel("Nome").fill("Lua Nova");
  await botao(editor, "Aplicar alterações").click();
  await expect(acao).toBeFocused();
  await expect(linhas(page).first()).toContainText("Editado");
  await editarRegistro(page, 0);
  await editor.getByText("Ver linha original").click();
  await expect(editor.locator("pre")).toHaveText("0012;Lua;Bovino;F;Nelore");
  await editor.getByLabel("Nome").fill("Outro");
  await botao(editor, "Cancelar").click();
  await expect(linhas(page).first()).toContainText("Lua Nova");
  await editarRegistro(page, 0);
  await botao(editor, "Restaurar original").click();
  await expect(linhas(page).first()).not.toContainText("Editado");
  await expect(linhas(page).first()).not.toContainText("Lua Nova");
  await expect(linhas(page).first()).toContainText("Lua");
  expect(rede.envios).toHaveLength(1);
  await verificarRedeELayout(page, rede);
});

test("editor de animal, pesagem e vacinação refaz a conferência pelo rascunho", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, mista);
  const editor = await editarRegistro(page, 0);
  await editor.getByLabel("Número do brinco").fill("0007");
  await editor.getByLabel("Data de nascimento").fill("2024-02-29");
  await botao(editor, "Aplicar alterações").click();
  await expect(page.getByText(/Conferência desatualizada/)).toBeVisible();
  await expect(page.locator(".importacao-extra")).toHaveCount(0);
  await expect(page.getByText(/Vínculo provisório/)).toHaveCount(0);
  await editarRegistro(page, 2);
  const peso = editor.getByLabel("Peso (kg)");
  await peso.fill("35,0,5");
  await botao(editor, "Aplicar alterações").click();
  await expect(peso).toBeFocused();
  await expect(peso).toHaveAccessibleDescription(/separadores/);
  await peso.fill("381,5");
  await editor.getByLabel("Método").selectOption("FITA");
  await botao(editor, "Aplicar alterações").click();
  await editarRegistro(page, 4);
  await editor.getByLabel("Nome da vacina").fill("Vacina B");
  await editor.getByLabel("Fabricante").fill("Lab A");
  await editor.getByLabel("Próxima dose").fill("2027-01-19");
  await botao(editor, "Aplicar alterações").click();
  await expect(page.getByText("Editado", { exact: true })).toHaveCount(3);
  expect(rede.envios).toHaveLength(1);
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios).toHaveLength(2);
  const enviado = id => rede.envios[1].find(i => i.idLocal === id);
  expect(enviado("3-animal")).toMatchObject({ numero_brinco: "0007", dados: { data_nascimento: "2024-02-29" } });
  expect(enviado("8-pesagem")).toMatchObject({ numero_brinco: "0012", dados: { peso_kg: 381.5, metodo: "FITA" } });
  expect(enviado("13-vacinacao").dados).toMatchObject({ vacina: "Vacina B", fabricante: "Lab A", proxima_dose: "2027-01-19" });
  await expect(linhas(page).nth(4)).toContainText("19/01/2027");
  await expect(linhas(page).nth(2)).toContainText("Animal não identificado");
  await verificarRedeELayout(page, rede);
});

test("editor recalcula repetições e ajusta a última página de Revisar", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, ["Brinco;Nome;Espécie;Sexo", ...Array(11).fill("0022;Lua;Bovino;F")].join("\n"));
  await page.getByRole("tab", { name: /^Revisar 11/ }).click();
  await botao(page, "Próxima página").click();
  const editor = await editarRegistro(page, 0);
  await editor.getByLabel("Número do brinco").fill("0023");
  await botao(editor, "Aplicar alterações").click();
  await expect(page.getByRole("tab", { name: /^Revisar 10/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: /^Revisar 10/ })).toBeFocused();
  await expect(linhas(page)).toHaveCount(10);
  await expect(botao(page, "Próxima página")).toBeDisabled();
  await page.getByRole("tab", { name: /^Todos/ }).click();
  await botao(page, "Próxima página").click();
  await expect(linhas(page)).not.toContainText("Linha idêntica");
  await editarRegistro(page, 0);
  await editor.getByLabel("Número do brinco").fill("0022");
  await botao(editor, "Aplicar alterações").click();
  await expect(linhas(page)).toContainText("Linha idêntica");
  await expect(page.getByRole("tab", { name: /^Revisar 11/ })).toBeVisible();
  await verificarRedeELayout(page, rede);
});

test("editor preserva as alterações após falha, nova tentativa e descarte cancelado", async ({ page }) => {
  const rede = await ambiente(page, { propriedades: [fazenda, { id: 2, nome: "Sítio" }], falhar: () => false,
    conferir: (_, n) => n === 2 ? { status: 503, json: {} } : undefined });
  await page.goto(rota);
  await propriedade(page).selectOption("1");
  await analisar(page, mista);
  const editor = await editarRegistro(page, 0);
  await editor.getByLabel("Nome").fill("NomeTemporário");
  await botao(editor, "Aplicar alterações").click();
  await botao(page, "Conferir alterações").click();
  await expect(page.getByRole("alert")).toContainText("Conferência incompleta");
  await expect(linhas(page).first()).toContainText("NomeTemporário");
  await botao(page, "Tentar novamente").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios[2]).toEqual(rede.envios[1]);
  expect(rede.envios[2][0].dados.nome).toBe("NomeTemporário");
  for (const acao of [() => botao(page, "Limpar").click(), () => botao(page, "Corrigir texto").click(),
    () => propriedade(page).selectOption("2"), () => page.getByRole("link", { name: "Voltar para animais" }).click()]) {
    page.once("dialog", d => d.dismiss());
    await acao();
    await expect(propriedade(page)).toHaveValue("1");
    await expect(linhas(page).first()).toContainText("NomeTemporário");
  }
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie]))).not.toContain("NomeTemporário");
  page.once("dialog", d => d.accept());
  await propriedade(page).selectOption("2");
  await expect(campo(page)).toHaveValue(mista);
  await expect(linhas(page)).toHaveCount(0);
  await botao(page, "Analisar lista").click();
  await expect(linhas(page).first()).toContainText("Lua");
  expect(rede.envios[3][0].dados.nome).toBe("Lua");
  expect(rede.chamadas.at(-1)).toBe("POST /propriedades/2/importacao/conferir");
  await verificarRedeELayout(page, rede);
});

test("editor recupera campos inválidos, isola a reconferência cancelada e descarta ao sair", async ({ page }) => {
  let liberar;
  const rede = await ambiente(page, { conferir: async (_, n) => {
    if (n === 2) await new Promise(resolve => { liberar = resolve; });
  } });
  await page.goto(rota);
  await analisar(page, "Brinco;Peso;Data;Tipo\n0012;xyz;31/02/2026;Rotina\n\nrevisar anotação");
  await expect(botao(linhas(page).last(), "Editar")).toHaveCount(0);
  const editor = await editarRegistro(page, 0);
  await expect(editor.getByLabel("Peso (kg)")).toHaveValue("xyz");
  await expect(editor.getByLabel("Data da pesagem")).toHaveValue("31/02/2026");
  await editor.getByLabel("Peso (kg)").fill("350,5");
  await editor.getByLabel("Data da pesagem").fill("15/12/2026");
  await botao(editor, "Aplicar alterações").click();
  await botao(page, "Conferir alterações").click();
  await expect.poll(() => rede.envios.length).toBe(2);
  await expect(botao(linhas(page).first(), "Editar")).toBeDisabled();
  await botao(page, "Cancelar").click();
  await expect(linhas(page).first()).toContainText("350,5 kg");
  await editarRegistro(page, 0);
  await editor.getByLabel("Peso (kg)").fill("351");
  await botao(editor, "Aplicar alterações").click();
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  liberar();
  await expect(linhas(page).first()).toContainText("351 kg");
  expect(rede.envios[2][0].dados).toMatchObject({ data_pesagem: "2026-12-15", peso_kg: 351 });
  const menu = botao(page, "Abrir menu");
  if (await menu.isVisible()) await menu.click();
  await botao(page, "Sair").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(linhas(page)).toHaveCount(0);
  await verificarRedeELayout(page, rede);
});

test("homologação · 5.000 linhas, três modalidades por linha e contagem de animais únicos", async ({ page }) => {
  test.setTimeout(90000);
  const rede = await ambiente(page);
  await page.goto(rota);
  const titulo = "Brinco;Nome do animal;Espécie;Sexo;Peso;Data da pesagem;Tipo de pesagem;Método;Vacina;Aplicação";
  const texto = [titulo, ...Array.from({ length: 4999 }, (_, i) =>
    "A" + i + ";Lua;Bovino;F;350;01/01/2026;Rotina;Balança;Vacina A;01/01/2026")].join("\n");
  await inserirBloco(page, texto);
  const inicio = Date.now();
  await botao(page, "Analisar lista").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible({ timeout: 45000 });
  console.log("5.000 linhas com 14.997 registros (ms)", Date.now() - inicio, "lotes", rede.envios.length);
  await expect(page.getByText("14997 registros em 5000 linhas de texto")).toBeVisible();
  await expect(page.locator(".importacao-resumo")).toContainText("4999 novos");
  for (const tipo of ["Animais", "Pesagens", "Vacinações"]) {
    await expect(page.getByRole("tab", { name: tipo + " 4999" })).toBeVisible();
  }
  await expect(page.getByRole("tab", { name: "Revisar 0" })).toBeVisible();
  expect(rede.envios.reduce((soma, lote) => soma + lote.length, 0)).toBe(14997);
  await linhas(page).first().getByText("Ver original").click();
  await expect(linhas(page).first().locator("pre")).toHaveText(texto.split("\n")[1]);
  await verificarRedeELayout(page, rede);
});

test("homologação · entrada, títulos, exemplos e resumo sem pendências", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  for (const valor of ["   \n ", "Brinco;Nome;Espécie;Sexo"]) {
    await campo(page).fill(valor);
    await botao(page, "Analisar lista").click();
    await expect(campo(page)).toBeFocused();
    await expect(campo(page)).toHaveValue(valor);
    await expect(page.locator("#mensagem-lista")).toContainText(valor.trim() ? "abaixo dos títulos" : "Cole ou digite");
  }
  expect(rede.envios).toHaveLength(0);
  await page.getByText("Ver exemplos de listas").click();
  const exemplos = await page.locator(".importacao-exemplos pre").allTextContents();
  const lista = exemplos.join("\n");
  const dados = interpretarTexto(lista);
  expect(dados.itens.map(i => i.tipo)).toEqual(["animal", "animal", "pesagem", "pesagem", "vacinacao"]);
  expect(dados.itens.flatMap(i => i.pendencias)).toEqual([]);
  await analisar(page, lista);
  await expect(page.locator(".importacao-nota")).toHaveText(/Conferência concluída. Sem pendências. Nenhum registro foi salvo/);
  await expect(page.locator(".importacao-resumo")).toContainText("1 novo");
  await expect(page.locator(".importacao-resumo")).toContainText("1 já cadastrado");
  await expect(page.getByRole("button", { name: /salvar|confirmar importação|enviar arquivo/i })).toHaveCount(0);
  await verificarRedeELayout(page, rede);
});

test("homologação · consultar origem mantém edição, foco, filtro e busca", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, problemas);
  const editor = await editarRegistro(page, 0);
  await editor.getByLabel("Observação").fill("Conferir origem");
  await botao(editor, "Aplicar alterações").click();
  await expect(page.locator(".importacao-contagem")).toContainText("Editados 1");
  await page.getByRole("tab", { name: /^Revisar/ }).click();
  const busca = page.getByRole("searchbox", { name: "Buscar na prévia" });
  await busca.fill("Conferir origem");
  const abrir = botao(linhas(page), "Ver linha 4");
  await abrir.focus();
  await page.keyboard.press("Enter");
  const modal = page.getByRole("dialog", { name: /Linha 4/ });
  await expect(modal.getByRole("textbox")).toHaveAttribute("readonly", "");
  await expect(modal.getByRole("textbox")).toHaveValue(problemas.split("\n")[3]);
  await page.keyboard.press("Escape");
  await expect(abrir).toBeFocused();
  await abrir.click();
  await botao(modal, "Voltar à prévia").click();
  await expect(busca).toHaveValue("Conferir origem");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("Editado");
  await expect(page.getByRole("tab", { name: /^Revisar/ })).toHaveAttribute("aria-selected", "true");
  await busca.fill("sem resultado aqui");
  await expect(page.getByText("Nenhum registro encontrado")).toBeVisible();
  await expect(botao(page, "Ignorar do filtro (0)")).toBeDisabled();
  expect(rede.envios).toHaveLength(1);
  await verificarRedeELayout(page, rede);
});

test("homologação · mesmos algarismos, três brincos, correção e reconferência", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, "Brinco;Nome;Espécie;Sexo\n0012;Lua;Bovino;F\n012;Sol;Bovino;M\n12;Flor;Bovino;");
  await expect(page.locator(".importacao-nota")).toContainText("Revise 1 registro.");
  const editor = await editarRegistro(page, 2);
  await editor.getByLabel("Sexo").selectOption("F");
  await botao(editor, "Aplicar alterações").click();
  await expect(page.locator(".importacao-nota")).not.toContainText("Sem pendências");
  await expect(page.locator(".importacao-resumo")).toHaveCount(0);
  await botao(page, "Conferir alterações").click();
  await expect(page.locator(".importacao-nota")).toContainText("Sem pendências.");
  await expect(page.locator(".importacao-resumo")).toContainText("3 novos");
  expect(rede.envios.map(lote => lote.map(i => i.numero_brinco))).toEqual([["0012", "012", "12"], ["0012", "012", "12"]]);
  await verificarRedeELayout(page, rede);
});

test("homologação · textos extensos, orientação horizontal, foco e movimento reduzido", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 360, height: 800 });
  const extenso = "L".repeat(170);
  const rede = await ambiente(page, { conferir: resposta => {
    for (const i of resposta.itens) if (i.vacinacao) i.vacinacao.vacina.fabricante = extenso;
  } });
  await page.goto(rota);
  await campo(page).waitFor();
  const pular = page.getByRole("link", { name: "Pular para o conteúdo" });
  await pular.focus();
  await expect(pular).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(pular).not.toBeInViewport();
  await analisar(page, ["Brinco;Vacina;Aplicação;Observação", extenso + ";" + extenso + ";10/12/2026;" + extenso,
    "Brinco;Nome;Espécie;Sexo", "0012;" + extenso + ";Bovino;F"].join("\n"));
  await expect(linhas(page).first()).toContainText("Fabricante · " + extenso);
  await linhas(page).first().getByText("Ver observação").click();
  await expect(linhas(page).first().locator(".importacao-extra[open]")).toContainText(extenso);
  await linhas(page).first().getByText("Ver original").click();
  await expect(pular).not.toBeInViewport();
  await verificarRedeELayout(page, rede);
  await page.setViewportSize({ width: 740, height: 360 });
  const modal = await editarRegistro(page, 0);
  const dentro = el => {
    const area = el.closest(".editor-corpo").getBoundingClientRect();
    const campo = el.getBoundingClientRect();
    return campo.top >= area.top && campo.bottom <= area.bottom;
  };
  expect(await modal.getByLabel("Número do brinco").evaluate(dentro)).toBe(true);
  await modal.locator(".editor-corpo").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(botao(modal, "Aplicar alterações")).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(botao(linhas(page).first(), "Editar")).toBeFocused();
  await expect(pular).not.toBeInViewport();
  await verificarRedeELayout(page, rede);
});

test("linhas repetidas · primeira vacinação sem brinco continua comparável ao alternar a pesagem", async ({ page }) => {
  const rede = await ambiente(page, { conferir({ itens }) {
    for (const item of itens) {
      item.codigo = "BRINCO_AUSENTE";
      item.vinculo.codigo = "PENDENTE_IDENTIFICACAO";
    }
  } });
  await page.goto(rota);
  await analisar(page, ["Brinco;Peso;Data da pesagem;Tipo de pesagem;Método;Vacina;Aplicação",
    ...Array(3).fill(";350;01/01/2026;Rotina;Balança;Vacina A;01/01/2026")].join("\n"));
  const caixa = linhas(page).nth(2).getByRole("checkbox");
  for (const [passo, total] of [6, 5, 6].entries()) {
    await expect(page.getByRole("tab", { name: "Revisar " + total })).toBeVisible();
    const abrir = botao(linhas(page).nth(1), "Comparar registros");
    await expect(abrir).toBeVisible();
    await expect(botao(page, "Comparar registros")).toHaveCount(total);
    await abrir.click();
    const modal = page.getByRole("dialog");
    await expect(modal.locator(".identidade-bloco > strong")).toHaveText(
      [2, 3, 4].map(n => "Linha " + n + " · Vacinação"));
    await page.keyboard.press("Escape");
    await expect(abrir).toBeFocused();
    if (passo === 0) await caixa.uncheck();
    if (passo === 1) await caixa.check();
  }
  await verificarRedeELayout(page, rede);
});

test("linhas repetidas · troca de método e observação deixa Revisar sem falsa comparação", async ({ page }) => {
  const rede = await ambiente(page, { conferir(resposta) {
    for (const item of resposta.itens) {
      item.codigo = "ANIMAL_ENCONTRADO";
      item.animal = { id: 30, nome: "Lua", numero_brinco: "0030" };
      item.vinculo.codigo = "ANIMAL_EXISTENTE";
      item.pesagem.codigo = "VALIDA";
    }
    resposta.previsoesPeso = [{ animalId: 30, codigo: "PREVISTA", pesoPrevisto: 350,
      avisos: [], consideradas: ["2-pesagem", "4-pesagem"], revisar: [] }];
  } });
  await page.goto(rota);
  const linha = "0030;350;01/01/2026;Rotina;Fita;Balança";
  await analisar(page, ["Brinco;Peso;Data;Tipo;Método;Observação", linha,
    "Brinco;Peso;Data;Tipo;Observação;Método", linha].join("\n"));
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios[0].map(i => [i.idLocal, i.dados.metodo])).toEqual([["2-pesagem", "FITA"], ["4-pesagem", "BALANCA"]]);
  await expect(linhas(page)).toHaveCount(2);
  await expect(botao(page, "Comparar registros")).toHaveCount(0);
  await expect(page.getByText("Linha idêntica no texto.")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: "Revisar 0" }).click();
  await expect(linhas(page)).toHaveCount(0);
  await verificarRedeELayout(page, rede);
});

test("grupos R · terceira vacinação do trio, editar e ignorar apenas a linha escolhida", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, ["Brinco;Vacina;Aplicação", ...Array(3).fill("0013;Vacina A;01/01/2026")].join("\n"));
  const modal = page.getByRole("dialog");
  const abrir = botao(linhas(page).nth(2), "Comparar registros");
  await abrir.click();
  const titulos = modal.locator(".identidade-bloco > strong");
  await expect(titulos).toHaveText([4, 2, 3].map(n => "Linha " + n + " · Vacinação"));
  await botao(modal, "Corrigir linha 3").click();
  await modal.getByLabel("Observação", { exact: true }).fill("Revisada");
  await botao(modal, "Aplicar alterações").click();
  await expect(linhas(page).nth(1)).toContainText("Revisada");
  await abrir.click();
  await expect(titulos).toHaveText([4, 2, 3].map(n => "Linha " + n + " · Vacinação"));
  await botao(modal, "Ignorar linha 2").click();
  await expect(linhas(page).first().getByRole("checkbox")).not.toBeChecked();
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  const [, segunda, terceira] = rede.envios[0];
  expect(rede.envios[1]).toEqual([{ ...segunda, dados: { ...segunda.dados, observacao: "Revisada" } }, terceira]);
  await abrir.click();
  await expect(titulos).toHaveText(["Linha 4 · Vacinação", "Linha 3 · Vacinação"]);
  await page.keyboard.press("Escape");
  await linhas(page).first().getByRole("checkbox").check();
  await abrir.click();
  await expect(titulos).toHaveText([4, 2, 3].map(n => "Linha " + n + " · Vacinação"));
  await verificarRedeELayout(page, rede);
});

test("grupos M/N · última pesagem na terceira página e expansão com filtro", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, ["Brinco;Peso;Data;Tipo;Método", ...Array(21).fill("0030;350;01/01/2026;Rotina;Balança")].join("\n"));
  const modal = page.getByRole("dialog");
  const busca = page.getByRole("searchbox", { name: "Buscar na prévia" });
  const abrir = botao(linhas(page).last(), "Comparar registros");
  const esperado = [22, ...Array.from({ length: 20 }, (_, i) => i + 2)].map(n => "Linha " + n + " · Pesagem");
  await page.getByRole("tab", { name: /^Pesagens/ }).click();
  for (let i = 0; i < 2; i++) await botao(page, "Próxima página").click();
  for (const termo of ["", "Linha 22"]) {
    if (termo) await busca.fill(termo);
    await expect(linhas(page)).toHaveCount(1);
    await expect(linhas(page)).toContainText("Linha 22");
    await abrir.click();
    const titulos = modal.locator(".identidade-bloco > strong");
    await expect(titulos).toHaveText(esperado.slice(0, 20));
    await botao(modal, "Ver mais registros").click();
    await expect(titulos).toHaveText(esperado);
    await expect(botao(modal, "Ver mais registros")).toHaveCount(0);
    expect(await modal.locator(".editor-corpo").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(abrir).toBeFocused();
  }
  expect(rede.envios).toHaveLength(1);
  await verificarRedeELayout(page, rede);
});

const mencaoVacina = "Brinco;Vacina;Data\n0013;Vacina B;01/01/2026";
function catalogoSimulado(resposta, tentativa) {
  for (const i of resposta.itens.filter(i => i.vacinacao)) {
    const v = i.vacinacao;
    v.aplicacao = "INCERTA";
    v.codigo = "PENDENTE";
    v.pendencias = [{ codigo: "APLICACAO_INCERTA", campo: "data_aplicacao" }];
    const norte = { id: 2, nome: "Vacina B", fabricante: "Lab Norte" };
    v.vacina = tentativa === 1 ? { codigo: "VACINA_AMBIGUA", haMais: true, opcoes: [
      norte, { ...norte, id: 3, fabricante: "Lab Sul" }, { ...norte, id: 4, fabricante: null },
    ] } : { ...norte, codigo: "IDENTIFICADA" };
  }
}

test("resoluções B/D/E · teclado, cancelar, mais opções, escolha, reconferência e desfazer", async ({ page }) => {
  const rede = await ambiente(page, { conferir: catalogoSimulado });
  await page.goto(rota);
  await analisar(page, mencaoVacina);
  const modal = page.getByRole("dialog");
  const abrir = botao(linhas(page), "Escolher vacina");
  await abrir.focus();
  await page.keyboard.press("Enter");
  await expect(modal.getByRole("heading")).toBeFocused();
  await expect(modal.getByText(/Há outras opções/)).toBeVisible();
  await expect(modal.locator(":checked")).toHaveCount(0);
  await expect(modal.getByRole("radio").last()).toBeDisabled();
  await expect(botao(modal, "Usar esta vacina")).toBeDisabled();
  const norte = modal.getByRole("radio", { name: /Lab Norte/ });
  await norte.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape");
  await expect(abrir).toBeFocused();
  await abrir.click();
  await expect(norte).not.toBeChecked();
  await norte.check();
  await botao(modal, "Cancelar").click();
  await expect(linhas(page)).not.toContainText("Editado");
  expect(rede.envios).toHaveLength(1);
  await abrir.click();
  await norte.check();
  await botao(modal, "Usar esta vacina").click();
  await expect(linhas(page)).toContainText("Produto escolhido");
  await botao(page, "Conferir alterações").click();
  await expect(linhas(page)).toContainText("Vacina escolhida por você e conferida");
  await botao(linhas(page), "Confirmar aplicação").click();
  await botao(modal, "Desfazer escolha").click();
  await expect(linhas(page)).not.toContainText("Lab Norte");
  expect(rede.envios[1][0]).toEqual({ ...rede.envios[0][0], dados: { vacina: "Vacina B", fabricante: "Lab Norte",
    data_aplicacao: "2026-01-01" } });
  await verificarRedeELayout(page, rede);
});

test("resoluções H · data ausente exige editor, sem preencher o dia atual", async ({ page }) => {
  const rede = await ambiente(page, { conferir: r => catalogoSimulado(r, 2) });
  await page.goto(rota);
  await analisar(page, "Brinco: 0013 | Vacina: Vacina B");
  const modal = page.getByRole("dialog");
  await botao(linhas(page), "Revisar vacinação").click();
  await expect(modal).toContainText("informar uma data");
  await expect(botao(modal, "Sim, foi aplicada")).toHaveCount(0);
  await botao(modal, "Corrigir dados").click();
  await expect(modal.getByLabel("Data da aplicação")).toHaveValue("");
  await modal.getByLabel("Data da aplicação").fill("2026-12-15");
  await botao(modal, "Aplicar alterações").click();
  await botao(page, "Conferir alterações").click();
  await botao(linhas(page), "Confirmar aplicação").click();
  await expect(modal).toContainText("15/12/2026");
  await botao(modal, "Manter em revisão").click();
  expect(rede.envios[1][0].aplicacaoIncerta).toBe(true);
  await verificarRedeELayout(page, rede);
});

test("resoluções W · aplicação isolada protege descarte e não atravessa propriedade ou logout", async ({ page }) => {
  const rede = await ambiente(page, { propriedades: [fazenda, { id: 2, nome: "Sítio" }],
    conferir: r => catalogoSimulado(r, 2) });
  await page.goto(rota);
  await propriedade(page).selectOption("1");
  await analisar(page, mencaoVacina);
  const confirmar = async () => {
    await botao(linhas(page), "Confirmar aplicação").click();
    await botao(page, "Sim, foi aplicada").click();
    await expect(linhas(page)).toContainText("Aplicação aguardando");
  };
  await confirmar();
  page.once("dialog", d => d.dismiss());
  await botao(page, "Corrigir texto").click();
  await expect(linhas(page)).toContainText("Aplicação aguardando");
  page.once("dialog", d => d.accept());
  await propriedade(page).selectOption("2");
  await botao(page, "Analisar lista").click();
  await confirmar();
  expect(rede.envios[1][0].aplicacaoIncerta).toBe(true);
  const menu = botao(page, "Abrir menu");
  if (await menu.isVisible()) await menu.click();
  await botao(page, "Sair").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(linhas(page)).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain("Vacina B");
  await verificarRedeELayout(page, rede);
});

test("resoluções R/X · 5.000 linhas, comparação fora da página e reconferência", async ({ page }) => {
  test.setTimeout(90000);
  const rede = await ambiente(page, { conferir(resposta) {
    if (resposta.itens.some(i => i.vacinacao)) catalogoSimulado(resposta, 1);
  } });
  await page.goto(rota);
  const repetida = "0013;Vacina B;01/01/2026";
  const texto = ["Brinco;Vacina;Data", repetida, "Brinco;Nome;Espécie;Sexo",
    ...Array.from({ length: 4995 }, (_, i) => "A" + i + ";Lua;Bovino;F"), "Brinco;Vacina;Data", repetida].join("\n");
  await inserirBloco(page, texto);
  const inicio = Date.now();
  await botao(page, "Analisar lista").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible({ timeout: 30000 });
  const listaPronta = Date.now();
  const comparar = botao(linhas(page).first(), "Comparar registros");
  await comparar.click();
  const modal = page.getByRole("dialog");
  await expect(modal).toContainText("Linha 5000");
  const aberta = Date.now();
  await botao(modal, "Ignorar linha 5000").click();
  await expect(comparar).toHaveCount(0);
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible({ timeout: 30000 });
  await expect(botao(linhas(page).first(), "Escolher vacina")).toBeVisible();
  console.log("5.000 linhas (ms)", { largura: page.viewportSize().width, analisar: listaPronta - inicio,
    abrir: aberta - listaPronta, ignorarEReconferir: Date.now() - aberta, lotes: rede.envios.length });
  expect(rede.envios).toHaveLength(50);
  await verificarRedeELayout(page, rede);
});

const divergencia = `Brinco;Nome;Espécie;Sexo
0013;Estrela;Bovino;F
Pesagens
Brinco;Peso;Data;Tipo
0013;345;15/12/2026;Rotina
Vacinações
Brinco;Vacina;Aplicação
0013;Vacina A;15/12/2026`;

async function abrirDivergencia(page) {
  const rede = await ambiente(page, { conferir(resposta) {
    const cadastro = resposta.itens.find(r => r.cadastro);
    for (const r of resposta.itens) {
      if (r.animal) r.animal.nome = "Lua";
      if (cadastro && r.vinculo) r.vinculo.codigo = "PENDENTE_AMBIGUIDADE";
    }
    if (cadastro) {
      cadastro.cadastro.comparacoes.push({ codigo: "DIVERGENTE", campo: "nome", atual: "Lua", informado: "Estrela" });
      resposta.previsoesPeso = [];
    }
  } });
  await page.goto(rota);
  await analisar(page, divergencia);
  const revisar = botao(linhas(page).nth(1), "Revisar identidade");
  const modal = page.getByRole("dialog");
  await revisar.click();
  await expect(modal).toContainText(fazenda.nome);
  await expect(modal.getByRole("checkbox")).toHaveCount(0);
  await botao(modal, "Ignorar linha 2").click();
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  await expect(linhas(page).nth(1)).toContainText("Identidade pendente");
  return { rede, revisar, modal };
}

test("identidade · Escape, foco, cancelamento, confirmação conjunta e desfazer individual", async ({ page }) => {
  const { rede, revisar, modal } = await abrirDivergencia(page);
  await revisar.focus();
  await page.keyboard.press("Enter");
  await expect(modal.getByRole("heading", { name: "Revisar identidade" })).toBeFocused();
  await expect(modal).toContainText("Estrela");
  await expect(modal).toContainText("Lua");
  await modal.getByText("Ver linha original 2").click();
  await expect(modal.getByText("0013;Estrela;Bovino;F")).toBeVisible();
  const caixas = modal.getByRole("checkbox");
  await expect(caixas).toHaveCount(2);
  await expect(botao(modal, "Confirmar identidade (0)")).toBeDisabled();
  await caixas.first().focus();
  await page.keyboard.press("Space");
  await expect(caixas.first()).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(revisar).toBeFocused();
  await revisar.click();
  await expect(caixas.first()).not.toBeChecked();
  await caixas.last().check();
  await botao(modal, "Cancelar").click();
  await expect(revisar).toBeFocused();
  await revisar.click();
  await expect(caixas.last()).not.toBeChecked();
  for (const caixa of await caixas.all()) await caixa.check();
  await expect(modal).toContainText("pertencem a Lua, brinco 0013");
  await botao(modal, "Confirmar identidade (2)").click();
  await expect(revisar).toBeFocused();
  await expect(page.locator(".identidade-confirmada")).toHaveCount(2);
  await revisar.click();
  await botao(modal, "Desfazer confirmação da linha 5").click();
  await expect(linhas(page).nth(1)).toContainText("Identidade pendente");
  await expect(linhas(page).last()).toContainText("Identidade confirmada");
  expect(rede.envios).toHaveLength(2);
  await verificarRedeELayout(page, rede);
});

test("identidade · edição de peso suspende a decisão e reinclusão impede reaproveitamento", async ({ page }) => {
  const { rede, revisar, modal } = await abrirDivergencia(page);
  const peso = linhas(page).nth(1);
  await revisar.click();
  await modal.getByRole("checkbox").first().check();
  await botao(modal, "Confirmar identidade (1)").click();
  await expect(peso).toContainText("Identidade confirmada");
  await revisar.click();
  await botao(modal, "Corrigir linha 5").click();
  await modal.getByLabel("Peso (kg)").fill("389");
  await botao(modal, "Aplicar alterações").click();
  await expect(peso).not.toContainText("Identidade confirmada");
  await botao(page, "Conferir alterações").click();
  await expect(peso).toContainText("Identidade confirmada");
  const incluir = peso.getByRole("checkbox");
  await incluir.uncheck();
  await incluir.check();
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  await expect(peso).toContainText("Identidade pendente");
  await expect(peso).toContainText("389 kg");
  await verificarRedeELayout(page, rede);
});

test("identidade · leitura literal, nova conferência, desfazer, troca de propriedade e logout", async ({ page }) => {
  const rede = await ambiente(page, { propriedades: [fazenda, { id: 2, nome: "Sítio" }] });
  await page.goto(rota);
  await propriedade(page).selectOption("1");
  await analisar(page, "Brinco;Peso;Data;Tipo\n00I2;310;15/12/2026;Rotina");
  const revisar = botao(linhas(page), "Revisar identidade");
  const leitura = async () => {
    await revisar.click();
    await botao(page, "Confirmar leitura de 00I2").click();
    await expect(linhas(page)).toContainText("Grafia do brinco confirmada");
  };
  await leitura();
  page.once("dialog", d => d.dismiss());
  await botao(page, "Corrigir texto").click();
  await expect(linhas(page)).toContainText("Grafia do brinco confirmada");
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios.map(([i]) => [i.numero_brinco, i.incerto])).toEqual([["00I2", true], ["00I2", undefined]]);
  await revisar.click();
  await botao(page, "Desfazer leitura").click();
  await expect(linhas(page)).not.toContainText("Grafia do brinco confirmada");
  await leitura();
  page.once("dialog", d => d.accept());
  await propriedade(page).selectOption("2");
  await botao(page, "Analisar lista").click();
  await expect(revisar).toBeVisible();
  expect(rede.envios.at(-1)[0].incerto).toBe(true);
  await leitura();
  const menu = botao(page, "Abrir menu");
  if (await menu.isVisible()) await menu.click();
  await botao(page, "Sair").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(linhas(page)).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain("00I2");
  await verificarRedeELayout(page, rede);
});

test("fabricantes distintos deixam Revisar e só o par de mesmo produto mantém referências", async ({ page }) => {
  const fabricantes = ["Lab Norte", "Lab Sul", "Lab Sul"];
  const rede = await ambiente(page, { conferir: (resposta, tentativa) => {
    for (const r of resposta.itens) {
      const linha = Number(r.idLocal.split("-")[0]);
      r.codigo = "ANIMAL_ENCONTRADO";
      r.animal = { id: 3, nome: "Lua", numero_brinco: "0012" };
      r.vinculo = { codigo: "ANIMAL_EXISTENTE" };
      const v = r.vacinacao;
      const produto = fabricante => ({ id: fabricante === "Lab Norte" ? 4 : 5, nome: "Vacina B", fabricante });
      if (tentativa === 1) {
        v.codigo = "PENDENTE";
        v.vacina = { codigo: "VACINA_AMBIGUA", opcoes: [produto("Lab Norte"), produto("Lab Sul")] };
      } else {
        v.vacina = { codigo: "IDENTIFICADA", ...produto(fabricantes[linha - 2]) };
        v.codigo = linha === 2 ? "VALIDA" : "REVISAR";
        if (linha !== 2) v.avisos.push({ codigo: "POSSIVEL_DUPLICIDADE_LOTE",
          idLocalRelacionado: (linha === 3 ? 4 : 3) + "-vacinacao" });
      }
    }
  } });
  await page.goto(rota);
  await analisar(page, "Brinco;Vacina;Aplicação\n" + Array(3).fill("0012;Vacina B;15/12/2026").join("\n"));
  for (const [indice, fabricante] of fabricantes.entries()) {
    const editor = await editarRegistro(page, indice);
    await editor.getByLabel("Fabricante").fill(fabricante);
    await botao(editor, "Aplicar alterações").click();
  }
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios[1].map(i => i.dados.fabricante)).toEqual(fabricantes);
  await expect(linhas(page).first()).toContainText("Vacinação conferida");
  await expect(linhas(page).first().locator(".importacao-linha")).toHaveCount(0);
  await page.getByRole("tab", { name: /^Revisar 2/ }).click();
  await expect(linhas(page)).toHaveCount(2);
  await expect(linhas(page).locator(".importacao-tipo small")).toHaveText(["Linha 3", "Linha 4"]);
  await expect(linhas(page).locator(".importacao-linha")).toHaveText(["Ver linha 4", "Ver linha 3"]);
  await verificarRedeELayout(page, rede);
});

test("seleção individual por teclado, origem, edição preservada e envio parcial", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, mista);
  const editor = await editarRegistro(page, 2);
  await editor.getByLabel("Peso (kg)").fill("354,5");
  await botao(editor, "Aplicar alterações").click();
  const caixa = page.getByRole("checkbox", { name: "Incluir pesagem da linha 8" });
  await caixa.focus();
  await page.keyboard.press("Space");
  await expect(caixa).not.toBeChecked();
  await expect(caixa).toBeFocused();
  await expect(page.locator(".importacao-contagem")).toContainText("Incluídos 4");
  await expect(linhas(page).nth(2)).toContainText("Ignorado");
  await expect(page.locator(".importacao-extra")).toHaveCount(0);
  await page.getByRole("tab", { name: /^Ignorados 1/ }).click();
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page)).toContainText("354,5 kg");
  await expect(botao(page, "Editar")).toHaveCount(0);
  await page.getByText("Ver original").click();
  await expect(linhas(page).locator("pre")).toContainText("350,5");
  expect(rede.envios).toHaveLength(1);
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios[1]).toEqual(rede.envios[0].filter(i => i.idLocal !== "8-pesagem"));
  // A linha sai de Ignorados no mesmo clique. Conferir o estado em Todos.
  await caixa.click();
  await expect(linhas(page)).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /^Ignorados 0/ })).toBeFocused();
  await page.getByRole("tab", { name: /^Todos/ }).click();
  await expect(caixa).toBeChecked();
  await expect(linhas(page).nth(2)).toContainText("Editado");
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios[2].find(i => i.idLocal === "8-pesagem").dados.peso_kg).toBe(354.5);
  await verificarRedeELayout(page, rede);
});

test("seleção em massa usa busca, aba e todas as páginas sem alterar o restante", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  const grupo = Array.from({ length: 21 }, (_, i) => "A" + i + ";Lua " + i + ";Bovino;F");
  await analisar(page, ["Brinco;Nome;Espécie;Sexo", ...grupo, "Z;Sol;Bovino;M",
    "Pesagens", "Brinco;Peso;Data;Tipo;Observação", "Z;345;15/12/2026;Rotina;Lua"].join("\n"));
  await page.getByRole("tab", { name: /^Animais/ }).click();
  const busca = page.getByRole("searchbox", { name: "Buscar na prévia" });
  await busca.fill("Lua");
  await botao(page, "Próxima página").click();
  await expect(page.getByText(/Todas as páginas/)).toBeVisible();
  await expect(botao(page, "Ignorar do filtro (21)")).toHaveAccessibleDescription(/Todas as páginas do filtro/);
  await botao(page, "Ignorar do filtro (21)").click();
  await expect(botao(page, "Incluir lista inteira (21)")).toHaveAccessibleDescription(/fora do filtro/);
  await expect(page.getByRole("tab", { name: /^Ignorados 21/ })).toBeVisible();
  await expect(page.getByText("2 / 3")).toBeVisible();
  await botao(page, "Conferir alterações").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  expect(rede.envios[1].map(i => i.numero_brinco)).toEqual(["Z", "Z"]);
  await page.getByRole("tab", { name: /^Ignorados/ }).click();
  await botao(page, "Próxima página").click();
  await botao(page, "Próxima página").click();
  await expect(linhas(page)).toHaveCount(1);
  await linhas(page).getByRole("checkbox").click();
  await expect(page.getByRole("tab", { name: /^Ignorados 20$/ })).toBeFocused();
  await expect(page.getByText("2 / 2")).toBeVisible();
  await botao(page, "Incluir do filtro (20)").click();
  await expect(linhas(page)).toHaveCount(0);
  await busca.fill("");
  await page.getByRole("tab", { name: /^Todos 23/ }).click();
  await expect(linhas(page).getByRole("checkbox", { checked: true })).toHaveCount(10);
  expect(rede.envios).toHaveLength(2);
  await verificarRedeELayout(page, rede);
});

test("seleção de Revisar, ignorados e indefinidos sem POST vazio", async ({ page }) => {
  const rede = await ambiente(page);
  await page.goto(rota);
  await analisar(page, "Brinco;Nome;Espécie;Sexo\n0012;Lua;Bovino;F\n0012;Lua;Bovino;F\n0014;Sol;Bovino;M\n\ntexto solto");
  await page.getByRole("tab", { name: /^Revisar 3/ }).click();
  await botao(page, "Ignorar do filtro (3)").click();
  await expect(linhas(page)).toHaveCount(0);
  await page.getByRole("tab", { name: /^Todos/ }).click();
  await expect(linhas(page).nth(2).getByRole("checkbox")).toBeChecked();
  await linhas(page).last().getByRole("checkbox").check();
  await linhas(page).nth(2).getByRole("checkbox").uncheck();
  await expect(page.getByText(/Só há itens para revisão local/)).toBeVisible();
  await expect(botao(page, "Conferir alterações")).toHaveCount(0);
  await botao(page, "Ignorar do filtro (1)").click();
  await expect(page.getByText(/Todos os registros foram ignorados/)).toBeVisible();
  await expect(botao(page, "Conferir alterações")).toHaveCount(0);
  await botao(page, "Incluir lista inteira (4)").click();
  await expect(page.getByRole("tab", { name: /^Revisar 3/ })).toBeVisible();
  expect(rede.envios).toHaveLength(1);
  await verificarRedeELayout(page, rede);
});

test("seleção cancela resposta antiga e preserva rascunho após falha e nova tentativa", async ({ page }) => {
  let liberar;
  const rede = await ambiente(page, { falhar: () => false, conferir: async (_, n) => {
    if (n === 2) await new Promise(resolve => { liberar = resolve; });
    if (n === 3) return { status: 503, json: {} };
  } });
  await page.goto(rota);
  await analisar(page, mista);
  const editor = await editarRegistro(page, 0);
  await editor.getByLabel("Nome").fill("Editada");
  await botao(editor, "Aplicar alterações").click();
  await linhas(page).last().getByRole("checkbox").uncheck();
  await botao(page, "Conferir alterações").click();
  await expect.poll(() => rede.envios.length).toBe(2);
  await linhas(page).nth(3).getByRole("checkbox").uncheck();
  await expect(page.getByText(/Conferindo registros/)).toHaveCount(0);
  await botao(page, "Conferir alterações").click();
  await expect(page.getByRole("alert")).toContainText("Conferência incompleta");
  liberar();
  await botao(page, "Tentar novamente").click();
  await expect(page.getByText(/Conferência concluída/)).toBeVisible();
  await expect(page.getByRole("tab", { name: /^Ignorados 2/ })).toBeVisible();
  expect(rede.envios[3]).toEqual(rede.envios[2]);
  expect(rede.envios[3]).toHaveLength(3);
  expect(rede.envios[3][0].dados.nome).toBe("Editada");
  expect(rede.envios[3].every(i => !["9-pesagem", "13-vacinacao"].includes(i.idLocal))).toBe(true);
  await verificarRedeELayout(page, rede);
});

test("seleção sem edições protege descarte, troca de propriedade e saída da conta", async ({ page }) => {
  const rede = await ambiente(page, { propriedades: [fazenda, { id: 2, nome: "Sítio" }] });
  await page.goto(rota);
  await propriedade(page).selectOption("1");
  await analisar(page, mista);
  const caixa = linhas(page).first().getByRole("checkbox");
  await caixa.uncheck();
  for (const acao of [() => botao(page, "Limpar").click(), () => botao(page, "Corrigir texto").click(),
    () => propriedade(page).selectOption("2"), () => page.getByRole("link", { name: "Voltar para animais" }).click()]) {
    page.once("dialog", d => d.dismiss());
    await acao();
    await expect(propriedade(page)).toHaveValue("1");
    await expect(caixa).not.toBeChecked();
  }
  page.once("dialog", d => d.accept());
  await propriedade(page).selectOption("2");
  await expect(campo(page)).toHaveValue(mista);
  await botao(page, "Analisar lista").click();
  await expect(caixa).toBeChecked();
  expect(rede.chamadas.at(-1)).toBe("POST /propriedades/2/importacao/conferir");
  await caixa.uncheck();
  const menu = botao(page, "Abrir menu");
  if (await menu.isVisible()) await menu.click();
  await botao(page, "Sair").click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(linhas(page)).toHaveCount(0);
  await verificarRedeELayout(page, rede);
});
