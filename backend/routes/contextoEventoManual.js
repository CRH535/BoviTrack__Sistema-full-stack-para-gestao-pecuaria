const { ConflitoEvento, conferirEventoManual } = require("../services/confirmacaoEvento");

function contextoManual(req, operacao) {
  return { operacao, sessao: req.autenticacao.sessionId, confirmacao: req.get("X-Confirmacao-Evento") };
}

module.exports = { contextoManual, ConflitoEvento, conferirEventoManual };
