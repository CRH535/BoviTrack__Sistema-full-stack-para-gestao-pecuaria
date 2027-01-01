const express = require("express");
const { rotaComBanco } = require("../database/contextoRls");
const { validarParametroId } = require("../middleware/validacao");
const { temAcessoPropriedade } = require("../services/acessoAnimais");
const { validarLote, conferirLote } = require("../services/importacaoRebanho");
const { consultarRelatorio } = require("../services/relatorioImportacao");
const operacoes = require("../services/operacoesImportacao");
const aceite = require("../services/confirmacaoImportacao");
const preparacao = require("../services/preparacaoPlanoImportacao");
const { exigir } = require("../services/persistenciaImportacao");
const { executar } = require("../services/execucaoImportacao");

const router = express.Router();
router.param("id", validarParametroId);

router.post("/propriedades/:id/importacao/conferir", rotaComBanco(async (req, res, cliente, responder) => {
  if (req.get("X-Confirmacao-Evento") !== undefined) return responder(400, { mensagem: "Confirmação não aplicável" });
  const lote = validarLote(req.body);
  if (lote.erro) return responder(400, { mensagem: lote.erro });

  await cliente.query("SET TRANSACTION READ ONLY");
  const { id } = req.params;
  if (!(await temAcessoPropriedade(id, req.usuario, cliente))) {
    return responder(404, { mensagem: "Propriedade não encontrada" });
  }

  responder(200, await conferirLote(cliente, id, lote.valor));
}));

router.get("/propriedades/:id/importacao/:operacao/relatorio", async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try {
    const r = await consultarRelatorio(req, Number(req.params.id), req.params.operacao, req.query);
    return res.status(r.codigo === "VERSAO_ALTERADA" ? 409 : 200).json(r);
  } catch (erro) {
    const status = { PEDIDO_INVALIDO:400, PARTE_INESPERADA:400, OPERACAO_INDISPONIVEL:404,
      SESSAO_INVALIDA:401 }[erro.codigo];
    if (status) return res.status(status).json({ codigo:erro.codigo });
    return next(erro);
  }
});

const plano = "/propriedades/:id/importacao/plano";
const recurso = plano + "/:operacao";
const errosDeEntrada = new Set(["PEDIDO_INVALIDO","CHAVE_INVALIDA","MANIFESTO_INVALIDO","VOLUME_INVALIDO",
  "LIMITE_BYTES","PROJECAO_INVALIDA","ACEITES_INVALIDOS","EVIDENCIA_EXCESSIVA","PARTE_INESPERADA",
  "EVIDENCIA_INVALIDA","CONFIRMACAO_INVALIDA","ITEM_INVALIDO","VALOR_INVALIDO","LINHA_INVALIDA"]);
const conflitos = new Set(["REVISAO_NECESSARIA","REVISAO_SUPERADA","REVISAO_INCONSISTENTE","REVISAO_OBSOLETA",
  "APRESENTACAO_ALTERADA","ACEITES_INCOMPATIVEIS","TENTATIVA_INCOMPATIVEL","OPERACAO_JA_CONFIRMADA",
  "OPERACAO_EXPIRADA","OPERACAO_INVALIDADA","CONFIRMACAO_EXPIRADA","PREPARACAO_INCOMPLETA",
  "REVISAO_INCOMPATIVEL","CONTEXTO_INCOMPATIVEL","PARTE_CONFLITANTE","PARTES_INCOMPLETAS","GRUPO_DIVIDIDO",
  "ID_LOCAL_REPETIDO","CHAVE_CONFLITANTE","SEM_ACOES","PARTE_INDISPONIVEL","OPERACAO_FECHADA",
  "PRODUTO_ALTERADO","IDENTIDADE_ALTERADA","DESTINO_INCOMPATIVEL","EFEITO_INCONSISTENTE",
  "CONFIRMACAO_NECESSARIA","LOTE_FORA_DE_ORDEM","NOVA_AUTORIZACAO_NECESSARIA"]);
const transitorios = new Set(["CONFIRMACAO_INDISPONIVEL","FALHA_TRANSITORIA","RESULTADO_DESCONHECIDO"]);

