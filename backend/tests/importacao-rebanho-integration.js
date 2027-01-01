// Executar com node scripts/test-supabase-isolated.cjs --importacao.
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const { Client } = require("pg");
const { comAtorSupabase } = require("../database/contextoRls");
const { LIMITE_ITENS } = require("../services/importacaoRebanho");
const { prepararVacinacoes, testarVacinacoes, aplicacao } = require("./importacao-vacinacoes-integration");

module.exports = async function testarImportacao({
  fixture, snapshot, chamar, api, login, ana, bia, operador, propriedade, outra, idDaSessao,
}) {
  const { rows: [banco] } = await fixture.query("SELECT current_database() AS nome");
  assert.match(banco.nome, /^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const a = propriedade.id;
  const b = outra.id;
  const rota = (id) => `/propriedades/${id}/importacao/conferir`;
  const consultar = (conta, id, itens, status = 200) => chamar(conta, rota(id), status, "POST", { itens });
  const item = { idLocal: "2-animal", tipo: "animal", numero_brinco: "0012" };

  // As duas fazendas já têm um animal com histórico criado pelo runner.
  const animais = [];
  for (const [id, nome] of [[a, "Lua"], [b, "Sol"]]) {
    const { rows: [animal] } = await fixture.query(
      `UPDATE animais SET nome=$1, numero_brinco='0012', peso=100,
         raca='Nelore', data_nascimento='2024-02-29' WHERE propriedade_id=$2
       RETURNING id, numero_brinco, nome`, [nome, id]);
    animais.push(animal);
  }
  const tags = ["12", "ABC-012", "abc-012", "A  B:#%_+", "00I2"];
  for (const tag of tags) {
    await fixture.query(`INSERT INTO animais (nome, especie, sexo, propriedade_id, numero_brinco)
      VALUES ('Teste', 'Bovino', 'F', $1, $2)`, [a, tag]);
  }

  // Sem filtro de proprietário nesta prova: a visibilidade depende do RLS no PostgreSQL.
  for (const [conta, perfil, ids] of [[ana, "usuario", [a]], [bia, "usuario", [b]], [operador, "admin", [a, b]]]) {
    await comAtorSupabase({
      usuario: { id: conta.usuario.id, perfil }, autenticacao: { sessionId: idDaSessao(conta.token) },
    }, async (cliente) => {
      const { rows: [contexto] } = await cliente.query(`SELECT current_user AS papel,
        row_security_active('animais') AS animais, row_security_active('propriedades') AS propriedades,
        row_security_active('pesagens') AS pesagens, row_security_active('vacinas') AS vacinas,
        row_security_active('vacinacoes') AS vacinacoes`);
      assert.deepEqual(contexto, { papel: "bovitrack_api", animais: true, propriedades: true,
        pesagens: true, vacinas: true, vacinacoes: true });
      const doses = await cliente.query("SELECT DISTINCT animal_id FROM vacinacoes ORDER BY 1");
      assert.deepEqual(doses.rows.map((r) => r.animal_id), animais.filter((_, i) => ids.includes([a, b][i])).map((r) => r.id));
      const pesos = await cliente.query("SELECT DISTINCT animal_id FROM pesagens ORDER BY 1");
      assert.deepEqual(pesos.rows.map((r) => r.animal_id), animais.filter((_, i) => ids.includes([a, b][i])).map((r) => r.id));
      const visiveis = await cliente.query("SELECT DISTINCT propriedade_id FROM animais ORDER BY 1");
      assert.deepEqual(visiveis.rows.map((r) => r.propriedade_id), ids);
    });
  }
  console.log("OK B: bovitrack_api com RLS ativo, propriedades visíveis A=1, B=1, admin=2");

  // Escritas individuais só na preparação da base descartável, antes da conferência.
  const individual = { propriedade_id: a, mae_id: animais[0].id, nome: "  Filha ", especie: "Bovino",
    sexo: " f ", data_nascimento: "2025-04-11", peso: "80.00" };
  const { animal: criada } = await chamar(ana, "/animais", 201, "POST", individual);
  assert.equal(criada.nome, "Filha");
  assert.equal(criada.numero_brinco, null);
  assert.equal(criada.sexo, "F");
  assert.equal(criada.mae_id, animais[0].id);
  const edicao = `/animais/${criada.id}`;
  const atualizado = { ...individual, nome: "Flor", numero_brinco: " 0099 ", peso: 85 };
  const { animal: editada } = await chamar(ana, edicao, 200, "PUT", atualizado);
  assert.equal(editada.numero_brinco, "0099");
  assert.equal(editada.nome, "Flor");
  assert.equal(editada.data_nascimento, individual.data_nascimento);
  assert.equal(Number(editada.peso), 85);
  assert.equal(editada.mae_id, animais[0].id);
  await chamar(bia, edicao, 404, "PUT", atualizado);
  for (const [metodo, url] of [["POST", "/animais"], ["PUT", edicao]]) {
    assert.deepEqual(await chamar(ana, url, 400, metodo, {}), { mensagem: "Nome é obrigatório" });
    assert.deepEqual(await chamar(ana, url, 400, metodo, { ...individual, sexo: "X", mae_id: -1 }),
      { mensagem: "Mãe inválida" });
    await chamar(ana, url, 400, metodo, { ...individual, mae_id: animais[1].id });
    await chamar(ana, url, 409, metodo, { ...individual, numero_brinco: "0012" });
  }
  console.log("OK E: POST e PUT individuais, mãe, data, peso, brinco opcional, 400/404/409 e primeiro erro");

  // Histórico sintético anterior à janela auditada. A desmama já está concluída.
  await fixture.query(`WITH medida AS (
    INSERT INTO pesagens(animal_id, data_pesagem, peso_kg, tipo_pesagem)
    VALUES ($1,'2026-07-01',190,'DESMAMA') RETURNING id
  ) UPDATE desmamas SET status='CONCLUIDA', data_desmama='2026-07-01', peso_desmama_id=medida.id
    FROM medida WHERE animal_id=$1`, [animais[0].id]);
  await fixture.query(`INSERT INTO pesagens(animal_id, data_pesagem, peso_kg, tipo_pesagem, metodo)
    VALUES ($1,'2026-12-15',350,'ROTINA','BALANCA'), ($2,'2026-12-15',260,'ROTINA','FITA')`,
  [animais[0].id, animais[1].id]);
  const { rows: [doze] } = await fixture.query(
    "UPDATE animais SET peso=450 WHERE propriedade_id=$1 AND numero_brinco='12' RETURNING id", [a]);
  await fixture.query(`INSERT INTO pesagens(animal_id, data_pesagem, peso_kg, tipo_pesagem)
    VALUES ($1,'2026-12-10',440,'ROTINA'), ($1,'2026-12-10',450,'ROTINA'), ($1,'2026-01-10',410,'ROTINA')`, [doze.id]);
  await fixture.query(`WITH rebanho AS (
    INSERT INTO animais (nome, especie, sexo, propriedade_id, numero_brinco, peso)
    SELECT 'Teste', 'Bovino', 'F', $1, 'P-' || n, 300 FROM generate_series(1, 200) n RETURNING id
  ) INSERT INTO pesagens(animal_id, data_pesagem, peso_kg, tipo_pesagem)
    SELECT id,'2026-02-03',300,'ROTINA' FROM rebanho`, [a]);
  const catalogo = await prepararVacinacoes({ fixture, chamar, ana, bia, operador, animais });
  const antes = await snapshot();
  const rotaAnimal = `/animais/${animais[0].id}`;
  const historicoDesmama = await chamar(ana, rotaAnimal + "/desmamas");
  assert.equal(historicoDesmama.status_atual, "DESMAMADO");
  assert.equal(historicoDesmama.eventos[0].peso_desmama, 190);
  await chamar(bia, rotaAnimal + "/pesagens", 404);
  await chamar(bia, rotaAnimal + "/desmamas", 404);
  const idMedida = historicoDesmama.eventos[0].peso_desmama_id;
  for (const [metodo, url] of [["POST", rotaAnimal + "/pesagens"], ["PUT", `/pesagens/${idMedida}`]]) {
    const erro = await chamar(ana, url, 400, metodo, { peso_kg: false, data_pesagem: "inválida", metodo: 1 });
    assert.deepEqual(erro, { mensagem: "Peso deve ser um número válido" });
  }
  console.log("OK rotas individuais: primeiro erro de POST/PUT, histórico de desmama e isolamento das leituras");
  const semImportacoes = async () => {
    const tabelas = await fixture.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE '%importa%'");
    assert.equal(tabelas.rowCount, 0);
  };
  await semImportacoes();

  const consultas = [];
  const query = Client.prototype.query;
  const rastreio = mock.method(Client.prototype, "query", function (sql, ...args) {
    if (this.user === login) consultas.push({ sql, quantidade: sql.includes("ANY(") ? args[0][1].length : 0 });
    return query.call(this, sql, ...args);
  });
  try {
    const candidato = { ...item, dados: { nome: "Estrela", sexo: " f ", raca: "Angus" } };
    const semToken = await fetch(api + rota(a), { method: "POST" });
    assert.equal(semToken.status, 401);
    await consultar(ana, "1e0", [item], 400);
    await consultar(ana, "0", [item], 400);
    const ausente = await consultar(ana, 2147483647, [item], 404);
    assert.deepEqual(ausente, { mensagem: "Propriedade não encontrada" });
    assert.deepEqual(await consultar(ana, b, [item], 404), ausente);
    assert.deepEqual(await consultar(bia, a, [item], 404), ausente);
    assert.deepEqual(await consultar(ana, b, [candidato], 404), ausente);
    assert.deepEqual(await consultar(bia, a, [candidato], 404), ausente);
    const medida = { idLocal: "medida", tipo: "pesagem", numero_brinco: "0012",
      dados: { data_pesagem: "2026-12-15", peso_kg: "350.00", tipo_pesagem: "ROTINA", metodo: "BALANCA" } };
    assert.deepEqual(await consultar(ana, b, [medida], 404), ausente);
    assert.deepEqual(await consultar(bia, a, [medida], 404), ausente);
    assert.deepEqual(await consultar(bia, a, [aplicacao], 404), ausente);
    assert.deepEqual(await consultar(ana, b, [aplicacao], 404), ausente);
    assert.ok(!consultas.some(({ sql }) => /JOIN vacin/i.test(sql)));
    assert.ok(!consultas.some(({ sql }) => /FROM pesagens/i.test(sql)));
    assert.ok(!consultas.some(({ sql }) => /FROM animais/i.test(sql)));
    for (const [conta, id, esperado] of [[ana, a, animais[0]], [bia, b, animais[1]],
      [operador, a, animais[0]], [operador, b, animais[1]]]) {
      const resposta = await consultar(conta, id, [item]);
      assert.deepEqual(resposta, { itens: [{ idLocal: "2-animal", tipo: "animal", codigo: "ANIMAL_ENCONTRADO",
        mensagem: "Animal encontrado na propriedade.", animal: esperado }] });
      const conferida = await consultar(conta, id, [medida]);
      assert.deepEqual(await consultar(conta, id, [medida]), conferida);
      assert.equal(conferida.previsoesPeso[0].animalId, esperado.id);
      assert.equal(conferida.previsoesPeso[0].ultimaPesagem.peso_kg, id === a ? 350 : 260);
      const { avisos } = conferida.itens[0].pesagem;
      if (id === a) {
        assert.equal(avisos.length, 1);
        assert.equal(avisos[0].codigo, "POSSIVEL_DUPLICIDADE_HISTORICA");
        assert.equal(avisos[0].comparacao, "equivalente");
        assert.deepEqual(avisos[0].registro, { ...medida.dados, peso_kg: 350 });
        assert.equal(conferida.previsoesPeso[0].pesoPrevisto, null);
      } else {
        assert.deepEqual(avisos, []);
        assert.equal(conferida.previsoesPeso[0].codigo, "CONDICIONADA");
      }
      const lista = await chamar(conta, `/propriedades/${id}/animais`);
      assert.ok(lista.every((animal) => animal.propriedade_id === id));
      assert.ok(lista.some((animal) => animal.id === esperado.id));
      const evento = { idLocal: "evt", tipo: "pesagem", numero_brinco: "0012" };
      const { itens: [existente, pesagem] } = await consultar(conta, id, [candidato, evento]);
      assert.deepEqual(existente.animal, esperado);
      assert.equal(existente.cadastro.codigo, "EXISTENTE");
      assert.deepEqual(existente.cadastro.comparacoes, [
        { campo: "nome", codigo: "DIVERGENTE", atual: esperado.nome, informado: "Estrela" },
        { campo: "sexo", codigo: "EQUIVALENTE" },
        { campo: "raca", codigo: "DIVERGENTE", atual: "Nelore", informado: "Angus" },
      ]);
      assert.deepEqual(pesagem.animal, esperado);
      assert.equal(pesagem.vinculo.codigo, "PENDENTE_AMBIGUIDADE");
      const { itens: [mesmo, vinculado] } = await consultar(conta, id, [
        { ...item, dados: { peso: "100.00", data_nascimento: "2024-02-29" } }, evento,
      ]);
      assert.deepEqual(mesmo.cadastro.comparacoes, ["data_nascimento", "peso"].map((campo) => ({ campo, codigo: "EQUIVALENTE" })));
      assert.equal(vinculado.vinculo.codigo, "ANIMAL_EXISTENTE");
      const { itens: [alteracao] } = await consultar(conta, id, [{ ...item, dados: { peso: 321 } }]);
      assert.equal(alteracao.cadastro.comparacoes[0].codigo, "DIVERGENTE");
    }
    await chamar(ana, `/propriedades/${b}/animais`, 404);
    const soEmA = { ...item, numero_brinco: "ABC-012" };
    for (const conta of [bia, operador]) {
      const { itens } = await consultar(conta, b, [soEmA]);
      assert.equal(itens[0].codigo, "BRINCO_NAO_ENCONTRADO");
      assert.ok(!("animal" in itens[0]));
    }
    console.log("OK B: mesmo brinco, IDs distintos, 401 sem token, 404 idêntico sem consulta a animais, admin limitado à seleção");

    const referencias = [...tags, " 0012 ", "0012", "00I2", "ABC", null, 12, [], {}, "  ", "x".repeat(51), "a\0b", "\ud800"];
    const misto = referencias.map((numero_brinco, i) => ({
      idLocal: String(i), tipo: ["animal", "pesagem", "vacinacao"][i % 3], numero_brinco, incerto: i === 6 || i === 7,
    }));
    const resultado = await consultar(ana, a, misto);
    assert.deepEqual(await consultar(ana, a, misto), resultado);
    assert.deepEqual(resultado.itens.map((r) => r.idLocal), misto.map((i) => i.idLocal));
    assert.deepEqual(resultado.itens.map((r) => r.tipo), misto.map((i) => i.tipo));
    assert.deepEqual(resultado.itens.slice(0, 6).map((r) => r.animal.numero_brinco), [...tags, "0012"]);
    assert.equal(new Set(resultado.itens.slice(0, 6).map((r) => r.animal.id)).size, 6);
    assert.deepEqual(resultado.itens.slice(6).map((r) => r.codigo), [
      "BRINCO_INCERTO", "BRINCO_INCERTO", "BRINCO_NAO_ENCONTRADO", "BRINCO_AUSENTE",
      "BRINCO_INVALIDO", "BRINCO_INVALIDO", "BRINCO_INVALIDO", "BRINCO_AUSENTE",
      "BRINCO_INVALIDO", "BRINCO_INVALIDO", "BRINCO_INVALIDO",
    ]);
    assert.ok(resultado.itens.slice(6).every((r) => !("animal" in r)));
    console.log("OK A: 17 itens mistos, correspondência exata e repetição determinística");

    const { interpretarTexto } = await import("../../frontend/src/utils/importacao/interpretarTexto.js");
    const previa = interpretarTexto(`ANIMAIS
Brinco;Nome;Espécie;Sexo
0050;Estrela;Bovino;F

PESAGENS
Brinco;Peso;Data;Tipo
0050;280;10/10/2026;Rotina
0050;310;10/11/2026;Rotina

VACINAÇÕES
Brinco;Vacina;Aplicação
0050;Vacina A;15/11/2026`);
    const projecao = previa.itens.map(({ idLocal, tipo, referenciaAnimal, campos, pendencias }) => {
      assert.deepEqual(pendencias, []);
      const linha = { idLocal, tipo, numero_brinco: referenciaAnimal };
      if (tipo === "animal") linha.dados = { nome: campos.nome, especie: campos.especie, sexo: campos.sexo };
      return linha;
    });
    const { itens: [novo, ...eventos] } = await consultar(ana, a, projecao);
    assert.equal(novo.idLocal, "3-animal");
    assert.equal(novo.cadastro.codigo, "NOVO_CANDIDATO");
    assert.equal(novo.cadastro.referenciaTemporaria, novo.idLocal);
    assert.deepEqual(eventos.map((e) => e.idLocal), ["7-pesagem", "8-pesagem", "12-vacinacao"]);
    for (const evento of eventos) {
      assert.deepEqual(evento.vinculo, { codigo: "TEMPORARIO", idLocalCadastro: novo.idLocal });
      assert.ok(!evento.animal);
    }
    console.log("OK B/C/E: divergências por propriedade, peso e data equivalentes, interpretador real com 3 vínculos temporários");
    const comPesos = projecao.map((i, n) => {
      if (i.tipo !== "pesagem") return i;
      const { numero_brinco, ...dados } = previa.itens[n].campos;
      return { ...i, numero_brinco, dados };
    });
    consultas.length = 0;
    const temporario = await consultar(ana, a, comPesos.reverse());
    assert.equal(temporario.previsoesPeso[0].idLocalCadastro, "3-animal");
    assert.equal(temporario.previsoesPeso[0].pesoPrevisto, 310);
    assert.deepEqual(temporario.previsoesPeso[0].determinantes, ["8-pesagem"]);
    const ambiguo = await consultar(ana, a, [medida, candidato]);
    assert.deepEqual(ambiguo.previsoesPeso, []);
    assert.equal(ambiguo.itens[0].vinculo.codigo, "PENDENTE_AMBIGUIDADE");
    assert.ok(!consultas.some(({ sql }) => /FROM pesagens/i.test(sql)));
    const desmama = { ...medida, dados: { data_pesagem: "2026-07-01", peso_kg: 190, tipo_pesagem: "DESMAMA", metodo: "FITA" } };
    for (const entrada of [desmama, { ...medida, dados: { ...medida.dados, metodo: null } }]) {
      const { itens: [r] } = await consultar(ana, a, [entrada]);
      assert.equal(r.pesagem.avisos[0].comparacao, "incompleta");
      assert.equal(r.pesagem.avisos[0].registro.tipo_pesagem, entrada.dados.tipo_pesagem);
    }
    const fita = { ...medida, dados: { ...medida.dados, metodo: "FITA" } };
    assert.deepEqual((await consultar(ana, a, [fita])).itens[0].pesagem.avisos, []);
    const invalida = { ...medida, dados: { peso_kg: 0, data_pesagem: "2026-02-29" } };
    const pendente = await consultar(ana, a, [invalida]);
    assert.equal(pendente.itens[0].pesagem.pendencias.length, 3);
    assert.equal(pendente.previsoesPeso[0].pesoPrevisto, null);
    const recente = { ...medida, numero_brinco: "12", idLocal: "nova",
      dados: { ...medida.dados, data_pesagem: "2026-12-20", peso_kg: 480 } };
    const impacto = await consultar(ana, a, [recente, { ...recente, numero_brinco: "0012", idLocal: "outra" }]);
    assert.ok(impacto.itens.every((r) => r.pesagem.codigo === "VALIDA"));
    assert.equal(impacto.previsoesPeso.length, 2);
    assert.deepEqual(impacto.previsoesPeso[0], {
      animalId: doze.id, codigo: "PREVISTA", pesoAtual: 450,
      ultimaPesagem: { data_pesagem: "2026-12-10", peso_kg: 450 }, pesoPrevisto: 480, alteraPeso: true,
      origem: "IMPORTACAO", consideradas: ["nova"], determinantes: ["nova"], revisar: [], avisos: [],
    });
    const antiga = { ...medida, dados: { ...medida.dados, data_pesagem: "2026-02-01", peso_kg: 200 } };
    const divergente = (await consultar(ana, a, [antiga])).previsoesPeso[0];
    assert.deepEqual([divergente.pesoAtual, divergente.pesoPrevisto, divergente.alteraPeso], [100, 350, true]);
    assert.ok(divergente.avisos.includes("RESSINCRONIZACAO_COM_HISTORICO"));
    for (const campo of ["propriedade_id", "usuario_id", "animal_id", "lote_id", "registrado_por"]) {
      await consultar(ana, a, [{ ...medida, dados: { ...medida.dados, [campo]: b } }], 400);
    }
    console.log("OK pesagens: RLS ativo, históricos distintos, repetição sem efeitos, desmama, desempate por ID e peso previsto");

    for (const campo of ["propriedade_id", "perfil", "usuario_id", "animal_id", "mae_id", "numero_brinco"]) {
      await consultar(ana, a, [{ ...item, dados: { [campo]: b } }], 400);
    }
    for (const corpo of [undefined, {}, { itens: [] }, { itens: [null] }, { itens: [item, item] },
      { perfil: "admin", itens: [item] }, { itens: [{ ...item, animal_id: animais[1].id }] },
      { itens: [item], propriedade_id: b }, { itens: [{ ...item, tipo: "lote" }] }]) {
      await chamar(ana, rota(a), 400, "POST", corpo);
    }
    await consultar(ana, a, [{ ...item, numero_brinco: "x".repeat(103000) }], 413);

    const lote = Array.from({ length: LIMITE_ITENS }, (_, n) => ({ ...item, idLocal: "linha-" + n }));
    await consultar(ana, a, [...lote, item], 400);
    const distintos = lote.map((i, n) => ({ ...i, numero_brinco: String(n) }));
    const completos = distintos.map((i) => ({ ...i, dados: { nome: "á".repeat(100), especie: "Bovino" + "á".repeat(24),
      raca: "á".repeat(50), sexo: "F", data_nascimento: "2024-02-29", peso: 123 } }));
    const bytes = (itens) => Buffer.byteLength(JSON.stringify({ itens }));
    const pertoDoLimite = 100 * 1024 - bytes(completos);
    assert.ok(pertoDoLimite > 0 && pertoDoLimite < 1024);
    const excesso = completos.map((i) => ({ ...i, dados: { ...i.dados, nome: "界".repeat(100) } }));
    assert.ok(bytes(excesso) > 102400);
    await consultar(ana, a, excesso, 413);
    console.log("OK E: tamanhos em bytes para 200 cadastros, aceito e recusado:", bytes(completos), bytes(excesso));
    const medidas = [];
    for (const dados of [[item], lote, distintos, [candidato], completos, lote.map((i) => ({ ...i, dados: candidato.dados }))]) {
      consultas.length = 0;
      const resposta = await consultar(ana, a, dados);
      assert.deepEqual(resposta.itens.map((r) => r.idLocal), dados.map((i) => i.idLocal));
      if (dados === completos) {
        assert.ok(resposta.itens.every((i) => i.cadastro.codigo ===
          (i.idLocal === "linha-12" ? "EXISTENTE" : "NOVO_CANDIDATO")));
      }
      const leituras = consultas.filter(({ sql }) => /FROM (animais|propriedades)\b/i.test(sql));
      assert.equal(leituras.length, 2);
      assert.match(leituras[0].sql, /FROM propriedades/);
      assert.match(leituras[1].sql, /FROM animais/);
      assert.equal(leituras[1].quantidade, new Set(dados.map((i) => i.numero_brinco)).size);
      assert.ok(consultas.some(({ sql }) => sql === "SET TRANSACTION READ ONLY"));
      assert.ok(consultas.every(({ sql }) => /^(BEGIN|SELECT|SET |COMMIT)/.test(sql)));
      medidas.push(consultas.length);
    }
    assert.equal(new Set(medidas).size, 1);
    console.log("OK D: comandos SQL com contexto para 1 e 200, com e sem dados:", medidas, "incluindo 2 SELECTs de negócio");
    const custos = [];
    const pesagens = lote.map((i, n) => ({ ...medida, idLocal: i.idLocal, numero_brinco: "P-" + (n + 1) }));
    for (const eventos of [[medida], pesagens, pesagens.map((i) => ({ ...i, numero_brinco: "0012" }))]) {
      consultas.length = 0;
      const resposta = await consultar(ana, a, eventos);
      const distintos = new Set(eventos.map((i) => i.numero_brinco)).size;
      assert.equal(resposta.previsoesPeso.length, distintos);
      assert.deepEqual(resposta.itens.map((r) => r.idLocal), eventos.map((e) => e.idLocal));
      const historico = consultas.filter(({ sql }) => sql.includes("FROM pesagens"));
      assert.equal(historico.length, 1);
      assert.equal(historico[0].quantidade, distintos);
      assert.ok(consultas.some(({ sql }) => sql === "SET TRANSACTION READ ONLY"));
      assert.ok(consultas.every(({ sql }) => /^(BEGIN|SELECT|SET |COMMIT)/.test(sql)));
      custos.push(consultas.length);
    }
    assert.ok(custos.every((n) => n === medidas[0] + 1));
    console.log("OK pesagens: SQL para 1, 200 animais e 200 repetições:", custos);
    const mista = projecao.map((item, n) => {
      if (item.tipo === "animal") return item;
      const { numero_brinco, ...dados } = previa.itens[n].campos;
      return { ...item, numero_brinco, dados };
    });
    await testarVacinacoes({ consultar, consultas, ana, bia, operador, a, b, catalogo, mista, temporario, medida });
  } finally {
    rastreio.mock.restore();
  }
  await semImportacoes();
  const depois = await snapshot();
  assert.deepEqual(depois.animais.map((a) => a.peso), antes.animais.map((a) => a.peso));
  assert.deepEqual(depois, antes);
  console.log("OK C: 11 tabelas de negócio idênticas antes/depois, sem tabela de importações");
  await require("./importacao-revalidacao-integration")({ fixture, snapshot, login, ana, bia, operador, a, b, animais });
};
