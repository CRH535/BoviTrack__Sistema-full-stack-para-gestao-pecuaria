const { createHash } = require("node:crypto");
const { isDeepStrictEqual: iguais } = require("node:util");
const { validarCamposPermitidos } = require("../utils/validacoes");

const VERSAO = 1;
const MAX_ITENS = 500;
const MAX_BYTES = 1024 * 1024;

function exigir(condicao, codigo = "REVISAO_INCONSISTENTE") {
  if (!condicao) throw Object.assign(new Error(codigo), { codigo });
}

const hash = s => createHash("sha256").update(s, "utf8").digest("hex");

// Somente a árvore JSON inequívoca do contrato. Não converter objetos especiais,
// índices esparsos, undefined, NaN, -0 ou Unicode inválido silenciosamente.
function canonico(v, nivel = 0) {
  exigir(nivel < 24, "VALOR_INVALIDO");
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") {
    exigir(Number.isFinite(v) && !Object.is(v, -0) && Math.abs(v) <= Number.MAX_SAFE_INTEGER, "VALOR_INVALIDO");
    return v;
  }
  if (typeof v === "string") {
    exigir(v.isWellFormed() && !v.includes("\0"), "VALOR_INVALIDO");
    return v;
  }
  if (Array.isArray(v)) {
    exigir(Object.keys(v).length === v.length, "VALOR_INVALIDO");
    return Array.from(v, x => canonico(x, nivel + 1));
  }
  exigir(v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype, "VALOR_INVALIDO");
  return Object.fromEntries(Object.keys(v).sort().map(k => [k, canonico(v[k], nivel + 1)]));
}

function digest(v, limite = MAX_BYTES) {
  const json = JSON.stringify(canonico(v));
  exigir(Buffer.byteLength(json) <= limite, "EVIDENCIA_EXCESSIVA");
  return hash("importacao-v" + VERSAO + ":" + json);
}

function vinculo(escopo, titular) {
  return { autor: escopo.id, perfil: escopo.perfil, propriedade: escopo.propriedadeId, titular,
    sessao_ref: hash(escopo.sessionId), rascunho: hash(escopo.sessao), revisao: escopo.revisao, contrato: VERSAO };
}

function identificacao(o) {
  const { autor, perfil, propriedade, titular, sessao_ref, rascunho, revisao, contrato } = o;
  return { autor, perfil, propriedade, titular, sessao_ref, rascunho, revisao, contrato };
}

function validarOperacao(o) {
  exigir(o, "OPERACAO_INDISPONIVEL");
  exigir(o.contrato === VERSAO, "VERSAO_INCOMPATIVEL");
  exigir(o.abertura === digest([identificacao(o), o.manifesto]));
}

function campos(obj, permitidos) {
  exigir(!validarCamposPermitidos(obj, permitidos).erro, "EVIDENCIA_INVALIDA");
}

function validarItem(item) {
  exigir(typeof item.idLocal === "string" && item.idLocal.length <= 64 &&
    (item.numero_brinco == null || typeof item.numero_brinco === "string"), "ITEM_INVALIDO");
  for (const valor of Object.values(item.dados ?? {})) {
    exigir(valor === null || ["number", "string"].includes(typeof valor), "ITEM_INVALIDO");
  }
}

// O item revisado é armazenado uma vez. Guardar a origem separadamente apenas
// quando distinta. A sessão do rascunho nas decisões recebe a mesma pseudonimização.
function codificar({ escopo, estados, registros, oficial, cadastros }, titular, linhas) {
  exigir(linhas instanceof Map && linhas.size === estados.size && estados.size <= MAX_ITENS, "VOLUME_INVALIDO");
  const contexto = vinculo(escopo, titular);
  const { itens: resultados, ...previsoes } = oficial.resultado;
  const porId = new Map(resultados.map(r => [r.idLocal, r]));
  const evidencia = { previsoes, cadastros: [...cadastros].sort(([a], [b]) => a - b) };
  const itens = [];
  for (const [id, ignorado] of estados) {
    const linha = linhas.get(id);
    exigir(Number.isInteger(linha) && linha >= 1 && linha <= 5000, "LINHA_INVALIDA");
    const item = ignorado ? { ...ignorado, ignorado: true } : oficial.consultados.get(id);
    validarItem(item);
    let dados = null;
    if (!ignorado) {
      const e = registros.get(id);
      campos(e, ["item", "origem", "exigencias", "decisoes", "impedimentos"]);
      validarItem(e.origem);
      exigir([...e.exigencias, ...e.impedimentos].every(x => typeof x === "string" && /^[a-zA-Z0-9_]{1,80}$/.test(x)),
        "EVIDENCIA_INVALIDA");
      const decisoes = e.decisoes.map(d => {
        campos(d, ["tipo", "idLocal", "propriedadeId", "sessao", "revisao", "brinco", "destino", "produto", "data"]);
        if (d.produto) campos(d.produto, ["codigo", "id", "nome", "fabricante"]);
        exigir(typeof d.sessao === "string" && d.sessao.isWellFormed(), "DECISAO_INVALIDA");
        const decisao = { ...d, sessao: hash(d.sessao) };
        // A leitura de um cadastro novo exige esta chave na 5.2A. A ausência
        // da chave e null não equivalem a um destino explicitamente indefinido.
        if (d.tipo === "leitura" && Object.hasOwn(d, "destino") && d.destino === undefined) {
          delete decisao.destino;
          decisao.destinoIndefinido = true;
        }
        return decisao;
      });
      dados = { resultado: porId.get(id), exigencias: e.exigencias, impedimentos: e.impedimentos, decisoes,
        ...(!iguais(e.origem, item) && { origem: e.origem }) };
    }
    itens.push({ linha, item, evidencia: dados });
  }
  const conteudo = { contexto, evidencia, itens, ativos: registros.size };
  return { ...conteudo, resumo: digest(conteudo) };
}

