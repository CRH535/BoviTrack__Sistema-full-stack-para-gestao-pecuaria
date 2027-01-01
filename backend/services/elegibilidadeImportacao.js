const { isDeepStrictEqual: iguais } = require("node:util");
const { validarLote, LIMITE_ITENS } = require("./importacaoRebanho");
const { doseAnteriorAplicacao } = require("./conferenciaVacinacoes");
const { calcularPrevisao, pesoArmazenado } = require("./conferenciaPesagens");
const { converterId, normalizarNumeroBrinco, normalizarPesagem, normalizarDataCalendario,
  validarCamposPermitidos } = require("../utils/validacoes");
const { normalizarDadosAnimal } = require("../utils/validacaoAnimal");
const { normalizarProduto, normalizarEventoVacinacao } = require("../utils/validacaoVacinacao");

// Ordem de precedência entre impedimentos. A classificação não concede autorização.
const contadores = {
  NAO_AVALIADO: "naoAvaliados", REJEITADO: "rejeitados", EXIGE_CORRECAO: "pendentes",
  DUPLICIDADE: "duplicidades", BLOQUEADO_DEPENDENCIA: "bloqueados", EXIGE_REVISAO: "pendentes",
  IGNORADO: "ignorados", REFERENCIA_EXISTENTE: "referencias",
};
const prioridade = Object.keys(contadores);
const duplicidades = new Set(["CADASTRO_REPETIDO", "CADASTRO_CONFLITANTE", "MESMO_BRINCO",
  "POSSIVEL_DUPLICIDADE_LOTE", "POSSIVEL_DUPLICIDADE_HISTORICA", "REPETICAO_TEXTUAL",
  "DIVERGENCIA_LOTE", "LINHA_REPETIDA", "POSSIVEL_DUPLICIDADE"]);
const corrigir = new Set(["BRINCO_AUSENTE", "BRINCO_INVALIDO", "REVISAO_IDENTIDADE", "CAMPO_INVALIDO",
  "DOSE_ANTERIOR_APLICACAO", "VACINA_AUSENTE", "NOME_INVALIDO", "FABRICANTE_INVALIDO",
  "VACINA_NAO_ENCONTRADA", "FABRICANTE_INCOMPATIVEL", "PESO_ARREDONDADO"]);
const pendentes = new Set(["PENDENTE_AMBIGUIDADE", "PENDENTE_IDENTIFICACAO", "PENDENTE_CADASTRO", "SEM_CADASTRO_NO_LOTE"]);
const objeto = x => x != null && typeof x === "object" && Object.getPrototypeOf(x) === Object.prototype;
const texto = x => typeof x === "string" && !!x.trim() && x.isWellFormed() && !x.includes("\0");
const idValido = x => Number.isInteger(x) && converterId(x) !== null;
const tipoDetalhe = { animal: "cadastro", pesagem: "pesagem", vacinacao: "vacinacao" };
const camposDetalhe = {
  animal: ["codigo", "pendencias", "comparacoes", "referenciaTemporaria"],
  pesagem: ["codigo", "pendencias", "avisos"],
  vacinacao: ["codigo", "pendencias", "avisos", "aplicacao", "vacina"],
};

function impedir(saida, classe, codigo, detalhes = {}) {
  saida.motivos.push({ codigo, ...detalhes });
  if (prioridade.indexOf(classe) < prioridade.indexOf(saida.classificacao) || saida.classificacao === "APTO_CRIACAO") {
    saida.classificacao = classe;
  }
}

function insuficiente(s, codigo = "EVIDENCIA_INCOMPLETA") {
  impedir(s, "NAO_AVALIADO", codigo);
}

function problema(s, p) {
  if (!objeto(p) || !texto(p.codigo)) return insuficiente(s);
  const classe = duplicidades.has(p.codigo) ? "DUPLICIDADE" : corrigir.has(p.codigo) ? "EXIGE_CORRECAO" :
    ["APLICACAO_INCERTA", "VACINA_INCERTA", "BRINCO_INCERTO"].includes(p.codigo) ? "EXIGE_REVISAO" : "NAO_AVALIADO";
  impedir(s, classe, p.codigo, {
    ...(texto(p.campo) && { campo: p.campo }),
    ...(texto(p.idLocalRelacionado) && { idLocalRelacionado: p.idLocalRelacionado }),
  });
}

