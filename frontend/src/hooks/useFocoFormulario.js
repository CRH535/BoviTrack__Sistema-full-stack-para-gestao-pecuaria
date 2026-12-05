import { useCallback, useEffect, useRef, useState } from "react";

export function direcionarFormulario(elemento) {
  if (!elemento) return;
  const cadastro = elemento.closest("details");
  if (cadastro) cadastro.open = true;
  const campo = [...elemento.querySelectorAll(
    'input:not([type="hidden"]):not(:disabled):not([readonly]), select:not(:disabled), textarea:not(:disabled):not([readonly])',
  )].find((item) => item.getClientRects().length > 0);
  campo?.focus({ preventScroll: true });
  (cadastro || elemento).scrollIntoView({
    block: "start",
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

export default function useFocoFormulario() {
  const ref = useRef(null);
  const [solicitacao, setSolicitacao] = useState(0);
  const focar = useCallback(() => setSolicitacao((atual) => atual + 1), []);

  // Executa somente após um pedido explícito, com os campos já renderizados.
  useEffect(() => {
    if (solicitacao > 0) direcionarFormulario(ref.current);
  }, [solicitacao]);

  return [ref, focar];
}
