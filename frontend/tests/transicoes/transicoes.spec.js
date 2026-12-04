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

test.afterEach(async ({ page }) => {
  await expect(page.locator('[class*="black-hole-"]')).toHaveCount(0);
});

test("troca entre telas públicas com o carregamento de tela inteira", async ({ page, isMobile }) => {
  const cadastro = Promise.withResolvers();
  await page.route("**/src/pages/Cadastro.jsx*", async (route) => {
    await cadastro.promise;
    await route.continue();
  });
  await page.goto("/login");
  await page.getByRole("link", { name: "Criar conta" }).click();
  try {
    const indicador = carregamento(page);
    await expect(indicador).toHaveCount(1);
    await expect(indicador).toHaveCSS("position", "fixed");
    const linha = indicador.locator(".carregamento-painel__linha");
    expect(await linha.evaluate((el) => getComputedStyle(el, "::after").animationName))
      .toBe(isMobile ? "none" : "brilho-carregamento");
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

test("mantém o menu durante telas lentas e descarta a navegação ultrapassada", async ({ page }) => {
  await preparar(page, { admin: true });
  await page.goto("/login");
  await entrar(page);
  await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
  const modulo = Promise.withResolvers();
  await page.route("**/src/pages/Propriedades.jsx*", async (route) => {
    await modulo.promise;
    await route.continue();
  });
  const busca = page.getByRole("search");
  await busca.evaluate((el) => { el.dataset.montagem = "original"; });
  await abrirRota(page, "Propriedades");
  try {
    await expect(page.locator("main").getByRole("status")).toHaveText("Carregando tela…");
    await expect(carregamento(page)).toHaveCount(1);
    await expect(busca).toBeVisible();
    await expect(busca).toHaveAttribute("data-montagem", "original");
    await abrirMenu(page);
    await expect(page.getByRole("link", { name: "Animais", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Animais", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Gestão de animais", exact: true })).toBeVisible();
  } finally {
    modulo.resolve();
  }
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
