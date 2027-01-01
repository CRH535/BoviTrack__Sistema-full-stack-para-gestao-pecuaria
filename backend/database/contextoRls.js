const { createHmac } = require("node:crypto");
const pool = require("./pool");
const { verificacaoEmailObrigatoria } = require('../config/email');
const { conferirPoliticaEmail } = require('../middleware/politicaEmail');
const { UUID } = require('../services/supabaseAuth');

async function transacao(banco, executar) {
  const cliente = await banco.connect();
  let descartar = false;
  let erroConexao;
  // O pg-pool retira seu listener enquanto o cliente está emprestado. Uma
  // desconexão assíncrona nesse intervalo não pode virar um evento sem tratador.
  const aoFalharConexao = (erro) => { descartar = true; erroConexao = erro; };
  cliente.on('error', aoFalharConexao);
  try {
    await cliente.query("BEGIN");
    const resultado = await executar(cliente);
    if (erroConexao) throw erroConexao;
    const fim = await cliente.query("COMMIT");
    if (fim.command !== "COMMIT") throw new Error("Transação abortada");
    return resultado;
  } catch (erro) {
    descartar ||= erro.message === "Query read timeout";
    if (!descartar) {
      try {
        await cliente.query("ROLLBACK");
      } catch {
        descartar = true;
      }
    }
    throw erro;
  } finally {
    cliente.removeListener('error', aoFalharConexao);
    cliente.release(descartar);
  }
}

function erroSessao() {
  return Object.assign(new Error("Sessão inválida ou usuário desativado"), {
    status: 401, codigo: "SESSAO_INVALIDA",
  });
}

function assinarContexto(mensagem) {
  const chave = process.env.DB_RLS_CONTEXT_KEY;
  if (!/^[0-9a-f]{64}$/.test(chave || "")) throw new Error("DB_RLS_CONTEXT_KEY inválida");
  return createHmac("sha256", Buffer.from(chave, "hex")).update(mensagem).digest("hex");
}

async function comAtor(identidade, executar, { permitirPendente = false, finalidade = "dominio" } = {}) {
  const { id, sessionId } = identidade;
  if (!Number.isInteger(id) || id < 1 || id > 2147483647 ||
      typeof sessionId !== "string" || !/^[0-9a-f]{64}$/.test(sessionId)) throw erroSessao();
  return transacao(pool, async (cliente) => {
    const { rows: [{ desafio }] } = await cliente.query("SELECT bovitrack_seg.desafio() AS desafio");
    const assinatura = assinarContexto(`bovitrack-rls-v1:${desafio}:${id}:${sessionId}:${finalidade}`);
    await cliente.query(
      `SELECT pg_catalog.set_config('search_path', 'pg_catalog, public, pg_temp', true),
              pg_catalog.set_config('bovitrack.usuario_id', $1, true),
              pg_catalog.set_config('bovitrack.session_id', $2, true),
              pg_catalog.set_config('bovitrack.assinatura', $3, true),
              pg_catalog.set_config('bovitrack.finalidade', $4, true)`,
      [String(id), sessionId, assinatura, finalidade],
    );
    const ator = (await cliente.query("SELECT *, bovitrack_seg.email_verificacao_obrigatoria() AS verificacao_email_obrigatoria FROM bovitrack_seg.sessao_atual()")).rows[0];
    if (ator) conferirPoliticaEmail(ator.verificacao_email_obrigatoria);
    if (!ator || (!permitirPendente && verificacaoEmailObrigatoria() && !ator.email_verificado) ||
        (identidade.perfil && ator.perfil !== identidade.perfil)) throw erroSessao();
    return executar(cliente, ator);
  });
}

function identidadeDaRequisicao(req) {
  return { id: req.usuario.id, perfil: req.usuario.perfil, sessionId: req.autenticacao.sessionId };
}

async function comAtorSupabase(req, executar, { finalidade = "dominio", leituraConsistente = false } = {}) {
  const { id, perfil } = req.usuario;
  const { sessionId, autenticadoEm } = req.autenticacao;
  if (!UUID.test(id) || !UUID.test(sessionId || "")) throw erroSessao();

  return transacao(pool, async (cliente) => {
    if (leituraConsistente) await cliente.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
    await cliente.query("SET LOCAL ROLE bovitrack_api");
    await cliente.query(
      `SELECT pg_catalog.set_config('search_path', 'pg_catalog, public, pg_temp', true),
              pg_catalog.set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ sub: id, perfil, session_id: sessionId, autenticado_em: autenticadoEm, finalidade })],
    );
    const { rows: [ator] } = await cliente.query("SELECT id, perfil FROM bovitrack_app.ator_atual()");
    if (ator?.id !== id || ator?.perfil !== perfil) throw erroSessao();
    return executar(cliente, ator);
  });
}

function rotaComBanco(handler, opcoes) {
  return async (req, res, next) => {
    let resposta;
    const responder = (status, corpo, aposCommit) => {
      resposta = { status, corpo, aposCommit };
    };
    const cancelar = new Error("A rota retornou um erro");
    try {
      const executar = async (cliente) => {
        await handler(req, res, cliente, responder);
        if (!resposta) throw new Error("Rota sem resposta");
        if (resposta.status >= 400) throw cancelar;
      };
      if (req.identidade) await comAtorSupabase(req, executar, opcoes);
      else await comAtor(identidadeDaRequisicao(req), executar, opcoes);
    } catch (erro) {
      if (erro === cancelar) return res.status(resposta.status).json(resposta.corpo);
      if (erro.codigo === "SESSAO_INVALIDA") {
        return res.status(401).json({ mensagem: erro.message, codigo: erro.codigo });
      }
      return next(erro);
    }
    resposta.aposCommit?.();
    return res.status(resposta.status).json(resposta.corpo);
  };
}

module.exports = { assinarContexto, comAtor, comAtorSupabase, identidadeDaRequisicao, rotaComBanco, transacao };
