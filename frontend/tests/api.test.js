import assert from "node:assert/strict";
import { test } from "node:test";
import axios from "axios";
import api, { definirSessaoAcesso } from "../src/services/api.js";

function resposta(config, data, headers = {}) {
  return { config, data, headers, status: 200, statusText: "OK" };
}

function sessao(id, token = id) {
  return { user: { id }, access_token: token };
}

test("requisições usam o token renovado e o logout remove a credencial", async () => {
  const headers = [];
  api.defaults.adapter = async (config) => {
    headers.push(config.headers.Authorization);
    return resposta(config, []);
  };
  definirSessaoAcesso(sessao("conta", "original"));
  await api.get("/animais");
  definirSessaoAcesso(sessao("conta", "renovado"));
  await api.get("/animais");
  definirSessaoAcesso(null);
  await api.get("/animais");
  assert.deepEqual(headers, ["Bearer original", "Bearer renovado", undefined]);
});

test("renovação da mesma conta não invalida requisições em trânsito", async () => {
  definirSessaoAcesso(sessao("conta", "original"));
  let liberar;
  api.defaults.adapter = (config) => new Promise((resolve) => {
    liberar = () => resolve(resposta(config, ["resultado"]));
  });
  const emTransito = api.get("/animais");
  definirSessaoAcesso(sessao("conta", "renovado"));
  liberar();
  assert.deepEqual((await emTransito).data, ["resultado"]);
});

test("401 da API não chama o refresh legado", async () => {
  const chamadas = [];
  api.defaults.adapter = async (config) => {
    chamadas.push(config.url);
    const response = { ...resposta(config, { codigo: "TOKEN_INVALIDO" }), status: 401 };
    throw new axios.AxiosError("Inválido", axios.AxiosError.ERR_BAD_REQUEST, config, null, response);
  };
  await assert.rejects(api.get("/dashboard"), (erro) => erro.response?.status === 401);
  assert.deepEqual(chamadas, ["/dashboard"]);
});

test("resposta de conta anterior é descartada", async () => {
  let liberar;
  let iniciou;
  const iniciado = new Promise((resolve) => { iniciou = resolve; });
  api.defaults.adapter = (config) => new Promise((resolve) => {
    liberar = () => resolve(resposta(config, [{ nome: "dados privados antigos" }]));
    iniciou();
  });
  const requisicao = api.get("/animais");
  const rejeitado = assert.rejects(requisicao, axios.isCancel);
  await iniciado;
  definirSessaoAcesso(sessao("outra-conta"));
  liberar();
  await rejeitado;
});

test("paginação preserva filtros e não devolve lista truncada", async () => {
  let chamadas = 0;
  api.defaults.adapter = async (config) => {
    chamadas++;
    assert.equal(config.params.propriedade_id, 7);
    return resposta(config, [config.params.page], { "x-has-more": config.params.page < 3 ? "true" : "false" });
  };
  assert.deepEqual((await api.getAll("/animais", { params: { propriedade_id: 7 } })).data, [1, 2, 3]);
  assert.equal(chamadas, 3);
  api.defaults.adapter = async (config) => resposta(config, [], { "x-has-more": "true" });
  await assert.rejects(api.getAll("/animais"), /10.000/);
  api.defaults.adapter = async (config) => resposta(config, { pesagens: [] }, { "x-has-more": "true" });
  await assert.rejects(api.getAllNested("/animais/1/pesagens", "pesagens"), /10.000/);
});

test("paginação composta não mistura contas entre páginas", async () => {
  for (const nested of [false, true]) {
    definirSessaoAcesso(sessao("conta anterior"));
    let chamadas = 0;
    const dados = ["conta anterior"];
    dados[Symbol.iterator] = function* () {
      definirSessaoAcesso(sessao("conta nova"));
      yield "conta anterior";
    };
    api.defaults.adapter = async (config) => {
      chamadas++;
      return resposta(config, nested ? { itens: dados } : dados, { "x-has-more": "true" });
    };
    await assert.rejects(nested ? api.getAllNested("/historico", "itens") : api.getAll("/animais"), axios.isCancel);
    assert.equal(chamadas, 1);
  }
});
