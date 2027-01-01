// Exercita o Express e o navegador com PostgreSQL descartável e Auth simulado.
const assert = require("node:assert/strict");
const { createHash, createHmac, randomBytes, randomUUID } = require("node:crypto");
const { readFileSync, mkdirSync } = require("node:fs");
const { createServer } = require("node:http");
const { once } = require("node:events");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { Client } = require("../backend/node_modules/pg");
const { createClient } = require("../backend/node_modules/@supabase/supabase-js");
const { chromium, expect } = require("../frontend/node_modules/@playwright/test");
const casosBackend = require("./casos-backend-isolado.cjs");

const indiceCaso = process.argv.indexOf("--caso-backend");
const casoBackend = indiceCaso < 0 ? null : process.argv[indiceCaso + 1];
if (indiceCaso >= 0 && !Object.hasOwn(casosBackend, casoBackend)) {
  throw new Error("Caso de backend inválido");
}

const root = path.resolve(__dirname, "..");
const backend = path.join(root, "backend");
const frontend = path.join(root, "frontend");
const adminUrl = new URL(process.env.BOVITRACK_TEST_POSTGRES_URL || "postgresql://postgres@127.0.0.1:55432/postgres");
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(adminUrl.hostname) &&
  adminUrl.username === "postgres" && adminUrl.pathname === "/postgres" &&
  ["postgresql:", "postgres:"].includes(adminUrl.protocol) && !adminUrl.search && !adminUrl.hash,
"Informe o PostgreSQL de testes em loopback, com usuário postgres");

const sufixo = randomBytes(8).toString("hex");
const capturas = path.join(root, "outputs", "auth-local-" + sufixo);
mkdirSync(capturas, { recursive: true });
const banco = `bovitrack_supabase_test_${sufixo}`;
const login = `bovitrack_supabase_fixture_${sufixo}`;
const senha = randomBytes(32).toString("hex");
const fixtureUrl = new URL(adminUrl);
fixtureUrl.pathname = `/${banco}`;
const runtimeUrl = new URL(fixtureUrl);
runtimeUrl.username = login;
runtimeUrl.password = senha;
const chave = "sb_publishable_fixture_isolada";
const chaveAdmin = "sb_secret_fixture_isolada";
const senhaConta = "FixtureLocal123!";
const criarServidor = async (handler) => {
  const server = createServer(handler).listen(0, "127.0.0.1");
  await once(server, "listening");
  return server;
};
const origem = (server) => `http://127.0.0.1:${server.address().port}`;
const fechar = (server) => server && new Promise((resolve) => server.close(resolve));
const base64 = (dados) => Buffer.from(JSON.stringify(dados)).toString("base64url");

const schemaAuth = `
  DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  END $$;
  CREATE SCHEMA auth;
  REVOKE ALL ON SCHEMA auth FROM PUBLIC;
  CREATE TABLE auth.users (
    id uuid PRIMARY KEY, email varchar(255), raw_user_meta_data jsonb, raw_app_meta_data jsonb,
    banned_until timestamptz, created_at timestamptz DEFAULT now(), deleted_at timestamptz,
    is_anonymous boolean DEFAULT false
  );
  CREATE TABLE auth.sessions (
    id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, not_after timestamptz
  );
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
`;

async function criarConta(fixture, nome, admin = false, email = `${nome.toLowerCase()}@example.test`) {
  const usuario = {
    id: randomUUID(), email, created_at: new Date().toISOString(),
    user_metadata: { nome, ...(!admin && { bovitrack_perfil: "admin" }) },
    app_metadata: { provider: "google", ...(admin && { bovitrack_perfil: "admin" }) },
  };
  const sessao = randomUUID();
  const agora = Math.floor(Date.now() / 1000);
  const token = `${base64({ alg: "HS256" })}.${base64({
    sub: usuario.id, session_id: sessao, exp: agora + 3600, amr: [{ method: "password", timestamp: agora }],
  })}.fixture`;
  await fixture.query("INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data) VALUES ($1,$2,$3,$4)",
    [usuario.id, usuario.email, usuario.user_metadata, usuario.app_metadata]);
  await fixture.query("INSERT INTO auth.sessions(id,user_id) VALUES ($1,$2)", [sessao, usuario.id]);
  return { usuario, token, tokens: new Set([token]) };
}

function renovarLogin(conta, idade = 0, metodo = "password", sessao) {
  const payload = JSON.parse(Buffer.from(conta.token.split(".")[1], "base64url"));
  if (sessao) payload.session_id = sessao;
  payload.app_metadata = { ...conta.usuario.app_metadata, providers: ["email", "google"] };
  payload.amr = [{ method: metodo, timestamp: Math.floor(Date.now() / 1000) - idade }];
  payload.iat = Math.floor(Date.now() / 1000);
  conta.token = `${base64({ alg: "HS256" })}.${base64(payload)}.fixture`;
  conta.tokens.add(conta.token);
}

const idDaSessao = (token) => JSON.parse(Buffer.from(token.split(".")[1], "base64url")).session_id;

async function iniciarSessao(fixture, conta, metodo) {
  const sessao = randomUUID();
  await fixture.query("INSERT INTO auth.sessions(id,user_id) VALUES ($1,$2)", [sessao, conta.usuario.id]);
  renovarLogin(conta, 0, metodo, sessao);
}

