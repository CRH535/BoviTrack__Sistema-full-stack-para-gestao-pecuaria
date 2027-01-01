const { isDeepStrictEqual: iguais } = require("node:util");
const { comAtorSupabase, identidadeDaRequisicao } = require("../database/contextoRls");
const { UUID } = require("./supabaseAuth");
const { temAcessoPropriedade } = require("./acessoAnimais");
const { conferirParaRevisao, exportarParte, revalidarParteSalva } = require("./revalidacaoImportacao");
const { digest, exigir, identificacao, validarOperacao, inserirParte, MAX_ITENS, vinculo } = require("./persistenciaImportacao");
const { normalizarNumeroBrinco, validarCamposPermitidos } = require("../utils/validacoes");

const PRAZOS = Object.freeze({ preparando: "24 hours", pendente: "168 hours", recibo: "720 hours" });
const MAX_PARTES = 5000;
const MAX_REGISTROS = 15000;
const MAX_ENVELOPE = 512 * 1024;
const MAX_OPERACAO = 64 * 1024 * 1024;

// Só o backend obtém uma Parte. O manifesto recebe referências a partes
// conferidas, nunca o digest, o total ou o parecer declarado pelo cliente.
const interna = Symbol();
class Parte {
  #dados;
  constructor(revisao, titular, linhas, origem) {
    exigir(origem === interna, "PARTE_INVALIDA");
    this.#dados = exportarParte(revisao, titular, linhas);
  }
  static ler(p, origem) {
    exigir(origem === interna && p instanceof Parte && #dados in p, "PARTE_INVALIDA");
    return p.#dados;
  }
}

function leitura(req, fn) {
  return comAtorSupabase(req, async db => {
    await db.query("SET TRANSACTION READ ONLY");
    return fn(db);
  });
}

async function titularAtual(db, req, propriedade) {
  exigir(await temAcessoPropriedade(propriedade, req.usuario, db), "PROPRIEDADE_INDISPONIVEL");
  const { rows: [p] } = await db.query("SELECT usuario_id FROM propriedades WHERE id=$1", [propriedade]);
  exigir(p, "PROPRIEDADE_INDISPONIVEL");
  return p.usuario_id;
}

// O contexto de autorização vem do middleware. Evidências e linhas vêm da
// revisão interna. A declaração da seleção continua sujeita ao contrato 5.2B.
async function prepararParte(req, fonte, montarEvidencias) {
  const { contexto, selecao, evidencias, linhas } = structuredClone(fonte);
  exigir(Array.isArray(selecao?.itens) && selecao.itens.length <= MAX_ITENS &&
    linhas instanceof Map && linhas.size === selecao.itens.length && evidencias?.registros instanceof Map &&
    evidencias.registros.size <= MAX_ITENS, "VOLUME_INVALIDO");
  exigir(!validarCamposPermitidos(contexto, ["id","perfil","sessionId","propriedadeId","sessao","revisao"]).erro &&
    iguais(contexto, { ...contexto, ...identidadeDaRequisicao(req) }), "CONTEXTO_INCOMPATIVEL");
  // Apenas medida de transporte. A codificação tipada e o digest são
  // calculados separadamente sobre a representação persistível da revisão.
  const envelope = JSON.stringify([contexto, selecao, [...linhas], [...evidencias.registros]]);
  exigir(Buffer.byteLength(envelope) <= MAX_ENVELOPE, "EVIDENCIA_EXCESSIVA");
  return leitura(req, async db => {
    const titular = await titularAtual(db, req, contexto.propriedadeId);
    const revisao = await conferirParaRevisao(db, contexto, selecao, evidencias, montarEvidencias);
    return new Parte(revisao, titular, linhas, interna);
  });
}

function conferirGrupo(itens, numero, ids, grupos, destinos) {
  for (const { item, evidencia } of itens) {
    exigir(!ids.has(item.idLocal), "ID_LOCAL_REPETIDO");
    ids.add(item.idLocal);
    if (item.ignorado) continue;
    const brinco = normalizarNumeroBrinco(item.numero_brinco).valor;
    if (brinco) {
      exigir(!grupos.has(brinco) || grupos.get(brinco) === numero, "GRUPO_DIVIDIDO");
      grupos.set(brinco, numero);
    }
    const destino = evidencia?.resultado.animal?.id;
    if (destino) {
      exigir(!destinos.has(destino) || destinos.get(destino) === brinco, "DESTINO_INCOMPATIVEL");
      destinos.set(destino, brinco);
    }
  }
}

function montarManifesto(partes) {
  exigir(Array.isArray(partes) && partes.length && partes.length <= MAX_PARTES, "MANIFESTO_INVALIDO");
  const ids = new Set(), grupos = new Map(), destinos = new Map();
  const contexto = Parte.ler(partes[0], interna).contexto;
  let bytes = 0;
  const manifesto = Array.from(partes, (p, i) => {
    const parte = Parte.ler(p, interna);
    exigir(iguais(parte.contexto, contexto), "CONTEXTO_INCOMPATIVEL");
    bytes += Buffer.byteLength(JSON.stringify(parte));
    exigir(bytes <= MAX_OPERACAO && ids.size + parte.itens.length <= MAX_REGISTROS, "VOLUME_INVALIDO");
    conferirGrupo(parte.itens, i + 1, ids, grupos, destinos);
    return parte.resumo;
  });
  return { contexto, manifesto, abertura: digest([contexto, manifesto]) };
}

const resumoOperacao = o => ({ id: o.id, estado: o.vencida && !o.encerrada_em ? "EXPIRADA" : o.estado,
  revisao: o.revisao, contrato: o.contrato, partes: o.manifesto.length, plano: o.plano, expiraEm: o.expira_em });
const conferirValidade = o => {
  exigir(!o.vencida && o.estado !== "EXPIRADA", "OPERACAO_EXPIRADA");
  exigir(!o.encerrada_em, "OPERACAO_INVALIDADA");
};

async function operacao(db, id, bloquear = false) {
  const { rows: [o] } = await db.query(`SELECT *, expira_em<=clock_timestamp() AS vencida
    FROM bovitrack_app.importacoes WHERE id=$1${bloquear ? " FOR UPDATE" : ""}`, [id]);
  validarOperacao(o);
  return o;
}

async function abrir(req, chave, partes) {
  return abrirRevisao(req,chave,montarManifesto(partes));
}

// A lista só reserva posições. Cada posição será preenchida com uma Parte
// produzida no servidor e o fechamento verifica o conjunto inteiro.
async function abrirPorResumos(req, chave, escopo, manifesto) {
  exigir(Array.isArray(manifesto) && manifesto.length >= 1 && manifesto.length <= MAX_PARTES &&
    manifesto.every(x => typeof x === "string" && /^[a-f0-9]{64}$/.test(x)) &&
    new Set(manifesto).size === manifesto.length, "MANIFESTO_INVALIDO");
  const titular = await leitura(req,db=>titularAtual(db,req,escopo.propriedadeId));
  const contexto = vinculo(escopo,titular);
  return abrirRevisao(req,chave,{ contexto, manifesto, abertura:digest([contexto,manifesto]) });
}

async function abrirRevisao(req, chave, { contexto:c, manifesto, abertura }) {
  exigir(typeof chave === "string" && UUID.test(chave), "CHAVE_INVALIDA");
  return comAtorSupabase(req, async db => {
    exigir(c.autor === req.usuario.id && c.perfil === req.usuario.perfil &&
      c.titular === await titularAtual(db, req, c.propriedade), "CONTEXTO_INCOMPATIVEL");
    // Serializa a troca de revisão inclusive quando ainda não existe linha.
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [c.autor + ":" + c.propriedade]);
    const { rows: [antiga] } = await db.query(`SELECT id FROM bovitrack_app.importacoes
      WHERE autor=$1 AND propriedade=$2 AND chave=$3`, [c.autor, c.propriedade, chave]);
    if (antiga) {
      const o = await operacao(db, antiga.id, true);
      exigir(o.abertura === abertura, "CHAVE_CONFLITANTE");
      conferirValidade(o);
      return resumoOperacao(o);
    }
    const params = [c.autor, c.propriedade, c.rascunho];
    const { rows: [ultima] } = await db.query(`SELECT revisao FROM bovitrack_app.importacoes
      WHERE autor=$1 AND propriedade=$2 AND rascunho=$3 ORDER BY revisao DESC LIMIT 1 FOR UPDATE`, params);
    exigir(!ultima || ultima.revisao < c.revisao, "REVISAO_OBSOLETA");
    await db.query(`UPDATE bovitrack_app.importacoes SET estado='INVALIDADA',encerrada_em=clock_timestamp()
      WHERE autor=$1 AND propriedade=$2 AND rascunho=$3 AND encerrada_em IS NULL`, params);
    const { rows: [o] } = await db.query(`INSERT INTO bovitrack_app.importacoes
      (autor,propriedade,rascunho,titular,perfil,sessao_ref,chave,contrato,revisao,abertura,manifesto,expira_em)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,clock_timestamp()+$12::interval)
      ON CONFLICT DO NOTHING RETURNING *`, [...params, c.titular, c.perfil, c.sessao_ref, chave,
      c.contrato, c.revisao, abertura, JSON.stringify(manifesto), PRAZOS.preparando]);
    exigir(o, "CHAVE_CONFLITANTE");
    return resumoOperacao(o);
  });
}

