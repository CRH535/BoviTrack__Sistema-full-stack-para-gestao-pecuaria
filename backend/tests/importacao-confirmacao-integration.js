// Exclusivo do runner local descartável. Nenhuma rota no app publicado.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { fork } = require("node:child_process");
const { once } = require("node:events");
const { mock } = require("node:test");
const { Client } = require("pg");
const { autenticar } = require("../middleware/autenticacao");
const { comAtorSupabase, identidadeDaRequisicao } = require("../database/contextoRls");
const { lerParte, digest } = require("../services/persistenciaImportacao");
const op = require("../services/operacoesImportacao");
const { apresentar, detalhar, emitir, confirmar, consultarAceite } = require("../services/confirmacaoImportacao");
const { fontes, cadastro, peso, dose, disputar, escala } = require("./importacao-controles-integration").fixtures;

function servidor(perder) {
  const app = require("express")();
  app.use(require("express").json(), autenticar);
  app.post("/:id", async (req, res) => {
    try {
      const retorno = await confirmar(req, req.params.id, req.body);
      if (perder) {
        perder = false;
        return res.destroy();
      }
      res.json(retorno);
    } catch (e) { res.status(409).json({ codigo: e.codigo || "FALHA" }); }
  });
  return app.listen(0, "127.0.0.1");
}

if (require.main === module && process.send && process.env.NODE_ENV === "test") {
  const s = servidor(false);
  s.once("listening", () => process.send(s.address().port));
  process.once("message", () => s.close(async () => {
    await require("../database/pool").end();
    process.disconnect();
  }));
}

