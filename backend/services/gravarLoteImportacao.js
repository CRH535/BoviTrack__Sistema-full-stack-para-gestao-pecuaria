const { exigir } = require("./persistenciaImportacao");
const { ORDEM_ULTIMA_PESAGEM } = require("./pesoAtual");
const { criarAnimal } = require("./criarAnimal");
const { criarPesagem } = require("./criarPesagem");
const { criarVacinacao } = require("./criarVacinacao");
const { pesoArmazenado } = require("./conferenciaPesagens");

function idOficial(valor) {
  return Number.isInteger(valor) && valor > 0 && valor <= 2147483647;
}

function valorPeso(valor) {
  if (valor === null || valor === undefined) return null;
  const numero = typeof valor === "number" ? valor : Number(valor);
  exigir(Number.isFinite(numero) && pesoArmazenado(numero) === numero, "REVISAO_NECESSARIA");
  return numero;
}

function resultadoItem(registro, animalId, registroId) {
  return { idLocal: registro.idLocal, tipo: registro.tipo,
    classificacao: registro.classificacao === "APTO_CRIACAO" ? "CRIADO" : registro.classificacao,
    motivos: [...registro.motivos], animalId: animalId ?? null, registroId: registroId ?? null };
}

async function conferirEfeitos(db, detalhes, previsoes, animais, retornos) {
  const esperados = [];
  for (const efeito of detalhes.efeitos) {
    if (efeito.tipo !== "PESO_ATUAL") continue;
    const animalId = typeof efeito.destino === "string" ? animais.get(efeito.destino) : efeito.destino;
    exigir(idOficial(animalId), "REVISAO_NECESSARIA");
    esperados.push({ efeito, animalId });
  }
  if (!esperados.length) return [];
  const ids = [...new Set(esperados.map(e => e.animalId))];
  const { rows } = await db.query(
    `SELECT a.id AS animal_id, a.peso AS peso_atual,
            p.id AS pesagem_id, p.data_pesagem, p.peso_kg AS peso_pesagem
       FROM animais a
       LEFT JOIN LATERAL (
         SELECT p.id, p.data_pesagem, p.peso_kg
           FROM pesagens p WHERE p.animal_id = a.id
          ORDER BY ${ORDEM_ULTIMA_PESAGEM} LIMIT 1
       ) p ON true
      WHERE a.id = ANY($1::int[]) ORDER BY a.id`, [ids]);
  exigir(rows.length === ids.length, "REVISAO_NECESSARIA");
  const porAnimal = new Map(rows.map(row => [Number(row.animal_id), row]));
  const saida = [];
  for (const { efeito, animalId } of esperados) {
    const atual = porAnimal.get(animalId);
    const esperado = valorPeso(efeito.pesoPrevisto);
    exigir(atual && valorPeso(atual.peso_atual) === esperado, "REVISAO_NECESSARIA");
    let pesagemId = null;
    if (efeito.origem === "IMPORTACAO" || efeito.origem === "HISTORICO") {
      exigir(idOficial(Number(atual.pesagem_id)) &&
        valorPeso(atual.peso_pesagem) === esperado, "REVISAO_NECESSARIA");
      pesagemId = Number(atual.pesagem_id);
      const previsao = previsoes.get(efeito.destino);
      exigir(previsao && previsao.origem === efeito.origem, "REVISAO_NECESSARIA");
      if (efeito.origem === "IMPORTACAO") {
        exigir(Array.isArray(previsao.determinantes) && previsao.determinantes.length > 0,
          "REVISAO_NECESSARIA");
        const determinantes = previsao.determinantes.map(id => retornos.get(id));
        exigir(determinantes.every(idOficial) && pesagemId === Math.max(...determinantes),
          "REVISAO_NECESSARIA");
      } else {
        exigir(previsao.ultimaPesagem && atual.data_pesagem === previsao.ultimaPesagem.data_pesagem &&
          valorPeso(atual.peso_pesagem) === valorPeso(previsao.ultimaPesagem.peso_kg),
        "REVISAO_NECESSARIA");
      }
    } else exigir(efeito.origem === "CADASTRO", "REVISAO_NECESSARIA");
    saida.push({ destino: efeito.destino, animalId, pesoPrevisto: esperado,
      pesoEfetivo: valorPeso(atual.peso_atual), origem: efeito.origem,
      ...(pesagemId === null ? {} : { pesagemId }) });
  }
  return saida;
}

async function gravarLote(db, ator, o, parte, detalhes) {
  exigir(db && typeof db.query === "function" && ator && o, "REVISAO_NECESSARIA");
  const animais = new Map(), pesagens = new Map();
  const cadastros = detalhes.registros.filter(r => r.tipo === "animal" && r.classificacao === "APTO_CRIACAO")
    .sort((a, b) => a.brinco.localeCompare(b.brinco));
  for (const r of cadastros) {
    const { animal } = await criarAnimal(db, ator, { ...r.dados, numero_brinco: r.brinco, propriedade_id: o.propriedade });
    exigir(idOficial(animal.id) && animal.numero_brinco === r.brinco && animal.propriedade_id === o.propriedade,
      "REVISAO_NECESSARIA");
    animais.set(r.idLocal, animal.id);
  }

  const itens = [];
  for (const r of detalhes.registros) {
    if (r.classificacao === "IGNORADO") {
      itens.push(resultadoItem(r, null, null));
      continue;
    }
    const animalId = r.animal?.id ?? animais.get(r.tipo === "animal" ? r.idLocal : r.vinculo?.idLocalCadastro);
    exigir(idOficial(animalId), "REVISAO_NECESSARIA");
    if (r.classificacao === "REFERENCIA_EXISTENTE") {
      exigir(r.tipo === "animal" && r.animal?.id === animalId, "REVISAO_NECESSARIA");
      itens.push(resultadoItem(r, animalId, null));
      continue;
    }
    exigir(r.classificacao === "APTO_CRIACAO", "REVISAO_NECESSARIA");
    let registroId;
    if (r.tipo === "animal") {
      registroId = animais.get(r.idLocal);
    } else if (r.tipo === "pesagem") {
      const { pesagem } = await criarPesagem(db, ator, animalId, r.dados);
      exigir(pesagem.animal_id === animalId, "REVISAO_NECESSARIA");
      registroId = pesagem.id;
      pesagens.set(r.idLocal, registroId);
    } else if (r.tipo === "vacinacao") {
      exigir(idOficial(r.produto?.id), "REVISAO_NECESSARIA");
      const { data_aplicacao, proxima_dose, observacao } = r.dados;
      const { vacinacao } = await criarVacinacao(db, ator, { animal_id: animalId, vacina_id: r.produto.id,
        data_aplicacao, proxima_dose, observacao });
      exigir(vacinacao.animal_id === animalId && vacinacao.vacina_id === r.produto.id, "REVISAO_NECESSARIA");
      registroId = vacinacao.id;
    }
    exigir(idOficial(registroId), "REVISAO_NECESSARIA");
    itens.push(resultadoItem(r, animalId, registroId));
  }
  const previsoes = new Map((parte.resultado.previsoesPeso ?? []).map(p => [p.animalId ?? p.idLocalCadastro, p]));
  const efeitos = await conferirEfeitos(db, detalhes, previsoes, animais, pesagens);
  return { itens, efeitos };
}

module.exports = { gravarLote };
