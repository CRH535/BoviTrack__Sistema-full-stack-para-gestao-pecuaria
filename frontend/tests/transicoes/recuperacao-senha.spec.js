import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";

const origem = "https://auth.bovitrack.test";
const sessaoPrincipal = "bovitrack-supabase-auth.bovitrack.test";
const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
  "access-control-allow-headers": "*",
};
const usuario = {
  id: "ana", email: "ana@example.test", role: "authenticated",
  app_metadata: { provider: "email" }, user_metadata: { nome: "Ana" },
};
const sessao = {
  user: usuario, access_token: "acesso-recuperacao", refresh_token: "renovacao-recuperacao",
  token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
};

async function simular(page) {
  const estado = { pedidos: 0, trocas: 0, gravacoes: 0, saidas: 0, senha: "Anterior-123" };
  await page.route("**/*", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === "http://127.0.0.1:5176") return route.continue();
    if (url.origin !== origem) return route.abort();
    if (req.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const json = (body, status = 200) => route.fulfill({ headers, json: body, status });
    const falha = (error_code, status = 400) => json({ error_code, msg: "detalhe-interno" }, status);
    switch (url.pathname) {
      case "/auth/v1/recover": {
        estado.pedidos++;
        estado.retorno = url.searchParams.get("redirect_to");
        estado.pedido = req.postDataJSON();
        if (estado.espera) await estado.espera;
        if (estado.offline) return route.abort();
        if (estado.limite) return falha("over_email_send_rate_limit", 429);
        if (estado.pedido.email !== usuario.email) return falha("user_not_found");
        return json({});
      }
      case "/auth/v1/token": {
        const dados = req.postDataJSON();
        if (url.searchParams.get("grant_type") === "password") {
          if (dados.password !== estado.senha) return falha("invalid_credentials");
          return json({ ...sessao, access_token: "acesso-login", refresh_token: "renovacao-login" });
        }
        estado.trocas++;
        if (url.searchParams.get("grant_type") !== "pkce" || estado.usado || dados.auth_code !== "valido" ||
            createHash("sha256").update(dados.code_verifier).digest("base64url") !== estado.pedido?.code_challenge) {
          return falha("flow_state_expired");
        }
        estado.usado = true;
        return json(sessao);
      }
      case "/auth/v1/user":
        if (req.method() !== "PUT") return json(usuario);
        estado.gravacoes++;
        estado.autorizacao = req.headers().authorization;
        if (estado.fraca) return falha("weak_password", 422);
        if (estado.expirada) return falha("session_not_found", 403);
        estado.senha = req.postDataJSON().password;
        return json(usuario);
      case "/auth/v1/logout":
        estado.saidas++;
        estado.escopo = url.searchParams.get("scope");
        return estado.falhaSaida ? falha("unexpected_failure", 500) : json({});
      default: return route.abort();
    }
  });
  return estado;
}

const abrirLogin = (page) => page.getByRole("link", { name: "Voltar ao login" });
const enviar = (page) => page.getByRole("button", { name: "Enviar link de recuperação" });
const salvar = (page) => page.getByRole("button", { name: "Redefinir senha" });
const senha = (page) => page.getByLabel("Nova senha", { exact: true });
const confirmar = (page) => page.getByLabel("Confirmar nova senha", { exact: true });
const nova = "Frase-nova-123456";

async function solicitar(page) {
  await page.goto("/login");
  await page.getByRole("link", { name: "Esqueceu sua senha?" }).click();
  await page.getByLabel("E-mail", { exact: true }).fill("Ana@example.test");
  await enviar(page).click();
  await expect(page.getByRole("status")).toContainText("Se houver uma conta");
}

async function abrir(page) {
  await solicitar(page);
  await page.goto("/redefinir-senha?code=valido");
  await expect(senha(page)).toBeVisible();
}

