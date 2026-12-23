const { createClient } = require("@supabase/supabase-js");

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let cliente;
let clienteAdmin;

function criarCliente(chave) {
  return createClient(process.env.SUPABASE_URL, chave, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (url, opcoes) => fetch(url, { ...opcoes, signal: AbortSignal.timeout(5000) }) },
  });
}

function obterSupabaseAuth() {
  cliente ??= criarCliente(process.env.SUPABASE_PUBLISHABLE_KEY);
  return cliente.auth;
}

function obterSupabaseAdmin() {
  try {
    if (!process.env.SUPABASE_SECRET_KEY?.startsWith("sb_secret_")) throw new Error("Chave ausente");
    clienteAdmin ??= criarCliente(process.env.SUPABASE_SECRET_KEY);
    return clienteAdmin.auth.admin;
  } catch {
    throw erroAdminIndisponivel();
  }
}

function erroAdminIndisponivel() {
  return Object.assign(new Error("Administração de contas temporariamente indisponível. Tente novamente mais tarde ou contate o responsável pela configuração do backend."), {
    status: 503, codigo: "ADMIN_AUTH_INDISPONIVEL",
  });
}

// Não exponha mensagens do provedor nem confunda uma chave inválida com a
// falta de permissão do administrador, já verificada no servidor.
async function executarAdmin(metodo, ...argumentos) {
  let resultado;
  try {
    resultado = await obterSupabaseAdmin()[metodo](...argumentos);
  } catch {
    throw erroAdminIndisponivel();
  }
  const erro = resultado?.error;
  if (!erro) {
    if (!UUID.test(resultado?.data?.user?.id || "")) throw erroAdminIndisponivel();
    return resultado;
  }
  if (["email_exists", "user_already_exists"].includes(erro.code)) {
    throw Object.assign(new Error("Este email já está cadastrado"), { status: 409, codigo: "EMAIL_DUPLICADO" });
  }
  if (erro.status === 404 || erro.code === "user_not_found") {
    throw Object.assign(new Error("Usuário não encontrado"), { status: 404, codigo: "USUARIO_NAO_ENCONTRADO" });
  }
  if (["weak_password", "validation_failed", "email_address_invalid", "email_address_not_authorized"].includes(erro.code)) {
    throw Object.assign(new Error("Confira o nome, o email e os requisitos da senha (mínimo de 8 caracteres)."), { status: 400, codigo: "DADOS_INVALIDOS" });
  }
  throw erroAdminIndisponivel();
}

function serializarConta(conta) {
  const dados = conta.user_metadata;
  const nome = [dados?.nome, dados?.full_name, dados?.name]
    .find((valor) => typeof valor === "string" && valor.trim());
  return {
    id: conta.id,
    nome: nome?.trim().slice(0, 120) || conta.email || "Conta BoviTrack",
    email: conta.email ?? null,
    perfil: conta.app_metadata?.bovitrack_perfil === "admin" ? "admin" : "usuario",
    ativo: !(Date.parse(conta.banned_until) > Date.now()),
    created_at: conta.created_at,
  };
}

module.exports = { UUID, obterSupabaseAuth, obterSupabaseAdmin, executarAdmin, serializarConta };
