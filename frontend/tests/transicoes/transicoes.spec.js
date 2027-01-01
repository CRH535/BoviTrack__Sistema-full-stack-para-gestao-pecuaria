import { expect, test } from "@playwright/test";

const api = "https://api.bovitrack.test";
const auth = "https://auth.bovitrack.test/auth/v1";
const sessionKey = "bovitrack-supabase-auth.bovitrack.test";
const animal = { id: 1, nome: "Estrela", numero_brinco: "123", especie: "Bovino", lotes: [] };
const resumo = {
  propriedades: 0, animais: 1, lotes: 0, vacinas: 0, total_despesas: 0,
  total_receitas: 0, lucro_liquido: 0, bezerros_aleitamento: 0,
  desmamas_planejadas: 0, desmamas_proximas: 0, desmamados_ano: 0,
  animais_sem_pesagem_recente: 0,
};
const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "*",
};
const json = (route, body, status = 200) => route.fulfill({ headers, json: body, status });

async function preparar(page, { admin = false, falhaNoLogout = false, ignorarTutorial = true } = {}) {
  const usuario = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    email: "teste@example.test", aud: "authenticated", role: "authenticated",
    user_metadata: { nome: "Conta de teste" },
    app_metadata: { bovitrack_perfil: admin ? "admin" : "usuario" },
    created_at: "2026-01-01T00:00:00Z",
  };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const codificar = (valor) => Buffer.from(JSON.stringify(valor)).toString("base64url");
  const token = [codificar({ alg: "HS256", typ: "JWT" }), codificar({ exp, sub: usuario.id }), "fixture"].join(".");
  if (ignorarTutorial) {
    await page.addInitScript((id) => {
      localStorage.setItem("bovitrack_preferences", JSON.stringify({
        tutorialByUser: { [id]: { status: "skipped", step: 0 } },
      }));
    }, usuario.id);
  }
  const chamadaLogout = Promise.withResolvers();
  const respostaLogout = Promise.withResolvers();
  await page.route(`${auth}/**`, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    switch (new URL(route.request().url()).pathname) {
      case "/auth/v1/token":
        return json(route, { access_token: token, refresh_token: "fixture", expires_in: 3600, token_type: "bearer", user: usuario });
      case "/auth/v1/logout":
        chamadaLogout.resolve();
        await respostaLogout.promise;
        if (falhaNoLogout) return json(route, { message: "Indisponível" }, 500);
        return route.fulfill({ headers, status: 204 });
      default:
        return json(route, usuario);
    }
  });
  await page.route(`${api}/**`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const dados = {
      "/dashboard": { resumo, proximas_vacinacoes: [] },
      "/animais": [animal],
      "/animais/1": animal,
      "/animais/1/pesagens/resumo": { resumo: {}, evolucao: [] },
      "/animais/1/producoes-leiteiras/resumo": { resumo: {}, evolucao: [] },
      "/animais/1/desmamas": { eventos: [] },
    };
    return json(route, dados[new URL(route.request().url()).pathname] ?? []);
  });
  return { chamadaLogout: chamadaLogout.promise, responderLogout: respostaLogout.resolve };
}

