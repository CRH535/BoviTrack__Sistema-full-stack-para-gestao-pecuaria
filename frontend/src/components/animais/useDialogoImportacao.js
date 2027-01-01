import { useLayoutEffect, useRef } from "react";

export default function useDialogoImportacao() {
  const dialogo = useRef(null);
  useLayoutEffect(() => {
    const janela = dialogo.current;
    const anterior = document.body.style.overflow;
    janela.showModal();
    document.body.style.overflow = "hidden";
    const inicial = janela.querySelector("[data-foco], input");
    inicial?.focus({ preventScroll: true });
    // Em telas baixas, os avisos podem empurrar o primeiro campo para trás do rodapé.
    const corpo = inicial?.closest(".editor-corpo");
    if (corpo && inicial.getBoundingClientRect().bottom > corpo.getBoundingClientRect().bottom) {
      inicial.scrollIntoView({ block: "center", behavior: "instant" });
    }
    return () => {
      janela.close();
      document.body.style.overflow = anterior;
    };
  }, []);
  return dialogo;
}
