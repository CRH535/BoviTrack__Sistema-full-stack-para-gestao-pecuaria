const { createHash, createHmac, randomBytes, timingSafeEqual } = require("node:crypto");
const { tiposCompativeis, pesoArmazenado } = require("./conferenciaPesagens");
const { divergenciasAplicacao } = require("./conferenciaVacinacoes");

const VALIDADE_MS = 5 * 60 * 1000;
const hash = texto => createHash("sha256").update(texto).digest("hex");

class ConflitoEvento extends Error {
  constructor(codigo, mensagem, detalhes) {
    super(mensagem);
    this.corpo = { codigo, mensagem, ...detalhes };
  }
}

function invalidar() {
  throw new ConflitoEvento("CONFIRMACAO_EVENTO_INVALIDA",
    "A confirmação expirou ou os dados mudaram. Revise os dados e envie novamente.");
}

function assinatura(prefixo, contexto) {
  const chave = process.env.CONFIRMACAO_EVENTO_CHAVE;
  if (!/^[a-f0-9]{64}$/i.test(chave || "")) throw new Error("Chave de confirmação indisponível");
  return createHmac("sha256", Buffer.from(chave, "hex"))
    .update("evento-manual-v1:" + prefixo + ":" + JSON.stringify(contexto)).digest();
}

// A linha já passou pelo filtro oficial de animal, data e valor/produto.
// No PUT, retirar da decisão as correspondências que já existiam antes.
function novaColisao(tipo, anterior, linha) {
  if (!anterior || anterior.animal_id !== linha.animal_id) return true;
  if (tipo === "vacinacao") {
    return anterior.vacina_id !== linha.vacina_id || anterior.data_aplicacao !== linha.data_aplicacao;
  }
  return anterior.data_pesagem !== linha.data_pesagem || Number(anterior.peso_kg) !== Number(linha.peso_kg) ||
    !tiposCompativeis({ tipo: anterior.tipo_pesagem, metodo: anterior.metodo }, linha);
}

async function compararPeso(db, animal, dados, id) {
  const peso = pesoArmazenado(dados.pesoKg);
  const { rows } = await db.query(
    `SELECT p.id, p.xmin::text AS versao, p.animal_id, p.data_pesagem, p.peso_kg,
            p.tipo_pesagem AS tipo, p.metodo, o.pesagem IS NOT NULL AS importado
       FROM pesagens p LEFT JOIN bovitrack_app.origens_eventos o ON o.pesagem = p.id
      WHERE p.animal_id = $1 AND p.data_pesagem = $2 AND p.peso_kg = $3
        AND p.id IS DISTINCT FROM $4 ORDER BY p.id`,
    [animal.id, dados.dataPesagem, peso, id]);
  const atual = { data: dados.dataPesagem, peso, tipo: dados.tipoPesagem, metodo: dados.metodo };
  return { atual, linhas: rows.filter(l => tiposCompativeis(atual, l)) };
}

async function compararDose(db, animal, dados, id) {
  const { rows } = await db.query(
    `SELECT v.id, v.xmin::text AS versao, v.animal_id, v.vacina_id, v.data_aplicacao,
            v.proxima_dose, o.vacinacao IS NOT NULL AS importado,
            v.proxima_dose IS DISTINCT FROM $5::date AS dif_dose,
            nullif(btrim(v.observacao), '') IS DISTINCT FROM $6::text AS dif_obs
       FROM vacinacoes v LEFT JOIN bovitrack_app.origens_eventos o ON o.vacinacao = v.id
      WHERE v.animal_id = $1 AND v.data_aplicacao = $2 AND v.vacina_id = $3
        AND v.id IS DISTINCT FROM $4 ORDER BY v.id`,
    [animal.id, dados.data_aplicacao, dados.vacina_id, id, dados.proxima_dose, dados.observacao]);
  return { atual: { data: dados.data_aplicacao, proximaDose: dados.proxima_dose }, linhas: rows };
}

// Só as rotas individuais fornecem este contexto. O animal e o eventual
// evento editado já estão bloqueados e autorizados no mesmo cliente.
async function conferirEventoManual(db, ator, manual, animal, dados, anterior = null, produto = null) {
  const { sessao, operacao, confirmacao } = manual;
  const tipo = produto ? "vacinacao" : "pesagem";
  const id = operacao === "editar" ? anterior.id : null;
  const { atual, linhas } = produto ? await compararDose(db, animal, dados, id)
    : await compararPeso(db, animal, dados, id);
  const conflitos = linhas.filter(l => l.importado && novaColisao(tipo, id ? anterior : null, l));
  if (confirmacao === undefined && !conflitos.length) return;
  if (!sessao) invalidar();

  const identidade = { id: animal.id, propriedade: animal.propriedade_id, titular: animal.usuario_id,
    nome: animal.nome, brinco: animal.numero_brinco };
  // Inclui também as versões de TODOS os equivalentes, inclusive os manuais.
  // Uma nova gravação entre aviso e confirmação exige nova revisão.
  const contexto = [ator.id, ator.perfil, sessao, identidade, tipo, operacao, anterior, produto, dados, linhas];
  if (confirmacao === undefined) {
    const prazo = Date.now() + VALIDADE_MS;
    const prefixo = prazo + "." + randomBytes(16).toString("hex");
    const prova = prefixo + "." + assinatura(prefixo, contexto).toString("hex");
    const existentes = conflitos.map(l => produto ? {
      data: l.data_aplicacao, proximaDose: l.proxima_dose,
      divergencias: divergenciasAplicacao({ proxima_dose: l.dif_dose, observacao: l.dif_obs }),
    } : { data: l.data_pesagem, peso: Number(l.peso_kg), tipo: l.tipo, metodo: l.metodo });
    throw new ConflitoEvento("EVENTO_IMPORTADO_SEMELHANTE",
      "Há um registro semelhante na importação. Confira se houve outro evento.", {
        tipo, operacao, animal: { nome: animal.nome, brinco: animal.numero_brinco },
        ...(produto && { produto: { nome: produto.nome, fabricante: produto.fabricante } }),
        atual, existentes, confirmacao: prova, expiraEm: new Date(prazo).toISOString(),
      });
  }

  if (typeof confirmacao !== "string" || !/^\d{13}\.[0-9a-f]{32}\.[0-9a-f]{64}$/.test(confirmacao)) invalidar();
  const comprovante = hash(confirmacao);
  const usado = () => { throw new ConflitoEvento("CONFIRMACAO_EVENTO_UTILIZADA",
    "Esta confirmação já foi registrada. Consulte o histórico antes de tentar novamente."); };
  const [prazo, nonce, mac] = confirmacao.split(".");
  if (!conflitos.length || Number(prazo) <= Date.now() ||
      !timingSafeEqual(Buffer.from(mac, "hex"), assinatura(prazo + "." + nonce, contexto))) {
    const r = await db.query("SELECT comprovante FROM bovitrack_app.confirmacoes_eventos WHERE comprovante=$1", [comprovante]);
    if (r.rowCount) usado();
    invalidar();
  }
  // A unicidade do comprovante e a gravação de negócio compartilham o commit.
  const consumo = await db.query(
    "INSERT INTO bovitrack_app.confirmacoes_eventos (comprovante, autor) VALUES ($1,$2) ON CONFLICT DO NOTHING",
    [comprovante, ator.id]);
  if (consumo.rowCount !== 1) usado();
}

module.exports = { conferirEventoManual, ConflitoEvento, novaColisao };