async function perdaERetomada(ana, id, entrada) {
  const s = servidor(true);
  const enviar = porta => fetch("http://127.0.0.1:" + porta + "/" + id, {
    method: "POST", headers: { Authorization: "Bearer " + ana.token, "Content-Type": "application/json" },
    body: JSON.stringify(entrada), signal: AbortSignal.timeout(10000),
  });
  let recibo;
  try {
    await once(s, "listening");
    await assert.rejects(enviar(s.address().port), /fetch failed/);
    const resposta = await enviar(s.address().port);
    assert.equal(resposta.status, 200);
    recibo = await resposta.json();
    assert.equal(recibo.estado, "CONFIRMADA");
  } finally { await new Promise(resolve => s.close(resolve)); }
  const filho = fork(__filename, [], { stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
  try {
    const [porta] = await once(filho, "message", { signal: AbortSignal.timeout(10000) });
    const repetida = await enviar(porta);
    assert.equal(repetida.status, 200);
    assert.deepEqual(await repetida.json(), recibo);
  } finally {
    if (filho.connected) {
      const fim = once(filho, "exit");
      filho.send("fim");
      await fim;
    }
  }
  return recibo;
}

const aceitesDaPagina = pagina => pagina.efeitos.flatMap(e => e.aceite ? [e.aceite] : []);
async function decidir(ator, id) {
  const p = await apresentar(ator, id);
  assert.equal(p.estado, "AGUARDA_CONFIRMACAO");
  assert.deepEqual(p.pendencias, []);
  assert.ok(!("desafio" in p));
  const { desafio } = await emitir(ator, id, p.apresentacao);
  const entrada = { acao: "AUTORIZAR_PLANO", revisao: p.revisao, apresentacao: p.apresentacao,
    desafio, aceites: aceitesDaPagina(p.pagina) };
  assert.equal((await consultarAceite(ator, id, entrada)).confirmadaEm, null);
  return { id, entrada, p };
}

module.exports = async function testar(ctx) {
  const { fixture, snapshot, ana, bia, operador, propriedade, outra, idDaSessao, iniciarSessao, pool } = ctx;
  const banco = (await fixture.query("SELECT current_database() AS nome")).rows[0].nome;
  assert.match(banco, /^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const req = conta => ({ usuario: { id: conta.usuario.id, perfil: conta === operador ? "admin" : "usuario" },
    autenticacao: { sessionId: idDaSessao(conta.token) } });
  const a = req(ana), b = req(bia), admin = req(operador);
  const prop = propriedade.id;
  const sql = (texto, params) => fixture.query(texto, params);
  const api = (texto, params, autor = a) => comAtorSupabase(autor, db => db.query(texto, params));
  const recusa = codigo => ({ codigo });
  const novo = () => cadastro("a", "0077");
  async function preparar(itens, ator = a, propriedadeId = prop, sessao, revisao, ajustar) {
    const f = fontes(ator, propriedadeId, itens, sessao, revisao);
    ajustar?.(f);
    const parte = await op.prepararParte(ator, f);
    const { id } = await op.abrir(ator, randomUUID(), [parte]);
    await op.registrarParte(ator, id, 1, parte);
    await op.fechar(ator, id);
    return id;
  }
  const planejar = async (...args) => decidir(a, await preparar(...args));
  const aceitar = (t, extra = {}, autor = a) => confirmar(autor, t.id, { ...t.entrada, ...extra });
  const { rows: [existente] } = await sql("UPDATE animais SET numero_brinco='0012',peso=110 WHERE propriedade_id=$1 RETURNING id", [prop]);
  const { rows: [manual] } = await sql(`INSERT INTO animais(nome,especie,sexo,propriedade_id,numero_brinco,peso)
    VALUES ('Manual','Bovino','F',$1,'012',140) RETURNING id`, [prop]);
  const inicial = await snapshot();
  assert.equal(Object.keys(inicial).length, 11);
  const vacina = inicial.vacinas.find(v => v.usuario_id === ana.usuario.id);
  const verificar = async (nome, antes = inicial) => {
    assert.deepEqual(await snapshot(), antes);
    console.log("OK 11 tabelas idênticas", nome);
  };
  const novoComPeso = novo();
  novoComPeso.dados.peso = 130;
  const simples = await planejar([novoComPeso]);
  assert.equal(simples.p.pagina.efeitos[0].pesoPrevisto, 130);
  assert.equal(simples.entrada.aceites.length, 1);
  const retro = peso("historico", "0012");
  retro.dados.data_pesagem = "2025-12-30";
  const ressincronizar = await planejar([retro]);
  assert.deepEqual(ressincronizar.p.pagina.efeitos[0].avisos, ["RESSINCRONIZACAO_COM_HISTORICO"]);
  assert.equal(ressincronizar.p.pagina.efeitos[0].pesoPrevisto, 100);
  await assert.rejects(aceitar(ressincronizar, { aceites: [] }), recusa("ACEITES_INCOMPATIVEIS"));
  const segunda = peso("pt2", "0077");
  segunda.dados.data_pesagem = "2026-03-02";
  segunda.dados.peso_kg = 365;
  const misto = await planejar([novo(), peso("pt", "0077"), segunda, dose("vt", "0077"),
    { idLocal: "ref", tipo: "animal", numero_brinco: "0012", dados: { nome: "Fixture" } },
    peso("p", "0012"), dose("v", "0012"), peso("pm", "012"),
    { idLocal: "i", tipo: "indefinido", ignorado: true }], a, prop, undefined, 1, f => {
    const reg = f.evidencias.registros.get("v");
    reg.origem.aplicacaoIncerta = true;
    reg.exigencias = ["produto", "identidade"];
    const decisao = { idLocal: "v", propriedadeId: prop, sessao: f.contexto.sessao,
      revisao: 1, brinco: "0012", destino: existente.id };
    const produto = { codigo: "IDENTIFICADA", id: vacina.id, nome: vacina.nome, fabricante: vacina.fabricante };
    reg.decisoes.push({ ...decisao, tipo: "identidade" }, { ...decisao, tipo: "produto", produto },
      { ...decisao, tipo: "aplicacao", produto, data: "2026-03-01" });
  });
  assert.deepEqual(misto.p.totais, { quantidade: 9, ativos: 8, acoes: 7, ignorados: 1, referencias: 1,
    novos: 1, existentes: 2, animaisUnicos: 3, pesagens: 4, vacinacoes: 2, efeitos: 3, aceitesObrigatorios: 3 });
  assert.equal(misto.p.propriedade.nome, propriedade.nome);
  const pagina = await detalhar(a, misto.id, 1);
  assert.equal(pagina.registros.at(-1).classificacao, "IGNORADO");
  assert.equal(pagina.efeitos.find(e => e.novo).pesoPrevisto, 365);
  const anterior = pagina.efeitos.find(e => e.destino === manual.id);
  assert.equal(anterior.pesoAtual, 140);
  assert.ok(anterior.avisos.includes("SUBSTITUICAO_PESO_MANUAL"));
  await assert.rejects(detalhar(a, misto.id, 2), recusa("PARTE_INESPERADA"));
  console.log("OK A-G totais", misto.p.totais);
  const exigidos = misto.entrada.aceites;
  for (const aceites of [[], exigidos.slice(1), [...exigidos, digest("extra")],
    [simples.entrada.aceites[0], ...exigidos.slice(1)]]) {
    await assert.rejects(aceitar(misto, { aceites }), recusa("ACEITES_INCOMPATIVEIS"));
  }
  await assert.rejects(aceitar(misto, { aceites: [...exigidos,exigidos[0]] }), recusa("ACEITES_INVALIDOS"));
  const persistida = await aceitar(misto, { aceites: [...exigidos].reverse() });
  assert.deepEqual(await aceitar(misto), persistida);
  assert.deepEqual(await consultarAceite(a, misto.id), persistida);
  await assert.rejects(emitir(a, misto.id, misto.p.apresentacao), recusa("OPERACAO_JA_CONFIRMADA"));
  console.log("OK H I equivalência exata e confirmação persistida");
  await verificar("apresentação e aceite");

  const incompleta = await op.abrir(a, randomUUID(), [await op.prepararParte(a, fontes(a, prop, [novo()]))]);
  await assert.rejects(apresentar(a, incompleta.id), recusa("PREPARACAO_INCOMPLETA"));
  await assert.rejects(confirmar(a, incompleta.id, simples.entrada), recusa("PREPARACAO_INCOMPLETA"));
  const rascunho = randomUUID();
  const velha = await planejar([novo()], a, prop, rascunho, 1);
  const nova = await planejar([novo()], a, prop, rascunho, 2);
  await assert.rejects(aceitar(velha), recusa("REVISAO_SUPERADA"));
  await assert.rejects(confirmar(a, nova.id, velha.entrada), recusa("REVISAO_INCOMPATIVEL"));
  await assert.rejects(emitir(a, nova.id, velha.p.apresentacao), recusa("APRESENTACAO_ALTERADA"));
  await assert.rejects(confirmar(a, simples.id, { confirmado: true }), recusa("CONFIRMACAO_INVALIDA"));
  await assert.rejects(aceitar(simples, { apresentacao: digest("outra") }), recusa("CONFIRMACAO_INVALIDA"));
  await assert.rejects(aceitar(simples, { totais: {} }), recusa("CONFIRMACAO_INVALIDA"));
  await assert.rejects(aceitar(simples, { desafio: undefined }), recusa("CONFIRMACAO_INVALIDA"));
  const manualFalsa = [Date.now()+10000, "a".repeat(32), "b".repeat(64)].join(".");
  await assert.rejects(aceitar(simples, { desafio: manualFalsa }), recusa("CONFIRMACAO_INVALIDA"));
  const futuro = Date.now() + 601000;
  const relogio = mock.method(Date, "now", () => futuro);
  try {
    await assert.rejects(aceitar(simples), recusa("CONFIRMACAO_EXPIRADA"));
    assert.deepEqual(await aceitar(misto), persistida);
  } finally { relogio.mock.restore(); }
  console.log("OK N O P Y incompleta, revisão, finalidade, expiração e recibo");

  for (const estranho of [b, admin]) {
    await assert.rejects(aceitar(simples, {}, estranho), recusa("OPERACAO_INDISPONIVEL"));
    await assert.rejects(consultarAceite(estranho, misto.id), recusa("OPERACAO_INDISPONIVEL"));
  }
  await assert.rejects(preparar([novo()], a, outra.id), recusa("PROPRIEDADE_INDISPONIVEL"));
  const comoAdmin = await decidir(admin, await preparar([novo(), dose("v", "0077")], admin, outra.id));
  assert.equal(comoAdmin.p.pagina.registros[1].produto.id, inicial.vacinas.find(v => v.usuario_id === bia.usuario.id).id);
  await assert.rejects(aceitar(comoAdmin, { desafio: simples.entrada.desafio }, admin), recusa("CONFIRMACAO_INVALIDA"));
  assert.equal((await aceitar(comoAdmin, {}, admin)).estado, "CONFIRMADA");
  await iniciarSessao(fixture, ana, "oauth");
  await assert.rejects(aceitar(simples, {}, req(ana)), recusa("OPERACAO_INDISPONIVEL"));
  await sql("UPDATE auth.sessions SET not_after=now() WHERE id=$1", [a.autenticacao.sessionId]);
  await assert.rejects(aceitar(simples), recusa("SESSAO_INVALIDA"));
  await sql("UPDATE auth.sessions SET not_after=NULL WHERE id=$1", [a.autenticacao.sessionId]);
  console.log("OK Q R S autor, sessão, titular e administrador");

  const bloqueio = "WHERE id=$1 FOR UPDATE";
  const dupla = await planejar([novo()]);
  const segundaEmissao = await decidir(a, dupla.id);
  const [primeiro, segundo] = await disputar(ctx, bloqueio, () => aceitar(dupla), () => aceitar(dupla));
  assert.ifError(primeiro.erro);
  assert.ifError(segundo.erro);
  assert.equal(primeiro.valor.estado, "CONFIRMADA");
  assert.deepEqual(primeiro.valor, segundo.valor);
  await assert.rejects(aceitar(segundaEmissao), recusa("TENTATIVA_INCOMPATIVEL"));
  assert.deepEqual(await consultarAceite(a, dupla.id), primeiro.valor);
  const viaHttp = await decidir(req(ana), await preparar([novo()], req(ana)));
  const recuperada = await perdaERetomada(ana, viaHttp.id, viaHttp.entrada);
  assert.deepEqual(recuperada, await consultarAceite(req(ana), viaHttp.id, viaHttp.entrada));
  console.log("OK T U V concorrência, perda HTTP após commit, reinício com pool novo");
  for (const invalidarAntes of [true, false]) {
    const t = await planejar([novo()]);
    const invalidar = () => op.invalidar(a, t.id), confirmarAgora = () => aceitar(t);
    const [um, dois] = await disputar(ctx, bloqueio, ...(
      invalidarAntes ? [invalidar, confirmarAgora] : [confirmarAgora, invalidar]));
    assert.ifError(um.erro);
    if (invalidarAntes) assert.equal(dois.erro.codigo, "OPERACAO_INVALIDADA");
    else {
      assert.equal(um.valor.estado, "CONFIRMADA");
      assert.equal(dois.valor.estado, "INVALIDADA");
    }
    await assert.rejects(aceitar(t), recusa("OPERACAO_INVALIDADA"));
    const r = await sql("SELECT aceite_ref IS NOT NULL AS aceitou FROM bovitrack_app.importacoes WHERE id=$1", [t.id]);
    assert.equal(r.rows[0].aceitou, !invalidarAntes);
  }
  const falha = await planejar([novo()]);
  const original = Client.prototype.query;
  const simulacao = mock.method(Client.prototype, "query", async function (texto, ...args) {
    const r = await original.call(this, texto, ...args);
    if (this.user === ctx.login && texto.includes("SELECT bovitrack_app.confirmar_importacao(")) {
      throw new Error("rollback do aceite");
    }
    return r;
  });
  try { await assert.rejects(aceitar(falha), /rollback do aceite/); }
  finally { simulacao.mock.restore(); }
  assert.equal((await consultarAceite(a, falha.id)).confirmadaEm, null);
  assert.equal((await aceitar(falha)).estado, "CONFIRMADA");
  console.log("OK W X invalidação nos dois sentidos e rollback após a assinatura SQL");

  const negada = { code: "42501" }, transicao = { code: "23514" };
  const altera = "UPDATE bovitrack_app.importacoes SET estado='CONFIRMADA' WHERE id=$1";
  for (const id of [incompleta.id, simples.id, misto.id]) await assert.rejects(api(altera, [id]), transicao);
  await assert.rejects(api("UPDATE bovitrack_app.importacoes SET plano=repeat('1',64) WHERE id=$1", [misto.id]), transicao);
  await assert.rejects(api("UPDATE bovitrack_app.importacoes SET aceite_ref=NULL WHERE id=$1", [misto.id]), negada);
  await assert.rejects(api("SELECT chave FROM bovitrack_app.chave_aceite_importacao"), negada);
  await assert.rejects(api(`SELECT bovitrack_app.confirmar_importacao($1,1,repeat('0',64),repeat('1',64),
     repeat('2',64),$2,decode(repeat('3',64),'hex'))`, [simples.id, Date.now()+60000]), transicao);
  const papel = await api(`SELECT current_user AS papel, row_security_active('bovitrack_app.importacoes') AS rls,
    has_function_privilege('anon','bovitrack_app.confirmar_importacao(uuid,integer,text,text,text,bigint,bytea)','EXECUTE') AS anon,
    has_function_privilege('authenticated','bovitrack_app.confirmar_importacao(uuid,integer,text,text,text,bigint,bytea)','EXECUTE') AS navegador,
    (SELECT count(*)::int FROM bovitrack_app.importacoes WHERE id=$1) AS visiveis`, [misto.id], b);
  assert.deepEqual(papel.rows[0], { papel: "bovitrack_api", rls: true, anon: false, navegador: false, visiveis: 0 });
  await sql("UPDATE bovitrack_app.importacoes SET expira_em=now()-interval '1 second' WHERE id=$1", [dupla.id]);
  await assert.rejects(aceitar(dupla), recusa("OPERACAO_EXPIRADA"));
  assert.equal((await op.consultar(a, dupla.id)).estado, "EXPIRADA");
  console.log("OK Z AA AB", papel.rows[0]);
  await verificar("estados, isolamento, concorrência e recuperação");

  // Mutações exclusivas da fixture, fora das chamadas de importação.
  const divergente = await planejar([peso("p", "012")]);
  await sql("UPDATE animais SET peso=160 WHERE id=$1", [manual.id]);
  let alterado = await snapshot();
  await assert.rejects(aceitar(divergente), recusa("REVISAO_NECESSARIA"));
  assert.equal((await apresentar(a, misto.id)).apresentacao, null);
  assert.ok((await detalhar(a, misto.id, 1)).registros.some(i => i.motivos.some(m => m.codigo === "PREVISAO_ALTERADA")));
  assert.deepEqual(await consultarAceite(a, misto.id), persistida);
  await verificar("J AC peso mudou antes e depois do aceite, recibo histórico preservado", alterado);
  await sql("UPDATE animais SET peso=140 WHERE id=$1", [manual.id]);

  const doseExistente = await planejar([dose("d", "0012")]);
  await sql("UPDATE vacinas SET fabricante='Alterado' WHERE id=$1", [vacina.id]);
  alterado = await snapshot();
  await assert.rejects(aceitar(doseExistente), recusa("REVISAO_NECESSARIA"));
  await verificar("L produto mudou", alterado);
  await sql("UPDATE vacinas SET fabricante=NULL WHERE id=$1", [vacina.id]);
  const { rows: [homonima] } = await sql(
    "INSERT INTO vacinas(nome,usuario_id,fabricante) VALUES ('Fixture',$1,'Sul') RETURNING id", [ana.usuario.id]);
  alterado = await snapshot();
  await assert.rejects(aceitar(doseExistente), recusa("REVISAO_NECESSARIA"));
  await verificar("L catálogo ambíguo", alterado);
  await sql("DELETE FROM vacinas WHERE id=$1", [homonima.id]);

  const { rows: [repetida] } = await sql(`INSERT INTO vacinacoes(animal_id,vacina_id,data_aplicacao)
    VALUES($1,$2,'2026-03-01') RETURNING id`, [existente.id, vacina.id]);
  alterado = await snapshot();
  await assert.rejects(aceitar(doseExistente), recusa("REVISAO_NECESSARIA"));
  await verificar("M duplicidade histórica", alterado);
  await sql("DELETE FROM vacinacoes WHERE id=$1", [repetida.id]);

  const criarExterno = async () => (await sql(`INSERT INTO animais(nome,especie,sexo,propriedade_id,numero_brinco)
    VALUES('Externo','Bovino','F',$1,'0999') RETURNING id`, [prop])).rows[0].id;
  const removido = await criarExterno();
  const alvo = await planejar([peso("p","0999")]);
  await sql("DELETE FROM animais WHERE id=$1", [removido]);
  await assert.rejects(aceitar(alvo), recusa("IDENTIDADE_ALTERADA"));
  const recriado = await criarExterno();
  assert.notEqual(recriado, removido);
  alterado = await snapshot();
  await assert.rejects(aceitar(alvo), recusa("IDENTIDADE_ALTERADA"));
  await verificar("K novo ID com mesmo brinco", alterado);
  await sql("DELETE FROM animais WHERE id=$1", [recriado]);
  // O brinco de um animal novo não tem linha a bloquear. Intercalar um
  // cadastro de outra conexão depois da comparação e antes do aceite SQL.
  const tardia = await planejar([cadastro("novo", "0999")]);
  let tardio;
  const inserir = mock.method(Client.prototype, "query", async function (texto, ...args) {
    if (this.user === ctx.login && texto.includes("SELECT bovitrack_app.confirmar_importacao(")) {
      tardio = await criarExterno();
    }
    return original.call(this, texto, ...args);
  });
  try { await assert.rejects(aceitar(tardia), recusa("REVISAO_NECESSARIA")); }
  finally { inserir.mock.restore(); }
  assert.ok(tardio);
  assert.equal((await consultarAceite(a, tardia.id)).confirmadaEm, null);
  await sql("DELETE FROM animais WHERE id=$1", [tardio]);
  console.log("OK K brinco ocupado depois da leitura, antes da transição");
  await verificar("fixtures externas desfeitas");

  await testarVolume(ctx, a);
  await verificar("AD escala e repetição");
  assert.equal(pool.waitingCount, 0);
  assert.equal(pool.totalCount, pool.idleCount);
  console.log("OK A-AD, pool livre");
};

async function testarVolume(ctx, a) {
  const id = await escala(ctx, a);
  const medir = async (nome, fn) => {
    const inicio = performance.now();
    const resultado = await fn();
    console.log("AD", nome, "ms", (performance.now() - inicio).toFixed(1));
    return resultado;
  };
  const lotes = (await op.consultar(a, id)).partes;
  assert.equal(lotes, 76);
  await medir("recuperação integral sem nova conferência", () => comAtorSupabase(a, async db => {
    await db.query("SET TRANSACTION READ ONLY");
    let total = 0;
    for (let n = 1; n <= lotes; n++) {
      total += (await lerParte(db, identidadeDaRequisicao(a), id, n)).selecao.itens.length;
    }
    assert.equal(total, 14997);
  }));
  await medir("revalidação integral incluindo recuperação", () => op.verificarCompletude(a, id));
  const p = await medir("apresentar", () => apresentar(a, id));
  assert.equal(p.totais.animaisUnicos, 4999);
  assert.equal(p.totais.aceitesObrigatorios, 4999);
  assert.equal(p.totais.quantidade, 14997);
  assert.equal(p.pagina.registros.length, 198);
  const aceites = aceitesDaPagina(p.pagina);
  let volume = Buffer.byteLength(JSON.stringify(p));
  await medir("demais páginas", async () => {
    for (let n = 2; n <= lotes; n++) {
      const pagina = await detalhar(a, id, n);
      assert.equal(pagina.plano, p.plano);
      aceites.push(...aceitesDaPagina(pagina));
      volume = Math.max(volume, Buffer.byteLength(JSON.stringify(pagina)));
    }
  });
  assert.equal(new Set(aceites).size, 4999);
  const { desafio } = await medir("preparação do desafio", () => emitir(a, id, p.apresentacao));
  const decisao = { acao: "AUTORIZAR_PLANO", revisao: p.revisao, apresentacao: p.apresentacao, desafio, aceites };
  console.log("AD bytes maior página", volume, "entrada interna", Buffer.byteLength(JSON.stringify(decisao)));
  const salvo = await medir("registro com revalidação sob lock", () => confirmar(a, id, decisao));
  assert.equal(salvo.estado, "CONFIRMADA");
  assert.deepEqual(await medir("reenvio", () => confirmar(a, id, decisao)), salvo);
  assert.deepEqual(await medir("consulta repetida", () => consultarAceite(a, id, decisao)), salvo);
}
