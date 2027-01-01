import { useEffect, useRef, useState } from "react";
import Button from "../ui/Button";
import { listarOperacoesImportacao } from "../../services/execucaoImportacao";

export default function OperacoesImportacao({propriedade,abrir}) {
  const [dados,setDados]=useState(null);
  const [pagina,setPagina]=useState(1);
  const [busy,setBusy]=useState(false);
  const [erro,setErro]=useState("");
  const atual=useRef(null);
  useEffect(()=>()=>atual.current?.abort(),[]);

  async function consultar(numero) {
    if(!propriedade || atual.current) return;
    const c=new AbortController();
    atual.current=c;
    setBusy(true);
    setErro("");
    try {
      const r=await listarOperacoesImportacao(propriedade,numero,{signal:c.signal});
      if(c.signal.aborted) return;
      setDados(r);
      setPagina(numero);
    } catch {
      if(!c.signal.aborted)setErro("Não foi possível consultar as importações desta propriedade.");
    } finally {
      if(!c.signal.aborted){atual.current=null;setBusy(false);}
    }
  }

  return <section className="importacao-operacoes" aria-label="Importações autorizadas">
    <Button type="button" className="button-secondary" disabled={!propriedade || busy} onClick={()=>consultar(1)}>
      Consultar importações
    </Button>
    {busy && <p role="status">Consultando importações…</p>}
    {erro && <p role="alert">{erro}</p>}
    {dados && <>
      {!dados.operacoes.length && <p>Nenhuma importação autorizada está disponível para esta propriedade e sessão. Lotes já concluídos permanecem registrados.</p>}
      <ul>{dados.operacoes.map(o=><li key={o.operacao}><Button type="button" className="button-secondary"
        onClick={()=>abrir({...o,propriedade})}>
        Ver importação autorizada em {new Date(o.confirmadaEm).toLocaleString("pt-BR")}
      </Button></li>)}</ul>
      {pagina>1 && <Button type="button" disabled={busy} onClick={()=>consultar(pagina-1)}>Importações mais recentes</Button>}
      {dados.temMais && <Button type="button" disabled={busy} onClick={()=>consultar(pagina+1)}>Importações anteriores</Button>}
    </>}
  </section>;
}
