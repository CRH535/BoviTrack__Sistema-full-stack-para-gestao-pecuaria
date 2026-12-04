const express = require("express");
const { responderCriacaoUsuario } = require("../controllers/usuariosController");
const { protegerContraCsrf } = require("../middleware/csrf");
const { limitarRequisicoes } = require("../middleware/rateLimit");
const { obterIpCliente } = require("../utils/rede");
const { VERIFICACAO_EMAIL, verificacaoEmailObrigatoria } = require('../config/email');
const { politicaEmail } = require('../middleware/politicaEmail');

const router = express.Router();
const MINUTO = 60 * 1000;
function emailNormalizado(req) {
  return typeof req.body?.email === "string"
    ? req.body.email.trim().toLowerCase().slice(0, 255)
    : "email-invalido";
}

const limitarCadastro = limitarRequisicoes({
  escopo: "CADASTRO_IP",
  limite: 5,
  janelaMs: 60 * MINUTO,
  obterChave: (req) => obterIpCliente(req),
});
const limitarCadastroEmail = limitarRequisicoes({
  escopo: 'CADASTRO_EMAIL', limite: 5, janelaMs: 60 * MINUTO,
  obterChave: emailNormalizado,
});
const limitarEnvioIp = limitarRequisicoes({ escopo: 'EMAIL_ENVIO_IP', limite: VERIFICACAO_EMAIL.envioIpPorHora,
  janelaMs: 60 * MINUTO, obterChave: obterIpCliente });
router.get('/auth/config', politicaEmail, (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ verificacaoEmailObrigatoria: verificacaoEmailObrigatoria() });
});

router.post("/auth/cadastro", protegerContraCsrf, politicaEmail, limitarCadastro, limitarCadastroEmail,
  (req, res, next) => verificacaoEmailObrigatoria() ? limitarEnvioIp(req, res, next) : next(), async (req, res) => {
  await responderCriacaoUsuario(
    req,
    res,
    "Conta criada com sucesso. Agora você já pode entrar no BoviTrack.",
    { cadastroPublico: true },
  );
});

module.exports = router;
