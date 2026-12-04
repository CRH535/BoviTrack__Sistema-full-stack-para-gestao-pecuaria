import { createPortal } from "react-dom";
import marca from "../assets/brand/bovitrack-horizontal-escuro.webp?no-inline";
import "../styles/carregamento-painel.css";

export default function CarregamentoPainel({
  interno = false,
  texto = "Carregando tela…",
}) {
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