async function entrar(page) {
  await page.getByLabel("Email", { exact: true }).fill("teste@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("senha-de-teste");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

async function abrirMenu(page) {
  const menu = page.getByRole("button", { name: "Abrir menu" });
  if (await menu.isVisible()) await menu.click();
}

async function abrirRota(page, nome) {
  await abrirMenu(page);
  await page.getByRole("link", { name: nome, exact: true }).click();
}

const carregamento = (page) => page.locator("[data-carregamento-rota]");

async function prepararFormularios(page) {
  await preparar(page, { admin: true });
  const propriedade = { id: 1, nome: "Fazenda teste", cidade: "Campinas", estado: "SP", area: 25 };
  const animalFormulario = { ...animal, propriedade_id: 1, sexo: "F", raca: "Holandesa", peso: 450, data_nascimento: "2024-01-01" };
  const dados = {
    "/dashboard": { resumo, proximas_vacinacoes: [] },
    "/propriedades": Array.from({ length: 8 }, (_, i) => ({ ...propriedade, id: i + 1, nome: `Fazenda ${i + 1}` })),
    "/animais": [animalFormulario], "/animais/1": animalFormulario,
    "/lotes": [{ id: 1, nome: "Lote teste", descricao: "Lactação", propriedade_id: 1, total_animais: 0, animais: [] }],
    "/vacinas": [{ id: 1, nome: "Vacina teste", fabricante: "Fabricante", descricao: "Vacina" }],
    "/vacinacoes": [{ id: 1, animal_id: 1, vacina_id: 1, animal_nome: "Estrela", vacina_nome: "Vacina teste", data_aplicacao: "2026-01-01", proxima_dose: null }],
    "/despesas": [{ id: 1, descricao: "Ração", categoria: "Alimentação", valor: 100, data: "2026-01-01", propriedade_id: 1 }],
    "/receitas": [{ id: 1, descricao: "Leite", categoria: "Venda de leite", valor: 200, data: "2026-01-01", propriedade_id: 1 }],
    "/receitas/resumo": { receita_total: 200, despesas_totais: 100, lucro_liquido: 100 },
    "/usuarios": Array.from({ length: 8 }, (_, i) => ({ id: `produtor-${i}`, nome: `Produtor ${i}`, email: `produtor${i}@example.test`, perfil: "usuario", ativo: true })),
    "/animais/1/pesagens": [{ id: 1, data_pesagem: "2026-01-01", peso_kg: 450, tipo_pesagem: "ROTINA", metodo: "BALANCA" }],
    "/animais/1/pesagens/resumo": { resumo: {}, evolucao: [], comparacao_lotes: [] },
    "/animais/1/producoes-leiteiras": [{ id: 1, data: "2026-01-01", turno: "manha", quantidade_litros: 10 }],
    "/animais/1/producoes-leiteiras/resumo": { resumo: {}, evolucao: [] },
    "/animais/1/desmamas": { eventos: [{ id: 1, data_planejada: "2026-01-01", tipo_desmama: "CONVENCIONAL", status: "PLANEJADA" }], status_atual: "NAO_DESMAMADO", alertas: [] },
  };
  await page.addInitScript(() => {
    window.rolagensFormulario = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (opcoes) {
      window.rolagensFormulario.push(opcoes);
      return original.call(this, opcoes);
    };
  });
  await page.route(`${api}/**`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const caminho = new URL(route.request().url()).pathname;
    if (caminho.startsWith("/clima/propriedades/")) return json(route, { mensagem: "Previsão não incluída nesta fixture" }, 503);
    return json(route, dados[caminho] ?? []);
  });
  await page.goto("/login");
  await entrar(page);
  await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
}

async function conferirCampoDoFormulario(page, form) {
  const primeiro = form.locator("input:not([type=hidden]), select, textarea").first();
  await expect(primeiro).toBeFocused();
  await expect(primeiro).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.rolagensFormulario.at(-1)?.behavior))
    .toBe(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches) ? "instant" : "smooth");
}

test.afterEach(async ({ page }) => {
  await expect(page.locator('[class*="black-hole-"]')).toHaveCount(0);
});