async function recibos(db, id, numero = null) {
  const { rows } = await db.query(`SELECT numero, resumo, quantidade, ativos, recebido_em FROM bovitrack_app.importacao_lotes
    WHERE operacao=$1 AND ($2::int IS NULL OR numero=$2) ORDER BY numero`, [id, numero]);
  return rows;
}

async function registrarParte(req, id, numero, preparada) {
  const parte = Parte.ler(preparada, interna);
  return comAtorSupabase(req, async db => {
    const o = await operacao(db, id, true);
    conferirValidade(o);
    exigir(Number.isInteger(numero) && numero > 0 && numero <= o.manifesto.length, "PARTE_INESPERADA");
    exigir(iguais(identificacao(o), parte.contexto) && o.manifesto[numero - 1] === parte.resumo, "PARTE_CONFLITANTE");
    const [existente] = await recibos(db, id, numero);
    if (existente) {
      exigir(existente.resumo === parte.resumo);
      return existente;
    }
    exigir(o.estado === "PREPARANDO", "OPERACAO_FECHADA");
    const { rows: [volume] } = await db.query(
      "SELECT coalesce(sum(quantidade),0)::int AS total FROM bovitrack_app.importacao_lotes WHERE operacao=$1", [id]);
    exigir(volume.total + parte.itens.length <= MAX_REGISTROS, "VOLUME_INVALIDO");
    await inserirParte(db, id, numero, parte);
    return (await recibos(db, id, numero))[0];
  });
}

