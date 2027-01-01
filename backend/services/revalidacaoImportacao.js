const { isDeepStrictEqual: iguais } = require("node:util");
const { validarCamposPermitidos, converterId } = require("../utils/validacoes");
const { temAcessoPropriedade } = require("./acessoAnimais");
const { validarLote, conferirLote } = require("./importacaoRebanho");
const { avaliarElegibilidade } = require("./elegibilidadeImportacao");

const LIMITE_BYTES = 92_000;
const texto = v => typeof v === "string" && !!v.trim() && v.isWellFormed() && !v.includes("\0");

function falhar(codigo) {
  throw Object.assign(new Error(codigo), { codigo });
}

// O chamador fornece o cliente de rotaComBanco e identidadeDaRequisicao(req)
// acrescida do escopo interno do rascunho. Nunca receber esse objeto do corpo HTTP.
async function autorizar(cliente, contexto) {
  await cliente.query("SET TRANSACTION READ ONLY");
  return verificarContexto(cliente, contexto, "on");
}

async function verificarContexto(cliente, contexto, somenteLeitura) {
  const { id, perfil, sessionId, propriedadeId, sessao, revisao } = contexto ?? {};
  if (!texto(id) || !texto(sessionId) || !["usuario", "admin"].includes(perfil)) falhar("SESSAO_INVALIDA");
  if (!texto(sessao) || !Number.isInteger(propriedadeId) || !converterId(propriedadeId) ||
      !Number.isInteger(revisao) || !converterId(revisao)) falhar("CONTEXTO_INCOMPATIVEL");

  // Mesmo cliente e mesma transação. Uma resposta parcial não é uma busca sem resultados.
  const leitura = { async query(sql, parametros) {
    const r = await cliente.query(sql, parametros);
    if (!Array.isArray(r?.rows) || r.rowCount !== r.rows.length || !Array.isArray(r.fields) ||
        r.rows.some(row => !r.fields.length || r.fields.some(({ name }) => row?.[name] === undefined))) {
      falhar("CONSULTA_INCOMPLETA");
    }
    return r;
  } };
  const { rows } = await leitura.query(
    `SELECT id, perfil, current_setting('request.jwt.claims', true)::json->>'session_id' AS sessao
       FROM bovitrack_app.ator_atual()
      WHERE current_user = 'bovitrack_api' AND current_setting('transaction_read_only') = $1
        AND row_security_active('propriedades') AND row_security_active('animais')
        AND row_security_active('pesagens') AND row_security_active('vacinacoes') AND row_security_active('vacinas')`,
    [somenteLeitura]);
  if (rows.length !== 1 || rows[0].id !== id || rows[0].perfil !== perfil || rows[0].sessao !== sessionId) {
    falhar("SESSAO_INVALIDA");
  }
  if (!await temAcessoPropriedade(propriedadeId, { id, perfil }, leitura)) falhar("PROPRIEDADE_NAO_ENCONTRADA");
  return leitura;
}

function projetar(selecao) {
  if (validarCamposPermitidos(selecao, ["itens"]).erro || !Array.isArray(selecao.itens) ||
      !selecao.itens.length) falhar("PROJECAO_INVALIDA");
  const ativos = [];
  const estados = new Map();
  for (const item of selecao.itens) {
    if (!item || typeof item !== "object" || Array.isArray(item)) falhar("PROJECAO_INVALIDA");
    const { ignorado = false, ...projecao } = item;
    if (typeof ignorado !== "boolean" || estados.has(item.idLocal)) falhar("PROJECAO_INVALIDA");
    // A seleção já foi clonada. Os ativos têm comparação própria na elegibilidade.
    estados.set(item.idLocal, ignorado ? projecao : false);
    if (!ignorado) ativos.push(projecao);
    else if (item.tipo === "indefinido" ? !texto(item.idLocal) || Object.keys(projecao).length !== 2 :
      validarLote({ itens: [projecao] }).erro) falhar("PROJECAO_INVALIDA");
  }
  const lote = { itens: ativos };
  if (ativos.length && validarLote(lote).erro) falhar("PROJECAO_INVALIDA");
  if (Buffer.byteLength(JSON.stringify(lote), "utf8") > LIMITE_BYTES) falhar("LIMITE_BYTES");
  return { ativos, estados };
}

