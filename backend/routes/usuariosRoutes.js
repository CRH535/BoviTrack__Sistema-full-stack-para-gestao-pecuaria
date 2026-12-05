const express = require("express");
const { rotaComBanco, comAtorSupabase } = require("../database/contextoRls");
const { somenteAdmin, exigirAutenticacaoRecente } = require("../middleware/autenticacao");
const { excluirUsuarioComDados, obterImpactoExclusaoUsuario } = require("../services/impactoExclusao");
const { UUID, executarAdmin, serializarConta } = require("../services/supabaseAuth");
const { normalizarPaginacao, responderPagina, validarCamposPermitidos, normalizarTextoObrigatorio } = require("../utils/validacoes");
const { registrarEvento } = require("../utils/log");

const router = express.Router();

router.param("id", (req, res, next, id) => {
  if (!UUID.test(id)) return res.status(400).json({ mensagem: "Usuário inválido", codigo: "DADOS_INVALIDOS" });
  req.params.id = id.toLowerCase();
  next();
});

function validarDadosConta(body, criacao = false) {
  const dados = validarCamposPermitidos(body, criacao ? ["nome", "email", "senha"] : ["nome", "email"]);
  if (dados.erro) return dados;
  const nome = normalizarTextoObrigatorio(body.nome, "Nome", 120);
  if (nome.erro) return nome;
  const email = normalizarTextoObrigatorio(body.email, "Email", 255);
  if (email.erro) return email;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.valor)) return { erro: "Email inválido" };
  if (criacao && (typeof body.senha !== "string" || body.senha.length < 8 || Buffer.byteLength(body.senha) > 72)) {
    return { erro: "A senha precisa ter pelo menos 8 caracteres e no máximo 72 bytes" };
  }
  return { nome: nome.valor, email: email.valor.toLowerCase(), senha: body.senha };
}

async function conferirSessao(req, res, next) {
  await comAtorSupabase(req, () => undefined);
  next();
}

router.post("/usuarios", somenteAdmin, conferirSessao, async (req, res) => {
  const dados = validarDadosConta(req.body, true);
  if (dados.erro) return res.status(400).json({ mensagem: dados.erro, codigo: "DADOS_INVALIDOS" });
  const { data } = await executarAdmin("createUser", {
    email: dados.email, password: dados.senha, email_confirm: true, user_metadata: { nome: dados.nome },
  });
  registrarEvento("info", "usuario_criado_por_admin", { request_id: req.id, administrador_id: req.usuario.id, usuario_id: data.user.id });
  res.status(201).json({ mensagem: "Usuário cadastrado com sucesso!", usuario: serializarConta(data.user) });
});

router.get("/usuarios", somenteAdmin, rotaComBanco(async (req, res, cliente, responder) => {
  const paginacao = normalizarPaginacao(req.query);
  if (paginacao.erro) return responder(400, { mensagem: paginacao.erro });
  const { limite, offset } = paginacao.valor;
  const resultado = await cliente.query(
    "SELECT id, nome, email, perfil, ativo, created_at FROM bovitrack_app.contas ORDER BY created_at, id LIMIT $1 OFFSET $2",
    [limite + 1, offset],
  );
  responder(200, responderPagina(res, resultado.rows, paginacao.valor));
}));

router.get("/usuarios/me/exclusao-preview", rotaComBanco(async (req, res, cliente, responder) => {
  responder(200, await obterImpactoExclusaoUsuario(cliente, req.usuario.id));
}));

function excluirConta(obterId) {
  return rotaComBanco(async (req, res, cliente, responder) => {
    const campos = validarCamposPermitidos(req.body || {}, ["confirmacao"]);
    if (campos.erro) return responder(400, { mensagem: campos.erro, codigo: "DADOS_INVALIDOS" });
    if (req.body?.confirmacao !== "EXCLUIR") return responder(400, { mensagem: "Digite EXCLUIR para confirmar a exclusão da conta", codigo: "CONFIRMACAO_INVALIDA" });
    const alvo = obterId(req);
    if (req.usuario.perfil === "admin" && alvo === req.usuario.id) {
      return responder(403, { mensagem: "O administrador não pode excluir a própria conta" });
    }
    const resultado = await excluirUsuarioComDados(alvo, cliente);
    responder(200, { mensagem: "Conta e dados vinculados excluídos com sucesso", usuario: resultado.usuario }, () => {
      registrarEvento("aviso", "conta_excluida", { request_id: req.id, ator_id: req.usuario.id, usuario_id: alvo });
    });
  }, { finalidade: "exclusao" });
}

router.delete("/usuarios/me", excluirConta((req) => req.usuario.id));

router.get("/usuarios/:id", somenteAdmin, rotaComBanco(async (req, res, cliente, responder) => {
  const { rows: [usuario] } = await cliente.query(
    "SELECT id, nome, email, perfil, ativo, created_at FROM bovitrack_app.contas WHERE id = $1",
    [req.params.id],
  );
  if (!usuario) return responder(404, { mensagem: "Usuário não encontrado" });
  responder(200, usuario);
}));

router.get("/usuarios/:id/exclusao-preview", somenteAdmin, exigirAutenticacaoRecente(),
  rotaComBanco(async (req, res, cliente, responder) => {
    responder(200, await obterImpactoExclusaoUsuario(cliente, req.params.id));
  }),
);

router.put("/usuarios/:id", somenteAdmin, conferirSessao, async (req, res) => {
  const dados = validarDadosConta(req.body);
  if (dados.erro) return res.status(400).json({ mensagem: dados.erro, codigo: "DADOS_INVALIDOS" });
  const { data } = await executarAdmin("updateUserById", req.params.id, {
    email: dados.email, user_metadata: { nome: dados.nome },
  });
  registrarEvento("info", "usuario_editado_por_admin", { request_id: req.id, administrador_id: req.usuario.id, usuario_id: req.params.id });
  res.json({ mensagem: "Usuário atualizado com sucesso!", usuario: serializarConta(data.user) });
});

router.put("/usuarios/:id/ativo", somenteAdmin, exigirAutenticacaoRecente(), conferirSessao, async (req, res) => {
  const campos = validarCamposPermitidos(req.body, ["ativo"]);
  if (campos.erro) return res.status(400).json({ mensagem: campos.erro, codigo: "DADOS_INVALIDOS" });
  const { ativo } = req.body;
  if (typeof ativo !== "boolean") return res.status(400).json({ mensagem: "O campo ativo deve ser verdadeiro ou falso", codigo: "DADOS_INVALIDOS" });
  const alvo = await executarAdmin("getUserById", req.params.id);
  if (serializarConta(alvo.data.user).perfil === "admin") {
    return res.status(403).json({ mensagem: "A conta do administrador não pode ser desativada por esta rota", codigo: "CONTA_ADMIN_PROTEGIDA" });
  }

  const { data } = await executarAdmin("updateUserById", req.params.id, { ban_duration: ativo ? "none" : "876000h" });
  registrarEvento("aviso", "usuario_status_alterado", { request_id: req.id, administrador_id: req.usuario.id, usuario_id: req.params.id, ativo });
  res.json({ mensagem: ativo ? "Usuário ativado com sucesso!" : "Usuário desativado com sucesso!", usuario: serializarConta(data.user) });
});

router.delete("/usuarios/:id", somenteAdmin, exigirAutenticacaoRecente(), excluirConta((req) => req.params.id));

module.exports = router;
