import Button from "../components/ui/Button";
import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import PasswordInput from "../components/PasswordInput";
import Marca from "../components/Marca";
import GoogleAuthButton from "../components/GoogleAuthButton";
import { destinoInterno } from "../auth/google-oauth";
import "../styles/login.css";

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
    <main className="login-screen">
      <div className="login-hero">
        <Marca />
        <div>
          <span className="auth-kicker">Tecnologia para a pecuária</span>
          <p className="login-slogan">
            Seu rebanho. Sua gestão.<br />
            Em um só lugar.
          </p>
          <p>
            Acompanhe seu rebanho, controle seus custos e simplifique a gestão da sua propriedade.
          </p>
        </div>
      </div>

      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-card">
          <Marca />
          <span className="auth-kicker">Bem-vindo de volta</span>
          <h1 id="login-title">Acesse sua conta</h1>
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
              name="email"
              type="email"
              value={email}
              onChange={(evento) => setEmail(evento.target.value)}
              autoComplete="email"
              required
              placeholder="seu@email.com"
            />

            <div className="login-password-label">
              <label htmlFor="senha">Senha</label>
              <button type="button" disabled title="Recuperação de senha ainda indisponível">
                Esqueceu sua senha?
              </button>
            </div>
            <PasswordInput
              id="senha"
              name="senha"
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
