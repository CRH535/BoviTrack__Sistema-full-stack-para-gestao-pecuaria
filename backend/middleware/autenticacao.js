const { UUID, obterSupabaseAuth, serializarConta } = require("../services/supabaseAuth");
const { registrarErro } = require("../utils/log");

function obterDadosSessao(token, usuarioId) {
  // Chame somente após a confirmação do token no Supabase Auth.
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    if (payload.sub !== usuarioId || !UUID.test(payload.session_id || "")) return {};
    const metodos = Array.isArray(payload.amr) ? payload.amr : [];
    const instantes = metodos.filter((item) => item?.method === "password" && Number.isSafeInteger(item.timestamp));
    return { sessionId: payload.session_id, autenticadoEm: Math.max(0, ...instantes.map((item) => item.timestamp)) };
  } catch {
    return {};
  }
}

async function autenticar(req, res, next) {
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || "")?.[1];
  if (!token) {
    return res.status(401).json({ mensagem: "Token de autenticação não informado" });
  }

  try {
    const { data, error } = await obterSupabaseAuth().getUser(token);
    if (error && ![400, 401, 403, 422].includes(error.status)) throw error;
    if (error || !UUID.test(data?.user?.id || "") || data.user.is_anonymous) {
      return res.status(401).json({
        mensagem: "Token de autenticação inválido ou expirado",
        codigo: "TOKEN_INVALIDO",
      });
    }

    req.usuario = serializarConta(data.user);
    if (!req.usuario.ativo) return res.status(403).json({ mensagem: "Conta desativada" });
    req.identidade = { id: req.usuario.id, email: req.usuario.email };
    req.autenticacao = obterDadosSessao(token, req.usuario.id);
    next();
  } catch (erro) {
    registrarErro("supabase_auth_indisponivel", erro, req);
    return res.status(503).json({
      mensagem: "Autenticação temporariamente indisponível",
      codigo: "AUTH_UNAVAILABLE",
    });
  }
}

function somenteAdmin(req, res, next) {
  if (req.usuario?.perfil !== "admin") {
    return res.status(403).json({ mensagem: "Acesso restrito ao administrador", codigo: "SEM_PERMISSAO" });
  }

  next();
}

function exigirAutenticacaoRecente(maximoSegundos = 15 * 60) {
  return function autenticacaoRecente(req, res, next) {
    const autenticadoEm = Number(req.autenticacao?.autenticadoEm);
    const idade = Math.floor(Date.now() / 1000) - autenticadoEm;
    if (!Number.isFinite(autenticadoEm) || idade < 0 || idade > maximoSegundos) {
      return res.status(403).json({
        mensagem: "Entre novamente antes de realizar esta operação administrativa",
        codigo: "REAUTENTICACAO_NECESSARIA",
      });
    }
    next();
  };
}

module.exports = { autenticar, somenteAdmin, exigirAutenticacaoRecente };
