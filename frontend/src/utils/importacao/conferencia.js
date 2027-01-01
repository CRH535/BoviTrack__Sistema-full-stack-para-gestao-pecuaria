import { relacionarVacinacoes } from "./interpretarTexto.js";
import { exigeLeituraOcr } from "./origemOcr.js";

export const camposPorRegistro = {
  animal: ["nome", "especie", "sexo", "raca", "data_nascimento", "peso"],
  pesagem: ["data_pesagem", "peso_kg", "tipo_pesagem", "metodo", "observacao"],
  vacinacao: ["vacina", "fabricante", "data_aplicacao", "proxima_dose", "observacao"],
};

export function projetar(item) {
  if (item.ignorado) return null;
  const { tipo, idLocal, pendencias, referenciaAnimal } = item;
  if (!Object.hasOwn(camposPorRegistro, tipo)) return null;
  const dados = {};
  for (const campo of camposPorRegistro[tipo]) {
    const valor = item.campos[campo];
    if ((typeof valor === "string" && valor.trim()) || Number.isFinite(valor)) dados[campo] = valor;
  }
  const estrutura = pendencias.some(p => ["CABECALHO_AMBIGUO", "ESTRUTURA_AMBIGUA", "COLUNAS_IRREGULARES", "SEM_CABECALHO"].includes(p.codigo));
  const duvida = (...nomes) => pendencias.some(p =>
    ["CAMPO_AMBIGUO", "CAMPO_REPETIDO"].includes(p.codigo) && nomes.includes(p.campo));
  const resultado = { idLocal, tipo, dados };
  if (referenciaAnimal) resultado.numero_brinco = referenciaAnimal;
  if (estrutura || duvida("numero_brinco") || pendencias.some(p => p.codigo === "BRINCO_INCERTO")) {
    resultado.incerto = true;
  }
  if (tipo === "vacinacao") {
    if (estrutura || duvida("vacina", "nome_generico", "fabricante") ||
        pendencias.some(p => p.codigo === "NAO_RECONHECIDO" || p.codigo === "VACINA_INCERTA")) {
      resultado.vacinaIncerta = true;
    }
    if (pendencias.some(p => p.codigo === "APLICACAO_INCERTA") || duvida("data_aplicacao", "data")) {
      resultado.aplicacaoIncerta = true;
    }
  }
  return resultado;
}

export const limiteBytes = 92_000;
const encoder = new TextEncoder();
const bytes = (valor) => encoder.encode(JSON.stringify(valor)).byteLength;
const envelope = bytes({ itens: [] });
const grupoGrande = "Os registros deste brinco excedem o limite de uma conferência. Revise o grupo completo antes de analisar novamente.";

export function prepararLotes(itens) {
  const grupos = new Map();
  for (const original of itens) {
    if (exigeLeituraOcr(original)) continue;
    const item = projetar(original);
    if (!item) continue;
    // Sem brinco, cada candidato forma seu próprio grupo.
    const chave = item.numero_brinco || Symbol();
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(item);
  }
  const lotes = [];
  const falhas = new Map();
  let lote = [];
  let tamanho = envelope;
  for (const grupo of grupos.values()) {
    const custo = grupo.reduce((n, item) => n + bytes(item), grupo.length - 1);
    if (grupo.length > 200 || envelope + custo > limiteBytes) {
      for (const item of grupo) falhas.set(item.idLocal, grupoGrande);
      continue;
    }
    if (lote.length && (lote.length + grupo.length > 200 || tamanho + custo + 1 > limiteBytes)) {
      lotes.push(lote);
      lote = [];
      tamanho = envelope;
    }
    tamanho += custo + (lote.length ? 1 : 0);
    lote.push(...grupo);
  }
  if (lote.length) lotes.push(lote);
  return { lotes, falhas };
}

const vinculado = (r) => ["ANIMAL_EXISTENTE", "TEMPORARIO"].includes(r?.vinculo?.codigo);
const detalhe = (r) => r.cadastro ?? r.pesagem ?? r.vacinacao;

const idValido = id => Number.isInteger(id) && id > 0 && id <= 2147483647;
const texto = valor => typeof valor === "string" && valor.trim().length > 0;
const objeto = valor => valor !== null && typeof valor === "object" && !Array.isArray(valor);
const lista = (valores, validar) => Array.isArray(valores) && valores.every(validar);

