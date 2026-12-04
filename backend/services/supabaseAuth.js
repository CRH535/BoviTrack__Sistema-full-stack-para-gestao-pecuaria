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
  if (!process.env.SUPABASE_SECRET_KEY?.startsWith("sb_secret_")) {
    throw Object.assign(new Error("Administração de contas temporariamente indisponível"), { status: 503 });
  }
  clienteAdmin ??= criarCliente(process.env.SUPABASE_SECRET_KEY);
  return clienteAdmin.auth.admin;
}

function serializarConta(conta) {
  const nome = typeof conta.user_metadata?.nome === "string" ? conta.user_metadata.nome.trim() : "";
  return {
    id: conta.id,
    nome: nome.slice(0, 120) || conta.email || "Conta BoviTrack",
    email: conta.email ?? null,
    perfil: conta.app_metadata?.bovitrack_perfil === "admin" ? "admin" : "usuario",
    ativo: !(Date.parse(conta.banned_until) > Date.now()),
    created_at: conta.created_at,
  };
}

module.exports = { UUID, obterSupabaseAuth, obterSupabaseAdmin, serializarConta };
