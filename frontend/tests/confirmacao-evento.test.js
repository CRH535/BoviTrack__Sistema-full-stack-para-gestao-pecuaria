import test from "node:test";
import assert from "node:assert/strict";
import { obterConflito, linhasEvento, resultadoIndeterminado } from "../src/utils/confirmacaoEvento.js";
import { definirSessaoAcesso, sessaoDaTentativa } from "../src/services/api.js";

test("interrupção de rede e timeout permitem repetição explícita", () => {
  for (const code of ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"]) {
    assert.equal(resultadoIndeterminado({ code }), true);
  }
  assert.equal(resultadoIndeterminado({ code: "ERR_CANCELED" }), false);
});

test("somente respostas HTTP transitórias permitem repetir a confirmação", () => {
  for (const status of [408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]) {
    assert.equal(resultadoIndeterminado({ response: { status } }), true, String(status));
  }
  for (const status of [400, 401, 403, 404, 409, 422, 501, 505]) {
    assert.equal(resultadoIndeterminado({ response: { status } }), false, String(status));
  }
});

test("a decisão acompanha a renovação, mas não outra sessão da mesma conta nem logout", () => {
  function entrar(id, session_id, exp) {
    const parte = Buffer.from(JSON.stringify({ session_id, exp })).toString("base64url");
    definirSessaoAcesso({ user: { id }, access_token: "teste." + parte + ".teste" });
    return sessaoDaTentativa();
  }
  const inicial = entrar("ana", "um", 10);
  assert.equal(entrar("ana", "um", 20), inicial);
  assert.notEqual(entrar("ana", "dois", 20), inicial);
  const retorno = entrar("ana", "um", 20);
  assert.notEqual(retorno, inicial);
  const outraConta = entrar("bia", "um", 20);
  assert.notEqual(outraConta, retorno);
  definirSessaoAcesso(null);
  assert.notEqual(sessaoDaTentativa(), outraConta);
});

const aviso = { codigo: "EVENTO_IMPORTADO_SEMELHANTE", tipo: "pesagem", animal: { brinco: "0012" },
  atual: { peso: 1.5, data: "2026-02-01" }, existentes: [{ peso: 1.5, data: "2026-02-01" }], confirmacao: "prova" };
test("somente o conflito específico completo abre a decisão", () => {
  const erro = (dados, status = 409) => ({ response: { status, data: dados } });
  assert.equal(obterConflito(erro(aviso)), aviso);
  for (const falha of [erro(aviso, 400), erro({ ...aviso, codigo: "OUTRO" }), erro({ ...aviso, existentes: [] }),
    erro({ ...aviso, existentes: [{}] }), erro({ ...aviso, atual: { data: "2026-02-01" } }),
    erro({ ...aviso, tipo: "vacinacao" }), erro({ ...aviso, confirmacao: "" }),
    new Error("rede")]) assert.equal(obterConflito(falha), null);
});
test("exibe duas casas, data local e ausência de método sem inventar valor", () => {
  const campos = Object.fromEntries(linhasEvento(aviso.tipo, aviso.atual));
  assert.equal(campos.Peso, "1,50 kg");
  assert.equal(campos.Data, "01/02/2026");
  assert.equal(campos.Método, "Não informado");
});
test("próxima dose é opcional e não recebe a data atual", () => {
  assert.equal(linhasEvento("vacinacao", { data: "2026-01-01" })[1][1], "Não informada");
});