for (const fluxo of ["pesagem", "vacinacao", "desmama"]) {
  test("evento importado · " + fluxo, async ({ page }, info) => {
    test.setTimeout(60000);
    await prepararFormularios(page);
    const dose = fluxo === "vacinacao";
    const desmama = fluxo === "desmama";
    const tipo = dose ? "vacinacao" : "pesagem";
    const caminho = dose ? "/vacinacoes" : desmama ? "/desmamas/1/concluir" : "/animais/1/pesagens";
    const data = "2026-06-20";
    const atual = dose ? { data, proximaDose: "2026-12-20" }
      : { data, peso: 278.5, tipo: desmama ? "DESMAMA" : "ROTINA", metodo: "BALANCA" };
    const aviso = { codigo: "EVENTO_IMPORTADO_SEMELHANTE", tipo, operacao: desmama ? "desmama" : "criar",
      animal: { nome: "Estrela", brinco: "0012" }, confirmacao: "prova-sintetica", atual,
      produto: dose ? { nome: "Vacina teste", fabricante: "Fabricante" } : undefined,
      existentes: [dose ? { data, proximaDose: null, divergencias: ["proxima_dose", "observacao"] } : { ...atual, metodo: null }] };
    let tentativas = 0, confirmacoes = 0, corpo;
    await page.route(api + caminho, async route => {
      if (route.request().method() !== "POST") return route.fallback();
      const req = route.request();
      if (!req.headers()["x-confirmacao-evento"]) {
        tentativas++;
        corpo = req.postDataJSON();
        return json(route, aviso, 409);
      }
      expect(req.headers()["x-confirmacao-evento"]).toBe(aviso.confirmacao);
      expect(req.postDataJSON()).toEqual(corpo);
      confirmacoes++;
      if (confirmacoes === 1 && !dose && !desmama) return route.abort();
      if (confirmacoes === 1 && desmama) {
        aviso.confirmacao = "nova-prova-sintetica";
        return json(route, { ...aviso, existentes: [...aviso.existentes, atual] }, 409);
      }
      if (confirmacoes === 1 && dose) return json(route, {
        codigo: "CONFIRMACAO_EVENTO_INVALIDA", mensagem: "A confirmação expirou. Revise os dados.",
      }, 409);
      return json(route, {}, desmama ? 200 : 201);
    });
    await page.goto(dose ? "/vacinacoes?novo=1" : "/animais/1?aba=" + (desmama ? "desmama" : "pesagens"));
    if (dose) {
      await page.locator("#vacinacoes-campo-1").selectOption("1");
      await page.locator("#vacinacoes-campo-2").selectOption("1");
      await page.locator("#vacinacoes-campo-4").fill(atual.proximaDose);
    } else {
      await page.getByRole("button", { name: desmama ? "Concluir" : "Nova pesagem", exact: true }).click();
    }
    const form = page.locator(dose ? "details.ui-registration form" : desmama ? "form.conclusion-form" : "form.management-form");
    await form.locator('input[type="date"]').first().fill(data);
    if (!dose) await form.locator('input[type="number"]').fill("278.5");
    const campo = form.locator("textarea");
    await campo.fill("Manter esta observação");
    const enviar = form.locator('[type="submit"]');
    await enviar.click();
    const dialogo = page.getByRole("dialog", { name: /pode já ter sido registrada/ });
    const voltar = dialogo.getByRole("button", { name: "Voltar e revisar" });
    const confirmar = dialogo.getByRole("button", { name: /Registrar outra/ });
    await expect(voltar).toBeFocused();
    await expect(dialogo).toContainText("0012");
    await expect(dialogo).toContainText("20/06/2026");
    await expect(dialogo).toContainText(dose ? "Fabricante" : desmama ? "conclui a desmama" : "278,50 kg");
    await page.keyboard.press("Tab");
    await expect(confirmar).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(voltar).toBeFocused();
    const celular = info.project.name === "celular";
    for (const width of celular ? [360, 390] : [768, 1366]) {
      await page.setViewportSize({ width, height: width === 360 ? 700 : 820 });
      expect(await dialogo.evaluate(d => [d, ...d.querySelectorAll("table, footer, .evento-conteudo")]
        .every(el => el.scrollWidth <= el.clientWidth + 1))).toBe(true);
      await expect(confirmar).toBeInViewport({ ratio: 1 });
      if (process.env.BOVITRACK_CAPTURAS && ({ 360: "desmama", 390: "vacinacao", 768: "pesagem", 1366: "vacinacao" })[width] === fluxo) {
        await page.screenshot({ path: process.env.BOVITRACK_CAPTURAS + "/" + fluxo + "-" + width + ".png", animations: "disabled" });
      }
    }
    await page.keyboard.press("Escape");
    await expect(enviar).toBeFocused();
    await expect(campo).toHaveValue("Manter esta observação");
    expect(confirmacoes).toBe(0);
    await enviar.click();
    await confirmar.evaluate(btn => { btn.click(); btn.click(); });
    if (dose) {
      await expect(dialogo.getByRole("alert")).toContainText("expirou");
      await expect(voltar).toBeFocused();
      await voltar.click();
      await expect(campo).toHaveValue("Manter esta observação");
      await enviar.click();
      await confirmar.click();
    } else if (!desmama) {
      await expect(dialogo.getByRole("alert")).toContainText("verificar se o registro foi salvo");
      await expect(voltar).toBeFocused();
      await dialogo.getByRole("button", { name: "Tentar novamente" }).click();
    } else {
      await expect(dialogo.getByRole("alert")).toContainText("mudaram");
      await expect(voltar).toBeFocused();
      await expect(dialogo.getByRole("table")).toHaveCount(2);
      expect(confirmacoes).toBe(1);
      await confirmar.click();
    }
    await expect(dialogo).toHaveCount(0);
    expect(confirmacoes).toBe(2);
    expect(tentativas).toBe(dose ? 3 : 2);
  });
}

const recuperacoes = [
  ["504 após gravação", "pesagem", [504], "utilizada"],
  ["desconexão", "pesagem", ["rede"], "sucesso"],
  ["timeout", "vacinacao", ["timeout"], "sucesso"],
  ["408 e 500", "editar pesagem", [408, 500], "sucesso"],
  ["502 e 503", "editar vacinacao", [502, 503], "sucesso"],
  ["504 na desmama", "desmama", [504], "sucesso"],
  ["expirada", "vacinacao", [503], "expirada"],
  ["cancelamento", "pesagem", [502], "cancelar"],
  ["acesso recusado", "desmama", [500], 403],
  ["sessão expirada", "vacinacao", [408], 401],
  ["troca de sessão", "pesagem", [504], "troca"],
  ["manejo concluído", "desmama", [504], 409],
];

