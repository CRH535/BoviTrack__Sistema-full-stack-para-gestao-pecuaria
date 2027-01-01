// Cenário de escala da execução transacional. O runner fornece operações e
// fixtures; consultas de prova usam a conexão administrativa descartável.
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const { Client } = require("pg");
const { escala } = require("./importacao-controles-integration").fixtures;

const loteAlvo = 38;
const lotesTotais = 76;
const totalCandidatos = 14997;

function esperar(registro, fase, ms) {
  const atual = registro[fase] ??= { consultas: 0, ms: 0 };
  atual.consultas++;
  atual.ms += ms;
}

function validarRecibo(recibo, id, numero) {
  assert.ok(recibo && typeof recibo === "object", `recibo do lote ${numero}`);
  assert.equal(recibo.operacao, id);
  assert.equal(recibo.numero, numero);
  assert.ok(Array.isArray(recibo.itens));
  assert.ok(recibo.itens.length > 0);
  for (const item of recibo.itens) {
    assert.equal(typeof item.idLocal, "string");
    assert.equal(typeof item.tipo, "string");
    assert.equal(typeof item.classificacao, "string");
    assert.ok(Array.isArray(item.motivos));
    if (item.classificacao === "CRIADO") {
      assert.ok(Number.isInteger(item.animalId));
      if (item.tipo === "animal") assert.ok(Number.isInteger(item.registroId));
      if (item.tipo === "pesagem" || item.tipo === "vacinacao") assert.ok(Number.isInteger(item.registroId));
    }
  }
  assert.ok(Array.isArray(recibo.efeitos));
  assert.ok(recibo.concluidoEm);
}

async function provaLotes(fixture, id, esperado) {
  const { rows } = await fixture.query(
    `SELECT numero, resultado, concluido_em
       FROM bovitrack_app.execucao_lotes WHERE operacao=$1 ORDER BY numero`, [id]);
  assert.equal(rows.length, esperado);
  assert.deepEqual(rows.map(r => r.numero), Array.from({ length: esperado }, (_, i) => i + 1));
  for (const row of rows) {
    assert.ok(row.resultado && Array.isArray(row.resultado.itens));
    assert.ok(row.concluido_em);
  }
  return rows;
}

async function snapshotNegocio(fixture, propriedade) {
  const faixa = "a.propriedade_id=$1 AND a.numero_brinco ~ '^0[0-4][0-9]{3}$' AND a.numero_brinco <> '00000'";
  const consultas = [
    ["animais", `SELECT a.id,a.numero_brinco,a.peso,a.nome,a.sexo,a.especie,a.data_nascimento
      FROM animais a WHERE ${faixa} ORDER BY a.numero_brinco`],
    ["pesagens", `SELECT p.id,p.animal_id,p.data_pesagem,p.peso_kg,p.tipo_pesagem,p.metodo,o.operacao FROM pesagens p
      LEFT JOIN bovitrack_app.origens_eventos o ON o.pesagem=p.id
      JOIN animais a ON a.id=p.animal_id WHERE ${faixa} ORDER BY p.id`],
    ["vacinacoes", `SELECT v.id,v.animal_id,v.data_aplicacao,v.proxima_dose,c.nome,c.fabricante,o.operacao FROM vacinacoes v
      LEFT JOIN bovitrack_app.origens_eventos o ON o.vacinacao=v.id
      JOIN vacinas c ON c.id=v.vacina_id JOIN animais a ON a.id=v.animal_id
      JOIN propriedades pr ON pr.id=a.propriedade_id AND pr.usuario_id=c.usuario_id
      WHERE ${faixa} ORDER BY v.id`],
  ];
  const resultado = {};
  for (const [nome, sql] of consultas) resultado[nome] = (await fixture.query(sql, [propriedade])).rows;
  return resultado;
}