function resultado(itens, errosEstruturais = []) {
  const resumo = { total: itens.length, ativos: 0, ignorados: 0, referencias: 0,
    aptos: { animal: 0, pesagem: 0, vacinacao: 0 }, pendentes: 0, bloqueados: 0,
    duplicidades: 0, rejeitados: 0, naoAvaliados: 0 };
  let criacoes = 0;
  for (const i of itens) {
    if (i.classificacao !== "IGNORADO") resumo.ativos++;
    if (i.classificacao === "APTO_CRIACAO") {
      resumo.aptos[i.tipo]++;
      criacoes++;
    } else resumo[contadores[i.classificacao]]++;
  }
  return { itens, errosEstruturais, resumo, prontoParaPreparacao: !errosEstruturais.length &&
    criacoes > 0 && criacoes + resumo.referencias === resumo.ativos };
}

// A projeção declarada usa o mesmo contrato fechado da conferência. As duas
// fotografias são internas, independentes do corpo HTTP e indexadas por idLocal.
function validarEstrutura(itens, oficial, contexto) {
  if (!Array.isArray(itens) || !itens.length) return "LOTE_INVALIDO";
  const ativos = new Map();
  const ids = new Set();
  for (const item of itens) {
    if (!objeto(item) || (Object.hasOwn(item, "ignorado") && typeof item.ignorado !== "boolean")) return "ITEM_INVALIDO";
    const { ignorado, ...projecao } = item;
    if (ids.has(item.idLocal)) return "ID_LOCAL_REPETIDO";
    ids.add(item.idLocal);
    if (item.tipo === "indefinido" && ignorado) {
      if (!texto(item.idLocal) || Object.keys(projecao).length !== 2) return "ITEM_INVALIDO";
      continue;
    }
    if (item.dados !== undefined && (!objeto(item.dados) || Object.values(item.dados).some(valor =>
      valor != null && typeof valor !== "string" && !Number.isFinite(valor)))) return "DADOS_INVALIDOS";
    if (validarLote({ itens: [projecao] }).erro) return "PROJECAO_INVALIDA";
    if (!ignorado) ativos.set(item.idLocal, projecao);
  }
  if (!idValido(oficial?.propriedadeId) || !texto(oficial.sessao) || !idValido(oficial.revisao) ||
      !["propriedadeId", "sessao", "revisao"].every(k => oficial[k] === contexto?.[k])) return "CONTEXTO_INCOMPATIVEL";
  const resposta = oficial.resultado;
  if (!(oficial.consultados instanceof Map) || !(contexto.revisados instanceof Map) ||
      !Array.isArray(resposta?.itens) || ativos.size !== resposta.itens.length ||
      ativos.size !== oficial.consultados.size || ativos.size !== contexto.revisados.size) return "COBERTURA_INCOMPLETA";
  if (ativos.size > LIMITE_ITENS) return "LOTE_INVALIDO";
  for (const r of resposta.itens) {
    const i = ativos.get(r?.idLocal);
    if (!i || r.tipo !== i.tipo) return "CORRESPONDENCIA_INVALIDA";
    if (!iguais(i, oficial.consultados.get(i.idLocal)) || !contexto.revisados.has(i.idLocal)) return "SELECAO_INCOMPATIVEL";
    ativos.delete(i.idLocal);
  }
}

