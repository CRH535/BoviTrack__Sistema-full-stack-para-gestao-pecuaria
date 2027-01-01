const assert = require("node:assert/strict");

let verificacoes = 0;

function confirmar(nome, valor) {
  assert.ok(valor, nome);
  verificacoes++;
  console.log(`OK ${nome}`);
}

async function esperarLocks(conectarFixture, tabela, minimo = 1) {
  const observador = await conectarFixture();
  try {
    const prazo = Date.now() + 5000;
    while (Date.now() < prazo) {
      const resultado = await observador.query(
        `SELECT COUNT(*)::integer AS quantidade FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
            AND query ILIKE $1 AND pid <> pg_backend_pid()`,
        [`%${tabela}%`],
      );
      if (resultado.rows[0].quantidade >= minimo) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`Operacao concorrente nao aguardou lock de ${tabela}`);
  } finally {
    await observador.end();
  }
}

async function testarDesmamaConcorrente({ requisitar, conectarFixture, token, id, destino }) {
  const bloqueador = await conectarFixture();
  let alteracao;
  try {
    await bloqueador.query("BEGIN");
    await bloqueador.query("SELECT id FROM desmamas WHERE id=$1 FOR UPDATE", [id]);
    alteracao = requisitar(`/desmamas/${id}`, {
      metodo: "PUT",
      token,
      corpo: { data_planejada: "2026-01-02", tipo_desmama: "CONVENCIONAL", status: "PLANEJADA" },
    });
    await esperarLocks(conectarFixture, "desmamas");
    await bloqueador.query(
      "UPDATE desmamas SET status=$1::text, data_desmama=CASE WHEN $1::text='CONCLUIDA' THEN '2026-01-01'::date ELSE NULL END WHERE id=$2",
      [destino, id],
    );
    await bloqueador.query("COMMIT");
    confirmar(`edicao concorrente nao reabre desmama ${destino}`, (await alteracao).status === 409);
    const estado = await bloqueador.query("SELECT status FROM desmamas WHERE id=$1", [id]);
    confirmar(`status ${destino} permanece no banco`, estado.rows[0].status === destino);
  } finally {
    await bloqueador.query("ROLLBACK").catch(() => {});
    await bloqueador.end();
    await Promise.allSettled([alteracao]);
  }
}