function simularAuth(contas, fixture, estado) {
  return async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] || "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    res.setHeader("Access-Control-Expose-Headers", "X-Supabase-Api-Version");
    res.setHeader("X-Supabase-Api-Version", "2024-01-01");
    res.setHeader("Content-Type", "application/json");
    const responder = (status, dados) => { res.writeHead(status); res.end(JSON.stringify(dados)); };
    if (req.method === "OPTIONS") return responder(204);
    if (req.url.startsWith("/auth/v1/authorize?")) {
      const params = new URL(req.url, process.env.FRONTEND_URL).searchParams;
      const callback = process.env.FRONTEND_URL + "/auth/callback";
      if (params.get("provider") !== "google" || params.get("redirect_to") !== callback ||
          params.get("code_challenge_method") !== "s256") return responder(400, {});
      estado.desafio = params.get("code_challenge");
      estado.codigo = randomUUID();
      res.writeHead(302, { Location: callback + "?code=" + estado.codigo });
      return res.end();
    }
    if (req.url.startsWith("/auth/v1/admin/")) {
      if (req.headers.apikey !== chaveAdmin || estado.indisponivel) return responder(estado.status || 503, { message: "Fixture unavailable" });
      if (estado.malformado) return responder(200, { user: {} });
      const partes = [];
      for await (const parte of req) partes.push(parte);
      const body = partes.length ? JSON.parse(Buffer.concat(partes)) : {};
      const id = req.url.split("/").at(-1);
      let alvo = contas.find((item) => item.usuario.id === id);
      if (req.method === "POST") {
        if (contas.some((item) => item.usuario.email === body.email)) return responder(422, { code: "email_exists" });
        alvo = await criarConta(fixture, `Nova${contas.length}`);
        await fixture.query("DELETE FROM auth.sessions WHERE user_id=$1", [alvo.usuario.id]);
        contas.push(alvo);
      }
      if (!alvo) return responder(404, { code: "user_not_found" });
      if (body.email && contas.some((item) => item !== alvo && item.usuario.email === body.email)) return responder(422, { code: "email_exists" });
      Object.assign(alvo.usuario, body.email && { email: body.email }, body.user_metadata && { user_metadata: body.user_metadata });
      if (body.ban_duration) alvo.usuario.banned_until = body.ban_duration === "none" ? null : "2099-01-01T00:00:00Z";
      await fixture.query("UPDATE auth.users SET email=$2, raw_user_meta_data=$3, banned_until=$4 WHERE id=$1", [alvo.usuario.id, alvo.usuario.email, alvo.usuario.user_metadata, alvo.usuario.banned_until || null]);
      return responder(200, { user: alvo.usuario });
    }
    if (req.headers.apikey !== chave) return responder(401, { code: "bad_jwt" });
    if (req.url === "/auth/v1/settings") return responder(200, { external: { google: true } });
    if (req.url === "/auth/v1/token?grant_type=pkce") {
      const partes = [];
      for await (const parte of req) partes.push(parte);
      const { auth_code, code_verifier } = JSON.parse(Buffer.concat(partes));
      if (!estado.codigo || auth_code !== estado.codigo ||
          createHash("sha256").update(code_verifier || "").digest("base64url") !== estado.desafio) return responder(400, {});
      estado.codigo = null;
      const operador = contas.find(({ usuario }) => usuario.app_metadata.bovitrack_perfil === "admin");
      await iniciarSessao(fixture, operador, "oauth");
      return responder(200, {
        access_token: operador.token, refresh_token: "fixture-refresh", token_type: "bearer",
        expires_in: 3600, user: operador.usuario,
      });
    }
    const bearer = req.headers.authorization?.replace(/^Bearer /, "");
    const conta = contas.find(({ tokens }) => tokens.has(bearer));
    if (req.url.split("?")[0] === "/auth/v1/user") {
      if (estado.falhaGetUser) return responder(503, { message: "Fixture unavailable" });
      if (conta && (await fixture.query("SELECT 1 FROM auth.users WHERE id=$1", [conta.usuario.id])).rowCount) {
        if (req.method === "PUT" && estado.cadastroPendente) {
          const partes = [];
          for await (const parte of req) partes.push(parte);
          const { data, email } = JSON.parse(Buffer.concat(partes));
          if (data) {
            conta.usuario.user_metadata = { ...conta.usuario.user_metadata, ...data };
            await fixture.query("UPDATE auth.users SET raw_user_meta_data=$2 WHERE id=$1",
              [conta.usuario.id, conta.usuario.user_metadata]);
          }
          // A resposta do provedor conserva o endereço atual enquanto a troca é pendente.
          return responder(200, { ...conta.usuario, ...(email && { new_email: email }) });
        }
        return responder(200, conta.usuario);
      }
      return responder(401, { code: "bad_jwt", message: "Invalid token" });
    }
    if (req.method === "POST" && req.url === "/auth/v1/logout?scope=local") {
      if (!conta) return responder(401, { code: "bad_jwt" });
      await fixture.query("DELETE FROM auth.sessions WHERE id=$1 AND user_id=$2", [idDaSessao(bearer), conta.usuario.id]);
      return responder(204);
    }
    if (req.method === "POST" && req.url.startsWith("/auth/v1/signup") && estado.cadastroPendente) {
      const partes = [];
      for await (const parte of req) partes.push(parte);
      const { email, data } = JSON.parse(Buffer.concat(partes));
      const cadastro = await criarConta(fixture, data.nome, false, email);
      await fixture.query("DELETE FROM auth.sessions WHERE user_id=$1", [cadastro.usuario.id]);
      cadastro.tokens.clear();
      cadastro.pendente = true;
      contas.push(cadastro);
      return responder(200, cadastro.usuario);
    }
    if (req.url === "/auth/v1/token?grant_type=password") {
      const partes = [];
      for await (const parte of req) partes.push(parte);
      const { email, password } = JSON.parse(Buffer.concat(partes));
      const escolhida = contas.find(({ usuario }) => usuario.email === email);
      const existe = escolhida && (await fixture.query("SELECT 1 FROM auth.users WHERE id=$1", [escolhida.usuario.id])).rowCount;
      if (existe && password === senhaConta) {
        if (escolhida.pendente) return responder(400, { code: "email_not_confirmed", message: "Email not confirmed" });
        if (escolhida.usuario.banned_until) return responder(403, { code: "user_banned", message: "User is banned" });
        await iniciarSessao(fixture, escolhida, "password");
        return responder(200, {
        access_token: escolhida.token, refresh_token: "fixture-refresh", token_type: "bearer",
        expires_in: 3600, user: escolhida.usuario,
        });
      }
      return responder(400, { code: "invalid_credentials", message: "Invalid credentials" });
    }
    return responder(404, { code: "unknown_fixture_route" });
  };
}

