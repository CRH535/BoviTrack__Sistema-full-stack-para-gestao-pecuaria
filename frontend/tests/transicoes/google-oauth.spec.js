import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";

const auth = "https://auth.bovitrack.test";
const api = "https://api.bovitrack.test";
const sessao = "bovitrack-supabase-auth.bovitrack.test";
const destino = "bovitrack:retorno-google";
const botao = (page) => page.getByRole("button", { name: "Continuar com Google" });
const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
  "access-control-allow-headers": "*",
};

function conta(id, dados) {
  return {
    id, email: id + "@example.test", aud: "authenticated", role: "authenticated",
    app_metadata: { provider: "google" },
    user_metadata: { ...dados, bovitrack_perfil: "admin" },
  };
}

function credencial(user, versao = 0) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const codificar = (valor) => Buffer.from(JSON.stringify(valor)).toString("base64url");
  return {
    access_token: [codificar({ alg: "HS256" }), codificar({ sub: user.id, exp, versao }), "fixture"].join("."),
    refresh_token: "fixture", token_type: "bearer", expires_in: 3600, expires_at: exp, user,
  };
}

async function simular(page, cadastro = null) {
  const ana = conta("ana", { full_name: " Ana Google " });
  const bia = conta("bia", { nome: "Nome escolhido", name: "Bia Google" });
  const estado = { ana, bia, atual: ana, trocas: 0, gravacoes: 0, renovacoes: 0, ativo: true, inicios: 0 };
  estado.leituras = [];
  await page.addInitScript((id) => {
    const pular = { status: "skipped", step: 0 };
    localStorage.setItem("bovitrack_preferences", JSON.stringify({ tutorialByUser: { ana: pular, bia: pular, [id]: pular } }));
  }, cadastro?.id ?? ana.id);
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === "http://127.0.0.1:5176") return route.continue();
    if (![auth, api].includes(url.origin)) return route.abort();
    const json = (body, status = 200) => route.fulfill({ headers, status, json: body });
    if (req.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    if (url.origin === api) {
      estado.autorizacao = req.headers().authorization;
      if (cadastro && url.pathname === "/propriedades") {
        if (req.method() !== "GET" || !estado.token || estado.autorizacao !== "Bearer " + estado.token.access_token) {
          return json({}, 401);
        }
        estado.leituras.push(estado.token.user.id);
        return json(cadastro.propriedades.filter((p) => p.usuario_id === estado.token.user.id));
      }
      return json(url.pathname === "/dashboard" ? { resumo: {}, proximas_vacinacoes: [] } : []);
    }
    switch (url.pathname) {
      case "/auth/v1/settings":
        estado.inicios++;
        if (estado.espera) await estado.espera;
        return estado.offline ? route.abort() : json({ external: { google: estado.ativo } });
      case "/auth/v1/authorize":
        estado.parametros = url.searchParams;
        return route.fulfill({ contentType: "text/html", body: "<title>Provedor simulado</title>" });
      case "/auth/v1/token": {
        const tipo = url.searchParams.get("grant_type");
        if (tipo === "pkce") {
          estado.trocas++;
          const { auth_code, code_verifier } = req.postDataJSON();
          if (auth_code === "rede") return route.abort();
          if (estado.parametros && createHash("sha256").update(code_verifier).digest("base64url") !== estado.parametros.get("code_challenge")) {
            return json({ message: "verificador divergente" }, 400);
          }
          if (auth_code !== "valido" || !code_verifier) return json({ message: "detalhe-interno" }, 400);
          // O provedor decide a vinculação. Aqui só simulamos a resposta recebida pela SPA.
          if (cadastro) {
            estado.vinculado = true;
            estado.atual = cadastro.google;
          }
        } else if (tipo === "refresh_token") {
          estado.renovacoes++;
        } else if (tipo === "password") {
          if (cadastro) {
            const { email, password } = req.postDataJSON();
            if (email !== cadastro.email || password !== "senha-ficticia" || (!cadastro.confirmado && estado.vinculado)) {
              return json({ error_code: "invalid_credentials", message: "Invalid login credentials" }, 400);
            }
            if (!cadastro.confirmado) return json({ error_code: "email_not_confirmed", message: "Email not confirmed" }, 400);
          }
          estado.atual = estado.vinculado ? cadastro.google : cadastro?.senha ?? bia;
        } else return json({}, 400);
        estado.token = credencial(estado.atual, tipo + ":" + estado.renovacoes);
        return json(estado.token);
      }
      case "/auth/v1/user":
        if (req.method() === "PUT") {
          estado.gravacoes++;
          if (estado.falhaNome) return json({ message: "detalhe-interno" }, 400);
          Object.assign(estado.atual.user_metadata, req.postDataJSON().data);
        }
        return json(estado.atual);
      case "/auth/v1/signup":
        estado.confirmacao = url.searchParams.get("redirect_to");
        if (cadastro) {
          estado.emailCadastrado = req.postDataJSON().email;
          return json(cadastro.senha);
        }
        return json(ana);
      case "/auth/v1/logout":
        return estado.falhaLogout ? route.abort() : route.fulfill({ headers, status: 204 });
      default: return json({}, 404);
    }
  });
  return estado;
}

