// Somente no banco descartável do runner --importacao. Nunca montado no app.
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { mock } = require("node:test");
const { isDeepStrictEqual } = require("node:util");
const express = require("express");
const { Client } = require("pg");
const { autenticar } = require("../middleware/autenticacao");
const { identidadeDaRequisicao, rotaComBanco } = require("../database/contextoRls");
const { conferirParaRevisao, revalidarLote } = require("../services/revalidacaoImportacao");

const novo = (numero_brinco, idLocal = "a") => ({ tipo: "animal", idLocal, numero_brinco,
  dados: { nome: "Nova", especie: "Bovino", sexo: "F", data_nascimento: "2024-02-29" } });
const peso = (numero_brinco, peso_kg = 490, data_pesagem = "2026-03-01") => ({
  tipo: "pesagem", idLocal: "p", numero_brinco, dados: { peso_kg, data_pesagem, tipo_pesagem: "ROTINA" },
});
const dose = (numero_brinco, vacina = "Vacina A", fabricante) => ({
  tipo: "vacinacao", idLocal: "v", numero_brinco, dados: { vacina, fabricante, data_aplicacao: "2026-03-01" },
});
function bloqueado(r, ...codigos) {
  assert.equal(r.prontoParaPreparacao, false);
  for (const codigo of codigos) assert.ok(r.itens.some(i => i.motivos.some(m => m.codigo === codigo)), codigo);
}