function conferirRevisao(s, item, r, contexto) {
  const rev = contexto.revisados.get(s.idLocal);
  if (!objeto(rev) || !Array.isArray(rev.exigencias) || !Array.isArray(rev.decisoes) ||
      !Array.isArray(rev.impedimentos) || !Object.hasOwn(rev, "animal") ||
      !Object.hasOwn(rev, "vinculo") || !Object.hasOwn(rev, "produto")) return insuficiente(s);
  if (!iguais(rev.item, item)) impedir(s, "EXIGE_REVISAO", "CONTEUDO_ALTERADO");
  if (!iguais(rev.animal, r.animal ?? null) || !iguais(rev.vinculo, r.vinculo ?? null)) {
    impedir(s, item.tipo === "animal" ? "EXIGE_REVISAO" : "BLOQUEADO_DEPENDENCIA", "DESTINO_ALTERADO");
  }
  if (!iguais(rev.produto, r.vacinacao?.vacina ?? null)) impedir(s, "EXIGE_REVISAO", "PRODUTO_ALTERADO");
  for (const codigo of rev.impedimentos) {
    if (!texto(codigo)) insuficiente(s);
    else impedir(s, duplicidades.has(codigo) ? "DUPLICIDADE" : "EXIGE_REVISAO", codigo);
  }

  // A origem da dúvida sobre aplicação não é inferível da projeção já reconferida.
  const exigidas = new Set(rev.exigencias);
  if (s.brinco && /^[0-9OI]+$/i.test(s.brinco) && /\d/.test(s.brinco) && /[OI]/i.test(s.brinco)) exigidas.add("leitura");
  const recebidas = new Map();
  for (const d of rev.decisoes) {
    if (!objeto(d) || !exigidas.has(d.tipo) || recebidas.has(d.tipo)) impedir(s, "EXIGE_REVISAO", "DECISAO_INVALIDA");
    else recebidas.set(d.tipo, d);
  }
  for (const tipo of exigidas) {
    const vacina = tipo === "produto" || tipo === "aplicacao";
    if (!(tipo === "leitura" || tipo === "identidade" || (vacina && s.tipo === "vacinacao"))) {
      insuficiente(s, "EXIGENCIA_DESCONHECIDA");
      continue;
    }
    const esperado = { tipo, idLocal: s.idLocal, propriedadeId: contexto.propriedadeId,
      sessao: contexto.sessao, revisao: contexto.revisao, brinco: s.brinco,
      destino: r.animal?.id ?? r.vinculo?.idLocalCadastro,
      ...(vacina && { produto: r.vacinacao?.vacina }),
      ...(tipo === "aplicacao" && { data: item.dados?.data_aplicacao }) };
    if (!iguais(recebidas.get(tipo), esperado)) {
      impedir(s, tipo === "identidade" ? "BLOQUEADO_DEPENDENCIA" : "EXIGE_REVISAO", "DECISAO_PENDENTE", { tipo });
    }
  }
}

function conferirCadastro(s, item, r, propriedadeId, grupo) {
  const c = r.cadastro;
  const existente = r.codigo === "ANIMAL_ENCONTRADO";
  const { erros, valor } = normalizarDadosAnimal({ ...item.dados, numero_brinco: item.numero_brinco, propriedade_id: propriedadeId });
  grupo.pendenciaCadastral ||= c.pendencias.length > 0;
  if (c.codigo === "NOVO_CANDIDATO") grupo.pesoCadastro = pesoArmazenado(valor.peso);
  const campos = Object.keys(item.dados).filter(k => item.dados[k] != null && String(item.dados[k]).trim());
  if (grupo.cadastros.length > 1 && s.brinco) impedir(s, "DUPLICIDADE", "MESMO_BRINCO");
  if (c.codigo === "CADASTRO_INVALIDO") impedir(s, "REJEITADO", c.codigo);
  else if (c.codigo === "CADASTRO_REPETIDO") impedir(s, "DUPLICIDADE", c.codigo);
  else if (c.codigo === "SEM_BRINCO") impedir(s, "EXIGE_CORRECAO", c.codigo);
  else if (c.codigo === "IDENTIFICACAO_PENDENTE") impedir(s, "EXIGE_REVISAO", c.codigo);
  else if (existente) {
    if (c.codigo !== "EXISTENTE" || c.referenciaTemporaria !== undefined ||
        campos.some(k => erros[k]) || !campos.length) insuficiente(s, "REFERENCIA_INCOMPLETA");
    else if (s.classificacao === "APTO_CRIACAO") s.classificacao = "REFERENCIA_EXISTENTE";
  } else if (c.codigo !== "NOVO_CANDIDATO" || r.codigo !== "BRINCO_NAO_ENCONTRADO" ||
      c.referenciaTemporaria !== item.idLocal || Object.keys(erros).length) insuficiente(s, "CADASTRO_INCOERENTE");

  if (!Array.isArray(c.comparacoes)) return insuficiente(s);
  const esperados = new Set(existente ? campos.filter(k => !erros[k]) : []);
  for (const comp of c.comparacoes) {
    if (!esperados.delete(comp?.campo)) insuficiente(s);
    if (comp?.campo === "peso") {
      grupo.pesoCadastro = comp.codigo === "EQUIVALENTE" ? valor.peso : comp.atual === null ? null : Number(comp.atual);
    }
    if (comp?.codigo === "DIVERGENTE" || comp?.codigo === "INFORMACAO_NOVA") {
      impedir(s, "EXIGE_REVISAO", comp.codigo, { campo: comp.campo });
      if (comp.codigo === "DIVERGENTE" && comp.campo !== "peso") grupo.identidadePendente = true;
    } else if (comp?.codigo !== "EQUIVALENTE") insuficiente(s);
  }
  if (esperados.size) insuficiente(s, "COMPARACAO_INCOMPLETA");
}

