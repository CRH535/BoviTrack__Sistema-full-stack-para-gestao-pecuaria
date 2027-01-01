// Somente no banco descartável do runner --importacao --controles.
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const { randomUUID } = require("node:crypto");
const { comAtorSupabase } = require("../database/contextoRls");
const op = require("../services/operacoesImportacao");

const selar = (db, id) => db.query(`UPDATE bovitrack_app.importacoes
  SET estado='AGUARDA_CONFIRMACAO', plano=repeat('a',64)
  WHERE id=$1 RETURNING estado`, [id]);
const extra = (db, id) => db.query(`INSERT INTO bovitrack_app.importacao_itens
  (operacao,numero,posicao,linha,item) VALUES ($1,1,2,2,'{"idLocal":"extra","tipo":"indefinido","ignorado":true}')`, [id]);

// A segunda conexão só termina a transação após o commit/rollback da primeira.
// Quando houver espera, o próprio PostgreSQL identifica o bloqueador.
async function concorrer(fixture, ator, primeira, segunda) {
  const pronto = Promise.withResolvers(), liberar = Promise.withResolvers(), fim = Promise.withResolvers();
  const iniciar = Promise.withResolvers();
  let pid1, pid2, terminou = false;
  const p1 = comAtorSupabase(ator, async db => {
    pid1 = db.processID;
    const valor = await primeira(db);
    pronto.resolve();
    await liberar.promise;
    return valor;
  }).finally(() => fim.resolve());
  await Promise.race([pronto.promise, p1]);
  const p2 = comAtorSupabase(ator, async db => {
    pid2 = db.processID;
    iniciar.resolve();
    try { await segunda(db); }
    finally { terminou = true; }
    await fim.promise;
  }).then(() => "aceita", e => e.code);
  let espera = false;
  try {
    await iniciar.promise;
    assert.notEqual(pid1, pid2);
    const limite = Date.now() + 5000;
    while (!terminou && !espera) {
      const r = await fixture.query("SELECT $1=ANY(pg_blocking_pids($2)) espera", [pid1, pid2]);
      espera = r.rows[0].espera;
      assert.ok(Date.now() < limite);
    }
  } finally {
    liberar.resolve();
    await Promise.allSettled([p1,p2]);
  }
  await p1;
  console.log("5.3.1 PIDs", pid1, pid2, "espera", espera, "segunda", await p2);
  return { espera, segunda: await p2 };
}

