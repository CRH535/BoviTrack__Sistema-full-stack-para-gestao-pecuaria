const { createHmac, randomBytes, timingSafeEqual } = require("node:crypto");
const { comAtorSupabase, identidadeDaRequisicao } = require("../database/contextoRls");
const { leitura, operacao, conferirValidade } = require("./operacoesImportacao");
const { revalidarParteSalva, revalidarParaAceite } = require("./revalidacaoImportacao");
const { estabilizarImportacao } = require("./bloqueiosRebanho");
const { digest, exigir } = require("./persistenciaImportacao");
const { calcularPlano, detalharParte, resumoAceites, seloLote } = require("./planoImportacao");
const { registrarExecucao } = require("./registroExecucao");
const { validarCamposPermitidos } = require("../utils/validacoes");

const VALIDADE_MS = 10 * 60 * 1000;
const hex = v => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const hmac = (chave, mensagem) => createHmac("sha256", chave).update(mensagem).digest();

function chavePlano() {
  const chave = process.env.CONFIRMACAO_IMPORTACAO_CHAVE;
  exigir(hex(chave), "CONFIRMACAO_INDISPONIVEL");
  return Buffer.from(chave, "hex");
}

function assinarDesafio(o, apresentacao, prefixo) {
  // A abertura já vincula autor, sessão, perfil, propriedade, titular, contrato e revisão.
  return hmac(chavePlano(), ["autorizar-importacao-v1", o.id, o.abertura, o.plano,
    apresentacao, prefixo].join(":"));
}

async function obter(db, id, bloquear = false) {
  const o = await operacao(db, id, bloquear);
  const { rows: [escopo] } = await db.query(`SELECT id, nome,
    bovitrack_app.revisao_superada($1) AS superada FROM propriedades WHERE id=$2 AND usuario_id=$3`,
  [id, o.propriedade, o.titular]);
  exigir(escopo, "PROPRIEDADE_INDISPONIVEL");
  exigir(!escopo.superada, "REVISAO_SUPERADA");
  conferirValidade(o);
  exigir(o.estado !== "PREPARANDO", "PREPARACAO_INCOMPLETA");
  return { o, propriedade: { id: escopo.id, nome: escopo.nome } };
}

function validarNumero(o, numero) {
  exigir(Number.isInteger(numero) && numero > 0 && numero <= o.manifesto.length, "PARTE_INESPERADA");
}

// A consulta não emite desafio. Somente uma página acompanha os totais globais.
function apresentar(req, id, numero = 1) {
  return leitura(req, async db => {
    const { o, propriedade } = await obter(db, id);
    validarNumero(o, numero);
    let lote = null;
    const recuperar = async (cliente, identidade, alvo, n) => {
      lote = n;
      return revalidarParteSalva(cliente, identidade, alvo, n);
    };
    try {
      const p = await calcularPlano(db, req, o, propriedade, recuperar, numero);
      return { ...p.resumo, apresentacao: p.apresentacao, pagina: p.pagina, estado: o.estado, pendencias: [] };
    } catch (erro) {
      if (erro.codigo !== "REVISAO_NECESSARIA") throw erro;
      return { operacao: id, propriedade, estado: o.estado, revisao: o.revisao, lotes: o.manifesto.length,
        apresentacao: null, pendencias: [{ codigo: erro.codigo, lote }] };
    }
  });
}

// Para as demais páginas conferir só o lote solicitado. A emissão e o aceite
// sempre recalculam o conjunto inteiro, inclusive o que ficou fora da página.
function detalhar(req, id, numero) {
  return leitura(req, async db => {
    const { o } = await obter(db, id);
    validarNumero(o, numero);
    const parte = await revalidarParteSalva(db, identidadeDaRequisicao(req), id, numero);
    return { operacao: id, revisao: o.revisao, plano: o.plano, numero,
      ...detalharParte(o, parte), pendencias: parte.parecer.errosEstruturais };
  });
}

function emitir(req, id, apresentacao) {
  return leitura(req, async db => {
    const { o, propriedade } = await obter(db, id);
    exigir(o.estado === "AGUARDA_CONFIRMACAO", "OPERACAO_JA_CONFIRMADA");
    const p = await calcularPlano(db, req, o, propriedade, revalidarParteSalva);
    exigir(apresentacao === p.apresentacao, "APRESENTACAO_ALTERADA");
    const atual = await obter(db, id);
    exigir(atual.o.estado === "AGUARDA_CONFIRMACAO" && atual.o.plano === o.plano &&
      atual.propriedade.nome === propriedade.nome, "APRESENTACAO_ALTERADA");
    const prazo = Math.min(Date.now() + VALIDADE_MS, o.expira_em.getTime());
    exigir(prazo > Date.now(), "OPERACAO_EXPIRADA");
    const prefixo = "plano1." + prazo + "." + randomBytes(16).toString("hex");
    const mac = assinarDesafio(o, apresentacao, prefixo);
    return { desafio: prefixo + "." + mac.toString("hex"), expiraEm: new Date(prazo).toISOString() };
  });
}

