// Somente scripts/test-supabase-isolated.cjs --importacao --controles.
const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const { comAtorSupabase } = require("../database/contextoRls");

async function isolamento({ fixture, ana, bia, operador, propriedade, criarConta }, req) {
  const a = req(ana);
  const como = (conta, fn) => comAtorSupabase(req(conta), fn);
  const tabelas = ["importacoes", "importacao_lotes", "importacao_itens"];
  const ref = createHash("sha256").update(a.autenticacao.sessionId).digest("hex");
  const inserir = (db, autor, prop, titular, sessao) => db.query(
    `INSERT INTO bovitrack_app.importacoes
       (autor,propriedade,titular,perfil,sessao_ref,rascunho,chave,contrato,revisao,abertura,manifesto,expira_em)
     VALUES ($1,$2,$3,'usuario',$4,$4,$5,1,1,$4,jsonb_build_array($4::text),now()+interval '1 hour') RETURNING id`,
    [autor, prop, titular, sessao, randomUUID()]);
  const lote = (db, id) => db.query(`INSERT INTO bovitrack_app.importacao_lotes
    (operacao,numero,versao,resumo,quantidade,ativos,evidencia) VALUES ($1,1,1,$2,1,0,'{}')`, [id, ref]);
  const item = (db, id) => db.query(`INSERT INTO bovitrack_app.importacao_itens(operacao,numero,posicao,linha,item)
    VALUES ($1,1,1,1,'{"idLocal":"i","tipo":"indefinido","ignorado":true}')`, [id]);
  const { rows } = await fixture.query(`SELECT relrowsecurity, relacl::text AS acl,
    has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE') AS anonimo,
    has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE') AS autenticado
    FROM pg_class WHERE relnamespace='bovitrack_app'::regnamespace AND relname=ANY($1)`, [tabelas]);
  assert.equal(rows.length, 3);
  assert.ok(rows.every(r => r.relrowsecurity && !r.anonimo && !r.autenticado && !/[{,]=/.test(r.acl)));
  const id = await como(ana, async db => {
    const { rows: [op] } = await inserir(db, ana.usuario.id, propriedade.id, ana.usuario.id, ref);
    await lote(db, op.id);
    await item(db, op.id);
    for (const tabela of tabelas) {
      const { rows: [papel] } = await db.query(`SELECT current_user, row_security_active('bovitrack_app.${tabela}') ativo`);
      assert.deepEqual(papel, { current_user: "bovitrack_api", ativo: true });
      assert.equal((await db.query("SELECT 1 FROM bovitrack_app." + tabela)).rowCount, 1);
    }
    return op.id;
  });
  for (const conta of [bia, operador]) {
    await como(conta, async db => {
      for (const tabela of tabelas) assert.equal((await db.query("SELECT 1 FROM bovitrack_app." + tabela)).rowCount, 0);
      assert.equal((await db.query("UPDATE bovitrack_app.importacoes SET plano=NULL WHERE id=$1", [id])).rowCount, 0);
    });
    for (const escrever of [db => inserir(db, ana.usuario.id, propriedade.id, ana.usuario.id, ref),
      db => lote(db, id), db => item(db, id)]) await assert.rejects(como(conta, escrever), { code: "42501" });
  }
  const visivel = () => como(ana, async db => (await db.query("SELECT 1 FROM bovitrack_app.importacoes")).rowCount);
  await fixture.query("UPDATE public.propriedades SET usuario_id=$1 WHERE id=$2", [bia.usuario.id, propriedade.id]);
  assert.equal(await visivel(), 0);
  await fixture.query("UPDATE public.propriedades SET usuario_id=$1 WHERE id=$2", [ana.usuario.id, propriedade.id]);
  assert.equal(await visivel(), 1);
  await fixture.query("UPDATE auth.sessions SET not_after=now() WHERE user_id=$1", [ana.usuario.id]);
  await assert.rejects(visivel(), { codigo: "SESSAO_INVALIDA" });
  await fixture.query("UPDATE auth.sessions SET not_after=NULL WHERE user_id=$1", [ana.usuario.id]);

  // Exclusão apenas de fixtures próprias, sem animais ou outros vínculos.
  const extra = await criarConta(fixture, "Temporaria");
  const { rows: [p] } = await fixture.query(`INSERT INTO propriedades(nome,cidade,estado,area,usuario_id)
    VALUES ('Teste','Teste','SP',1,$1) RETURNING id`, [extra.usuario.id]);
  const { rows: [op] } = await inserir(fixture, extra.usuario.id, p.id, extra.usuario.id, ref);
  await lote(fixture, op.id);
  await item(fixture, op.id);
  await fixture.query("DELETE FROM propriedades WHERE id=$1", [p.id]);
  for (const tabela of tabelas) assert.equal((await fixture.query("SELECT 1 FROM bovitrack_app." + tabela)).rowCount, 1);
  await inserir(fixture, extra.usuario.id, propriedade.id, ana.usuario.id, ref);
  await fixture.query("DELETE FROM auth.users WHERE id=$1", [extra.usuario.id]);
  assert.equal((await fixture.query("SELECT 1 FROM bovitrack_app.importacoes")).rowCount, 1);
  await fixture.query("DELETE FROM bovitrack_app.importacoes WHERE id=$1", [id]);
  console.log("OK I A AA AC AD AE AF migration, sessão, troca de titular, RLS direta nas 3 tabelas e cascatas");
}

module.exports = async function testar(ctx) {
  assert.match((await ctx.fixture.query("SELECT current_database() nome")).rows[0].nome, /^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const req = conta => ({ usuario: { id: conta.usuario.id, perfil: conta === ctx.operador ? "admin" : "usuario" },
    autenticacao: { sessionId: ctx.idDaSessao(conta.token) } });
  await isolamento(ctx, req);
  await persistencia(ctx, req);
  await require("./importacao-fechamento-integration")(ctx, req, { fontes, cadastro, peso, dose, disputar });
  await controles(ctx, req);
};

const { fork } = require("node:child_process");
const { identidadeDaRequisicao } = require("../database/contextoRls");
const { conferirParaRevisao, revalidarLote, exportarParte, revalidarParteSalva } = require("../services/revalidacaoImportacao");
const { inserirParte, digest } = require("../services/persistenciaImportacao");

function fontes(req, propriedadeId, itens, sessao = randomUUID(), revisao = 1) {
  const contexto = { ...identidadeDaRequisicao(req), propriedadeId, sessao, revisao };
  const registros = new Map(itens.filter(i => !i.ignorado).map(item => [item.idLocal,
    { item, origem: structuredClone(item), exigencias: [], decisoes: [], impedimentos: [] }]));
  const linhas = new Map(itens.map((item, n) => [item.idLocal, n + 1]));
  return { contexto, selecao: { itens }, evidencias: { contexto, registros }, linhas };
}
const cadastro = (idLocal, numero_brinco) => ({ idLocal, tipo: "animal", numero_brinco,
  dados: { nome: "Teste", especie: "Bovino", sexo: "F", data_nascimento: "2024-02-29" } });
const peso = (idLocal, numero_brinco) => ({ idLocal, tipo: "pesagem", numero_brinco,
  dados: { peso_kg: 350.75, data_pesagem: "2026-03-01", tipo_pesagem: "ROTINA" } });
const dose = (idLocal, numero_brinco) => ({ idLocal, tipo: "vacinacao", numero_brinco,
  dados: { vacina: "Fixture", data_aplicacao: "2026-03-01", proxima_dose: null } });

async function carregar(req, id) {
  return comAtorSupabase(req, db => revalidarParteSalva(db, identidadeDaRequisicao(req), id, 1));
}

// Processo novo com pool próprio. Nenhum objeto Revisao ou seleção atravessa o IPC.
if (require.main === module) {
  process.once("message", async ({ req, id }) => {
    try { process.send(await carregar(req, id)); }
    catch (e) { process.send({ falha: e.codigo ?? e.code ?? "ERRO" }); }
    finally { await require("../database/pool").end(); process.disconnect(); }
  });
}
function reiniciar(req, id) {
  return new Promise((resolve, reject) => {
    const filho = fork(__filename, [], { stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
    let resposta;
    filho.once("error", reject);
    filho.once("message", r => { resposta = r; });
    filho.once("exit", code => code || !resposta || resposta.falha ?
      reject(new Error(resposta?.falha ?? "FALHA_PROCESSO")) : resolve(resposta));
    filho.send({ req, id });
  });
}

async function persistencia({ fixture, snapshot, ana, propriedade }, req) {
  const a = req(ana);
  const { rows: [animal] } = await fixture.query(
    "UPDATE animais SET numero_brinco='0012' WHERE propriedade_id=$1 RETURNING id", [propriedade.id]);
  const { rows: [produto] } = await fixture.query("SELECT id,nome,fabricante FROM vacinas WHERE usuario_id=$1", [ana.usuario.id]);
  const antes = await snapshot();
  const temp = String(animal.id);
  const itens = [peso("oficial", "0012"), cadastro(temp, "012"), peso("temporario", "012"),
    cadastro("a", "12"), { ...dose("v", "0012"), aplicacaoIncerta: false },
    { ...dose("x", "0012"), ignorado: true, aplicacaoIncerta: true }];
  const f = fontes(a, propriedade.id, itens);
  const v = f.evidencias.registros.get("v");
  v.origem.aplicacaoIncerta = true;
  v.exigencias.push("produto", "identidade");
  const d = { idLocal: "v", propriedadeId: propriedade.id, sessao: f.contexto.sessao,
    revisao: 1, brinco: "0012", destino: animal.id };
  const escolha = { ...d, tipo: "produto", produto: { ...produto, codigo: "IDENTIFICADA" } };
  v.decisoes.push({ ...d, tipo: "identidade" }, escolha, { ...escolha, tipo: "aplicacao", data: "2026-03-01" });
  const anterior = await comAtorSupabase(a, db => conferirParaRevisao(db, f.contexto, f.selecao, f.evidencias));
  const esperado = await comAtorSupabase(a, db => revalidarLote(db, f.contexto, f.selecao, anterior));
  assert.equal(esperado.prontoParaPreparacao, true);
  const parte = exportarParte(anterior, ana.usuario.id, f.linhas);
  const c = parte.contexto;
  const manifesto = [parte.resumo];
  const id = await comAtorSupabase(a, async db => {
    const { rows: [op] } = await db.query(`INSERT INTO bovitrack_app.importacoes
      (autor,propriedade,titular,perfil,sessao_ref,rascunho,chave,contrato,revisao,abertura,manifesto,expira_em)
      VALUES ($1,$2,$3,$4,$5,$6,$7,1,1,$8,$9,now()+interval '1 hour') RETURNING id`,
    [c.autor,c.propriedade,c.titular,c.perfil,c.sessao_ref,c.rascunho,randomUUID(),digest([c,manifesto]),JSON.stringify(manifesto)]);
    await inserirParte(db, op.id, 1, parte);
    return op.id;
  });
  const salvo = await carregar(a, id);
  assert.ok(require("node:util").isDeepStrictEqual(salvo, await reiniciar(a, id)));
  assert.ok(require("node:util").isDeepStrictEqual(salvo.resultado, anterior.resultado));
  assert.ok(require("node:util").isDeepStrictEqual(salvo.parecer, esperado));
  assert.ok(require("node:util").isDeepStrictEqual(salvo.selecao, f.selecao));
  assert.equal(salvo.parecer.itens[2].dependencias[0], temp);
  assert.equal(salvo.resultado.itens[0].animal.id, animal.id);
  assert.equal(salvo.parecer.itens[0].efeitos[0].exigeAceite, true);
  const serializado = JSON.stringify(parte);
  assert.ok(!serializado.includes(a.autenticacao.sessionId) &&
    !serializado.includes(f.contexto.sessao));
  const alterar = (campo, valor) => fixture.query("UPDATE bovitrack_app.importacao_lotes SET " + campo + "=$1 WHERE operacao=$2", [valor, id]);
  await alterar("versao", 99);
  await assert.rejects(carregar(a, id), { codigo: "VERSAO_INCOMPATIVEL" });
  await alterar("versao", 1);
  await alterar("evidencia", {});
  await assert.rejects(carregar(a, id), { codigo: "REVISAO_INCONSISTENTE" });
  await alterar("evidencia", parte.evidencia);
  assert.ok(require("node:util").isDeepStrictEqual(antes, await snapshot()));
  await fixture.query("UPDATE animais SET raca='Gir' WHERE id=$1", [animal.id]);
  const alterado = await carregar(a, id);
  assert.equal(alterado.parecer.prontoParaPreparacao, false);
  assert.ok(alterado.parecer.itens[0].motivos.some(m => m.codigo === "CADASTRO_ALTERADO"));
  await fixture.query("DELETE FROM bovitrack_app.importacao_itens WHERE operacao=$1 AND id_local='x'", [id]);
  await assert.rejects(carregar(a, id), { codigo: "REVISAO_INCONSISTENTE" });
  await fixture.query("DELETE FROM bovitrack_app.importacoes WHERE id=$1", [id]);
  console.log("OK II B-J processo novo, igualdade, IDs tipados, datas, decisões, corrupção e alteração oficial, 11 tabelas intactas");
}

const { mock } = require("node:test");
const { Client } = require("pg");
const { once } = require("node:events");
const { isDeepStrictEqual } = require("node:util");
const { autenticar } = require("../middleware/autenticacao");
const op = require("../services/operacoesImportacao");
const limpar = require("../scripts/limpar-importacoes-locais");

async function respostaPerdida(ana, id, parte) {
  const app = require("express")();
  let confirmado;
  app.post("/", autenticar, async (req, res) => {
    const recibo = await op.registrarParte(req, id, 1, parte);
    if (!confirmado) {
      confirmado = recibo;
      res.destroy();
    } else res.json(recibo);
  });
  const servidor = app.listen(0, "127.0.0.1");
  try {
    await once(servidor, "listening");
    const enviar = () => fetch("http://127.0.0.1:" + servidor.address().port, {
      method: "POST", headers: { Authorization: "Bearer " + ana.token }, signal: AbortSignal.timeout(10000),
    });
    await assert.rejects(enviar(), TypeError);
    assert.ok(confirmado);
    const resposta = await enviar();
    assert.equal(resposta.status, 200);
    assert.deepEqual(await resposta.json(), JSON.parse(JSON.stringify(confirmado)));
  } finally {
    await new Promise(resolve => servidor.close(resolve));
  }
}

// O primeiro cliente já adquiriu o lock real. Só liberar após o PostgreSQL
// confirmar a espera do segundo PID, sem usar um atraso como sincronização.
async function disputar(ctx, marcador, primeira, segunda) {
  const original = Client.prototype.query;
  const adquirido = Promise.withResolvers(), iniciou = Promise.withResolvers(), soltar = Promise.withResolvers();
  const pids = [];
  const espiao = mock.method(Client.prototype, "query", async function (sql, ...args) {
    if (this.user !== ctx.login || !sql.includes(marcador)) return original.call(this, sql, ...args);
    const indice = pids.push(this.processID);
    if (indice === 2) iniciou.resolve();
    const r = await original.call(this, sql, ...args);
    if (indice === 1) {
      adquirido.resolve();
      await soltar.promise;
    }
    return r;
  });
  const pendentes = [];
  try {
    const iniciar = fn => pendentes.push(fn().then(valor => ({ valor }), erro => {
      adquirido.resolve(); iniciou.resolve(); return { erro };
    }));
    iniciar(primeira);
    await adquirido.promise;
    iniciar(segunda);
    await iniciou.promise;
    assert.notEqual(pids[0], pids[1]);
    const limite = Date.now() + 5000;
    for (;;) {
      const r = await ctx.fixture.query("SELECT $1=ANY(pg_blocking_pids($2)) espera", pids.slice(0, 2));
      if (r.rows[0].espera) break;
      assert.ok(Date.now() < limite);
    }
    console.log("OK espera real confirmada por pg_blocking_pids", pids.slice(0, 2));
  } finally {
    soltar.resolve();
    await Promise.all(pendentes);
    espiao.mock.restore();
  }
  return Promise.all(pendentes);
}

async function controles(ctx, req) {
  const { fixture, snapshot, ana, bia, operador, propriedade, outra } = ctx;
  const antes = await snapshot();
  const a = req(ana), b = req(bia), admin = req(operador), prop = propriedade.id;
  const preparar = (itens, sessao, revisao) => op.prepararParte(a, fontes(a, prop, itens, sessao, revisao));
  const c = cadastro("a", "0007");
  const p = peso("p", "0007");
  const sessao = randomUUID(), chave = randomUUID();
  const parte = await preparar([c,p], sessao);
  const igual = await preparar([{ ...c, dados: Object.fromEntries(Object.entries(c.dados).reverse()) },p], sessao);
  const diferente = await preparar([c], sessao);
  const abrir = () => op.abrir(a, chave, [parte]);
  const [um, dois] = await disputar(ctx, "pg_advisory_xact_lock", abrir, abrir);
  assert.ifError(um.erro);
  assert.ifError(dois.erro);
  assert.deepEqual(um.valor, dois.valor);
  const { id } = um.valor;
  assert.deepEqual(await op.consultarPorChave(a, prop, chave), um.valor);
  await assert.rejects(op.consultarPorChave(admin, prop, chave), { codigo: "OPERACAO_INDISPONIVEL" });
  assert.deepEqual(await op.abrir(a, chave, [igual]), um.valor);
  await assert.rejects(op.abrir(a, chave, [diferente]), { codigo: "CHAVE_CONFLITANTE" });
  await assert.rejects(op.abrir(a, randomUUID(), [{ ...parte }]), { codigo: "PARTE_INVALIDA" });
  await assert.rejects(op.fechar(a, id), { codigo: "PARTES_INCOMPLETAS" });
  await assert.rejects(op.registrarParte(a, id, 2, parte), { codigo: "PARTE_INESPERADA" });

  const original = Client.prototype.query;
  const falha = mock.method(Client.prototype, "query", function (texto, ...args) {
    if (this.user === ctx.login && texto.startsWith("INSERT INTO bovitrack_app.importacao_itens")) {
      return original.call(this, "SELECT 1/0");
    }
    return original.call(this, texto, ...args);
  });
  try { await assert.rejects(op.registrarParte(a, id, 1, parte), { code: "22012" }); }
  finally { falha.mock.restore(); }
  assert.equal((await op.consultar(a, id)).recibos.length, 0);
  const registrar = () => op.registrarParte(a, id, 1, parte);
  const trava = "WHERE id=$1 FOR UPDATE";
  const [r1, r2] = await disputar(ctx, trava, registrar, registrar);
  assert.ifError(r1.erro);
  assert.ifError(r2.erro);
  assert.deepEqual(r1.valor, r2.valor);
  assert.deepEqual(await op.registrarParte(a, id, 1, igual), r1.valor);
  await assert.rejects(op.registrarParte(a, id, 1, diferente), { codigo: "PARTE_CONFLITANTE" });
  const fechado = await op.fechar(a, id);
  assert.equal(fechado.estado, "AGUARDA_CONFIRMACAO");
  assert.deepEqual(await op.fechar(a, id), fechado);
  assert.equal(fechado.totais.acoes, 2);
  await assert.rejects(comAtorSupabase(a, db => db.query(
    "UPDATE bovitrack_app.importacoes SET plano=NULL, estado='PREPARANDO' WHERE id=$1", [id])), { code: "23514" });
  await assert.rejects(comAtorSupabase(a, db => db.query(
    "UPDATE bovitrack_app.importacao_itens SET linha=2 WHERE operacao=$1", [id])), { code: "42501" });
  await assert.rejects(comAtorSupabase(a, db => db.query(
    "UPDATE bovitrack_app.importacao_lotes SET quantidade=1 WHERE operacao=$1", [id])), { code: "42501" });
  assert.deepEqual(await registrar(), r1.valor);
  await assert.rejects(op.registrarParte(a, id, 1, diferente), { codigo: "PARTE_CONFLITANTE" });
  assert.equal((await op.consultar(a, id)).recibos.length, 1);
  assert.equal((await op.recuperarParte(a, id, 1)).parecer.prontoParaPreparacao, true);
  for (const conta of [b, admin]) {
    await assert.rejects(op.consultar(conta, id), { codigo: "OPERACAO_INDISPONIVEL" });
    await assert.rejects(op.recuperarParte(conta, id, 1), { codigo: "PARTE_INDISPONIVEL" });
  }
  await assert.rejects(op.prepararParte(a, fontes(a, outra.id, [c])), { codigo: "PROPRIEDADE_INDISPONIVEL" });
  const partesAdmin = [];
  for (const [dono, propriedadeId] of [[ana,prop],[bia,outra.id]]) {
    const parteAdmin = await op.prepararParte(admin, fontes(admin, propriedadeId, [c, dose("v", "0007")]));
    const operacao = await op.abrir(admin, randomUUID(), [parteAdmin]);
    await op.registrarParte(admin, operacao.id, 1, parteAdmin);
    const salvo = await op.recuperarParte(admin, operacao.id, 1);
    const produto = salvo.resultado.itens[1].vacinacao.vacina.id;
    assert.equal(produto, antes.vacinas.find(v => v.usuario_id === dono.usuario.id).id);
    partesAdmin.push(produto);
    await assert.rejects(op.consultar(req(dono), operacao.id), { codigo: "OPERACAO_INDISPONIVEL" });
  }
  assert.notEqual(...partesAdmin);
  const nova = await preparar([c], sessao, 2);
  await op.abrir(a, randomUUID(), [nova]);
  await assert.rejects(abrir(), { codigo: "OPERACAO_INVALIDADA" });
  await assert.rejects(op.abrir(a, randomUUID(), [parte]), { codigo: "REVISAO_OBSOLETA" });
  const rede = await preparar([c,p]);
  const controle = await op.abrir(a, randomUUID(), [rede]);
  await respostaPerdida(ana, controle.id, rede);
  assert.equal((await op.consultar(a, controle.id)).recibos.length, 1);
  const [cancelada, tentativa] = await disputar(ctx, trava, () => op.invalidar(a, controle.id), () => op.fechar(a, controle.id));
  assert.equal(cancelada.valor.estado, "INVALIDADA");
  assert.equal(tentativa.erro.codigo, "OPERACAO_INVALIDADA");
  assert.equal((await op.consultar(a, controle.id)).plano, null);
  console.log("OK III K-S Y AA-AC idempotência, rollback, rede, concorrência e administrador");

  const separado = await preparar([p], sessao);
  await assert.rejects(op.abrir(a, randomUUID(), [diferente, separado]), { codigo: "GRUPO_DIVIDIDO" });
  await assert.rejects(op.abrir(a, randomUUID(), [parte, parte]), { codigo: "ID_LOCAL_REPETIDO" });
  for (const [itens, motivo] of [
    [[{ ...c, ignorado: true }], "SEM_ACOES"],
    [[{ ...cadastro("a", "0012"), dados: { nome: "Fixture" } }], "SEM_ACOES"],
    [[{ ...c, ignorado: true }, p], "REVISAO_NECESSARIA"],
    [[c, { ...dose("v", "0007"), aplicacaoIncerta: true }], "REVISAO_NECESSARIA"],
  ]) {
    const pendente = await preparar(itens);
    const criada = await op.abrir(a, randomUUID(), [pendente]);
    await op.registrarParte(a, criada.id, 1, pendente);
    await assert.rejects(op.fechar(a, criada.id), { codigo: motivo });
    assert.equal((await op.consultar(a, criada.id)).estado, "PREPARANDO");
  }
  const grupo = randomUUID();
  const literal = fontes(a, prop, [cadastro("l","00I2")]);
  const leitura = literal.evidencias.registros.get("l");
  leitura.origem.incerto = true;
  leitura.decisoes.push({ tipo: "leitura", idLocal: "l", sessao: literal.contexto.sessao,
    revisao: 1, propriedadeId: prop, brinco: "00I2", destino: undefined });
  const comLeitura = await op.prepararParte(a, literal);
  const confirmada = await op.abrir(a, randomUUID(), [comLeitura]);
  await op.registrarParte(a, confirmada.id, 1, comLeitura);
  assert.equal((await op.fechar(a, confirmada.id)).totais.acoes, 1);
  console.log("OK leitura literal com destino explicitamente indefinido");
  const duvida = fontes(a, prop, [c, dose("v","0007")]);
  duvida.evidencias.registros.get("v").origem.aplicacaoIncerta = true;
  const aplicacao = await op.prepararParte(a, duvida);
  const pendencia = await op.abrir(a, randomUUID(), [aplicacao]);
  await op.registrarParte(a, pendencia.id, 1, aplicacao);
  const avaliado = await op.recuperarParte(a, pendencia.id, 1);
  assert.ok(avaliado.parecer.itens[1].motivos.some(m => m.codigo === "DECISAO_PENDENTE" && m.tipo === "aplicacao"));
  await assert.rejects(op.fechar(a, pendencia.id), { codigo: "REVISAO_NECESSARIA" });
  const ativo = await preparar([c,p], grupo);
  const ignorado = await preparar([{ ...cadastro("i", "0007"), ignorado: true }], grupo);
  const mista = await op.abrir(a, randomUUID(), [ativo, ignorado]);
  await op.registrarParte(a, mista.id, 2, ignorado);
  const mudanca = await preparar([{ ...cadastro("i", "007"), ignorado: true }], grupo);
  await assert.rejects(op.registrarParte(a, mista.id, 2, mudanca), { codigo: "PARTE_CONFLITANTE" });
  await assert.rejects(op.fechar(a, mista.id), { codigo: "PARTES_INCOMPLETAS" });
  await assert.rejects(op.registrarParte(a, mista.id, 1, ignorado), { codigo: "PARTE_CONFLITANTE" });
  await op.registrarParte(a, mista.id, 1, ativo);
  assert.equal((await op.fechar(a, mista.id)).totais.ignorados, 1);
  await assert.rejects(preparar(Array.from({ length: 201 }, (_, i) => cadastro("i"+i, "b"+i))), { codigo: "PROJECAO_INVALIDA" });
  await assert.rejects(preparar([{ ...c, ignorado: true, dados: { nome: "á".repeat(262144) } }]), { codigo: "EVIDENCIA_EXCESSIVA" });
  await assert.rejects(preparar(Array.from({ length: 501 }, (_, i) => ({ ...cadastro("x"+i,"0"), ignorado:true }))),
    { codigo: "VOLUME_INVALIDO" });
  console.log("OK III T-X sequência, dependências, ignorados, referências, limites");

  const expirar = id => fixture.query("UPDATE bovitrack_app.importacoes SET expira_em=now()-interval '1 second' WHERE id=$1", [id]);
  const incompleta = await preparar([c,p]);
  const tentativaId = randomUUID();
  const antiga = await op.abrir(a, tentativaId, [incompleta]);
  await op.registrarParte(a, antiga.id, 1, incompleta);
  for (const [alvo, horas] of [[antiga.id, 24], [mista.id, 168]]) {
    const r = await fixture.query("SELECT extract(epoch FROM expira_em-now())/3600 AS horas FROM bovitrack_app.importacoes WHERE id=$1", [alvo]);
    assert.ok(Math.abs(Number(r.rows[0].horas) - horas) < 0.02);
    await expirar(alvo);
    assert.equal((await op.consultar(a, alvo)).estado, "EXPIRADA");
    await assert.rejects(op.recuperarParte(a, alvo, 1), { codigo: "PARTE_INDISPONIVEL" });
    await assert.rejects(op.fechar(a, alvo), { codigo: "OPERACAO_EXPIRADA" });
  }
  await assert.rejects(op.abrir(a, tentativaId, [incompleta]), { codigo: "OPERACAO_EXPIRADA" });
  assert.ok((await limpar(fixture)).lotes >= 3);
  assert.equal((await op.consultar(a, antiga.id)).estado, "EXPIRADA");
  await fixture.query("UPDATE bovitrack_app.importacoes SET encerrada_em=now()-interval '31 days' WHERE id=$1", [antiga.id]);
  assert.equal((await limpar(fixture)).recibos, 1);
  await assert.rejects(op.consultar(a, antiga.id), { codigo: "OPERACAO_INDISPONIVEL" });
  console.log("OK III Z 24h, 7 dias, descarte de detalhes, limpeza de recibos após 30 dias");
  await escala(ctx, a);
  const depois = await snapshot();
  assert.equal(Object.keys(antes).length, 11);
  for (const tabela of Object.keys(antes)) assert.ok(isDeepStrictEqual(antes[tabela], depois[tabela]), tabela);
  console.log("OK III 11 tabelas de negócio permanecem idênticas antes e depois dos controles e escala");
}

async function escala({ login, propriedade, fixture }, a) {
  const sessao = randomUUID();
  const linhas = ["Brinco;Nome;Peso;Vacina"];
  for (let i = 1; i <= 4999; i++) linhas.push(String(i).padStart(5,"0") + ";Teste;350.75;Fixture");
  const partes = [];
  const original = Client.prototype.query;
  let consultas = 0, total = 0, maxAtivos = 0, maxBytes = 0;
  const espiao = mock.method(Client.prototype, "query", function (sql, ...args) {
    if (this.user === login) consultas++;
    return original.call(this, sql, ...args);
  });
  let inicio = performance.now();
  function medir(etapa) {
    console.log("Escala", etapa, "ms", (performance.now()-inicio).toFixed(1), "comandos SQL", consultas);
    consultas = 0;
    inicio = performance.now();
  }
  try {
    for (let i = 1; i < linhas.length; i += 66) {
      const itens = linhas.slice(i,i+66).flatMap((linha,k) => {
        const [tag] = linha.split(";");
        return [cadastro("a"+(i+k),tag),peso("p"+(i+k),tag),dose("v"+(i+k),tag)];
      });
      const f = fontes(a, propriedade.id, itens, sessao);
      f.linhas = new Map(itens.map((item,n) => [item.idLocal, i + Math.floor(n/3) + 1]));
      partes.push(await op.prepararParte(a, f));
      maxAtivos = Math.max(maxAtivos, itens.length);
      maxBytes = Math.max(maxBytes, Buffer.byteLength(JSON.stringify(f.selecao)));
      total += itens.length;
    }
    assert.equal(total, 14997);
    console.log("Escala linhas, candidatos, lotes, máximos ativos/bytes", linhas.length, total, partes.length, maxAtivos, maxBytes);
    medir("preparar");
    const { id } = await op.abrir(a, randomUUID(), partes);
    for (const [i, parte] of partes.entries()) await op.registrarParte(a, id, i+1, parte);
    medir("persistir");
    const recibos = (await op.consultar(a,id)).recibos;
    assert.equal(recibos.length, partes.length);
    medir("consultar recibos");
    for (const r of recibos) {
      const salvo = await op.recuperarParte(a, id, r.numero);
      assert.equal(salvo.parecer.prontoParaPreparacao, true);
    }
    medir("recuperar e revalidar");
    const fechado = await op.fechar(a,id);
    assert.equal(fechado.totais.acoes, total);
    medir("fechar com nova revalidação");
    const { rows: [volume] } = await fixture.query(`SELECT count(*)::int AS itens,
      sum(pg_column_size(item) + coalesce(pg_column_size(evidencia),0))::int AS bytes_itens
      FROM bovitrack_app.importacao_itens WHERE operacao=$1`, [id]);
    assert.equal(volume.itens, total);
    console.log("Escala bytes JSONB de itens e evidências", volume.bytes_itens);
    return id;
  } finally { espiao.mock.restore(); }
}

module.exports.fixtures = { fontes, cadastro, peso, dose, disputar, escala };