async function inserirParte(db, operacao, numero, parte) {
  await db.query(`INSERT INTO bovitrack_app.importacao_lotes
    (operacao,numero,versao,resumo,quantidade,ativos,evidencia) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
  [operacao, numero, VERSAO, parte.resumo, parte.itens.length, parte.ativos, parte.evidencia]);
  const r = await db.query(`INSERT INTO bovitrack_app.importacao_itens(operacao,numero,posicao,linha,item,evidencia)
    SELECT $1,$2,ord,(i->>'linha')::int,i->'item',nullif(i->'evidencia','null'::jsonb)
      FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS t(i,ord)`,
  [operacao, numero, JSON.stringify(parte.itens)]);
  exigir(r.rowCount === parte.itens.length);
}

// A recuperação sempre parte do PostgreSQL com RLS. Nunca deserializar uma
// fotografia fornecida pelo corpo HTTP como se fosse uma revisão do servidor.
async function lerParte(db, identidade, id, numero) {
  const { rows: [l] } = await db.query(`SELECT o.*, l.versao, l.quantidade, l.ativos, l.evidencia, l.resumo
    FROM bovitrack_app.importacoes o JOIN bovitrack_app.importacao_lotes l ON o.id=l.operacao
    WHERE o.id=$1 AND l.numero=$2 AND o.expira_em>clock_timestamp()
      AND o.estado IN ('PREPARANDO','AGUARDA_CONFIRMACAO','CONFIRMADA')`, [id, numero]);
  exigir(l, "PARTE_INDISPONIVEL");
  validarOperacao(l);
  exigir(l.versao === VERSAO, "VERSAO_INCOMPATIVEL");
  const contexto = identificacao(l);
  const escopo = { ...identidade, propriedadeId: l.propriedade, sessao: l.rascunho, revisao: l.revisao };
  exigir(identidade.id === l.autor && identidade.perfil === l.perfil &&
    hash(identidade.sessionId) === l.sessao_ref, "SESSAO_INVALIDA");
  const { rows } = await db.query(`SELECT posicao,linha,item,evidencia FROM bovitrack_app.importacao_itens
    WHERE operacao=$1 AND numero=$2 ORDER BY posicao`, [id, numero]);
  exigir(rows.length === l.quantidade && rows.every((r, i) => r.posicao === i + 1));
  const itens = rows.map(({ linha, item, evidencia }) => ({ linha, item, evidencia }));
  exigir(l.resumo === l.manifesto[numero - 1] &&
    l.resumo === digest({ contexto, evidencia: l.evidencia, itens, ativos: l.ativos }));
  const registros = new Map(), consultados = new Map();
  const resultado = { ...l.evidencia.previsoes, itens: [] };
  for (const { item, evidencia } of itens) {
    if (item.ignorado) continue;
    const { resultado: r, origem = item, ...resto } = evidencia;
    exigir(r.idLocal === item.idLocal && r.tipo === item.tipo);
    for (const d of resto.decisoes) {
      if (d.destinoIndefinido === true) {
        exigir(d.tipo === "leitura" && !Object.hasOwn(d, "destino"));
        delete d.destinoIndefinido;
        d.destino = undefined;
      }
    }
    resultado.itens.push(r);
    consultados.set(item.idLocal, item);
    registros.set(item.idLocal, { ...resto, item, origem });
  }
  exigir(registros.size === l.ativos);
  const cadastros = new Map(l.evidencia.cadastros);
  exigir(cadastros.size === l.evidencia.cadastros.length);
  return { selecao: { itens: itens.map(i => i.item) }, linhas: itens.map(i => i.linha), resumo: l.resumo,
    dados: { escopo, registros, cadastros, oficial: { ...escopo, consultados, resultado } } };
}

module.exports = { VERSAO, MAX_ITENS, digest, exigir, codificar, validarOperacao, identificacao, inserirParte, lerParte, vinculo };