function tentativa(entrada) {
  exigir(entrada && !validarCamposPermitidos(entrada,
    ["acao","revisao","apresentacao","desafio","aceites","compacto"]).erro &&
    entrada.acao === "AUTORIZAR_PLANO" && Number.isInteger(entrada.revisao) &&
    hex(entrada.apresentacao) && typeof entrada.desafio === "string" &&
    /^plano1\.\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(entrada.desafio), "CONFIRMACAO_INVALIDA");
  const { revisao, apresentacao, desafio } = entrada;
  let efeitos, mapas;
  if (Object.hasOwn(entrada,"compacto")) {
    const { compacto } = entrada;
    exigir(!Object.hasOwn(entrada,"aceites") && !validarCamposPermitidos(compacto,["mapas","efeitos"]).erro &&
      hex(compacto.efeitos) && Array.isArray(compacto.mapas) &&
      compacto.mapas.length >= 1 && compacto.mapas.length <= 5000 &&
      compacto.mapas.every(m => typeof m === "string" && /^[01]{0,200}$/.test(m)) &&
      compacto.mapas.reduce((s,m)=>s+m.length,0) <= 15000, "ACEITES_INVALIDOS");
    mapas = [...compacto.mapas];
    efeitos = compacto.efeitos;
  } else efeitos = resumoAceites(entrada.aceites);
  const recibo = digest({ revisao, apresentacao, desafio, efeitos, ...(mapas && { mapas }) });
  return { revisao, apresentacao, desafio, efeitos, mapas, recibo };
}

function validarDesafio(o, t) {
  exigir(t.revisao === o.revisao, "REVISAO_INCOMPATIVEL");
  const [tipo, prazo, nonce, mac] = t.desafio.split(".");
  exigir(timingSafeEqual(Buffer.from(mac, "hex"),
    assinarDesafio(o, t.apresentacao, [tipo,prazo,nonce].join("."))), "CONFIRMACAO_INVALIDA");
  exigir(Number(prazo) > Date.now(), "CONFIRMACAO_EXPIRADA");
  return Number(prazo);
}

function recibo(o, t) {
  if (t) exigir(t.recibo === o.aceite_ref, "TENTATIVA_INCOMPATIVEL");
  return { estado: o.estado, operacao: o.id, revisao: o.revisao, plano: o.plano,
    apresentacao: o.apresentacao, confirmadaEm: o.confirmada_em.toISOString(), expiraEm: o.expira_em.toISOString() };
}

function consultarAceite(req, id, entrada) {
  const t = entrada === undefined ? null : tentativa(entrada);
  return leitura(req, async db => {
    const { o } = await obter(db, id);
    if (o.estado === "CONFIRMADA") return recibo(o, t);
    if (t) validarDesafio(o, t);
    return { estado: o.estado, operacao: id, revisao: o.revisao, confirmadaEm: null };
  });
}

// No aceite estabilizar o plano inteiro. Na execução, só a parte pendente.
async function estabilizar(db, ator, o, numero = null) {
  const { rows } = await db.query(`SELECT DISTINCT destino,brinco,
    (evidencia #>> '{resultado,vacinacao,vacina,id}')::integer AS vacina
    FROM bovitrack_app.importacao_itens WHERE operacao=$1 AND NOT ignorado
      AND ($2::integer IS NULL OR numero=$2)
      AND (destino IS NOT NULL OR tipo='vacinacao')`, [o.id, numero]);
  await estabilizarImportacao(db, ator, { propriedadeId: o.propriedade, titular: o.titular,
    animais: rows.filter(r => r.destino !== null).map(r => ({ id: r.destino, numero_brinco: r.brinco })),
    produtos: rows.flatMap(r => r.vacina === null ? [] : [r.vacina]) });
}

async function confirmar(req, id, entrada) {
  // Capturar apenas primitivas antes do primeiro await.
  const t = tentativa(entrada);
  return comAtorSupabase(req, async (db, ator) => {
    const { o } = await obter(db, id, true);
    if (o.estado === "CONFIRMADA") return recibo(o, t);
    const prazo = validarDesafio(o, t);
    await estabilizar(db, ator, o);
    const { rows: [propriedade] } = await db.query(
      "SELECT id,nome FROM propriedades WHERE id=$1 AND usuario_id=$2", [o.propriedade, o.titular]);
    exigir(propriedade, "PROPRIEDADE_INDISPONIVEL");
    const p = await calcularPlano(db, req, o, propriedade, revalidarParaAceite);
    exigir(t.apresentacao === p.apresentacao, "APRESENTACAO_ALTERADA");
    // Um bit por efeito obrigatório, na ordem oficial de cada página.
    // Posições extras, páginas ausentes e decisões incompletas são inválidas.
    if (t.mapas) exigir(t.mapas.length === p.aceitesPorLote.length && t.mapas.every((m,i) =>
      m.length === p.aceitesPorLote[i] && !m.includes("0")), "ACEITES_INCOMPATIVEIS");
    exigir(t.efeitos === p.aceites, "ACEITES_INCOMPATIVEIS");
    exigir(prazo > Date.now(), "CONFIRMACAO_EXPIRADA");
    const chave = hmac(chavePlano(), "importacao-sql-v1");
    const assinatura = hmac(chave, ["aceite-sql-v1", o.id, o.abertura, o.plano, o.revisao,
      t.apresentacao, t.efeitos, t.recibo, prazo].join(":"));
    const { rows: [salva] } = await db.query(
      "SELECT bovitrack_app.confirmar_importacao($1,$2,$3,$4,$5,$6,$7) AS confirmada_em",
      [o.id, o.revisao, t.apresentacao, t.efeitos, t.recibo, prazo, assinatura]);
    exigir(salva?.confirmada_em, "REVISAO_NECESSARIA");
    const aceita = { ...o, estado: "CONFIRMADA", apresentacao: t.apresentacao,
      efeitos_aceitos: t.efeitos, aceite_ref: t.recibo, ...salva };
    await registrarExecucao(db, aceita, 0, p.evidencias.map((e, i) => seloLote(aceita, propriedade, i + 1, e)));
    return recibo(aceita);
  });
}

module.exports = { apresentar, detalhar, emitir, confirmar, consultarAceite, estabilizar };
