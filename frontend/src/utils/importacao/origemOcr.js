const codigo = "BRINCO_INCERTO";

export function marcarBrincoOcr(item) {
  if (item.tipo === "indefinido" || item.pendencias.some(p => p.codigo === codigo)) return item;
  return { ...item, pendencias: [...item.pendencias, { codigo, campo: "numero_brinco",
    mensagem: "Compare o brinco com a imagem original e confirme a leitura desta linha." }], situacao: "revisar" };
}

export function marcarOrigemOcr(resultado) {
  const itens = resultado.itens.map(item => marcarBrincoOcr({
    ...item, origem: { ...item.origem, ocr: true },
  }));
  return { ...resultado, itens, resumo: {
    ...resultado.resumo, comPendencias: itens.filter(item => item.pendencias.length > 0).length,
  } };
}

export function exigeLeituraOcr(item) {
  return item.origem?.ocr === true && !item.ignorado && item.tipo !== "indefinido" && !item.leituraConfirmada;
}