for (const [nome, fluxo, falhas, desfecho] of recuperacoes) {
  test("recuperação manual · " + nome, async ({ page }, info) => {
    test.setTimeout(45000);
    await prepararFormularios(page);
    const editar = fluxo.startsWith("editar");
    const dose = fluxo.endsWith("vacinacao");
    const desmama = fluxo === "desmama";
    const caminho = dose ? (editar ? "/vacinacoes/1" : "/vacinacoes") : desmama
      ? "/desmamas/1/concluir" : editar ? "/pesagens/1" : "/animais/1/pesagens";
    const metodo = editar ? "PUT" : "POST";
    const data = "2026-06-20";
    const atual = dose ? { data, proximaDose: null }
      : { data, peso: 278.5, tipo: desmama ? "DESMAMA" : "ROTINA", metodo: "BALANCA" };
    const aviso = { codigo: "EVENTO_IMPORTADO_SEMELHANTE", tipo: dose ? "vacinacao" : "pesagem",
      operacao: editar ? "editar" : desmama ? "desmama" : "criar",
      animal: { nome: "Estrela", brinco: "0012" }, atual, existentes: [atual],
      produto: dose ? { nome: "Vacina teste", fabricante: "Fabricante" } : undefined };
    const pedidos = [];
    let emissoes = 0, gravacoes = 0, leituras = 0;
    const consumidas = new Set();
    await page.route(api + "/**", async route => {
      const req = route.request();
      if (req.method() === "GET" && new URL(req.url()).pathname === "/animais/1/pesagens") leituras++;
      if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method())) return route.fallback();
      const prova = req.headers()["x-confirmacao-evento"];
      pedidos.push({ metodo: req.method(), url: req.url(), corpo: req.postData(), prova });
      if (!prova) return json(route, { ...aviso, confirmacao: "sintetica-" + ++emissoes }, 409);
      const falha = falhas[pedidos.length - 2];
      if (falha === "rede") return route.abort();
      if (falha === "timeout") {
        // Deixa o próprio XHR da aplicação atingir seu limite de 15 segundos.
        await new Promise(resolve => setTimeout(resolve, 16000));
        return route.abort().catch(() => {});
      }
      if (falha) {
        if (desfecho === "utilizada") {
          gravacoes++;
          consumidas.add(prova);
        }
        return json(route, {}, falha);
      }
      if (consumidas.has(prova)) return json(route, { codigo: "CONFIRMACAO_EVENTO_UTILIZADA" }, 409);
      if (desfecho === "expirada") return json(route, {
        codigo: "CONFIRMACAO_EVENTO_INVALIDA", mensagem: "A confirmação expirou.",
      }, 409);
      if (typeof desfecho === "number") return json(route, {
        mensagem: desfecho === 409 ? "A desmama já foi concluída" : "Acesso encerrado",
      }, desfecho);
      gravacoes++;
      return json(route, {}, editar || desmama ? 200 : 201);
    });
    await page.goto(dose ? (editar ? "/vacinacoes" : "/vacinacoes?novo=1")
      : "/animais/1?aba=" + (desmama ? "desmama" : "pesagens"));
    if (editar) await page.getByRole("button", { name: "Editar", exact: true }).last().click();
    else if (dose) {
      await page.locator("#vacinacoes-campo-1").selectOption("1");
      await page.locator("#vacinacoes-campo-2").selectOption("1");
    } else {
      await page.getByRole("button", { name: desmama ? "Concluir" : "Nova pesagem", exact: true }).click();
    }
    const form = page.locator(dose ? "details.ui-registration form" : desmama ? "form.conclusion-form" : "form.management-form");
    const campo = form.locator("textarea");
    await campo.fill("Observação a preservar");
    await form.locator('input[type="date"]').first().fill(data);
    if (!dose) await form.locator('input[type="number"]').fill("278.5");
    const salvar = form.locator('[type="submit"]');
    await salvar.click();
    const dialogo = page.getByRole("dialog", { name: /pode já ter sido registrada/ });
    const voltar = dialogo.getByRole("button", { name: "Voltar e revisar" });
    const repetir = dialogo.getByRole("button", { name: "Tentar novamente" });
    const mensagem = dialogo.getByRole("alert");
    const tabela = await dialogo.getByRole("table").innerText();
    const antes = leituras;
    await dialogo.getByRole("button", { name: /Registrar outra/ }).click();
    for (const [i, falha] of falhas.entries()) {
      await expect(mensagem).toBeVisible({ timeout: falha === "timeout" ? 22000 : 5000 });
      if (nome === "504 após gravação") console.log("504", await mensagem.innerText(),
        await dialogo.getByRole("button").allTextContents());
      await expect(repetir).toBeVisible({ timeout: 2000 });
      await expect(mensagem).toContainText("verificar se o registro foi salvo");
      await expect(voltar).toBeFocused();
      await expect(campo).toHaveValue("Observação a preservar");
      expect(await dialogo.getByRole("table").innerText()).toBe(tabela);
      await page.waitForTimeout(250); // janela sem interação para detectar reenvios indevidos
      expect(pedidos).toHaveLength(i + 2);
      if (desfecho === "cancelar") break;
      if (desfecho === "troca") {
        await page.evaluate(async () => {
          // Troca de sessão da mesma conta enquanto a decisão permanece aberta.
          const modulo = new URL("/src/services/api.js", location.origin);
          const { definirSessaoAcesso } = await import(modulo.href);
          definirSessaoAcesso({ user: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }, access_token: "outra-sessao" });
        });
      }
      if (desfecho === "utilizada" && process.env.BOVITRACK_CAPTURAS) {
        await dialogo.screenshot({ path: process.env.BOVITRACK_CAPTURAS + "/recuperacao-" + info.project.name + ".png" });
      }
      await repetir.evaluate(btn => { btn.click(); btn.click(); });
    }
    if (desfecho !== "sucesso") {
      if (desfecho !== "cancelar") {
        await expect(mensagem).toContainText(desfecho === "troca" ? "sessão mudou" : desfecho === "utilizada" ? "histórico"
          : desfecho === "expirada" ? "expirou" : desfecho === 409 ? "já foi concluída" : "Acesso encerrado");
        await expect(dialogo.getByRole("button")).toHaveCount(1);
        if (desfecho === "utilizada") await expect.poll(() => leituras).toBeGreaterThan(antes);
      }
      await page.keyboard.press("Escape");
      await expect(campo).toHaveValue("Observação a preservar");
      await expect(salvar).toBeFocused();
    }
    await expect(dialogo).toHaveCount(0);
    const reenvios = ["cancelar", "troca"].includes(desfecho) ? 0 : falhas.length;
    expect(emissoes).toBe(1);
    expect(pedidos).toHaveLength(2 + reenvios);
    expect(pedidos[0].corpo).toContain("Observação a preservar");
    for (const [i, pedido] of pedidos.entries()) {
      expect(pedido).toEqual({ metodo, url: api + caminho, corpo: pedidos[0].corpo,
        prova: i === 0 ? undefined : "sintetica-1" });
    }
    expect(gravacoes).toBe(["utilizada", "sucesso"].includes(desfecho) ? 1 : 0);
    console.log("RECUPERACAO", info.project.name, nome, metodo, caminho, { emissoes, reenvios, gravacoes });
  });
}