function rotaPlano(fn,{verificarEscopo=true}={}) {
  return async (req,res,next) => {
    res.set("Cache-Control","no-store");
    try {
      if (req.method !== "GET") {
        exigir(req.body && Buffer.byteLength(JSON.stringify(req.body))<=98_000,"VOLUME_INVALIDO");
      }
      const propriedade = Number(req.params.id), id = req.params.operacao;
      if (id !== undefined && verificarEscopo) await preparacao.acesso(req,propriedade,id);
      return res.json(await fn(req,propriedade,id));
    } catch(e) {
      const c = e.codigo;
      const status = errosDeEntrada.has(c) ? 400 : conflitos.has(c) ? 409 :
        ["OPERACAO_INDISPONIVEL","PROPRIEDADE_INDISPONIVEL","PROPRIEDADE_NAO_ENCONTRADA"].includes(c) ? 404 :
        c==="SESSAO_INVALIDA" ? 401 : transitorios.has(c) ? 503 : null;
      if (status) return res.status(status).json({ codigo:status===404 ? "OPERACAO_INDISPONIVEL" : c });
      return next(e);
    }
  };
}

function numeroDaParte(req) {
  const n = req.params.numero;
  exigir(/^[1-9][0-9]{0,3}$/.test(n) && Number(n)<=5000,"PEDIDO_INVALIDO");
  return Number(n);
}
router.post(plano+"/parte",rotaPlano(async (req,p)=>({
  resumo:operacoes.resumoDaParte(await preparacao.preparar(req,p,req.body)),
})));
router.post(plano+"/abrir",rotaPlano((req,p)=>preparacao.abrir(req,p,req.body)));
router.put(recurso+"/partes/:numero",rotaPlano(async (req,p,id)=>{
  const numero = numeroDaParte(req);
  return operacoes.registrarParte(req,id,numero,await preparacao.preparar(req,p,req.body));
}));
router.post(recurso+"/fechar",rotaPlano(async (req,p,id)=>{
  preparacao.permitido(req.body,[]);
  await operacoes.fechar(req,id);
  return aceite.apresentar(req,id);
}));
router.get(recurso+"/paginas/:numero",rotaPlano(async (req,p,id)=>{
  exigir(preparacao.hash(req.query.apresentacao),"PEDIDO_INVALIDO");
  const r = await aceite.detalhar(req,id,numeroDaParte(req));
  exigir(!r.pendencias.length && r.registros.every(i =>
    ["APTO_CRIACAO","REFERENCIA_EXISTENTE","IGNORADO"].includes(i.classificacao)),"REVISAO_NECESSARIA");
  return r;
}));
router.post(recurso+"/desafio",rotaPlano((req,p,id)=>{
  preparacao.permitido(req.body,["apresentacao"]);
  exigir(preparacao.hash(req.body.apresentacao),"PEDIDO_INVALIDO");
  return aceite.emitir(req,id,req.body.apresentacao);
}));
router.post(recurso+"/aceite",rotaPlano((req,p,id)=>{
  exigir(Object.hasOwn(req.body,"compacto"),"ACEITES_INVALIDOS");
  return aceite.confirmar(req,id,req.body);
}));
router.get(recurso+"/aceite",rotaPlano((req,p,id)=>aceite.consultarAceite(req,id)));

const importacao = "/propriedades/:id/importacao";
router.get(importacao+"/operacoes",rotaPlano((req,p)=>operacoes.leitura(req,async db=>{
  const { pagina = "1" } = req.query;
  exigir(Object.keys(req.query).every(k=>k==="pagina") && typeof pagina==="string" &&
    /^[1-9][0-9]{0,3}$/.test(pagina),"PEDIDO_INVALIDO");
  exigir(await temAcessoPropriedade(p,req.usuario,db),"PROPRIEDADE_INDISPONIVEL");
  const { rows } = await db.query(
    "SELECT id AS operacao,revisao,criada_em AS \"criadaEm\",confirmada_em AS \"confirmadaEm\" " +
    "FROM bovitrack_app.importacoes WHERE propriedade=$1 AND confirmada_em IS NOT NULL " +
    "ORDER BY criada_em DESC,id DESC LIMIT 21 OFFSET $2", [p,(Number(pagina)-1)*20]);
  return { operacoes:rows.slice(0,20),temMais:rows.length>20 };
})));

router.post(importacao+"/:operacao/executar",rotaPlano(async (req,p,id)=>{
  preparacao.permitido(req.body,["revisao","numero"]);
  const { revisao,numero } = req.body;
  const { recibo,novo } = await executar(req,id,revisao,numero,{comMetadados:true,propriedadeId:p});
  return { operacao:recibo.operacao,revisao:recibo.revisao,numero:recibo.numero,concluidoEm:recibo.concluidoEm,novo };
},{verificarEscopo:false}));

module.exports = router;