async function iniciar(page) {
  await botao(page).click();
  await expect(page).toHaveTitle("Provedor simulado");
}

async function sair(page) {
  const menu = page.getByRole("button", { name: "Abrir menu" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(botao(page)).toBeEnabled();
}

function cadastroSimulado(confirmado) {
  const id = confirmado ? "00000000-0000-4000-8000-00000000000c" : "00000000-0000-4000-8000-00000000000d";
  const email = confirmado ? "confirmada@example.test" : "pendente@example.test";
  const data = "2026-01-01T12:00:00Z";
  const senha = {
    ...conta(id, { nome: "Nome personalizado" }), email,
    email_confirmed_at: confirmado ? data : null,
    app_metadata: { provider: "email", providers: ["email"] },
  };
  const google = {
    ...senha, email_confirmed_at: data,
    app_metadata: { provider: confirmado ? "email" : "google", providers: confirmado ? ["email", "google"] : ["google"] },
    user_metadata: { ...(confirmado && senha.user_metadata), full_name: "Nome Google" },
  };
  const propriedades = confirmado
    ? [{ id: 17, usuario_id: id, nome: "Fazenda Teste C", cidade: "Cidade Teste", estado: "MG", area: 33 }]
    : [];
  return { id, email, confirmado, senha, google, propriedades };
}

async function entrarPorSenha(page, email) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Senha", { exact: true }).fill("senha-ficticia");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

async function idDaSessao(page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key))?.user?.id ?? null, sessao);
}

test("vinculação simulada de email confirmado mantém nome e propriedade entre senha, Google e senha", async ({ page }) => {
  const cadastro = cadastroSimulado(true);
  const estado = await simular(page, cadastro);
  for (const metodo of ["senha", "google", "senha"]) {
    await page.goto("/minha-conta");
    if (metodo === "google") {
      await iniciar(page);
      await page.goto("/auth/callback?code=valido");
    } else {
      await entrarPorSenha(page, cadastro.email);
    }
    await expect(page.locator(".account-heading h2")).toHaveText("Nome personalizado");
    await expect(page.locator("dd").last()).toHaveText("Usuário");
    expect(await idDaSessao(page)).toBe(cadastro.id);
    const antes = estado.leituras.length;
    await page.goto("/propriedades");
    const cartao = page.locator(".property-card");
    await expect(cartao).toHaveCount(1);
    await expect(cartao.locator("h3")).toHaveText("Fazenda Teste C");
    await expect(cartao).toContainText("Área: 33 ha");
    expect(estado.leituras.length).toBeGreaterThan(antes);
    expect(estado.leituras.at(-1)).toBe(cadastro.id);
    await sair(page);
    expect(await idDaSessao(page)).toBeNull();
  }
  expect(estado.trocas).toBe(1);
  expect(estado.gravacoes).toBe(0);
});