function consultar(req, id) {
  return leitura(req, async db => {
    const o = await operacao(db, id);
    return { ...resumoOperacao(o), recibos: o.vencida || o.encerrada_em ? [] : await recibos(db, id) };
  });
}

// Permite reencontrar o ID após perda da resposta de abertura, mesmo antes
// de reconstruir partes que não chegaram ao servidor.
function consultarPorChave(req, propriedade, chave) {
  return leitura(req, async db => {
    const { rows: [o] } = await db.query(`SELECT *, expira_em<=clock_timestamp() AS vencida
      FROM bovitrack_app.importacoes WHERE autor=$1 AND propriedade=$2 AND chave=$3`,
    [req.usuario.id, propriedade, chave]);
    validarOperacao(o);
    return resumoOperacao(o);
  });
}

function recuperarParte(req, id, numero) {
  return leitura(req, db => revalidarParteSalva(db, identidadeDaRequisicao(req), id, numero));
}

function verificarCompletude(req, id) {
  return leitura(req, async db => {
    const o = await operacao(db, id);
    conferirValidade(o);
    return conferirPartes(db, req, o, revalidarParteSalva);
  });
}

async function conferirPartes(db, req, o, recuperar, acumular) {
  const recebidos = await recibos(db, o.id);
  exigir(recebidos.length === o.manifesto.length && recebidos.every((r,i) =>
    r.numero === i+1 && r.resumo === o.manifesto[i]), "PARTES_INCOMPLETAS");
  const ids = new Set(), grupos = new Map(), destinos = new Map();
  const efeitos = [];
  const totais = { quantidade: 0, ativos: 0, referencias: 0, acoes: 0, ignorados: 0 };
  for (const r of recebidos) {
    const parte = await recuperar(db, identidadeDaRequisicao(req), o.id, r.numero);
    const { parecer, selecao, resultado, resumo } = parte;
    exigir(resumo === r.resumo && parecer.resumo.total === r.quantidade && parecer.resumo.ativos === r.ativos);
    const oficiais = new Map(resultado.itens.map(i => [i.idLocal, i]));
    conferirGrupo(selecao.itens.map(item => ({ item, evidencia: item.ignorado ? null :
      { resultado: oficiais.get(item.idLocal) } })), r.numero, ids, grupos, destinos);
    exigir(!parecer.errosEstruturais.length && parecer.itens.every(i =>
      ["APTO_CRIACAO","REFERENCIA_EXISTENTE","IGNORADO"].includes(i.classificacao)), "REVISAO_NECESSARIA");
    totais.quantidade += r.quantidade;
    totais.ativos += r.ativos;
    totais.referencias += parecer.resumo.referencias;
    totais.ignorados += parecer.resumo.ignorados;
    totais.acoes += Object.values(parecer.resumo.aptos).reduce((a,b) => a+b, 0);
    efeitos.push(digest(parecer));
    acumular?.(parte, r.numero);
  }
  exigir(totais.acoes > 0, "SEM_ACOES");
  const plano = digest([o.abertura, totais, efeitos]);
  exigir(!o.plano || o.plano === plano);
  return { abertura: o.abertura, plano, totais };
}