async function testarNoNavegador(vite, api, conta) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, reducedMotion: "reduce" });
    await page.goto(`${origem(vite.httpServer)}/login`);
    await page.getByLabel("Email", { exact: true }).fill(conta.usuario.email);
    await page.getByLabel("Senha", { exact: true }).fill(senhaConta);
    const dashboard = page.waitForResponse((r) => r.url() === `${origem(api)}/dashboard` && r.status() === 200);
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await dashboard;
    const tutorial = page.getByRole("button", { name: "Agora não", exact: true });
    await tutorial.click({ timeout: 3000 }).catch((erro) => { if (erro.name !== "TimeoutError") throw erro; });
    await page.goto(`${origem(vite.httpServer)}/propriedades`);
    await page.getByText("Cadastrar propriedade", { exact: true }).click();
    const nome = "Fazenda pelo navegador";
    await page.getByLabel("Nome", { exact: true }).fill(nome);
    await page.getByLabel("Cidade", { exact: true }).fill("Campinas");
    await page.getByLabel("Estado", { exact: true }).fill("SP");
    await page.getByLabel("Área (ha)", { exact: true }).fill("25");
    const criada = page.waitForResponse((r) => r.url() === `${origem(api)}/propriedades` &&
      r.request().method() === "POST" && r.status() === 201);
    await page.getByRole("button", { name: "Cadastrar", exact: true }).click();
    await criada;
    await page.reload();
    await page.getByText(nome, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Sair", exact: true }).click();
    await page.waitForURL("**/login");
  } finally { await browser.close(); }
}