function conferirDestino(s, r, grupo) {
  const v = r.vinculo;
  const campos = v?.codigo === "TEMPORARIO" ? ["codigo", "idLocalCadastro"] : ["codigo"];
  if (validarCamposPermitidos(v, campos).erro) insuficiente(s, "VINCULO_INCOERENTE");
  if (pendentes.has(v?.codigo)) return impedir(s, "BLOQUEADO_DEPENDENCIA", v.codigo);
  if (v?.codigo === "TEMPORARIO") {
    if (texto(v.idLocalCadastro)) s.dependencias.push(v.idLocalCadastro);
    const [pai] = grupo.cadastros;
    if (grupo.cadastros.length !== 1 || pai.idLocal !== v.idLocalCadastro ||
        pai.classificacao !== "APTO_CRIACAO" || r.codigo !== "BRINCO_NAO_ENCONTRADO") {
      impedir(s, "BLOQUEADO_DEPENDENCIA", "TEMPORARIO_INVALIDO");
    }
  } else if (v?.codigo === "ANIMAL_EXISTENTE") {
    if (r.codigo !== "ANIMAL_ENCONTRADO" || v.idLocalCadastro !== undefined ||
        grupo.identidadePendente || grupo.cadastros.length > 1) {
      impedir(s, "BLOQUEADO_DEPENDENCIA", "IDENTIDADE_INCOMPATIVEL");
    }
  } else insuficiente(s, "VINCULO_DESCONHECIDO");
}

function conferirVacinacao(s, item, v) {
  const { nome, fabricante } = normalizarProduto(item.dados.vacina, item.dados.fabricante);
  const produto = v.vacina;
  if (produto?.codigo === "IDENTIFICADA") {
    if (validarCamposPermitidos(produto, ["codigo", "id", "nome", "fabricante"]).erro ||
        !idValido(produto.id) || !texto(produto.nome) || produto.nome !== nome.valor ||
        !(produto.fabricante === null || texto(produto.fabricante)) || fabricante.erro ||
        (fabricante.valor && produto.fabricante !== fabricante.valor)) insuficiente(s, "PRODUTO_INCOERENTE");
  } else if (["VACINA_AMBIGUA", "VACINA_INCERTA"].includes(produto?.codigo)) {
    impedir(s, "EXIGE_REVISAO", produto.codigo);
  } else if (corrigir.has(produto?.codigo)) impedir(s, "EXIGE_CORRECAO", produto.codigo);
  else insuficiente(s, "PRODUTO_INCOMPLETO");

  const evento = normalizarEventoVacinacao(item.dados);
  if (Object.values(evento).some(c => c.erro)) impedir(s, "EXIGE_CORRECAO", "CAMPO_INVALIDO");
  if (doseAnteriorAplicacao(evento.data_aplicacao.valor, evento.proxima_dose.valor) &&
      !v.pendencias.some(p => p?.codigo === "DOSE_ANTERIOR_APLICACAO")) {
    impedir(s, "EXIGE_CORRECAO", "DOSE_ANTERIOR_APLICACAO");
  }
  if (item.vacinaIncerta) impedir(s, "EXIGE_REVISAO", "VACINA_INCERTA");
  if (v.aplicacao === "INCERTA" || item.aplicacaoIncerta) impedir(s, "EXIGE_REVISAO", "APLICACAO_INCERTA");
  else if (v.aplicacao === "INCOMPLETA") impedir(s, "EXIGE_CORRECAO", v.aplicacao);
  else if (v.aplicacao !== "INFORMADA") insuficiente(s, "APLICACAO_INCOERENTE");
  if (v.codigo === "PENDENTE" || v.codigo === "REVISAR") impedir(s, "EXIGE_REVISAO", v.codigo);
  else if (v.codigo !== "VALIDA") insuficiente(s, "VACINACAO_INCOERENTE");
}