async function consultar(leitura, escopo, ativos) {
  const { propriedadeId } = escopo;
  const resultado = ativos.length ? await conferirLote(leitura, propriedadeId, ativos) : { itens: [] };
  const consultados = new Map(ativos.map(i => [i.idLocal, i]));
  // A resposta pública de eventos expõe só nome e brinco. Comparar também a
  // identidade cadastral, sem expor esses campos nem alterar o contrato HTTP.
  const ids = new Set(resultado.itens.flatMap(r => r.animal ? [r.animal.id] : []));
  const cadastros = new Map();
  if (ids.size) {
    const { rows } = await leitura.query(
      `SELECT id, numero_brinco, nome, especie, sexo, raca, data_nascimento, mae_id
         FROM animais WHERE propriedade_id = $1 AND id = ANY($2::int[])`, [propriedadeId, [...ids]]);
    for (const a of rows) {
      if (!ids.delete(a.id) || !["nome", "numero_brinco", "especie", "sexo", "raca", "data_nascimento", "mae_id"]
        .every(k => a[k] !== undefined)) falhar("CONSULTA_INCOMPLETA");
      cadastros.set(a.id, a);
    }
    if (ids.size) falhar("CONSULTA_INCOMPLETA");
    for (const { animal } of resultado.itens) {
      if (!animal) continue;
      const a = cadastros.get(animal.id);
      if (a.nome !== animal.nome || a.numero_brinco !== animal.numero_brinco) falhar("CONSULTA_INCONSISTENTE");
    }
  }
  return { oficial: { ...escopo, consultados, resultado }, cadastros };
}

