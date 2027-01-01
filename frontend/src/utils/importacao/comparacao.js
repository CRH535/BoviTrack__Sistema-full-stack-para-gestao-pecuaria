import { problemasOficiais } from "./apresentacao.js";
import { primeiraLinha } from "./interpretarTexto.js";

export function acaoVacinacao(item) {
  if (item.tipo !== "vacinacao" || item.ignorado) return;
  const v = item.conferencia?.vacinacao;
  if (v?.vacina.codigo === "VACINA_AMBIGUA") return "Escolher vacina";
  if (item.aplicacaoConfirmada || item.aplicacaoAConferir) return "Rever aplicação";
  if (item.podeConfirmarAplicacao) return "Confirmar aplicação";
  if (item.escolhaPendente || item.escolhaConfirmada || (v && v.vacina.codigo !== "IDENTIFICADA") ||
      v?.aplicacao === "INCERTA" || item.pendencias.some(p => p.codigo === "APLICACAO_INCERTA")) return "Revisar vacinação";
}

export function historico(item) {
  return problemasOficiais(item.conferencia).find(p => p.codigo === "POSSIVEL_DUPLICIDADE_HISTORICA");
}

export function desempate(item) {
  const p = item.previsao;
  return p?.avisos.includes("DESEMPATE_POR_ID_FUTURO") && p.determinantes?.includes(item.idLocal);
}

const locais = new Set(["POSSIVEL_DUPLICIDADE", "LINHA_REPETIDA"]);
const oficiais = new Set(["POSSIVEL_DUPLICIDADE_LOTE", "DIVERGENCIA_LOTE", "REPETICAO_TEXTUAL"]);

export function acaoComparacao(item) {
  if (item.ignorado || !["pesagem", "vacinacao"].includes(item.tipo)) return;
  if (item.avisos.some(a => locais.has(a.codigo)) || desempate(item) ||
      problemasOficiais(item.conferencia).some(a => oficiais.has(a.codigo))) return "Comparar registros";
  if (historico(item)) return "Revisar histórico";
}

function duplicidade(item) {
  return item.avisos.some(a => a.codigo === "POSSIVEL_DUPLICIDADE") ||
    problemasOficiais(item.conferencia).some(a => oficiais.has(a.codigo));
}

function produto(item) {
  const vacina = item.conferencia?.vacinacao?.vacina;
  if (!vacina) return item.campos.fabricante;
  return vacina.codigo === "IDENTIFICADA" ? vacina.id : null;
}

function pesoComparado(item) {
  const ajuste = item.conferencia?.pesagem?.avisos.find(a => a.codigo === "PESO_ARREDONDADO");
  return ajuste?.pesoKg ?? item.campos.peso_kg;
}

const compativel = (a, b) => a == null || b == null || a === b;

// A compatibilidade não é transitiva. Compare cada candidato com quem abriu
// o diálogo, inclusive quando ambos apontam para outras amostras do grupo.
export function registrosRelacionados(item, itens) {
  if (item.ignorado) return [];
  const resultado = [item];
  const determinantes = new Set(desempate(item) ? item.previsao.determinantes : []);
  const primeira = primeiraLinha(item);
  const compararEvento = item.referenciaAnimal && duplicidade(item);
  const a = item.campos;
  for (const outro of itens) {
    if (outro.ignorado || outro.tipo !== item.tipo || outro.idLocal === item.idLocal ||
        outro.referenciaAnimal !== item.referenciaAnimal) continue;
    const b = outro.campos;
    if (determinantes.has(outro.idLocal)) {
      resultado.push(outro);
      continue;
    }
    const repetida = primeira && item.origem.linha !== outro.origem.linha && item.textoOriginal === outro.textoOriginal &&
      primeiraLinha(outro) === primeira;
    if (!repetida && (!compararEvento || !duplicidade(outro))) continue;
    // Até um texto idêntico pode ter sido lido sob cabeçalhos diferentes.
    if (item.tipo === "vacinacao") {
      if (a.data_aplicacao === b.data_aplicacao && a.vacina === b.vacina &&
          compativel(produto(item), produto(outro))) resultado.push(outro);
    } else if (item.tipo === "pesagem" && a.data_pesagem === b.data_pesagem &&
        pesoComparado(item) === pesoComparado(outro) &&
        compativel(a.tipo_pesagem, b.tipo_pesagem) && compativel(a.metodo, b.metodo)) {
      resultado.push(outro);
    }
  }
  return resultado;
}
