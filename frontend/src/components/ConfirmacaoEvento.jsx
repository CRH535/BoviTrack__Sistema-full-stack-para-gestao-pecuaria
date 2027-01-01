import { useEffect, useId } from "react";
import Button from "./ui/Button";
import useDialogoImportacao from "./animais/useDialogoImportacao";
import { linhasEvento } from "../utils/confirmacaoEvento";
import "./confirmacao-evento.css";

function Comparacao({ aviso, existente, indice }) {
  const atual = linhasEvento(aviso.tipo, aviso.atual);
  return (
    <table>
      <caption>{aviso.existentes.length > 1 ? `Comparação ${indice + 1} de ${aviso.existentes.length}` : "Comparação dos registros"}</caption>
      <thead><tr><th scope="col">Campo</th><th scope="col">Importado</th><th scope="col">Seu registro</th></tr></thead>
      <tbody>
        {linhasEvento(aviso.tipo, existente).map(([campo, valor], i) => (
          <tr key={campo} className={valor !== atual[i][1] ? "evento-diferente" : undefined}>
            <th scope="row">{campo}</th><td>{valor}</td><td>{atual[i][1]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function ConfirmacaoEvento({ aviso, enviando, encerrada, repetir, erro, cancelar, confirmar }) {
  const ref = useDialogoImportacao();
  useEffect(() => {
    if (erro) ref.current?.querySelector("[data-foco]")?.focus({ preventScroll: true });
  }, [erro, ref]);
  const titulo = useId();
  const descricao = useId();
  const nome = aviso.tipo === "pesagem" ? "pesagem" : "vacinação";
  return (
    <dialog ref={ref} className="evento-manual" aria-labelledby={titulo} aria-describedby={descricao}
      onCancel={e => { e.preventDefault(); cancelar(); }}>
      <div className="evento-conteudo">
        <span className="eyebrow">Confira antes de registrar</span>
        <h2 id={titulo}>Esta {nome} pode já ter sido registrada.</h2>
        <p className="evento-animal">{aviso.animal.nome} · {aviso.animal.brinco ? `Brinco ${aviso.animal.brinco}` : "Sem brinco"}</p>
        {aviso.produto && <p>{[aviso.produto.nome, aviso.produto.fabricante].filter(Boolean).join(" · ")}</p>}
        <p id={descricao}>Só confirme se houve outra {nome} no mesmo dia.
          {aviso.operacao === "desmama" && " Ao confirmar, você também conclui a desmama e registra o peso."}
          {aviso.operacao === "editar" && " Você está alterando um registro existente."}</p>
        {aviso.existentes.map((existente, i) => (
          <Comparacao key={i} aviso={aviso} existente={existente} indice={i} />
        ))}
        {aviso.existentes.some(e => e.divergencias?.includes("observacao")) &&
          <p>As observações das aplicações são diferentes.</p>}
      </div>
      <footer>
        {erro && <p role="alert">{erro}</p>}
        <Button className="button-secondary" data-foco="" type="button" disabled={enviando} onClick={cancelar}>Voltar e revisar</Button>
        {!encerrada && <Button type="button" loading={enviando} onClick={confirmar}>
          {enviando ? "Registrando…" : repetir ? "Tentar novamente" : `Registrar outra ${nome}`}
        </Button>}
      </footer>
    </dialog>
  );
}
