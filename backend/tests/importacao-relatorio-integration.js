// Exclusivo do runner scripts/test-supabase-isolated.cjs --importacao --relatorio.
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const { Client } = require("pg");
const { fixtures } = require("./importacao-execucao-integration");
const { cadastro } = require("./importacao-controles-integration").fixtures;
const { executar, consultar } = require("../services/execucaoImportacao");

const { preparar, aceitar, autorizar } = fixtures;

function caminho(propriedade, operacao, query = "") {
  return `/propriedades/${propriedade}/importacao/${operacao}/relatorio${query ? `?${query}` : ""}`;
}

module.exports = async function testarRelatorio(ctx) {
  const { fixture, ana, bia, propriedade, outra, chamar, login, idDaSessao, operador } = ctx;
  assert.ok(typeof chamar === "function", "runner HTTP integrado necessário");
  const req = conta => ({ usuario: { id: conta.usuario.id, perfil: conta === operador ? "admin" : "usuario" },
    autenticacao: { sessionId: idDaSessao(conta.token) } });
  assert.match((await fixture.query("SELECT current_database() nome")).rows[0].nome,
    /^bovitrack_supabase_test_[0-9a-f]{16}$/);

  const loteA = Array.from({ length: 11 }, (_, i) => cadastro(`a${i}`, String(i + 1).padStart(4, "0")));
  const loteB = Array.from({ length: 11 }, (_, i) => cadastro(`b${i}`, String(i + 101).padStart(4, "0")));
  const autorizada = await autorizar(req(ana), propriedade.id, [loteA, loteB]);
  const rota = caminho(propriedade.id, autorizada.id);
  const primeiro = await chamar(ana, rota, 200, "GET");
  assert.deepEqual(primeiro.operacao, autorizada.id);
  assert.equal(primeiro.estado, "AUTORIZADA");
  assert.equal(primeiro.revisao, autorizada.revisao);
  assert.equal(primeiro.totais.candidatos, 22);
  assert.equal(primeiro.totais.porSituacao.NAO_PROCESSADO, 22);
  assert.equal(primeiro.recuperacao.ultimo, null);
  assert.equal(primeiro.recuperacao.proximo, 1);
  assert.equal(primeiro.recuperacao.resultado, "NAO_COMPROVADO");
  assert.equal(primeiro.pagina.numero, 1);
  assert.equal(primeiro.pagina.itens.length, 20);
  assert.equal(primeiro.pagina.temMais, true);
  assert.equal(primeiro.pagina.itens[0].brinco, "0001");
  const invisivel = await chamar(bia, rota, 404, "GET");
  assert.equal(invisivel.codigo, "OPERACAO_INDISPONIVEL");

  const segunda = await chamar(ana, caminho(propriedade.id, autorizada.id, "pagina=2"), 200, "GET");
  assert.equal(segunda.pagina.itens.length, 2);
  assert.equal(segunda.pagina.temMais, false);
  assert.deepEqual(segunda.pagina.itens.map(i => i.idLocal), ["b9", "b10"]);
  assert.equal(new Set([...primeiro.pagina.itens, ...segunda.pagina.itens].map(i => i.idLocal)).size, 22);
  const repetida = await chamar(ana, caminho(propriedade.id, autorizada.id, "pagina=1"), 200, "GET");
  assert.deepEqual(repetida, primeiro, "repetir a mesma página deve devolver a mesma fotografia");

  // O executor real grava e confirma o primeiro lote; consulta com a versão anterior
  // deve obrigar o cliente a reconciliar, sem retornar uma página misturada.
  const anterior = primeiro.versao;
  await executar(req(ana), autorizada.id, autorizada.revisao, 1);
  const conflito = await chamar(ana, caminho(propriedade.id, autorizada.id, `pagina=2&versao=${anterior}`), 409, "GET");
  assert.equal(conflito.codigo, "VERSAO_ALTERADA");
  assert.notEqual(conflito.versao, anterior);
  const parcial = await chamar(ana, caminho(propriedade.id, autorizada.id, `pagina=1&versao=${conflito.versao}`), 200, "GET");
  assert.equal(parcial.estado, "PARCIAL");
  assert.equal(parcial.recuperacao.ultimo, 1);
  assert.equal(parcial.recuperacao.proximo, 2);
  assert.equal(parcial.totais.candidatos, 22);
  assert.equal(parcial.totais.porSituacao.CRIADO, 11);
  assert.equal(parcial.totais.porSituacao.NAO_PROCESSADO, 11);
  assert.equal(parcial.pagina.itens.filter(i => i.classificacao === "CRIADO").length, 11);
  assert.equal(parcial.pagina.itens.filter(i => i.classificacao === "NAO_PROCESSADO").length, 9);
  assert.equal((await consultar(req(ana), autorizada.id, autorizada.revisao, 2)).recibo, null);
  assert.equal((await chamar(ana, caminho(propriedade.id, autorizada.id), 200, "GET")).totais.porSituacao.CRIADO, 11,
    "consultas não podem executar o lote seguinte");

  const ultima = await chamar(ana, caminho(propriedade.id, autorizada.id, `pagina=2&versao=${parcial.versao}`), 200, "GET");
  assert.deepEqual(ultima.pagina.itens.map(i => i.idLocal), segunda.pagina.itens.map(i => i.idLocal));
  await executar(req(ana), autorizada.id, autorizada.revisao, 2);
  const concluida = await chamar(ana, caminho(propriedade.id, autorizada.id), 200, "GET");
  assert.equal(concluida.estado, "CONCLUIDA");
  assert.equal(concluida.recuperacao.ultimo, 2);
  assert.equal(concluida.recuperacao.proximo, null);
  assert.equal(concluida.totais.porSituacao.CRIADO, 22);
  assert.equal(concluida.totaisCompletos, true);
  assert.equal(concluida.pagina.temMais, true);

  // Perda da resposta depois do COMMIT: o recibo permanece fonte da verdade.
  const perdaId = await preparar(req(ana), propriedade.id,
    [[cadastro("perda", "0012")]]);
  const perdida = await aceitar(req(ana), perdaId);
  const original = Client.prototype.query;
  let comitou = false;
  const espiao = mock.method(Client.prototype, "query", async function (sql, ...args) {
    const resultado = await original.call(this, sql, ...args);
    if (this.user === login && sql === "COMMIT" && !comitou) {
      comitou = true;
      throw new Error("resposta sintética perdida após COMMIT");
    }
    return resultado;
  });
  try {
    await assert.rejects(executar(req(ana), perdaId, perdida.revisao, 1), { codigo: "RESULTADO_DESCONHECIDO" });
  } finally { espiao.mock.restore(); }
  assert.equal(comitou, true);
  const recuperado = await chamar(ana, caminho(propriedade.id, perdaId), 200, "GET");
  assert.equal(recuperado.estado, "CONCLUIDA");
  assert.equal(recuperado.recuperacao.ultimo, 1);
  assert.equal(recuperado.recuperacao.proximo, null);
  assert.equal(recuperado.totais.porSituacao.CRIADO, 1);
  assert.equal(recuperado.pagina.itens[0].brinco, "0012");
  const recibo = await consultar(req(ana), perdaId, perdida.revisao, 1);
  assert.deepEqual(await executar(req(ana), perdaId, perdida.revisao, 1), recibo.recibo);
  assert.equal((await chamar(ana, caminho(propriedade.id, perdaId), 200, "GET")).totais.porSituacao.CRIADO, 1);

  // Uma leitura feita antes do COMMIT não pode transformar ausência de recibo em rollback comprovado.
  const emCursoId = await preparar(req(ana), propriedade.id, [[cadastro("curso", "0013")]]);
  const emCurso = await aceitar(req(ana), emCursoId);
  const commitPausado = Promise.withResolvers();
  const liberarCommit = Promise.withResolvers();
  let pausou = false;
  const pausa = mock.method(Client.prototype, "query", async function (sql, ...args) {
    if (this.user === login && sql === "COMMIT" && !pausou) {
      pausou = true;
      commitPausado.resolve();
      await liberarCommit.promise;
    }
    return original.call(this, sql, ...args);
  });
  const execucaoPendente = executar(req(ana), emCursoId, emCurso.revisao, 1);
  try {
    await commitPausado.promise;
    const durante = await chamar(ana, caminho(propriedade.id, emCursoId), 200, "GET");
    assert.equal(durante.estado, "AUTORIZADA");
    assert.equal(durante.recuperacao.ultimo, null);
    assert.equal(durante.recuperacao.resultado, "NAO_COMPROVADO");
    assert.equal(durante.totais.porSituacao.NAO_PROCESSADO, 1);
  } finally {
    liberarCommit.resolve();
    pausa.mock.restore();
  }
  await execucaoPendente;
  assert.equal((await chamar(ana, caminho(propriedade.id, emCursoId), 200, "GET")).totais.porSituacao.CRIADO, 1);

  // Outro proprietário/propriedade e versão ausente são deliberadamente invisíveis.
  const alheia = await chamar(bia, caminho(outra.id, autorizada.id), 404, "GET");
  assert.equal(alheia.codigo, "OPERACAO_INDISPONIVEL");
  assert.equal((await chamar(ana, caminho(propriedade.id, autorizada.id, "pagina=99"), 200, "GET")).pagina.itens.length, 0);

  console.log("OK 5.5 relatório: autorização, paginação estável, versão, parcial/concluída, isolamento e perda após COMMIT");
  await revisarEReter(ctx, req);
  await verificarVolume(ctx, req);
};