function conferirItem(s, item, r, grupo, contexto) {
  if (!item.dados) return insuficiente(s, "SEM_DADOS");
  const d = r[tipoDetalhe[s.tipo]];
  const campos = ["idLocal", "tipo", "codigo", "mensagem", "animal", tipoDetalhe[s.tipo]];
  if (s.tipo !== "animal") campos.push("vinculo");
  if (!objeto(d) || !Array.isArray(d.pendencias) || (s.tipo !== "animal" && !Array.isArray(d.avisos)) ||
      validarCamposPermitidos(r, campos).erro || validarCamposPermitidos(d, camposDetalhe[s.tipo]).erro) return insuficiente(s);
  for (const p of d.pendencias) problema(s, p);
  if (Array.isArray(d.avisos)) for (const p of d.avisos) problema(s, p);
  conferirRevisao(s, item, r, contexto);
  if (item.incerto || r.codigo === "BRINCO_INCERTO") impedir(s, "EXIGE_REVISAO", "BRINCO_INCERTO");
  if (!texto(s.brinco) || ["BRINCO_AUSENTE", "BRINCO_INVALIDO"].includes(r.codigo)) {
    impedir(s, "EXIGE_CORRECAO", r.codigo === "BRINCO_AUSENTE" ? r.codigo : "BRINCO_INVALIDO");
  }
  if (r.codigo === "ANIMAL_ENCONTRADO") {
    if (validarCamposPermitidos(r.animal, ["id", "nome", "numero_brinco"]).erro ||
        !idValido(r.animal?.id) || r.animal.numero_brinco !== s.brinco || !texto(r.animal.nome)) insuficiente(s);
  } else if (r.animal !== undefined || !["BRINCO_NAO_ENCONTRADO", "BRINCO_INCERTO",
    "BRINCO_AUSENTE", "BRINCO_INVALIDO"].includes(r.codigo)) insuficiente(s, "IDENTIFICACAO_INCOERENTE");
  if (grupo.incoerente) insuficiente(s, "DESTINOS_INCOMPATIVEIS");
  for (const [campo, valor] of Object.entries(item.dados)) {
    if (typeof valor === "string" && (!valor.isWellFormed() || valor.includes("\0"))) {
      impedir(s, "EXIGE_CORRECAO", "CAMPO_INVALIDO", { campo });
    }
  }
  const peso = item.dados.peso_kg ?? item.dados.peso;
  if (peso != null && /\.\d{3,}|e-/i.test(String(peso).trim())) impedir(s, "EXIGE_CORRECAO", "PRECISAO_PESO");
  if (s.tipo === "animal") return conferirCadastro(s, item, r, contexto.propriedadeId, grupo);
  conferirDestino(s, r, grupo);
  if (s.tipo === "vacinacao") return conferirVacinacao(s, item, d);
  if (d.codigo === "INVALIDA") impedir(s, "REJEITADO", d.codigo);
  else if (d.codigo === "VINCULO_PENDENTE") impedir(s, "BLOQUEADO_DEPENDENCIA", d.codigo);
  else if (d.codigo === "REVISAR") impedir(s, "EXIGE_REVISAO", d.codigo);
  else if (d.codigo === "VALIDA") {
    const { valor, erro } = normalizarPesagem(item.dados);
    if (erro) insuficiente(s, "PESAGEM_INCOERENTE");
    else grupo.consideradas.push({ idLocal: s.idLocal, data: valor.dataPesagem, peso: pesoArmazenado(valor.pesoKg) });
  } else insuficiente(s, "PESAGEM_INCOERENTE");
}

const avisosBloqueantes = new Set(["ITENS_EXCLUIDOS_DA_PREVISAO", "REVISAR_CADASTRO",
  "DESEMPATE_POR_ID_FUTURO", "PRESSUPOE_NOVO_ID_MAIOR"]);