test("login oferece recuperação e permite revisar a senha antes de entrar", async ({ page }) => {
  await page.route(`${auth}/token**`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    return json(route, { error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400);
  });
  await page.goto("/login");
  const recuperar = page.getByRole("link", { name: "Esqueceu sua senha?" });
  await expect(recuperar).toBeVisible();
  await expect(recuperar).toHaveAttribute("href", "/recuperar-senha");

  const email = page.getByLabel("Email", { exact: true });
  const senha = page.getByLabel("Senha", { exact: true });
  await expect(email).toHaveAttribute("autocomplete", "email");
  await expect(senha).toHaveAttribute("autocomplete", "current-password");
  await email.fill("teste@example.test");
  await email.press("Tab");
  await expect(recuperar).toBeFocused();
  await recuperar.press("Tab");
  await expect(senha).toBeFocused();
  await senha.fill("senha-ficticia");
  await page.getByRole("button", { name: "Mostrar senha" }).click();
  await expect(senha).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Ocultar senha" }).click();
  await expect(senha).toHaveAttribute("type", "password");
  await expect(senha).toBeFocused();
  await senha.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Email ou senha inválidos");
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeEnabled();
});

test("cadastro mantém o Google e valida a confirmação de senha antes do envio", async ({ page }) => {
  let tentativas = 0;
  await page.route(`${auth}/signup**`, (route) => {
    tentativas++;
    return route.abort();
  });
  await page.goto("/cadastro");
  await expect(page.getByRole("button", { name: "Continuar com Google" })).toBeVisible();
  await expect(page.getByText("Esqueceu sua senha?")).toHaveCount(0);
  await page.getByLabel("Nome", { exact: true }).fill("Produtor Teste");
  await page.getByLabel("Email", { exact: true }).fill("teste@example.test");
  const senha = page.getByLabel("Senha", { exact: true });
  const confirmar = page.getByLabel("Confirmar senha", { exact: true });
  await senha.fill("senha-ficticia");
  await confirmar.fill("senha-diferente");
  await page.getByRole("button", { name: "Mostrar confirmação de senha" }).click();
  await expect(confirmar).toHaveAttribute("type", "text");
  await expect(senha).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Ocultar confirmação de senha" }).click();
  await expect(confirmar).toHaveAttribute("type", "password");
  await expect(confirmar).toBeFocused();
  await confirmar.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("As senhas não coincidem.");
  expect(tentativas).toBe(0);
});

