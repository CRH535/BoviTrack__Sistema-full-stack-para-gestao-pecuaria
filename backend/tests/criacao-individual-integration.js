// node scripts/test-supabase-isolated.cjs --criacao
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { mock } = require("node:test");
const { Client } = require("pg");

const json = valor => JSON.parse(JSON.stringify(valor));
const digest = valor => createHash("sha256").update(JSON.stringify(valor)).digest("hex");

async function observar(login, executar, falha) {
  const original = Client.prototype.query;
  const sql = [];
  const clientes = new Set();
  let provocada = false;
  const espiao = mock.method(Client.prototype, "query", async function (texto, ...args) {
    if (this.user !== login) return original.call(this, texto, ...args);
    clientes.add(this);
    const comando = (texto.text ?? texto).trim().replace(/\s+/g, " ");
    sql.push(comando);
    const r = await original.call(this, texto, ...args);
    // Simula uma leitura que ficou obsoleta. O índice e o trigger são os reais.
    if ((falha === "indice" && /^SELECT 1 FROM animais .*numero_brinco/.test(comando)) ||
        (falha === "parentesco" && /^SELECT .* FROM animais .*sexo = 'F'/.test(comando))) {
      provocada = true;
      return { ...r, rows: falha === "indice" ? [] : [{ id: 1 }] };
    }
    if (falha === "aposInsert" && comando.startsWith("INSERT INTO pesagens")) {
      assert.equal(r.rowCount, 1);
      provocada = true;
      throw new Error("Falha sintética depois do INSERT");
    }
    if (falha === "sincronizar" && comando.startsWith("UPDATE animais SET peso")) {
      assert.equal(r.rowCount, 1);
      provocada = true;
      return { ...r, rowCount: 0 }; // Exercita a guarda real depois do UPDATE.
    }
    return r;
  });
  try {
    const resultado = await executar();
    assert.equal(provocada, Boolean(falha));
    assert.equal(clientes.size, sql.length ? 1 : 0);
    return { resultado, sql };
  } finally {
    espiao.mock.restore();
  }
}

