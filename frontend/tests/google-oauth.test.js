import { test } from "node:test";
import assert from "node:assert/strict";
import { consumirDestino, destinoInterno, googleHabilitado, guardarDestino, iniciarGoogle, concluirGoogle, lerRetorno } from "../src/auth/google-oauth.js";

test("Google desligado por padrão e retorno interno com filtros e âncora", () => {
  assert.equal(googleHabilitado, false);
  assert.equal(destinoInterno({ pathname: "/animais/7", search: "?tab=peso", hash: "#novo" }), "/animais/7?tab=peso#novo");
  for (const valor of [undefined, "https://fora.test", "//fora.test", "/\\fora", "/%2fhost", "/%255cfora",
    "/login", "/LOGIN/", "/cadastro?x", "/auth/callback#x", "/verificar-email", "/./login", "/%6cogin",
    "/recuperar-senha", "/redefinir-senha?code=teste", "/redefinir-senha",
    "/animais/..//fora", "/animais\n", "/animais?code=teste", "/animais#access_token=teste"]) {
    assert.equal(destinoInterno(valor), "/", valor);
  }
});

test("destino de uso único, expirado, adulterado ou sem armazenamento", (t) => {
  let valor;
  globalThis.window = { sessionStorage: {
    setItem: (_, v) => { valor = v; }, getItem: () => valor, removeItem: () => { valor = null; },
  } };
  t.after(() => { delete globalThis.window; });
  guardarDestino("/lotes");
  assert.equal(consumirDestino(), "/lotes");
  assert.equal(consumirDestino(), "/");
  for (const inicio of [Date.now() - 600001, Date.now() + 60000, null]) {
    valor = JSON.stringify({ inicio, destino: "/lotes" });
    assert.equal(consumirDestino(), "/");
    assert.equal(valor, null);
  }
  valor = JSON.stringify({ inicio: Date.now(), destino: "//fora.test" });
  assert.equal(consumirDestino(), "/");
  valor = "{";
  assert.equal(consumirDestino(), "/");
  Object.defineProperty(window, "sessionStorage", { get() { throw new Error(); } });
  guardarDestino("/lotes");
  assert.equal(consumirDestino(), "/");
});

test("início usa o provedor e a origem da SPA, sem expor erros do serviço", async (t) => {
  const signal = new AbortController().signal;
  globalThis.window = { location: new URL("https://app.test/login") };
  t.after(() => { delete globalThis.window; });
  let chamadas = 0;
  const auth = { signInWithOAuth(opcoes) {
    chamadas++;
    assert.deepEqual(opcoes, { provider: "google", options: {
      redirectTo: "https://app.test/auth/callback", scopes: "openid email profile",
    } });
    return { error: null };
  } };
  await assert.rejects(iniciarGoogle(auth, "/", async () => false, signal), /indisponível/);
  await assert.rejects(iniciarGoogle(auth, "/", async () => { throw new Error("interno"); }, signal), /conexão/);
  assert.equal(chamadas, 0);
  await iniciarGoogle(auth, "/", async () => true, signal);
  assert.equal(chamadas, 1);
});

test("inicialização e consumo pelo SDK prevalecem sobre sessão anterior", async (t) => {
  globalThis.window = { location: new URL("https://app.test/auth/callback?code=teste") };
  t.after(() => { delete globalThis.window; });
  const retorno = lerRetorno(window.location);
  const auth = {
    initialize: async () => ({ error: null }),
    getSession: async () => ({ data: { session: {} } }),
  };
  assert.match(await concluirGoogle(auth, retorno), /expirou/);
  window.location.search = "";
  assert.match(await concluirGoogle(auth, lerRetorno(window.location)), /expirou/);
  assert.equal(await concluirGoogle(auth, retorno), null);
  auth.initialize = async () => ({ error: { message: "interno" } });
  assert.match(await concluirGoogle(auth, retorno), /expirou/);
  window.location.hash = "#error=access_denied";
  assert.match(await concluirGoogle(auth, lerRetorno(window.location)), /cancelado/);
});