test("troca entre telas públicas sem a tela de carregamento da conta", async ({ page }) => {
  const cadastro = Promise.withResolvers();
  await page.route("**/src/pages/Cadastro.jsx*", async (route) => {
    await cadastro.promise;
    await route.continue();
  });
  await page.goto("/login");
  await page.getByRole("link", { name: "Criar conta" }).click();
  try {
    await expect(page).toHaveURL(/\/cadastro$/);
    await expect(carregamento(page)).toHaveCount(0);
  } finally {
    cadastro.resolve();
  }
  await expect(page.getByRole("link", { name: /Entrar/ })).toBeVisible();
  await page.getByRole("link", { name: /Entrar/ }).click();
  await expect(page.getByRole("heading", { name: "Acesse sua conta" })).toBeVisible();
});

test("restaura o endereço protegido e a sessão após recarregar", async ({ page }) => {
  await preparar(page);
  await page.goto("/animais/1?aba=resumo#identificacao");
  await expect(page).toHaveURL(/\/login$/);
  await entrar(page);
  await expect(page).toHaveURL(/\/animais\/1\?aba=resumo#identificacao$/);
  await expect(page.getByRole("heading", { name: "Estrela", level: 1 })).toBeVisible();
  const dados = Promise.withResolvers();
  await page.route(`${api}/animais/1`, async (route) => {
    await dados.promise;
    await json(route, animal);
  });
  await page.reload();
  try {
    await expect(carregamento(page)).toHaveCount(1);
    await expect(carregamento(page)).toHaveCSS("position", "fixed");
    await expect(page.locator("[inert] .app-shell")).toHaveCount(1);
    await expect(page.getByRole("search")).toHaveCount(0);
  } finally {
    dados.resolve();
  }
  await expect(page.getByRole("heading", { name: "Estrela", level: 1 })).toBeVisible();
  await expect(carregamento(page)).toHaveCount(0);
  await page.goto("/usuarios");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
});

test("navega entre telas sem cobrir o menu e descarta a navegação ultrapassada", async ({ page }, testInfo) => {
  await preparar(page, { admin: true });
  await page.goto("/login");
  await entrar(page);
  await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
  const modulo = Promise.withResolvers();
  await page.route("**/src/pages/Propriedades.jsx*", async (route) => {
    await modulo.promise;
    await route.continue();
  });
  const busca = page.locator('form[role="search"]');
  await busca.evaluate((el) => { el.dataset.montagem = "original"; });
  await abrirRota(page, "Propriedades");
  try {
    await expect(page.locator("main").getByRole("status")).toContainText("Carregando tela...");
    await expect(carregamento(page)).toHaveCount(0);
    await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
    await expect(page.getByRole("search")).toBeVisible();
    await expect(busca).toHaveAttribute("data-montagem", "original");
    for (const tema of ["light", "dark"]) {
      await page.evaluate((valor) => { document.documentElement.dataset.theme = valor; }, tema);
      await page.screenshot({ path: testInfo.outputPath(`navegacao-${tema}.png`) });
    }
    await abrirRota(page, "Animais");
    await expect(page.getByRole("heading", { name: "Gestão de animais", exact: true })).toBeVisible();
  } finally {
    modulo.resolve();
  }
  await expect(page).toHaveURL(/\/animais$/);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Propriedades", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Gestão de animais", exact: true })).toBeVisible();
  await page.locator('a[href="/animais/1"]').first().click();
  await expect(page.getByRole("heading", { name: "Estrela", level: 1 })).toBeVisible();
  await abrirRota(page, "Usuários");
  await expect(page.getByRole("heading", { name: "Usuários", exact: true })).toBeVisible();
  await expect(carregamento(page)).toHaveCount(0);
});