test("pedido neutro, correção do e-mail, reenvio, falha de rede e limite", async ({ page, baseURL }) => {
  const estado = await simular(page);
  await page.clock.install();
  await page.goto("/recuperar-senha");
  const email = page.getByLabel("E-mail", { exact: true });
  await email.fill("invalido");
  await enviar(page).click();
  expect(estado.pedidos).toBe(0);
  await email.fill("outra@example.test");
  await enviar(page).click();
  const mensagem = page.getByRole("status");
  await expect(mensagem).toContainText("Se houver uma conta");
  const texto = await mensagem.textContent();
  await expect(page.getByRole("button", { name: /Reenviar em/ })).toBeDisabled();
  await page.getByRole("button", { name: "Corrigir e-mail" }).click();
  await expect(email).toHaveValue("outra@example.test");
  await email.fill("Ana@example.test");
  estado.offline = true;
  await enviar(page).click();
  await expect(page.getByRole("alert")).toContainText("conexão");
  estado.offline = false;
  const trava = Promise.withResolvers();
  estado.espera = trava.promise;
  await enviar(page).dblclick({ force: true });
  try {
    await expect(page.getByRole("button", { name: "Enviando..." })).toBeDisabled();
  } finally { trava.resolve(); }
  await expect(mensagem).toHaveText(texto);
  expect(estado.pedidos).toBe(3);
  expect(estado.retorno).toBe(baseURL + "/redefinir-senha");
  expect(estado.pedido.email).toBe(usuario.email);
  expect(estado.pedido.code_challenge_method).toBe("s256");
  await page.clock.fastForward(61000);
  estado.limite = true;
  await page.getByRole("button", { name: "Reenviar link" }).click();
  await expect(page.getByRole("button", { name: /Reenviar em/ })).toBeDisabled();
  await expect(mensagem).toHaveText(texto);
  await expect(page.locator("body")).not.toContainText("detalhe-interno");
});

test("recuperação isolada, senha divergente, senha fraca, sucesso e novo login", async ({ page, baseURL }) => {
  const estado = await simular(page);
  await abrir(page);
  await expect(page).toHaveURL(baseURL + "/redefinir-senha");
  expect(estado.trocas).toBe(1);
  const armazenamento = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  expect(armazenamento).not.toContain("acesso-recuperacao");
  expect(armazenamento).not.toContain("renovacao-recuperacao");
  await expect(senha(page)).toHaveAttribute("autocomplete", "new-password");
  await senha(page).fill(nova);
  await expect(page.getByText("Forte")).toBeVisible();
  await page.getByRole("button", { name: "Mostrar nova senha" }).click();
  await expect(senha(page)).toBeFocused();
  await expect(confirmar(page)).toHaveAttribute("type", "password");
  await confirmar(page).fill("diferente");
  await salvar(page).click();
  await expect(page.getByRole("alert")).toContainText("não coincidem");
  expect(estado.gravacoes).toBe(0);
  await confirmar(page).fill(nova);
  estado.fraca = true;
  await salvar(page).click();
  await expect(page.getByRole("alert")).toContainText("mais forte");
  estado.fraca = false;
  await salvar(page).click();
  await expect(page.getByRole("heading", { name: /alterada com sucesso/ })).toBeVisible();
  expect(estado.autorizacao).toBe("Bearer " + sessao.access_token);
  expect(estado.saidas).toBe(1);
  expect(estado.escopo).toBe("local");
  expect(await page.evaluate((key) => localStorage.getItem(key), sessaoPrincipal)).toBeNull();
  await page.goto("/redefinir-senha?code=valido");
  await expect(page.getByRole("alert")).toBeVisible();
  expect(estado.trocas).toBe(1);
  await abrirLogin(page).click();
  await page.getByLabel("Email", { exact: true }).fill(usuario.email);
  const campo = page.getByLabel("Senha", { exact: true });
  await campo.fill("Anterior-123");
  await campo.press("Enter");
  await expect(page.getByRole("alert")).toContainText("inválidos");
  await campo.fill(nova);
  await campo.press("Enter");
  await expect(page).toHaveURL(baseURL + "/");
});