function produtoCompativel(produto, item) {
  if (!objeto(produto) || !texto(produto.codigo)) return false;
  const { vacina, fabricante } = item.dados;
  // O servidor apara as extremidades da entrada e consulta o catálogo por igualdade exata.
  const corresponde = v => objeto(v) && idValido(v.id) && texto(vacina) && v.nome === vacina.trim() &&
    (v.fabricante == null || texto(v.fabricante)) && (!texto(fabricante) || v.fabricante === fabricante.trim());
  if (produto.codigo === "IDENTIFICADA") return !item.vacinaIncerta && corresponde(produto);
  if (produto.codigo !== "VACINA_AMBIGUA") return true;
  return !item.vacinaIncerta && lista(produto.opcoes, corresponde) && produto.opcoes.length >= 2 &&
    new Set(produto.opcoes.map(v => v.id)).size === produto.opcoes.length;
}

function comparacoesValidas(comparacoes) {
  const vistos = new Set();
  return lista(comparacoes, c => {
    if (!objeto(c) || !camposPorRegistro.animal.includes(c.campo) || vistos.has(c.campo)) return false;
    vistos.add(c.campo);
    if (c.codigo === "EQUIVALENTE") return true;
    // O peso atual do PostgreSQL também pode vir como texto decimal.
    const valor = v => c.campo === "peso" ? Number.isFinite(v) || (texto(v) && Number.isFinite(Number(v))) : texto(v);
    return valor(c.informado) && (c.codigo === "INFORMACAO_NOVA" ? c.atual === null :
      c.codigo === "DIVERGENTE" && valor(c.atual));
  });
}

const comReferencia = new Set(["CADASTRO_REPETIDO", "CADASTRO_CONFLITANTE", "POSSIVEL_DUPLICIDADE_LOTE",
  "DIVERGENCIA_LOTE", "REPETICAO_TEXTUAL"]);
const tiposVinculo = new Set(["ANIMAL_EXISTENTE", "TEMPORARIO", "PENDENTE_IDENTIFICACAO",
  "PENDENTE_AMBIGUIDADE", "PENDENTE_CADASTRO", "SEM_CADASTRO_NO_LOTE"]);

function problemaValido(p, item, enviados) {
  if (!objeto(p) || !texto(p.codigo) || (p.campo != null && !texto(p.campo)) ||
      (p.mensagem != null && typeof p.mensagem !== "string")) return false;
  if (p.divergencias !== undefined && !lista(p.divergencias, c => ["observacao", "proxima_dose"].includes(c))) return false;
  if (p.idLocalRelacionado === undefined) return !comReferencia.has(p.codigo);
  const outro = enviados.get(p.idLocalRelacionado);
  return outro && outro !== item && outro.tipo === item.tipo && outro.numero_brinco === item.numero_brinco;
}

function compativel(r, item, enviados) {
  if (!item || r.tipo !== item.tipo || !["ANIMAL_ENCONTRADO", "BRINCO_NAO_ENCONTRADO",
    "BRINCO_AUSENTE", "BRINCO_INVALIDO", "BRINCO_INCERTO"].includes(r.codigo)) return false;
  const encontrado = r.codigo === "ANIMAL_ENCONTRADO";
  if (encontrado || r.codigo === "BRINCO_NAO_ENCONTRADO") {
    if (item.incerto || !texto(item.numero_brinco)) return false;
  }
  if (encontrado) {
    if (!idValido(r.animal?.id) || !texto(r.animal.nome) || r.animal.numero_brinco !== item.numero_brinco) return false;
  } else if (r.animal !== undefined) return false;

  const chave = item.tipo === "animal" ? "cadastro" : item.tipo;
  if (["cadastro", "pesagem", "vacinacao"].some(k => k !== chave && Object.hasOwn(r, k))) return false;
  const d = r[chave];
  const problema = p => problemaValido(p, item, enviados);
  if (!objeto(d) || !texto(d.codigo) || !lista(d.pendencias, problema)) return false;
  if (chave === "cadastro") {
    if (r.vinculo !== undefined || d.avisos !== undefined || !comparacoesValidas(d.comparacoes) ||
        encontrado !== (d.codigo === "EXISTENTE")) return false;
    if (d.codigo === "NOVO_CANDIDATO") return r.codigo === "BRINCO_NAO_ENCONTRADO" && !d.pendencias.length &&
      (d.referenciaTemporaria === undefined || d.referenciaTemporaria === item.idLocal);
    return d.referenciaTemporaria === undefined;
  }
  if (!lista(d.avisos, problema) || !tiposVinculo.has(r.vinculo?.codigo)) return false;
  if (r.vinculo.codigo !== "TEMPORARIO" && r.vinculo.idLocalCadastro !== undefined) return false;
  if (chave === "pesagem") return true;
  return ["INFORMADA", "INCOMPLETA", "INCERTA"].includes(d.aplicacao) &&
    (!item.aplicacaoIncerta || d.aplicacao === "INCERTA") && produtoCompativel(d.vacina, item);
}