// Somente a conferência e a recuperação autenticada criam revisões.
const origemInterna = Symbol();
class Revisao {
  #dados;
  constructor(dados, origem) {
    if (origem !== origemInterna) falhar("EVIDENCIA_INCOMPLETA");
    this.#dados = dados;
  }
  get resultado() { return structuredClone(this.#dados.oficial.resultado); }
  static ler(anterior, origem) {
    if (origem !== origemInterna || !(anterior instanceof Revisao) || !(#dados in anterior)) falhar("EVIDENCIA_INCOMPLETA");
    return anterior.#dados;
  }
}

function validarOrigem(ativos, registros) {
  if (!(registros instanceof Map) || registros.size !== ativos.length) falhar("EVIDENCIA_INCOMPLETA");
  for (const i of ativos) {
    const e = registros.get(i.idLocal);
    if (!e?.item || !e.origem || e.origem.idLocal !== i.idLocal || e.origem.tipo !== i.tipo ||
        validarLote({ itens: [e.origem] }).erro || !Array.isArray(e.exigencias) ||
        !Array.isArray(e.decisoes) || !Array.isArray(e.impedimentos)) falhar("EVIDENCIA_INCOMPLETA");
    if (!iguais(i, e.item)) falhar("SELECAO_INCOMPATIVEL");
    const exigencias = new Set(e.exigencias);
    if (e.origem.aplicacaoIncerta) exigencias.add("aplicacao");
    if (e.origem.vacinaIncerta) exigencias.add("produto");
    if (e.origem.incerto) exigencias.add("leitura");
    e.exigencias = [...exigencias];
  }
}

// Primeira leitura. Projeção revisada, origem antes da resolução, exigências, decisões individuais
// e impedimentos locais são do chamador confiável, associados à mesma revisão.
async function conferirParaRevisao(cliente, contexto, selecao, evidencias, montarEvidencias) {
  const escopo = structuredClone(contexto);
  const { ativos, estados } = projetar(structuredClone(selecao));
  const leitura = await autorizar(cliente, escopo);
  const dados = await consultar(leitura, escopo, ativos);
  const fonte = montarEvidencias ? montarEvidencias(dados.oficial.resultado, ativos) : evidencias;
  if (!iguais(fonte?.contexto, escopo)) falhar("CONTEXTO_INCOMPATIVEL");
  const registros = structuredClone(fonte.registros);
  validarOrigem(ativos, registros);
  return new Revisao({ ...dados, escopo, estados, registros }, origemInterna);
}

function contextualizar(anterior, atual) {
  const { escopo, registros, oficial, cadastros } = anterior;
  const { itens, previsoesPeso = [] } = oficial.resultado;
  const anteriores = new Map(itens.map(r => [r.idLocal, r]));
  const revisados = new Map();
  for (const r of atual.oficial.resultado.itens) {
    const antes = anteriores.get(r.idLocal);
    if (!antes) falhar("EVIDENCIA_INCOMPLETA");
    const { item, exigencias, decisoes, impedimentos } = registros.get(r.idLocal);
    const motivos = [...impedimentos];
    if (!iguais(cadastros.get(antes.animal?.id), atual.cadastros.get(r.animal?.id))) motivos.push("CADASTRO_ALTERADO");
    // Até a remoção de um aviso exige revisão. Mensagens de apresentação não decidem.
    const detalhe = r.tipo === "animal" ? "cadastro" : r.tipo;
    if (antes.codigo !== r.codigo || !iguais(antes[detalhe], r[detalhe])) motivos.push("CONFERENCIA_ALTERADA");
    revisados.set(r.idLocal, { item, animal: antes.animal ?? null,
      vinculo: antes.vinculo ?? null, produto: antes.vacinacao?.vacina ?? null,
      exigencias, decisoes, impedimentos: motivos });
  }
  const previsoes = new Map(previsoesPeso.map(p => [p.animalId ?? p.idLocalCadastro, p]));
  return { ...escopo, revisados, previsoes };
}

// Segunda leitura. Falhas de I/O ou do contrato interrompem a transação.
// O parecer da elegibilidade vale apenas para este lote e nunca autoriza escrita.
async function revalidarLote(cliente, contexto, selecao, revisaoAnterior) {
  return compararLote(cliente, contexto, selecao, revisaoAnterior, autorizar);
}

async function compararLote(cliente, contexto, selecao, revisaoAnterior, verificar) {
  const escopo = structuredClone(contexto);
  const copia = structuredClone(selecao);
  const { ativos, estados } = projetar(copia);
  const anterior = Revisao.ler(revisaoAnterior, origemInterna);
  const leitura = await verificar(cliente, escopo);
  if (!iguais(escopo, anterior.escopo)) falhar("CONTEXTO_INCOMPATIVEL");
  if (!iguais(estados, anterior.estados)) falhar("SELECAO_INCOMPATIVEL");
  const atual = await consultar(leitura, escopo, ativos);
  return avaliarElegibilidade(copia.itens, atual.oficial, contextualizar(anterior, atual));
}

const { codificar, lerParte } = require("./persistenciaImportacao");

function exportarParte(revisao, titular, linhas) {
  return codificar(structuredClone(Revisao.ler(revisao, origemInterna)), titular, linhas);
}

async function revalidarParteSalva(cliente, identidade, id, numero) {
  await cliente.query("SET TRANSACTION READ ONLY");
  return compararParte(cliente, identidade, id, numero, autorizar);
}

// Exclusivo da transação que já bloqueou a operação e os destinos.
// Os caminhos de consulta continuam exigindo READ ONLY no PostgreSQL.
function revalidarParaAceite(cliente, identidade, id, numero) {
  return compararParte(cliente, identidade, id, numero, (db, escopo) => verificarContexto(db, escopo, "off"));
}

async function compararParte(cliente, identidade, id, numero, verificar) {
  const { selecao, dados, linhas, resumo } = await lerParte(cliente, identidade, id, numero);
  const { estados, ativos } = projetar(selecao);
  validarOrigem(ativos, dados.registros);
  const anterior = new Revisao({ ...dados, estados }, origemInterna);
  const parecer = await compararLote(cliente, dados.escopo, selecao, anterior, verificar);
  return { selecao, linhas, resumo, resultado: anterior.resultado, parecer };
}

module.exports = { conferirParaRevisao, revalidarLote, exportarParte, revalidarParteSalva, revalidarParaAceite };
