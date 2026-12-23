import { test } from "node:test";
import assert from "node:assert/strict";
import { completarNome, nomeConta, nomeGooglePendente } from "../src/auth/nome-conta.js";

test("nome próprio, nomes do provedor, limite e email", () => {
  const conta = { email: "ana@example.test", app_metadata: { providers: ["email", "google"] },
    user_metadata: { nome: " Ana ", full_name: " Ana Teste ", name: " A " } };
  assert.equal(nomeConta(conta), "Ana");
  assert.equal(nomeGooglePendente(conta), "");
  conta.user_metadata.nome = " ";
  assert.equal(nomeGooglePendente(conta), "Ana Teste");
  conta.user_metadata.full_name = {};
  assert.equal(nomeConta(conta), "A");
  conta.user_metadata.name = "a".repeat(130);
  assert.equal(nomeGooglePendente(conta).length, 120);
  conta.app_metadata = { provider: "email" };
  assert.equal(nomeGooglePendente(conta), "");
  conta.user_metadata.name = false;
  assert.equal(nomeConta(conta), conta.email);
});

test("persistência consulta perfil atual, respeita troca de conta e tolera falha", async () => {
  const user = { id: "a", app_metadata: { provider: "google" }, user_metadata: { name: "Ana" } };
  const envios = [];
  const auth = {
    getUser: async () => ({ data: { user } }),
    updateUser: async (dados) => { envios.push(dados); throw new Error(); },
  };
  await completarNome(auth, "a", () => true);
  await completarNome(auth, "b", () => false);
  await completarNome(auth, "a", () => false);
  user.user_metadata.nome = "Editado";
  await completarNome(auth, "a", () => false);
  assert.deepEqual(envios, [{ data: { nome: "Ana" } }]);
});