// A leitura autenticada termina antes da transação de controle. Lotes são
// append-only. Conferir novamente a versão/estado sob lock impede fechar
// uma operação invalidada durante as leituras. Nada aqui executa o plano.
async function fechar(req, id) {
  const verificado = await verificarCompletude(req, id);
  return comAtorSupabase(req, async db => {
    const o = await operacao(db, id, true);
    conferirValidade(o);
    exigir(o.abertura === verificado.abertura);
    if (o.plano) {
      exigir(o.plano === verificado.plano);
      return { ...resumoOperacao(o), totais: verificado.totais };
    }
    const { rows: [fim] } = await db.query(`UPDATE bovitrack_app.importacoes
      SET estado='AGUARDA_CONFIRMACAO',plano=$2,expira_em=clock_timestamp()+$3::interval
      WHERE id=$1 AND estado='PREPARANDO' AND expira_em>clock_timestamp() RETURNING *`,
    [id, verificado.plano, PRAZOS.pendente]);
    exigir(fim, "OPERACAO_INDISPONIVEL");
    return { ...resumoOperacao(fim), totais: verificado.totais };
  });
}

function invalidar(req, id) {
  return comAtorSupabase(req, async db => {
    const o = await operacao(db, id, true);
    if (o.encerrada_em) return resumoOperacao(o);
    const { rows: [fim] } = await db.query(`UPDATE bovitrack_app.importacoes
      SET estado=$2, encerrada_em=least(expira_em,clock_timestamp()) WHERE id=$1 RETURNING *`,
    [id, o.vencida ? "EXPIRADA" : "INVALIDADA"]);
    return resumoOperacao(fim);
  });
}

module.exports = { PRAZOS, prepararParte, abrir, abrirPorResumos, registrarParte, consultar, consultarPorChave,
  resumoDaParte: parte => Parte.ler(parte,interna).resumo,
  recuperarParte, verificarCompletude, fechar, invalidar, leitura, operacao, conferirValidade, conferirPartes };
