import api from "./api.js";
import { montarPrevia } from "../utils/importacao/selecao.js";
import { itensParaConferencia } from "../utils/importacao/decisoesVacinacao.js";
import { prepararLotes, validarResposta, consolidar, mensagemFalha } from "../utils/importacao/conferencia.js";
import { exigeLeituraOcr } from "../utils/importacao/origemOcr.js";

// A análise inicial, as alterações e as tentativas usam a mesma fotografia estruturada.
export async function conferirRascunho(rascunho, propriedade, signal, setProgresso, cliente = api) {
  if (rascunho.propriedade && rascunho.propriedade !== String(propriedade)) return null;
  const resultado = rascunho.local;
  if (resultado.itens.some(exigeLeituraOcr)) return null;
  const { lotes, falhas } = prepararLotes(itensParaConferencia(rascunho));
  const respostas = [];
  let interromper;
  for (const [i, lote] of lotes.entries()) {
    if (signal.aborted) return;
    const marcar = (motivo) => lote.forEach(item => falhas.set(item.idLocal, motivo));
    if (interromper) {
      marcar(interromper);
      continue;
    }
    const parte = lotes.length > 1 ? ` Lote ${i + 1} de ${lotes.length}.` : "";
    setProgresso("Conferindo registros da propriedade…" + parte);
    try {
      const { data } = await cliente.post(`/propriedades/${propriedade}/importacao/conferir`, { itens: lote }, { signal });
      if (signal.aborted) return;
      const resposta = validarResposta(lote, data);
      if (resposta) respostas.push(resposta);
      else marcar("Resposta incompleta. Confira novamente este grupo.");
    } catch (erro) {
      if (signal.aborted) return;
      if (erro.code === "ERR_CANCELED") return null;
      const motivo = mensagemFalha(erro);
      marcar(motivo);
      if (!erro.response || [401, 403, 404].includes(erro.response.status)) interromper = motivo;
      if ([401, 403, 404].includes(erro.response?.status)) {
        respostas.length = 0;
        for (const item of resultado.itens) if (!item.ignorado && item.tipo !== "indefinido") falhas.set(item.idLocal, motivo);
      }
    }
  }
  if (signal.aborted) return;
  const previa = consolidar(resultado, respostas, falhas);
  return montarPrevia(rascunho, { ...previa, propriedade: String(propriedade),
    lotes: lotes.length, concluidos: respostas.length, falhas: falhas.size });
}
