// Exercita o Express e o navegador com PostgreSQL descartável e Auth simulado.
const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { once } = require("node:events");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { Client } = require("../backend/node_modules/pg");
const { chromium } = require("../frontend/node_modules/@playwright/test");

const root = path.resolve(__dirname, "..");
const backend = path.join(root, "backend");
const frontend = path.join(root, "frontend");
const adminUrl = new URL(process.env.BOVITRACK_TEST_POSTGRES_URL || "postgresql://postgres@127.0.0.1:55432/postgres");
assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(adminUrl.hostname) &&
  adminUrl.username === "postgres" && adminUrl.pathname === "/postgres" &&
  ["postgresql:", "postgres:"].includes(adminUrl.protocol) && !adminUrl.search && !adminUrl.hash,
"Informe o PostgreSQL de testes em loopback, com usuário postgres");

const sufixo = randomBytes(8).toString("hex");
const banco = `bovitrack_supabase_test_${sufixo}`;
const login = `bovitrack_supabase_fixture_${sufixo}`;
const senha = randomBytes(32).toString("hex");
const fixtureUrl = new URL(adminUrl);
fixtureUrl.pathname = `/${banco}`;
const runtimeUrl = new URL(fixtureUrl);
runtimeUrl.username = login;
runtimeUrl.password = senha;
const chave = "sb_publishable_fixture_isolada";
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

async function criarConta(fixture, nome, admin = false) {
  const usuario = {
    id: randomUUID(), email: `${nome.toLowerCase()}@example.test`, created_at: new Date().toISOString(),
    user_metadata: { nome, ...(!admin && { bovitrack_perfil: "admin" }) },
    app_metadata: admin ? { bovitrack_perfil: "admin" } : {},
  };
  const sessao = randomUUID();
  const agora = Math.floor(Date.now() / 1000);
  const token = `${base64({ alg: "HS256" })}.${base64({
    sub: usuario.id, session_id: sessao, exp: agora + 3600, amr: [{ method: "password", timestamp: agora }],
  })}.fixture`;
  await fixture.query("INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data) VALUES ($1,$2,$3,$4)",
    [usuario.id, usuario.email, usuario.user_metadata, usuario.app_metadata]);
  await fixture.query("INSERT INTO auth.sessions(id,user_id) VALUES ($1,$2)", [sessao, usuario.id]);
  return { usuario, token };
}

function simularAuth(contas) {
  return async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] || "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Expose-Headers", "X-Supabase-Api-Version");
    res.setHeader("X-Supabase-Api-Version", "2024-01-01");
    res.setHeader("Content-Type", "application/json");
    const responder = (status, dados) => { res.writeHead(status); res.end(JSON.stringify(dados)); };
    if (req.method === "OPTIONS") return responder(204);
    if (req.headers.apikey !== chave) return responder(401, { code: "bad_jwt" });
    const conta = contas.find(({ token }) => req.headers.authorization === `Bearer ${token}`);
    if (req.url === "/auth/v1/user") return conta
      ? responder(200, conta.usuario)
      : responder(401, { code: "bad_jwt", message: "Invalid token" });
    if (req.url === "/auth/v1/logout?scope=local") return responder(204);
    if (req.url === "/auth/v1/token?grant_type=password") {
      const partes = [];
      for await (const parte of req) partes.push(parte);
      const { email, password } = JSON.parse(Buffer.concat(partes));
      const escolhida = contas.find(({ usuario }) => usuario.email === email);
      if (escolhida && password === senhaConta) return responder(200, {
        access_token: escolhida.token, refresh_token: "fixture-refresh", token_type: "bearer",
        expires_in: 3600, user: escolhida.usuario,
      });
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
    for (const arquivo of ["recriar-bovitrack-auth.sql", "conectar-api-auth.sql"]) {
      await fixture.query(readFileSync(path.join(backend, "database/supabase", arquivo), "utf8"));
    }
    await fixture.query(`CREATE ROLE "${login}" LOGIN NOINHERIT PASSWORD '${senha}'`);
    criouLogin = true;
    await fixture.query(`GRANT bovitrack_api TO "${login}" WITH SET TRUE, INHERIT FALSE`);
    const ana = await criarConta(fixture, "Ana");
    const bia = await criarConta(fixture, "Bia");
    const operador = await criarConta(fixture, "Operador", true);
    auth = await criarServidor(simularAuth([ana, bia, operador]));
    api = await criarServidor();
    Object.assign(process.env, {
      NODE_ENV: "test", SUPABASE_URL: origem(auth), SUPABASE_PUBLISHABLE_KEY: chave,
      SUPABASE_SECRET_KEY: "", DATABASE_URL: runtimeUrl.href,
      DB_SSL: "disable", DB_SSL_CA_BASE64: "", DB_SSL_CA_PATH: "", EMAIL_VERIFICATION_REQUIRED: "false",
      VITE_SUPABASE_URL: origem(auth), VITE_SUPABASE_PUBLISHABLE_KEY: chave, VITE_API_URL: origem(api),
    });
    const { createServer: criarVite } = await import(pathToFileURL(path.join(frontend, "node_modules/vite/dist/node/index.js")));
    vite = await criarVite({ root: frontend, server: { host: "127.0.0.1", port: 0 } });
    await vite.listen();
    process.env.FRONTEND_URL = origem(vite.httpServer);
    const { app, pool: conectado } = require(path.join(backend, "app"));
    pool = conectado;
    api.on("request", app);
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
    await chamar(bia, "/propriedades", 201, "POST", fazenda("Produtor B"));
    assert.equal((await chamar(ana, "/dashboard")).resumo.propriedades, 1);
    assert.equal((await chamar(operador, "/dashboard")).resumo.propriedades, 2);
    await chamar(bia, `/propriedades/${propriedade.id}`, 404);
    await chamar(bia, `/propriedades/${propriedade.id}`, 404, "PUT", fazenda("Alteração indevida"));
    await chamar(ana, "/usuarios", 403);
    assert.equal((await chamar(operador, "/usuarios")).length, 3);
    await assert.rejects(pool.query("SELECT id FROM public.propriedades"), { code: "42501" });
    await fixture.query("DELETE FROM auth.sessions WHERE user_id = $1", [bia.usuario.id]);
    await chamar(bia, "/dashboard", 401);

    await testarNoNavegador(vite, api, ana);
    console.log("OK Supabase isolado: RLS, perfis, sessão revogada, cadastro persistente e logout no navegador");
  } finally {
    await vite?.close();
    await fechar(api);
    await fechar(auth);
    await pool?.end();
    await fixture.end();
    if (criouBanco) await admin.query(`DROP DATABASE "${banco}" WITH (FORCE)`);
    if (criouLogin) await admin.query(`DROP ROLE "${login}"`);
    await admin.end();
  }
}

main().catch((erro) => { console.error(erro); process.exitCode = 1; });
