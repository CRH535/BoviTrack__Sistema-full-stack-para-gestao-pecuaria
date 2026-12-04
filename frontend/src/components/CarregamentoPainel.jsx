import { createPortal } from "react-dom";
import marca from "../assets/brand/bovitrack-horizontal-escuro.webp?no-inline";
import "../styles/carregamento-painel.css";

export default function CarregamentoPainel({ ativo }) {
  return createPortal(
    <div
      className={`carregamento-painel${ativo ? " carregamento-painel--ativo" : ""}`}
      aria-hidden={!ativo}
    >
      <div className="carregamento-painel__conteudo">
        <span className="carregamento-painel__emblema" aria-hidden="true">
          <img src={marca} width="640" height="179" alt="" />
        </span>
        <span className="carregamento-painel__marca">BoviTrack</span>
        <p role="status">Carregando seu painel…</p>
        <div className="carregamento-painel__linha" aria-hidden="true" />
      </div>
    </div>,
    document.body,
  );
}