function conferirVinculos(snapshot, lotes, total, id) {
  const itens = new Map(lotes.flatMap(r => r.resultado.itens.map(i => [i.idLocal, i])));
  const efeitos = new Map(lotes.flatMap(r => r.resultado.efeitos.map(e => [e.destino, e])));
  assert.equal(itens.size, total * 3);
  assert.equal(efeitos.size, total);
  assert.deepEqual(contagens(snapshot), { animais: total, pesagens: total, vacinacoes: total });
  const logico = [];
  for (let i = 1; i <= total; i++) {
    const a = snapshot.animais[i-1], p = snapshot.pesagens[i-1], v = snapshot.vacinacoes[i-1];
    assert.equal(a.numero_brinco, String(i).padStart(5,"0"));
    assert.equal(p.animal_id, a.id);
    assert.equal(v.animal_id, a.id);
    assert.equal(v.operacao, id);
    assert.equal(p.operacao, id);
    assert.equal(Number(p.peso_kg), 350.75);
    assert.equal(Number(a.peso), 350.75);
    assert.equal(v.nome, "Fixture");
    assert.equal(v.data_aplicacao, "2026-03-01");
    assert.equal(p.data_pesagem, "2026-03-01");
    for (const [prefixo, linha] of [["a",a],["p",p],["v",v]]) {
      const item = itens.get(prefixo+i);
      assert.equal(item.animalId, a.id);
      assert.equal(item.registroId, linha.id);
    }
    const e = efeitos.get("a"+i);
    assert.equal(e.pesoEfetivo, e.pesoPrevisto);
    assert.equal(e.pesoEfetivo, 350.75);
    assert.equal(e.pesagemId, p.id);
    assert.equal(e.animalId, a.id);
    logico.push([a.numero_brinco,a.peso,a.nome,a.sexo,a.especie,a.data_nascimento,p.data_pesagem,
      p.peso_kg,p.tipo_pesagem,p.metodo,v.data_aplicacao,v.proxima_dose,v.nome,v.fabricante]);
  }
  return logico;
}

function contagens(snapshot) {
  return Object.fromEntries(Object.entries(snapshot).map(([nome, linhas]) => [nome, linhas.length]));
}

function idsPorOperacao(snapshot, operacao) {
  return Object.fromEntries(["pesagens", "vacinacoes"].map(nome => [nome,
    snapshot[nome].filter(row => row.operacao === operacao).map(row => row.id)]));
}

