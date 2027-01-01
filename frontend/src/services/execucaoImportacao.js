import { useCallback, useEffect, useRef, useState } from "react";
import api from "./api.js";

const caminhos = o => `/propriedades/${o.propriedade}/importacao`;
const recurso = o => caminhos(o)+"/"+o.operacao;
const prefixo = o => `bovitrack:importacao:${o.operacao}:${o.revisao}:`;
const codigo = erro => erro?.response?.data?.codigo;
const mudou = erro => erro?.response?.status===409 && codigo(erro)==="VERSAO_ALTERADA";

export async function listarOperacoesImportacao(propriedade,pagina,{signal}={}) {
  const { data } = await api.get(caminhos({propriedade})+"/operacoes",{params:{pagina},signal});
  return data;
}

function marcar(o,n) {
  try { localStorage.setItem(prefixo(o)+n,"1"); } catch { /* A operação ainda pode ser localizada no servidor. */ }
}
function remover(o,n) {
  try { localStorage.removeItem(prefixo(o)+n); } catch { /* A consulta sempre verifica o recibo. */ }
}
function marcadores(o) {
  try {
    const chave = prefixo(o);
    return Object.keys(localStorage).filter(k=>k.startsWith(chave)).map(k=>Number(k.slice(chave.length)))
      .filter(n=>Number.isInteger(n) && n>0 && n<=5000);
  } catch { return []; }
}

async function ler(o,params,signal) {
  const r = (await api.get(recurso(o)+"/relatorio",{params,signal})).data;
  if (r?.operacao!==o.operacao || r.revisao!==o.revisao || typeof r.versao!=="string" ||
      r.escopoLote!==(params.lote ?? null) || r.pagina?.numero!==(params.pagina ?? 1) ||
      !Array.isArray(r.pagina.itens)) throw new Error("Relatório incompatível");
  return r;
}

function podeSeguir(r) {
  return ["AUTORIZADA","PARCIAL"].includes(r?.estado) && r.recuperacao.proximo>0 &&
    r.recuperacao.acao==="CONSULTAR_OU_RETOMAR_MESMA_PARTE";
}
function mensagemFalha(erro) {
  const c = codigo(erro);
  if (["REVISAO_NECESSARIA","REVISAO_SUPERADA","NOVA_AUTORIZACAO_NECESSARIA"].includes(c))
    return "O saldo exige nova revisão. Os lotes já confirmados continuam registrados.";
  if ([401,403,404].includes(erro?.response?.status))
    return "Esta sessão não pode consultar a operação. A indisponibilidade não indica reversão dos lotes confirmados.";
  return "Não foi possível obter o resultado agora. Consulte o estado antes de retomar.";
}

