import Button from "../components/ui/Button";
import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import PasswordInput from "../components/PasswordInput";
import Marca from "../components/Marca";
import GoogleAuthButton from "../components/GoogleAuthButton";
import { destinoInterno } from "../auth/google-oauth";

function Login() {
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mensagem, setMensagem] = useState(location.state?.mensagem || "");
  const [mensagemSucesso, setMensagemSucesso] = useState(
    Boolean(location.state?.mensagem),
  );
  const [enviando, setEnviando] = useState(false);
  const { autenticado, carregando, login } = useAuth();
  const origem = location.state?.from;
  const destinoLogin = destinoInterno(origem);
  const [googleOcupado, setGoogleOcupado] = useState(false);

  if (!carregando && autenticado && !enviando) {
    return <Navigate to={destinoLogin} replace />;
  }

  async function entrar(evento) {
    evento.preventDefault();
    if (carregando || enviando || googleOcupado) return;
    setMensagem("");
    setMensagemSucesso(false);
    setEnviando(true);

    try {
      await login(email, senha);
    } catch (erro) {
      setMensagem(erro.message || "Erro ao realizar login");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="login-page">
      <section className="auth-visual" aria-hidden="true">
        <div className="auth-visual-content">
          <Marca className="auth-brand" />
          <div>
            <span className="auth-kicker">Gestão pecuária simples</span>
            <h1>Gerencie melhor a sua produção.</h1>
            <p>
              Animais, lotes, vacinações e despesas organizados em um só lugar.
            </p>
          </div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="login-card">
          <Marca className="auth-mobile-brand" />
          <span className="auth-kicker">Bem-vindo de volta</span>
          <h1>Acesse sua conta</h1>
          <p>Entre para acompanhar seu rebanho e sua propriedade.</p>

          {mensagem && (
            <p
              role={mensagemSucesso ? "status" : "alert"}
              className={`form-message${mensagemSucesso ? " success-message" : ""}`}
            >
              {mensagem}
            </p>
          )}

          <form onSubmit={entrar}>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(evento) => setEmail(evento.target.value)}
              autoComplete="email"
              required
              placeholder="seu@email.com"
            />

            <label htmlFor="senha">Senha</label>
            <PasswordInput
              id="senha"
              value={senha}
              onChange={(evento) => setSenha(evento.target.value)}
              autoComplete="current-password"
              required
              placeholder="Digite sua senha"
            />

            <Button startIcon="entrar" loading={carregando || enviando}
              type="submit"
              disabled={carregando || enviando || googleOcupado}
            >
              {carregando
                ? "Verificando sessão..."
                : enviando
                  ? "Entrando..."
                  : "Entrar"}
            </Button>
          </form>

          <GoogleAuthButton
            destino={destinoLogin}
            disabled={carregando || enviando}
            ocupado={googleOcupado}
            setOcupado={setGoogleOcupado}
            mensagem={(texto) => { setMensagemSucesso(false); setMensagem(texto); }}
          />
          <p className="auth-switch">
            Ainda não tem uma conta? <Link to="/cadastro" state={{ from: origem }}>Criar conta</Link>
          </p>
        </div>
      </section>
    </main>
  );
}

export default Login;
