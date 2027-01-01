const { comAtorSupabase, identidadeDaRequisicao } = require("../database/contextoRls");
const { operacao } = require("./operacoesImportacao");
const { digest, exigir } = require("./persistenciaImportacao");
const { revalidarParteSalva } = require("./revalidacaoImportacao");
const { detalharParte, evidenciaLote, seloLote } = require("./planoImportacao");
const { UUID } = require("./supabaseAuth");

const TAMANHO_PAGINA = 20;
const MAX_BYTES = 92_000;
const SITUACOES = ["CRIADO", "REFERENCIA_EXISTENTE", "IGNORADO", "REVISAO_NECESSARIA", "NAO_PROCESSADO", "REJEITADO"];

function inteiro(valor, limite) {
  exigir(typeof valor === "string" && /^[1-9][0-9]*$/.test(valor) && Number(valor) <= limite, "PEDIDO_INVALIDO");
  return Number(valor);
}

function pedido(id, query) {
  exigir(UUID.test(id) && Object.keys(query).every(k => ["pagina","versao","lote"].includes(k)), "PEDIDO_INVALIDO");
  const { pagina = "1", versao, lote } = query;
  exigir(versao === undefined || (typeof versao === "string" && /^[0-9a-f]{64}$/.test(versao)), "PEDIDO_INVALIDO");
  return { pagina: inteiro(pagina, 15001), versao, lote: lote === undefined ? null : inteiro(lote, 5000) };
}

async function controle(db, o) {
  const { rows: [c] } = await db.query(`SELECT bovitrack_app.revisao_superada($1) AS superada,
    (SELECT count(*)::int FROM bovitrack_app.autorizacoes_lote WHERE operacao=$1) AS selos,
    (SELECT count(*)::int FROM bovitrack_app.importacao_lotes WHERE operacao=$1) AS partes,
    (SELECT count(*)::int FROM bovitrack_app.importacao_itens WHERE operacao=$1 AND $2='PREPARANDO') AS anexados,
    (SELECT count(DISTINCT numero)::int FROM bovitrack_app.resumo_lotes_importacao WHERE operacao=$1) AS resumidas,
    coalesce(max(numero),0) AS ultimo, count(*)::int AS confirmados
    FROM bovitrack_app.execucao_lotes WHERE operacao=$1`, [o.id,o.estado]);
  exigir(c.ultimo === c.confirmados && c.ultimo <= o.manifesto.length);
  const estado = o.encerrada_em ? o.estado : o.vencida ? "EXPIRADA" : c.superada ? "SUPERADA" :
    o.estado !== "CONFIRMADA" ? o.estado : c.selos !== o.manifesto.length ? "NOVA_AUTORIZACAO_NECESSARIA" :
    c.ultimo === o.manifesto.length ? "CONCLUIDA" : c.ultimo ? "PARCIAL" : "AUTORIZADA";
  return { ...c, estado };
}

async function revisarProximo(db, req, o, numero) {
  const parte = await revalidarParteSalva(db, identidadeDaRequisicao(req), o.id, numero);
  const detalhes = detalharParte(o, parte);
  const { rows: [p] } = await db.query(`SELECT p.id, p.nome, a.selo FROM propriedades p
    JOIN bovitrack_app.autorizacoes_lote a ON a.operacao=$1 AND a.numero=$2
    WHERE p.id=$3 AND p.usuario_id=$4`, [o.id, numero, o.propriedade, o.titular]);
  exigir(p);
  const { selo, ...propriedade } = p;
  const pendencias = detalhes.registros.filter(i =>
    !["APTO_CRIACAO","REFERENCIA_EXISTENTE","IGNORADO"].includes(i.classificacao)).map(i => ({
    idLocal: i.idLocal, classificacao: i.classificacao === "REJEITADO" ? "REJEITADO" : "REVISAO_NECESSARIA",
    motivos: i.motivos,
  }));
  const revisar = Boolean(pendencias.length || parte.parecer.errosEstruturais.length ||
    selo !== seloLote(o, propriedade, numero, evidenciaLote(parte, detalhes)));
  return { revisar, pendencias };
}

// A união tem uma linha por candidato. Para lotes com recibo, somente ele
// determina o resultado. A preparação retida acrescenta posição, linha e brinco.
const CANDIDATOS = `WITH candidatos AS (
  SELECT e.numero, t.posicao, r->>'idLocal' AS "idLocal", r->>'tipo' AS tipo,
    r->>'classificacao' AS classificacao, r->'animalId' AS "animalId", r->'registroId' AS "registroId",
    r->'motivos' AS motivos, i.linha, i.brinco, i.dependencia, e.concluido_em AS "concluidoEm"
    FROM bovitrack_app.execucao_lotes e
    CROSS JOIN LATERAL jsonb_array_elements(e.resultado->'itens') WITH ORDINALITY AS t(r,posicao)
    LEFT JOIN bovitrack_app.importacao_itens i ON i.operacao=e.operacao AND i.numero=e.numero AND i.posicao=t.posicao
    WHERE e.operacao=$1 AND ($4::int IS NULL OR e.numero=$4)
  UNION ALL
  SELECT i.numero,i.posicao,i.id_local,i.tipo,
    CASE WHEN i.ignorado THEN 'IGNORADO' ELSE coalesce(p.classificacao,'NAO_PROCESSADO') END,
    to_jsonb(i.destino), NULL::jsonb, coalesce(p.motivos,'[]'::jsonb),
    i.linha,i.brinco,i.dependencia,NULL::timestamptz
    FROM bovitrack_app.importacao_itens i
    LEFT JOIN jsonb_to_recordset($2::jsonb) AS p("idLocal" text,classificacao text,motivos jsonb)
      ON i.numero=$3 AND i.id_local=p."idLocal"
    WHERE i.operacao=$1 AND i.numero>$5 AND ($4::int IS NULL OR i.numero=$4)
)`;