async function revisarEReter(ctx, req) {
  const { ana,bia,outra,propriedade,fixture,chamar,snapshot,iniciarSessao } = ctx;
  const { randomUUID } = require("node:crypto");
  const { comAtorSupabase } = require("../database/contextoRls");
  const op = require("../services/operacoesImportacao");
  const { cadastro,peso,dose } = require("./importacao-controles-integration").fixtures;
  const a = req(ana), prop = propriedade.id;
  const ler = (id,q="",status=200) => chamar(ana,caminho(prop,id,q),status);
  const { rows:[animal] } = await fixture.query(
    "UPDATE animais SET numero_brinco='RREF' WHERE propriedade_id=$1 AND numero_brinco IS NULL RETURNING id",[prop]);
  const ref = { idLocal:"ref",tipo:"animal",numero_brinco:"RREF",dados:{ nome:"Fixture" } };
  const ignorado = { idLocal:"ign",tipo:"indefinido",ignorado:true };
  const misto = await autorizar(a,prop,[[ref,dose("refv","RREF"),ignorado],[cadastro("novo","RNOVO")]]);
  let antes = await snapshot();
  const inicial = await ler(misto.id);
  assert.deepEqual(Object.values(inicial.totais.porSituacao).reduce((x,y)=>x+y),4);
  assert.equal(inicial.totais.porSituacao.IGNORADO,1);
  assert.deepEqual(await snapshot(),antes);
  await executar(a,misto.id,1,1);
  const antesFalha = await snapshot();
  const original = Client.prototype.query;
  const fault = mock.method(Client.prototype,"query",async function (sql,...args) {
    const resultado = await original.call(this,sql,...args);
    if (this.user===ctx.login && sql.includes("INSERT INTO animais")) throw new Error("reversão sintética");
    return resultado;
  });
  try { await assert.rejects(executar(a,misto.id,1,2),{ codigo:"FALHA_TRANSITORIA" }); }
  finally { fault.mock.restore(); }
  assert.deepEqual(await snapshot(),antesFalha);
  const parcial = await ler(misto.id);
  assert.equal(parcial.totais.porSituacao.REFERENCIA_EXISTENTE,1);
  assert.equal(parcial.totais.porSituacao.CRIADO,1);
  assert.equal(parcial.totais.porSituacao.IGNORADO,1);
  assert.equal(parcial.totais.porSituacao.NAO_PROCESSADO,1);
  assert.equal(parcial.pagina.itens.find(i=>i.idLocal==="ref").animalId,animal.id);
  assert.equal(parcial.recuperacao.ultimo,1);
  assert.equal(parcial.recuperacao.proximo,2);
  assert.equal(parcial.recuperacao.resultado,"NAO_COMPROVADO");

  // A ocupação do brinco mudou o saldo autenticado após o aceite.
  await chamar(ana,"/animais",201,"POST",{
    numero_brinco:"RNOVO",nome:"Outro",especie:"Bovino",sexo:"F",propriedade_id:prop,
  });
  antes = await snapshot();
  await assert.rejects(executar(a,misto.id,1,2),{ codigo:"REVISAO_NECESSARIA" });
  const revisar = await ler(misto.id);
  assert.notEqual(revisar.versao,parcial.versao);
  assert.equal(revisar.recuperacao.acao,"NOVA_REVISAO");
  assert.equal(revisar.recuperacao.loteBloqueado,2);
  assert.equal(revisar.recuperacao.proximo,null);
  assert.equal(revisar.totais.porSituacao.REVISAO_NECESSARIA,1);
  assert.ok(revisar.pagina.itens.find(i=>i.idLocal==="novo").motivos.length);
  assert.deepEqual(await snapshot(),antes);

  await op.invalidar(a,misto.id);
  await require("../scripts/limpar-importacoes-locais")(fixture);
  const retido = await ler(misto.id);
  assert.equal(retido.estado,"INVALIDADA");
  assert.equal(retido.totaisCompletos,true);
  assert.equal(retido.detalhesDoPlanoDisponiveis,false);
  assert.equal(retido.totais.candidatos,4);
  assert.equal(retido.totais.porSituacao.NAO_PROCESSADO,1);
  const recibo = await ler(misto.id,"lote=1");
  assert.equal(recibo.recuperacao.resultado,"CONFIRMADO");
  assert.equal(recibo.totais.candidatos,3);
  assert.equal(recibo.pagina.itens.find(i=>i.idLocal==="ref").animalId,animal.id);
  assert.equal((await ler(misto.id,"lote=2")).pagina.itens.length,0);
  assert.deepEqual(await snapshot(),antes);

  const vencido = await autorizar(a,prop,[[cadastro("v","RVENC")],[cadastro("p","RPEND")]]);
  await executar(a,vencido.id,1,1);
  await fixture.query("UPDATE bovitrack_app.importacoes SET expira_em=now()-interval '1 second' WHERE id=$1",[vencido.id]);
  const expirado = await ler(vencido.id,"lote=1");
  assert.equal(expirado.estado,"EXPIRADA");
  assert.equal(expirado.recuperacao.proximo,null);
  assert.equal(expirado.recuperacao.resultado,"CONFIRMADO");
  assert.equal((await ler(vencido.id)).totais.candidatos,2);

  const sessao = randomUUID();
  const antigo = await autorizar(a,prop,[[cadastro("r","RSUP")]],sessao);
  const token = ana.token;
  await iniciarSessao(fixture,ana,"oauth");
  assert.equal((await ler(antigo.id,"",404)).codigo,"OPERACAO_INDISPONIVEL");
  await preparar(req(ana),prop,[[cadastro("n","RSUP")]],sessao,2);
  ana.token = token;
  assert.equal((await ler(antigo.id)).estado,"SUPERADA");
  assert.equal((await ler(antigo.id)).recuperacao.proximo,null);

  const outraOp = await autorizar(req(bia),outra.id,[[peso("p","XX"),cadastro("b","XX")]]);
  assert.equal((await chamar(bia,caminho(outra.id,outraOp.id))).totais.candidatos,2);
  assert.equal((await chamar(ana,caminho(outra.id,outraOp.id),404)).codigo,"OPERACAO_INDISPONIVEL");
  await comAtorSupabase(req(bia),async db => {
    assert.equal((await db.query("SELECT 1 FROM bovitrack_app.resumo_lotes_importacao WHERE operacao=$1",[misto.id])).rowCount,0);
  });
  await assert.rejects(comAtorSupabase(a,db=>db.query("DELETE FROM bovitrack_app.resumo_lotes_importacao")),
    { code:"42501" });
  console.log("OK 5.5 saldo revisto, rollback, retenção, sessão, expiração, superação e RLS 009");
}

