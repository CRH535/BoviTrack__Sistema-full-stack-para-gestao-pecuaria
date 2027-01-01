const { normalizarPesagem } = require("../utils/validacoes");
const { ORDEM_ULTIMA_PESAGEM } = require("./pesoAtual");

const CAMPOS_PESAGEM = ["data_pesagem", "peso_kg", "tipo_pesagem", "metodo", "observacao"];

// PostgreSQL guarda pesos positivos como NUMERIC(10,2). Deslocar a vírgula
// em decimal evita perder a meia unidade em valores como 1.005.
function pesoArmazenado(peso) {
  if (peso == null) return null;
  const [mantissa, expoente = 0] = String(peso).split("e");
  return Math.round(Number(`${mantissa}e${Number(expoente) + 2}`)) / 100;
}

function avaliar(item) {
  const { valor, erros } = normalizarPesagem(item.dados, { detalhar: true });
  // Algumas mensagens legadas estão em Latin-1. Corrigir só na prévia,
  // sem mudar o contrato das rotas individuais.
  const pendencias = Object.entries(erros).map(([campo, mensagem]) => ({
    campo, codigo: "CAMPO_INVALIDO", mensagem: mensagem.includes("Ã")
      ? Buffer.from(mensagem, "latin1").toString("utf8") : mensagem,
  }));
  const peso = pesoArmazenado(valor.pesoKg);
  const avisos = [];
  if (peso !== null && peso !== valor.pesoKg) {
    avisos.push({ codigo: "PESO_ARREDONDADO", mensagem: "A gravação usaria duas casas decimais.", pesoKg: peso });
  }
  const pesagem = { codigo: pendencias.length ? "INVALIDA" : "VALIDA", pendencias, avisos };
  const tipo = valor.tipoPesagem || null;
  const tipoAusente = item.dados.tipo_pesagem == null ||
    (typeof item.dados.tipo_pesagem === "string" && !tipo);
  const comparavel = !erros.data_pesagem && !erros.peso_kg && !erros.metodo &&
    (!erros.tipo_pesagem || tipoAusente);
  return { idLocal: item.idLocal, data: valor.dataPesagem, peso, tipo, metodo: valor.metodo, comparavel, pesagem };
}

// No máximo uma última pesagem por animal e uma amostra por combinação
// de tipo/método para as chaves solicitadas. Nenhum histórico de temporários.
async function buscarHistorico(cliente, propriedadeId, grupos) {
  const ids = [];
  const chaves = new Map();
  for (const grupo of grupos.values()) {
    if (!grupo.animalId) continue;
    ids.push(grupo.animalId);
    for (const { comparavel, data, peso } of grupo.eventos) {
      if (comparavel) chaves.set(`${grupo.animalId}:${data}:${peso}`, [grupo.animalId, data, peso]);
    }
  }
  if (!ids.length) return;
  const filtros = [...chaves.values()];
  const { rows } = await cliente.query(
    `SELECT a.id AS animal_id, true AS ultima, u.*
       FROM animais a
       CROSS JOIN LATERAL (
         SELECT p.data_pesagem, p.peso_kg, p.tipo_pesagem, p.metodo
           FROM pesagens p WHERE p.animal_id = a.id
          ORDER BY ${ORDEM_ULTIMA_PESAGEM} LIMIT 1
       ) u
      WHERE a.propriedade_id = $1 AND a.id = ANY($2::int[])
      UNION ALL
     SELECT DISTINCT p.animal_id, false, p.data_pesagem, p.peso_kg, p.tipo_pesagem, p.metodo
       FROM unnest($3::int[], $4::date[], $5::numeric[]) AS r(animal_id, data, peso)
       JOIN animais a ON a.id = r.animal_id AND a.propriedade_id = $1
       JOIN pesagens p ON p.animal_id = a.id AND p.data_pesagem = r.data AND p.peso_kg = r.peso`,
    [propriedadeId, ids, filtros.map((c) => c[0]), filtros.map((c) => c[1]), filtros.map((c) => c[2])],
  );
  for (const r of rows) {
    const grupo = grupos.get(r.animal_id);
    const peso = Number(r.peso_kg);
    if (r.ultima) grupo.ultima = { data_pesagem: r.data_pesagem, peso_kg: peso };
    else grupo.historico.push({ data: r.data_pesagem, peso, tipo: r.tipo_pesagem, metodo: r.metodo });
  }
}

