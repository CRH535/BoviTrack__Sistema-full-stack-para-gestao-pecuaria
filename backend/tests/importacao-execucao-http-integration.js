// Exclusivo do runner scripts/test-supabase-isolated.cjs --execucao-http.
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const { ServerResponse } = require("node:http");
const { Client } = require("pg");
const { fixtures } = require("./importacao-execucao-integration");
const { cadastro,escala } = require("./importacao-controles-integration").fixtures;

const { preparar, aceitar, autorizar } = fixtures;

function rota(propriedade, operacao) {
  return `/propriedades/${propriedade}/importacao/${operacao}/executar`;
}

module.exports = async function testarExecucaoHttp(ctx) {
  const { fixture, snapshot, chamar, ana, bia, propriedade, outra, login } = ctx;
  assert.equal(typeof chamar, "function", "runner HTTP integrado necessário");
  assert.match((await fixture.query("SELECT current_database() nome")).rows[0].nome,
    /^bovitrack_supabase_test_[0-9a-f]{16}$/);

  const a = { usuario: { id: ana.usuario.id, perfil: "usuario" },
    autenticacao: { sessionId: ctx.idDaSessao(ana.token) } };
  const prop = propriedade.id;
  const item = cadastro("http", "H5601");
  const enviar = (conta, id, dados, status = 200, propriedadeId = prop) =>
    chamar(conta, rota(propriedadeId, id), status, "POST", dados);

  // A API precisa devolver somente o recibo público e impor os mesmos
  // conflitos do executor em cada tentativa.
  const naoConfirmada = await preparar(a, prop, [[item]]);
  const antesAceite=await snapshot();
  assert.equal((await enviar(ana, naoConfirmada, { revisao: 1, numero: 1 }, 409)).codigo,
    "CONFIRMACAO_NECESSARIA");
  const autorizada = await aceitar(a, naoConfirmada);
  assert.deepEqual(await snapshot(),antesAceite);
  assert.equal((await fixture.query("SELECT 1 FROM bovitrack_app.execucao_lotes")).rowCount,0);
  const errado = await enviar(ana, autorizada.id, { revisao: autorizada.revisao + 1, numero: 1 }, 409);
  assert.equal(errado.codigo, "REVISAO_INCOMPATIVEL");
  const foraDeOrdem = await autorizar(a, prop, [[cadastro("ordem1", "H5602")], [cadastro("ordem2", "H5603")]]);
  const ordem = await enviar(ana, foraDeOrdem.id, { revisao: foraDeOrdem.revisao, numero: 2 }, 409);
  assert.equal(ordem.codigo, "LOTE_FORA_DE_ORDEM");
  const concorrentes=await Promise.all([1,2].map(()=>enviar(ana,foraDeOrdem.id,{revisao:1,numero:1})));
  assert.deepEqual(concorrentes.map(r=>r.novo).sort(),[false,true]);
  const relatorioParcial=await chamar(ana,`/propriedades/${prop}/importacao/${foraDeOrdem.id}/relatorio`);
  assert.equal(relatorioParcial.recuperacao.proximo,2);
  assert.equal(relatorioParcial.totais.porSituacao.CRIADO,1);

  const resposta = await enviar(ana, autorizada.id, { revisao: autorizada.revisao, numero: 1 });
  assert.deepEqual(Object.keys(resposta).sort(), ["concluidoEm", "novo", "numero", "operacao", "revisao"]);
  assert.equal(resposta.novo, true);
  assert.deepEqual(resposta, {
    operacao: autorizada.id,
    revisao: autorizada.revisao,
    numero: 1,
    novo: true,
    concluidoEm: (await require("../services/execucaoImportacao").consultar(a,
      autorizada.id, autorizada.revisao, 1)).recibo.concluidoEm,
  });
  const replay = await enviar(ana, autorizada.id, { revisao: autorizada.revisao, numero: 1 });
  assert.deepEqual({ ...replay, novo: true }, resposta,
    "replay deve retornar o recibo confirmado sem criar novamente");
  assert.equal(replay.novo, false);

  const relatorio = await chamar(ana,
    `/propriedades/${prop}/importacao/${autorizada.id}/relatorio`);
  assert.equal(relatorio.estado, "CONCLUIDA");
  assert.equal(relatorio.recuperacao.ultimo, 1);
  assert.equal(relatorio.totais.porSituacao.CRIADO, 1);

  const versaoId = await autorizar(a, prop, [[cadastro("versao1", "H5610")],
    [cadastro("versao2", "H5611")]]);
  const relatorioRota = `/propriedades/${prop}/importacao/${versaoId.id}/relatorio`;
  const antesVersao = await chamar(ana, relatorioRota);
  await enviar(ana, versaoId.id, { revisao: versaoId.revisao, numero: 1 });
  const conflitaVersao = await chamar(ana,
    `${relatorioRota}?pagina=2&versao=${antesVersao.versao}`, 409);
  assert.equal(conflitaVersao.codigo, "VERSAO_ALTERADA");
  await chamar(ana,"/animais",201,"POST",{numero_brinco:"H5611",nome:"Outra origem",especie:"Bovino",sexo:"F",propriedade_id:prop});
  const saldoImpedido=await snapshot();
  assert.equal((await enviar(ana,versaoId.id,{revisao:1,numero:2},409)).codigo,"REVISAO_NECESSARIA");
  const revisao=await chamar(ana,relatorioRota);
  assert.equal(revisao.recuperacao.acao,"NOVA_REVISAO");
  assert.equal(revisao.totais.porSituacao.REVISAO_NECESSARIA,1);
  assert.deepEqual(await snapshot(),saldoImpedido);
  await require("../services/operacoesImportacao").invalidar(a,versaoId.id);
  await require("../scripts/limpar-importacoes-locais")(fixture);
  // Simular uma preparação expurgada antes de a migration 009 poder resumir o saldo.
  await fixture.query("DELETE FROM bovitrack_app.resumo_lotes_importacao WHERE operacao=$1",[versaoId.id]);
  const legado=await chamar(ana,relatorioRota+"?lote=1");
  assert.equal(legado.totaisCompletos,false);
  assert.equal(legado.recuperacao.resultado,"CONFIRMADO");
  assert.equal(legado.totais.porSituacao.CRIADO,1);

  const invalidada = await autorizar(a, prop, [[cadastro("invalida-http", "H5606")]]);
  await require("../services/operacoesImportacao").invalidar(a, invalidada.id);
  assert.equal((await enviar(ana, invalidada.id,
    { revisao: invalidada.revisao, numero: 1 }, 409)).codigo, "OPERACAO_INVALIDADA");
  const expirada = await autorizar(a, prop, [[cadastro("expira-http", "H5607")]]);
  await fixture.query("UPDATE bovitrack_app.importacoes SET expira_em=now()-interval '1 second' WHERE id=$1",
    [expirada.id]);
  assert.equal((await enviar(ana, expirada.id,
    { revisao: expirada.revisao, numero: 1 }, 409)).codigo, "OPERACAO_EXPIRADA");

  // Falha depois de uma inserção de negócio precisa virar 503 e reverter tudo.
  const falhaId = await autorizar(a, prop, [[cadastro("rollback-http", "H5604")]]);
  const antesFalha = await snapshot();
  const originalQuery = Client.prototype.query;
  let falhou = false;
  const erro = mock.method(Client.prototype, "query", async function (sql, ...args) {
    const resultado = await originalQuery.call(this, sql, ...args);
    if (!falhou && this.user === login && sql.includes("INSERT INTO animais")) {
      falhou = true;
      throw new Error("falha sintética após INSERT");
    }
    return resultado;
  });
  try {
    const falha = await enviar(ana, falhaId.id, { revisao: falhaId.revisao, numero: 1 }, 503);
    assert.equal(falha.codigo, "FALHA_TRANSITORIA");
  } finally { erro.mock.restore(); }
  assert.equal(falhou, true);
  assert.deepEqual(await snapshot(), antesFalha);

  // Perda da resposta após commit: repetir o POST deve recuperar o mesmo recibo.
  const perdaId = await autorizar(a, prop, [[cadastro("perda-http", "H5605")]]);
  const respostaEnd = ServerResponse.prototype.end;
  let perdida = false;
  const cortar = mock.method(ServerResponse.prototype, "end", function (...args) {
    if (!perdida && this.req?.method === "POST" && this.req.url === rota(prop, perdaId.id) &&
      this.statusCode === 200) {
      perdida = true;
      this.destroy();
      return this;
    }
    return respostaEnd.apply(this, args);
  });
  try {
    await assert.rejects(enviar(ana, perdaId.id,
      { revisao: perdaId.revisao, numero: 1 }), /fetch failed/);
  } finally { cortar.mock.restore(); }
  assert.equal(perdida, true);
  const recuperada = await enviar(ana, perdaId.id, { revisao: perdaId.revisao, numero: 1 });
  assert.deepEqual(recuperada, await require("../services/execucaoImportacao").consultar(a,
    perdaId.id, perdaId.revisao, 1).then(r => ({ operacao: r.recibo.operacao,
      revisao: r.recibo.revisao, numero: r.recibo.numero, concluidoEm: r.recibo.concluidoEm, novo: false })));

  // Simular resposta ambígua do COMMIT pelo cliente PostgreSQL, depois do
  // commit efetivo. A rota deve responder 503 e a repetição deve achar o recibo.
  const commitId = await autorizar(a, prop, [[cadastro("commit-http", "H5608")]]);
  let comitou = false;
  const commit = mock.method(Client.prototype, "query", async function (sql, ...args) {
    const resultado = await originalQuery.call(this, sql, ...args);
    if (!comitou && this.user === login && sql === "COMMIT") {
      comitou = true;
      throw new Error("resposta sintética perdida após COMMIT");
    }
    return resultado;
  });
  try {
    const desconhecido = await enviar(ana, commitId.id,
      { revisao: commitId.revisao, numero: 1 }, 503);
    assert.equal(desconhecido.codigo, "RESULTADO_DESCONHECIDO");
  } finally { commit.mock.restore(); }
  assert.equal(comitou, true);
  const commitRecuperado = await enviar(ana, commitId.id,
    { revisao: commitId.revisao, numero: 1 });
  assert.equal(commitRecuperado.operacao, commitId.id);
  assert.equal(commitRecuperado.numero, 1);
  assert.equal(commitRecuperado.novo, false);

  // Enquanto o COMMIT real aguarda, o relatório deve mostrar apenas o estado
  // confirmado anteriormente; a consulta não pode inferir rollback nem sucesso.
  const esperaId = await autorizar(a, prop, [[cadastro("espera-http", "H5609")]]);
  const iniciouCommit = Promise.withResolvers();
  const liberarCommit = Promise.withResolvers();
  let pausouCommit = false;
  const esperar = mock.method(Client.prototype, "query", async function (sql, ...args) {
    if (!pausouCommit && this.user === login && sql === "COMMIT") {
      pausouCommit = true;
      iniciouCommit.resolve();
      await liberarCommit.promise;
    }
    return originalQuery.call(this, sql, ...args);
  });
  const execucaoPendente = enviar(ana, esperaId.id,
    { revisao: esperaId.revisao, numero: 1 });
  try {
    await iniciouCommit.promise;
    const duranteCommit = await chamar(ana, `/propriedades/${prop}/importacao/${esperaId.id}/relatorio`);
    assert.equal(duranteCommit.estado, "AUTORIZADA");
    assert.equal(duranteCommit.recuperacao.ultimo, null);
    assert.equal(duranteCommit.recuperacao.resultado, "NAO_COMPROVADO");
  } finally {
    liberarCommit.resolve();
    esperar.mock.restore();
  }
  await execucaoPendente;
  assert.equal(pausouCommit, true);

  // Operação, propriedade e usuário alheios ficam indistinguíveis de recurso ausente.
  assert.equal((await enviar(bia, autorizada.id,
    { revisao: autorizada.revisao, numero: 1 }, 404)).codigo, "OPERACAO_INDISPONIVEL");
  assert.equal((await enviar(ana, autorizada.id,
    { revisao: autorizada.revisao, numero: 1 }, 404, outra.id)).codigo, "OPERACAO_INDISPONIVEL");

  const operacoes = await chamar(ana, `/propriedades/${prop}/importacao/operacoes`);
  assert.deepEqual(Object.keys(operacoes).sort(), ["operacoes", "temMais"]);
  assert.ok(operacoes.operacoes.some(o => o.operacao === autorizada.id));
  assert.ok(operacoes.operacoes.every(o => Object.keys(o).sort().join(",") ===
    "confirmadaEm,criadaEm,operacao,revisao"));
  const listaInvisivel = await chamar(bia, `/propriedades/${prop}/importacao/operacoes`, 404);
  assert.equal(listaInvisivel.codigo, "OPERACAO_INDISPONIVEL");
  const sessao=require("node:crypto").randomUUID();
  const superada=await autorizar(a,prop,[[cadastro("rev1","H5620")]],sessao);
  const token=ana.token;
  await ctx.iniciarSessao(fixture,ana,"oauth");
  const atual={...a,autenticacao:{sessionId:ctx.idDaSessao(ana.token)}};
  assert.equal((await enviar(ana,superada.id,{revisao:1,numero:1},404)).codigo,"OPERACAO_INDISPONIVEL");
  await preparar(atual,prop,[[cadastro("rev2","H5620")]],sessao,2);
  ana.token=token;
  assert.equal((await enviar(ana,superada.id,{revisao:1,numero:1},409)).codigo,"REVISAO_SUPERADA");
  console.log("OK execução HTTP 5.6B: recibo, conflitos, rollback, replay pós-COMMIT, relatório e isolamento");

  const escalaId=await escala(ctx,a);
  const confirmado=await aceitar(a,escalaId);
  const inicio=performance.now();
  const reciboGrande=await enviar(ana,escalaId,{revisao:confirmado.revisao,numero:1});
  const duracao=performance.now()-inicio;
  const antesRelatorio=performance.now();
  const relatorioGrande=await chamar(ana,`/propriedades/${prop}/importacao/${escalaId}/relatorio`);
  const duracaoRelatorio=performance.now()-antesRelatorio;
  assert.equal(relatorioGrande.lotes,76);
  assert.equal(relatorioGrande.totais.candidatos,14997);
  assert.equal(relatorioGrande.totais.porSituacao.CRIADO,198);
  assert.equal(relatorioGrande.totais.porSituacao.NAO_PROCESSADO,14799);
  assert.equal(relatorioGrande.recuperacao.proximo,2);
  const ultimaPagina=await chamar(ana,`/propriedades/${prop}/importacao/${escalaId}/relatorio?pagina=750&versao=${relatorioGrande.versao}`);
  assert.equal(ultimaPagina.pagina.itens.length,17);
  const bytes=r=>Buffer.byteLength(JSON.stringify(r));
  const antesReplay=performance.now();
  const repetido=await enviar(ana,escalaId,{revisao:1,numero:1});
  const duracaoReplay=performance.now()-antesReplay;
  assert.deepEqual(repetido,{...reciboGrande,novo:false});
  assert.deepEqual((await fixture.query(
    "SELECT numero FROM bovitrack_app.execucao_lotes WHERE operacao=$1 ORDER BY numero",[escalaId])).rows,[{numero:1}]);
  console.log("OK 5.6B escala HTTP 5000 linhas 14997 candidatos 76 lotes, lote 1 em ms",
    duracao.toFixed(1),"relatório ms",duracaoRelatorio.toFixed(1),"replay ms",duracaoReplay.toFixed(1),
    "bytes recibo/primeira/última página",bytes(reciboGrande),bytes(relatorioGrande),bytes(ultimaPagina));
};
