// Testes de concorrência da execução de importações em PostgreSQL descartável.
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const { Client } = require("pg");

function disputar(fixture, login) {
  return async function concorrencia(nome, primeira, segunda, { livre = false } = {}) {
    const pronta = Promise.withResolvers();
    const liberar = Promise.withResolvers();
    const original = Client.prototype.query;
    let pid;
    const espionagem = mock.method(Client.prototype, "query", async function (sql, ...args) {
      if (this.user === login && sql === "COMMIT" && !pid) {
        pid = this.processID;
        pronta.resolve();
        await liberar.promise;
      }
      return original.call(this, sql, ...args);
    });
    const p1 = primeira();
    let p2;
    try {
      await Promise.race([pronta.promise, p1]);
      assert.ok(pid, nome + ": primeira transação não chegou ao COMMIT");
      let terminou = false;
      p2 = segunda().finally(() => { terminou = true; });
      p2.catch(() => {});
      let espera;
      if (!livre) {
        const limite = Date.now() + 5000;
        while (!espera && !terminou && Date.now() < limite) {
          const { rows } = await fixture.query(`SELECT pid, wait_event,
              query LIKE '%advisory_xact%' AS catalogo
            FROM pg_stat_activity WHERE datname=current_database() AND usename=$1
              AND $2=ANY(pg_blocking_pids(pid))`, [login, pid]);
          espera = rows[0];
        }
      } else {
        await p2;
      }
      if (!livre) assert.ok(espera, nome + ": PostgreSQL não mostrou espera pelo primeiro processo");
      else assert.equal(terminou, true, nome + ": o lote independente esperou pelo primeiro");
      console.log("Concorrência", nome, pid, espera?.pid ?? "livre", espera?.wait_event ?? "");
      liberar.resolve();
      return await Promise.all([p1, p2]);
    } finally {
      liberar.resolve();
      await Promise.allSettled([p1, p2].filter(Boolean));
      espionagem.mock.restore();
    }
  };
}