module.exports = async function executar({ requisitar, criarIdentidade, fixture, conectarFixture, authUrl, authPublicKey }) {
  const usuario = await criarIdentidade("Regressoes");
  const admin = await criarIdentidade("Regressoes Admin", { admin: true });
  const token = usuario.token;
  const segundaSessao = await usuario.login();
  assert.equal(segundaSessao.status, 200);

  const logout = await fetch(`${authUrl}/auth/v1/logout?scope=local`, {
    method: "POST",
    headers: {
      apikey: authPublicKey,
      Authorization: `Bearer ${token}`,
    },
  });
  confirmar("logout local revoga a sessão autenticada", logout.status === 204);
  confirmar("token encerrado é bloqueado nos dados protegidos", (await requisitar("/dashboard", { token })).status === 401);
  const tokenSegundaSessao = segundaSessao.dados.token;
  confirmar("logout preserva outra sessão da mesma conta", (await requisitar("/dashboard", { token: tokenSegundaSessao })).status === 200);

  const propriedade = await requisitar("/propriedades", {
    metodo: "POST",
    token: tokenSegundaSessao,
    corpo: { nome: "Fixture", cidade: "Teste", estado: "SP", area: 10 },
  });
  assert.equal(propriedade.status, 201);
  const propriedadeId = propriedade.dados.propriedade.id;
  const animal = await requisitar("/animais", {
    metodo: "POST",
    token: tokenSegundaSessao,
    corpo: { nome: "Fixture", especie: "Bovino", sexo: "M", propriedade_id: propriedadeId },
  });
  assert.equal(animal.status, 201);
  const animalId = animal.dados.animal.id;

  const desativacao = await requisitar(`/usuarios/${usuario.usuario.id}/ativo`, {
    metodo: "PUT",
    token: admin.token,
    corpo: { ativo: false },
  });
  assert.equal(desativacao.status, 200);
  confirmar("conta desativada recebe bloqueio", (await requisitar("/dashboard", { token: tokenSegundaSessao })).status === 403);
  assert.equal((await requisitar(`/usuarios/${usuario.usuario.id}/ativo`, {
    metodo: "PUT",
    token: admin.token,
    corpo: { ativo: true },
  })).status, 200);
  const sessaoReativada = await usuario.login();
  const tokenSessaoReativada = sessaoReativada.dados.token;
  confirmar("conta reativada consegue abrir nova sessão", sessaoReativada.status === 200);
  confirmar("sessão revogada no logout continua bloqueada após reativação", (await requisitar("/dashboard", { token })).status === 401);

  for (const nome of ["Lote A", "Lote B"]) {
    const lote = await requisitar("/lotes", {
      metodo: "POST",
      token: tokenSessaoReativada,
      corpo: { nome, propriedade_id: propriedadeId },
    });
    assert.equal(lote.status, 201);
    assert.equal((await requisitar(`/lotes/${lote.dados.lote.id}/animais`, {
      metodo: "POST",
      token: tokenSessaoReativada,
      corpo: { animal_id: animalId },
    })).status, 201);
  }
  assert.equal((await requisitar(`/animais/${animalId}/pesagens`, {
    metodo: "POST",
    token: tokenSessaoReativada,
    corpo: { data_pesagem: "2026-01-01", peso_kg: 100, tipo_pesagem: "ROTINA" },
  })).status, 201);
  const resumo = await requisitar(`/animais/${animalId}/pesagens/resumo`, { token: tokenSessaoReativada });
  confirmar("animal de dois lotes participa dos dois indicadores", resumo.status === 200 && resumo.dados.comparacao_lotes.length === 2 && resumo.dados.comparacao_lotes.every((l) => l.peso_medio === 100 && l.animais_com_pesagem === 1));

  for (const destino of ["CONCLUIDA", "CANCELADA"]) {
    const criada = await requisitar(`/animais/${animalId}/desmamas`, {
      metodo: "POST",
      token: tokenSessaoReativada,
      corpo: { data_planejada: "2026-01-01", tipo_desmama: "CONVENCIONAL", status: "PLANEJADA" },
    });
    assert.equal(criada.status, 201);
    await testarDesmamaConcorrente({
      requisitar,
      conectarFixture,
      token: tokenSessaoReativada,
      id: criada.dados.desmama.id,
      destino,
    });
    await fixture.query("DELETE FROM desmamas WHERE id=$1", [criada.dados.desmama.id]);
  }

  const hoje = (await fixture.query(
    "SELECT (CURRENT_TIMESTAMP AT TIME ZONE $1)::date AS hoje",
    ["America/Sao_Paulo"],
  )).rows[0].hoje;
  await requisitar("/receitas", {
    metodo: "POST",
    token: tokenSessaoReativada,
    corpo: { descricao: "Hoje", categoria: "Fixture", valor: 123.45, data: hoje, propriedade_id: propriedadeId },
  });
  const financeiro = await requisitar("/receitas/resumo?periodo=hoje", { token: tokenSessaoReativada });
  confirmar("resumo financeiro usa data America/Sao_Paulo", financeiro.status === 200 && financeiro.dados.receita_total === 123.45);
  confirmar("dashboard aceita parâmetros de timezone válidos", (await requisitar("/dashboard", { token: tokenSessaoReativada })).status === 200);
  confirmar("vacinações próximas aceita todos os períodos", (await requisitar("/vacinacoes/proximas?periodo=todos", { token: tokenSessaoReativada })).status === 200);
  return { verificacoes };
};

if (require.main === module) require("./helpers/executar-caso-backend")("backend-regressions-integration");
