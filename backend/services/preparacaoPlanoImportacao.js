const { identidadeDaRequisicao } = require("../database/contextoRls");
const { converterId, normalizarNumeroBrinco, validarCamposPermitidos } = require("../utils/validacoes");
const { UUID } = require("./supabaseAuth");
const op = require("./operacoesImportacao");
const { digest, exigir } = require("./persistenciaImportacao");

const tiposDecisao = ["leitura","identidade","produto","aplicacao"];
const hash = x => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);
const permitido = (b, campos) => exigir(!validarCamposPermitidos(b,campos).erro,"PEDIDO_INVALIDO");

function contexto(req, propriedadeId, { sessao,revisao }) {
  exigir(typeof sessao === "string" && UUID.test(sessao) && Number.isInteger(revisao) && converterId(revisao),
    "PEDIDO_INVALIDO");
  return { ...identidadeDaRequisicao(req), propriedadeId,sessao,revisao };
}

async function preparar(req, propriedade, b) {
  permitido(b,["sessao","revisao","itens","origens","fotografia"]);
  const c = contexto(req,propriedade,b);
  exigir(Array.isArray(b.itens) && b.itens.length <= 200 && b.itens.length > 0 &&
    Array.isArray(b.origens) && b.origens.length === b.itens.length && hash(b.fotografia), "PEDIDO_INVALIDO");
  const linhas = new Map(), declaracoes = new Map();
  for (const [i,item] of b.itens.entries()) {
    permitido(item,["idLocal","tipo","numero_brinco","dados","incerto","vacinaIncerta","aplicacaoIncerta","ignorado"]);
    const origem = b.origens[i];
    exigir(Array.isArray(origem) && origem.length === 3 && origem.every(Number.isInteger) &&
      origem[0] >= 1 && origem[0] <= 5000 && origem.slice(1).every(n=>n>=0 && n<=15), "PEDIDO_INVALIDO");
    const [linha,sinais,decisoes] = origem;
    linhas.set(item.idLocal,linha);
    declaracoes.set(item.idLocal,{ sinais,decisoes });
  }
  return op.prepararParte(req,{ contexto:c,selecao:{ itens:b.itens },linhas,
    evidencias:{ contexto:c,registros:new Map() } },(resultado,ativos) => {
    const previsoes = new Map();
    for (const p of resultado.previsoesPeso ?? []) {
      for (const id of [...p.consideradas,...p.revisar]) previsoes.set(id,p);
    }
    const vinculos = resultado.itens.map(r=>[r,previsoes.get(r.idLocal) ?? null]);
    exigir(digest([ativos,vinculos]) === b.fotografia,"REVISAO_NECESSARIA");
    const porId = new Map(resultado.itens.map(r=>[r.idLocal,r]));
    const registros = new Map();
    for (const item of ativos) {
      const { idLocal } = item;
      const { sinais,decisoes } = declaracoes.get(idLocal);
      const r = porId.get(idLocal);
      const brinco = normalizarNumeroBrinco(item.numero_brinco).valor;
      const origem = { ...item };
      if (sinais & 1) origem.incerto = true;
      if (sinais & 4) origem.vacinaIncerta = true;
      if (sinais & 8) origem.aplicacaoIncerta = true;
      const exigencias = [], aceitas = [];
      for (const [pos,tipo] of tiposDecisao.entries()) {
        const bit=1<<pos;
        if ((sinais|decisoes)&bit) exigencias.push(tipo);
        if (!(decisoes&bit)) continue;
        aceitas.push({ tipo,idLocal,propriedadeId:propriedade,sessao:c.sessao,revisao:c.revisao,brinco,
          destino:r.animal?.id ?? r.vinculo?.idLocalCadastro,
          ...((bit&12) && { produto:r.vacinacao?.vacina }),
          ...(bit===8 && { data:item.dados?.data_aplicacao }) });
      }
      registros.set(idLocal,{ item,origem,exigencias,decisoes:aceitas,impedimentos:[] });
    }
    return { contexto:c,registros };
  });
}

function abrir(req, propriedade, b) {
  permitido(b,["sessao","revisao","chave","resumos"]);
  return op.abrirPorResumos(req,b.chave,contexto(req,propriedade,b),b.resumos);
}

async function acesso(req, propriedade, id) {
  exigir(typeof id==="string" && UUID.test(id),"PEDIDO_INVALIDO");
  return op.leitura(req,async db=>{
    const o = await op.operacao(db,id);
    exigir(o.propriedade===propriedade,"OPERACAO_INDISPONIVEL");
    return o;
  });
}

module.exports = { preparar,abrir,acesso,permitido,hash };
