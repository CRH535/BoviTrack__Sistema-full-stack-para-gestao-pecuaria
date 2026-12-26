import { createClient } from "@supabase/supabase-js";
import { lerRetorno, rotaCallback } from "./google-oauth";
import { capturarCodigo, criarRecuperacao } from "./recuperacao-senha";

const url = import.meta.env.VITE_SUPABASE_URL;
const chave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export async function verificarGoogle(signal) {
  const resposta = await fetch(new URL("/auth/v1/settings", url), {
    headers: { apikey: chave }, signal, cache: "no-store",
  });
  if (!resposta.ok) throw new Error();
  return (await resposta.json()).external?.google === true;
}

export const recuperacao = criarRecuperacao(url, chave, capturarCodigo(new URL(window.location.href), window.history));
export const retornoGoogle = lerRetorno(new URL(window.location.href));

export const chaveSessaoSupabase = url ? `bovitrack-supabase-${new URL(url).host}` : null;
export const supabase = url && chave ? createClient(url, chave, {
  global: {
    fetch: (recurso, opcoes) => {
      if (window.location.pathname === rotaCallback && String(recurso).includes("grant_type=pkce")) {
        return fetch(recurso, { ...opcoes, signal: AbortSignal.timeout(15000) });
      }
      return fetch(recurso, opcoes);
    },
  },
  auth: {
    storageKey: chaveSessaoSupabase,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "pkce",
  },
}) : null;