test("exibe erro de módulo sem cobrir o menu e permite recuperar", async ({ page }) => {
  await preparar(page);
  await page.goto("/login");
  await entrar(page);
  await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
  await page.route("**/src/pages/Propriedades.jsx*", (route) => route.abort(), { times: 1 });
  await abrirRota(page, "Propriedades");
  await expect(page.getByRole("alert")).toContainText("Não foi possível abrir esta tela");
  await expect(page.getByRole("search")).toBeVisible();
  await expect(carregamento(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Recarregar página" }).click();
  await expect(page.getByRole("heading", { name: "Propriedades", exact: true })).toBeVisible();
});

test("aguarda os dados da ficha e do dashboard sem a tela de carregamento da conta", async ({ page }) => {
  await preparar(page);
  await page.goto("/login");
  await entrar(page);
  await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
  await abrirRota(page, "Animais");
  const ficha = Promise.withResolvers();
  await page.route(`${api}/animais/1`, async (route) => {
    await ficha.promise;
    await json(route, animal);
  });
  await page.locator('a[href="/animais/1"]').first().click();
  try {
    await expect(page.locator("main").getByRole("status")).toContainText("Carregando ficha do animal...");
    await expect(carregamento(page)).toHaveCount(0);
    await expect(page.getByRole("search")).toBeVisible();
  } finally {
    ficha.resolve();
  }
  await expect(page.getByRole("heading", { name: "Estrela", level: 1 })).toBeVisible();
  await expect(carregamento(page)).toHaveCount(0);
  const dados = Promise.withResolvers();
  const falhar = async (route) => {
    await dados.promise;
    await json(route, { mensagem: "Falha simulada" }, 503);
  };
  await page.route(`${api}/dashboard`, falhar);
  await abrirRota(page, "Dashboard");
  try {
    await expect(page.locator("main").getByRole("status")).toHaveText("Carregando visão geral do rebanho...");
    await expect(carregamento(page)).toHaveCount(0);
    await expect(page.getByRole("search")).toBeVisible();
  } finally {
    dados.resolve();
  }
  await expect(page.getByRole("alert")).toHaveText("Erro ao carregar o dashboard");
  await expect(carregamento(page)).toHaveCount(0);
  await expect(page.getByRole("search")).toBeVisible();
  await expect(page.locator("#root")).not.toHaveAttribute("inert", "");
  expect(await page.locator("body").evaluate((el) => el.style.overflow)).toBe("");
  await page.unroute(`${api}/dashboard`, falhar);
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.locator('[data-tour="dashboard"]')).toBeVisible();
});

test("libera a entrada quando a API falha e permite tentar novamente", async ({ page }) => {
  await preparar(page, { ignorarTutorial: false });
  const liberar = Promise.withResolvers();
  const falharDashboard = async (route) => {
    await liberar.promise;
    await json(route, { message: "Indisponível" }, 503);
  };
  await page.route(`${api}/dashboard`, falharDashboard);
  await page.goto("/login");
  await entrar(page);
  try {
    await expect(carregamento(page).getByRole("status")).toHaveText("Carregando seu painel…");
    await expect(page.getByRole("button", { name: "Agora não" })).toHaveCount(0);
  } finally {
    liberar.resolve();
  }
  await expect(page.getByRole("alert")).toHaveText("Erro ao carregar o dashboard");
  await expect(carregamento(page)).toHaveCount(0);
  await page.unroute(`${api}/dashboard`, falharDashboard);
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.locator('[data-tour="dashboard"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Agora não" })).toBeVisible();
});

test("cadastrar e editar direcionam aos campos dos cadastros principais", async ({ page }, testInfo) => {
  test.setTimeout(60000);
  await prepararFormularios(page);
  for (const rota of ["propriedades", "animais", "lotes", "vacinas", "vacinacoes", "despesas", "lucros"]) {
    await page.goto(`/${rota}`);
    const cadastro = page.locator("details.ui-registration");
    const form = cadastro.locator("form");
    await expect(page.getByRole("button", { name: "Editar", exact: true }).first()).toBeEnabled();
    await cadastro.locator("summary").click();
    await conferirCampoDoFormulario(page, form);
    if (rota === "propriedades") {
      const cidade = form.getByLabel("Cidade", { exact: true });
      await cidade.fill("São Paulo");
      await expect(cidade).toBeFocused();
    }
    await cadastro.locator("summary").click();
    const editar = page.getByRole("button", { name: "Editar", exact: true }).last();
    await editar.click();
    await conferirCampoDoFormulario(page, form);
    // Ver o campo inteiro não significa que a rolagem suave terminou.
    // Voltar à lista durante a animação pode interromper a segunda rolagem.
    await expect.poll(() => cadastro.evaluate(async (el) => {
      const topo = el.getBoundingClientRect().top;
      for (let i = 0; i < 4; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (el.getBoundingClientRect().top !== topo) return false;
      }
      return true;
    })).toBe(true);
    if (rota === "propriedades") {
      await page.screenshot({ path: testInfo.outputPath("edicao-propriedade.png") });
    }
    await editar.scrollIntoViewIfNeeded();
    await expect(editar).toBeInViewport({ ratio: 1 });
    if (rota === "propriedades") {
      const nome = form.getByLabel("Nome", { exact: true });
      await expect(nome).toHaveValue("Fazenda 8");
      await expect(nome).not.toBeInViewport();
    }
    // Repetir no mesmo registro também deve levar de volta aos campos.
    await editar.click();
    await conferirCampoDoFormulario(page, form);
  }
});

test("direciona aos formulários de usuários e da própria conta", async ({ page }) => {
  await prepararFormularios(page);
  await page.goto("/usuarios");
  await page.getByRole("button", { name: "Novo usuário", exact: true }).click();
  const form = page.locator("form.user-form");
  await conferirCampoDoFormulario(page, form);
  await form.getByRole("button", { name: "Cancelar", exact: true }).click();
  await page.getByRole("button", { name: "Editar", exact: true }).last().click();
  await conferirCampoDoFormulario(page, form);
  await expect(form.getByLabel("Nome", { exact: true })).toHaveValue("Produtor 7");
  await page.goto("/minha-conta");
  await page.getByRole("button", { name: "Editar informações" }).click();
  await conferirCampoDoFormulario(page, page.locator("form.account-form"));
});

test("reabrir o formulário em edição volta a direcionar aos campos", async ({ page }) => {
  await prepararFormularios(page);
  await page.goto("/propriedades");
  const cadastro = page.locator("details.ui-registration");
  await page.getByRole("button", { name: "Editar", exact: true }).last().click();
  await conferirCampoDoFormulario(page, cadastro.locator("form"));
  await cadastro.locator("summary").click();
  await expect(cadastro).not.toHaveAttribute("open", "");
  await cadastro.locator("summary").click();
  await conferirCampoDoFormulario(page, cadastro.locator("form"));
});

test("repetir o atalho de cadastro com a mesma URL volta a abrir e direcionar", async ({ page }) => {
  await prepararFormularios(page);
  await page.route(`${api}/animais?*`, (route) => json(route, []));
  await page.goto("/animais");
  const cadastro = page.locator("details.ui-registration");
  const atalho = page.getByRole("link", { name: "Cadastrar animal", exact: true });
  await atalho.click();
  await conferirCampoDoFormulario(page, cadastro.locator("form"));
  const nome = cadastro.locator("form input").first();
  await nome.fill("Rascunho preservado");
  await atalho.click();
  await conferirCampoDoFormulario(page, cadastro.locator("form"));
  await expect(nome).toHaveValue("Rascunho preservado");
  await cadastro.locator("summary").click();
  await expect(cadastro).not.toHaveAttribute("open", "");
  await atalho.click();
  await expect(cadastro).toHaveAttribute("open", "");
  await conferirCampoDoFormulario(page, cadastro.locator("form"));
  await expect(nome).toHaveValue("Rascunho preservado");
});

test("direciona aos campos de pesagens, produção e desmama", async ({ page }) => {
  test.setTimeout(60000);
  await prepararFormularios(page);
  for (const [aba, criar, form] of [
    ["pesagens", "Nova pesagem", "form.management-form"],
    ["producao", "Registrar produção", "form.milk-form"],
  ]) {
    await page.goto(`/animais/1?aba=${aba}`);
    await page.getByRole("button", { name: criar, exact: true }).click();
    const formulario = page.locator(form);
    await conferirCampoDoFormulario(page, formulario);
    await formulario.getByRole("button", { name: "Cancelar", exact: true }).click();
    await page.getByRole("button", { name: "Editar", exact: true }).last().click();
    await conferirCampoDoFormulario(page, formulario);
  }
  await page.goto("/animais/1?aba=desmama");
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await conferirCampoDoFormulario(page, page.locator("form.management-form"));
  await page.locator("form.management-form").getByRole("button", { name: "Cancelar", exact: true }).click();
  await page.getByRole("button", { name: "Concluir", exact: true }).click();
  await conferirCampoDoFormulario(page, page.locator("form.conclusion-form"));
});

for (const falhaNoLogout of [false, true]) {
  test(`encerra acesso com ${falhaNoLogout ? "falha" : "sucesso"} no logout remoto`, async ({ page }) => {
    const { chamadaLogout, responderLogout } = await preparar(page, { falhaNoLogout });
    await page.goto("/login");
    await entrar(page);
    await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
    await abrirRota(page, "Propriedades");
    await expect(page.getByRole("heading", { name: "Propriedades", exact: true })).toBeVisible();
    await abrirMenu(page);
    await page.getByRole("button", { name: "Sair", exact: true }).click();
    const resposta = page.waitForResponse((res) => res.url().startsWith(`${auth}/logout?`));
    try {
      await chamadaLogout;
      await expect(page.getByRole("heading", { name: "Acesse sua conta" })).toBeVisible();
      expect(await page.evaluate((key) => localStorage.getItem(key), sessionKey)).toBeNull();
    } finally {
      responderLogout();
    }
    expect((await resposta).status()).toBe(falhaNoLogout ? 500 : 204);
    await page.goBack();
    await expect(page).toHaveURL(/\/login$/);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Acesse sua conta" })).toBeVisible();
    await expect(page.locator(".app-shell")).toHaveCount(0);
  });
}
