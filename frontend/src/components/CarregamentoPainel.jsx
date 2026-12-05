import { createPortal } from "react-dom";
import { useEffect } from "react";
import marca from "../assets/brand/bovitrack-horizontal-escuro.webp?no-inline";
import "../styles/carregamento-painel.css";

export default function CarregamentoPainel({
  interno = false,
  texto = "Carregando tela…",
}) {
  useEffect(() => {
    if (interno) return undefined;
    const root = document.getElementById("root");
    const inertAnterior = root?.inert;
    const ariaHiddenAnterior = root?.getAttribute("aria-hidden");
    const overflowAnterior = document.body.style.overflow;
    const focoAnterior = document.activeElement;
    if (root) {
      root.inert = true;
      root.setAttribute("aria-hidden", "true");
    }
    document.body.style.overflow = "hidden";
    return () => {
      if (root) {
        root.inert = inertAnterior;
        if (ariaHiddenAnterior === null) root.removeAttribute("aria-hidden");
        else root.setAttribute("aria-hidden", ariaHiddenAnterior);
      }
      document.body.style.overflow = overflowAnterior;
      if (focoAnterior?.isConnected) focoAnterior.focus({ preventScroll: true });
    };
  }, [interno]);

  const indicador = (
    <div
      className={`carregamento-painel${interno ? " carregamento-painel--interno" : ""}`}
      data-carregamento-rota
    >
      <div className="carregamento-painel__conteudo">
        <span className="carregamento-painel__emblema" aria-hidden="true">
          <img src={marca} width="640" height="179" alt="" />
        </span>
        <span className="carregamento-painel__marca">BoviTrack</span>
        <p role="status">{texto}</p>
        <div className="carregamento-painel__linha" aria-hidden="true" />
      </div>
    </div>
  );
  return interno ? indicador : createPortal(indicador, document.body);
}
