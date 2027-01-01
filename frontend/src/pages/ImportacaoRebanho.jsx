import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { Carregamento, EstadoVazio } from "../components/ui/Estado";
import Icone from "../components/Icone";
import PreviaRebanho from "../components/animais/PreviaRebanho";
import EntradaArquivoImportacao from "../components/animais/EntradaArquivoImportacao";
import EntradaImagemImportacao from "../components/animais/EntradaImagemImportacao";
import PlanoImportacao from "../components/animais/PlanoImportacao";
import ExecucaoImportacao from "../components/animais/ExecucaoImportacao";
import OperacoesImportacao from "../components/animais/OperacoesImportacao";
import api from "../services/api";
import { interpretarTexto } from "../utils/importacao/interpretarTexto";
import { contarLinhas } from "../utils/importacao/apresentacao";
import { criarRascunho, previaLocal } from "../utils/importacao/rascunho";
import { temAlteracoes } from "../utils/importacao/selecao";
import { conferirRascunho } from "../services/conferenciaImportacao";
import { exigeLeituraOcr, marcarOrigemOcr } from "../utils/importacao/origemOcr";
import "../styles/importacao-rebanho.css";

function Exemplos() {
  return (
    <details className="importacao-exemplos">
      <summary><Icone nome="ajuda" />Ver exemplos de listas<Icone nome="seta" /></summary>
      <p>Dados fictícios para orientar o preenchimento. Inclua os títulos das colunas.</p>
      <div>
        <pre>{`Animais
Brinco;Nome;Espécie;Sexo
0012;Lua;Bovino;F
0013;Sol;Bovino;M`}</pre>
        <pre>{`Pesagens
Brinco;Peso;Data;Tipo
0012;350,5;15/12/2026;Rotina
0013;420;16/12/2026;Rotina`}</pre>
        <pre>{`Vacinações
Brinco;Vacina;Aplicação
0012;Vacina A;15/12/2026`}</pre>
      </div>
    </details>
  );
}

function localizarLinha(campo, linha) {
  const partes = campo.value.split("\n");
  const inicio = partes.slice(0, linha - 1).reduce((soma, parte) => soma + parte.length + 1, 0);
  campo.setSelectionRange(inicio, inicio + partes[linha - 1].length, "backward");
  if (campo.scrollHeight <= campo.clientHeight) return;

  // A quebra visual de linhas longas varia com a largura e a fonte do campo.
  const medida = campo.cloneNode(false);
  medida.removeAttribute("id");
  medida.value = campo.value.slice(0, inicio);
  Object.assign(medida.style, {
    position: "absolute", visibility: "hidden", width: campo.offsetWidth + "px",
    height: "0", minHeight: "0", overflowY: "scroll",
  });
  campo.after(medida);
  campo.scrollTop = medida.scrollHeight - campo.clientHeight / 2;
  medida.remove();
}

