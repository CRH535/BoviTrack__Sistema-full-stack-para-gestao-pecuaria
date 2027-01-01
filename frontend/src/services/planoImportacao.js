import api from "./api.js";
import { prepararLotes, projetar } from "../utils/importacao/conferencia.js";
import { itensParaConferencia } from "../utils/importacao/decisoesVacinacao.js";
import { exigeLeituraOcr } from "../utils/importacao/origemOcr.js";

const encoder = new TextEncoder();
const base = propriedade => `/propriedades/${propriedade}/importacao/plano`;
const caminho = (propriedade,plano) => base(propriedade)+"/"+plano.operacao;
const hex = s => typeof s==="string" && /^[a-f0-9]{64}$/.test(s);

function falhar(codigo) {
  throw Object.assign(new Error(codigo),{ codigo });
}

function ordenar(v) {
  if (Array.isArray(v)) return v.map(ordenar);
  if (v && typeof v==="object") return Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordenar(v[k])]));
  return v;
}
async function digest(v) {
  const dados = encoder.encode("importacao-v1:"+JSON.stringify(ordenar(v)));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256",dados));
  return Array.from(hash,x=>x.toString(16).padStart(2,"0")).join("");
}

async function prepararPartes(previa,sessao,revisao) {
  const { rascunho } = previa;
  if (previa.desatualizada || previa.falhas || previa.concluidos !== previa.lotes ||
      previa.itens.some(i=>!i.ignorado && (!i.conferencia || i.pendencias.length || i.avisos.length ||
        exigeLeituraOcr(i) || i.identidadePendente || i.escolhaPendente || i.aplicacaoAConferir || i.vinculoIncerto))) {
    falhar("REVISAO_NECESSARIA");
  }
  const { lotes,falhas } = prepararLotes(itensParaConferencia(rascunho));
  if (!lotes.length || falhas.size) falhar("REVISAO_NECESSARIA");
  const porId = new Map(previa.itens.map(i=>[i.idLocal,i]));
  const locais = new Map(rascunho.local.itens.map(i=>[i.idLocal,i]));
  const ignorados = previa.itens.filter(i=>i.ignorado).map(i=>({ idLocal:i.idLocal,tipo:i.tipo,ignorado:true }));
  for(let i=0;i<ignorados.length;i+=200) lotes.push(ignorados.slice(i,i+200));

  return Promise.all(lotes.map(async itens=>{
    const ativos=itens.filter(i=>!i.ignorado);
    const fotografia = await digest([ativos,ativos.map(({ idLocal })=>{
      const i=porId.get(idLocal);
      return [i.conferencia,i.previsaoOficial ?? i.previsao ?? null];
    })]);
    const origens = itens.map(({ idLocal,ignorado })=>{
      const i=porId.get(idLocal);
      if (ignorado) return [i.origem.linha,0,0];
      const local=projetar(locais.get(idLocal));
      const sinais=(local?.incerto || i.leituraConfirmada ? 1 : 0) | (i.identidadePendente || i.identidadeConfirmada ? 2 : 0) |
        (local?.vacinaIncerta || i.escolhaConfirmada ? 4 : 0) | (local?.aplicacaoIncerta ? 8 : 0);
      const decisoes=(i.leituraConfirmada ? 1 : 0) | (i.identidadeConfirmada ? 2 : 0) |
        (i.escolhaConfirmada ? 4 : 0) | (i.aplicacaoConfirmada ? 8 : 0);
      return [i.origem.linha,sinais,decisoes];
    });
    return { sessao,revisao,itens,origens,fotografia };
  }));
}

export async function prepararPlano(previa,propriedade,{signal,progresso,sessao,revisao}) {
  if (previa.propriedade !== String(propriedade)) falhar("REVISAO_NECESSARIA");
  const partes = await prepararPartes(previa,sessao,revisao);
  const url=base(propriedade);
  const resumos=[];
  for (const [i,parte] of partes.entries()) {
    progresso?.(`Conferindo parte ${i+1} de ${partes.length}…`);
    const { data } = await api.post(url+"/parte",parte,{signal});
    if (!hex(data?.resumo)) falhar("RESPOSTA_INCOMPLETA");
    resumos.push(data.resumo);
  }
  const { data:o } = await api.post(url+"/abrir",{ sessao,revisao,chave:crypto.randomUUID(),resumos },{signal});
  if (typeof o?.id !== "string" || o.revisao !== revisao) falhar("RESPOSTA_INCOMPLETA");
  const recurso=url+"/"+o.id;
  for (const [i,parte] of partes.entries()) {
    progresso?.(`Preparando parte ${i+1} de ${partes.length}…`);
    await api.put(recurso+"/partes/"+(i+1),parte,{signal});
  }
  progresso?.("Verificando o plano definitivo…");
  const { data } = await api.post(recurso+"/fechar",{}, {signal});
  if (data?.operacao !== o.id || data.revisao !== revisao || data.lotes !== partes.length) falhar("RESPOSTA_INCOMPLETA");
  return data;
}

export async function detalharPlano(propriedade,plano,numero,{signal}={}) {
  const { data }=await api.get(caminho(propriedade,plano)+"/paginas/"+numero,{
    params:{ apresentacao:plano.apresentacao },signal,
  });
  if (data?.operacao!==plano.operacao || data.revisao!==plano.revisao || data.plano!==plano.plano ||
      data.numero!==numero || !Array.isArray(data.efeitos)) falhar("RESPOSTA_INCOMPLETA");
  return data;
}

export async function emitirPlano(propriedade,plano,{signal}={}) {
  const { data }=await api.post(caminho(propriedade,plano)+"/desafio",{ apresentacao:plano.apresentacao },{signal});
  return data;
}
export async function confirmarPlano(propriedade,plano,entrada,{signal}={}) {
  const { data }=await api.post(caminho(propriedade,plano)+"/aceite",entrada,{signal});
  return data;
}
export async function consultarAceitePlano(propriedade,plano,{signal}={}) {
  const { data }=await api.get(caminho(propriedade,plano)+"/aceite",{signal});
  return data;
}

export async function montarAceites(paginas,aceitos,quantidade) {
  const ids=[],mapas=[];
  for(let i=1;i<=paginas.size;i++){
    const pagina=paginas.get(i);
    if (!pagina) falhar("DECISOES_INCOMPLETAS");
    let marcas="";
    for(const efeito of pagina.efeitos){
      if (efeito.aceite == null) continue;
      if (!hex(efeito.aceite) || !aceitos.has(efeito.aceite)) falhar("DECISOES_INCOMPLETAS");
      ids.push(efeito.aceite);
      marcas+="1";
    }
    mapas.push(marcas);
  }
  if (ids.length!==quantidade || new Set(ids).size!==quantidade || aceitos.size!==quantidade)
    falhar("DECISOES_INCOMPLETAS");
  return { mapas,efeitos:await digest(ids.sort()) };
}