function mesmaCobertura(lista, esperados) {
  if (!Array.isArray(lista) || lista.length !== esperados.length) return false;
  const restantes = new Set(esperados);
  for (const id of lista) if (!restantes.delete(id)) return false;
  return restantes.size === 0;
}

// Uma previsão revisada pode estar tão desatualizada quanto a oficial.
// Confrontar ambas com as medições atuais, usando só o histórico fornecido.
function previsaoCoerente(p, grupo) {
  if (!p || grupo.consideradas.length + grupo.revisar.length !== grupo.pesagens.length) return false;
  const { pesoAtual, ultimaPesagem: ultima } = p;
  if (pesoAtual !== null && (!Number.isFinite(pesoAtual) || pesoAtual < 0 || pesoArmazenado(pesoAtual) !== pesoAtual)) return false;
  if (grupo.pesoCadastro !== undefined && grupo.pesoCadastro !== pesoAtual) return false;
  if (ultima !== null && (p.idLocalCadastro !== undefined || !objeto(ultima) ||
      validarCamposPermitidos(ultima, ["data_pesagem", "peso_kg"]).erro ||
      !Number.isFinite(ultima.peso_kg) || ultima.peso_kg <= 0 || pesoArmazenado(ultima.peso_kg) !== ultima.peso_kg ||
      !texto(ultima.data_pesagem) || normalizarDataCalendario(ultima.data_pesagem).valor !== ultima.data_pesagem)) return false;
  const esperada = calcularPrevisao({
    animalId: p.animalId, idLocalCadastro: p.idLocalCadastro, ultima, pesoAtual,
    pendenciaCadastral: grupo.pendenciaCadastral,
  }, grupo.consideradas, grupo.revisar);
  return mesmaPrevisao(esperada, p);
}

function mesmaPrevisao(p, revisada) {
  if (!objeto(revisada)) return false;
  const { consideradas, revisar, determinantes, ...efeito } = p;
  const { consideradas: aceitas, revisar: pendentes, determinantes: decisivas, ...anterior } = revisada;
  return iguais(efeito, anterior) && mesmaCobertura(aceitas, consideradas) &&
    mesmaCobertura(pendentes, revisar) && mesmaCobertura(decisivas, determinantes);
}

function conferirPrevisoes(grupos, resposta, revisadas, erros) {
  const porDestino = new Map();
  for (const g of grupos.values()) {
    if (g.pesagens.length) porDestino.set(g.destino, g);
  }
  const { previsoesPeso, escopoPrevisao } = resposta;
  const semPrevisoes = !porDestino.size && previsoesPeso === undefined && escopoPrevisao === undefined;
  const formatoOficial = Array.isArray(previsoesPeso) && escopoPrevisao === "REQUISICAO_ATUAL";
  if (!semPrevisoes && !formatoOficial) erros.push("PREVISOES_OFICIAIS_INVALIDAS");
  if (formatoOficial) {
    for (const p of previsoesPeso) {
      const g = porDestino.get(p?.animalId ?? p?.idLocalCadastro);
      if (!g || !objeto(p) || (Object.hasOwn(p, "animalId") ? !idValido(p.animalId) ||
          Object.hasOwn(p, "idLocalCadastro") : !texto(p.idLocalCadastro))) {
        erros.push("PREVISAO_SEM_DESTINO");
        continue;
      }
      if (g.previsao !== undefined) {
        erros.push("PREVISAO_REPETIDA");
        g.previsao = null;
      } else g.previsao = p;
    }
  }
  const oficialOrfa = erros.includes("PREVISAO_SEM_DESTINO");
  if (revisadas instanceof Map) {
    for (const destino of revisadas.keys()) {
      if (!porDestino.has(destino)) erros.push("PREVISAO_REVISADA_SEM_DESTINO");
    }
  } else if (porDestino.size || revisadas !== undefined) erros.push("PREVISOES_REVISADAS_INVALIDAS");
  for (const g of porDestino.values()) {
    const p = g.previsao;
    if (p === undefined) erros.push("PREVISAO_AUSENTE");
    const temRevisao = revisadas instanceof Map && revisadas.has(g.destino);
    if (!temRevisao) erros.push("PREVISAO_REVISADA_AUSENTE");
    const coerente = !oficialOrfa && previsaoCoerente(p, g);
    const atual = coerente && temRevisao && mesmaPrevisao(p, revisadas.get(g.destino));
    const selecaoPendente = g.pesagens.some(s => s.classificacao !== "APTO_CRIACAO");
    for (const s of g.pesagens) {
      if (!coerente) {
        insuficiente(s, "PREVISAO_INCOMPATIVEL");
        continue;
      }
      if (!atual) impedir(s, "EXIGE_REVISAO", "PREVISAO_ALTERADA");
      if (p.codigo !== "PREVISTA") impedir(s, "EXIGE_REVISAO", p.codigo);
      if (selecaoPendente) impedir(s, "EXIGE_REVISAO", "GRUPO_PESO_PENDENTE");
      for (const a of p.avisos) if (avisosBloqueantes.has(a)) impedir(s, "EXIGE_REVISAO", a);
      if (atual && p.codigo === "PREVISTA" && !selecaoPendente) {
        s.efeitos.push({ tipo: "PESO_ATUAL", pesoAtual: p.pesoAtual, pesoPrevisto: p.pesoPrevisto,
          origem: p.origem, avisos: [...p.avisos], exigeAceite: p.alteraPeso });
      }
    }
  }
}

