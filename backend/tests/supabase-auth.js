const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { once } = require("node:events");
const { test } = require("node:test");

async function iniciar(t, servidor) {
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  t.after(() => new Promise((resolve) => servidor.close(resolve)));
  return `http://127.0.0.1:${servidor.address().port}`;
}

test("nome Google não altera UUID ou perfil administrativo", () => {
  const { serializarConta } = require("../services/supabaseAuth");
  const conta = { id: "45d8d711-a384-4873-bfe3-227528fcb9a2", email: "ana@example.test",
    user_metadata: { nome: " Editado ", full_name: " Ana Teste ", name: " Ana ", bovitrack_perfil: "admin" },
    app_metadata: { provider: "google" } };
  assert.equal(serializarConta(conta).perfil, "usuario");
  assert.equal(serializarConta(conta).id, conta.id);
  assert.equal(serializarConta(conta).nome, "Editado");
  conta.user_metadata.nome = " ";
  assert.equal(serializarConta(conta).nome, "Ana Teste");
  conta.user_metadata.full_name = true;
  assert.equal(serializarConta(conta).nome, "Ana");
  conta.user_metadata.name = "a".repeat(150);
  assert.equal(serializarConta(conta).nome.length, 120);
  conta.user_metadata.name = null;
  assert.equal(serializarConta(conta).nome, conta.email);
});

test("Express autentica a identidade no Supabase sem tocar no banco", async (t) => {
  const contas = new Map([
    ["sessao-ana", { id: "45d8d711-a384-4873-bfe3-227528fcb9a2", email: "ana@example.test" }],
    ["sessao-bia", { id: "3d89fa0e-162c-43e3-a057-e6998585c3d3", email: "bia@example.test" }],
  ]);
  const consultas = [];
  const supabaseUrl = await iniciar(t, createServer((req, res) => {
    const token = req.headers.authorization?.replace(/^Bearer /, "");
    consultas.push([req.method, req.url, req.headers.apikey, token]);
    const conta = contas.get(token);
    res.setHeader("Content-Type", "application/json");
    res.statusCode = conta ? 200 : 401;
    res.end(JSON.stringify(conta ? { ...conta, user_metadata: { perfil: "admin", usuario_id: 1 } }
      : { code: "bad_jwt", message: "Invalid token" }));
  }));

  // Uma conexão recusada reproduz a indisponibilidade do PostgreSQL legado.
  const portaFechada = createServer();
  portaFechada.listen(0, "127.0.0.1");
  await once(portaFechada, "listening");
  const { port } = portaFechada.address();
  await new Promise((resolve) => portaFechada.close(resolve));
  Object.assign(process.env, {
    NODE_ENV: "test",
    SUPABASE_URL: supabaseUrl,
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
    DATABASE_URL: `postgres://fixture:fixture@127.0.0.1:${port}/legado`,
    DATABASE_AUTH_URL: `postgres://fixture_auth:fixture@127.0.0.1:${port}/legado`,
    DB_SSL: "disable",
    DB_SSL_CA_PATH: "",
    DB_SSL_CA_BASE64: "",
    EMAIL_VERIFICATION_REQUIRED: "false",
  });

  const { app, pool } = require("../app");
  t.after(() => pool.end());
  await assert.rejects(pool.query("SELECT 1"), { code: "ECONNREFUSED" });
  const conectar = t.mock.method(pool, "connect", () => { throw new Error("Banco acessado pela autenticação"); });
  const apiUrl = await iniciar(t, createServer(app));
  const chamar = (rota, token, metodo = "GET") => fetch(`${apiUrl}${rota}`, {
    method: metodo,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  for (const [token, conta] of contas) {
    const me = await chamar("/auth/me", token);
    assert.equal(me.status, 200);
    assert.deepEqual(await me.json(), { usuario: conta });

    const semSessao = await chamar("/dashboard", token);
    assert.equal(semSessao.status, 401);
    assert.equal((await semSessao.json()).codigo, "SESSAO_INVALIDA");
    assert.equal((await chamar("/usuarios", token)).status, 403);
  }

  assert.equal((await chamar("/auth/me")).status, 401);
  for (const rota of ["/auth/me", "/animais"]) {
    const invalida = await chamar(rota, "token-invalido");
    assert.equal(invalida.status, 401);
    assert.equal((await invalida.json()).codigo, "TOKEN_INVALIDO");
  }
  for (const rota of ["/auth/login", "/auth/refresh", "/auth/logout", "/auth/logout-all"]) {
    assert.equal((await chamar(rota, null, "POST")).status, 401, rota);
  }
  assert.equal(consultas.length, 8);
  assert(consultas.every(([metodo, caminho, chave]) =>
    metodo === "GET" && caminho === "/auth/v1/user" && chave === "sb_publishable_fixture"));
  assert.equal(conectar.mock.callCount(), 0);

  const express = require("express");
  const { autenticar, exigirAutenticacaoRecente } = require("../middleware/autenticacao");
  const recente = express();
  recente.get("/recente", autenticar, exigirAutenticacaoRecente(), (_req, res) => res.json({ ok: true }));
  const recenteUrl = await iniciar(t, createServer(recente));
  const agora = Math.floor(Date.now() / 1000);
  const conta = contas.get("sessao-ana");
  const codificar = (valor) => Buffer.from(JSON.stringify(valor)).toString("base64url");
  // Congela o relógio para verificar a fronteira exata dos 15 minutos.
  t.mock.method(Date, "now", () => agora * 1000);
  for (const [amr, esperado] of [
    [[{ method: "password", timestamp: agora - 900 }], 200],
    [[{ method: "password", timestamp: agora - 901 }], 403],
    [[{ method: "password", timestamp: agora + 1 }], 403],
    [[{ method: "token_refresh", timestamp: agora }], 403],
    [[{ method: "oauth", timestamp: agora }], 403],
    [[{ method: "oauth", timestamp: agora }, { method: "password", timestamp: agora - 901 }], 403],
    [[{ method: "oauth", timestamp: agora }, { method: "password", timestamp: agora }], 200],
    [[{ method: "password", timestamp: agora - 901 }, { method: "token_refresh", timestamp: agora }], 403],
    [[], 403],
  ]) {
    const token = `${codificar({ alg: "HS256" })}.${codificar({ sub: conta.id, session_id: "11111111-1111-4111-8111-111111111111", iat: agora, amr })}.fixture`;
    contas.set(token, conta);
    const resposta = await fetch(`${recenteUrl}/recente`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(resposta.status, esperado);
    if (esperado === 403) assert.equal((await resposta.json()).codigo, "REAUTENTICACAO_NECESSARIA");
  }
});