// Duas amostras por tipo/método bastam para nunca apontar a própria linha.
// O conjunto de combinações é limitado pelos enums oficiais, inclusive ausências.
function indexar(eventos) {
  const indice = new Map();
  for (const evento of eventos) {
    const chave = `${evento.data}:${evento.peso}`;
    if (!indice.has(chave)) indice.set(chave, new Map());
    const porTipo = indice.get(chave);
    const tipoMetodo = `${evento.tipo}:${evento.metodo}`;
    if (!porTipo.has(tipoMetodo)) porTipo.set(tipoMetodo, []);
    const amostras = porTipo.get(tipoMetodo);
    if (amostras.length < 2) amostras.push(evento);
  }
  return indice;
}

function tiposCompativeis(a, b) {
  return (!a.tipo || !b.tipo || a.tipo === b.tipo) &&
    (!a.metodo || !b.metodo || a.metodo === b.metodo);
}

function comparar(evento, indice) {
  const opcoes = indice.get(`${evento.data}:${evento.peso}`);
  if (!opcoes) return;
  let semelhante;
  for (const amostras of opcoes.values()) {
    const outro = amostras.find((e) => e !== evento);
    if (!outro || !tiposCompativeis(evento, outro)) continue;
    // Priorizar uma correspondência completa. Entre parciais, manter critério estável.
    if (evento.tipo && evento.metodo && outro.tipo && outro.metodo) {
      semelhante = outro;
      break;
    }
    if (!semelhante || `${outro.tipo}:${outro.metodo}` < `${semelhante.tipo}:${semelhante.metodo}`) semelhante = outro;
  }
  if (!semelhante) return;
  const completa = evento.tipo && evento.metodo && semelhante.tipo && semelhante.metodo;
  const aviso = {
    codigo: semelhante.idLocal ? "POSSIVEL_DUPLICIDADE_LOTE" : "POSSIVEL_DUPLICIDADE_HISTORICA",
    comparacao: completa ? "equivalente" : "incompleta",
    mensagem: completa ? "Pesagens equivalentes. Confira se houve duas medições."
      : "Pesagens compatíveis com tipo ou método ausente. Confira os dados.",
  };
  if (semelhante.idLocal) aviso.idLocalRelacionado = semelhante.idLocal;
  else aviso.registro = {
    data_pesagem: semelhante.data, peso_kg: semelhante.peso,
    tipo_pesagem: semelhante.tipo, metodo: semelhante.metodo,
  };
  evento.pesagem.avisos.push(aviso);
}

function prever(grupo) {
  const { eventos } = grupo;
  const locais = eventos.filter((e) => e.comparavel);
  const lote = indexar(locais);
  const historico = indexar(grupo.historico);
  for (const evento of locais) {
    comparar(evento, lote);
    comparar(evento, historico);
  }

  const consideradas = [];
  const revisar = [];
  for (const e of eventos) {
    if (e.pesagem.codigo === "VALIDA" && e.pesagem.avisos.length) e.pesagem.codigo = "REVISAR";
    if (e.pesagem.codigo === "VALIDA") consideradas.push(e);
    else revisar.push(e.idLocal);
  }
  return calcularPrevisao(grupo, consideradas, revisar);
}