function identidadesCoerentes(resultados, enviados) {
  const porBrinco = new Map();
  const porId = new Map();
  for (const r of resultados.values()) {
    // Uma identificação incerta não é evidência de ausência de um animal.
    const brinco = enviados.get(r.idLocal).numero_brinco;
    if (r.codigo === "ANIMAL_ENCONTRADO" || r.codigo === "BRINCO_NAO_ENCONTRADO") {
      const id = r.animal?.id ?? null;
      if (porBrinco.has(brinco) && porBrinco.get(brinco) !== id) return false;
      porBrinco.set(brinco, id);
      if (id !== null) {
        const anterior = porId.get(id);
        if (anterior && (anterior.numero_brinco !== brinco || anterior.nome !== r.animal.nome)) return false;
        porId.set(id, r.animal);
      }
    }
    if (r.vinculo?.codigo === "ANIMAL_EXISTENTE" && !r.animal) return false;
    if (r.vinculo?.codigo === "TEMPORARIO") {
      const cadastro = resultados.get(r.vinculo.idLocalCadastro);
      if (r.codigo !== "BRINCO_NAO_ENCONTRADO" || cadastro?.cadastro?.codigo !== "NOVO_CANDIDATO" ||
          cadastro.cadastro.referenciaTemporaria !== cadastro.idLocal ||
          enviados.get(cadastro.idLocal).numero_brinco !== brinco) return false;
    }
  }
  return true;
}

// Rejeitar o lote inconsistente por inteiro evita vínculos e previsões parciais.
export function validarResposta(lote, resposta) {
  if (!Array.isArray(resposta?.itens) || resposta.itens.length !== lote.length) return null;
  const enviados = new Map(lote.map(i => [i.idLocal, i]));
  const resultados = new Map();
  for (const r of resposta.itens) {
    if (!objeto(r) || resultados.has(r.idLocal) || !compativel(r, enviados.get(r.idLocal), enviados)) return null;
    resultados.set(r.idLocal, r);
  }
  if (!identidadesCoerentes(resultados, enviados)) return null;
  const previsoes = new Map();
  if (lote.some(i => i.tipo === "pesagem")) {
    if (resposta.escopoPrevisao !== "REQUISICAO_ATUAL" || !Array.isArray(resposta.previsoesPeso)) return null;
    const animais = new Set();
    for (const p of resposta.previsoesPeso) {
      if (!["PREVISTA", "CONDICIONADA", "INDETERMINADA"].includes(p?.codigo) ||
          !Array.isArray(p.consideradas) || !Array.isArray(p.revisar) || !lista(p.avisos, a => texto(a) && /^[A-Z_]+$/.test(a)) ||
          (p.pesoAtual != null && !Number.isFinite(p.pesoAtual)) ||
          (p.codigo === "INDETERMINADA" ? p.pesoPrevisto !== null : !Number.isFinite(p.pesoPrevisto))) return null;
      if (p.ultimaPesagem != null && (!texto(p.ultimaPesagem.data_pesagem) || !Number.isFinite(p.ultimaPesagem.peso_kg))) return null;
      if (p.animalId !== undefined ? !idValido(p.animalId) || p.idLocalCadastro !== undefined : !texto(p.idLocalCadastro)) return null;
      const consideradas = new Set(p.consideradas);
      if (p.determinantes !== undefined && !lista(p.determinantes, id => consideradas.has(id))) return null;
      const chave = p.animalId ?? p.idLocalCadastro;
      if (!chave || animais.has(chave) || !p.consideradas.length && !p.revisar.length) return null;
      animais.add(chave);
      for (const id of [...p.consideradas, ...p.revisar]) {
        const r = resultados.get(id);
        if (r?.tipo !== "pesagem" || !vinculado(r) || previsoes.has(id)) return null;
        if (r.vinculo.codigo === "TEMPORARIO" ? r.vinculo.idLocalCadastro !== p.idLocalCadastro : r.animal.id !== p.animalId) return null;
        previsoes.set(id, p);
      }
    }
    for (const r of resultados.values()) {
      if (r.tipo === "pesagem" && vinculado(r) && !previsoes.has(r.idLocal)) return null;
    }
  }
  return { resultados, previsoes };
}

