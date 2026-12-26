import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import LayoutAcesso from "../components/LayoutAcesso";
import Button from "../components/ui/Button";

export default function RecuperarSenha() {
  const { recuperacao } = useAuth();
  const [email, setEmail] = useState("");
  const [enviado, setEnviado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [segundos, setSegundos] = useState(0);

  useEffect(() => {
    if (!enviado) return;
    const timer = setInterval(() => {
      const tempo = recuperacao.segundosRestantes(email);
      setSegundos(tempo);
      if (!tempo) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [email, enviado, recuperacao, enviando]);

  async function solicitar(evento) {
    evento.preventDefault();
    if (enviando || (enviado && segundos)) return;
    setErro("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErro("Informe um e-mail válido.");
      return;
    }
    setEnviando(true);
    try {
      await recuperacao.solicitar(email);
      setSegundos(recuperacao.segundosRestantes(email));
      setEnviado(true);
    } catch (falha) {
      setErro(falha.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <LayoutAcesso
      destaque="Recuperação de senha"
      titulo={enviado ? "Confira seu e-mail" : "Esqueceu sua senha?"}
      descricao={enviado
        ? <span role="status">Se houver uma conta com esse e-mail, você receberá um link para redefinir sua senha.</span>
        : "Informe o e-mail da sua conta para receber um link de recuperação."}
    >
      {erro && <p role="alert" className="form-message">{erro}</p>}
      <form onSubmit={solicitar}>
        {enviado ? (
          <p className="recovery-note">
            Abra o link mais recente neste navegador e dispositivo. Se não encontrar o e-mail, confira a pasta de spam.
          </p>
        ) : (
          <>
            <label htmlFor="email-recuperacao">E-mail</label>
            <input
              id="email-recuperacao"
              type="email"
              name="email"
              autoComplete="email"
              placeholder="seu@email.com"
              maxLength={255}
              required
              readOnly={enviando}
              value={email}
              onChange={(evento) => setEmail(evento.target.value)}
            />
          </>
        )}
        <Button type="submit" loading={enviando} disabled={enviado && segundos > 0} startIcon="avancar">
          {enviando ? "Enviando..." : !enviado ? "Enviar link de recuperação"
            : segundos ? `Reenviar em ${segundos}s` : "Reenviar link"}
        </Button>
      </form>
      {enviado && (
        <button
          type="button"
          className="recovery-link"
          disabled={enviando}
          onClick={() => { setErro(""); setEnviado(false); }}
        >
          Corrigir e-mail
        </button>
      )}
      <p className="auth-switch"><Link to="/login">Voltar ao login</Link></p>
    </LayoutAcesso>
  );
}
