// node scripts/test-supabase-isolated.cjs --bloqueios
const assert = require("node:assert/strict");
const { mock } = require("node:test");
const { Client } = require("pg");
const { comAtorSupabase } = require("../database/contextoRls");
const { estabilizarImportacao } = require("../services/bloqueiosRebanho");
const { conferirLote } = require("../services/importacaoRebanho");

// Pausa somente o envio do primeiro COMMIT, depois dos comandos reais da rota.
// Nenhum lock ou resultado de negócio é simulado.
function disputas(fixture, login, adaptador) {
  return async function disputar(nome, primeira, segunda, { livre, reverter, timeout } = {}) {
    const pronto = Promise.withResolvers();
    const liberar = Promise.withResolvers();
    const original = Client.prototype.query;
    let pid, p2;
    const espiao = mock.method(Client.prototype, "query", async function (sql, ...args) {
      if ((this.user === login || this === adaptador) && sql === "COMMIT" && !pid) {
        pid = this.processID;
        pronto.resolve();
        await liberar.promise;
        if (reverter) throw new Error("rollback de teste");
      }
      return original.call(this, sql, ...args);
    });
    const p1 = primeira();
    try {
      await Promise.race([pronto.promise, p1]);
      assert.ok(pid, nome);
      let terminou = false;
      p2 = segunda().finally(() => { terminou = true; });
      p2.catch(() => {}); // O resultado será consumido após liberar a primeira.
      if (livre) {
        await p2;
        console.log("LIVRE", nome, "segundo concluiu antes do primeiro", pid);
      } else {
        const limite = Date.now() + 4500;
        let espera;
        while (!espera && Date.now() < limite && !terminou) {
          const { rows } = await fixture.query(
            `SELECT pid, wait_event, query LIKE '%advisory_xact%' AS catalogo
               FROM pg_stat_activity WHERE datname = current_database() AND usename = $1
                AND $2 = ANY(pg_blocking_pids(pid))`, [login, pid]);
          espera = rows[0];
        }
        if (!espera && terminou) await p2;
        assert.ok(espera, "sem espera observada em " + nome);
        assert.notEqual(espera.pid, pid);
        console.log("ESPERA", nome, pid, "bloqueia", espera.pid, espera.wait_event,
          espera.catalogo ? "catalogo" : "linha");
        if (timeout) await p2;
      }
    } finally {
      liberar.resolve();
      await Promise.allSettled([p1, p2]);
      espiao.mock.restore();
    }
    if (reverter) await assert.rejects(p1, /rollback de teste/);
    return [reverter ? null : await p1, await p2];
  };
}