test("vinculação simulada de cadastro pendente só abre a conta com OAuth válido e sem a senha anterior", async ({ page }) => {
  const cadastro = cadastroSimulado(false);
  const estado = await simular(page, cadastro);
  await page.goto("/cadastro");
  await page.locator("#cadastro-nome").fill(cadastro.senha.user_metadata.nome);
  await page.locator("#cadastro-email").fill(cadastro.email);
  await page.locator("#cadastro-senha").fill("senha-ficticia");
  await page.locator("#cadastro-confirmar-senha").fill("senha-ficticia");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByRole("status")).toContainText("Confira seu email");
  expect(estado.emailCadastrado).toBe(cadastro.email);
  expect(await idDaSessao(page)).toBeNull();
  await entrarPorSenha(page, cadastro.email);
  await expect(page.getByRole("alert")).toContainText("Confirme seu email antes de entrar");
  await page.goto("/minha-conta");
  await iniciar(page);
  await page.goto("/auth/callback?code=expirado");
  await expect(page.getByRole("alert")).toContainText("expirou");
  expect(await idDaSessao(page)).toBeNull();
  await page.goto("/minha-conta");
  await iniciar(page);
  await page.goto("/auth/callback?code=valido");
  await expect(page.locator(".account-heading h2")).toHaveText("Nome Google");
  await expect(page.locator("dd").last()).toHaveText("Usuário");
  expect(await idDaSessao(page)).toBe(cadastro.id);
  await expect.poll(() => cadastro.google.user_metadata.nome).toBe("Nome Google");
  await sair(page);
  await entrarPorSenha(page, cadastro.email);
  await expect(page.getByRole("alert")).toContainText("Email ou senha inválidos");
  await page.goto("/minha-conta");
  await expect(botao(page)).toBeEnabled();
  expect(await idDaSessao(page)).toBeNull();
});

test("PKCE no cadastro restaura destino, nome e sessão, renova, sai e troca a conta", async ({ page, baseURL }) => {
  const estado = await simular(page);
  await page.goto("/minha-conta?aba=dados#nome");
  await page.getByRole("link", { name: "Criar conta" }).click();
  await iniciar(page);
  const params = estado.parametros;
  expect(params.get("provider")).toBe("google");
  expect(params.get("redirect_to")).toBe(baseURL + "/auth/callback");
  expect(params.get("scopes")).toBe("openid email profile");
  expect(params.get("code_challenge_method").toLowerCase()).toBe("s256");
  expect(params.get("code_challenge")).toBeTruthy();
  await page.goto("/auth/callback?code=valido");
  await expect(page).toHaveURL(baseURL + "/minha-conta?aba=dados#nome");
  await expect(page.locator(".account-heading h2")).toHaveText("Ana Google");
  await expect(page.locator("dd").last()).toHaveText("Usuário");
  expect(await page.evaluate((key) => sessionStorage.getItem(key), destino)).toBeNull();
  await expect.poll(() => estado.ana.user_metadata.nome).toBe("Ana Google");
  await page.reload();
  await expect(page.locator(".account-heading h2")).toHaveText("Ana Google");
  expect(estado.trocas).toBe(1);
  expect(estado.gravacoes).toBe(1);
  await page.evaluate((key) => {
    const dados = JSON.parse(localStorage.getItem(key));
    dados.expires_at = 1;
    localStorage.setItem(key, JSON.stringify(dados));
  }, sessao);
  await page.goto("/propriedades");
  await expect.poll(() => estado.renovacoes).toBe(1);
  await expect.poll(() => estado.autorizacao).toBe("Bearer " + estado.token.access_token);
  await sair(page);
  await page.reload();
  await expect(botao(page)).toBeEnabled();
  await page.goto("/minha-conta");
  await page.getByLabel("Email", { exact: true }).fill(estado.bia.email);
  await page.getByLabel("Senha", { exact: true }).fill("senha-ficticia");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator(".account-heading h2")).toHaveText("Nome escolhido");
  expect(estado.gravacoes).toBe(1);
});

test("retorno adulterado cai na raiz e falhas de nome e logout não restauram a conta", async ({ page, baseURL }) => {
  const estado = await simular(page);
  estado.falhaNome = estado.falhaLogout = true;
  await page.goto("/login");
  await page.evaluate((key) => sessionStorage.setItem(key, JSON.stringify({ inicio: Date.now(), destino: "//fora.test" })), destino);
  await page.evaluate((key) => localStorage.setItem(key + "-code-verifier", JSON.stringify("fixture")), sessao);
  await page.goto("/auth/callback?code=valido");
  await expect(page).toHaveURL(baseURL + "/");
  await expect.poll(() => estado.gravacoes).toBe(1);
  await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
  await sair(page);
  await page.reload();
  await expect(botao(page)).toBeEnabled();
  expect(estado.gravacoes).toBe(1);
});

