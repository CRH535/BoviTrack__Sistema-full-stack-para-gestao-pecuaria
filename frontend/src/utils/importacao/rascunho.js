import { camposPorRegistro } from "./conferencia.js";
import { montarPrevia } from "./selecao.js";
import { leituraLiteral } from "./identidade.js";
import { distinguivel } from "./decisoesVacinacao.js";
import { interpretarCampo, completarItem, recalcularRelacoes } from "./interpretarTexto.js";
import { marcarBrincoOcr } from "./origemOcr.js";

export function criarRascunho(original, propriedade) {
  return { original, local: original, edicoes: new Map(), ignorados: new Set(), divergencias: new Set(),
    sessao: Symbol(), propriedade: propriedade == null ? null : String(propriedade),
    evidencias: new Map(), leituras: new Map(), decisoes: new Map(), escolhas: new Map(), aplicacoes: new Map() };
}

const invalidos = new Set(["PESO_INVALIDO", "PESO_AMBIGUO", "DATA_INVALIDA", "SEXO_INVALIDO"]);
const limites = { numero_brinco: 50, nome: 100, especie: 50, raca: 50, vacina: 100, fabricante: 100 };
const codigosArquivo = new Set(["FORMULA_NAO_AVALIADA", "ERRO_CELULA", "IDENTIFICADOR_NUMERICO_INCERTO",
  "DATA_PLANILHA_AMBIGUA", "MESCLAGEM_CELULA"]);
const reavaliar = new Set([...invalidos, "BRINCO_INCERTO", "CAMPO_AUSENTE", "CAMPO_REPETIDO"]);
const reavaliavel = pendencia => reavaliar.has(pendencia.codigo) || codigosArquivo.has(pendencia.codigo);

function valorInvalido(item, campo) {
  if (!item.pendencias.some(p => p.campo === campo && invalidos.has(p.codigo))) return "";
  const parte = item.camposOriginais.find(p => p.campo === campo ||
    (campo === "peso_kg" && p.campo === "peso") ||
    (["data_pesagem", "data_aplicacao"].includes(campo) && p.campo === "data"));
  return parte?.valor.trim() ?? "";
}

export function valoresEdicao(item) {
  const valores = {};
  for (const campo of ["numero_brinco", ...camposPorRegistro[item.tipo]]) {
    const valor = item.campos[campo];
    valores[campo] = valor == null ? valorInvalido(item, campo) :
      typeof valor === "number" ? String(valor).replace(".", ",") : valor;
  }
  return valores;
}

// O formulário só fornece os campos da modalidade. Nunca aceitar IDs ou metadados.
export function validarEdicao(item, valores) {
  const iniciais = valoresEdicao(item);
  const mudancas = {};
  const erros = {};
  for (const campo of Object.keys(iniciais)) {
    if (!Object.hasOwn(valores, campo)) continue;
    const entrada = valores[campo].trim();
    if (entrada === iniciais[campo]) continue;
    // Validar depois de colar para não recortar silenciosamente um brinco ou nome.
    const limite = campo === "observacao" ? (item.tipo === "pesagem" ? 500 : 255) : limites[campo];
    if (limite && entrada.length > limite) {
      erros[campo] = "Informe no máximo " + limite + " caracteres.";
      continue;
    }
    const temporario = { campos: {}, pendencias: [] };
    interpretarCampo(temporario, campo, entrada);
    const erro = temporario.pendencias.find(p => invalidos.has(p.codigo));
    if (erro) erros[campo] = erro.mensagem;
    else if (temporario.campos[campo] !== item.campos[campo] || (iniciais[campo] && !entrada)) {
      mudancas[campo] = temporario.campos[campo] ?? null;
    }
  }
  return { mudancas, erros };
}