async function verificarVolume(ctx, req) {
  const { escala } = require("./importacao-controles-integration").fixtures;
  const ator = req(ctx.bia);
  const id = await escala({ ...ctx,propriedade:ctx.outra },ator);
  await aceitar(ator,id);
  await executar(ator,id,1,1);
  let maxBytes = 0;
  const paginas = [];
  const inicio = performance.now();
  for (const pagina of [1,750,751,2,1]) {
    const res = await fetch(ctx.api+caminho(ctx.outra.id,id,"pagina="+pagina+
      (paginas.length ? "&versao="+paginas[0].versao : "")),{
      headers:{ Authorization:"Bearer "+ctx.bia.token }, signal:AbortSignal.timeout(10000),
    });
    assert.equal(res.status,200);
    assert.equal(res.headers.get("cache-control"),"no-store");
    const texto = await res.text();
    maxBytes = Math.max(maxBytes, Buffer.byteLength(texto));
    const dados = JSON.parse(texto);
    assert.equal(dados.totais.candidatos,14997);
    assert.equal(dados.lotes,76);
    assert.equal(dados.totais.porSituacao.CRIADO,198);
    assert.equal(dados.totais.porSituacao.NAO_PROCESSADO,14799);
    assert.equal(dados.totais.porModalidade.animal.total,4999);
    assert.equal(dados.totais.porModalidade.pesagem.total,4999);
    assert.equal(dados.totais.porModalidade.vacinacao.total,4999);
    paginas.push(dados);
  }
  assert.deepEqual(paginas[0],paginas.at(-1));
  assert.equal(paginas[1].pagina.itens.length,17);
  assert.equal(paginas[2].pagina.itens.length,0);
  assert.ok(maxBytes<=92000);
  assert.equal((await consultar(ator,id,1,2)).recibo,null);
  console.log("OK 5.5 escala 5000 linhas, 14997 candidatos, 76 lotes, cinco páginas, bytes máximos",
    maxBytes,"ms total",(performance.now()-inicio).toFixed(1));
}
