import { useEffect, useRef, useState } from "react";
import { obterConflito, resultadoIndeterminado } from "../utils/confirmacaoEvento";
import { sessaoDaTentativa } from "../services/api";

// Mantém a tentativa original em memória até a decisão. Não há reenvio automático.
export default function useConfirmacaoEvento(atualizarHistorico) {
  const [dialogo, definir] = useState(null);
  const ativo = useRef(null);

  useEffect(() => () => {
    ativo.current?.resolver?.(false);
    ativo.current = null;
  }, []);

  async function enviar(evento, gravar) {
    if (ativo.current) return false;
    const tentativa = { foco: evento.nativeEvent.submitter || document.activeElement, gravar, sessao: sessaoDaTentativa() };
    ativo.current = tentativa;
    try {
      await gravar();
      return ativo.current === tentativa;
    } catch (erro) {
      const aviso = obterConflito(erro);
      if (!aviso) throw erro;
      if (ativo.current !== tentativa) return false;
      tentativa.aviso = aviso;
      return await new Promise(resolver => {
        tentativa.resolver = resolver;
        definir({ aviso });
      });
    } finally {
      if (ativo.current === tentativa) ativo.current = null;
    }
  }

  function cancelar() {
    const t = ativo.current;
    if (!t || t.enviando) return;
    definir(null);
    t.resolver(false);
    requestAnimationFrame(() => t.foco?.isConnected && t.foco.focus({ preventScroll: true }));
  }

  async function confirmar() {
    const t = ativo.current;
    if (!t || t.enviando || t.encerrada) return;
    function encerrar(erro) {
      t.encerrada = true;
      definir({ aviso: t.aviso, encerrada: true, erro });
    }
    const sessaoAlterada = "A sessão mudou. Consulte o histórico antes de iniciar outra tentativa.";
    if (t.sessao !== sessaoDaTentativa()) return encerrar(sessaoAlterada);
    t.enviando = true;
    definir({ aviso: t.aviso, enviando: true });
    try {
      await t.gravar({ headers: { "X-Confirmacao-Evento": t.aviso.confirmacao } });
      if (ativo.current !== t) return;
      definir(null);
      t.resolver(true);
    } catch (erro) {
      if (ativo.current !== t) return;
      t.enviando = false;
      if (t.sessao !== sessaoDaTentativa() || erro.code === "ERR_CANCELED") return encerrar(sessaoAlterada);
      const novo = obterConflito(erro);
      if (novo) {
        t.aviso = novo;
        definir({ aviso: novo, erro: "Os registros mudaram. Confira novamente." });
        return;
      }
      if (resultadoIndeterminado(erro)) {
        definir({ aviso: t.aviso, repetir: true,
          erro: "Não foi possível verificar se o registro foi salvo. Tente novamente com a mesma confirmação ou consulte o histórico." });
        return;
      }
      if (erro.response.data?.codigo === "CONFIRMACAO_EVENTO_UTILIZADA") {
        encerrar("Esta confirmação já foi utilizada. Consulte o histórico antes de iniciar outra tentativa.");
        try {
          await atualizarHistorico();
        } catch {
          if (ativo.current === t) encerrar("Confirmação já utilizada. Não foi possível atualizar o histórico. Consulte-o antes de tentar novamente.");
        }
        return;
      }
      encerrar(erro.response.data?.mensagem || "Não foi possível confirmar. Revise os dados.");
    }
  }

  return { enviar, dialogo: dialogo && { ...dialogo, cancelar, confirmar } };
}