function reconstruir(rascunho, edicoes, ignorados = rascunho.ignorados, leituras = new Map(rascunho.leituras)) {
  const { original } = rascunho;
  const decisoes = new Map(rascunho.decisoes);
  const escolhas = new Map(rascunho.escolhas);
  const aplicacoes = new Map(rascunho.aplicacoes);
  const alteradosPorBrinco = new Set();
  const itens = original.itens.map((base, indice) => {
    const alterados = edicoes.get(base.idLocal);
    // Todos os avisos atuais vêm de relacionar. Conflitos também são derivados do conjunto.
    let item = { ...base, editado: !!alterados, ignorado: ignorados.has(base.idLocal), avisos: [],
      pendencias: base.pendencias.filter(p => p.codigo !== "CADASTRO_CONFLITANTE" &&
        !(alterados && reavaliavel(p) && Object.hasOwn(alterados,
          base.tipo === "pesagem" && p.campo === "peso" ? "peso_kg" : p.campo))) };
    if (alterados) {
      item.campos = { ...base.campos };
      for (const [campo, valor] of Object.entries(alterados)) {
        delete item.campos[campo];
        if (valor !== null) interpretarCampo(item, campo, String(valor));
      }
      completarItem(item);
    }
    if (item.origem.ocr) item = marcarBrincoOcr(item);
    const anterior = rascunho.local.itens[indice];
    const mudouBrinco = item.referenciaAnimal !== anterior.referenciaAnimal;
    const mudouLinhaOcr = item.origem.ocr && alterados !== rascunho.edicoes.get(item.idLocal);
    if (mudouBrinco || mudouLinhaOcr || item.ignorado) leituras.delete(item.idLocal);
    if (leituras.get(item.idLocal) === item.referenciaAnimal && leituraLiteral(item)) {
      item.leituraConfirmada = true;
      item.pendencias = item.pendencias.filter(p => p.codigo !== "BRINCO_INCERTO");
    }
    const mudouLeitura = !!item.leituraConfirmada !== !!anterior.leituraConfirmada;
    if (mudouBrinco || mudouLeitura || item.ignorado) decisoes.delete(item.idLocal);
    if (item.tipo === "vacinacao") {
      const id = item.idLocal;
      const produtoMudou = ["vacina", "fabricante"].some(c => item.campos[c] !== anterior.campos[c]);
      if (produtoMudou) escolhas.delete(id);
      else if (item.ignorado && escolhas.has(id)) escolhas.set(id, { ...escolhas.get(id), invalidada: true });
      if (mudouBrinco || mudouLeitura || item.ignorado || produtoMudou ||
          item.campos.data_aplicacao !== anterior.campos.data_aplicacao) aplicacoes.delete(id);
    }
    if (item.tipo === "animal" && (mudouLeitura || !!anterior.ignorado !== item.ignorado ||
        alterados !== rascunho.edicoes.get(item.idLocal))) {
      alteradosPorBrinco.add(anterior.referenciaAnimal);
      alteradosPorBrinco.add(item.referenciaAnimal);
    }
    return item;
  });
  for (const [id, decisao] of decisoes) if (alteradosPorBrinco.has(decisao.brinco)) decisoes.delete(id);
  for (const [id, aplicacao] of aplicacoes) if (alteradosPorBrinco.has(aplicacao.brinco)) aplicacoes.delete(id);
  const local = edicoes.size || ignorados.size || leituras.size ? recalcularRelacoes(original, itens) : original;
  return { ...rascunho, edicoes, ignorados, leituras, decisoes, escolhas, aplicacoes, local };
}

export function decidirLeitura(rascunho, idLocal, confirmar) {
  const item = rascunho.local.itens.find(i => i.idLocal === idLocal);
  if (!item || (confirmar ? !leituraLiteral(item) : !item.leituraConfirmada)) return rascunho;
  const leituras = new Map(rascunho.leituras);
  if (confirmar) leituras.set(idLocal, item.referenciaAnimal);
  else leituras.delete(idLocal);
  return reconstruir(rascunho, rascunho.edicoes, rascunho.ignorados, leituras);
}

export function selecionar(rascunho, ids, incluir) {
  const alvos = new Set(ids);
  const ignorados = new Set(rascunho.ignorados);
  for (const { idLocal } of rascunho.local.itens) {
    if (!alvos.has(idLocal)) continue;
    if (incluir) ignorados.delete(idLocal);
    else ignorados.add(idLocal);
  }
  if (ignorados.size === rascunho.ignorados.size) return rascunho;
  return reconstruir(rascunho, rascunho.edicoes, ignorados);
}

export function aplicarEdicao(rascunho, idLocal, valores) {
  const item = rascunho.local.itens.find(i => i.idLocal === idLocal);
  if (!item || item.ignorado || item.tipo === "indefinido") return { rascunho, erros: {} };
  const { mudancas, erros } = validarEdicao(item, valores);
  if (Object.keys(erros).length || !Object.keys(mudancas).length) return { rascunho, erros };
  const base = rascunho.original.itens.find(i => i.idLocal === idLocal);
  const edicoes = new Map(rascunho.edicoes);
  const delta = { ...edicoes.get(idLocal), ...mudancas };
  for (const [campo, valor] of Object.entries(delta)) {
    if (valor === (base.campos[campo] ?? null) && !valorInvalido(base, campo)) delete delta[campo];
  }
  if (Object.keys(delta).length) edicoes.set(idLocal, delta);
  else edicoes.delete(idLocal);
  return { rascunho: reconstruir(rascunho, edicoes), erros };
}

export function restaurarOriginal(rascunho, idLocal) {
  if (!rascunho.edicoes.has(idLocal)) return rascunho;
  const edicoes = new Map(rascunho.edicoes);
  edicoes.delete(idLocal);
  return reconstruir(rascunho, edicoes);
}

export function previaLocal(rascunho) {
  return montarPrevia(rascunho, rascunho.local, true);
}

export function escolherVacina(previa, id, produtoId) {
  const r = previa.rascunho;
  const item = previa.itens.find(i => i.idLocal === id && !i.ignorado);
  if (!item || item.tipo !== "vacinacao") return r;
  const anterior = r.escolhas.get(id);
  if (produtoId === null) {
    if (!anterior) return r;
    return aplicarEdicao(r, id, anterior.antes).rascunho;
  }
  const catalogo = item.conferencia?.vacinacao?.vacina;
  if (previa.desatualizada || previa.falhas || !previa.propriedade || previa.propriedade !== r.propriedade ||
      catalogo?.codigo !== "VACINA_AMBIGUA") return r;
  const opcao = catalogo.opcoes.find(o => o.id === produtoId);
  if (!opcao || !distinguivel(opcao, catalogo.opcoes)) return r;
  const proximo = aplicarEdicao(r, id, { vacina: opcao.nome, fabricante: opcao.fabricante }).rascunho;
  if (proximo === r) return r;
  const antes = anterior?.antes ?? { vacina: item.campos.vacina ?? "", fabricante: item.campos.fabricante ?? "" };
  proximo.escolhas.set(id, { id: opcao.id, nome: opcao.nome, fabricante: opcao.fabricante,
    sessao: r.sessao, propriedade: r.propriedade, antes });
  return proximo;
}
