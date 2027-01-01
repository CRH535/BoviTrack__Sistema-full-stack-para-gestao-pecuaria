// Exclusivo do runner descartável: node scripts/test-supabase-isolated.cjs --eventos
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const { fork } = require("node:child_process");
const { once } = require("node:events");
const { ServerResponse } = require("node:http");
const { Client } = require("pg");
const { disputas } = require("./bloqueios-rebanho-integration");
const { comAtorSupabase } = require("../database/contextoRls");
const { estabilizarImportacao } = require("../services/bloqueiosRebanho");
const { conferirLote } = require("../services/importacaoRebanho");
const { criarPesagem } = require("../services/criarPesagem");
const { criarVacinacao } = require("../services/criarVacinacao");

const aviso = "EVENTO_IMPORTADO_SEMELHANTE";
const invalida = "CONFIRMACAO_EVENTO_INVALIDA";
const utilizada = "CONFIRMACAO_EVENTO_UTILIZADA";

if (require.main === module && process.send && process.env.NODE_ENV === "test") {
  const { app, pool } = require("../app");
  const servidor = app.listen(0, "127.0.0.1", () => process.send(servidor.address().port));
  process.once("message", () => servidor.close(async () => {
    await pool.end();
    process.disconnect();
  }));
}

module.exports = async function testar({ fixture, snapshot, chamar, ana, bia, operador,
  propriedade, idDaSessao, iniciarSessao, login, pool, api }) {
  const banco = (await fixture.query("SELECT current_database() AS nome")).rows[0].nome;
  assert.match(banco, /^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const url = new URL(process.env.BOVITRACK_TEST_POSTGRES_URL);
  url.pathname = "/" + banco;
  const adaptador = new Client({ connectionString: url.href });
  const disputar = disputas(fixture, login, adaptador);
  const transacao = (fn, conta = ana) => comAtorSupabase({
    usuario: { id: conta.usuario.id, perfil: "usuario" },
    autenticacao: { sessionId: idDaSessao(conta.token) },
  }, fn);
  async function enviar(rota, dados, { conta = ana, metodo = "POST", status = 409, prova, codigo, base = api } = {}) {
    const resposta = await fetch(base + rota, {
      method: metodo, headers: { Authorization: "Bearer " + conta.token, "Content-Type": "application/json",
        ...(prova !== undefined && { "X-Confirmacao-Evento": prova }) },
      body: JSON.stringify(dados), signal: AbortSignal.timeout(10000),
    });
    const corpo = await resposta.json();
    if (resposta.status !== status || (codigo && corpo.codigo !== codigo)) {
      console.log("DIVERGENCIA", rota, status, resposta.status, codigo, corpo.codigo);
    }
    assert.equal(resposta.status, status);
    if (codigo) assert.equal(corpo.codigo, codigo);
    return corpo;
  }
  const recibos = async () => (await fixture.query(
    "SELECT count(*)::int AS n FROM bovitrack_app.confirmacoes_eventos")).rows[0].n;
  const estado = async () => ({ ...await snapshot(), recibos: await recibos() });
  await fixture.query("UPDATE animais SET numero_brinco='0012'");
  const inicial = await snapshot();
  const [a, externo] = inicial.animais;
  const [v, alheia] = inicial.vacinas;
  const { animal: b } = await chamar(ana, "/animais", 201, "POST", {
    nome: "Segundo", especie: "Bovino", sexo: "F", propriedade_id: propriedade.id, numero_brinco: "012",
  });
  const { rows: [op] } = await fixture.query(`INSERT INTO bovitrack_app.importacoes
    (autor,propriedade,titular,perfil,sessao_ref,rascunho,chave,contrato,revisao,abertura,manifesto,expira_em)
    VALUES ($1,$2,$1,'usuario',repeat('a',64),repeat('b',64),gen_random_uuid(),1,1,repeat('c',64),
      '[{}]',now()+interval '1 hour') RETURNING id`, [ana.usuario.id, propriedade.id]);
  const alvo = { propriedadeId: propriedade.id, titular: ana.usuario.id, animais: [a], produtos: [] };

  // Somente fixture. A criação e os bloqueios passam pela role real.
  // Apenas o vínculo de origem precisa do privilégio da fixture, na mesma transação.
  async function importarFixture(dados) {
    const db = adaptador;
    await db.query("BEGIN");
    try {
      await db.query("SET LOCAL ROLE bovitrack_api");
      await db.query("SELECT set_config('request.jwt.claims',$1,true)", [JSON.stringify({
        sub: ana.usuario.id, perfil: "usuario", session_id: idDaSessao(ana.token), finalidade: "dominio",
      })]);
      const ator = (await db.query("SELECT id,perfil FROM bovitrack_app.ator_atual()")).rows[0];
      await estabilizarImportacao(db, ator, { ...alvo, produtos: dados.vacina_id ? [dados.vacina_id] : [] });
      const { pesagem, vacinacao } = dados.vacina_id ? await criarVacinacao(db, ator, dados)
        : await criarPesagem(db, ator, a.id, dados);
      await db.query("RESET ROLE");
      await db.query("INSERT INTO bovitrack_app.origens_eventos(operacao,pesagem,vacinacao) VALUES($1,$2,$3)",
        [op.id, pesagem?.id, vacinacao?.id]);
      await db.query("COMMIT");
      return pesagem || vacinacao;
    } catch (erro) {
      await db.query("ROLLBACK");
      throw erro;
    }
  }

  const rota = "/animais/" + a.id + "/pesagens";
  const vacina = "/vacinacoes";
  const medida = (peso_kg, data_pesagem = "2026-05-01") =>
    ({ peso_kg, data_pesagem, tipo_pesagem: "ROTINA", metodo: "BALANCA" });
  const peso = medida(150.01);
  const dose = { animal_id: a.id, vacina_id: v.id, data_aplicacao: "2026-05-01" };
  const criar = { status: 201 };
  const editar = { metodo: "PUT", status: 200 };
  const conflito = { codigo: aviso };
  const tentar = (prova, codigo = invalida) => ({ prova, codigo });
  await adaptador.connect();
  try {
    await enviar(rota, medida(100, "2026-01-01"), criar);
    await enviar(vacina, { ...dose, data_aplicacao: "2026-01-01" }, criar);
    console.log("OK A B AA manuais anteriores equivalentes aceitos");
    const [importada, alerta] = await disputar("importada-peso",
      () => importarFixture(medida(150.005)), () => enviar(rota, peso, conflito));
    assert.equal(Number(importada.peso_kg), 150.01);
    assert.equal(alerta.existentes.length, 1);
    assert.equal(alerta.animal.brinco, "0012");
    assert.equal(pool.idleCount, pool.totalCount);
    assert.equal((await fixture.query(`SELECT pid FROM pg_stat_activity WHERE usename=$1
      AND datname=current_database() AND xact_start IS NOT NULL`, [login])).rowCount, 0);
    const antes = await estado();
    assert.equal(antes.pesagens.length, inicial.pesagens.length + 2);
    await enviar(rota, { ...peso, metodo: null }, conflito);
    assert.deepEqual(await estado(), antes);
    console.log("OK C G J P AE AF 0012, precisão 150.01, 11 tabelas e recibos intactos, pool livre");

    await transacao(async db => {
      const { rows: [r] } = await db.query(`SELECT row_security_active('bovitrack_app.origens_eventos')
        AND row_security_active('bovitrack_app.confirmacoes_eventos') AS rls,
        has_column_privilege('bovitrack_app.origens_eventos','pesagem','INSERT') AS escrita`);
      assert.deepEqual(r, { rls: true, escrita: false });
      assert.equal((await db.query("SELECT pesagem FROM bovitrack_app.origens_eventos")).rowCount, 0);
    }, bia);
    const { pesagem: outra } = await enviar(rota, { ...peso, metodo: "FITA" }, criar);
    await enviar(rota, { ...peso, tipo_pesagem: "DESMAMA" }, criar);
    const [aplicada, alertaDose] = await disputar("importada-dose",
      () => importarFixture({ ...dose, proxima_dose: "2026-08-01", observacao: "Privada" }),
      () => enviar(vacina, dose, conflito));
    assert.deepEqual(alertaDose.existentes[0].divergencias.sort(), ["observacao", "proxima_dose"]);
    assert.ok(!JSON.stringify(alertaDose).includes("Privada"));
    for (const fabricante of ["Norte", "Sul"]) {
      const { vacina: produto } = await chamar(ana, "/vacinas", 201, "POST", { nome: v.nome, fabricante });
      assert.notEqual(produto.id, v.id);
      await enviar(vacina, { ...dose, vacina_id: produto.id }, criar);
      await enviar(vacina, { ...dose, vacina_id: produto.id }, tentar(alertaDose.confirmacao));
    }
    console.log("OK D E F H I divergências preservadas, métodos, tipos e IDs distintos");
    const prova = alerta.confirmacao;
    const intacto = await estado();
    await enviar(rota, peso, tentar(prova.slice(0, -1) + (prova.endsWith("a") ? "b" : "a")));
    await enviar(rota, peso, tentar("true"));
    await enviar(rota, peso, conflito);
    await enviar(rota, { ...peso, forcar: true }, { status: 400 });
    await enviar(vacina, { ...dose, ignorarDuplicidade: true }, { status: 400 });
    await enviar("/propriedades/" + propriedade.id + "/importacao/conferir", {}, { status: 400, prova });
    for (const mudanca of [{ peso_kg: 123 }, { data_pesagem: "2026-04-01" }, { observacao: "Outra" }]) {
      await enviar(rota, { ...peso, ...mudanca }, tentar(prova));
    }
    await enviar(vacina, dose, tentar(prova));
    await enviar("/animais/" + b.id + "/pesagens", peso, tentar(prova));
    await enviar("/animais/" + externo.id + "/pesagens", peso, { ...tentar(prova), conta: bia });
    await enviar(rota, peso, { conta: bia, prova, status: 404 });
    await enviar(rota, peso, { ...tentar(prova), conta: operador });
    await enviar(vacina, { ...dose, vacina_id: alheia.id }, { conta: operador, status: 400 });
    const futuro = Date.now() + 301000;
    const relogio = mock.method(Date, "now", () => futuro);
    try { await enviar(rota, peso, tentar(prova)); } finally { relogio.mock.restore(); }
    assert.deepEqual(await estado(), intacto);
    console.log("OK S T W X prazo, dados, operação, RLS, titular, importação e adulteração");

    await disputar("mesma-confirmacao", () => enviar(rota, peso, { ...criar, prova }),
      () => enviar(rota, peso, tentar(prova, utilizada)));
    await enviar(rota, peso, tentar(prova, utilizada));
    assert.equal((await snapshot()).pesagens.length, intacto.pesagens.length + 1);
    assert.equal(await recibos(), 1);
    console.log("OK Q R um único acréscimo, um recibo");

    const putPeso = "/pesagens/" + outra.id;
    const edicao = await enviar(putPeso, peso, { ...conflito, metodo: "PUT" });
    await enviar(putPeso, peso, { ...editar, prova: edicao.confirmacao });
    await enviar(putPeso, { ...peso, observacao: "Revisada" }, editar);
    const edicaoOrigem = "/pesagens/" + importada.id;
    const antesEdicao = await enviar(rota, peso, conflito);
    await enviar(edicaoOrigem, { ...peso, observacao: "Ajuste" }, editar);
    await enviar(rota, peso, tentar(antesEdicao.confirmacao));
    await enviar(vacina + "/" + aplicada.id, { ...dose, observacao: "Revisada" }, editar);
    await enviar(vacina, dose, tentar(alertaDose.confirmacao));
    const { vacinacao: origem } = await enviar(vacina, { ...dose, animal_id: b.id }, criar);
    const destino = vacina + "/" + origem.id;
    const transferencia = await enviar(destino, dose, { ...conflito, metodo: "PUT" });
    const movida = await enviar(destino, dose, { ...editar, prova: transferencia.confirmacao });
    assert.equal(movida.vacinacao.animal_id, a.id);
    console.log("OK K L M N PUT com e sem nova colisão, transferência");
    const admin = await enviar(vacina, dose, { ...conflito, conta: operador });
    await enviar(vacina, dose, { ...criar, conta: operador, prova: admin.confirmacao });
    console.log("OK AB admin autorizado, outro titular recusado");
    const desmama = "/desmamas/" + inicial.desmamas[0].id + "/concluir";
    const dados = { data_desmama: "2026-06-01", peso_kg: 280, metodo: "BALANCA" };
    await importarFixture({ ...medida(280, dados.data_desmama), tipo_pesagem: "DESMAMA" });
    const planejada = await estado();
    const manejo = await enviar(desmama, dados, conflito);
    assert.equal(manejo.operacao, "desmama");
    assert.deepEqual(await estado(), planejada);
    const conclusao = await enviar(desmama, dados, { prova: manejo.confirmacao, status: 200 });
    assert.equal(conclusao.desmama.peso_desmama_id, conclusao.pesagem.id);
    assert.ok(!(await enviar(desmama, dados, { prova: manejo.confirmacao })).confirmacao);
    assert.equal((await snapshot()).pesagens.length, planejada.pesagens.length + 1);
    console.log("OK O desmama e peso atômicos, 409 prévio preservado");

    const adicional = await enviar(rota, peso, conflito);
    await importarFixture(peso);
    await enviar(rota, peso, tentar(adicional.confirmacao));
    const apagar = await enviar(vacina, dose, conflito);
    await enviar(vacina + "/" + aplicada.id, undefined, { metodo: "DELETE", status: 200 });
    await enviar(vacina, dose, tentar(apagar.confirmacao));
    console.log("OK U V inclusão, edição e exclusão invalidaram os avisos");
    const atual = await enviar(rota, peso, conflito);
    assert.equal(atual.existentes.length, 2);
    await iniciarSessao(fixture, ana, "oauth");
    await enviar(rota, peso, tentar(atual.confirmacao));
    const expirar = await enviar(rota, peso, conflito);
    await fixture.query("UPDATE auth.sessions SET not_after=now()-interval '1 second' WHERE id=$1",
      [idDaSessao(ana.token)]);
    await enviar(rota, peso, { prova: expirar.confirmacao, status: 401 });
    await iniciarSessao(fixture, ana, "oauth");
    console.log("OK AC sessão substituída e expirada");

    const reinicio = await enviar(rota, peso, conflito);
    const filho = fork(__filename, [], { stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
    try {
      const [porta] = await once(filho, "message", { signal: AbortSignal.timeout(15000) });
      const base = "http://127.0.0.1:" + porta;
      assert.equal((await enviar(rota, peso, { ...conflito, base })).existentes.length, 2);
      await enviar(rota, peso, { ...criar, base, prova: reinicio.confirmacao });
      await enviar(rota, peso, { ...tentar(prova, utilizada), base });
    } finally {
      if (filho.connected) {
        const fim = once(filho, "exit");
        filho.send("fim");
        await fim;
      }
    }
    await enviar(rota, peso, tentar(reinicio.confirmacao, utilizada));
    console.log("OK AD novo processo reconhece origens, prova e consumo persistido");

    const perda = await enviar(rota, peso, conflito);
    const antesPerda = await estado();
    const fimResposta = ServerResponse.prototype.end;
    const corte = mock.method(ServerResponse.prototype, "end", function (...args) {
      if (this.req?.url === rota && this.statusCode === 201 && this.req.headers["x-confirmacao-evento"]) {
        this.destroy();
        return this;
      }
      return fimResposta.apply(this, args);
    });
    try {
      await assert.rejects(enviar(rota, peso, { ...criar, prova: perda.confirmacao }), /fetch failed/);
    } finally { corte.mock.restore(); }
    await enviar(rota, peso, tentar(perda.confirmacao, utilizada));
    assert.equal((await snapshot()).pesagens.length, antesPerda.pesagens.length + 1);
    assert.equal(await recibos(), antesPerda.recibos + 1);
    console.log("OK Y conexão interrompida após commit, reenvio sem segunda criação");

    const falha = await enviar(rota, peso, conflito);
    const baseFalha = await estado();
    const query = Client.prototype.query;
    let inseriu = false;
    const erro = mock.method(Client.prototype, "query", async function (sql, ...args) {
      const r = await query.call(this, sql, ...args);
      if (this.user === login && /INSERT INTO pesagens/.test(sql)) {
        inseriu = true;
        throw new Error("falha após insert");
      }
      return r;
    });
    try { await enviar(rota, peso, { status: 500, prova: falha.confirmacao }); }
    finally { erro.mock.restore(); }
    assert.ok(inseriu);
    assert.deepEqual(await estado(), baseFalha);
    await enviar(rota, peso, { ...criar, prova: falha.confirmacao });
    console.log("OK Z rollback integral das 11 tabelas e do recibo, nova tentativa aceita");

    const manual = medida(183);
    const [, leitura] = await disputar("manual-primeiro", () => enviar(rota, manual, criar),
      () => transacao(async (db, ator) => {
        await estabilizarImportacao(db, ator, alvo);
        return conferirLote(db, propriedade.id, [
          { tipo: "pesagem", idLocal: "p", numero_brinco: a.numero_brinco, dados: manual },
        ]);
      }));
    assert.ok(leitura.itens[0].pesagem.avisos.some(av => av.codigo === "POSSIVEL_DUPLICIDADE_HISTORICA"));
    await disputar("origem-revertida", () => importarFixture(medida(184)),
      () => enviar(rota, medida(184), criar), { reverter: true });
    await disputar("independentes", () => importarFixture(medida(185)),
      () => enviar("/animais/" + b.id + "/pesagens", medida(185), criar), { livre: true });
    // A limpeza dos controles não deve desclassificar um evento importado.
    await fixture.query("DELETE FROM bovitrack_app.importacoes WHERE id=$1", [op.id]);
    const preservado = await estado();
    assert.equal((await enviar(rota, peso, conflito)).existentes.length, 2);
    const chave = process.env.CONFIRMACAO_EVENTO_CHAVE;
    try {
      process.env.CONFIRMACAO_EVENTO_CHAVE = "";
      await enviar(rota, peso, { status: 500 });
    } finally { process.env.CONFIRMACAO_EVENTO_CHAVE = chave; }
    assert.deepEqual(await estado(), preservado);
    console.log("OK origem preservada após expurgo, chave ausente impede gravação");
    assert.equal(pool.totalCount, pool.idleCount);
    assert.equal(pool.waitingCount, 0);
    console.log("OK reconferência histórica, rollback sem aviso, animais independentes e pool livre");
  } finally { await adaptador.end(); }
};
