import { exigeRevisao, projetar } from "./conferencia.js";
import { revisarVacinacoes } from "./decisoesVacinacao.js";

const estruturais = new Set(["CABECALHO_AMBIGUO", "ESTRUTURA_AMBIGUA", "COLUNAS_IRREGULARES",
  "SEM_CABECALHO", "NAO_RECONHECIDO"]);

export function leituraLiteral(item) {
  return !item.ignorado && item.tipo !== "indefinido" && !!item.referenciaAnimal &&
    item.pendencias.some(p => p.codigo === "BRINCO_INCERTO") &&
    !item.pendencias.some(p => estruturais.has(p.codigo) ||
      (p.campo === "numero_brinco" && p.codigo !== "BRINCO_INCERTO"));
}

export function permiteRevisar(item) {
  return !item.ignorado && item.tipo !== "indefinido" && (item.leituraConfirmada ||
    item.pendencias.some(p => p.codigo === "BRINCO_INCERTO") || item.identidadePendente ||
    item.identidadeConfirmada || item.conflitoCadastro || item.cadastroIgnorado ||
    ["PENDENTE_AMBIGUIDADE", "PENDENTE_IDENTIFICACAO", "PENDENTE_CADASTRO", "SEM_CADASTRO_NO_LOTE"]
      .includes(item.conferencia?.vinculo?.codigo));
}

// Guarda a divergência mostrada, não uma cópia do lote ou da resposta inteira.
export function evidenciaCadastro(item) {
  const cadastro = item.conferencia?.cadastro;
  const comparacoes = cadastro?.comparacoes.filter(c => c.codigo === "DIVERGENTE" && c.campo !== "peso") ?? [];
  const conflitos = (cadastro?.pendencias ?? item.pendencias)
    .filter(p => p.codigo === "CADASTRO_CONFLITANTE" && p.campo !== "peso").map(p => p.campo);
  if (!comparacoes.length && !conflitos.length && cadastro?.codigo !== "IDENTIFICACAO_PENDENTE") return;
  return { idLocal: item.idLocal, linha: item.origem.linha, animalId: item.conferencia?.animal?.id,
    comparacoes, conflitos, campos: item.campos };
}

// Apenas resultados já validados pelo contrato da conferência chegam aqui.
function destinoDoEvento(item, grupo, propriedade, rascunho) {
  const r = item.conferencia;
  const brinco = item.referenciaAnimal;
  if (!r?.vinculo || !brinco || !propriedade || grupo.bloqueado || projetar(item).incerto) return;
  const tipo = r.vinculo.codigo;
  let id, nome;
  if (tipo === "ANIMAL_EXISTENTE") {
    if (r.codigo !== "ANIMAL_ENCONTRADO" || r.animal?.numero_brinco !== brinco ||
        !Number.isInteger(r.animal.id) || r.animal.id <= 0) return;
    ({ id, nome } = r.animal);
  } else if (tipo === "TEMPORARIO") {
    const cadastro = grupo.cadastros[0];
    if (grupo.cadastros.length !== 1 || item.vinculoIncerto || cadastro.pendencias.length || cadastro.avisos.length ||
        cadastro.conferencia?.cadastro?.codigo !== "NOVO_CANDIDATO" ||
        cadastro.idLocal !== r.vinculo.idLocalCadastro ||
        cadastro.conferencia.cadastro.referenciaTemporaria !== cadastro.idLocal) return;
    id = cadastro.idLocal;
    nome = cadastro.campos.nome;
  } else return;
  if (!nome) return;
  return { tipo, id, nome, brinco, propriedade, sessao: rascunho.sessao,
    evidencias: rascunho.evidencias.get(brinco), cadastros: grupo.assinatura };
}

function mesmoDestino(a, b) {
  return !!a && !!b && a.tipo === b.tipo && a.id === b.id && a.nome === b.nome &&
    a.brinco === b.brinco && a.propriedade === b.propriedade && a.sessao === b.sessao &&
    a.evidencias === b.evidencias && a.cadastros === b.cadastros;
}

