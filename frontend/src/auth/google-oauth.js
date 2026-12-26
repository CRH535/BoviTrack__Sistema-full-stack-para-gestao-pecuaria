export const googleHabilitado = import.meta.env?.VITE_GOOGLE_AUTH_ENABLED === "true";
const chave = "bovitrack:retorno-google";
const validade = 10 * 60 * 1000;

export function destinoInterno(origem) {
  const destino = typeof origem === "string" ? origem
    : (origem?.pathname || "") + (origem?.search || "") + (origem?.hash || "");
  // As rotas internas usam segmentos simples. Não reinterpretar separadores codificados.
  if (typeof destino !== "string") return "/";
  const caminho = destino.split(/[?#]/, 1)[0];
  if (!/^\/(?:[\w-]+(?:\/[\w-]+)*\/?)?$/.test(caminho) || /[\\\p{Cc}]/u.test(destino) ||
      /^\/(?:login|cadastro|auth|verificar-email|recuperar-senha|redefinir-senha)(?:\/|$)/i.test(caminho)) return "/";
  const url = new URL(destino, "https://bovitrack.invalid");
  for (const params of [url.searchParams, new URLSearchParams(url.hash.slice(1))]) {
    if (["code", "access_token", "refresh_token", "provider_token"].some((campo) => params.has(campo))) return "/";
  }
  return url.pathname + url.search + url.hash;
}

export function guardarDestino(origem) {
  try {
    window.sessionStorage.setItem(chave, JSON.stringify({ destino: destinoInterno(origem), inicio: Date.now() }));
  } catch {
    consumirDestino();
  }
}

export function consumirDestino() {
  try {
    const valor = window.sessionStorage.getItem(chave);
    window.sessionStorage.removeItem(chave);
    if (!valor) return "/";
    const { destino, inicio } = JSON.parse(valor);
    const idade = Date.now() - inicio;
    if (Number.isFinite(inicio) && idade >= 0 && idade < validade) return destinoInterno(destino);
  } catch {
    // O retorno também funciona com armazenamento bloqueado ou corrompido.
  }
  return "/";
}

export const rotaCallback = "/auth/callback";
const indisponivel = "O login com Google está indisponível. Use email e senha ou tente novamente mais tarde.";
const falhaRede = "Não foi possível conectar ao serviço de login. Confira sua conexão e tente novamente.";

export async function iniciarGoogle(auth, origem, verificarProvedor, signal) {
  consumirDestino();
  if (!auth) throw new Error(indisponivel);
  // O SDK redireciona sem consultar o provedor. Evite sair da SPA para uma página JSON de erro.
  const disponivel = await verificarProvedor(signal).catch(() => { throw new Error(falhaRede); });
  if (!disponivel) throw new Error(indisponivel);
  if (signal.aborted) throw new Error(falhaRede);
  guardarDestino(origem);
  try {
    const { error } = await auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin + rotaCallback, scopes: "openid email profile" },
    });
    if (error) throw error;
  } catch {
    consumirDestino();
    throw new Error(falhaRede);
  }
}

// Executar antes de createClient. O SDK pode remover o código antes de o React montar.
export function lerRetorno(url) {
  const fragmento = new URLSearchParams(url.hash.slice(1));
  const erro = url.searchParams.get("error") || fragmento.get("error");
  return {
    comCodigo: Boolean(url.searchParams.get("code")),
    cancelado: erro === "access_denied",
    falhou: Boolean(erro || url.searchParams.has("error_code") || fragmento.has("error_code")),
  };
}

export async function concluirGoogle(auth, retorno) {
  const expirado = "Este login expirou ou já foi usado. Tente novamente na mesma aba.";
  try {
    const { error } = await auth.initialize();
    if (retorno.cancelado) return "Login com Google cancelado. Você pode tentar novamente.";
    if (retorno.falhou) return indisponivel;
    if (error?.name === "AuthRetryableFetchError" || error?.status >= 500) return falhaRede;
    // Sem verificador o SDK pode restaurar uma sessão antiga sem reportar erro.
    // Somente uma troca PKCE bem-sucedida remove o código da URL em auth-js 2.120.
    if (error || !retorno.comCodigo || new URL(window.location.href).searchParams.has("code")) return expirado;
    const { data, error: erroSessao } = await auth.getSession();
    return erroSessao || !data.session ? expirado : null;
  } catch {
    return falhaRede;
  }
}