module.exports = async function testarExecucaoEscala(ctx, { a, b, aceitar, executar, consultar }) {
  const fixture = ctx.fixture;
  assert.ok(fixture?.query, "fixture independente do PostgreSQL descartável necessária");
  assert.ok(ctx.propriedade?.id && ctx.outra?.id, "duas propriedades de teste são necessárias");
  assert.notEqual(ctx.propriedade.id, ctx.outra.id);

  let fase, medicao, injetada = false, perdeuResposta = false, falhar = false, perder = false;
  let recibo38Interno = false;
  const original = Client.prototype.query;
  const espionagem = mock.method(Client.prototype, "query", async function (sql, ...args) {
    if (this.user !== ctx.login || !medicao) return original.call(this, sql, ...args);
    if (sql.includes("SELECT o.*, l.versao")) fase = "revalidacao";
    if (sql.includes("INSERT INTO animais")) fase = "gravacao";
    if (sql.includes("SELECT pg_current_xact_id")) fase = "recibos";
    if (sql === "COMMIT" && falhar) {
      injetada = true;
      throw new Error("falha sintética antes do COMMIT");
    }
    const inicio = performance.now();
    const r = await original.call(this, sql, ...args);
    if (falhar && sql.includes("registrar_execucao") && args[0][1] === loteAlvo) {
      recibo38Interno = Boolean(r.rows[0].instante);
    }
    esperar(medicao, fase, performance.now() - inicio);
    if (sql === "COMMIT" && perder) {
      perdeuResposta = true;
      throw new Error("resposta perdida após COMMIT");
    }
    return r;
  });
  let totalMs = 0, retomadaMs = 0, semFalhaMs = 0, comandosA = 0, comandosB = 0;
  async function rodar(req,id,revisao,n) {
    fase = "controleEBloqueios";
    medicao = {};
    const inicio = performance.now();
    try { return await executar(req,id,revisao,n); }
    finally {
      const ms = performance.now() - inicio;
      const comandos = Object.values(medicao).reduce((s,f) => s+f.consultas,0);
      if (req === a) { totalMs += ms; comandosA += comandos; }
      else { semFalhaMs += ms; comandosB += comandos; }
      if (req === a && n >= 38 && !falhar) retomadaMs += ms;
      if (req === a && (n === 1 || n === 38 || n === 39)) {
        console.log("Medição", n, { falhar, perder }, "ms", ms.toFixed(1), "SQL",
          comandos, JSON.stringify(medicao));
      }
      medicao = null;
    }
  }
  try {
    for (const [nome, prop] of [["principal", ctx.propriedade], ["comparacao", ctx.outra]]) {
      const ocupados = await fixture.query(
        `SELECT count(*)::int AS total FROM public.animais
          WHERE propriedade_id=$1 AND numero_brinco ~ '^0[0-4][0-9]{3}$'`, [prop.id]);
      assert.equal(ocupados.rows[0].total, 0, `${nome}: brincos da faixa de escala devem estar livres`);
    }

    const id = await escala(ctx, a);
    const idComparacao = await escala({ ...ctx, propriedade: ctx.outra }, b);
    const reciboAceite = await aceitar(a, id);
    const aceiteComparacao = await aceitar(b, idComparacao);
    assert.ok(reciboAceite?.revisao);
    assert.ok(aceiteComparacao?.revisao);

    const inicialA = await snapshotNegocio(fixture, ctx.propriedade.id);
    const inicialB = await snapshotNegocio(fixture, ctx.outra.id);
    for (let numero = 1; numero < loteAlvo; numero++) {
      const resultado = await rodar(a, id, reciboAceite.revisao, numero);
      validarRecibo(resultado, id, numero);
    }
    // Fora da transação de execução, inclusive fora da faixa de brincos da escala.
    const completo = async () => ({
      negocio: await ctx.snapshot(),
      origens: (await fixture.query("SELECT * FROM bovitrack_app.origens_eventos ORDER BY pesagem,vacinacao")).rows,
      recibos: (await fixture.query("SELECT * FROM bovitrack_app.execucao_lotes ORDER BY operacao,numero")).rows,
    });
    const antes38 = await completo();
    assert.equal(Object.keys(antes38.negocio).length,11);
    falhar = true;
    await assert.rejects(rodar(a, id, reciboAceite.revisao, loteAlvo), { codigo:"RESULTADO_DESCONHECIDO" });
    falhar = false;
    assert.equal(injetada, true);
    assert.equal(recibo38Interno, true);
    assert.deepEqual(await completo(), antes38);
    console.log("AX recibo 38 escrito antes da falha, 11 tabelas, origens e recibos integrais idênticos após rollback");

    const recibos37 = await provaLotes(fixture, id, 37);
    const aposFalha = await snapshotNegocio(fixture, ctx.propriedade.id);
    conferirVinculos(aposFalha, recibos37, 37*66, id);
    console.log("AX após rollback, recibos", recibos37.length, "negócio", contagens(aposFalha), "origens",37*66*2);
    const depoisB = await snapshotNegocio(fixture, ctx.outra.id);
    assert.deepEqual(depoisB, inicialB, "a propriedade da segunda operação não deve ser tocada");
    assert.deepEqual(contagens(aposFalha), {
      animais: inicialA.animais.length + recibos37.reduce((n, r) => n + r.resultado.itens.filter(i => i.tipo === "animal" && i.classificacao === "CRIADO").length, 0),
      pesagens: inicialA.pesagens.length + recibos37.reduce((n, r) => n + r.resultado.itens.filter(i => i.tipo === "pesagem" && i.classificacao === "CRIADO").length, 0),
      vacinacoes: inicialA.vacinacoes.length + recibos37.reduce((n, r) => n + r.resultado.itens.filter(i => i.tipo === "vacinacao" && i.classificacao === "CRIADO").length, 0),
    });
    assert.deepEqual(idsPorOperacao(aposFalha, id).pesagens,
      recibos37.flatMap(r => r.resultado.itens.filter(i => i.tipo === "pesagem" && i.classificacao === "CRIADO").map(i => i.registroId)));
    assert.deepEqual(idsPorOperacao(aposFalha, id).vacinacoes,
      recibos37.flatMap(r => r.resultado.itens.filter(i => i.tipo === "vacinacao" && i.classificacao === "CRIADO").map(i => i.registroId)));
    assert.deepEqual(await fixture.query(
      "SELECT numero FROM bovitrack_app.execucao_lotes WHERE operacao=$1 AND numero=38", [id]).then(r => r.rows), []);

    const parcial = await consultar(a, id, reciboAceite.revisao, loteAlvo);
    assert.equal(parcial.estado, "PARCIAL");
    assert.equal(parcial.concluidos, 37);
    assert.equal(parcial.proximo, 38);
    assert.equal(parcial.recibo, null);

    const idAntesRecuperacao = recibos37.map(r => [r.numero, r.resultado]);
    await assert.rejects(executar(a,id,reciboAceite.revisao,39), { codigo:"LOTE_FORA_DE_ORDEM" });
    console.log("AX estado", parcial.estado, "próximo", parcial.proximo, "recibo 38", parcial.recibo);
    const operacao38 = await rodar(a, id, reciboAceite.revisao, 38);
    validarRecibo(operacao38, id, 38);
    assert.deepEqual((await provaLotes(fixture, id, 38)).slice(0, 37).map(r => [r.numero, r.resultado]), idAntesRecuperacao);

    // Simula a resposta perdida depois que o SQL de COMMIT retornou sucesso.
    perder = true;
    await assert.rejects(rodar(a,id,reciboAceite.revisao,39), { codigo:"RESULTADO_DESCONHECIDO" });
    perder = false;
    assert.equal(perdeuResposta, true);
    const recibo39 = await consultar(a, id, reciboAceite.revisao, 39);
    assert.ok(["PARCIAL", "CONCLUIDA"].includes(recibo39.estado));
    assert.equal(recibo39.recibo?.numero, 39);
    const recuperado = structuredClone(recibo39.recibo);
    validarRecibo(recuperado, id, 39);
    assert.deepEqual(await rodar(a, id, reciboAceite.revisao, 39), recuperado,
      "repetição da tentativa deve devolver o recibo gravado sem avançar lote");
    for (let numero = 40; numero <= lotesTotais; numero++) {
      const r = await rodar(a, id, reciboAceite.revisao, numero);
      validarRecibo(r, id, numero);
    }
    console.log("OK AY AZ retomada até o lote 76, perda no 39 recuperada");
    for (let numero = 1; numero <= lotesTotais; numero++) {
      const r = await rodar(b, idComparacao, aceiteComparacao.revisao, numero);
      validarRecibo(r, idComparacao, numero);
    }
    const todos = await provaLotes(fixture, id, lotesTotais);
    const controle = await provaLotes(fixture, idComparacao, lotesTotais);
    const finalA = await snapshotNegocio(fixture, ctx.propriedade.id);
    const finalB = await snapshotNegocio(fixture, ctx.outra.id);
    assert.deepEqual(todos.slice(0,37), recibos37);
    assert.deepEqual(conferirVinculos(finalA,todos,4999,id), conferirVinculos(finalB,controle,4999,idComparacao));
    assert.equal(todos.reduce((n, r) => n + r.resultado.itens.length, 0), totalCandidatos);
    assert.deepEqual(contagens(finalA), contagens(finalB), "resultado lógico equivalente nas duas propriedades");
    assert.ok(finalA.animais.every(animal => animal.numero_brinco >= "00001" && animal.numero_brinco <= "04999"));
    assert.ok(finalA.pesagens.every(row => row.operacao === id));
    assert.ok(finalA.vacinacoes.every(row => row.operacao === id));
    assert.ok(finalB.pesagens.every(row => row.operacao === idComparacao));
    assert.ok(finalB.vacinacoes.every(row => row.operacao === idComparacao));
    const encerrado = await consultar(a, id, reciboAceite.revisao, lotesTotais);
    assert.equal(encerrado.estado, "CONCLUIDA");
    assert.equal(encerrado.concluidos, lotesTotais);
    assert.equal(encerrado.proximo, null);
    assert.deepEqual(await executar(a, id, reciboAceite.revisao, lotesTotais), encerrado.recibo,
      "reenvio final devolve resultado persistido");

    console.log("Escala de execução sanitizada", JSON.stringify({
      candidatos: totalCandidatos, lotes: lotesTotais, falhaAntesCommit: 38,
      confirmadosNaInterrupcao: 37, retomada: 38, respostaPerdidaAposCommit: 39,
      recuperacaoSemDuplicidade: true, propriedadesIsoladas: 2,
      contagensFinais: contagens(finalA),
      totalMs, retomadaMs, semFalhaMs, comandosA, comandosB,
    }));
  } finally { espionagem.mock.restore(); }
};
