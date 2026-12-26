import Marca from "./Marca";
import "../styles/login.css";

export default function LayoutAcesso({
  cadastro = false,
  destaque = cadastro ? "Novo no BoviTrack?" : "Bem-vindo de volta",
  titulo = cadastro ? "Crie sua conta" : "Acesse sua conta",
  descricao = cadastro
    ? "Organize seu rebanho e acompanhe sua propriedade."
    : "Entre para acompanhar seu rebanho e sua propriedade.",
  children,
}) {
  const tituloId = cadastro ? "cadastro-title" : "login-title";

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

      <section className="login-panel" aria-labelledby={tituloId}>
        <div className={cadastro ? "login-card register-card" : "login-card"}>
          <Marca />
          <span className="auth-kicker">{destaque}</span>
          <h1 id={tituloId}>{titulo}</h1>
          <p>{descricao}</p>
          {children}
        </div>
      </section>
    </main>
  );
}