export function exigeRevisao(item) {
  if (item.ignorado) return false;
  if (item.identidadePendente || item.cadastroIgnorado || item.escolhaPendente || item.aplicacaoAConferir) return true;
  if (item.falha || item.pendencias.length || item.avisos.length || item.tipo === "indefinido") return true;
  const r = item.conferencia;
  if (!r) return !item.aguardandoConferencia;
  const d = detalhe(r);
  if (d.pendencias.length || d.avisos?.length) return true;
  if (r.cadastro) return !["EXISTENTE", "NOVO_CANDIDATO"].includes(d.codigo) ||
    d.comparacoes.some(c => c.codigo !== "EQUIVALENTE");
  if (r.vacinacao && (d.vacina.codigo !== "IDENTIFICADA" || d.aplicacao !== "INFORMADA")) return true;
  const previsao = item.previsaoOficial ?? item.previsao;
  return !vinculado(r) || d.codigo !== "VALIDA" || item.vinculoIncerto ||
    Boolean(previsao && (previsao.codigo !== "PREVISTA" || previsao.avisos.length > 0));
}

export function consolidar(local, respostas, falhas) {
  const resultados = new Map();
  const previsoes = new Map();
  for (const lote of respostas) {
    for (const [id, r] of lote.resultados) resultados.set(id, r);
    for (const [id, p] of lote.previsoes) previsoes.set(id, p);
  }
  const originais = new Map(local.itens.map(i => [i.idLocal, i]));
  const novos = new Set();
  const existentes = new Set();
  const itens = local.itens.map(original => {
    if (original.ignorado) return original;
    const id = original.idLocal;
    const r = resultados.get(id);
    const cadastro = originais.get(r?.vinculo?.idLocalCadastro);
    const item = { ...original, conferencia: r, previsao: previsoes.get(id), falha: falhas.get(id),
      vinculoIncerto: Boolean(cadastro && (cadastro.pendencias.length || cadastro.avisos.length)) };
    // Recalcular só as relações locais de vacinação, sem mutar o rascunho nem os avisos da API.
    if (item.tipo === "vacinacao") item.avisos = original.avisos.filter(a => a.codigo !== "POSSIVEL_DUPLICIDADE");
    return item;
  });
  relacionarVacinacoes(itens, { reconferir: true });
  let revisar = 0;
  let comAvisos = 0;
  for (const item of itens) {
    const r = item.conferencia;
    if (item.ignorado) continue;
    if (item.avisos.length) comAvisos++;
    if (item.tipo === "vacinacao") item.situacao = item.pendencias.length || item.avisos.length ? "revisar" : "interpretado";
    if (r?.codigo === "ANIMAL_ENCONTRADO") existentes.add(r.animal.id);
    if (exigeRevisao(item)) revisar++;
    else if (r.cadastro?.codigo === "NOVO_CANDIDATO") novos.add(item.referenciaAnimal);
  }
  return { ...local, itens, resumo: { ...local.resumo, comAvisos, novos: novos.size, existentes: existentes.size, revisar } };
}

export function mensagemFalha(erro) {
  const mensagens = {
    400: "Não foi possível conferir os dados. Revise a lista.",
    401: "Sua sessão expirou. Entre novamente para conferir.",
    403: "Você não tem acesso a esta propriedade.",
    404: "Propriedade indisponível. Confira a seleção.",
    413: "O lote ultrapassou o tamanho aceito. Revise a lista.",
    500: "Não foi possível finalizar a conferência no servidor.",
    503: "O serviço de conferência está temporariamente indisponível.",
  };
  if (["ECONNABORTED", "ETIMEDOUT"].includes(erro.code)) return "A conferência demorou demais. Tente novamente.";
  return mensagens[erro.response?.status] ?? "Não foi possível conectar. Confira a conexão e tente novamente.";
}