function Lista({ propriedades }) {
  const [operacao,setOperacao] = useState(null);
  const [propriedade, setPropriedade] = useState(propriedades.length === 1 ? String(propriedades[0].id) : "");
  const [texto, setTexto] = useState("");
  const [previa, setPrevia] = useState(null);
  const [mensagem, setMensagem] = useState("");
  const [chavePrevia, setChavePrevia] = useState(0);
  const entrada = useRef(null);
  const atual = useRef(null);
  const [progresso, setProgresso] = useState("");
  const [mostrarPlano, setMostrarPlano] = useState(false);
  const [contextoPlano, setContextoPlano] = useState(null);
  const botaoAbrirPlano = useRef(null);
  const sessao = useRef(null);
  const revisao = useRef(0);
  const sessaoRascunho = useRef(null);
  const linhas = contarLinhas(texto);
  const origemArquivo = previa?.rascunho.original.itens[0]?.origem.arquivo;
  const [selecaoArquivo, setSelecaoArquivo] = useState(0);
  const [imagemAtiva, setImagemAtiva] = useState(false);
  const [chaveImagem, setChaveImagem] = useState(0);
  const previaOcr = previa?.rascunho.original.itens[0]?.origem.ocr === true;
  const pendentesOcr = previa?.rascunho.local.itens.filter(exigeLeituraOcr).length ?? 0;
  const confirmarDescarteImagem = () => window.confirm("Descartar a imagem e o rascunho de OCR?");

  useEffect(() => () => atual.current?.abort(), []);

  const alterado = temAlteracoes(previa?.rascunho);
  useEffect(() => {
    if (!alterado && !origemArquivo && !imagemAtiva) return;
    const aoSair = e => {
      e.preventDefault();
      e.returnValue = true;
    };
    const confirmarSaida = () => window.confirm(imagemAtiva ? "Sair da importação e descartar a imagem e o rascunho de OCR?" :
      origemArquivo ? "Sair da importação e descartar a prévia do arquivo?" : "Sair da importação e descartar as alterações da prévia?");
    const aoNavegar = e => {
      const link = e.target.closest("a[href]");
      if (!link || link.target === "_blank" || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.defaultPrevented) return;
      if (link.pathname !== window.location.pathname && !confirmarSaida()) e.preventDefault();
    };
    const aoPesquisar = e => {
      if (e.target.matches(".topbar-search") && !confirmarSaida()) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const aoVoltar = e => {
      if (e.navigationType === "traverse" && e.cancelable && e.destination.sameDocument &&
          new URL(e.destination.url).pathname !== window.location.pathname && !confirmarSaida()) e.preventDefault();
    };
    const aoEncerrarSessao = e => {
      if (imagemAtiva && !confirmarSaida()) e.preventDefault();
    };
    window.addEventListener("beforeunload", aoSair);
    window.addEventListener("bovitrack:antes-de-sair", aoEncerrarSessao);
    window.navigation?.addEventListener("navigate", aoVoltar);
    document.addEventListener("click", aoNavegar, true);
    document.addEventListener("submit", aoPesquisar, true);
    return () => {
      window.removeEventListener("beforeunload", aoSair);
      window.removeEventListener("bovitrack:antes-de-sair", aoEncerrarSessao);
      window.navigation?.removeEventListener("navigate", aoVoltar);
      document.removeEventListener("click", aoNavegar, true);
      document.removeEventListener("submit", aoPesquisar, true);
    };
  }, [alterado, origemArquivo, imagemAtiva]);

  function cancelar() {
    atual.current?.abort();
    atual.current = null;
    setProgresso("");
    setMensagem("");
  }

  function descartar() {
    cancelar();
    setPrevia(null);
  }

  function descartarImagem() {
    setImagemAtiva(false);
    setChaveImagem(n => n + 1);
  }

  function autorizarSubstituicao() {
    if (!confirmarDescarteImagem()) return false;
    if (previaOcr) descartar();
    return true;
  }

  function editar(linha, limparLista = false) {
    if (alterado && !limparLista && !window.confirm("Voltar ao texto original e descartar as alterações da prévia?")) return;
    descartar();
    if (previaOcr && !limparLista) {
      requestAnimationFrame(() => document.getElementById("importacao-imagem-texto")?.focus());
      return;
    }
    requestAnimationFrame(() => {
      const campo = entrada.current;
      if (!campo) return;
      campo.focus();
      if (linha) localizarLinha(campo, linha);
    });
  }

  function limpar() {
    if (!texto && !previa) return;
    const pergunta = previaOcr ? "Descartar a imagem e o rascunho de OCR?" :
      origemArquivo ? "Limpar a seleção do arquivo e descartar a prévia?" : alterado ?
      "Limpar a lista e descartar as alterações da prévia?" : "Limpar a lista e a prévia? O texto digitado será descartado.";
    if (!window.confirm(pergunta)) return;
    if (previaOcr) descartarImagem();
    if (origemArquivo) setSelecaoArquivo(n => n + 1);
    setTexto("");
    editar(null, true);
  }

  async function analisar(evento) {
    evento?.preventDefault();
    if (!propriedade || atual.current || pendentesOcr) return;
    if (!previa && !texto.trim()) {
      setMensagem("Cole ou digite a lista antes de analisar.");
      entrada.current.focus();
      return;
    }
    if (!previa && imagemAtiva) {
      if (!confirmarDescarteImagem()) return;
      descartarImagem();
    }
    const controle = new AbortController();
    atual.current = controle;
    const { signal } = controle;
    setMensagem("");
    let rascunho = previa?.rascunho;
    if (!rascunho) {
      revisao.current += 1;
      sessaoRascunho.current = null;
      setProgresso("Analisando lista…");
      await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
      if (signal.aborted) return;
      const resultado = interpretarTexto(texto);
      if (!resultado.itens.length) {
        cancelar();
        const erro = resultado.erros[0];
        const local = erro?.linhaRelacionada ? `Linha ${erro.linhaRelacionada}. ` : "";
        setMensagem(local + (erro?.mensagem ?? "Inclua registros abaixo dos títulos das colunas."));
        entrada.current.focus();
        return;
      }
      rascunho = criarRascunho(resultado, propriedade);
    }
    return concluirConferencia(rascunho, signal);
  }

  async function concluirConferencia(rascunho, signal) {
    const conferida = await conferirRascunho(rascunho, propriedade, signal, setProgresso);
    if (signal.aborted) return;
    atual.current = null;
    setProgresso("");
    revisao.current += 1;
    sessaoRascunho.current = null;
    if (!conferida) setTexto("");
    setPrevia(conferida);
    return conferida;
  }

  function analisarArquivo(resultado) {
    if (!propriedade || atual.current) return;
    if (imagemAtiva) {
      if (!window.confirm("Descartar a imagem e o rascunho de OCR para analisar este arquivo?")) return;
      descartarImagem();
    } else if (previa && !window.confirm("Substituir a prévia atual pelos dados do arquivo selecionado?")) return;
    const controle = new AbortController();
    atual.current = controle;
    const rascunho = criarRascunho(resultado, propriedade);
    setMensagem("");
    setChavePrevia(chave => chave + 1);
    setPrevia(previaLocal(rascunho));
    return concluirConferencia(rascunho, controle.signal);
  }

  function gerarPreviaOcr(transcricao) {
    if (!propriedade || atual.current) return "Aguarde a análise em andamento.";
    const resultado = interpretarTexto(transcricao);
    if (!resultado.itens.some(item => item.tipo !== "indefinido")) {
      return resultado.erros[0]?.mensagem ?? "Organize o texto com os títulos e campos da lista antes de gerar a prévia.";
    }
    if (previa && !window.confirm("Substituir a prévia atual pelo texto corrigido da imagem?")) return "Prévia atual mantida.";
    const rascunho = criarRascunho(marcarOrigemOcr(resultado), propriedade);
    setChavePrevia(chave => chave + 1);
    atualizarPrevia(rascunho);
    return null;
  }

  function atualizarPrevia(rascunho) {
    cancelar();
    revisao.current += 1;
    sessaoRascunho.current = null;
    setPrevia(previaLocal(rascunho));
  }

  function abrirPlano() {
    const identidade = previa?.rascunho?.sessao ?? null;
    if (sessao.current === null || sessaoRascunho.current !== identidade) {
      if (sessao.current !== null) revisao.current += 1;
      sessao.current = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
      sessaoRascunho.current = identidade;
    }
    setContextoPlano({ sessao: sessao.current, revisao: revisao.current });
    setMostrarPlano(true);
  }

  function voltarDaRevisao() {
    setMostrarPlano(false);
    setContextoPlano(null);
    requestAnimationFrame(() => botaoAbrirPlano.current?.focus({ preventScroll: true }));
  }

  function proximaRevisao() {
    revisao.current += 1;
    return revisao.current;
  }

  function acompanhar(o) {
    setMostrarPlano(false);
    setContextoPlano(null);
    if (imagemAtiva) {
      descartarImagem();
      setPrevia(null);
    }
    setOperacao({propriedade,operacao:o.operacao,revisao:o.revisao});
  }

  if (operacao) return <ExecucaoImportacao key={operacao.operacao} operacao={operacao}
    voltar={()=>{
      setOperacao(null);
      setPrevia(atual=>atual ? previaLocal(atual.rascunho) : null);
      requestAnimationFrame(()=>document.getElementById("importacao-titulo")?.focus());
    }} />;

  return (
    <>
      <Card className={`importacao-entrada${mostrarPlano ? " importacao-entrada-oculta" : ""}`}>
        <div className="importacao-fazenda">
          <label>Propriedade
            <select required value={propriedade} onChange={(e) => {
              if (imagemAtiva) {
                if (!window.confirm("Trocar de propriedade e descartar a imagem e o rascunho de OCR?")) return;
                descartarImagem();
              } else if (origemArquivo && !window.confirm("Trocar de propriedade e descartar a prévia do arquivo?")) return;
              else if (!origemArquivo && alterado && !window.confirm("Trocar de propriedade e descartar as alterações da prévia? O texto original será mantido.")) return;
              setPropriedade(e.target.value);
              descartar();
              setMensagem(texto ? "Lista mantida. Analise novamente para a propriedade selecionada." : "");
            }}>
              <option value="" disabled>Selecione uma propriedade</option>
              {propriedades.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          </label>
          {previa && <div className="importacao-acoes">
            <Button type="button" className="button-secondary" startIcon="excluir" onClick={limpar}>Limpar</Button>
            {!origemArquivo && <Button type="button" className="button-secondary" startIcon="editar" onClick={() => editar()}>
              {previaOcr ? "Voltar à transcrição" : "Corrigir texto"}</Button>}
          </div>}
        </div>
        {!previa && !imagemAtiva && <OperacoesImportacao key={propriedade} propriedade={propriedade} abrir={acompanhar}/>}
        <EntradaArquivoImportacao key={`${propriedade}:${selecaoArquivo}`} analisar={analisarArquivo}
          desabilitado={!propriedade || !!progresso} />
        <EntradaImagemImportacao key={chaveImagem} emPrevia={previaOcr} onImagemAtiva={setImagemAtiva}
          desabilitado={!propriedade || !!progresso} gerarPrevia={gerarPreviaOcr} autorizarSubstituicao={autorizarSubstituicao} />
        {!previa && <form onSubmit={analisar} autoComplete="off">
          <div className="importacao-rotulo">
            <label htmlFor="lista-rebanho">Lista do rebanho</label>
            <span>{linhas} {linhas === 1 ? "linha" : "linhas"}</span>
          </div>
          <textarea id="lista-rebanho" ref={entrada} rows={9} spellCheck={false}
            aria-describedby="ajuda-lista mensagem-lista" placeholder="Cole aqui a lista de animais, pesagens ou vacinações…"
            value={texto} onChange={(e) => { cancelar(); setTexto(e.target.value); }} />
          <p id="ajuda-lista">Cole até 5.000 linhas do WhatsApp ou de uma planilha. Mantenha os títulos e as quebras de linha.</p>
          <p id="mensagem-lista" role="status">{mensagem}</p>
          {progresso && <div className="importacao-progresso">
            <p role="status">{progresso} Nenhum registro foi salvo.</p>
            <Button type="button" className="button-secondary" onClick={cancelar}>Cancelar</Button>
          </div>}
          <div className="importacao-rodape">
            <Exemplos />
            <div className="importacao-acoes">
              <Button type="button" className="button-secondary" startIcon="excluir" disabled={!texto} onClick={limpar}>Limpar</Button>
              <Button type="submit" startIcon="busca" disabled={!propriedade || !!progresso}>Analisar lista</Button>
            </div>
          </div>
        </form>}
      </Card>
      {previa && <>
        <div hidden={mostrarPlano}>
          <PreviaRebanho key={chavePrevia} resultado={previa}
            linhas={previaOcr ? contarLinhas(previa.rascunho.original.textoOriginal) : linhas} editar={editar} tentar={() => analisar()}
            pendentesOcr={pendentesOcr}
            propriedade={propriedades.find(p => String(p.id) === propriedade)?.nome} decidir={nova => {
              if (nova !== previa) {
                revisao.current += 1;
                sessaoRascunho.current = null;
                setPrevia(nova);
              }
            }}
            progresso={progresso} cancelar={cancelar} atualizar={atualizarPrevia} />
        </div>
        {!mostrarPlano && <div className="importacao-plano-entrada">
          <Button ref={botaoAbrirPlano} type="button" onClick={abrirPlano}
            disabled={!!progresso || !!pendentesOcr || previa.desatualizada || !!previa.falhas || !previa.resumo.conferiveis}
            startIcon="concluir">Preparar plano definitivo</Button>
          <p>Confira o plano oficial antes de autorizar uma execução futura. Esta confirmação não salva animais nem eventos.</p>
          {(previa.desatualizada || !!previa.falhas) && <p role="status">Conclua uma nova conferência da prévia antes de preparar o plano.</p>}
        </div>}
        {mostrarPlano && <PlanoImportacao propriedade={propriedade} previa={previa}
          sessao={contextoPlano.sessao} proximaRevisao={proximaRevisao} voltar={voltarDaRevisao} acompanhar={acompanhar} />}
      </>}
    </>
  );
}

export default function ImportacaoRebanho() {
  const [propriedades, setPropriedades] = useState(null);
  const [erro, setErro] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.getAll("/propriedades", { signal }).then(({ data }) => {
      if (!signal.aborted) setPropriedades(data);
    }).catch(() => {
      if (!signal.aborted) setErro(true);
    });
    return () => controller.abort();
  }, [tentativa]);

  return (
    <div className="page importacao">
      <header className="page-header animal-profile-header">
        <div>
          <span className="eyebrow">Gestão do rebanho</span>
          <h1 id="importacao-titulo" tabIndex={-1}>Importar rebanho</h1>
          <p>Analise a lista e revise os dados antes de iniciar a importação.</p>
        </div>
        <Button as={Link} startIcon="voltar" className="button-link" to="/animais">Voltar para animais</Button>
      </header>
      {erro ? <div className="notice notice-error" role="alert">
        Não foi possível carregar as propriedades.
        <Button type="button" startIcon="atualizar" className="button-secondary"
          onClick={() => { setErro(false); setTentativa((n) => n + 1); }}>Tentar novamente</Button>
      </div> : propriedades === null ? <Carregamento texto="Carregando propriedades…" cards={1} /> :
        propriedades.length ? <Lista propriedades={propriedades} /> :
          <EstadoVazio icone="propriedades" titulo="Nenhuma propriedade disponível"
            descricao="Cadastre uma propriedade para começar a importar o rebanho."
            acao={<Button as={Link} to="/propriedades?novo=1" className="button-link" startIcon="mais">Cadastrar propriedade</Button>} />}
    </div>
  );
}