export function useExecucaoImportacao(o) {
  const [relatorio,setRelatorio]=useState(null);
  const [busy,setBusy]=useState(true);
  const [gravando,setGravando]=useState(false);
  const [erro,setErro]=useState("");
  const [pendente,setPendente]=useState(null);
  const [consultado,setConsultado]=useState(false);
  const [atualizado,setAtualizado]=useState(false);
  const [bloqueada,setBloqueada]=useState(false);
  const ativa=useRef(null);
  const memoria=useRef(null);
  const pausa=useRef(false);
  const revisaoExigida=useRef(false);

  const atualizar=useCallback(async signal=>{
    const numeros = [...new Set([memoria.current,...marcadores(o)].filter(Boolean))].sort((a,b)=>a-b);
    const n = numeros[0];
    const parte = n ? await ler(o,{lote:n},signal) : null;
    const geral = await ler(o,{},signal);
    if (signal.aborted) return null;
    // O corte geral é posterior à consulta da parte. Um prefixo confirmado
    // também prova os lotes anteriores, independentemente da resposta perdida.
    const ultimo = geral.recuperacao.ultimo ?? 0;
    for (const numero of numeros) {
      if (numero<=ultimo || (numero===n && parte?.recuperacao.resultado==="CONFIRMADO")) remover(o,numero);
    }
    const incerto = numeros.find(numero=>numero>ultimo) ?? null;
    memoria.current=incerto;
    setPendente(incerto);
    setConsultado(incerto!==null && incerto===n && parte?.recuperacao.resultado==="NAO_COMPROVADO" &&
      geral.recuperacao.proximo===incerto && podeSeguir(geral) && !revisaoExigida.current);
    setRelatorio(geral);
    setAtualizado(true);
    return geral;
  },[o]);

  useEffect(()=>{
    const c=new AbortController();
    ativa.current=c;
    atualizar(c.signal).catch(e=>{if(!c.signal.aborted)setErro(mensagemFalha(e));}).finally(()=>{
      if(!c.signal.aborted){ativa.current=null;setBusy(false);}
    });
    return ()=>{
      c.abort();
      ativa.current?.abort();
    };
  },[atualizar]);

  async function acao(fn) {
    if(ativa.current) return;
    const c=new AbortController();
    ativa.current=c;
    setBusy(true);
    setErro("");
    try { await fn(c.signal); }
    catch(e){
      if(c.signal.aborted) return;
      setAtualizado(false);
      setConsultado(false);
      if (["REVISAO_NECESSARIA","REVISAO_SUPERADA","NOVA_AUTORIZACAO_NECESSARIA"].includes(codigo(e))) {
        revisaoExigida.current=true;
        setBloqueada(true);
        await atualizar(c.signal).catch(()=>{ /* preservar a orientação do servidor */ });
      }
      if(!c.signal.aborted)setErro(mensagemFalha(e));
    }
    finally {
      if(ativa.current===c) ativa.current=null;
      if(!c.signal.aborted){setBusy(false);setGravando(false);}
    }
  }

  function consultar() {
    return acao(atualizar);
  }

  function paginar(pagina) {
    if(!relatorio || !Number.isInteger(pagina) || pagina<1) return;
    return acao(async signal=>{
      try {
        const r=await ler(o,{pagina,versao:relatorio.versao},signal);
        if(!signal.aborted) {setRelatorio(r);setAtualizado(true);}
      } catch(e) {
        if(!mudou(e)) throw e;
        setRelatorio(null);
        await atualizar(signal);
        if(!signal.aborted)setErro("O relatório mudou. A consulta voltou para a primeira página.");
      }
    });
  }

  function executar() {
    if(!atualizado || !podeSeguir(relatorio) || revisaoExigida.current || (pendente!==null && !consultado)) return;
    return acao(async signal=>{
      const repetir = pendente!==null;
      pausa.current=false;
      setGravando(true);
      let r=relatorio;
      while(podeSeguir(r) && !pausa.current && !signal.aborted) {
        const numero=repetir ? pendente : r.recuperacao.proximo;
        if(numero!==r.recuperacao.proximo) return;
        if(marcadores(o).some(n=>n>r.lotesConcluidos && n!==numero)) {
          await atualizar(signal);
          return;
        }
        marcar(o,numero);
        memoria.current=numero;
        setPendente(numero);
        setConsultado(false);
        const {data:recibo}=await api.post(recurso(o)+"/executar",{revisao:o.revisao,numero},{signal});
        if(recibo?.operacao!==o.operacao || recibo.revisao!==o.revisao || recibo.numero!==numero ||
            !Number.isFinite(Date.parse(recibo.concluidoEm)) || typeof recibo.novo!=="boolean")
          throw new Error("Recibo incompatível");
        remover(o,numero);
        memoria.current=null;
        setPendente(null);
        r=await atualizar(signal);
        if(repetir || !recibo.novo || !r || r.lotesConcluidos!==numero ||
            (r.recuperacao.proximo!==null && r.recuperacao.proximo!==numero+1)) return;
      }
    });
  }

  return {relatorio,busy,gravando,erro,pendente,consultado,atualizado,bloqueada,executar,consultar,paginar,
    pausar:()=>{pausa.current=true;}};
}
