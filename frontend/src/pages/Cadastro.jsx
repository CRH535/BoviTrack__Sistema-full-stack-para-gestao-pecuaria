import Button from "../components/ui/Button";
import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import GoogleAuthButton from "../components/GoogleAuthButton";
import { useAuth } from "../auth/useAuth";
import PasswordInput from "../components/PasswordInput";
import Marca from "../components/Marca";

function Cadastro() {
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");
  const [mensagem, setMensagem] = useState("");
  const [enviando, setEnviando] = useState(false);
  const { autenticado, carregando, cadastrar } = useAuth();
  const navigate = useNavigate();
  const origem = useLocation().state?.from;
  const [googleOcupado, setGoogleOcupado] = useState(false);

  if (!carregando && autenticado) {
    return <Navigate to="/" replace />;
  }

  async function criarConta(evento) {
    evento.preventDefault();
    if (enviando || carregando || googleOcupado) return;
    setMensagem("");

    const nomeLimpo = nome.trim();
    const emailLimpo = email.trim();

    if (!nomeLimpo || !emailLimpo || !senha || !confirmarSenha) {
      setMensagem("Preencha todos os campos.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo)) {
      setMensagem("Informe um email válido.");
      return;
    }

    if (senha.length < 8) {
      setMensagem("A senha deve possuir pelo menos 8 caracteres.");
      return;
    }

    if (senha !== confirmarSenha) {
      setMensagem("As senhas não coincidem.");
      return;
    }

    setEnviando(true);

    try {
      const entrou = await cadastrar({
        nome: nomeLimpo,
        email: emailLimpo,
        senha,
      });

      if (entrou) navigate("/", { replace: true });
      else navigate("/login", { replace: true, state: { mensagem: "Confira seu email para confirmar o cadastro." } });
    } catch (erro) {
      setMensagem(
        erro.message ||
          "Não foi possível criar sua conta. Tente novamente.",
      );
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
            <span className="auth-kicker">Comece hoje</span>
            <h1>Organize seu rebanho. Simplifique sua gestão.</h1>
            <p>
              Acompanhe animais, lotes, vacinações e despesas com mais clareza.
            </p>
          </div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="login-card register-card">
          <Marca className="auth-mobile-brand" />
          <span className="auth-kicker">Novo no BoviTrack?</span>
          <h1>Crie sua conta</h1>
          <p>
            Crie sua conta e mantenha as informações da sua propriedade
            organizadas.
          </p>

          {mensagem && (
            <p className="form-message" role="alert">
              {mensagem}
            </p>
          )}

          <form onSubmit={criarConta}>
            <label htmlFor="cadastro-nome">Nome</label>
            <input
              id="cadastro-nome"
              type="text"
              value={nome}
              onChange={(evento) => setNome(evento.target.value)}
              autoComplete="name"
              maxLength="120"
              required
            />

            <label htmlFor="cadastro-email">Email</label>
            <input
              id="cadastro-email"
              type="email"
              value={email}
              onChange={(evento) => setEmail(evento.target.value)}
              autoComplete="email"
              maxLength="255"
              required
            />

            <label htmlFor="cadastro-senha">Senha</label>
            <PasswordInput
              id="cadastro-senha"
              value={senha}
              onChange={(evento) => setSenha(evento.target.value)}
              autoComplete="new-password"
              minLength="8"
              required
            />

            <label htmlFor="cadastro-confirmar-senha">Confirmar senha</label>
            <PasswordInput
              id="cadastro-confirmar-senha"
              rotulo="confirmar senha"
              value={confirmarSenha}
              onChange={(evento) => setConfirmarSenha(evento.target.value)}
              autoComplete="new-password"
              minLength="8"
              required
            />

            <Button startIcon="mais" loading={enviando || carregando} type="submit" disabled={enviando || carregando || googleOcupado}>
              {carregando
                ? "Verificando sessão..."
                : enviando
                  ? "Criando conta..."
                  : "Criar conta"}
            </Button>
          </form>

          <GoogleAuthButton
            destino={origem}
            disabled={carregando || enviando}
            ocupado={googleOcupado}
            setOcupado={setGoogleOcupado}
            mensagem={setMensagem}
          />
          <p className="auth-switch">
            Já possui uma conta? <Link to="/login" state={{ from: origem }}>Entrar</Link>
          </p>
        </div>
      </section>
    </main>
  );
}

export default Cadastro;