test("acesso direto, código inválido, expiração e sessão prévia não autorizam alteração", async ({ page, baseURL }) => {
  const estado = await simular(page);
  for (const sufixo of ["", "?code=valido", "#error=access_denied&error_description=detalhe-interno"]) {
    await page.goto("/redefinir-senha" + sufixo);
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(baseURL + "/redefinir-senha");
    await expect(senha(page)).toHaveCount(0);
  }
  expect(estado.trocas).toBe(0);
  await solicitar(page);
  await page.goto("/redefinir-senha?code=expirado");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("detalhe-interno");
  expect(estado.trocas).toBe(1);
  await page.evaluate(([key, valor]) => localStorage.setItem(key, JSON.stringify(valor)), [sessaoPrincipal, sessao]);
  await page.goto("/redefinir-senha?code=valido");
  await expect(page.getByRole("alert")).toContainText("Saia da sua conta");
  await expect(senha(page)).toHaveCount(0);
  expect(estado.trocas).toBe(1);
  expect(estado.gravacoes).toBe(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), sessaoPrincipal)).toBeTruthy();
});

test("sessão revogada durante a redefinição bloqueia o formulário", async ({ page }) => {
  const estado = await simular(page);
  await abrir(page);
  estado.expirada = true;
  await senha(page).fill(nova);
  await confirmar(page).fill(nova);
  await salvar(page).click();
  await expect(page.getByRole("heading", { name: "Link inválido ou expirado" })).toBeVisible();
  await expect(senha(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Solicitar novo link" }).click();
  await expect(enviar(page)).toBeVisible();
});

test("link aberto em outra aba preserva o verificador do Google e não inicia sessão no painel", async ({ page, context }) => {
  const pedido = await simular(page);
  await page.goto("/login");
  const chave = sessaoPrincipal + "-code-verifier";
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify("google-pendente")), chave);
  await solicitar(page);
  const outra = await context.newPage();
  const estado = await simular(outra);
  estado.pedido = pedido.pedido;
  await outra.goto("/redefinir-senha?code=valido");
  await expect(senha(outra)).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Se houver uma conta");
  expect(await outra.evaluate((key) => localStorage.getItem(key), chave)).toBe(JSON.stringify("google-pendente"));
  expect(await page.evaluate((key) => localStorage.getItem(key), sessaoPrincipal)).toBeNull();
  await abrirLogin(outra).click();
  await expect.poll(() => estado.saidas).toBe(1);
  await outra.close();
});

test("prazo local encerra o acesso temporário e impede a alteração", async ({ page }) => {
  const estado = await simular(page);
  await page.clock.install();
  await abrir(page);
  await page.clock.fastForward(601000);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect.poll(() => estado.saidas).toBe(1);
  expect(estado.gravacoes).toBe(0);
});

test("falha no encerramento é informada sem persistir a sessão", async ({ page }) => {
  const estado = await simular(page);
  estado.falhaSaida = true;
  await abrir(page);
  await senha(page).fill(nova);
  await confirmar(page).fill(nova);
  await salvar(page).click();
  await expect(page.getByRole("alert")).toContainText("encerramento");
  await abrirLogin(page).click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Acesse sua conta" })).toBeVisible();
  expect(estado.gravacoes).toBe(1);
});

test("telas de recuperação mantêm a marca e cabem na largura disponível", async ({ page }, info) => {
  await simular(page);
  async function capturar(nome) {
    await expect(page.locator(".login-panel .brand")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(nome + ".png"), fullPage: true, animations: "disabled", scale: "css" });
  }
  await page.goto("/recuperar-senha");
  await enviar(page).waitFor();
  await capturar("pedido");
  await page.getByLabel("E-mail", { exact: true }).fill(usuario.email);
  await enviar(page).click();
  await expect(page.getByRole("status")).toBeVisible();
  await capturar("enviado");
  await page.goto("/redefinir-senha?code=valido");
  await senha(page).waitFor();
  await capturar("senha");
  await senha(page).fill(nova);
  await confirmar(page).fill(nova);
  await salvar(page).click();
  await expect(page.getByRole("status")).toBeVisible();
  await capturar("sucesso");
  await page.reload();
  await expect(page.getByRole("alert")).toBeVisible();
  await capturar("invalido");
});