module.exports = async function testar(ctx, { a, autorizar, executar }) {
  const { fixture, snapshot, chamar, ana, propriedade, login, api } = ctx;
  assert.match((await fixture.query("SELECT current_database() nome")).rows[0].nome,
    /^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const concorrencia = disputar(fixture, login);
  const base = async (prefixo, numero = prefixo) => {
    const { rows: [animal] } = await fixture.query(`INSERT INTO animais
      (nome,especie,sexo,propriedade_id,numero_brinco,peso)
      VALUES ($1,'Bovino','F',$2,$3,100) RETURNING *`,
    ["Disputa " + prefixo, propriedade.id, String(numero)]);
    return animal;
  };
  const vacina = (await fixture.query(
    "SELECT id,nome,fabricante FROM vacinas WHERE usuario_id=$1 AND nome='Fixture' ORDER BY id LIMIT 1",
    [ana.usuario.id])).rows[0];
  assert.ok(vacina, "fixture de vacinação Fixture ausente");
  const itemPeso = (idLocal, animal, peso_kg = 145) => ({ idLocal, tipo: "pesagem",
    numero_brinco: animal.numero_brinco,
    dados: { peso_kg, data_pesagem: "2026-12-01", tipo_pesagem: "ROTINA", metodo: "BALANCA" } });
  const itemDose = (idLocal, animal) => ({ idLocal, tipo: "vacinacao",
    numero_brinco: animal.numero_brinco,
    dados: { vacina: "Fixture", data_aplicacao: "2026-12-01", proxima_dose: null } });
  const iniciar = async itens => {
    const op = await autorizar(a, propriedade.id, [itens]);
    return () => executar(a, op.id, op.revisao, 1);
  };
  const contar = async tabela => (await fixture.query(
    `SELECT count(*)::int n FROM ${tabela}`)).rows[0].n;
  const manual = async (rota, dados, prova) => {
    const resposta = await fetch(api + rota, { method: "POST", headers: {
      Authorization: "Bearer " + ana.token, "Content-Type": "application/json",
      ...(prova && { "X-Confirmacao-Evento": prova }),
    }, body: JSON.stringify(dados), signal: AbortSignal.timeout(10000) });
    return { status: resposta.status, corpo: await resposta.json() };
  };

  // AI: a gravação manual vence; a execução deve esperar e exigir nova revisão.
  {
    const animal = await base("AI", "D80001");
    const run = await iniciar([itemPeso("ai-peso", animal)]);
    const antes = await contar("pesagens");
    const resultado = await concorrencia("AI manual antes da importação",
      () => chamar(ana, `/animais/${animal.id}/pesagens`, 201, "POST", itemPeso("m", animal).dados),
      async () => assert.rejects(run(), { codigo: "REVISAO_NECESSARIA" }));
    assert.equal(resultado[0].pesagem.animal_id, animal.id);
    assert.equal(await contar("pesagens"), antes + 1);
    console.log("OK AI pesagem manual primeiro, bloqueio real e revisão necessária");
  }

  // AJ: importação vence; o cadastro manual continua mostrando e respeitando confirmação.
  {
    const animal = await base("AJ", "D80002");
    const run = await iniciar([itemPeso("aj-peso", animal, 146)]);
    const dados = { peso_kg: 146, data_pesagem: "2026-12-01", tipo_pesagem: "ROTINA", metodo: "BALANCA" };
    const [importado, manualDepois] = await concorrencia("AJ importação antes do manual",
      run, () => manual(`/animais/${animal.id}/pesagens`, dados));
    assert.equal(importado.itens.length, 1);
    assert.equal(manualDepois.status, 409);
    assert.equal(manualDepois.corpo.codigo, "EVENTO_IMPORTADO_SEMELHANTE");
    assert.ok(manualDepois.corpo.confirmacao);
    const confirmado = await manual(`/animais/${animal.id}/pesagens`, dados, manualDepois.corpo.confirmacao);
    assert.equal(confirmado.status, 201);
    assert.equal(confirmado.corpo.pesagem.animal_id, animal.id);
    assert.equal((await fixture.query("SELECT count(*)::int n FROM pesagens WHERE animal_id=$1", [animal.id])).rows[0].n, 2);
    console.log("OK AJ importação primeiro, aviso manual e confirmação explícita mantida");
  }

  // AK: vacinação manual vence e invalida a revisão autorizada.
  {
    const animal = await base("AK", "D80003");
    const run = await iniciar([itemDose("ak-dose", animal)]);
    const dados = { animal_id: animal.id, vacina_id: vacina.id, data_aplicacao: "2026-12-01" };
    const antes = await contar("vacinacoes");
    const resultado = await concorrencia("AK vacinação manual antes da importação",
      () => chamar(ana, "/vacinacoes", 201, "POST", dados),
      async () => assert.rejects(run(), { codigo: "REVISAO_NECESSARIA" }));
    assert.equal(resultado[0].vacinacao.animal_id, animal.id);
    assert.equal(await contar("vacinacoes"), antes + 1);
    console.log("OK AK vacinação manual primeiro, bloqueio real e revisão necessária");
  }

  // AL: a origem importada não transforma uma confirmação manual em autorização implícita.
  {
    const animal = await base("AL", "D80004");
    const run = await iniciar([itemDose("al-dose", animal)]);
    const dados = { animal_id: animal.id, vacina_id: vacina.id, data_aplicacao: "2026-12-01" };
    const [importado, manualDepois] = await concorrencia("AL importação antes da vacinação manual",
      run, () => manual("/vacinacoes", dados));
    assert.equal(importado.itens.length, 1);
    assert.equal(manualDepois.status, 409);
    assert.equal(manualDepois.corpo.codigo, "EVENTO_IMPORTADO_SEMELHANTE");
    assert.ok(manualDepois.corpo.confirmacao);
    const confirmado = await manual("/vacinacoes", dados, manualDepois.corpo.confirmacao);
    assert.equal(confirmado.status, 201);
    assert.equal(confirmado.corpo.vacinacao.animal_id, animal.id);
    assert.equal((await fixture.query("SELECT count(*)::int n FROM vacinacoes WHERE animal_id=$1", [animal.id])).rows[0].n, 2);
    console.log("OK AL importação primeiro, aviso manual e confirmação explícita mantida");
  }

  // AM: o advisory lock do brinco novo serializa duas operações e a segunda revalida.
  {
    const animal = { numero_brinco: "D80005" };
    const item = { idLocal: "am-animal", tipo: "animal", numero_brinco: animal.numero_brinco,
      dados: { nome: "Disputa AM", especie: "Bovino", sexo: "F", data_nascimento: "2024-02-29" } };
    const primeira = await iniciar([item]);
    const segunda = await iniciar([item]);
    const [vencedora, recusada] = await concorrencia("AM mesmo brinco em duas importações",
      primeira, async () => assert.rejects(segunda(), { codigo: "REVISAO_NECESSARIA" }));
    assert.equal(vencedora.itens.length, 1);
    assert.equal(recusada, undefined);
    assert.equal((await fixture.query("SELECT count(*)::int n FROM animais WHERE propriedade_id=$1 AND numero_brinco=$2",
      [propriedade.id, animal.numero_brinco])).rows[0].n, 1);
    console.log("OK AM advisory lock do brinco, criação única e revalidação da concorrente");
  }

  // AN: duas autorizações sobre o mesmo evento não podem gravar ambas com a mesma revisão.
  {
    const animal = await base("AN", "D80006");
    const primeira = await iniciar([itemPeso("an-1", animal, 151)]);
    const segunda = await iniciar([itemPeso("an-2", animal, 151)]);
    const [vencedora] = await concorrencia("AN mesmo evento em duas importações",
      primeira, async () => assert.rejects(segunda(), { codigo: "REVISAO_NECESSARIA" }));
    assert.equal(vencedora.itens.length, 1);
    assert.equal((await fixture.query("SELECT count(*)::int n FROM pesagens WHERE animal_id=$1", [animal.id])).rows[0].n, 1);
    console.log("OK AN lock do animal, apenas um evento importado e segunda revisão exigida");
  }

  // AO: a trava compartilhada do catálogo bloqueia uma edição concorrente até o COMMIT.
  {
    const animal = await base("AO", "D80007");
    const run = await iniciar([itemDose("ao-dose", animal)]);
    const nome = "Fixture disputa AO";
    const [importado, criado] = await concorrencia("AO catálogo durante vacinação importada",
      run, () => chamar(ana, "/vacinas", 201, "POST", { nome, fabricante: "Teste" }));
    assert.equal(importado.itens.length, 1);
    assert.equal(criado.vacina.nome, nome);
    await chamar(ana, "/vacinas/" + criado.vacina.id, 200, "DELETE");
    assert.equal((await fixture.query("SELECT count(*)::int n FROM vacinas WHERE id=$1", [criado.vacina.id])).rows[0].n, 0);
    console.log("OK AO catálogo aguardou o lock compartilhado e a fixture temporária foi removida");
  }

  // AP: operações sobre animais diferentes precisam avançar sem serialização global.
  {
    const primeiroAnimal = await base("AP1", "D80008");
    const segundoAnimal = await base("AP2", "D80009");
    const primeira = await iniciar([itemPeso("ap-1", primeiroAnimal, 161)]);
    const segunda = await iniciar([itemPeso("ap-2", segundoAnimal, 162)]);
    const [r1, r2] = await concorrencia("AP animais independentes", primeira, segunda, { livre: true });
    assert.equal(r1.itens.length, 1);
    assert.equal(r2.itens.length, 1);
    assert.equal((await fixture.query("SELECT count(*)::int n FROM pesagens WHERE animal_id=ANY($1::int[])",
      [[primeiroAnimal.id, segundoAnimal.id]])).rows[0].n, 2);
    console.log("OK AP lotes independentes sem espera global");
  }

  assert.equal(ctx.pool.waitingCount, 0);
};