module.exports = async function testarFechamento(ctx, req, { fontes, cadastro, peso, dose, disputar }) {
  const { fixture, snapshot, ana, propriedade } = ctx;
  const antes = await snapshot();
  const ator = req(ana);
  const comoApi = fn => comAtorSupabase(ator, fn);
  const c = cadastro("a", "0007");
  async function abrir(...listas) {
    const sessao = randomUUID();
    const partes = [];
    for (const itens of listas) {
      partes.push(await op.prepararParte(ator, fontes(ator, propriedade.id, itens, sessao)));
    }
    const { id } = await op.abrir(ator, randomUUID(), partes);
    const registrar = (n = 1) => op.registrarParte(ator, id, n, partes[n-1]);
    return { id, registrar, fechar: () => op.fechar(ator,id), consultar: () => op.consultar(ator,id) };
  }

  const vazia = await abrir([c]);
  await assert.rejects(vazia.fechar(), { codigo: "PARTES_INCOMPLETAS" });
  const desfazer = new Error("rollback de prova");
  let bloqueio;
  try {
    await comoApi(async db => {
      const { rows: [r] } = await db.query(`SELECT current_user AS papel, row_security_active('bovitrack_app.importacoes') AS rls,
        (SELECT count(*)::int FROM bovitrack_app.importacao_lotes WHERE operacao=$1) AS recebidas`, [vazia.id]);
      assert.deepEqual(r, { papel: "bovitrack_api", rls: true, recebidas: 0 });
      console.log("5.3.1 A serviço PARTES_INCOMPLETAS", r.papel, "RLS", r.rls, "recebidas", r.recebidas);
      const { rows: [salva] } = await selar(db, vazia.id);
      console.log("5.3.1 A SQL aceito", salva.estado);
      throw desfazer;
    });
  } catch (e) {
    if (e !== desfazer) bloqueio = e.code;
  }
  const restaurada = await vazia.consultar();
  console.log("5.3.1 A SQL", bloqueio ?? "sem bloqueio", "após rollback", restaurada.estado);
  assert.equal(restaurada.estado, "PREPARANDO");
  assert.equal(restaurada.plano, null);

  const simultanea = await abrir([c]);
  await simultanea.registrar();
  const disputa = await concorrer(fixture, ator, db => selar(db, simultanea.id), db => extra(db, simultanea.id));
  const { rows: [apos] } = await fixture.query(`SELECT estado, (SELECT count(*)::int FROM bovitrack_app.importacao_itens
    WHERE operacao=o.id) AS quantidade FROM bovitrack_app.importacoes o WHERE id=$1`, [simultanea.id]);
  console.log("5.3.1 T após ambos os commits ou recusas", apos.estado, "itens", apos.quantidade, "esperado 1");
  assert.equal(bloqueio, "23514");
  assert.equal(disputa.espera, true);
  assert.equal(disputa.segunda, "23514");
  assert.equal(apos.quantidade, 1);

  const recusar = async (caso, operacao) => {
    await assert.rejects(comoApi(db => selar(db, operacao.id)), { code: "23514" });
    const estado = await operacao.consultar();
    assert.equal(estado.estado, "PREPARANDO");
    assert.equal(estado.plano, null);
    console.log("OK 5.3.1", caso, "SQL 23514, rollback sem plano");
  };
  const outra = cadastro("b", "007");
  const parcial = await abrir([c], [outra]);
  await parcial.registrar(2);
  await assert.rejects(parcial.fechar(), { codigo: "PARTES_INCOMPLETAS" });
  await recusar("B falta primeira de duas", parcial);

  // Montar estados parciais pela role da API sem desligar FKs, RLS ou triggers.
  const anexarLote = (db, id, quantidade, ativos, numero = 1, versao = 1, resumo = null) =>
    db.query(`INSERT INTO bovitrack_app.importacao_lotes
      (operacao,numero,versao,resumo,quantidade,ativos,evidencia)
      SELECT id,$2,$3,coalesce($4,manifesto->>($2::integer-1)),$5,$6,'{}'
      FROM bovitrack_app.importacoes WHERE id=$1`, [id, numero, versao, resumo, quantidade, ativos]);
  const anexarItem = (db, id, posicao, item, dados, numero = 1) =>
    db.query(`INSERT INTO bovitrack_app.importacao_itens
      (operacao,numero,posicao,linha,item,evidencia) VALUES ($1,$2,$3,$3,$4,$5)`,
    [id, numero, posicao, item, dados]);
  const resultado = (i, dados = {}) => ({ resultado: { idLocal: i.idLocal, tipo: i.tipo, ...dados } });
  const evento = peso("p", "0007"), aplicacao = dose("v","0007");
  for (const [caso, quantidade, ativos, posicoes] of [
    ["C sem itens", 1, 1, []], ["D menos itens", 2, 1, [1]],
    ["E divergência de ativos", 1, 0, [1]], ["F lacuna", 3, 2, [1, 3]],
  ]) {
    const atual = await abrir([c]);
    await comoApi(async db => {
      await anexarLote(db, atual.id, quantidade, ativos);
      for (const posicao of posicoes) {
        const item = posicao === 1 ? c : outra;
        await anexarItem(db, atual.id, posicao, item, resultado(item));
      }
    });
    await recusar(caso, atual);
  }

  const incompleta = await abrir([c]);
  const id = incompleta.id;
  for (const [numero, versao, resumo] of [[1, 2, null], [1, 1, "f".repeat(64)], [2, 1, "a".repeat(64)]]) {
    await assert.rejects(comoApi(db => anexarLote(db, id, 1, 1, numero, versao, resumo)), { code: "42501" });
  }
  await assert.rejects(comoApi(db => anexarItem(db, id, 1, c, resultado(c))), { code: "23503" });
  await comoApi(db => anexarLote(db, id, 1, 1));
  await assert.rejects(comoApi(db => anexarItem(db, id, 2, c, resultado(c))), { code: "23514" });
  await assert.rejects(comoApi(db => anexarItem(db, id, 0, c, resultado(c))), { code: "23514" });
  console.log("OK 5.3.1 F/G limites de posição, FK de lote, versão, resumo e número inesperado");

  // Exercitar a verificação na transição também em caso de dano posterior
  // aos metadados. Somente a fixture é proprietária das tabelas.
  for (const [caso, sql] of [
    ["versão", "UPDATE bovitrack_app.importacao_lotes SET versao=2 WHERE operacao=$1"],
    ["resumo", "UPDATE bovitrack_app.importacao_lotes SET resumo=repeat('0',64) WHERE operacao=$1"],
    ["manifesto inválido", "UPDATE bovitrack_app.importacoes SET manifesto='[null]' WHERE id=$1"],
    ["ordem", "UPDATE bovitrack_app.importacoes SET manifesto=jsonb_build_array(manifesto->1,manifesto->0) WHERE id=$1"],
  ]) {
    const atual = await abrir([c], [outra]);
    await atual.registrar(1);
    await atual.registrar(2);
    await fixture.query(sql, [atual.id]);
    await assert.rejects(comoApi(db => selar(db, atual.id)), { code: "23514" });
    console.log("OK 5.3.1 G rejeição no fechamento", caso);
  }
  const ignorado = { ...c, ignorado: true };
  const semAtivos = await abrir([ignorado]);
  await semAtivos.registrar();
  await assert.rejects(semAtivos.fechar(), { codigo: "SEM_ACOES" });
  await recusar("H somente ignorados", semAtivos);

  const vinculo = (pai = "a") => ({ vinculo: { codigo: "TEMPORARIO", idLocalCadastro: pai } });
  const temporario = { cadastro: { referenciaTemporaria: "a" } };
  const gravarEvento = (db, alvo, dados) => anexarItem(db, alvo, 2, evento, resultado(evento, dados));
  const semPai = await abrir([c, evento]);
  await comoApi(db => anexarLote(db, semPai.id, 2, 2));
  await assert.rejects(comoApi(db => gravarEvento(db, semPai.id, vinculo())), { code: "23503" });
  for (const [caso, pai, dadosPai, dadosFilho] of [
    ["pai ignorado", ignorado, null, vinculo()],
    ["outro brinco", { ...c, numero_brinco: "007" }, temporario, vinculo()],
    ["pai é evento", peso("a", "0007"), temporario, vinculo()],
    ["referência divergente", c, { cadastro: { referenciaTemporaria: "x" } }, vinculo()],
    ["temporário sem chave", c, temporario, { vinculo: { codigo: "TEMPORARIO" } }],
    ["dois destinos", c, temporario, { ...vinculo(), animal: { id: 7 } }],
    ["código incompatível", c, temporario, { vinculo: { codigo: "ANIMAL_EXISTENTE", idLocalCadastro: "a" } }],
  ]) {
    const atual = await abrir([c, evento]);
    await comoApi(async db => {
      await anexarLote(db, atual.id, 2, pai.ignorado ? 1 : 2);
      await anexarItem(db, atual.id, 1, pai, dadosPai && resultado(pai, dadosPai));
      await gravarEvento(db, atual.id, dadosFilho);
    });
    await recusar("I " + caso, atual);
  }

  const valida = await abrir([evento, aplicacao, c]);
  const recibo = await valida.registrar();
  const fechada = await valida.fechar();
  assert.equal(fechada.totais.acoes, 3);
  assert.deepEqual(await valida.fechar(), fechada);
  assert.deepEqual(await valida.registrar(), recibo);
  const varios = await abrir([c,evento], [outra], [{ ...ignorado, idLocal: "ign" }]);
  for (const n of [3,1,2]) await varios.registrar(n);
  const final = await varios.fechar();
  assert.equal(final.totais.ignorados, 1);
  assert.equal(final.totais.acoes, 3);
  const espacos = await abrir([c, peso("p", "\t0007\u00a0")]);
  await espacos.registrar();
  assert.equal((await op.verificarCompletude(ator, espacos.id)).totais.acoes, 2);
  console.log("5.3.1 J espaços externos do brinco aceitos pelo serviço");
  assert.equal((await espacos.fechar()).totais.acoes, 2);
  console.log("OK 5.3.1 J/K/L/Q/R eventos antes do pai, três partes, reenvio e fechamento idempotentes");
  for (const alteracao of ["estado='PREPARANDO',plano=NULL", "plano=repeat('0',64)"]) {
    await assert.rejects(comoApi(db => db.query("UPDATE bovitrack_app.importacoes SET " + alteracao + " WHERE id=$1",
      [valida.id])), { code: "23514" });
  }
  await assert.rejects(comoApi(db => extra(db, valida.id)), { code: "42501" });
  await assert.rejects(comoApi(db => anexarLote(db, valida.id, 1, 1)), { code: "42501" });
  assert.equal((await valida.consultar()).plano, fechada.plano);
  console.log("OK 5.3.1 M/N/O plano, estado e anexos imutáveis");
  for (const expirada of [true, false]) {
    const atual = await abrir([c]);
    await atual.registrar();
    if (expirada) await fixture.query("UPDATE bovitrack_app.importacoes SET expira_em=now() WHERE id=$1", [atual.id]);
    else await op.invalidar(ator, atual.id);
    await assert.rejects(atual.fechar(), { codigo: expirada ? "OPERACAO_EXPIRADA" : "OPERACAO_INVALIDADA" });
    await assert.rejects(comoApi(db => selar(db, atual.id)), { code: "23514" });
  }
  console.log("OK 5.3.1 P vencida e invalidada");

  // Registrar a parte sob o mesmo FOR UPDATE do serviço. A segunda conexão
  // inicia o fechamento antes do commit e deve observar a parte inteira.
  const { conferirParaRevisao, exportarParte } = require("../services/revalidacaoImportacao");
  const { inserirParte } = require("../services/persistenciaImportacao");
  const fonte = fontes(ator, propriedade.id, [c,evento]);
  const preparada = await op.prepararParte(ator, fonte);
  const operacao = await op.abrir(ator, randomUUID(), [preparada]);
  const revisao = await comoApi(db => conferirParaRevisao(db, fonte.contexto, fonte.selecao, fonte.evidencias));
  const parte = exportarParte(revisao, ator.usuario.id, fonte.linhas);
  const concorrente = await concorrer(fixture, ator, async db => {
    await db.query("SELECT id FROM bovitrack_app.importacoes WHERE id=$1 FOR UPDATE", [operacao.id]);
    await inserirParte(db, operacao.id, 1, parte);
    await assert.rejects(op.fechar(ator, operacao.id), { codigo: "PARTES_INCOMPLETAS" });
  }, db => selar(db, operacao.id));
  assert.deepEqual(concorrente, { espera: true, segunda: "aceita" });
  assert.equal((await op.consultar(ator, operacao.id)).estado, "AGUARDA_CONFIRMACAO");

  // Inserção direta do último item, sem lock explícito no cliente.
  const ultima = await abrir([c]);
  await comoApi(db => anexarLote(db, ultima.id, 1, 1));
  assert.deepEqual(await concorrer(fixture, ator,
    db => anexarItem(db, ultima.id, 1, c, resultado(c)), db => selar(db, ultima.id)),
  { espera: true, segunda: "aceita" });
  assert.equal((await ultima.consultar()).estado, "AGUARDA_CONFIRMACAO");
  const reenviada = await abrir([c, evento]);
  const original = await reenviada.registrar();
  const [reenvio, fechamento] = await disputar(ctx, "WHERE id=$1 FOR UPDATE",
    () => reenviada.registrar(), reenviada.fechar);
  assert.ifError(reenvio.erro);
  assert.ifError(fechamento.erro);
  assert.deepEqual(reenvio.valor, original);
  assert.equal(fechamento.valor.estado, "AGUARDA_CONFIRMACAO");
  console.log("OK 5.3.1 S/T registro e último item antes da selagem");

  const invalidando = await abrir([c]);
  await invalidando.registrar();
  assert.deepEqual(await concorrer(fixture, ator, db => db.query(`UPDATE bovitrack_app.importacoes
    SET estado='INVALIDADA', encerrada_em=clock_timestamp() WHERE id=$1`, [invalidando.id]),
  db => selar(db, invalidando.id)), { espera: true, segunda: "23514" });
  const livre1 = await abrir([c]), livre2 = await abrir([outra]);
  await livre1.registrar();
  await livre2.registrar();
  assert.deepEqual(await concorrer(fixture, ator, db => selar(db, livre1.id), db => selar(db, livre2.id)),
    { espera: false, segunda: "aceita" });
  assert.equal((await livre2.consultar()).estado, "AGUARDA_CONFIRMACAO");
  console.log("OK 5.3.1 U/V invalidação vence, independentes avançam sem espera");

  const reversivel = await abrir([c]);
  await reversivel.registrar();
  for (const outraConta of [ctx.bia, ctx.operador]) {
    const cruzada = await comAtorSupabase(req(outraConta), db => selar(db, reversivel.id));
    assert.equal(cruzada.rowCount, 0);
  }
  await assert.rejects(comoApi(async db => {
    assert.equal((await selar(db, reversivel.id)).rowCount, 1);
    await db.query("SELECT 1/0");
  }), { code: "22012" });
  const intacta = await reversivel.consultar();
  assert.equal(intacta.estado, "PREPARANDO");
  assert.equal(intacta.plano, null);
  assert.equal(intacta.recibos.length, 1);
  assert.equal((await reversivel.fechar()).estado, "AGUARDA_CONFIRMACAO");
  const depois = await snapshot();
  assert.equal(Object.keys(antes).length, 11);
  for (const tabela of Object.keys(antes)) assert.ok(isDeepStrictEqual(antes[tabela], depois[tabela]), tabela);
  console.log("OK 5.3.1 W/X isolamento, rollback, nova tentativa e 11 tabelas idênticas");
};