module.exports = async function testar({ fixture, snapshot, login, ana, bia, operador, a, b, animais }) {
  assert.match((await fixture.query("SELECT current_database() AS nome")).rows[0].nome, /^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const app = express();
  // Requisições seriadas. Apenas a seleção trafega por HTTP. O contexto e as
  // decisões das fixtures são fornecidos fora do corpo, como na chamada interna.
  let chamada;
  let leituras = 0, revalidacoes = 0, alteracoes = 0;
  const sql = [];
  const original = Client.prototype.query;
  const rastreio = mock.method(Client.prototype, "query", function (texto, ...args) {
    if (this.user === login) sql.push(texto);
    return original.call(this, texto, ...args);
  });
  app.post("/", express.json(), autenticar, rotaComBanco(async (req, res, cliente, responder) => {
    const { anterior, propriedadeId, configurar, defeito, sessao, revisao } = chamada;
    const contexto = { ...identidadeDaRequisicao(req), propriedadeId, sessao, revisao };
    if (!anterior) {
      const registros = new Map(chamada.revisados.filter(i => !i.ignorado).map(i => [i.idLocal, {
        item: i, origem: structuredClone(i), exigencias: [], decisoes: [], impedimentos: [],
      }]));
      configurar?.(registros, contexto);
      chamada.foto = await conferirParaRevisao(cliente, contexto, req.body, { contexto, registros });
      return responder(200, {});
    }
    const db = !defeito ? cliente : { async query(texto, parametros) {
      if (texto.includes("FROM pesagens") && defeito === "sql") return cliente.query("SELECT 1/0");
      const r = await cliente.query(texto, parametros);
      if (texto.includes("FROM pesagens") && defeito === "parcial") r.rows.pop();
      return r;
    } };
    const inicio = performance.now();
    const resultado = await revalidarLote(db, contexto, req.body, anterior);
    chamada.ms = performance.now() - inicio;
    responder(200, resultado);
  }));
  app.use((erro, req, res, next) => {
    const status = { PROPRIEDADE_NAO_ENCONTRADA: 404, CONTEXTO_INCOMPATIVEL: 409,
      SELECAO_INCOMPATIVEL: 409, PROJECAO_INVALIDA: 400 }[erro.codigo] ?? 500;
    chamada.erro = erro;
    res.status(status).json({ codigo: erro.codigo ?? erro.code });
  });

  const servidor = app.listen(0, "127.0.0.1");
  const diferentes = (antes, depois) => Object.keys(antes).filter(k => !isDeepStrictEqual(antes[k], depois[k]));
  async function executar(itens, opcoes) {
    chamada = { conta: ana, propriedadeId: a, sessao: "rascunho", revisao: 1, status: 200,
      revisados: JSON.parse(JSON.stringify(itens)), ...opcoes };
    const { conta, anterior, status } = chamada;
    const antes = await snapshot();
    assert.equal(Object.keys(antes).length, 11);
    sql.length = 0;
    const resposta = await fetch("http://127.0.0.1:" + servidor.address().port, {
      method: "POST", headers: { "Content-Type": "application/json",
        ...(conta && { Authorization: "Bearer " + conta.token }) }, body: JSON.stringify({ itens }),
    });
    const corpo = await resposta.json();
    assert.deepEqual(diferentes(antes, await snapshot()), []);
    if (anterior) revalidacoes++;
    else leituras++;
    if (resposta.status !== status && chamada.erro) throw chamada.erro;
    assert.equal(resposta.status, status);
    assert.ok(sql.every(q => /^(BEGIN|SET |SELECT|COMMIT|ROLLBACK)/.test(q)));
    if (status === 200) {
      assert.ok(sql.includes("SET TRANSACTION READ ONLY"));
      assert.ok(sql.some(q => q.includes("row_security_active")));
      assert.equal(sql.at(-1), "COMMIT");
    } else assert.equal(corpo.prontoParaPreparacao, undefined);
    return chamada.foto ?? corpo;
  }
  const revalidar = (anterior, itens, opcoes) => executar(itens, { anterior, ...opcoes });
  // Cada mutação usa o cliente independente de fixtures, em autocommit, fora da janela medida.
  async function alterar(tabela, comando, parametros) {
    const antes = await snapshot();
    const r = await fixture.query(comando, parametros);
    assert.equal(r.rowCount, 1);
    assert.deepEqual(diferentes(antes, await snapshot()), [tabela]);
    alteracoes++;
    console.log("Fixture isolada", alteracoes, tabela);
  }
  try {
    await once(servidor, "listening");
    const temporarios = [novo("012"), peso("012"), dose("012")];
    const temp = await executar(temporarios);
    const r = await revalidar(temp, temporarios);
    assert.equal(r.prontoParaPreparacao, true);
    assert.deepEqual(r.itens.map(i => i.dependencias), [[], ["a"], ["a"]]);
    assert.equal(r.itens[1].efeitos[0].exigeAceite, true);

    const cadastro = { ...novo("0012", "lua"), dados: { nome: "Lua" } };
    const misto = [cadastro, ...temporarios, { ...peso("12"), idLocal: "doze" }];
    const revisado = await executar(misto);
    const avaliado = await revalidar(revisado, misto);
    assert.equal(avaliado.prontoParaPreparacao, true);
    assert.equal(avaliado.resumo.referencias, 1);
    assert.deepEqual(avaliado.itens.map(i => i.brinco), ["0012", "012", "012", "012", "12"]);
    const ref = await revalidar(await executar([cadastro]), [cadastro]);
    assert.equal(ref.resumo.referencias, 1);
    bloqueado(ref);
    console.log("OK 5.2B A/B/C/U cadastro, temporários, referências, zeros e seleção sem criações");

    const doses = [dose("0012")];
    let fotoA;
    for (const [conta, propriedadeId, indice] of [[ana, a, 0], [bia, b, 1], [operador, a, 0], [operador, b, 1]]) {
      const escopo = { conta, propriedadeId };
      const foto = await executar(doses, escopo);
      if (conta === ana) fotoA = foto;
      const [v] = foto.resultado.itens;
      assert.equal(v.animal.id, animais[indice].id);
      assert.equal(v.vacinacao.vacina.fabricante, indice ? "Lab B" : "Lab A");
      assert.equal((await revalidar(foto, doses, escopo)).prontoParaPreparacao, true);
      if (conta === operador && propriedadeId === a) {
        await revalidar(foto, doses, { conta, propriedadeId: b, status: 409 });
      }
    }
    await revalidar(fotoA, doses, { conta: null, status: 401 });
    await revalidar(fotoA, doses, { conta: { token: "invalido" }, status: 401 });
    for (const [conta, propriedadeId] of [[ana, b], [bia, a]]) {
      await revalidar(fotoA, doses, { conta, propriedadeId, status: 404 });
      assert.ok(!sql.some(q => q.includes("FROM animais")));
    }
    for (const mudar of [{ sessao: "outra" }, { revisao: 2 }, { conta: operador }]) {
      await revalidar(fotoA, doses, { ...mudar, status: 409 });
    }
    console.log("OK 5.2B D/E/F/G usuários e admin, animal e catálogo por propriedade, acesso e contexto");

    const homologas = [dose("0012", "Homônima", "Norte"), { ...dose("0012", "Homônima", "Sul"), idLocal: "sul" }];
    const produtos = await executar(homologas);
    const [norte, sul] = produtos.resultado.itens.map(i => i.vacinacao.vacina);
    assert.notEqual(norte.id, sul.id);
    assert.equal((await revalidar(produtos, homologas)).prontoParaPreparacao, true);
    for (const confirmar of [false, true]) {
      const foto = await executar(homologas, { configurar(registros) {
        const v = registros.get("v");
        v.origem.aplicacaoIncerta = true;
        v.exigencias.push("produto");
        const d = { tipo: "produto", idLocal: "v", propriedadeId: a, sessao: "rascunho", revisao: 1,
          brinco: "0012", destino: animais[0].id, produto: norte };
        v.decisoes.push(d);
        if (confirmar) v.decisoes.push({ ...d, tipo: "aplicacao", data: "2026-03-01" });
      } });
      const parecer = await revalidar(foto, homologas);
      assert.equal(parecer.prontoParaPreparacao, confirmar);
      if (!confirmar) bloqueado(parecer, "DECISAO_PENDENTE");
    }
    console.log("OK 5.2B N/O produtos distintos e aplicação explícita");

    const medidas = [];
    for (const n of [1, 200]) {
      const itens = Array.from({ length: n }, (_, i) => ({ ...peso("P-" + (i + 1)), idLocal: "p" + i }));
      const foto = await executar(itens);
      const parecer = await revalidar(foto, itens);
      assert.equal(parecer.prontoParaPreparacao, true);
      assert.equal(parecer.resumo.aptos.pesagem, n);
      assert.ok(parecer.itens.every(i => i.efeitos.length === 1 && i.efeitos[0].pesoAtual === 300 &&
        i.efeitos[0].pesoPrevisto === 490 && i.efeitos[0].exigeAceite));
      const negocio = sql.filter(q => /FROM (animais|propriedades|pesagens)/.test(q)).length;
      assert.equal(sql.filter(q => q.includes("FROM pesagens")).length, 1);
      medidas.push([sql.length, negocio]);
      console.log("OK 5.2B Z", n, "animais, SQL total/negócio", sql.length, negocio, "serviço ms", chamada.ms.toFixed(2));
    }
    assert.deepEqual(medidas[0], medidas[1]);

    const impactos = [peso("0012"), { ...peso("0099"), idLocal: "manual" }];
    const efeitos = await revalidar(await executar(impactos), impactos);
    assert.equal(efeitos.prontoParaPreparacao, true);
    assert.deepEqual(efeitos.itens.map(i => i.efeitos), [
      [{ tipo: "PESO_ATUAL", pesoAtual: 100, pesoPrevisto: 350, origem: "HISTORICO",
        avisos: ["RESSINCRONIZACAO_COM_HISTORICO"], exigeAceite: true }],
      [{ tipo: "PESO_ATUAL", pesoAtual: 85, pesoPrevisto: 490, origem: "IMPORTACAO",
        avisos: ["SUBSTITUICAO_PESO_MANUAL"], exigeAceite: true }],
    ]);
    console.log("OK 5.2B Z ressincronização e substituição do peso manual exigem aceite");

    const atual = [peso("P-1", 300)];
    await executar(atual, { revisados: [peso("P-1")], status: 409 });
    const anterior = await executar(atual);
    bloqueado(await revalidar(anterior, [peso("P-1")]), "CONTEUDO_ALTERADO", "PREVISAO_ALTERADA");
    const retroativa = [peso("P-1", 270, "2026-01-31")];
    const retro = await revalidar(await executar(retroativa), retroativa);
    assert.equal(retro.prontoParaPreparacao, true);
    const [efeito] = retro.itens[0].efeitos;
    assert.equal(efeito.origem, "HISTORICO");
    assert.equal(efeito.pesoPrevisto, 300);
    assert.equal(efeito.exigeAceite, false);
    for (const [defeito, codigo] of [["sql", "22012"], ["parcial", "CONSULTA_INCOMPLETA"]]) {
      assert.equal((await revalidar(anterior, atual, { defeito, status: 500 })).codigo, codigo);
      assert.equal(sql.at(-1), "ROLLBACK");
    }
    assert.equal((await revalidar(anterior, atual)).prontoParaPreparacao, true);
    console.log("OK 5.2B P/R/V 300 para 490 bloqueado, retroativa, falha SQL, truncamento simulado e recuperação");

    await alterar("animais", `INSERT INTO animais(nome, especie, sexo, propriedade_id, numero_brinco)
      VALUES ('Nova', 'Bovino', 'F', $1, '012')`, [a]);
    bloqueado(await revalidar(temp, temporarios), "DESTINO_ALTERADO", "CADASTRO_ALTERADO");
    const decisao = await executar(doses, { configurar(registros) {
      const v = registros.get("v");
      v.exigencias.push("identidade");
      v.decisoes.push({ tipo: "identidade", idLocal: "v", propriedadeId: a, sessao: "rascunho",
        revisao: 1, brinco: "0012", destino: animais[0].id });
    } });
    assert.equal((await revalidar(decisao, doses)).prontoParaPreparacao, true);
    await alterar("animais", "UPDATE animais SET raca='Gir' WHERE id=$1", [animais[0].id]);
    bloqueado(await revalidar(decisao, doses), "CADASTRO_ALTERADO");
    const duplicada = [peso("P-2")];
    const antesPeso = await executar(duplicada);
    const antesDose = await executar(doses);
    await alterar("pesagens", `INSERT INTO pesagens(animal_id,data_pesagem,peso_kg,tipo_pesagem)
      SELECT id,'2026-03-01',490,'ROTINA' FROM animais WHERE propriedade_id=$1 AND numero_brinco='P-2'`, [a]);
    bloqueado(await revalidar(antesPeso, duplicada), "POSSIVEL_DUPLICIDADE_HISTORICA");
    await alterar("vacinacoes", "INSERT INTO vacinacoes(animal_id,vacina_id,data_aplicacao) VALUES ($1,$2,'2026-03-01')",
      [animais[0].id, antesDose.resultado.itens[0].vacinacao.vacina.id]);
    bloqueado(await revalidar(antesDose, doses), "POSSIVEL_DUPLICIDADE_HISTORICA");
    await alterar("pesagens", `INSERT INTO pesagens(animal_id,data_pesagem,peso_kg,tipo_pesagem)
      SELECT id,'2026-04-10',420,'ROTINA' FROM animais WHERE propriedade_id=$1 AND numero_brinco='P-1'`, [a]);
    bloqueado(await revalidar(anterior, atual), "PREVISAO_ALTERADA");
    console.log("OK 5.2B I/J/K/L/Q cadastro concorrente, raça após decisão, duas duplicidades e nova última pesagem");

    for (const [n, comando, codigo] of [
      [1, "UPDATE vacinas SET fabricante='Novo' WHERE id=$1", "PRODUTO_ALTERADO"],
      [2, "DELETE FROM vacinas WHERE id=$1", "VACINA_NAO_ENCONTRADA"],
      [3, "INSERT INTO vacinas(nome,usuario_id) SELECT nome,usuario_id FROM vacinas WHERE id=$1", "VACINA_AMBIGUA"],
    ]) {
      const item = [dose("0012", "Produto " + n)];
      const antes = await executar(item);
      assert.equal((await revalidar(antes, item)).prontoParaPreparacao, true);
      await alterar("vacinas", comando, [antes.resultado.itens[0].vacinacao.vacina.id]);
      bloqueado(await revalidar(antes, item), codigo, "CONFERENCIA_ALTERADA");
    }
    console.log("OK 5.2B M produto alterado, removido e ambíguo");
    // Sessão ainda reconhecida pelo simulador HTTP, revogada no PostgreSQL.
    await fixture.query("UPDATE auth.sessions SET not_after = now() - interval '1 minute' WHERE user_id=$1", [ana.usuario.id]);
    await revalidar(fotoA, doses, { status: 401 });
    assert.equal(sql.at(-1), "ROLLBACK");
    console.log("OK 5.2B F sessão expirada no banco");
    console.log("OK 5.2B", leituras, "prévias,", revalidacoes, "revalidações/tentativas,",
      alteracoes, "mutações planejadas separadas, 11 tabelas idênticas por chamada");
  } finally {
    rastreio.mock.restore();
    await new Promise(resolve => servidor.close(resolve));
  }
};
