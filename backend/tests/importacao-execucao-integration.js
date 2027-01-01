// Apenas no cluster descartável de scripts/test-supabase-isolated.cjs --execucao.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { fork } = require("node:child_process");
const { once } = require("node:events");
const { mock } = require("node:test");
const { Client } = require("pg");
const { comAtorSupabase } = require("../database/contextoRls");
const op = require("../services/operacoesImportacao");
const plano = require("../services/confirmacaoImportacao");
const { executar, consultar } = require("../services/execucaoImportacao");
const { fontes, cadastro, peso, dose, disputar } = require("./importacao-controles-integration").fixtures;

async function preparar(req, propriedade, lotes, sessao = randomUUID(), revisao = 1) {
  const partes = [];
  for (const itens of lotes) partes.push(await op.prepararParte(req, fontes(req, propriedade, itens, sessao, revisao)));
  const { id } = await op.abrir(req, randomUUID(), partes);
  for (const [i, parte] of partes.entries()) await op.registrarParte(req, id, i + 1, parte);
  await op.fechar(req, id);
  return id;
}

async function aceitar(req, id) {
  const p = await plano.apresentar(req, id);
  assert.equal(p.condicoes.politicaDeExecucao, "LOTES_ATOMICOS_SEQUENCIAIS_V1");
  assert.match(p.condicoes.interrupcao, /concluídos serão mantidos/);
  const aceites = [];
  for (let i = 1; i <= p.lotes; i++) {
    const pagina = i === 1 ? p.pagina : await plano.detalhar(req, id, i);
    for (const e of pagina.efeitos) if (e.aceite) aceites.push(e.aceite);
  }
  assert.equal(aceites.length, p.totais.aceitesObrigatorios);
  const { desafio } = await plano.emitir(req, id, p.apresentacao);
  const recibo = await plano.confirmar(req, id, { acao: "AUTORIZAR_PLANO", revisao: p.revisao,
    apresentacao: p.apresentacao, desafio, aceites });
  return { ...recibo, id };
}

async function autorizar(req, ...args) {
  return aceitar(req, await preparar(req, ...args));
}

if (require.main === module && process.send && process.env.NODE_ENV === "test") {
  process.once("message", async ({ req, id }) => {
    try { process.send(await executar(req, id, 1, 1)); }
    catch (e) { process.send({ falha: e.codigo }); }
    finally { await require("../database/pool").end(); process.disconnect(); }
  });
}

const trio = (tag, prefixo = "") => [cadastro(prefixo+"a",tag), peso(prefixo+"p",tag), dose(prefixo+"v",tag)];

