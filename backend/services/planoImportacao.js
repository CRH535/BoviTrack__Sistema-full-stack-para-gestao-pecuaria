const { isDeepStrictEqual } = require("node:util");
const { digest, exigir } = require("./persistenciaImportacao");
const { normalizarDadosAnimal } = require("../utils/validacaoAnimal");
const { pesoArmazenado } = require("./conferenciaPesagens");

function resumoAceites(lista) {
  exigir(Array.isArray(lista) && lista.length <= 15000 && lista.every(v =>
    typeof v === "string" && /^[a-f0-9]{64}$/.test(v)) && new Set(lista).size === lista.length &&
    !lista.includes(undefined), "ACEITES_INVALIDOS");
  return digest([...lista].sort());
}

// A 5.3 não grava uma justificativa textual para a exclusão voluntária.
// Manter a classificação e os motivos efetivamente disponíveis.
function detalharParte(o, { parecer, selecao, linhas, resultado }) {
  const oficiais = new Map(resultado.itens.map(i => [i.idLocal, i]));
  const porDestino = new Map();
  const registros = parecer.itens.map((i, pos) => {
    const r = oficiais.get(i.idLocal);
    const destino = r?.animal?.id ?? r?.vinculo?.idLocalCadastro ?? i.idLocal;
    for (const efeito of i.efeitos) {
      const chave = JSON.stringify([destino, efeito.tipo]);
      const anterior = porDestino.get(chave);
      exigir(!anterior || isDeepStrictEqual(anterior.efeito, efeito), "EFEITO_INCONSISTENTE");
      porDestino.set(chave, { destino, brinco: i.brinco, efeito });
    }
    return { idLocal: i.idLocal, linha: linhas[pos], tipo: i.tipo, brinco: i.brinco,
      classificacao: i.classificacao, motivos: i.motivos, dados: selecao.itens[pos].dados ?? null,
      animal: r?.animal ?? null, vinculo: r?.vinculo ?? null, produto: r?.vacinacao?.vacina ?? null };
  });
  for (const r of registros) {
    if (r.tipo !== "animal" || r.classificacao !== "APTO_CRIACAO" || r.dados?.peso == null) continue;
    const chave = JSON.stringify([r.idLocal, "PESO_ATUAL"]);
    if (porDestino.has(chave)) continue;
    const { valor } = normalizarDadosAnimal({ ...r.dados, numero_brinco: r.brinco, propriedade_id: o.propriedade });
    if (valor.peso != null) porDestino.set(chave, { destino: r.idLocal, brinco: r.brinco,
      efeito: { tipo: "PESO_ATUAL", pesoAtual: null, pesoPrevisto: pesoArmazenado(valor.peso),
        origem: "CADASTRO", avisos: [], exigeAceite: true } });
  }
  const efeitos = Array.from(porDestino.values(), ({ destino, brinco, efeito }) => {
    const novo = typeof destino === "string";
    const detalhe = { destino, brinco, ...efeito, novo, exigeAceite: efeito.exigeAceite || novo };
    return { ...detalhe, aceite: detalhe.exigeAceite ? digest([o.id, o.plano, detalhe]) : null };
  });
  return { registros, efeitos };
}

const condicoes = Object.freeze({ finalidade: "AUTORIZAR_PLANO", versao: 2, gravaAgora: false,
  exigeRevalidacaoNaExecucao: true, politicaDeExecucao: "LOTES_ATOMICOS_SEQUENCIAIS_V1",
  interrupcao: "Se a importação parar, os lotes concluídos serão mantidos. A retomada começa no primeiro lote pendente." });

function evidenciaLote(parte, detalhes) {
  return digest([parte.resumo, digest(parte.parecer), detalhes.efeitos]);
}

// Vincula a fotografia de cada parte ao aceite completo, inclusive à ordem e à política.
function seloLote(o, propriedade, numero, evidencia) {
  return digest([condicoes, o.id, o.abertura, o.revisao, o.plano, o.apresentacao, o.efeitos_aceitos,
    o.aceite_ref, o.expira_em.toISOString(), propriedade, numero, evidencia]);
}

async function calcularPlano(db, req, o, propriedade, recuperar, numero) {
  const { conferirPartes } = require("./operacoesImportacao");
  const existentes = new Set(), exigidos = [], evidencias = [], aceitesPorLote = [];
  let pagina, efeitos = 0, pesagens = 0, vacinacoes = 0, novos = 0;
  const { totais } = await conferirPartes(db, req, o, recuperar, (parte, n) => {
    const detalhes = detalharParte(o, parte);
    evidencias.push(evidenciaLote(parte, detalhes));
    if (numero === n) pagina = { numero, ...detalhes };
    for (const registro of detalhes.registros) if (registro.animal) existentes.add(registro.animal.id);
    const aceitesDaParte = detalhes.efeitos.flatMap(e => e.aceite ? [e.aceite] : []);
    aceitesPorLote.push(aceitesDaParte.length);
    exigidos.push(...aceitesDaParte);
    efeitos += detalhes.efeitos.length;
    const { aptos } = parte.parecer.resumo;
    novos += aptos.animal;
    pesagens += aptos.pesagem;
    vacinacoes += aptos.vacinacao;
  });
  const resumo = { propriedade, operacao: o.id, revisao: o.revisao, contrato: o.contrato,
    plano: o.plano, lotes: o.manifesto.length, expiraEm: o.expira_em.toISOString(), condicoes,
    totais: { ...totais, novos, pesagens, vacinacoes, existentes: existentes.size,
      animaisUnicos: novos + existentes.size, efeitos, aceitesObrigatorios: exigidos.length } };
  const aceites = resumoAceites(exigidos);
  const apresentacao = digest([resumo, o.abertura, aceites]);
  return { resumo, apresentacao, aceites, pagina, evidencias, aceitesPorLote };
}

module.exports = { calcularPlano, detalharParte, resumoAceites, evidenciaLote, seloLote };