// Regra pura compartilhada com a conferência de integridade da seleção.
function calcularPrevisao(grupo, consideradas, revisar) {
  const { ultima, pesoAtual } = grupo;
  const avisos = [];
  if (revisar.length) avisos.push("ITENS_EXCLUIDOS_DA_PREVISAO");
  if (grupo.pendenciaCadastral) avisos.push("REVISAR_CADASTRO");
  let pesoPrevisto = null;
  let determinantes = [];
  let origem = null;
  if (consideradas.length) {
    const data = consideradas.reduce((maior, e) => e.data > maior ? e.data : maior, "");
    if (ultima && ultima.data_pesagem > data) {
      origem = "HISTORICO";
      pesoPrevisto = ultima.peso_kg;
      if (pesoAtual !== pesoPrevisto) avisos.push("RESSINCRONIZACAO_COM_HISTORICO");
    } else {
      const recentes = consideradas.filter((e) => e.data === data);
      determinantes = recentes.map((e) => e.idLocal);
      if (recentes.some((e) => e.peso !== recentes[0].peso)) {
        avisos.push("DESEMPATE_POR_ID_FUTURO");
      } else {
        origem = "IMPORTACAO";
        pesoPrevisto = recentes[0].peso;
        if (ultima?.data_pesagem === data) avisos.push("PRESSUPOE_NOVO_ID_MAIOR");
      }
      if (!ultima && pesoAtual !== null && pesoAtual !== pesoPrevisto) avisos.push("SUBSTITUICAO_PESO_MANUAL");
    }
  }
  const condicionada = revisar.length || grupo.pendenciaCadastral || avisos.includes("PRESSUPOE_NOVO_ID_MAIOR");
  return {
    ...(grupo.animalId ? { animalId: grupo.animalId } : { idLocalCadastro: grupo.idLocalCadastro }),
    codigo: pesoPrevisto === null ? "INDETERMINADA" : condicionada ? "CONDICIONADA" : "PREVISTA",
    pesoAtual, ultimaPesagem: ultima, pesoPrevisto, alteraPeso: pesoPrevisto === null ? null : pesoPrevisto !== pesoAtual,
    origem, consideradas: consideradas.map((e) => e.idLocal), determinantes, revisar, avisos,
  };
}

// A seleção é a da requisição atual. Alterar ou repartir a seleção exige
// recalcular a previsão antes de qualquer confirmação futura.
async function conferirPesagens(cliente, propriedadeId, itens, resultados, contexto) {
  const { referencias, encontrados, cadastros } = contexto;
  const grupos = new Map();
  for (const [i, item] of itens.entries()) {
    if (item.tipo !== "pesagem" || !item.dados) continue;
    const resultado = resultados[i];
    const evento = avaliar(item);
    resultado.pesagem = evento.pesagem;
    const { vinculo, animal } = resultado;
    const existente = vinculo.codigo === "ANIMAL_EXISTENTE";
    if (!existente && vinculo.codigo !== "TEMPORARIO") {
      if (evento.pesagem.codigo === "VALIDA") evento.pesagem.codigo = "VINCULO_PENDENTE";
      continue;
    }
    // Chaves numéricas do banco e strings idLocal nunca colidem.
    const chave = existente ? animal.id : vinculo.idLocalCadastro;
    if (!grupos.has(chave)) {
      const { brinco } = referencias[i];
      const candidatos = cadastros.get(brinco) ?? [];
      const peso = existente ? encontrados.get(brinco).peso : pesoArmazenado(candidatos[0].valor.peso);
      grupos.set(chave, {
        animalId: animal?.id, idLocalCadastro: vinculo.idLocalCadastro,
        pesoAtual: peso == null ? null : Number(peso), ultima: null, historico: [], eventos: [],
        pendenciaCadastral: candidatos.some((c) => c.cadastro.pendencias.length),
      });
    }
    grupos.get(chave).eventos.push(evento);
  }
  await buscarHistorico(cliente, propriedadeId, grupos);
  return Array.from(grupos.values(), prever);
}

module.exports = { CAMPOS_PESAGEM, conferirPesagens, calcularPrevisao, pesoArmazenado, tiposCompativeis };