async function resultado(db, o, c, consulta, proximo, pendencias) {
  const params = [o.id, JSON.stringify(pendencias), proximo, consulta.lote, c.ultimo];
  const { rows: [r] } = await db.query(CANDIDATOS + `, pagina AS (
    SELECT * FROM candidatos ORDER BY numero,posicao LIMIT $6 OFFSET $7
  ), parciais AS (
    SELECT tipo,classificacao,count(*)::int AS quantidade FROM candidatos GROUP BY tipo,classificacao
    UNION ALL
    SELECT r.tipo,CASE WHEN r.ignorado THEN 'IGNORADO' ELSE 'NAO_PROCESSADO' END,r.quantidade
      FROM bovitrack_app.resumo_lotes_importacao r
      WHERE r.operacao=$1 AND r.numero>$5 AND ($4::int IS NULL OR r.numero=$4)
        AND NOT EXISTS (SELECT FROM bovitrack_app.importacao_lotes l
          WHERE l.operacao=r.operacao AND l.numero=r.numero)
  ), contagem AS (
    SELECT tipo,classificacao,sum(quantidade)::int AS quantidade FROM parciais GROUP BY tipo,classificacao
  )
  SELECT (SELECT coalesce(jsonb_agg(p ORDER BY numero,posicao),'[]') FROM pagina p) AS itens,
    (SELECT coalesce(jsonb_agg(t),'[]') FROM contagem t) AS contagem`,
  [...params, TAMANHO_PAGINA+1, (consulta.pagina-1)*TAMANHO_PAGINA]);
  const porSituacao = Object.fromEntries(SITUACOES.map(s => [s,0]));
  const porModalidade = {};
  let candidatos = 0;
  for (const { tipo,classificacao,quantidade } of r.contagem) {
    exigir(Object.hasOwn(porSituacao,classificacao) && ["animal","pesagem","vacinacao","indefinido"].includes(tipo));
    candidatos += quantidade;
    porSituacao[classificacao] += quantidade;
    porModalidade[tipo] ??= { total:0, porSituacao:Object.fromEntries(SITUACOES.map(s => [s,0])) };
    porModalidade[tipo].total += quantidade;
    porModalidade[tipo].porSituacao[classificacao] += quantidade;
  }
  return { totais:{ candidatos, porSituacao, porModalidade },
    pagina:{ numero:consulta.pagina, itens:r.itens.slice(0,TAMANHO_PAGINA), temMais:r.itens.length>TAMANHO_PAGINA } };
}

async function consultarRelatorio(req, propriedade, id, query) {
  const consulta = pedido(id, query);
  return comAtorSupabase(req, async db => {
    const o = await operacao(db, id);
    exigir(o.propriedade === propriedade, "OPERACAO_INDISPONIVEL");
    exigir(consulta.lote === null || consulta.lote <= o.manifesto.length, "PARTE_INESPERADA");
    const c = await controle(db,o);
    const candidato = ["AUTORIZADA","PARCIAL"].includes(c.estado) ? c.ultimo+1 : null;
    const analise = candidato === null ? { revisar:false, pendencias:[] } : await revisarProximo(db,req,o,candidato);
    const proximo = analise.revisar ? null : candidato;
    const acao = analise.revisar || c.estado === "NOVA_AUTORIZACAO_NECESSARIA" ? "NOVA_REVISAO" :
      proximo ? "CONSULTAR_OU_RETOMAR_MESMA_PARTE" : c.estado === "AGUARDA_CONFIRMACAO" ? "CONFIRMAR" :
      c.estado === "PREPARANDO" ? "AGUARDAR_PREPARACAO" : "CONSULTAR_RECIBOS";
    const versao = digest([o.id,o.revisao,c.estado,c.partes,c.anexados,c.resumidas,c.ultimo,analise]);
    if (consulta.versao !== undefined && consulta.versao !== versao) return { codigo:"VERSAO_ALTERADA",versao };
    const { totais,pagina } = await resultado(db,o,c,consulta,candidato,analise.pendencias);
    const loteConsultado = consulta.lote ?? candidato;
    const recuperacao = { ultimo:c.ultimo || null, proximo, loteConsultado, acao,
      loteBloqueado:analise.revisar ? candidato : null,
      resultado:loteConsultado === null ? null : loteConsultado <= c.ultimo ? "CONFIRMADO" : "NAO_COMPROVADO" };
    const relatorio = { operacao:o.id,revisao:o.revisao,estado:c.estado,versao,lotes:o.manifesto.length,
      lotesConcluidos:c.confirmados,lotesSemRecibo:o.manifesto.length-c.confirmados,
      escopoLote:consulta.lote,detalhesDoPlanoDisponiveis:c.partes===o.manifesto.length,
      totaisCompletos:o.estado!=="PREPARANDO" && [c.partes,c.resumidas,c.ultimo].includes(o.manifesto.length),
      totais,recuperacao,pagina };
    exigir(Buffer.byteLength(JSON.stringify(relatorio)) <= MAX_BYTES, "RELATORIO_EXCESSIVO");
    return relatorio;
  }, { leituraConsistente:true });
}

module.exports = { consultarRelatorio };
