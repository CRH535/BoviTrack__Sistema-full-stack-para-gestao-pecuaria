const { ErroCadastro } = require("./erroCadastro");

function ordenar(ids) {
  if (ids.some(id => !Number.isInteger(id) || id < 1 || id > 2147483647)) {
    throw new ErroCadastro("REFERENCIA_INVALIDA");
  }
  return [...new Set(ids)].sort((a, b) => a - b);
}

// A ordem do array não determina a ordem de aquisição no PostgreSQL. O ORDER BY sim.
async function bloquearAnimais(cliente, ator, ids, propriedadeId) {
  const unicos = ordenar(ids);
  if (!unicos.length) return [];
  const unico = unicos.length === 1;
  const args = [unico ? unicos[0] : unicos, ator.perfil, ator.id];
  if (propriedadeId !== undefined) args.push(propriedadeId);
  const { rows } = await cliente.query(
    `SELECT a.*, p.usuario_id
       FROM animais a JOIN propriedades p ON p.id = a.propriedade_id
      WHERE a.id = ${unico ? "$1" : "ANY($1::int[])"} AND ($2 = 'admin' OR p.usuario_id = $3)
        ${propriedadeId === undefined ? "" : "AND a.propriedade_id = $4"}
      ORDER BY a.id FOR UPDATE OF a`, args);
  return rows;
}

// A mesma chave protege inclusive nomes que ainda não existem no catálogo.
async function bloquearCatalogo(cliente, titular, leitura) {
  const trava = leitura ? "pg_advisory_xact_lock_shared" : "pg_advisory_xact_lock";
  await cliente.query(`SELECT ${trava}(hashtextextended('bovitrack:vacinas:' || $1::text, 0))`, [titular]);
}

async function bloquearEdicaoCatalogo(cliente, ator, produtoId) {
  const { rows: [produto] } = produtoId == null
    ? await cliente.query("SELECT id AS usuario_id FROM bovitrack_app.ator_atual() WHERE id = $1", [ator.id])
    : await cliente.query(
      "SELECT usuario_id FROM vacinas WHERE id = $1 AND ($2 = 'admin' OR usuario_id = $3)",
      [produtoId, ator.perfil, ator.id]);
  if (!produto) return null;
  await bloquearCatalogo(cliente, produto.usuario_id, false);
  return produto.usuario_id;
}

// Uma chamada para o conjunto inteiro da operação, depois do controle da operação.
// Sob READ COMMITTED, a conferência oficial deve vir em comandos NOVOS no mesmo cliente.
// Não procura substitutos por brinco nem reserva brincos novos (índice único no INSERT).
async function estabilizarImportacao(cliente, ator, { propriedadeId, titular, animais, produtos }) {
  const esperados = new Map();
  for (const { id, numero_brinco } of animais) {
    if (typeof numero_brinco !== "string" || !numero_brinco.trim() ||
        (esperados.has(id) && esperados.get(id) !== numero_brinco)) {
      throw new ErroCadastro("IDENTIDADE_ALTERADA");
    }
    esperados.set(id, numero_brinco);
  }
  const ids = ordenar(produtos);
  const { rows: [propriedade] } = await cliente.query(
    `SELECT usuario_id FROM propriedades
      WHERE id = $1 AND ($2 = 'admin' OR usuario_id = $3)
        AND current_setting('transaction_isolation') = 'read committed'
      FOR SHARE`, [propriedadeId, ator.perfil, ator.id]);
  if (!propriedade || propriedade.usuario_id !== titular) throw new ErroCadastro("PROPRIEDADE_NAO_ENCONTRADA");
  await bloquearCatalogo(cliente, propriedade.usuario_id, true);

  const atuais = await bloquearAnimais(cliente, ator, [...esperados.keys()], propriedadeId);
  if (atuais.length !== esperados.size || atuais.some(a =>
    a.propriedade_id !== propriedadeId || esperados.get(a.id) !== a.numero_brinco)) {
    throw new ErroCadastro("IDENTIDADE_ALTERADA");
  }
  const vacinas = ids.length ? (await cliente.query(
    `SELECT id, nome, fabricante FROM vacinas
      WHERE id = ANY($1::int[]) AND usuario_id = $2 ORDER BY id FOR SHARE`,
    [ids, propriedade.usuario_id])).rows : [];
  if (vacinas.length !== ids.length) throw new ErroCadastro("PRODUTO_ALTERADO");
  return { titular: propriedade.usuario_id, animais: atuais, produtos: vacinas };
}

module.exports = { bloquearAnimais, bloquearEdicaoCatalogo, estabilizarImportacao };
