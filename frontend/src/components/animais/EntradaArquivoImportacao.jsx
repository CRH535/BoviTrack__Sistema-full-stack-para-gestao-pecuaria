import { useEffect, useRef, useState } from "react";
import Button from "../ui/Button";
import { lerCsv } from "../../utils/importacao/arquivoCsv.js";
import { interpretarLinhasArquivo } from "../../utils/importacao/interpretarTexto.js";

const separadores = [[",", "Vírgula"], [";", "Ponto e vírgula"], ["\t", "Tabulação"]];

export default function EntradaArquivoImportacao({ analisar, desabilitado }) {
  const [selecao, setSelecao] = useState(null);
  const [planilhas, setPlanilhas] = useState([]);
  const [planilha, setPlanilha] = useState("");
  const [separador, setSeparador] = useState("");
  const [opcoesSeparador, setOpcoesSeparador] = useState([]);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState("");
  const entrada = useRef(null);
  const escolha = useRef(null);
  const controle = useRef(null);
  const focoPendente = useRef(null);

  useEffect(() => () => controle.current?.abort(), []);
  useEffect(() => {
    if (!lendo && focoPendente.current) {
      focoPendente.current.current?.focus();
      focoPendente.current = null;
    }
  }, [lendo, opcoesSeparador, planilhas, erro]);

  function cancelar() {
    controle.current?.abort();
    controle.current = null;
    focoPendente.current = null;
    setLendo(false);
    setErro("");
  }

  function cancelarLeitura() {
    cancelar();
    setSelecao(null);
    setPlanilhas([]);
    setPlanilha("");
    setSeparador("");
    setOpcoesSeparador([]);
    if (entrada.current) {
      entrada.current.value = "";
      entrada.current.focus();
    }
  }

  async function ler(acao) {
    cancelar();
    const atual = new AbortController();
    const { signal } = atual;
    controle.current = atual;
    setLendo(true);
    try {
      await acao(signal);
    } catch (falha) {
      if (signal.aborted) return;
      const ambiguo = ["SEPARADOR_AMBIGUO", "SEPARADOR_NAO_IDENTIFICADO"].includes(falha.codigo);
      if (ambiguo) {
        setOpcoesSeparador(separadores.filter(([valor]) => !falha.alternativas?.length || falha.alternativas.includes(valor)));
      }
      setErro(falha.codigo ? falha.message : "Não foi possível ler o arquivo. Confira o formato ou tente outro arquivo.");
      focoPendente.current = ambiguo ? escolha : entrada;
    } finally {
      if (controle.current === atual) {
        controle.current = null;
        setLendo(false);
      }
    }
  }

  function selecionar(evento) {
    const arquivo = evento.target.files[0];
    if (!arquivo) return;
    cancelar();
    setSelecao(null);
    setPlanilhas([]);
    setPlanilha("");
    setSeparador("");
    setOpcoesSeparador([]);
    const formato = arquivo.name.match(/\.(csv|xlsx)$/i)?.[1].toLowerCase();
    if (!formato) {
      setErro("Formato inválido. Selecione um arquivo .csv ou .xlsx.");
      return;
    }
    const limite = formato === "csv" ? 2 : 5;
    if (arquivo.size > limite * 1024 ** 2 || arquivo.size === 0) {
      setErro(arquivo.size ? `O arquivo ${formato.toUpperCase()} deve ter até ${limite} MiB.` : "O arquivo está vazio.");
      return;
    }
    if (formato === "csv") {
      setSelecao({ arquivo, formato });
      return;
    }
    ler(async (signal) => {
      const { abrirXlsx } = await import("../../utils/importacao/lerXlsx.js");
      signal.throwIfAborted();
      const pasta = await abrirXlsx(arquivo, { signal });
      try {
        signal.throwIfAborted();
        const visiveis = pasta.planilhas.filter(aba => aba.visivel);
        if (!visiveis.length) {
          setErro("Nenhuma planilha visível foi encontrada neste arquivo.");
          return;
        }
        setPlanilhas(pasta.planilhas);
        setPlanilha(visiveis.length === 1 ? visiveis[0].nome : "");
        setSelecao({ arquivo, formato });
        if (visiveis.length > 1) focoPendente.current = escolha;
      } finally {
        await pasta.fechar();
      }
    });
  }

  function analisarSelecao() {
    ler(async (signal) => {
      const { arquivo, formato } = selecao;
      let registros, problemasGlobais, textoOriginal;
      if (formato === "csv") {
        const bytes = new Uint8Array(await arquivo.arrayBuffer());
        signal.throwIfAborted();
        const csv = lerCsv(bytes, separador ? { separador } : undefined);
        registros = csv.linhas;
        textoOriginal = csv.textoOriginal;
      } else {
        const { abrirXlsx } = await import("../../utils/importacao/lerXlsx.js");
        signal.throwIfAborted();
        const pasta = await abrirXlsx(arquivo, { signal });
        try {
          ({ registros, problemasGlobais } = await pasta.lerPlanilha(planilha, { signal }));
        } finally {
          await pasta.fechar();
        }
      }
      signal.throwIfAborted();
      const resultado = interpretarLinhasArquivo(registros, {
        fonte: formato, arquivo: arquivo.name, planilha: planilha || undefined, textoOriginal, problemasGlobais,
      });
      if (!resultado.itens.length) {
        setErro(resultado.erros[0]?.mensagem || "Inclua registros abaixo dos títulos das colunas ou escolha outro arquivo.");
        (planilha ? escolha : entrada).current?.focus();
        return;
      }
      setLendo(false);
      await analisar(resultado);
    });
  }

  return <div className="importacao-arquivo">
    <label htmlFor="importacao-arquivo">Arquivo CSV ou XLSX</label>
    <input id="importacao-arquivo" ref={entrada} type="file" accept=".csv,.xlsx"
      aria-describedby={erro ? "importacao-arquivo-ajuda importacao-arquivo-erro" : "importacao-arquivo-ajuda"}
      onChange={selecionar} disabled={desabilitado} />
    <small id="importacao-arquivo-ajuda">CSV até 2 MiB e XLSX até 5 MiB. A leitura acontece neste navegador.</small>
    {selecao && <p className="importacao-arquivo-nome" role="status">Arquivo selecionado: {selecao.arquivo.name}</p>}
    {planilhas.length > 0 && <label>Planilha
      <select ref={escolha} value={planilha} disabled={lendo} onChange={e => { setPlanilha(e.target.value); setErro(""); }}>
        <option value="" disabled>Escolha uma planilha</option>
        {planilhas.map(aba => <option key={aba.nome} value={aba.nome} disabled={!aba.visivel}>
          {aba.nome}{!aba.visivel && " (oculta)"}
        </option>)}
      </select>
    </label>}
    {opcoesSeparador.length > 0 && <label>Separador do CSV
      <select ref={escolha} value={separador} disabled={lendo} onChange={e => { setSeparador(e.target.value); setErro(""); }}>
        <option value="" disabled>Escolha um separador</option>
        {opcoesSeparador.map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}
      </select>
    </label>}
    {erro && <p id="importacao-arquivo-erro" role="alert">{erro}</p>}
    {lendo && <div className="importacao-acoes">
      <span role="status">Lendo arquivo…</span>
      <Button type="button" className="button-secondary" onClick={cancelarLeitura}>Cancelar leitura</Button>
    </div>}
    {selecao && !lendo && <Button type="button" className="button-secondary" startIcon="busca"
      disabled={desabilitado || (selecao.formato === "xlsx" && !planilha) || (opcoesSeparador.length > 0 && !separador)} onClick={analisarSelecao}>
      Analisar arquivo
    </Button>}
  </div>;
}
