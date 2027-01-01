import { formatarDataSemFuso } from "./datas.js";
import { METODOS, TIPOS } from "./opcoesPesagem.js";

const rotulos = Object.fromEntries([...TIPOS, ...METODOS]);

const transitorios = new Set([408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

export function resultadoIndeterminado(erro) {
  if (erro.code === "ERR_CANCELED") return false;
  if (!erro.response) return true;
  return transitorios.has(erro.response.status);
}

export function obterConflito(erro) {
  const { status, data } = erro.response ?? {};
  if (status !== 409 || data?.codigo !== "EVENTO_IMPORTADO_SEMELHANTE" ||
      !data.animal || !Array.isArray(data.existentes) || !data.existentes.length ||
      typeof data.confirmacao !== "string" || !data.confirmacao) return null;
  const completo = item => formatarDataSemFuso(item?.data, null) &&
    (data.tipo === "pesagem" ? Number.isFinite(item.peso)
      : data.tipo === "vacinacao" && data.produto?.nome);
  return completo(data.atual) && data.existentes.every(completo) ? data : null;
}

export function linhasEvento(tipo, registro) {
  const campos = [["Data", formatarDataSemFuso(registro.data)]];
  if (tipo === "vacinacao") {
    campos.push(["Próxima dose", formatarDataSemFuso(registro.proximaDose, "Não informada")]);
  } else {
    const peso = registro.peso.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    campos.push(["Peso", peso + " kg"], ["Tipo", rotulos[registro.tipo] || "Não informado"],
      ["Método", rotulos[registro.metodo] || "Não informado"]);
  }
  return campos;
}
