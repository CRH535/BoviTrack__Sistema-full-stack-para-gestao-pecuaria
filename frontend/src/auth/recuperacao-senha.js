import { createClient, isAuthSessionMissingError } from "@supabase/supabase-js";

export const rotaRedefinicao = "/redefinir-senha";
const indisponivel = "Não foi possível enviar o link. Confira sua conexão e tente novamente.";
const intervalo = 60_000;

// O cliente principal processa URLs automaticamente. Retire o código antes de
// inicializá-lo para que a recuperação nunca substitua a sessão do painel.
export function capturarCodigo(url, historico) {
  if (url.pathname.toLowerCase().replace(/\/+$/, "") !== rotaRedefinicao) return null;
  historico.replaceState(historico.state, "", rotaRedefinicao);
  const codigos = url.searchParams.getAll("code");
  if (codigos.length !== 1 || url.hash || url.searchParams.has("error") ||
      url.searchParams.has("error_code")) return null;
  return codigos[0] || null;
}

export function criarRecuperacao(url, chave, codigo) {
  let cliente;
  let solicitando = false;
  let ultimoEmail;
  let proximoEnvio = 0;
  const memoria = new Map();
  const chaveLocal = url && `bovitrack-recuperacao-${new URL(url).host}`;
  const verificador = `${chaveLocal}-code-verifier`;

  function obterAuth() {
    if (!url || !chave || !globalThis.crypto?.subtle) throw new Error(indisponivel);
    if (!cliente) {
      // Somente o verificador PKCE do último envio aceito atravessa a navegação.
      // A sessão desse cliente não vai para localStorage, AuthContext ou Axios.
      cliente = createClient(url, chave, {
        global: {
          fetch: (recurso, opcoes) => fetch(recurso, {
            ...opcoes, signal: AbortSignal.timeout(15000), referrerPolicy: "no-referrer",
          }),
        },
        auth: {
          storageKey: chaveLocal,
          storage: {
            getItem: (nome) => memoria.get(nome) ?? null,
            setItem: (nome, valor) => memoria.set(nome, valor),
            removeItem: (nome) => memoria.delete(nome),
          },
          persistSession: true,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          flowType: "pkce",
        },
      });
    }
    return cliente.auth;
  }

  function segundosRestantes(email) {
    if (email.trim().toLowerCase() !== ultimoEmail) return 0;
    return Math.max(0, Math.ceil((proximoEnvio - Date.now()) / 1000));
  }

  async function solicitar(email) {
    const destino = email.trim().toLowerCase();
    if (solicitando || segundosRestantes(destino)) return;
    solicitando = true;
    try {
      const auth = obterAuth();
      const { error } = await auth.resetPasswordForEmail(destino, {
        redirectTo: window.location.origin + rotaRedefinicao,
      });
      if (!error) {
        const valor = memoria.get(verificador);
        if (!valor) throw new Error(indisponivel);
        localStorage.setItem(verificador, valor);
      } else if (error.status !== 429 && !["user_not_found", "email_not_confirmed"].includes(error.code)) {
        throw new Error(indisponivel);
      }
      ultimoEmail = destino;
      proximoEnvio = Date.now() + intervalo;
    } catch {
      throw new Error(indisponivel);
    } finally {
      solicitando = false;
    }
  }

  async function encerrar() {
    try {
      const { error } = await cliente.auth.signOut({ scope: "local" });
      return !error;
    } catch {
      return false;
    } finally {
      memoria.clear();
    }
  }

  function descartarCodigo() {
    codigo = null;
  }

  async function abrir() {
    const recebido = codigo;
    codigo = null;
    if (!recebido) return null;
    try {
      const valor = localStorage.getItem(verificador);
      if (!valor) return null;
      const auth = obterAuth();
      memoria.set(verificador, valor);
      const { data, error } = await auth.exchangeCodeForSession(recebido);
      if (error || !data.session) return null;
      if (localStorage.getItem(verificador) === valor) localStorage.removeItem(verificador);
      if (data.redirectType !== "recovery" || !data.user?.id) {
        await encerrar();
        return null;
      }

      const conta = data.user.id;
      const limite = Math.min(Date.now() + 600_000, data.session.expires_at * 1000);
      let encerramento;
      let salvando = false;
      const fechar = () => encerramento ??= encerrar();
      async function salvar(senha) {
        if (salvando) return;
        if (encerramento || !(Date.now() < limite)) return { expirada: true };
        salvando = true;
        try {
          const { data: alteracao, error: erro } = await auth.updateUser({ password: senha });
          if (erro?.code === "weak_password") return { erro: "Escolha uma senha mais forte." };
          if (erro?.code === "same_password") return { erro: "Escolha uma senha diferente da anterior." };
          if (isAuthSessionMissingError(erro) || erro?.status === 401 || erro?.status === 403) {
            return { expirada: true };
          }
          if (erro || alteracao.user?.id !== conta) throw new Error();
          return { sucesso: true, encerrada: await fechar() };
        } catch {
          return { erro: "Não foi possível confirmar a alteração. Tente novamente." };
        } finally {
          salvando = false;
        }
      }
      return { limite, salvar, fechar };
    } catch {
      memoria.clear();
      return null;
    }
  }

  return { solicitar, segundosRestantes, abrir, descartarCodigo };
}
