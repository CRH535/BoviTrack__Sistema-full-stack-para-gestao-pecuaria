import { useEffect, useRef, useState } from "react";
import { definirSessaoAcesso } from "../services/api";
import { chaveSessaoSupabase, supabase, verificarGoogle } from "./supabase";
import { googleHabilitado, iniciarGoogle } from "./google-oauth";
import AuthContext from "./auth-context";
import { completarNome, nomeConta, nomeGooglePendente } from "./nome-conta";

export function AuthProvider({ children }) {
  const [usuario, setUsuario] = useState(null);
  const [carregando, setCarregando] = useState(Boolean(supabase));
  const [encerrandoSessao, setEncerrandoSessao] = useState(false);
  const encerrando = useRef(null);
  const [idSemNome, setIdSemNome] = useState(null);

  useEffect(() => {
    if (!idSemNome) return;
    let cancelado = false;
    // Uma tentativa por conta na sessão, fora do evento síncrono do SDK.
    const tarefa = setTimeout(() => completarNome(supabase.auth, idSemNome, () => cancelado), 0);
    return () => {
      cancelado = true;
      clearTimeout(tarefa);
    };
  }, [idSemNome]);

  useEffect(() => {
    if (!supabase) return;
    const atualizarSessao = (sessao) => {
      if (encerrando.current && sessao) return;
      if (!sessao) {
        encerrando.current = null;
        setEncerrandoSessao(false);
      }
      definirSessaoAcesso(sessao);
      const conta = sessao?.user;
      setIdSemNome(nomeGooglePendente(conta) ? conta.id : null);
      setUsuario(conta ? {
        id: conta.id,
        email: conta.email,
        nome: nomeConta(conta),
        perfil: conta.app_metadata?.bovitrack_perfil === "admin" ? "admin" : "usuario",
        created_at: conta.created_at,
      } : null);
      setCarregando(false);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_evento, sessao) => atualizarSessao(sessao),
    );
    const receberRemocaoDaSessao = (evento) => {
      if (evento.key === chaveSessaoSupabase && evento.newValue === null) atualizarSessao(null);
    };
    window.addEventListener("storage", receberRemocaoDaSessao);

    return () => {
      subscription.unsubscribe();
      window.removeEventListener("storage", receberRemocaoDaSessao);
    };
  }, []);

  async function login(email, senha) {
    if (!supabase) throw new Error("Conexão com o Supabase Auth ainda não configurada");
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password: senha,
    });
    if (error?.code === "invalid_credentials") throw new Error("Email ou senha inválidos");
    if (error?.code === "email_not_confirmed") throw new Error("Confirme seu email antes de entrar");
    if (error?.status === 429) throw new Error("Muitas tentativas. Aguarde antes de tentar novamente");
    if (error) throw new Error("Não foi possível entrar. Tente novamente.");
  }

  async function loginComGoogle(destino, signal = AbortSignal.timeout(10000)) {
    return iniciarGoogle(googleHabilitado && supabase?.auth, destino, verificarGoogle, signal);
  }

  async function logout() {
    if (encerrando.current) return;
    const operacao = Symbol();
    encerrando.current = supabase ? operacao : null;
    setEncerrandoSessao(Boolean(supabase));
    definirSessaoAcesso(null);
    setIdSemNome(null);
    setUsuario(null);
    if (!supabase) return;

    try {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
    } catch {
      // Uma falha no servidor não deve restaurar a sessão após recarregar.
      if (encerrando.current === operacao) {
        try { localStorage.removeItem(chaveSessaoSupabase); } catch { /* Armazenamento indisponível. */ }
        encerrando.current = null;
        setEncerrandoSessao(false);
      }
      console.error("Não foi possível confirmar o logout no Supabase");
    }
  }

  async function reautenticar(senha) {
    if (!usuario || !supabase) throw new Error("Entre novamente na sua conta");
    const contaId = usuario.id;
    const { data, error } = await supabase.auth.signInWithPassword({ email: usuario.email, password: senha });
    if (error) throw new Error("Não foi possível confirmar o login. Confira sua senha e tente novamente.");
    if (data.user.id !== contaId) {
      await logout();
      throw new Error("Entre novamente com a mesma conta administrativa");
    }
    definirSessaoAcesso(data.session);
  }

  async function cadastrar({ nome, email, senha }) {
    if (!supabase) throw new Error("Conexão com o Supabase Auth ainda não configurada");
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password: senha,
      options: { data: { nome }, emailRedirectTo: `${window.location.origin}/login` },
    });
    if (error?.status === 429) throw new Error("Muitas tentativas. Aguarde antes de tentar novamente");
    if (error?.code === "weak_password") throw new Error("A senha não atende aos requisitos de segurança");
    if (error) throw new Error("Não foi possível criar sua conta. Tente novamente.");
    return Boolean(data.session);
  }

  async function atualizarConta(nome, email) {
    const nomeLimpo = nome.trim();
    const emailLimpo = email.trim().toLowerCase();
    if (!nomeLimpo || nomeLimpo.length > 120 || emailLimpo.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo)) {
      throw new Error("Informe um nome e um email válidos");
    }
    const alterouEmail = emailLimpo !== usuario.email;
    const atributos = { data: { nome: nomeLimpo } };
    if (alterouEmail) atributos.email = emailLimpo;
    const { data, error } = await supabase.auth.updateUser(atributos, { emailRedirectTo: `${window.location.origin}/login` });
    if (error) throw new Error("Não foi possível atualizar sua conta. Confira o email e tente novamente.");
    return { nome: nomeLimpo, email: data.user.email, confirmarEmail: alterouEmail && data.user.email !== emailLimpo };
  }

  return (
    <AuthContext.Provider value={{
      usuario,
      autenticado: Boolean(usuario),
      carregando,
      encerrandoSessao,
      login,
      loginComGoogle,
      reautenticar,
      cadastrar,
      logout,
      atualizarConta,
    }}>
      {children}
    </AuthContext.Provider>
  );
}
