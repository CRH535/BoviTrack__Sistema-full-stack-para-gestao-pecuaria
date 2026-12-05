import { useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import IconeImagem from "../IconeImagem";
import { direcionarFormulario } from "../../hooks/useFocoFormulario";
export default function FormularioCadastro({ titulo, editando, children }) {
  const ref = useRef(null);
  const [params] = useSearchParams();
  const { key: navegacao } = useLocation();
  const solicitado = params.get("novo") === "1";
  useEffect(() => {
    if (editando || solicitado) {
      const aberto = ref.current.open;
      ref.current.open = true;
      if (solicitado && aberto) direcionarFormulario(ref.current);
    }
  }, [editando, solicitado, navegacao]);
  return (
    <details ref={ref} className="panel ui-registration" onToggle={(evento) => {
      if (evento.currentTarget.open) direcionarFormulario(evento.currentTarget);
    }}>
      <summary>
        <span>
          <IconeImagem nome="mais" />
          {editando ? "Editar registro" : titulo}
        </span>
        <span className="ui-registration-hint">
          Preencher dados <IconeImagem nome="seta" />
        </span>
      </summary>
      {children}
    </details>
  );
}
