import { useEffect, useRef } from "react";
import { consumirDestino, googleHabilitado } from "../auth/google-oauth";
import { useAuth } from "../auth/useAuth";
import logo from "../assets/brand/google-g.png";
import Button from "./ui/Button";

export default function GoogleAuthButton({ destino, disabled, ocupado, setOcupado, mensagem }) {
  const { loginComGoogle } = useAuth();
  const tentativa = useRef(null);

  useEffect(() => {
    function restaurar() {
      tentativa.current?.abort();
      tentativa.current = null;
      consumirDestino();
      setOcupado(false);
    }
    restaurar();
    const aoVoltar = (evento) => { if (evento.persisted) restaurar(); };
    window.addEventListener("pageshow", aoVoltar);
    return () => {
      tentativa.current?.abort();
      window.removeEventListener("pageshow", aoVoltar);
    };
  }, [setOcupado]);

  if (!googleHabilitado) return null;

  async function continuar() {
    if (disabled || tentativa.current) return;
    const controle = new AbortController();
    tentativa.current = controle;
    setOcupado(true);
    mensagem("");
    const limite = AbortSignal.timeout(10000);
    limite.addEventListener("abort", () => {
      if (tentativa.current !== controle || controle.signal.aborted) return;
      controle.abort();
      tentativa.current = null;
      consumirDestino();
      setOcupado(false);
      mensagem("O login demorou demais. Confira sua conexão e tente novamente.");
    }, { once: true });
    try {
      await loginComGoogle(destino, controle.signal);
    } catch (erro) {
      if (controle.signal.aborted) return;
      tentativa.current = null;
      setOcupado(false);
      mensagem(erro.message);
    }
  }

  return (
    <>
      <div className="auth-divider" aria-hidden="true">ou</div>
      <Button className="google-auth-button" type="button" disabled={disabled} loading={ocupado} onClick={continuar}>
        {!ocupado && <img src={logo} alt="" width="20" height="20" />}
        {ocupado ? "Redirecionando…" : "Continuar com Google"}
      </Button>
    </>
  );
}