module.exports = async function testarCriacao({
  snapshot, chamar, login, ana, bia, operador, propriedade, outra, fixture, idDaSessao,
}) {
  const banco = await fixture.query("SELECT current_database() AS nome");
  assert.match(banco.rows[0].nome, /^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const inicial = await snapshot();
  assert.equal(Object.keys(inicial).length, 11);
  const [mae, alheio] = inicial.animais;
  const [lote, outroLote] = inicial.lotes;
  const [produto, outroProduto] = inicial.vacinas;
  const contas = [ana, bia, operador];
  const tabelas = { animal: "animais", pesagem: "pesagens", vacinacao: "vacinacoes" };

  // Compara todos os campos de todas as linhas, autorizando só o delta previsto.
  async function caso(nome, conta, rota, dados, status, mensagem, {
    metodo = "POST", campo, peso, falha, codigo,
  } = {}) {
    const esperado = json(await snapshot());
    const { resultado, sql } = await observar(login, () => chamar(conta, rota, status, metodo, dados), falha);
    const registro = resultado[campo];
    assert.deepEqual(resultado, { mensagem, ...(campo && { [campo]: registro }), ...(codigo && { codigo }) }, nome);
    const transacao = sql.filter(s => ["BEGIN", "COMMIT", "ROLLBACK"].includes(s));
    assert.deepEqual(transacao, status === 401 ? [] : ["BEGIN", status >= 400 ? "ROLLBACK" : "COMMIT"], nome);
    const efeitos = [];
    if (campo) {
      assert.ok(Number.isInteger(registro.id));
      const linhas = esperado[tabelas[campo]];
      if (metodo === "POST") linhas.push(registro);
      else {
        assert.equal(registro.id, Number(rota.split("/").at(-1)));
        const i = linhas.findIndex(l => l.id === registro.id);
        assert.ok(i >= 0);
        if (metodo === "DELETE") assert.deepEqual(linhas.splice(i, 1), [registro]);
        else linhas[i] = registro;
      }
      efeitos.push(tabelas[campo] + "/" + registro.id);
    }
    if (peso !== undefined) {
      const animal = esperado.animais.find(a => a.id === registro.animal_id);
      animal.peso = peso;
      efeitos.push("peso/" + animal.id);
    }
    assert.deepEqual(json(await snapshot()), esperado, nome);
    const contrato = JSON.stringify(resultado, (k, v) => {
      if (k === "registrado_por") return contas.findIndex(c => c.usuario.id === v);
      if (["created_at", "updated_at"].includes(k)) {
        assert.equal(new Date(v).toISOString(), v);
        return "timestamp";
      }
      return v;
    });
    console.log("HTTP", nome, status, sql.length, transacao.at(-1) ?? "-", efeitos.join(",") || "-", digest(contrato), digest(sql));
    return registro;
  }

  const base = { nome: "Teste", especie: "Bovino", sexo: "M", propriedade_id: propriedade.id };
  const cadastrar = (nome, dados, conta = ana) => caso(nome, conta, "/animais", dados, 201,
    "Animal cadastrado com sucesso!", { campo: "animal" });
  const completo = { ...base, nome: " Teste ", especie: " Bovino ", sexo: " m ", raca: " Nelore ",
    numero_brinco: " 0012 ", data_nascimento: "2024-02-29", peso: "101.25", mae_id: mae.id };
  const filho = await cadastrar("A-C-F-I", completo);
  assert.deepEqual(filho, { ...base, id: filho.id, raca: "Nelore", numero_brinco: "0012",
    data_nascimento: "2024-02-29", peso: "101.25", mae_id: mae.id });
  const sem = await cadastrar("B", base);
  assert.deepEqual(sem, { ...base, id: sem.id, raca: null, numero_brinco: null,
    data_nascimento: null, peso: null, mae_id: null });
  for (const numero_brinco of [null, " ", "012", "12"]) {
    const a = await cadastrar("B-C-" + (numero_brinco?.trim() || "vazio"), { ...base, numero_brinco });
    assert.equal(a.numero_brinco, numero_brinco?.trim() || null);
  }
  for (const falha of [undefined, "indice"]) {
    await caso(falha ?? "D", ana, "/animais", completo, 409,
      "Ja existe um animal com este numero de brinco nesta propriedade", { falha });
  }
  const estrangeiro = { ...base, propriedade_id: outra.id, numero_brinco: "0012" };
  assert.equal((await cadastrar("E", estrangeiro, bia)).numero_brinco, "0012");
  await cadastrar("AB", { ...base, propriedade_id: outra.id }, operador);
  await caso("AA-A", ana, "/animais", estrangeiro, 404, "Propriedade não encontrada");
  await caso("AA-B", bia, "/animais", completo, 404, "Propriedade não encontrada");
  for (const mae_id of [999999, filho.id, alheio.id]) {
    await caso("G-" + mae_id, operador, "/animais", { ...completo, mae_id }, 400,
      "A mãe deve ser uma fêmea da mesma propriedade");
  }
  await caso("G-trigger", ana, "/animais", { ...base, mae_id: filho.id }, 400,
    "O parentesco e o histórico de manejo devem permanecer compatíveis com o animal", { falha: "parentesco" });
  for (const [dados, erro] of [
    [{ idade: 1 }, "Campos não permitidos: idade"],
    [{ ...base, data_nascimento: "2025-02-29" }, "Data de nascimento invalida"],
    [{ ...base, numero_brinco: 12 }, "Numero do brinco invalido"],
    [{}, "Nome é obrigatório"],
  ]) await caso("H", ana, "/animais", dados, 400, erro);

  const rotaPeso = `/animais/${filho.id}/pesagens`;
  const peso = { data_pesagem: "2024-03-01", tipo_pesagem: " rotina ", peso_kg: "123.45",
    metodo: " balanca ", lote_id: lote.id, observacao: " Medição " };
  const pesar = (nome, dados, atual, conta = ana) => caso(nome, conta, rotaPeso, dados, 201,
    "Pesagem registrada com sucesso!", { campo: "pesagem", peso: atual });
  const p = await pesar("J-M-N-O-P", peso, "123.45");
  assert.deepEqual(p, { ...peso, id: p.id, animal_id: filho.id, tipo_pesagem: "ROTINA", metodo: "BALANCA",
    observacao: "Medição", registrado_por: ana.usuario.id, created_at: p.created_at, updated_at: p.created_at });
  await pesar("K", { ...peso, peso_kg: 115, data_pesagem: "2024-02-29" }, "123.45");
  const empate = await pesar("L-P", { ...peso, peso_kg: 132 }, "132.00", operador);
  assert.ok(empate.id > p.id);
  assert.equal(empate.registrado_por, operador.usuario.id);
  for (const [dados, erro] of [
    [{ peso_kg: 0 }, "Peso está abaixo do limite permitido"],
    [{ peso_kg: 100000000 }, "Peso está acima do limite permitido"],
    [{ peso_kg: "1,2" }, "Peso deve ser um número válido"],
    [{ ...peso, tipo_pesagem: "X" }, "Tipo de pesagem invÃ¡lido"],
    [{ ...peso, metodo: "X" }, "MÃ©todo de pesagem invÃ¡lido"],
    [{ ...peso, registrado_por: 1 }, "Campos não permitidos: registrado_por"],
  ]) await caso("M-N", ana, rotaPeso, dados, 400, erro);
  await caso("O", operador, rotaPeso, { ...peso, lote_id: outroLote.id }, 404, "Lote não encontrado na propriedade do animal");
  await caso("AA-P", bia, rotaPeso, peso, 404, "Animal não encontrado");
  for (const [nome, falha] of [["Q", "aposInsert"], ["R", "sincronizar"]]) {
    await caso(nome, ana, rotaPeso, peso, 500, "Erro ao registrar pesagem", { falha });
  }

  const vacina_id = (await fixture.query(
    "INSERT INTO vacinas(nome, fabricante, usuario_id) VALUES ($1,'Outro',$2) RETURNING id",
    [produto.nome, ana.usuario.id])).rows[0].id;
  const dose = { animal_id: filho.id, vacina_id: produto.id, data_aplicacao: "2024-02-29" };
  const vacinar = (nome, dados, conta = ana) => caso(nome, conta, "/vacinacoes", dados, 201,
    "Vacinação registrada com sucesso!", { campo: "vacinacao" });
  const v = await vacinar("S-X", { ...dose, proxima_dose: "2025-01-01", observacao: " Dose " });
  assert.deepEqual(v, { ...dose, id: v.id, proxima_dose: "2025-01-01", observacao: "Dose" });
  const segunda = await vacinar("Y", { ...dose, vacina_id });
  assert.notEqual(segunda.vacina_id, v.vacina_id);
  assert.deepEqual(segunda, { ...dose, id: segunda.id, vacina_id, proxima_dose: null, observacao: null });
  const cruzada = { ...dose, vacina_id: outroProduto.id };
  const titulares = "Animal e vacina pertencem a usuários diferentes";
  await caso("T", ana, "/vacinacoes", { ...dose, vacina_id: 999999 }, 404, "Vacina não encontrada");
  await caso("U", ana, "/vacinacoes", cruzada, 404, "Vacina não encontrada");
  await caso("V", ana, "/vacinacoes", { ...cruzada, animal_id: alheio.id }, 404, "Animal não encontrado");
  await caso("W-erro", operador, "/vacinacoes", cruzada, 400, titulares);
  const admin = await vacinar("W", { ...cruzada, animal_id: alheio.id }, operador);
  assert.equal(admin.vacina_id, outroProduto.id);
  for (const [dados, erro] of [
    [{}, "Animal inválido"], [{ extra: 1 }, "Campos não permitidos: extra"],
    [{ ...dose, data_aplicacao: "2025-02-29" }, "Data de aplicação inválida"],
    [{ ...dose, proxima_dose: "2025-02-29" }, "Próxima dose inválida"],
  ]) await caso("X", ana, "/vacinacoes", dados, 400, erro);
  assert.equal((await vacinar("Z", { ...dose, proxima_dose: "2024-01-01" })).proxima_dose, "2024-01-01");
  for (const rota of ["/animais", rotaPeso, "/vacinacoes"]) {
    await caso("AC-AD", { token: "invalido" }, rota, {}, 401, "Token de autenticação inválido ou expirado",
      { codigo: "TOKEN_INVALIDO" });
  }

  const rotaV = `/vacinacoes/${v.id}`;
  for (const [dados, status, mensagem] of [
    [{ ...base, mae_id: sem.id }, 400, "Um animal não pode ser sua própria mãe"],
    [{ ...base, mae_id: filho.id }, 400, "A mãe deve ser uma fêmea da mesma propriedade"],
    [completo, 409, "Ja existe um animal com este numero de brinco nesta propriedade"],
    [estrangeiro, 404, "Propriedade não encontrada"],
  ]) await caso("AH-animal-invalido", ana, `/animais/${sem.id}`, dados, status, mensagem, { metodo: "PUT" });
  await caso("AH-lote", ana, `/pesagens/${empate.id}`, { ...peso, lote_id: outroLote.id }, 404,
    "Lote não encontrado na propriedade do animal", { metodo: "PUT" });
  await caso("AH-mae", ana, `/animais/${filho.id}`, completo, 200, "Animal atualizado com sucesso!",
    { metodo: "PUT", campo: "animal" });
  for (const [conta, dados, status, erro] of [
    [bia, { extra: 1 }, 404, "Vacinação não encontrada"],
    [ana, { extra: 1 }, 400, "Campos não permitidos: extra"],
    [ana, { ...cruzada, animal_id: alheio.id }, 404, "Animal não encontrado"],
    [ana, cruzada, 404, "Vacina não encontrada"], [operador, cruzada, 400, titulares],
  ]) await caso("AH-PUT", conta, rotaV, dados, status, erro, { metodo: "PUT" });
  for (const [campo, rota, dados, atualizar, excluir, atual, anterior] of [
    ["vacinacao", rotaV, { ...dose, vacina_id }, "Vacinação atualizada", "Vacinação excluída"],
    ["pesagem", `/pesagens/${empate.id}`, { ...peso, peso_kg: 145 }, "Pesagem atualizada", "Pesagem excluída", "145.00", "123.45"],
    ["animal", `/animais/${sem.id}`, { ...base, nome: "Alterado" }, "Animal atualizado", "Animal excluído"],
  ]) {
    await caso("AH-" + campo, ana, rota, dados, 200, atualizar + " com sucesso!", { metodo: "PUT", campo, peso: atual });
    await caso("AH-" + campo, ana, rota, undefined, 200, excluir + " com sucesso!", { metodo: "DELETE", campo, peso: anterior });
  }
  console.log("OK contratos HTTP e deltas exatos das 11 tabelas");
  await testarComposicao({
    login, snapshot, base, peso, dose, outroProduto,
    identidade: { usuario: { id: ana.usuario.id, perfil: "usuario" }, autenticacao: { sessionId: idDaSessao(ana.token) } },
  });
};

// Adaptador exclusivo deste teste. Cada callback reproduz uma transação externa.
async function testarComposicao({ login, snapshot, base, peso, dose, outroProduto, identidade }) {
  const { comAtorSupabase } = require("../database/contextoRls");
  const pool = require("../database/pool");
  const { criarAnimal } = require("../services/criarAnimal");
  const { criarPesagem } = require("../services/criarPesagem");
  const { criarVacinacao } = require("../services/criarVacinacao");

  async function transacao(executar, erro) {
    const conectar = mock.method(pool, "connect");
    try {
      const { sql, resultado } = await observar(login, () => {
        const operacao = comAtorSupabase(identidade, executar);
        return erro ? assert.rejects(operacao, erro) : operacao;
      });
      assert.equal(conectar.mock.callCount(), 1);
      const controle = sql.filter(s => /^(BEGIN|COMMIT|ROLLBACK)/.test(s));
      assert.deepEqual(controle, ["BEGIN", erro ? "ROLLBACK" : "COMMIT"]);
      assert.equal(sql.at(-1), controle.at(-1));
      console.log("AG", controle.join(" "), "1 cliente", sql.length, "comandos");
      return resultado;
    } finally {
      conectar.mock.restore();
    }
  }

  const esperado = json(await snapshot());
  const registros = await transacao(async (cliente, ator) => {
    const contexto = async () => (await cliente.query(
      `SELECT current_user AS papel, pg_backend_pid() AS pid, pg_current_xact_id() AS tx,
        row_security_active('animais') AND row_security_active('pesagens')
          AND row_security_active('vacinacoes') AS rls`)).rows[0];
    const inicio = await contexto();
    assert.equal(inicio.papel, "bovitrack_api");
    assert.equal(inicio.rls, true);
    const { animal } = await criarAnimal(cliente, ator, { ...base, numero_brinco: "0007" });
    const { pesagem } = await criarPesagem(cliente, ator, animal.id, peso);
    const { vacinacao } = await criarVacinacao(cliente, ator, { ...dose, animal_id: animal.id });
    assert.deepEqual(await contexto(), inicio);
    assert.equal(pesagem.animal_id, animal.id);
    assert.equal(pesagem.registrado_por, ator.id);
    assert.equal(vacinacao.animal_id, animal.id);
    assert.equal(vacinacao.vacina_id, dose.vacina_id);
    assert.deepEqual(json(await snapshot()), esperado, "dados ainda invisíveis fora da transação");
    return { animal, pesagem, vacinacao };
  });
  esperado.animais.push({ ...registros.animal, peso: "123.45" });
  esperado.pesagens.push(json(registros.pesagem));
  esperado.vacinacoes.push(registros.vacinacao);
  assert.deepEqual(json(await snapshot()), esperado);
  console.log("OK AE mesmo PID, transação e RLS, 1 animal + 1 pesagem + 1 vacinação após commit");

  await transacao(async (cliente, ator) => {
    const { animal } = await criarAnimal(cliente, ator, { ...base, numero_brinco: "0008" });
    assert.ok(animal.id);
    await criarVacinacao(cliente, ator, { ...dose, animal_id: animal.id, vacina_id: outroProduto.id });
  }, { codigo: "VACINA_NAO_ENCONTRADA" });
  assert.deepEqual(json(await snapshot()), esperado);
  console.log("OK AF falha no segundo registro, rollback e 11 tabelas intactas");
}
