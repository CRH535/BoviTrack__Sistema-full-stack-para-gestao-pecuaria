import { projetar } from "./conferencia.js";

const incerta = p => p.codigo === "APLICACAO_INCERTA";
const atual = previa => !previa.desatualizada && !previa.falhas &&
  previa.propriedade && previa.propriedade === previa.rascunho.propriedade;

export function distinguivel(produto, opcoes) {
  // Sem fabricante, a consulta por nome continuaria abrangendo todos os homônimos.
  return !!produto.fabricante && produto.fabricante.length <= 100 && produto.nome.length <= 100 &&
    opcoes.every(o => o === produto || o.nome !== produto.nome || o.fabricante !== produto.fabricante);
}

function mesmoProduto(a, b) {
  return b?.codigo === "IDENTIFICADA" && a.id === b.id && a.nome === b.nome &&
    (a.fabricante ?? null) === (b.fabricante ?? null);
}

function semDuvidaDeAplicacao(item) {
  return { ...item, pendencias: item.pendencias.filter(p => !incerta(p)) };
}

function contexto(item, rascunho) {
  const r = item.conferencia;
  const produto = r?.vacinacao?.vacina;
  const data = item.campos.data_aplicacao;
  // Em conferência parcial, a interface suspende todas as decisões. Uma resposta
  // válida deste lote ainda permite distinguir contexto alterado de mera suspensão.
  const faltaIdentidade = item.identidadePendente && !rascunho.decisoes.has(item.idLocal);
  if (!data || !item.referenciaAnimal || faltaIdentidade || item.vinculoIncerto ||
      item.escolhaInvalidada || produto?.codigo !== "IDENTIFICADA" ||
      !["TEMPORARIO", "ANIMAL_EXISTENTE"].includes(r.vinculo.codigo)) return;
  const enviado = projetar(semDuvidaDeAplicacao(item));
  if (enviado.incerto || enviado.vacinaIncerta || enviado.aplicacaoIncerta ||
      item.pendencias.some(p => p.codigo === "NAO_RECONHECIDO" ||
        (p.campo === "data_aplicacao" && !incerta(p))) ||
      r.vacinacao.pendencias.some(p => !incerta(p) && ["data_aplicacao", "vacina", "fabricante"].includes(p.campo))) return;
  return { sessao: rascunho.sessao, propriedade: rascunho.propriedade, brinco: item.referenciaAnimal,
    tipo: r.vinculo.codigo, animal: r.animal?.id ?? r.vinculo.idLocalCadastro, nome: r.animal?.nome,
    produto, data };
}

function corresponde(a, b) {
  return b && a.sessao === b.sessao && a.propriedade === b.propriedade && a.brinco === b.brinco &&
    a.tipo === b.tipo && a.animal === b.animal && a.nome === b.nome && a.data === b.data &&
    mesmoProduto(a.produto, b.produto);
}

// O rascunho local sempre conserva a dúvida original. Só a projeção enviada pode omiti-la.
export function itensParaConferencia(r) {
  if (!r.aplicacoes.size) return r.local.itens;
  return r.local.itens.map(i => {
    const a = r.aplicacoes.get(i.idLocal);
    return a && a.sessao === r.sessao && a.propriedade === r.propriedade &&
      a.brinco === i.referenciaAnimal && a.data === i.campos.data_aplicacao ? semDuvidaDeAplicacao(i) : i;
  });
}

export function decidirAplicacao(previa, id, confirmar) {
  const r = previa.rascunho;
  const aplicacoes = new Map(r.aplicacoes);
  if (confirmar) {
    const item = previa.itens.find(i => i.idLocal === id);
    if (!atual(previa) || !item?.podeConfirmarAplicacao || item.identidadePendente || item.escolhaPendente) return r;
    const alvo = contexto(item, r);
    if (!alvo) return r;
    aplicacoes.set(id, alvo);
  } else if (!aplicacoes.delete(id)) return r;
  return { ...r, aplicacoes };
}

export function revisarVacinacoes(previa, itens) {
  const r = previa.rascunho;
  const aplicacoes = new Map(r.aplicacoes);
  const escolhas = new Map(r.escolhas);
  let mudou = false;
  const conferida = atual(previa);
  for (const [indice, original] of itens.entries()) {
    if (original.ignorado || original.tipo !== "vacinacao") continue;
    const item = { ...original };
    itens[indice] = item;
    const id = item.idLocal;
    const v = item.conferencia?.vacinacao;
    const escolha = escolhas.get(id);
    if (escolha) {
      if (!escolha.invalidada && v && (!mesmoProduto(escolha, v.vacina) ||
          escolha.sessao !== r.sessao || escolha.propriedade !== r.propriedade)) {
        escolhas.set(id, { ...escolha, invalidada: true });
        mudou = true;
      }
      item.escolhaInvalidada = !!escolhas.get(id).invalidada;
      item.escolhaPendente = item.escolhaInvalidada || !conferida || !v;
      item.escolhaConfirmada = !item.escolhaPendente;
    }
    const anterior = aplicacoes.get(id);
    if (!anterior && !item.pendencias.some(incerta)) continue;
    const alvo = contexto(item, r);
    if (anterior && v && (!corresponde(anterior, alvo) || v.aplicacao !== "INFORMADA" ||
        v.pendencias.some(incerta) || !["VALIDA", "REVISAR", "PENDENTE"].includes(v.codigo))) {
      aplicacoes.delete(id);
      mudou = true;
    }
    const liberada = conferida && alvo && !item.identidadePendente && !item.escolhaPendente;
    item.aplicacaoConfirmada = !!(aplicacoes.has(id) && liberada);
    item.aplicacaoAConferir = aplicacoes.has(id) && !item.aplicacaoConfirmada;
    item.podeConfirmarAplicacao = !!(liberada && !aplicacoes.has(id) &&
      ["INCERTA", "INFORMADA"].includes(v.aplicacao));
    if (item.aplicacaoConfirmada) item.pendencias = item.pendencias.filter(p => !incerta(p));
    else if (!item.pendencias.some(incerta)) {
      item.pendencias = [...item.pendencias, ...r.local.itens[indice].pendencias.filter(incerta)];
    }
  }
  return mudou ? { ...r, aplicacoes, escolhas } : r;
}