module.exports = async function testar({ fixture, snapshot, chamar, ana, bia, operador,
  propriedade, outra, idDaSessao, login, pool }) {
  assert.match((await fixture.query("SELECT current_database() AS nome")).rows[0].nome,
    /^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const disputar = disputas(fixture, login);
  const transacao = (fn, conta = ana) => comAtorSupabase({
    usuario: { id: conta.usuario.id, perfil: conta === operador ? "admin" : "usuario" },
    autenticacao: { sessionId: idDaSessao(conta.token) },
  }, fn);
  const http = (rota, dados, metodo = "POST", status = metodo === "POST" ? 201 : 200, conta = ana) =>
    () => chamar(conta, rota, status, metodo, dados);
  const inicial = await snapshot();
  const [a] = inicial.animais;
  a.numero_brinco = "0012";
  await fixture.query("UPDATE animais SET numero_brinco=$1 WHERE id=$2", [a.numero_brinco, a.id]);
  const base = { nome: "Teste", especie: "Bovino", sexo: "F", propriedade_id: propriedade.id };
  const cadastrar = numero_brinco => http("/animais", { ...base, numero_brinco });
  const { animal: b } = await cadastrar("012")();
  const { animal: c } = await cadastrar("12")();
  const { animal: externo } = await http("/animais", { ...base, numero_brinco: "0012",
    propriedade_id: outra.id }, "POST", 201, bia)();
  const alvo = (animais, produtos = []) => ({ animais, produtos, propriedadeId: propriedade.id, titular: ana.usuario.id });
  // Adaptador de teste para a futura leitura. Sem escrita ou execução de importação.
  const simular = (animais, itens = [], produtos = [], conta = ana) => () => transacao(async (db, ator) => {
    const bloqueados = await estabilizarImportacao(db, ator, alvo(animais, produtos));
    const oficial = await conferirLote(db, propriedade.id, itens);
    return { ...bloqueados, ...oficial };
  }, conta);
  const falha = (fn, codigo) => () => assert.rejects(fn(), { codigo });
  const referencia = animal => ({ tipo: "animal", idLocal: "a", numero_brinco: animal.numero_brinco });
  await transacao(async db => {
    const { rows: [r] } = await db.query(`SELECT current_user AS papel,
      current_setting('transaction_isolation') AS isolamento,
      row_security_active('propriedades') AND row_security_active('animais') AND
      row_security_active('vacinas') AND row_security_active('vacinacoes') AND
      row_security_active('pesagens') AND row_security_active('desmamas') AS rls`);
    assert.deepEqual(r, { papel: "bovitrack_api", isolamento: "read committed", rls: true });
    console.log("CONTEXTO", r.papel, r.isolamento, "RLS", r.rls);
  });
  await disputar("A", simular([a]), simular([a]));
  await disputar("B", simular([a]), simular([b]), { livre: true });
  const [, inversa] = await disputar("C", simular([a,b]), simular([b,a]));
  assert.deepEqual(inversa.animais.map(r => r.id), [a.id,b.id]);

  const medida = (peso_kg, data_pesagem = "2026-05-01", tipo_pesagem = "ROTINA") =>
    ({ peso_kg, data_pesagem, tipo_pesagem, metodo: "BALANCA" });
  const lerPeso = dados => simular([a], [{ idLocal: "p", tipo: "pesagem", numero_brinco: a.numero_brinco, dados }]);
  const historico = (resultado, tipo) => resultado.itens[0][tipo].avisos.some(
    av => av.codigo === "POSSIVEL_DUPLICIDADE_HISTORICA");
  const verificarPeso = (res, peso, existe) => {
    assert.equal(historico(res, "pesagem"), existe);
    assert.equal(Number(res.animais[0].peso), peso);
    assert.equal(res.previsoesPeso[0].pesoAtual, peso);
    assert.equal(res.previsoesPeso[0].ultimaPesagem.peso_kg, peso);
  };
  const pesar = dados => http(`/animais/${a.id}/pesagens`, dados);
  const [novo, d] = await disputar("D-manual", pesar(medida(250)), lerPeso(medida(250)));
  verificarPeso(d, 250, true);
  assert.equal(novo.pesagem.registrado_por, ana.usuario.id);
  const rotaP = "/pesagens/" + novo.pesagem.id;
  const [, e] = await disputar("E-manual", http(rotaP, medida(255), "PUT"), lerPeso(medida(255)));
  verificarPeso(e, 255, true);
  const retro = medida(170, "2026-02-01");
  const [, g] = await disputar("G-manual", pesar(retro), lerPeso(retro));
  verificarPeso(g, 255, true);
  const [, f] = await disputar("F-manual", http(rotaP, undefined, "DELETE"), lerPeso(medida(255)));
  verificarPeso(f, 170, false);
  const [antes, registro] = await disputar("D-inversa", lerPeso(medida(260)), pesar(medida(260)));
  verificarPeso(antes, 170, false);
  const rota2 = "/pesagens/" + registro.pesagem.id;
  await disputar("E-inversa", simular([a]), http(rota2, medida(270), "PUT"));
  verificarPeso(await lerPeso(medida(270))(), 270, true);
  await disputar("G-inversa", simular([a]), pesar(medida(160, "2026-01-15")));
  verificarPeso(await lerPeso(medida(270))(), 270, true);
  await disputar("F-inversa", simular([a]), http(rota2, undefined, "DELETE"));
  verificarPeso(await lerPeso(medida(270))(), 170, false);
  for (const metodo of ["PUT", "DELETE"]) {
    const { pesagem } = await pesar(medida(175, "2026-01-20"))();
    const rota = "/pesagens/" + pesagem.id;
    await disputar("F-obsoleta-" + metodo, http(rota, undefined, "DELETE"),
      http(rota, metodo === "PUT" ? medida(300) : undefined, metodo, 404));
    verificarPeso(await lerPeso(retro)(), 170, true);
  }

  const concluir = id => http(`/desmamas/${id}/concluir`, {
    data_desmama: "2026-06-01", peso_kg: 280, metodo: "BALANCA",
  }, "POST", 200);
  const [manejo, h] = await disputar("H-manual", concluir(inicial.desmamas[0].id),
    lerPeso(medida(280, "2026-06-01", "DESMAMA")));
  assert.equal(manejo.desmama.peso_desmama_id, manejo.pesagem.id);
  verificarPeso(h, 280, true);
  const planejamento = { tipo_desmama: "CONVENCIONAL", data_planejada: "2026-06-01", mae_id: a.id };
  const { desmama } = await http(`/animais/${b.id}/desmamas`, planejamento)();
  await http("/desmamas/" + desmama.id, planejamento, "PUT")();
  const [, concluida] = await disputar("H-inversa", simular([b]), concluir(desmama.id));
  assert.equal(concluida.desmama.peso_desmama_id, concluida.pesagem.id);
  assert.equal(Number((await simular([b])()).animais[0].peso), 280);

  const produto = inicial.vacinas[0];
  const dose = (animal, data = "2026-03-01") => ({
    animal_id: animal.id, vacina_id: produto.id, data_aplicacao: data,
  });
  const consultaDose = (animal, data, vacina = produto.nome, fabricante) => ({
    idLocal: "v", tipo: "vacinacao", numero_brinco: animal.numero_brinco,
    dados: { vacina, data_aplicacao: data, fabricante },
  });
  const lerDose = (animal, data = "2026-03-01") =>
    simular([animal], [consultaDose(animal, data)], [produto.id]);
  const duplicada = r => historico(r, "vacinacao");
  const aplicar = animal => http("/vacinacoes", dose(animal));
  const [aplicada, i] = await disputar("I-manual", aplicar(a), lerDose(a));
  assert.ok(duplicada(i));
  const rotaV = "/vacinacoes/" + aplicada.vacinacao.id;
  const [, j] = await disputar("J-manual", http(rotaV, dose(a, "2026-03-02"), "PUT"), lerDose(a, "2026-03-02"));
  assert.ok(duplicada(j));
  const [, k] = await disputar("K-manual", http(rotaV, dose(b), "PUT"), lerDose(b));
  assert.ok(duplicada(k));
  assert.ok(!duplicada(await lerDose(a, "2026-03-02")()));
  const [, l] = await disputar("L-manual", http(rotaV, undefined, "DELETE"), lerDose(b));
  assert.ok(!duplicada(l));
  const [anterior, vc] = await disputar("I-inversa", lerDose(a), aplicar(a));
  assert.ok(!duplicada(anterior));
  const rotaVC = "/vacinacoes/" + vc.vacinacao.id;
  await disputar("J-inversa", lerDose(a), http(rotaVC, dose(a, "2026-03-02"), "PUT"));
  await disputar("K-origem", lerDose(a), http(rotaVC, dose(b), "PUT"));
  await disputar("K-destino", lerDose(a), http(rotaVC, dose(a), "PUT"));
  // A segunda rota viu a origem antiga sem lock. Depois da espera não pode
  // seguir a transferência da primeira e editar ou apagar o registro movido.
  for (const metodo of ["PUT", "DELETE"]) {
    await disputar("K-obsoleta-" + metodo, http(rotaVC, dose(b), "PUT"),
      http(rotaVC, metodo === "PUT" ? dose(c) : undefined, metodo, 404));
    assert.ok(duplicada(await lerDose(b)()));
    await http(rotaVC, dose(a), "PUT")();
  }
  await disputar("L-inversa", lerDose(a), http(rotaVC, undefined, "DELETE"));
  assert.ok(!duplicada(await lerDose(a)()));

  const catalogo = (nome, fabricante, ids = [], conta = ana) =>
    simular([a], [consultaDose(a, "2026-04-01", nome, fabricante)], ids, conta);
  const produtoOficial = r => r.itens[0].vacinacao.vacina;
  const criarProduto = (nome, fabricante, conta) => http("/vacinas", { nome, fabricante }, "POST", 201, conta);
  const { vacina: original } = await criarProduto("Original", "Norte")();
  const rotaProduto = "/vacinas/" + original.id;
  const renomear = nome => http(rotaProduto, { nome, fabricante: "Norte" }, "PUT", 200, operador);
  const [, m] = await disputar("M-manual", renomear("Nova"), catalogo("Original", null, [original.id]));
  assert.equal(produtoOficial(m).codigo, "VACINA_NAO_ENCONTRADA");
  assert.equal(m.produtos[0].nome, "Nova");
  const [visivel] = await disputar("M-inversa", catalogo("Nova", null, [original.id], operador), renomear("Final"));
  assert.equal(produtoOficial(visivel).id, original.id);
  const [, o] = await disputar("O-manual", criarProduto("Final", "Sul"), catalogo("Final", null, [original.id]));
  assert.equal(produtoOficial(o).codigo, "VACINA_AMBIGUA");
  const sul = produtoOficial(o).opcoes.find(v => v.fabricante === "Sul");
  const [norte] = await disputar("P-O-inversa", catalogo("Final", "Norte", [sul.id, original.id]),
    criarProduto("Final", "Leste"));
  assert.equal(produtoOficial(norte).id, original.id);
  assert.deepEqual(norte.produtos.map(v => v.id), [original.id, sul.id]);
  assert.equal(produtoOficial(await catalogo("Final", "Sul")()).id, sul.id);
  assert.equal(produtoOficial(await catalogo("Final")()).opcoes.length, 3);
  await disputar("Q", catalogo("Final"), criarProduto("Final", "Norte", bia), { livre: true });
  await disputar("Q-admin", catalogo("Final", null, [], operador),
    criarProduto("Final", "Norte", operador), { livre: true });
  const remover = id => http("/vacinas/" + id, undefined, "DELETE", 200, operador);
  await disputar("N-manual", remover(original.id),
    falha(catalogo("Final", "Norte", [original.id]), "PRODUTO_ALTERADO"));
  assert.equal(produtoOficial(await catalogo("Final", "Norte")()).codigo, "FABRICANTE_INCOMPATIVEL");
  await disputar("N-inversa", catalogo("Final", "Sul", [sul.id]), remover(sul.id));
  // Sem IDs selecionados a trava também cobre a primeira ocorrência de um nome.
  const [vazio] = await disputar("O-nome-ausente", catalogo("Inédita"), criarProduto("Inédita", "Leste"));
  assert.equal(produtoOficial(vazio).codigo, "VACINA_NAO_ENCONTRADA");
  assert.equal(produtoOficial(await catalogo("Inédita")()).codigo, "IDENTIFICADA");

  const editar = (animal, numero_brinco, propriedade_id = propriedade.id, conta = ana) =>
    http("/animais/" + animal.id, { ...base, numero_brinco, propriedade_id }, "PUT", 200, conta);
  const excluir = animal => http("/animais/" + animal.id, undefined, "DELETE");
  const identidade = animal => falha(simular([animal]), "IDENTIDADE_ALTERADA");
  const [alterado] = await disputar("R-manual", editar(c, "00012"), identidade(c));
  await disputar("R-inversa", simular([alterado.animal]), editar(c, "12"));
  const [movido] = await disputar("S-transferencia", editar(c, "12", outra.id, operador), identidade(c));
  assert.equal(movido.animal.propriedade_id, outra.id);
  await editar(c, "12", propriedade.id, operador)();
  await disputar("S-inversa", simular([c]), excluir(c));
  const { animal: apagar } = await cadastrar("0003")();
  await disputar("S-exclusao", excluir(apagar), identidade(apagar));

  const [vencedor] = await disputar("T", cadastrar("0004"),
    http("/animais", { ...base, numero_brinco: "0004" }, "POST", 409));
  const unicos = (await snapshot()).animais.filter(r => r.numero_brinco === "0004");
  assert.deepEqual(unicos.map(r => r.id), [vencedor.animal.id]);
  // Recriação atômica por outra sessão. A referência antiga nunca é substituída.
  const { criarAnimal } = require("../services/criarAnimal");
  const [substituto] = await disputar("U", () => transacao(async (db, ator) => {
    await db.query("DELETE FROM animais WHERE id=$1", [vencedor.animal.id]);
    return criarAnimal(db, ator, { ...base, numero_brinco: "0004" });
  }), identidade(vencedor.animal));
  assert.notEqual(substituto.animal.id, vencedor.animal.id);
  const atualizado = await simular([substituto.animal], [referencia(substituto.animal)])();
  assert.equal(atualizado.itens[0].animal.id, substituto.animal.id);

  const [, vizinho] = await disputar("V", simular([a]), () => transacao(async (db, ator) => {
    await estabilizarImportacao(db, ator, { propriedadeId: outra.id, titular: bia.usuario.id,
      animais: [externo], produtos: [] });
    return conferirLote(db, outra.id, [referencia(externo)]);
  }, bia), { livre: true });
  assert.equal(vizinho.itens[0].animal.id, externo.id);
  await falha(simular([a], [], [], bia), "PROPRIEDADE_NAO_ENCONTRADA")();
  await falha(simular([externo], [], [], operador), "IDENTIDADE_ALTERADA")();
  await falha(simular([a], [], [inicial.vacinas[1].id], operador), "PRODUTO_ALTERADO")();
  const admin = await simular([a], [referencia(a)], [produto.id], operador)();
  assert.equal(admin.titular, ana.usuario.id);
  assert.equal(admin.itens[0].animal.id, a.id);
  await http("/vacinas/" + produto.id, { nome: "Alheia" }, "PUT", 404, bia)();
  console.log("OK R-W identidade, índice, isolamento e administrador");

  for (const inversa of [false, true]) {
    const { propriedade: temporaria } = await http("/propriedades",
      { nome: "Temporária", cidade: "Campinas", estado: "SP", area: 10 })();
    const { animal } = await http("/animais", { ...base, propriedade_id: temporaria.id, numero_brinco: "0012" })();
    await http(`/animais/${animal.id}/pesagens`, medida(100))();
    await aplicar(animal)();
    if (!inversa) {
      // Mesmo titular e mesmo animal, mas o evento mudou de propriedade durante a espera.
      const { animal: transferir } = await cadastrar("T01")();
      const { pesagem } = await http(`/animais/${transferir.id}/pesagens`, medida(110))();
      const { vacinacao } = await aplicar(transferir)();
      await disputar("S-pesagem", editar(transferir, "T01", temporaria.id),
        http("/pesagens/" + pesagem.id, medida(199), "PUT", 404));
      await disputar("S-vacinacao", editar(transferir, "T01"),
        http("/vacinacoes/" + vacinacao.id, undefined, "DELETE", 404));
      const estadoAtual = await snapshot();
      assert.equal(Number(estadoAtual.pesagens.find(p => p.id === pesagem.id).peso_kg), 110);
      assert.ok(estadoAtual.vacinacoes.some(v => v.id === vacinacao.id));
    }
    const removerTudo = http("/propriedades/" + temporaria.id, undefined, "DELETE");
    const estabilizar = () => transacao((db, ator) => estabilizarImportacao(db, ator,
      { ...alvo([animal]), propriedadeId: temporaria.id }));
    if (inversa) await disputar("S-propriedade-inversa", estabilizar, removerTudo);
    else await disputar("S-propriedade", removerTudo, falha(estabilizar, "PROPRIEDADE_NAO_ENCONTRADA"));
    const fim = await snapshot();
    assert.ok(!fim.propriedades.some(p => p.id === temporaria.id));
    assert.ok(!fim.animais.some(r => r.id === animal.id));
    assert.ok(![...fim.pesagens, ...fim.vacinacoes].some(r => r.animal_id === animal.id));
    assert.ok(fim.vacinas.some(r => r.id === produto.id));
  }

  const antesFalhas = await snapshot();
  const [, liberado] = await disputar("X", () => transacao(async (db, ator) => {
    await estabilizarImportacao(db, ator, alvo([a], [produto.id]));
    await db.query("UPDATE animais SET nome='Reverter' WHERE id=$1", [a.id]);
  }), simular([a], [referencia(a)]), { reverter: true });
  assert.equal(liberado.itens[0].animal.nome, a.nome);
  await disputar("X-catalogo", simular([a]), criarProduto("Liberada", "Leste"), { reverter: true });
  const liberada = produtoOficial(await catalogo("Liberada")());
  assert.equal(liberada.codigo, "IDENTIFICADA");
  await remover(liberada.id)();
  await disputar("Y", simular([a]), () => assert.rejects(transacao(async (db, ator) => {
    await db.query("SET LOCAL lock_timeout = '650ms'");
    await estabilizarImportacao(db, ator, alvo([a]));
  }), { code: "55P03" }), { timeout: true });
  assert.deepEqual(await snapshot(), antesFalhas);
  await simular([a], [], [produto.id])();
  const { rows: [estado] } = await fixture.query(
    `SELECT count(*)::int AS conexoes,
       count(*) FILTER (WHERE state <> 'idle' OR xact_start IS NOT NULL
          OR cardinality(pg_blocking_pids(pid)) <> 0
          OR EXISTS (SELECT FROM pg_locks l WHERE l.pid = s.pid AND locktype = 'advisory'))::int AS pendentes
       FROM pg_stat_activity s WHERE datname=current_database() AND usename=$1`, [login]);
  assert.equal(estado.pendentes, 0);
  assert.equal(estado.conexoes, pool.idleCount);
  assert.equal(pool.totalCount, pool.idleCount);
  assert.equal(pool.waitingCount, 0);
  console.log("OK X Y Z rollback, timeout 55P03, 11 tabelas intactas, pool", estado);

  const { rows: exemplos } = await fixture.query(
    `INSERT INTO animais(nome, especie, sexo, propriedade_id, numero_brinco)
     SELECT 'Escala', 'Bovino', 'F', $1, 'ESC-' || i FROM generate_series(1,200) i
     RETURNING id, numero_brinco`, [propriedade.id]);
  for (const quantidade of [1, 200]) {
    const itens = exemplos.slice(0, quantidade).reverse();
    const tempos = [];
    for (let n = 0; n < 11; n++) {
      await transacao(async (db, ator) => {
        let comandos = 0;
        const cliente = { query(...args) { comandos++; return db.query(...args); } };
        const inicio = performance.now();
        const r = await estabilizarImportacao(cliente, ator, alvo(itens, [produto.id]));
        if (n) tempos.push(performance.now() - inicio);
        assert.equal(comandos, 4);
        assert.deepEqual(r.animais.map(a => a.id), itens.map(a => a.id).sort((a,b) => a-b));
      });
    }
    tempos.sort((a,b) => a-b);
    console.log("ESCALA animais", quantidade, "SQL 4 amostras", tempos.length,
      "ms min, mediana, max", tempos[0].toFixed(3), ((tempos[4]+tempos[5])/2).toFixed(3), tempos[9].toFixed(3));
  }
  console.log("OK A-Z");
};

module.exports.disputas = disputas;