// Escopo restrito a uma seleção de conferência. Somente o chamador interno
// fornece fotografias oficiais e contexto. Não há autenticação ou I/O aqui.
function avaliarElegibilidade(itens, oficial, contexto) {
  const erro = validarEstrutura(itens, oficial, contexto);
  const saidas = Array.from(Array.isArray(itens) ? itens : [], i => ({
    idLocal: texto(i?.idLocal) ? i.idLocal : null, tipo: texto(i?.tipo) ? i.tipo : null,
    brinco: normalizarNumeroBrinco(i?.numero_brinco).valor ?? null,
    classificacao: i?.ignorado === true ? "IGNORADO" : "APTO_CRIACAO",
    motivos: [], dependencias: [], efeitos: [],
  }));
  if (erro) {
    for (const s of saidas) if (s.classificacao !== "IGNORADO") insuficiente(s, erro);
    return resultado(saidas, [erro]);
  }

  const respostas = new Map(oficial.resultado.itens.map(r => [r.idLocal, r]));
  const grupos = new Map();
  const animais = new Map();
  const cadastros = [], eventos = [];
  for (const s of saidas) {
    if (s.classificacao === "IGNORADO") continue;
    const r = respostas.get(s.idLocal);
    const chave = s.brinco ?? Symbol();
    if (!grupos.has(chave)) grupos.set(chave, { cadastros: [], pesagens: [], consideradas: [], revisar: [] });
    const g = grupos.get(chave);
    if (r.codigo === "ANIMAL_ENCONTRADO" || r.codigo === "BRINCO_NAO_ENCONTRADO") {
      const animal = r.animal ?? null;
      if (g.animal !== undefined && !iguais(g.animal, animal)) g.incoerente = true;
      g.animal = animal;
      if (animal) {
        const outro = animais.get(animal.id);
        if (outro && outro !== g) outro.incoerente = g.incoerente = true;
        animais.set(animal.id, g);
      }
    }
    if (s.tipo === "animal") g.cadastros.push(s);
    if (s.tipo === "pesagem" && ["ANIMAL_EXISTENTE", "TEMPORARIO"].includes(r.vinculo?.codigo) && r.pesagem) {
      const destino = r.vinculo.codigo === "TEMPORARIO" ? r.vinculo.idLocalCadastro : r.animal?.id;
      if (g.destino !== undefined && g.destino !== destino) g.incoerente = true;
      g.destino = destino;
      g.pesagens.push(s);
      if (r.pesagem.codigo !== "VALIDA") g.revisar.push(s.idLocal);
    }
    (s.tipo === "animal" ? cadastros : eventos).push([s, oficial.consultados.get(s.idLocal), r, g]);
  }
  for (const args of [...cadastros, ...eventos]) conferirItem(...args, contexto);
  const erros = [];
  conferirPrevisoes(grupos, oficial.resultado, contexto.previsoes, erros);
  return resultado(saidas, erros);
}

module.exports = { avaliarElegibilidade };
