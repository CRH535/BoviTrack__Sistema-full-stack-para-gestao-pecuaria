import { prepararIdentidades } from "./identidade.js";

export function temAlteracoes(rascunho) {
  return Boolean(rascunho && (rascunho.edicoes.size || rascunho.ignorados.size ||
    rascunho.decisoes.size || rascunho.leituras.size || rascunho.escolhas.size || rascunho.aplicacoes.size));
}

// A fotografia não muda quando uma alteração tira itens de Revisar ou Ignorados.
export function alvosDoFiltro(itens) {
  const incluir = [];
  const ignorar = [];
  for (const item of itens) (item.ignorado ? incluir : ignorar).push(item.idLocal);
  return { incluir, ignorar };
}

export function montarPrevia(rascunho, resultado, desatualizada = false) {
  let conferiveis = 0;
  const itens = resultado.itens.map(original => {
    if (!original.ignorado && original.tipo !== "indefinido") conferiveis++;
    return { ...original, aguardandoConferencia: !original.ignorado && desatualizada };
  });
  const ignorados = rascunho.ignorados.size;
  const resumo = { ...resultado.resumo, ignorados, incluidos: itens.length - ignorados, conferiveis };
  return prepararIdentidades({ ...resultado, itens, resumo, rascunho, desatualizada });
}