test("cancelamento, falha, código reutilizado ou sem verificador não aceitam sessão anterior", async ({ page, baseURL }) => {
  const estado = await simular(page);
  await page.goto("/login");
  await expect(botao(page)).toBeEnabled();
  await page.evaluate(([key, antiga]) => localStorage.setItem(key, JSON.stringify(antiga)), [sessao, credencial(estado.bia)]);
  for (const [parametros, verificador, mensagem] of [
    ["#error=access_denied&error_description=detalhe-interno", false, /cancelado/],
    ["?error=server_error", false, /indisponível/],
    ["?code=expirado", true, /expirou/],
    ["?code=expirado", false, /expirou/],
    ["?code=rede", true, /conexão/],
    ["", false, /expirou/],
  ]) {
    await page.evaluate(([key, retorno, preparar]) => {
      sessionStorage.setItem(retorno, JSON.stringify({ inicio: Date.now(), destino: "/usuarios" }));
      if (preparar) localStorage.setItem(key + "-code-verifier", JSON.stringify("fixture"));
    }, [sessao, destino, verificador]);
    await page.goto("/auth/callback" + parametros);
    await expect(page.getByRole("alert")).toContainText(mensagem);
    await expect(page.getByRole("link", { name: "Continuar com a sessão atual" })).toBeVisible();
    await expect(page).toHaveURL(baseURL + "/auth/callback");
    await expect(page.locator("body")).not.toContainText("detalhe-interno");
    expect(await page.evaluate((key) => sessionStorage.getItem(key), destino)).toBeNull();
  }
  await page.reload();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(estado.trocas).toBe(2);
  await page.getByRole("button", { name: "Sair e tentar novamente" }).click();
  await expect(botao(page)).toBeEnabled();
});

test("provedor desativado, rede, duplo clique e volta pelo histórico", async ({ page }) => {
  const estado = await simular(page);
  estado.ativo = false;
  const trava = Promise.withResolvers();
  estado.espera = trava.promise;
  await page.goto("/login");
  await expect(botao(page)).toBeEnabled();
  await botao(page).evaluate((el) => { el.click(); el.click(); });
  try {
    await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeDisabled();
    await expect(page.locator(".google-auth-button")).toHaveAttribute("aria-busy", "true");
  } finally { trava.resolve(); }
  await expect(page.getByRole("alert")).toContainText("indisponível");
  expect(estado.inicios).toBe(1);
  estado.offline = true;
  await botao(page).click();
  await expect(page.getByRole("alert")).toContainText("conexão");
  estado.offline = false;
  estado.ativo = true;
  await iniciar(page);
  await page.goBack();
  await expect(botao(page)).toBeEnabled();
  expect(await page.evaluate((key) => sessionStorage.getItem(key), destino)).toBeNull();
  await iniciar(page);
  await page.goto("/auth/callback?error=access_denied");
  await page.getByRole("link", { name: "Voltar ao login" }).click();
  await expect(botao(page)).toBeEnabled();
});

test("temas, teclado e cadastro por senha com confirmação por email", async ({ page, baseURL }, info) => {
  const estado = await simular(page);
  for (const tema of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: tema });
    for (const rota of ["login", "cadastro"]) {
      await page.goto("/" + rota);
      await expect(botao(page)).toBeEnabled();
      await expect(page.locator("html")).toHaveAttribute("data-theme", tema);
      await expect.poll(() => botao(page).locator("img").evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      await botao(page).focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(botao(page)).toBeFocused();
      await expect(botao(page)).toHaveCSS("outline-style", "solid");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath(rota + "-" + tema + ".png"), fullPage: true });
    }
  }
  estado.ativo = false;
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("indisponível");
  await page.locator("#cadastro-nome").fill("Ana");
  await page.locator("#cadastro-email").fill(estado.ana.email);
  await page.locator("#cadastro-senha").fill("senha-ficticia");
  await page.locator("#cadastro-confirmar-senha").fill("senha-ficticia");
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByRole("status")).toContainText("Confira seu email");
  expect(estado.confirmacao).toBe(baseURL + "/login");
  await page.goto("/login?code=valido");
  await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
  expect(estado.trocas).toBe(1);
});

test("inícios simultâneos em abas diferentes permitem reiniciar o fluxo", async ({ page, context }) => {
  const estado = await simular(page);
  await page.goto("/minha-conta");
  await iniciar(page);
  const outra = await context.newPage();
  await simular(outra);
  await outra.goto("/login");
  await iniciar(outra);
  await page.goto("/auth/callback?code=valido");
  await expect(page.getByRole("alert")).toContainText("expirou");
  expect(estado.trocas).toBe(1);
  await outra.close();
  await page.getByRole("link", { name: "Voltar ao login" }).click();
  await iniciar(page);
  await page.goto("/auth/callback?code=valido");
  await expect(page.getByRole("heading", { name: /Visão geral/ })).toBeVisible();
  expect(estado.trocas).toBe(2);
});