module.exports = async function testar(ctx) {
  const { fixture, snapshot, ana, bia, operador, propriedade, outra, idDaSessao, pool } = ctx;
  const sql = (s, args) => fixture.query(s, args);
  assert.match((await sql("SELECT current_database() AS nome")).rows[0].nome, /^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const req = conta => ({ usuario: { id: conta.usuario.id, perfil: conta === operador ? "admin" : "usuario" },
    autenticacao: { sessionId: idDaSessao(conta.token) } });
  const a = req(ana), b = req(bia), admin = req(operador), prop = propriedade.id;
  const args = { a, b, admin, prop, req, sql, autorizar, aceitar, executar, consultar };
  await controles(ctx, args);
  await negocio(ctx, args);
  await atomicidade(ctx, args);
  await require("./importacao-execucao-disputas")(ctx, args);
  if (!process.argv.includes("--sem-escala")) await require("./importacao-execucao-escala")(ctx, args);
  assert.equal(pool.waitingCount, 0);
  assert.equal(pool.idleCount, pool.totalCount);
  assert.equal((await sql("SELECT 1 FROM pg_stat_activity WHERE usename=$1 AND xact_start IS NOT NULL", [ctx.login])).rowCount, 0);
  console.log("OK pool inteiro livre", pool.totalCount, "pendentes", pool.waitingCount);
};

module.exports.fixtures = { preparar, aceitar, autorizar };

async function negocio({ snapshot, outra, login }, { a, b, admin, sql, prop }) {
  const { rows: [existente] } = await sql(
    "UPDATE animais SET numero_brinco='012',peso=100 WHERE propriedade_id=$1 AND numero_brinco IS NULL RETURNING *", [prop]);
  const antes = await snapshot();
  const novo = trio("0012");
  novo[0].idLocal = String(existente.id);
  novo[1].dados.metodo = "BALANCA";
  novo[2].dados.proxima_dose = "2026-06-01";
  const recente = peso("mais", "0012");
  Object.assign(recente.dados, { data_pesagem: "2026-03-02", peso_kg: 380.55, metodo: "FITA" });
  const ref = { idLocal: "ref", tipo: "animal", numero_brinco: "012", dados: { nome: "Fixture" } };
  const itens = [ref, peso("oficial", "012"), ...novo, recente, ...trio("12","outro"),
    { ...cadastro("fora","ignorado"), ignorado: true }];
  const { id } = await autorizar(a, prop, [itens]);
  const original = await plano.consultarAceite(a, id);
  assert.deepEqual(await snapshot(), antes);
  const r = await medir(login, () => executar(a, id, 1, 1));
  const depois = await snapshot();
  const ids = new Map(r.itens.map(i => [i.idLocal, i]));
  assert.deepEqual(r.itens.map(i => i.idLocal), itens.map(i => i.idLocal));
  assert.equal(ids.get("ref").registroId, null);
  assert.equal(ids.get("ref").classificacao, "REFERENCIA_EXISTENTE");
  assert.equal(ids.get("fora").classificacao, "IGNORADO");
  assert.equal(ids.get("fora").animalId, null);
  assert.equal(depois.animais.length, antes.animais.length + 2);
  const atual = depois.animais.find(i => i.id === existente.id);
  for (const campo of ["nome","especie","sexo","data_nascimento","raca","numero_brinco","propriedade_id"])
    assert.equal(atual[campo], existente[campo]);
  assert.equal(Number(atual.peso), 350.75);
  const animal = depois.animais.find(i => i.numero_brinco === "0012");
  assert.equal(Number(animal.peso), 380.55);
  assert.notEqual(animal.id, existente.id);
  assert.equal(ids.get(String(existente.id)).registroId, animal.id);
  assert.equal(ids.get("oficial").animalId, existente.id);
  assert.equal(ids.get("p").animalId, animal.id);
  assert.equal(ids.get("mais").animalId, animal.id);
  assert.equal(ids.get("v").animalId, animal.id);
  assert.equal(ids.get("outrov").animalId, ids.get("outroa").registroId);
  assert.equal(ids.get("outrop").animalId, ids.get("outroa").registroId);
  for (const i of r.itens.filter(i => ["pesagem","vacinacao"].includes(i.tipo))) {
    const linha = (i.tipo === "pesagem" ? depois.pesagens : depois.vacinacoes).find(x => x.id === i.registroId);
    assert.equal(linha.animal_id, i.animalId);
  }
  assert.equal(depois.vacinacoes.find(v => v.id === ids.get("v").registroId).proxima_dose, "2026-06-01");
  assert.deepEqual(depois.pesagens.filter(p => p.animal_id === animal.id).map(p =>
    [p.data_pesagem,Number(p.peso_kg),p.metodo]), [["2026-03-01",350.75,"BALANCA"],["2026-03-02",380.55,"FITA"]]);
  assert.equal(r.efeitos.find(e => e.animalId === animal.id).pesagemId, ids.get("mais").registroId);
  assert.deepEqual(await plano.consultarAceite(a,id), original);
  assert.deepEqual(await executar(a,id,1,1), r);
  assert.deepEqual(await snapshot(), depois);
  console.log("OK C H I J K L M O Q AC AV BC vínculos, datas, pesos, recibos e 11 tabelas no aceite");
  const retro = peso("retro","012");
  retro.dados.data_pesagem = "2025-12-25";
  const executarItens = async lista => executar(a, (await autorizar(a,prop,[lista])).id,1,1);
  const historico = await executarItens([retro]);
  assert.equal(historico.efeitos[0].pesoEfetivo, 350.75);
  assert.equal(historico.efeitos[0].pesagemId, ids.get("oficial").registroId);
  const produtos = (await sql(`INSERT INTO vacinas(nome,fabricante,usuario_id)
    VALUES ('Dupla','Norte',$1),('Dupla','Sul',$1) RETURNING id,fabricante`, [a.usuario.id])).rows;
  const doses = produtos.map(p => ({ ...dose(p.fabricante,"012"),
    dados: { vacina:"Dupla", fabricante:p.fabricante, data_aplicacao:"2026-05-05" } }));
  const soVacinas = await executarItens(doses);
  assert.deepEqual(soVacinas.efeitos, []);
  const final = await snapshot();
  for (const i of soVacinas.itens) assert.equal(final.vacinacoes.find(v => v.id === i.registroId).vacina_id,
    produtos.find(p => p.fabricante === i.idLocal).id);
  assert.equal(final.animais.find(i => i.id === existente.id).peso, atual.peso);
  const outro = await autorizar(b, outra.id, [trio("0012")]);
  const bCriado = await executar(b, outro.id, 1, 1);
  assert.notEqual(bCriado.itens[0].animalId, animal.id);
  await assert.rejects(consultar(a,outro.id,1,1), { codigo:"OPERACAO_INDISPONIVEL" });
  const adm = await autorizar(admin, outra.id, [trio("ADMIN")]);
  const criado = await executar(admin, adm.id, 1, 1);
  assert.equal((await sql("SELECT propriedade_id FROM animais WHERE id=$1",[criado.itens[0].animalId])).rows[0].propriedade_id, outra.id);
  await assert.rejects(executar(admin,id,1,1), { codigo:"OPERACAO_INDISPONIVEL" });
  console.log("OK P R S AS AT histórico, vacinação isolada, fabricantes, usuários e admin");
}

async function controles(ctx, { a,b,admin,prop,req,sql }) {
  const api = (texto, args, ator = a) => comAtorSupabase(ator, db => db.query(texto, args));
  const antes = await ctx.snapshot();
  const lotes = [[cadastro("a","PEND")],[cadastro("b","SALDO")]];
  const id = await preparar(a,prop,lotes);
  const negar = (codigo, alvo = id, n = 1, ator = a) =>
    assert.rejects(executar(ator,alvo,1,n), { codigo });
  await negar("CONFIRMACAO_NECESSARIA");
  // Simular um recibo 007 sem o selo 008, sob a apresentação A_DEFINIR.
  const antigo = await preparar(a,prop,lotes);
  const { digest } = require("../services/persistenciaImportacao");
  const { apresentacao, pagina, estado, pendencias, ...resumo } = await plano.apresentar(a,antigo);
  const { rows: [o] } = await sql("SELECT abertura FROM bovitrack_app.importacoes WHERE id=$1",[antigo]);
  resumo.condicoes = { finalidade:"AUTORIZAR_PLANO", versao:1, gravaAgora:false,
    exigeRevalidacaoNaExecucao:true, politicaDeExecucao:"A_DEFINIR" };
  const anterior = digest([resumo,o.abertura,digest([])]);
  assert.notEqual(apresentacao, anterior);
  await assert.rejects(plano.emitir(a,antigo,anterior), { codigo:"APRESENTACAO_ALTERADA" });
  await sql(`UPDATE bovitrack_app.importacoes SET estado='CONFIRMADA', confirmada_em=now(),
    apresentacao=$2,efeitos_aceitos=$3,aceite_ref=$4 WHERE id=$1`,[antigo,anterior,digest([]),digest("legado")]);
  await negar("NOVA_AUTORIZACAO_NECESSARIA",antigo);
  assert.equal((await plano.consultarAceite(a,antigo)).apresentacao, anterior);
  const aceito = await aceitar(a,id);
  assert.equal((await consultar(a,id,1,1)).estado,"AUTORIZADA");
  await negar("LOTE_FORA_DE_ORDEM",id,2);
  await negar("PARTE_INESPERADA",id,3);
  await assert.rejects(executar(a,id,2,1), { codigo:"REVISAO_INCOMPATIVEL" });
  for (const outro of [b,admin]) await negar("OPERACAO_INDISPONIVEL",id,1,outro);
  await ctx.iniciarSessao(ctx.fixture,ctx.ana,"oauth");
  const nova = req(ctx.ana);
  await negar("OPERACAO_INDISPONIVEL",id,1,nova);
  await sql("UPDATE propriedades SET usuario_id=$2 WHERE id=$1",[prop,b.usuario.id]);
  await negar("OPERACAO_INDISPONIVEL");
  await sql("UPDATE propriedades SET usuario_id=$2 WHERE id=$1",[prop,a.usuario.id]);
  const expirada = await autorizar(a,prop,lotes);
  await sql("UPDATE bovitrack_app.importacoes SET expira_em=now()-interval '1 second' WHERE id=$1",[expirada.id]);
  await negar("OPERACAO_EXPIRADA",expirada.id);
  const sessao = randomUUID();
  const superada = await autorizar(a,prop,lotes,sessao);
  await preparar(nova,prop,lotes,sessao,2);
  await negar("REVISAO_SUPERADA",superada.id);
  const invalidada = await autorizar(a,prop,lotes);
  await op.invalidar(a,invalidada.id);
  await negar("OPERACAO_INVALIDADA",invalidada.id);
  console.log("OK A B E F G política legada, acesso, revisão, expiração e ordem");

  for (const mudanca of [
    "UPDATE bovitrack_app.importacao_itens SET item=jsonb_set(item,'{dados,nome}',to_jsonb('Outro'::text)) WHERE operacao=$1",
    "UPDATE bovitrack_app.importacao_itens SET item=item || '{\"ignorado\":true}',evidencia=null WHERE operacao=$1",
    "UPDATE bovitrack_app.importacoes SET efeitos_aceitos=repeat('a',64) WHERE id=$1",
    "UPDATE bovitrack_app.importacoes SET manifesto=jsonb_build_array(manifesto->1,manifesto->0) WHERE id=$1",
    "UPDATE bovitrack_app.autorizacoes_lote SET selo=(SELECT selo FROM bovitrack_app.autorizacoes_lote WHERE operacao=$2 AND numero=1) WHERE operacao=$1"
  ]) {
    const alvo = await autorizar(a,prop,lotes);
    await sql(mudanca, mudanca.includes("$2") ? [alvo.id,id] : [alvo.id]);
    await assert.rejects(executar(a,alvo.id,1,1), e =>
      ["REVISAO_INCONSISTENTE","REVISAO_NECESSARIA"].includes(e.codigo));
  }
  const f = lista => op.prepararParte(a,fontes(a,prop,lista));
  const grupo = Array.from({length:201},(_,i) => peso("p"+i,"PEND"));
  await assert.rejects(f(grupo), { codigo:"PROJECAO_INVALIDA" });
  const enormes = grupo.slice(0,200).map(i => ({ ...i, dados:{ ...i.dados,observacao:"x".repeat(500) } }));
  await assert.rejects(f(enormes), { codigo:"LIMITE_BYTES" });
  await assert.rejects(preparar(a,prop,[[cadastro("a","PEND")],[peso("p","PEND")]]), { codigo:"GRUPO_DIVIDIDO" });
  const papel = await api(`SELECT current_user AS papel,row_security_active('bovitrack_app.execucao_lotes') AS rls,
    row_security_active('bovitrack_app.autorizacoes_lote') AS selos,
    has_function_privilege('authenticated','bovitrack_app.registrar_execucao(uuid,integer,text,bytea)','EXECUTE') AS navegador,
    has_function_privilege('anon','bovitrack_app.registrar_execucao(uuid,integer,text,bytea)','EXECUTE') AS anon`);
  assert.deepEqual(papel.rows[0],{ papel:"bovitrack_api",rls:true,selos:true,navegador:false,anon:false });
  for (const tabela of ["autorizacoes_lote","execucao_lotes","origens_eventos"]) {
    for (const comando of ["INSERT INTO ","DELETE FROM "]) {
      await assert.rejects(api(comando+"bovitrack_app."+tabela+(comando.startsWith("INSERT") ? " DEFAULT VALUES" : "")),
        { code:"42501" });
    }
  }
  await assert.rejects(api("SELECT bovitrack_app.registrar_execucao($1,1,'{}',decode(repeat('0',64),'hex'))",[id]),
    { code:"23514" });
  assert.equal((await api("SELECT * FROM bovitrack_app.autorizacoes_lote WHERE operacao=$1",[id],b)).rowCount,0);
  assert.deepEqual(await ctx.snapshot(), antes);
  console.log("OK D N AQ AR adulterações, limites, SQL direto, vínculo de revisão", papel.rows[0]);
  const relogio = Date.now()+11*60*1000;
  const simulacao = mock.method(Date,"now",() => relogio);
  let salvo;
  try { salvo = await executar(a,id,1,1); }
  finally { simulacao.mock.restore(); }
  const parcial = await ctx.snapshot();
  await op.invalidar(a,id);
  await require("../scripts/limpar-importacoes-locais")(ctx.fixture);
  await negar("OPERACAO_INVALIDADA",id,2);
  assert.deepEqual((await consultar(a,id,1,1)).recibo, salvo);
  assert.deepEqual(await executar(a,id,1,1), salvo);
  assert.deepEqual(await ctx.snapshot(), parcial);
  const historico = (await sql("SELECT apresentacao,confirmada_em FROM bovitrack_app.importacoes WHERE id=$1",[id])).rows[0];
  assert.equal(historico.apresentacao,aceito.apresentacao);
  assert.equal(historico.confirmada_em.toISOString(),aceito.confirmadaEm);
  console.log("OK AU desafio consumido não expira autorização, limpeza preserva recibos e impede saldo");
}
async function atomicidade(ctx, { a, prop, sql }) {
  const { fixture, login, snapshot } = ctx;
  for (const modo of ["alterado","removido","ambiguo"]) {
    const nome = "Produto " + modo;
    const produto = (await sql("INSERT INTO vacinas(nome,usuario_id) VALUES($1,$2) RETURNING id",
      [nome,a.usuario.id])).rows[0].id;
    const v = dose("vac","012");
    v.dados.vacina = nome;
    const op = await autorizar(a,prop,[[v]]);
    if (modo === "alterado") await sql("UPDATE vacinas SET fabricante='Outro' WHERE id=$1",[produto]);
    if (modo === "removido") await sql("DELETE FROM vacinas WHERE id=$1",[produto]);
    if (modo === "ambiguo") await sql("INSERT INTO vacinas(nome,usuario_id,fabricante) VALUES($1,$2,'Sul')",
      [nome,a.usuario.id]);
    const antes = await snapshot();
    await assert.rejects(executar(a,op.id,1,1), { codigo:"REVISAO_NECESSARIA" });
    assert.deepEqual(await snapshot(),antes);
    assert.equal((await consultar(a,op.id,1,1)).recibo,null);
  }
  const alterado = peso("historico","012");
  alterado.dados.data_pesagem = "2026-06-01";
  const planejado = await autorizar(a,prop,[[alterado]]);
  const animalId = (await sql("SELECT id FROM animais WHERE propriedade_id=$1 AND numero_brinco='012'",[prop])).rows[0].id;
  await ctx.chamar(ctx.ana,"/animais/"+animalId+"/pesagens",201,"POST",
    { data_pesagem:"2026-06-02", peso_kg:490, tipo_pesagem:"ROTINA" });
  await assert.rejects(executar(a,planejado.id,1,1), { codigo:"REVISAO_NECESSARIA" });
  assert.equal(Number((await sql("SELECT peso FROM animais WHERE id=$1",[animalId])).rows[0].peso),490);
  console.log("OK T U alteração, remoção, ambiguidade e mudança de previsão após aceite");

  const { id } = await autorizar(a,prop,[trio("ROLL1"),trio("ROLL2","r"),trio("ROLL3","s")]);
  const inicial = await snapshot();
  const rodar = n => executar(a,id,1,n);
  const [um, dois] = await disputar(ctx, "WHERE id=$1 FOR UPDATE", () => rodar(1), () => rodar(1));
  assert.ifError(um.erro);
  assert.ifError(dois.erro);
  assert.deepEqual(um.valor, dois.valor);
  assert.equal((await snapshot()).animais.length, inicial.animais.length+1);
  assert.equal((await consultar(a,id,1,1)).proximo,2);
  const estado = async () => ({
    negocio: await snapshot(),
    origens: (await sql("SELECT * FROM bovitrack_app.origens_eventos ORDER BY pesagem,vacinacao")).rows,
    recibos: (await sql("SELECT * FROM bovitrack_app.execucao_lotes WHERE operacao=$1 ORDER BY numero",[id])).rows,
  });
  const parcial = await estado();
  assert.equal(parcial.recibos.length,1);
  assert.equal(parcial.origens.filter(r => r.operacao === id).length,2);
  console.log("OK AD disputa do mesmo lote e avanço único");
  // Exclusivamente no banco descartável. Falhar dentro da função SQL, depois
  // das origens e antes/depois do INSERT do recibo. A transação deve abortar.
  await sql(`CREATE FUNCTION public.falhar_recibo_teste() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF current_setting('teste.falha',true)=TG_WHEN THEN
        IF (SELECT count(*) FROM bovitrack_app.origens_eventos WHERE operacao=NEW.operacao)<>4 THEN
          RAISE EXCEPTION 'Teste sem origens' USING ERRCODE='23514';
        END IF;
        RAISE EXCEPTION 'Falha sintética' USING ERRCODE='P0001';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER antes_teste BEFORE INSERT ON bovitrack_app.execucao_lotes
      FOR EACH ROW EXECUTE FUNCTION public.falhar_recibo_teste();
    CREATE TRIGGER depois_teste AFTER INSERT ON bovitrack_app.execucao_lotes
      FOR EACH ROW EXECUTE FUNCTION public.falhar_recibo_teste()`);
  const original = Client.prototype.query;
  for (const [caso, trecho] of Object.entries({ V:"INSERT INTO animais", W:"INSERT INTO pesagens",
    X:"UPDATE animais", Y:"INSERT INTO vacinacoes", Z:"registrar_execucao", AA:"registrar_execucao", AB:"COMMIT" })) {
    let atingiu = false;
    const espiao = mock.method(Client.prototype,"query", async function (texto,...args) {
      if (this.user === login && !atingiu && texto.includes(trecho)) {
        atingiu = true;
        if (caso === "Z" || caso === "AA") {
          await original.call(this,"SELECT set_config('teste.falha',$1,true)",[caso === "Z" ? "BEFORE" : "AFTER"]);
          return original.call(this,texto,...args);
        }
        if (caso !== "AB") await original.call(this,texto,...args);
        throw new Error("Falha sintética no lote");
      }
      return original.call(this,texto,...args);
    });
    try {
      await assert.rejects(rodar(2), { codigo:caso === "AB" ? "RESULTADO_DESCONHECIDO" : "FALHA_TRANSITORIA" });
    } finally { espiao.mock.restore(); }
    assert.ok(atingiu);
    assert.deepEqual(await estado(), parcial);
    assert.equal((await consultar(a,id,1,2)).recibo,null);
    await assert.rejects(rodar(3), { codigo:"LOTE_FORA_DE_ORDEM" });
    console.log("OK", caso, "rollback das 11 tabelas, origens e recibos, lote 1 estável");
  }
  const segundo = await rodar(2);
  assert.deepEqual(await rodar(2), segundo);
  assert.equal((await estado()).negocio.animais.length,parcial.negocio.animais.length+1);
  const filho = fork(__filename, [], { stdio:["ignore","ignore","ignore","ipc"], windowsHide:true });
  const saida = once(filho,"exit");
  const resposta = once(filho,"message",{ signal:AbortSignal.timeout(10000) });
  filho.send({ req:a, id });
  assert.deepEqual((await resposta)[0],um.valor);
  assert.equal((await saida)[0],0);
  assert.equal((await consultar(a,id,1,1)).proximo,3);
  let perda = false;
  const espiao = mock.method(Client.prototype,"query",async function (texto,...args) {
    const r = await original.call(this,texto,...args);
    if (this.user === login && texto === "COMMIT") {
      perda = true;
      throw new Error("Confirmação de COMMIT perdida");
    }
    return r;
  });
  try { await assert.rejects(rodar(3),{ codigo:"RESULTADO_DESCONHECIDO" }); }
  finally { espiao.mock.restore(); }
  assert.ok(perda);
  const final = await estado();
  assert.equal(final.recibos.length,3);
  assert.equal(final.origens.filter(r => r.operacao === id).length,6);
  const recuperado = await consultar(a,id,1,3);
  assert.equal(recuperado.estado,"CONCLUIDA");
  assert.deepEqual(await rodar(3), recuperado.recibo);
  assert.deepEqual(await rodar(1), um.valor);
  assert.deepEqual(await estado(),final);
  console.log("OK AE AF AG AH perda após COMMIT, processo novo, repetição e retomada exata");
}

async function medir(login, fn) {
  const original = Client.prototype.query;
  let comandos = 0;
  const espiao = mock.method(Client.prototype, "query", function (sql, ...args) {
    if (this.user === login) comandos++;
    return original.call(this, sql, ...args);
  });
  const inicio = performance.now();
  try { return await fn(); }
  finally {
    espiao.mock.restore();
    console.log("Lote pequeno ms", (performance.now()-inicio).toFixed(1), "SQL", comandos);
  }
}