export function prepararIdentidades(previa) {
  const { itens, propriedade, desatualizada, falhas } = previa;
  let { rascunho } = previa;
  const grupos = new Map();
  const divergencias = new Set(rascunho.divergencias);
  const evidencias = new Map(rascunho.evidencias);
  const decisoes = new Map(rascunho.decisoes);
  const atual = !desatualizada && !falhas;

  for (const item of itens) {
    const brinco = item.referenciaAnimal;
    if (!brinco) continue;
    if (!grupos.has(brinco)) grupos.set(brinco, { cadastros: [], evidencias: [] });
    const grupo = grupos.get(brinco);
    if (item.origem?.ocr) grupo.ocr = true;
    if (item.tipo !== "animal") continue;
    if (item.ignorado) {
      grupo.retirado = true;
      continue;
    }
    grupo.cadastros.push(item);
    const evidencia = evidenciaCadastro(item);
    if (evidencia) {
      item.conflitoCadastro = true;
      grupo.bloqueado = true;
      divergencias.add(brinco);
      grupo.evidencias.push(evidencia);
    }
  }
  let mudou = false;
  for (const [brinco, grupo] of grupos) {
    if (!divergencias.has(brinco) && !grupo.ocr) continue;
    if (grupo.evidencias.length) {
      // Uma nova divergência invalida a decisão do grupo, inclusive em lote parcial.
      evidencias.set(brinco, grupo.evidencias);
      mudou = true;
    }
    grupo.assinatura = JSON.stringify(grupo.cadastros.map(c => [c.idLocal, c.campos, c.conferencia?.cadastro?.comparacoes]));
  }
  if (mudou) rascunho = { ...rascunho, divergencias, evidencias, propriedade: rascunho.propriedade ?? propriedade };
  for (const item of itens) {
    if (item.ignorado || !["pesagem", "vacinacao"].includes(item.tipo)) continue;
    const brinco = item.referenciaAnimal;
    const grupo = grupos.get(brinco);
    if (divergencias.has(brinco) || item.origem?.ocr) {
      const destino = destinoDoEvento(item, grupo, propriedade, rascunho);
      const anterior = decisoes.get(item.idLocal);
      if (anterior && (grupo.bloqueado || (item.conferencia && !mesmoDestino(anterior, destino)))) {
        decisoes.delete(item.idLocal);
      }
      if (atual) item.destinoIdentidade = destino;
      item.previsaoOficial = item.previsao;
    } else if (desatualizada && grupo?.retirado && !grupo.cadastros.length) {
      item.cadastroIgnorado = true;
    }
  }
  if (decisoes.size !== rascunho.decisoes.size) rascunho = { ...rascunho, decisoes };
  return aplicarDecisoes({ ...previa, rascunho });
}

function aplicarDecisoes(previa) {
  const { rascunho } = previa;
  const bloqueadas = new Set();
  const itens = previa.itens.map(item => {
    if (item.ignorado || !["pesagem", "vacinacao"].includes(item.tipo) ||
        (!rascunho.divergencias.has(item.referenciaAnimal) && !item.origem?.ocr)) return item;
    const confirmada = mesmoDestino(rascunho.decisoes.get(item.idLocal), item.destinoIdentidade);
    if (!confirmada && item.previsaoOficial) bloqueadas.add(item.previsaoOficial);
    return { ...item, identidadePendente: !confirmada, identidadeConfirmada: confirmada };
  });
  const revalidado = revisarVacinacoes(previa, itens);
  let revisar = 0;
  for (const item of itens) {
    if (item.previsaoOficial) {
      item.previsaoBloqueada = bloqueadas.has(item.previsaoOficial);
      item.previsao = item.previsaoBloqueada ? undefined : item.previsaoOficial;
    }
    if (exigeRevisao(item)) revisar++;
  }
  return { ...previa, rascunho: revalidado, itens, resumo: { ...previa.resumo, revisar } };
}

// A origem delimita o grupo. Nenhum ID oficial é aceito do formulário.
export function decidirIdentidade(previa, origem, ids, confirmar) {
  const alvos = new Set(ids);
  const { rascunho } = previa;
  const inicial = previa.itens.find(i => i.idLocal === origem && !i.ignorado);
  if (!inicial?.referenciaAnimal || !alvos.size || (confirmar && (previa.desatualizada || previa.falhas))) return previa;
  const decisoes = new Map(rascunho.decisoes);
  let destino;
  for (const i of previa.itens) {
    if (!alvos.has(i.idLocal)) continue;
    if (i.ignorado || i.referenciaAnimal !== inicial.referenciaAnimal) return previa;
    if (confirmar) {
      const opcao = i.destinoIdentidade;
      if (!opcao || !i.identidadePendente || opcao.sessao !== rascunho.sessao ||
          opcao.propriedade !== previa.propriedade || (destino && !mesmoDestino(opcao, destino))) return previa;
      destino = opcao;
      decisoes.set(i.idLocal, opcao);
    } else if (!decisoes.delete(i.idLocal)) return previa;
    alvos.delete(i.idLocal);
  }
  if (alvos.size) return previa;
  return aplicarDecisoes({ ...previa, rascunho: { ...rascunho, decisoes } });
}
