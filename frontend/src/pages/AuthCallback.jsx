import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { concluirGoogle, consumirDestino, rotaCallback } from "../auth/google-oauth";
import { retornoGoogle, supabase } from "../auth/supabase";
import { useAuth } from "../auth/useAuth";
import CarregamentoPainel from "../components/CarregamentoPainel";

export default function AuthCallback() {
  const { autenticado, carregando, logout } = useAuth();
  const [resultado, setResultado] = useState(null);

  useEffect(() => {
    let ativo = true;
    let esgotado = false;
    const limite = setTimeout(() => {
      esgotado = true;
      consumirDestino();
      setResultado({ erro: "O login demorou demais. Confira sua conexão e tente novamente." });
    }, 20000);
    concluirGoogle(supabase?.auth, retornoGoogle).then((erro) => {
      if (!ativo) return;
      window.history.replaceState(window.history.state, "", rotaCallback);
      if (esgotado) return;
      const destino = consumirDestino();
      if (erro) clearTimeout(limite);
      setResultado({ erro, destino });
    });
    return () => {
      ativo = false;
      clearTimeout(limite);
    };
  }, []);

  if (resultado?.erro) {
    return (
      <main className="auth-panel">
        <section className="login-card">
          <h1>Login com Google</h1>
          <p role="alert" className="form-message">{resultado.erro}</p>
          <div className="auth-switch auth-recovery">
            {autenticado ? (
              <>
                <Link to="/" replace>Continuar com a sessão atual</Link>
                <button type="button" onClick={async () => {
                  await logout();
                  window.location.replace("/login");
                }}>Sair e tentar novamente</button>
              </>
            ) : <a href="/login">Voltar ao login</a>}
          </div>
        </section>
      </main>
    );
  }
  if (resultado && !carregando && autenticado) return <Navigate to={resultado.destino} replace />;
  return <CarregamentoPainel texto="Concluindo login com Google…" />;
}