async function testarAdministracaoNoNavegador(vite, api, fixture, operador, alvo) {
  const browser = await chromium.launch();
  const outroAcesso = operador.token;
  const sessaoDeOutroAcesso = idDaSessao(outroAcesso);
  const sessoesDoOperador = async () => new Set((await fixture.query(
    "SELECT id FROM auth.sessions WHERE user_id=$1", [operador.usuario.id],
  )).rows.map(({ id }) => id));
  try {
    for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
      const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
      const erros = [];
      page.on("pageerror", (erro) => erros.push(erro.message));
      await page.addInitScript((id) => localStorage.setItem("bovitrack_preferences", JSON.stringify({ tutorialByUser: { [id]: { status: "skipped", step: 0 } } })), operador.usuario.id);
      await page.goto(`${origem(vite.httpServer)}/usuarios`);
      await page.getByRole("button", { name: "Continuar com Google" }).click();
      const linha = page.getByRole("row").filter({ hasText: alvo.usuario.email });
      await expect(linha).toBeVisible();
      const sessaoGoogle = idDaSessao(operador.token);
      assert.notEqual(sessaoGoogle, sessaoDeOutroAcesso);
      let previaFalha = true, antiga = true, envioFalha = true, sessaoAntigaNoEnvio = true, exclusoes = 0;
      await page.route(`${origem(api)}/usuarios/${alvo.usuario.id}/exclusao-preview`, async (route) => {
        if (antiga) {
          antiga = false;
          // O primeiro desafio de senha deve vir do middleware real da API.
          return route.continue();
        }
        if (previaFalha) {
          previaFalha = false;
          return route.fulfill({ status: 503, json: { mensagem: "Prévia indisponível" } });
        }
        return route.continue();
      });
      await page.route(`${origem(api)}/usuarios/${alvo.usuario.id}`, async (route) => {
        if (route.request().method() !== "DELETE") return route.continue();
        exclusoes++;
        assert.deepEqual(route.request().postDataJSON(), { confirmacao: "EXCLUIR" });
        if (sessaoAntigaNoEnvio) {
          sessaoAntigaNoEnvio = false;
          return route.fulfill({ status: 403, json: { codigo: "REAUTENTICACAO_NECESSARIA", mensagem: "Entre novamente" } });
        }
        if (envioFalha) {
          envioFalha = false;
          return route.fulfill({ status: 503, json: { mensagem: "Envio indisponível. Tente novamente." } });
        }
        // Não excluímos esta fixture para reutilizar a mesma conta no celular.
        return route.fulfill({ status: 200, json: { mensagem: "Exclusão confirmada pela fixture" } });
      });
      await linha.getByRole("button", { name: "Excluir usuário", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Confirme seu login" })).toBeVisible();
      await page.screenshot({ path: path.join(capturas, `admin-login-${viewport.width}.png`), fullPage: true });
      await page.getByLabel("Senha da conta administrativa").fill("senha-incorreta");
      await page.getByRole("button", { name: "Entrar novamente", exact: true }).click();
      await expect(page.getByRole("alert")).toContainText("Confira sua senha");
      assert.ok((await sessoesDoOperador()).has(sessaoGoogle), "senha incorreta mantém a sessão Google");
      await page.getByLabel("Senha da conta administrativa").fill(senhaConta);
      await page.getByRole("button", { name: "Entrar novamente", exact: true }).click();
      await expect(page.getByRole("button", { name: "Retomar operação" })).toBeVisible();
      const sessaoPorSenha = idDaSessao(operador.token);
      assert.notEqual(sessaoPorSenha, sessaoGoogle);
      const aposSenha = await sessoesDoOperador();
      assert.ok(!aposSenha.has(sessaoGoogle), "somente a sessão Google substituída deve ser encerrada");
      assert.ok(aposSenha.has(sessaoPorSenha) && aposSenha.has(sessaoDeOutroAcesso));
      assert.equal(exclusoes, 0);
      await expect(page).toHaveURL(/\/usuarios$/);
      await page.getByRole("button", { name: "Retomar operação" }).click();
      const dialogo = page.getByRole("dialog");
      const confirmar = dialogo.getByRole("button", { name: "Excluir usuário e registros", exact: true });
      await expect(confirmar).toBeDisabled();
      await dialogo.getByRole("button", { name: "Tentar carregar prévia novamente" }).click();
      await expect(dialogo.getByText("Esta entidade não possui registros relacionados.")).toBeVisible();
      await dialogo.getByRole("textbox").fill("excluir");
      await expect(confirmar).toBeDisabled();
      await dialogo.getByRole("textbox").fill("EXCLUIR");
      await page.screenshot({ path: path.join(capturas, `admin-confirmacao-${viewport.width}.png`), fullPage: true });
      // Dois envios no mesmo instante devem produzir apenas um DELETE.
      await dialogo.locator("form").evaluate((form) => { form.requestSubmit(); form.requestSubmit(); });
      await expect(page.getByRole("heading", { name: "Confirme seu login" })).toBeVisible();
      assert.equal(exclusoes, 1);
      await page.getByLabel("Senha da conta administrativa").fill(senhaConta);
      await page.getByRole("button", { name: "Entrar novamente", exact: true }).click();
      await expect(page.getByRole("button", { name: "Retomar operação" })).toBeVisible();
      assert.equal(exclusoes, 1);
      await page.getByRole("button", { name: "Retomar operação" }).click();
      await expect(confirmar).toBeDisabled();
      await dialogo.getByRole("textbox").fill("EXCLUIR");
      await confirmar.click();
      await expect(dialogo.getByRole("alert")).toContainText("Envio indisponível");
      await expect(confirmar).toBeDisabled();
      await dialogo.getByRole("textbox").fill("EXCLUIR");
      await expect(confirmar).toBeEnabled();
      await confirmar.click();
      await expect(dialogo).toHaveCount(0);
      assert.equal(exclusoes, 3);
      assert.deepEqual(erros, []);
      await page.screenshot({ path: path.join(capturas, `admin-${viewport.width}.png`), fullPage: true });
      const sessaoAtual = idDaSessao(operador.token);
      if (viewport.width < 768) await page.getByRole("button", { name: "Abrir menu" }).click();
      const saiu = page.waitForResponse((resposta) => resposta.url().endsWith("/logout?scope=local") && resposta.status() === 204);
      await page.getByRole("button", { name: "Sair", exact: true }).click();
      await saiu;
      await page.waitForURL("**/login");
      await page.goto(`${origem(vite.httpServer)}/usuarios`);
      await page.waitForURL("**/login");
      const aposSair = await sessoesDoOperador();
      assert.ok(!aposSair.has(sessaoAtual) && !aposSair.has(sessaoGoogle));
      assert.ok(aposSair.has(sessaoDeOutroAcesso), "logout deve preservar o outro acesso do administrador");
      await page.close();
      console.log(`OK Playwright administração ${viewport.width}x${viewport.height}: senha, troca de sessão Google, sessão independente preservada e logout`);
    }
  } finally {
    operador.token = outroAcesso;
    await browser.close();
  }
}

async function main() {
  const admin = new Client({ connectionString: adminUrl.href });
  const fixture = new Client({ connectionString: fixtureUrl.href });
  let criouBanco = false, criouLogin = false, auth, api, pool, vite;
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${banco}"`);
    criouBanco = true;
    await fixture.connect();
    await fixture.query(schemaAuth);
    for (const arquivo of ["recriar-bovitrack-auth.sql", "conectar-api-auth.sql",
      "005_importacoes.sql", "006_eventos_importados.sql", "007_confirmacao_importacao.sql",
      "008_execucao_importacao.sql", "009_resumo_importacao.sql"]) {
      await fixture.query(readFileSync(path.join(backend, "database/supabase", arquivo), "utf8"));
    }
    const chavePlano = randomBytes(32);
    process.env.CONFIRMACAO_IMPORTACAO_CHAVE = chavePlano.toString("hex");
    await fixture.query("INSERT INTO bovitrack_app.chave_aceite_importacao(chave) VALUES ($1)",
      [createHmac("sha256", chavePlano).update("importacao-sql-v1").digest()]);
    await fixture.query(`CREATE ROLE "${login}" LOGIN NOINHERIT PASSWORD '${senha}'`);
    criouLogin = true;
    await fixture.query(`GRANT bovitrack_api TO "${login}" WITH SET TRUE, INHERIT FALSE`);
    const contas = casoBackend ? [] : [
      await criarConta(fixture, "Ana"), await criarConta(fixture, "Bia"), await criarConta(fixture, "Operador", true),
    ];
    const [ana, bia, operador] = contas;
    if (!casoBackend) for (const conta of [ana, bia]) renovarLogin(conta, 0, "oauth");
    const estadoAuth = { indisponivel: false };
    auth = await criarServidor(simularAuth(contas, fixture, estadoAuth));
    api = await criarServidor();
    Object.assign(process.env, {
      NODE_ENV: "test", SUPABASE_URL: origem(auth), SUPABASE_PUBLISHABLE_KEY: chave,
      CONFIRMACAO_EVENTO_CHAVE: randomBytes(32).toString("hex"),
      SUPABASE_SECRET_KEY: casoBackend ? chaveAdmin : "", DATABASE_URL: runtimeUrl.href,
      DB_SSL: "disable", DB_SSL_CA_BASE64: "", DB_SSL_CA_PATH: "",
      VITE_SUPABASE_URL: origem(auth), VITE_SUPABASE_PUBLISHABLE_KEY: chave, VITE_API_URL: origem(api),
    });
    if (!casoBackend) Object.assign(process.env, { EMAIL_VERIFICATION_REQUIRED: "false", VITE_GOOGLE_AUTH_ENABLED: "true" });
    const apenasImportacao = process.argv.includes("--importacao");
    const criacao = process.argv.includes("--criacao");
    const bloqueios = process.argv.includes("--bloqueios");
    const eventos = process.argv.includes("--eventos");
    const aceite = process.argv.includes("--aceite");
    const execucao = process.argv.includes("--execucao");
    const relatorio = process.argv.includes("--relatorio");
    const plano = process.argv.includes("--plano");
    const execucaoHttp = process.argv.includes("--execucao-http");
    const casoSemNavegador = casoBackend && casoBackend !== "email-verification";
    if (casoSemNavegador || apenasImportacao || criacao || bloqueios || eventos || aceite || execucao || relatorio || plano || execucaoHttp) {
      process.env.FRONTEND_URL = origem(api);
    } else {
      const { createServer: criarVite } = await import(pathToFileURL(path.join(frontend, "node_modules/vite/dist/node/index.js")));
      vite = await criarVite({ root: frontend, cacheDir: path.join(capturas, "vite-cache"),
        server: { host: "127.0.0.1", port: 0 } });
      await vite.listen();
      process.env.FRONTEND_URL = origem(vite.httpServer);
    }
    const { app, pool: conectado } = require(path.join(backend, "app"));
    pool = conectado;
    api.on("request", app);
    if (casoBackend) {
      const authUrl = origem(auth);
      const requisitar = async (rota, { metodo = "GET", token, corpo } = {}) => {
        const resposta = await fetch(origem(api) + rota, {
          method: metodo,
          headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
          body: JSON.stringify(corpo), signal: AbortSignal.timeout(10000),
        });
        return { status: resposta.status, dados: await resposta.json() };
      };
      const criarIdentidade = async (nome, { admin = false, email = `produtor-${randomUUID()}@example.test` } = {}) => {
        const conta = await criarConta(fixture, nome, admin, email);
        contas.push(conta);
        const login = async (password = senhaConta) => {
          const sdk = createClient(authUrl, chave, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          });
          const { data, error } = await sdk.auth.signInWithPassword({ email: conta.usuario.email, password });
          return error
            ? { status: error.status, dados: { codigo: error.code } }
            : { status: 200, dados: { token: data.session.access_token, usuario: data.user } };
        };
        const { status, dados } = await login();
        assert.equal(status, 200, "Login da identidade sintética");
        // Só sessões emitidas via SDK são usadas nos casos agregados.
        const sessaoInicial = [...conta.tokens][0];
        conta.tokens.delete(sessaoInicial);
        await fixture.query("DELETE FROM auth.sessions WHERE id=$1", [idDaSessao(sessaoInicial)]);
        return { ...dados, login };
      };
      assert.equal((await requisitar("/health/ready")).status, 200, "RLS ativo para a role da API");
      await assert.rejects(pool.query("SELECT id FROM public.propriedades"), { code: "42501" });
      const testar = require(path.join(backend, "tests", casosBackend[casoBackend]));
      const resultado = await testar({
        requisitar, criarIdentidade, fixture, authUrl, authPublicKey: chave, senhaConta,
        conectarFixture: async () => {
          const conexao = new Client({ connectionString: fixtureUrl.href });
          await conexao.connect();
          return conexao;
        },
        iniciarCadastroPendente: () => { estadoAuth.cadastroPendente = true; },
        confirmarCadastroLocal: (email) => {
          const conta = contas.find((item) => item.usuario.email === email);
          assert.ok(conta?.pendente, "Cadastro pendente no Auth local");
          conta.pendente = false;
        },
        alterarDisponibilidadeAuth: (disponivel) => { estadoAuth.falhaGetUser = !disponivel; },
        frontendUrl: process.env.FRONTEND_URL,
      });
      if (Number.isInteger(resultado?.verificacoes)) {
        console.log(`${casoBackend}: ${resultado.verificacoes} verificações nomeadas`);
      }
      return;
    }
    const chamar = async (conta, rota, status = 200, method = "GET", dados) => {
      const resposta = await fetch(`${origem(api)}${rota}`, {
        method, headers: { Authorization: `Bearer ${conta.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(dados), signal: AbortSignal.timeout(10000),
      });
      assert.equal(resposta.status, status, `${method} ${rota}`);
      return resposta.json();
    };
    const fazenda = (nome) => ({ nome, cidade: "Campinas", estado: "SP", area: 25 });
    const { propriedade } = await chamar(ana, "/propriedades", 201, "POST", fazenda("Produtor A"));
    const { propriedade: outra } = await chamar(bia, "/propriedades", 201, "POST", fazenda("Produtor B"));
    for (const [conta, sua, alheia] of [[ana, propriedade, outra], [bia, outra, propriedade]]) {
      const lista = await chamar(conta, "/propriedades");
      assert.deepEqual(lista.map((item) => item.id), [sua.id]);
      assert.equal(lista[0].usuario_id, conta.usuario.id);
      await chamar(conta, `/propriedades/${alheia.id}`, 404);
      await chamar(conta, `/propriedades/${alheia.id}`, 404, "PUT", fazenda("Alteração indevida"));
      await chamar(conta, "/usuarios", 403);
    }
    console.log("OK OAuth simulado: isolamento de leitura e escrita nos dois sentidos, sem elevação por user_metadata");
    // Dados completos das duas propriedades permitem provar a cascata e a
    // preservação do outro produtor, além da mera existência das contas.
    for (const conta of [ana, bia]) {
      const prop = (await fixture.query("SELECT id FROM propriedades WHERE usuario_id=$1", [conta.usuario.id])).rows[0].id;
      const animalId = (await fixture.query("INSERT INTO animais(nome,especie,sexo,propriedade_id) VALUES ('Fixture','Bovino','F',$1) RETURNING id", [prop])).rows[0].id;
      const lote = (await fixture.query("INSERT INTO lotes(nome,propriedade_id) VALUES ('Fixture',$1) RETURNING id", [prop])).rows[0].id;
      const vacina = (await fixture.query("INSERT INTO vacinas(nome,usuario_id) VALUES ('Fixture',$1) RETURNING id", [conta.usuario.id])).rows[0].id;
      await fixture.query("INSERT INTO animais_lotes VALUES ($1,$2)", [animalId, lote]);
      await fixture.query("INSERT INTO vacinacoes(animal_id,vacina_id,data_aplicacao) VALUES ($1,$2,'2026-01-01')", [animalId, vacina]);
      await fixture.query("INSERT INTO pesagens(animal_id,data_pesagem,peso_kg,tipo_pesagem,registrado_por) VALUES ($1,'2026-01-01',100,'ROTINA',$2)", [animalId, conta.usuario.id]);
      await fixture.query("INSERT INTO desmamas(animal_id,data_planejada,tipo_desmama,registrado_por) VALUES ($1,'2026-01-01','CONVENCIONAL',$2)", [animalId, conta.usuario.id]);
      await fixture.query("INSERT INTO producoes_leiteiras(animal_id,data,turno,quantidade_litros) VALUES ($1,'2026-01-01','manha',10)", [animalId]);
      for (const tabela of ["receitas", "despesas"]) await fixture.query(`INSERT INTO ${tabela}(descricao,categoria,valor,data,propriedade_id) VALUES ('Fixture','OUTROS',10,'2026-01-01',$1)`, [prop]);
    }
    const tabelas = ["propriedades", "animais", "lotes", "vacinas", "vacinacoes", "pesagens", "desmamas", "producoes_leiteiras", "receitas", "despesas", "animais_lotes"];
    const snapshot = async () => {
      const dados = {};
      for (const tabela of tabelas) dados[tabela] = (await fixture.query(`SELECT * FROM ${tabela} ORDER BY 1,2`)).rows;
      return dados;
    };
    if (execucaoHttp) {
      await require("../backend/tests/importacao-execucao-http-integration")({
        fixture, snapshot, chamar, ana, bia, operador, propriedade, outra, idDaSessao,
        iniciarSessao, login, pool, api: origem(api),
      });
      return;
    }
    if (process.argv.includes("--execucao-ui")) {
      await require("../frontend/tests/importacao-execucao-integrada.cjs")({
        fixture, snapshot, propriedade, ana, senhaConta, idDaSessao,
        capturas: process.env.BOVITRACK_CAPTURAS_PLANO ?? capturas,
        api: origem(api), site: origem(vite.httpServer),
      });
      return;
    }
    if (process.argv.includes("--arquivos-ui")) {
      await require("../frontend/tests/importacao-arquivos-integrada.cjs")({
        fixture, snapshot, propriedade, ana, senhaConta,
        capturas: process.env.BOVITRACK_CAPTURAS_PLANO ?? capturas,
        api: origem(api), site: origem(vite.httpServer),
      });
      return;
    }
    if (process.argv.includes("--ocr-ui")) {
      await require("../frontend/tests/importacao-ocr-integrada.cjs")({
        fixture, snapshot, propriedade, ana, senhaConta,
        capturas: process.env.BOVITRACK_CAPTURAS_PLANO ?? capturas,
        api: origem(api), site: origem(vite.httpServer),
      });
      return;
    }
    if (process.argv.includes("--plano-ui")) {
      await require("../frontend/tests/importacao-plano-integrada.cjs")({
        fixture, snapshot, propriedade, ana, senhaConta, capturas: process.env.BOVITRACK_CAPTURAS_PLANO ?? capturas,
        api: origem(api), site: origem(vite.httpServer),
      });
      return;
    }
    if (process.argv.includes("--importacao-ui")) {
      const testarPrevia = require("../frontend/tests/importacao-integrada.cjs");
      await testarPrevia({ fixture, snapshot, propriedade, ana, senhaConta, capturas, api: origem(api), site: origem(vite.httpServer) });
      return;
    }
    if (plano) {
      await require("../backend/tests/importacao-plano-integration")({
        fixture, snapshot, chamar, ana, bia, operador, propriedade, outra, idDaSessao,
        iniciarSessao, login, pool, api: origem(api),
      });
      return;
    }
    if (relatorio) {
      await require("../backend/tests/importacao-relatorio-integration")({
        fixture, snapshot, chamar, ana, bia, operador, propriedade, outra, idDaSessao,
        iniciarSessao, login, pool, api: origem(api),
      });
      return;
    }
    if (execucao) {
      await require("../backend/tests/importacao-execucao-integration")({
        fixture, snapshot, chamar, ana, bia, operador, propriedade, outra, idDaSessao,
        iniciarSessao, login, pool, api: origem(api),
      });
      return;
    }
    if (aceite) {
      await require("../backend/tests/importacao-confirmacao-integration")({
        fixture, snapshot, login, ana, bia, operador, propriedade, outra, idDaSessao, iniciarSessao, pool,
      });
      return;
    }
    if (eventos) {
      assert.ok(!apenasImportacao && !criacao && !bloqueios);
      await require("../backend/tests/confirmacao-evento-integration")({
        fixture, snapshot, chamar, ana, bia, operador, propriedade, outra, idDaSessao,
        iniciarSessao, login, pool, api: origem(api),
      });
      return;
    }
    if (bloqueios) {
      assert.ok(!apenasImportacao && !criacao, "Execute as provas de bloqueios em banco separado");
      await require("../backend/tests/bloqueios-rebanho-integration")({
        fixture, snapshot, chamar, ana, bia, operador, propriedade, outra, idDaSessao, login, pool,
      });
      return;
    }
    if (criacao) {
      assert.ok(!apenasImportacao, "Execute a criação e a importação em bancos descartáveis separados");
      await require("../backend/tests/criacao-individual-integration")({
        snapshot, chamar, login, ana, bia, operador, propriedade, outra, idDaSessao, fixture,
      });
      return;
    }
    if (apenasImportacao) {
      if (process.argv.includes("--controles")) {
        await require("../backend/tests/importacao-controles-integration")({
          fixture, snapshot, login, ana, bia, operador, propriedade, outra, idDaSessao, criarConta,
        });
      }
      const testarImportacao = require("../backend/tests/importacao-rebanho-integration");
      await testarImportacao({ fixture, snapshot, chamar, api: origem(api), login, ana, bia, operador,
        propriedade, outra, idDaSessao });
      return;
    }
    const estadoInicial = await snapshot();
    assert.equal((await chamar(ana, "/dashboard")).resumo.propriedades, 1);
    assert.equal((await chamar(operador, "/dashboard")).resumo.propriedades, 2);
    assert.equal((await chamar(operador, "/usuarios")).length, 3);
    const dadosConta = { nome: "Produtor criado", email: "novo@example.test", senha: senhaConta };
    const ausente = await chamar(operador, "/usuarios", 503, "POST", dadosConta);
    assert.equal(ausente.codigo, "ADMIN_AUTH_INDISPONIVEL");
    for (const [rota, dados] of [[`/usuarios/${ana.usuario.id}`, { nome: "Ana", email: ana.usuario.email }], [`/usuarios/${ana.usuario.id}/ativo`, { ativo: false }]]) {
      assert.equal((await chamar(operador, rota, 503, "PUT", dados)).codigo, "ADMIN_AUTH_INDISPONIVEL");
    }
    process.env.SUPABASE_SECRET_KEY = chaveAdmin;
    const nova = (await chamar(operador, "/usuarios", 201, "POST", dadosConta)).usuario;
    assert.match(nova.id, /^[0-9a-f-]{36}$/);
    assert.equal((await chamar(operador, "/usuarios", 409, "POST", dadosConta)).codigo, "EMAIL_DUPLICADO");
    assert.equal((await chamar(operador, "/usuarios", 400, "POST", { ...dadosConta, email: "invalido" })).codigo, "DADOS_INVALIDOS");
    await chamar(ana, "/usuarios", 403, "POST", dadosConta);
    await chamar(ana, `/usuarios/${bia.usuario.id}`, 403, "PUT", { nome: "Inválido", email: "x@example.test" });
    await chamar(ana, `/usuarios/${bia.usuario.id}/ativo`, 403, "PUT", { ativo: false });
    await chamar(ana, `/usuarios/${bia.usuario.id}/exclusao-preview`, 403);
    await chamar(ana, `/usuarios/${bia.usuario.id}`, 403, "DELETE", { confirmacao: "EXCLUIR" });
    await chamar(operador, `/usuarios/${nova.id}`, 200, "PUT", { nome: "Nome editado", email: "editado@example.test" });
    assert.equal((await chamar(operador, `/usuarios/${nova.id}`)).nome, "Nome editado");
    await chamar(operador, `/usuarios/${nova.id}`, 409, "PUT", { nome: "Duplicado", email: ana.usuario.email });
    estadoAuth.indisponivel = true;
    assert.equal((await chamar(operador, `/usuarios/${nova.id}`, 503, "PUT", { nome: "Falha", email: "falha@example.test" })).codigo, "ADMIN_AUTH_INDISPONIVEL");
    estadoAuth.indisponivel = false;
    estadoAuth.status = 401;
    estadoAuth.indisponivel = true;
    assert.equal((await chamar(operador, `/usuarios/${nova.id}`, 503, "PUT", { nome: "Chave rejeitada", email: "falha@example.test" })).codigo, "ADMIN_AUTH_INDISPONIVEL");
    estadoAuth.indisponivel = false;
    estadoAuth.malformado = true;
    assert.equal((await chamar(operador, `/usuarios/${nova.id}`, 503, "PUT", { nome: "Resposta inválida", email: "falha@example.test" })).codigo, "ADMIN_AUTH_INDISPONIVEL");
    estadoAuth.malformado = false;
    await chamar(operador, `/usuarios/${nova.id}/ativo`, 200, "PUT", { ativo: false });
    assert.equal((await chamar(operador, `/usuarios/${nova.id}`)).ativo, false);
    await chamar(operador, `/usuarios/${nova.id}/ativo`, 200, "PUT", { ativo: true });
    assert.equal((await chamar(operador, `/usuarios/${nova.id}`)).ativo, true);
    await chamar(operador, `/usuarios/${bia.usuario.id}/ativo`, 200, "PUT", { ativo: false });
    await chamar(bia, "/dashboard", 403);
    await chamar(operador, `/usuarios/${bia.usuario.id}/ativo`, 200, "PUT", { ativo: true });
    await chamar(bia, "/dashboard");
    // O servidor também exige que o perfil vigente no banco corresponda ao Auth.
    await fixture.query("UPDATE auth.users SET raw_app_meta_data='{}' WHERE id=$1", [operador.usuario.id]);
    await chamar(operador, "/usuarios", 401);
    await fixture.query("UPDATE auth.users SET raw_app_meta_data=$2 WHERE id=$1", [operador.usuario.id, operador.usuario.app_metadata]);
    await chamar(operador, `/usuarios/${operador.usuario.id}/ativo`, 403, "PUT", { ativo: false });
    await chamar(operador, `/usuarios/${operador.usuario.id}/exclusao-preview`, 403);
    await chamar(operador, `/usuarios/${operador.usuario.id}`, 403, "DELETE", { confirmacao: "EXCLUIR" });
    for (const corpo of [undefined, {}, { confirmacao: "excluir" }, { confirmacao: "ERRADO" }]) {
      assert.equal((await chamar(operador, `/usuarios/${nova.id}`, 400, "DELETE", corpo)).codigo, "CONFIRMACAO_INVALIDA");
    }
    for (const metodo of ["password", "token_refresh", "oauth"]) {
      renovarLogin(operador, metodo === "password" ? 901 : 0, metodo);
      for (const [rota, verbo, corpo] of [[`/usuarios/${nova.id}/exclusao-preview`, "GET"], [`/usuarios/${nova.id}`, "DELETE", { confirmacao: "EXCLUIR" }], [`/usuarios/${nova.id}/ativo`, "PUT", { ativo: false }]]) {
        assert.equal((await chamar(operador, rota, 403, verbo, corpo)).codigo, "REAUTENTICACAO_NECESSARIA");
      }
    }
    renovarLogin(operador);
    assert.equal((await chamar(operador, `/usuarios/${nova.id}/exclusao-preview`)).total_registros, 0);
    await testarAdministracaoNoNavegador(vite, api, fixture, operador, contas.find((item) => item.usuario.id === nova.id));
    await chamar(operador, `/usuarios/${nova.id}`, 200, "DELETE", { confirmacao: "EXCLUIR" });
    await chamar(operador, `/usuarios/${nova.id}`, 404);
    const antesBia = (await fixture.query("SELECT * FROM propriedades WHERE usuario_id=$1", [bia.usuario.id])).rows;
    assert.ok((await chamar(operador, `/usuarios/${ana.usuario.id}/exclusao-preview`)).total_registros > 0);
    await fixture.query(`CREATE FUNCTION public.bloquear_exclusao_teste() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'rollback fixture'; END $$;
      CREATE TRIGGER bloquear_exclusao_teste BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION public.bloquear_exclusao_teste()`);
    await chamar(operador, `/usuarios/${ana.usuario.id}`, 500, "DELETE", { confirmacao: "EXCLUIR" });
    assert.deepEqual(await snapshot(), estadoInicial, "rollback deve restaurar todos os módulos");
    assert.equal((await chamar(ana, "/dashboard")).resumo.propriedades, 1);
    await fixture.query("DROP TRIGGER bloquear_exclusao_teste ON auth.users");
    // O produtor ainda está disponível para o fluxo de cadastro pelo navegador.
    await testarNoNavegador(vite, api, ana);
    await chamar(operador, `/usuarios/${ana.usuario.id}`, 200, "DELETE", { confirmacao: "EXCLUIR" });
    assert.deepEqual((await fixture.query("SELECT * FROM propriedades WHERE usuario_id=$1", [bia.usuario.id])).rows, antesBia);
    assert.equal((await fixture.query("SELECT count(*)::int AS total FROM propriedades WHERE usuario_id=$1", [ana.usuario.id])).rows[0].total, 0);
    assert.equal((await fixture.query("SELECT count(*)::int AS total FROM auth.users WHERE id=$1", [ana.usuario.id])).rows[0].total, 0);
    assert.equal((await fixture.query("SELECT count(*)::int AS total FROM auth.sessions WHERE user_id=$1", [ana.usuario.id])).rows[0].total, 0);
    const estadoFinal = await snapshot();
    for (const tabela of tabelas) {
      assert.equal(estadoFinal[tabela].length, 1, `${tabela}: apenas dados do segundo produtor`);
      assert.deepEqual(estadoFinal[tabela][0], estadoInicial[tabela][1], `${tabela}: registro do segundo produtor preservado`);
    }
    console.log("OK administração API: listar/criar/editar/duplicado/banir/reativar, erros estáveis, sessão antiga/refresh, confirmação, exclusão com/sem dados, rollback e isolamento");
    await assert.rejects(pool.query("SELECT id FROM public.propriedades"), { code: "42501" });
    await fixture.query("DELETE FROM auth.sessions WHERE user_id = $1", [bia.usuario.id]);
    await chamar(bia, "/dashboard", 401);

    console.log("OK Supabase isolado: RLS, perfis, sessão revogada, cadastro persistente e logout no navegador");
  } finally {
    await vite?.close();
    await fechar(api);
    await fechar(auth);
    await pool?.end();
    await fixture.end();
    if (criouBanco) await admin.query(`DROP DATABASE "${banco}" WITH (FORCE)`);
    if (criouLogin) await admin.query(`DROP ROLE "${login}"`);
    if (casoBackend && criouBanco) console.log("Fixture PostgreSQL removida");
    await admin.end();
  }
}

main().catch((erro) => {
  if (casoBackend) {
    console.error(erro.code ?? erro.name, erro.stack?.split("\n").filter(l => /^    at /.test(l)).slice(0, 7));
  } else if (["--controles", "--criacao", "--bloqueios", "--eventos", "--aceite", "--execucao", "--relatorio", "--plano",
    "--plano-ui", "--execucao-http", "--execucao-ui", "--arquivos-ui", "--ocr-ui"].some(flag => process.argv.includes(flag))) {
    if (process.argv.includes("--ocr-ui")) {
      console.error(erro.name, erro.message, erro.stack?.split("\n").filter(l => /^    at /.test(l)).slice(0, 7));
    } else {
      console.error(erro.codigo ?? erro.code ?? erro.name, erro.stack?.split("\n").filter(l => /^    at /.test(l)).slice(0, 7));
    }
  } else console.error(erro);
  process.exitCode = 1;
});
