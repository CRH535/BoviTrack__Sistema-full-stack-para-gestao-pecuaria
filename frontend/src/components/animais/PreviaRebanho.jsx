import { useEffect, useMemo, useRef, useState } from "react";
import Abas from "../ui/Abas";
import Button from "../ui/Button";
import Card from "../ui/Card";
import { EstadoVazio } from "../ui/Estado";
import Paginacao from "../ui/Paginacao";
import SearchInput from "../ui/SearchInput";
import TabelaResponsiva from "../ui/TabelaResponsiva";
import Icone from "../Icone";
import IlustracaoModulo from "../IlustracaoModulo";
import { dadosExibidos, filtrarItens, mensagensRevisao, problemasOficiais, situacaoItem } from "../../utils/importacao/apresentacao";
import useDialogoImportacao from "./useDialogoImportacao";
import DetalhesConferencia from "./DetalhesConferencia";
import EditorImportacao from "./EditorImportacao";
import IdentidadeImportacao from "./IdentidadeImportacao";
import RevisaoEvento from "./RevisaoEvento";
import { acaoComparacao, acaoVacinacao } from "../../utils/importacao/comparacao";
import { permiteRevisar } from "../../utils/importacao/identidade";
import { selecionar } from "../../utils/importacao/rascunho";
import { alvosDoFiltro } from "../../utils/importacao/selecao";

const tipos = {
  animal: ["Animal", "animais"], pesagem: ["Pesagem", "pesagem"],
  vacinacao: ["Vacinação", "vacinacoes"], indefinido: ["Não reconhecido", "ajuda"],
};

function Registro({ item, abrir, ocupado, alterar }) {
  const [nome, icone] = tipos[item.tipo];
  return (
    <div className="importacao-registro">
      <span className="importacao-tipo">
        <IlustracaoModulo nome={icone} />
        <span><strong>{nome}</strong><small>Linha {item.origem.linha}</small></span>
      </span>
      {item.editado && <small className="importacao-editado">Editado</small>}
      <div className="importacao-controles">
        <label className="importacao-inclusao">
          <input type="checkbox" checked={!item.ignorado}
            aria-label={`Incluir ${nome.toLowerCase()} da linha ${item.origem.linha}`}
            onChange={e => alterar([item.idLocal], e.target.checked, e.target)} />
          {item.ignorado ? "Reincluir" : "Incluído"}
        </label>
        {!item.ignorado && item.tipo !== "indefinido" && <Button type="button" disabled={ocupado} className="button-secondary button-small"
          startIcon="editar" onClick={e => abrir(item, e.currentTarget)}>Editar</Button>}
      </div>
    </div>
  );
}

function ValoresArmazenados({ campos }) {
  const alterados = campos?.filter(c => typeof c.valorBruto === "string" && c.valorBruto !== c.valor);
  if (!alterados?.length) return null;
  return <dl className="importacao-valores-armazenados">
    {alterados.map((celula, indice) => <div key={indice}>
      <dt>{celula.rotulo || "Célula"} · Valor armazenado</dt>
      <dd>{celula.valorBruto}</dd>
    </div>)}
  </dl>;
}

function LinhaOriginal({ linha, texto, arquivo, planilha, campos, fechar }) {
  const dialogo = useDialogoImportacao();
  return (
    <dialog ref={dialogo} className="panel confirmation-dialog editor-importacao"
      aria-labelledby="titulo-origem" onCancel={e => { e.preventDefault(); fechar(); }}>
      <form method="dialog" onSubmit={e => { e.preventDefault(); fechar(); }}>
        <header><h2 id="titulo-origem">Linha {linha} · Texto original</h2></header>
        <div className="editor-corpo">
          {arquivo && <p>{arquivo}{planilha && ` · ${planilha}`}</p>}
          <textarea readOnly data-foco rows={4} aria-label={arquivo ? "Dados da linha original" : "Lista do rebanho"} aria-describedby="ajuda-origem"
            value={texto} onFocus={e => e.target.select()} />
          <ValoresArmazenados campos={campos} />
          <p id="ajuda-origem">Somente leitura. As edições da prévia não alteram o texto original.</p>
        </div>
        <footer><Button type="submit">Voltar à prévia</Button></footer>
      </form>
    </dialog>
  );
}

function Dados({ item, editar, linhas }) {
  const [principal, ...extras] = dadosExibidos(item);
  const observacao = item.campos.observacao;
  const longa = observacao?.length > 100 && extras.at(-1) === observacao;
  return (
    <>
      <strong>{principal}</strong>
      <span className="importacao-detalhes">{(longa ? extras.slice(0, -1) : extras).filter(Boolean).join(" · ")}</span>
      {longa && <details className="importacao-extra">
        <summary>Ver observação</summary>
        <div>{observacao}</div>
      </details>}
      <DetalhesConferencia item={item} linhas={linhas} mostrarPeso={item.mostrarPeso} />
      <details className="importacao-origem">
        <summary>Ver original</summary>
        {item.origem.arquivo && <p>{item.origem.arquivo}{item.origem.planilha && ` · ${item.origem.planilha}`} · Linha {item.origem.linha}</p>}
        <pre>{item.textoOriginal}</pre>
        <ValoresArmazenados campos={item.camposOriginais} />
        {!item.origem.arquivo && <>
          <p>Corrigir a linha reabre o texto da lista inteira.</p>
          <Button type="button" className="button-secondary button-small" startIcon="editar"
            onClick={() => editar(item.origem.linha)}>Corrigir linha {item.origem.linha}</Button>
        </>}
      </details>
    </>
  );
}

function Situacao({ item, consultar, linhas, revisar, ocupado }) {
  const [estilo, descricao, icone] = situacaoItem(item);
  if (item.ignorado) return <span className="importacao-situacao importacao-ignorado">{descricao}</span>;
  const problemas = [...item.pendencias, ...item.avisos];
  const relacionadas = new Set(problemas.map((p) => p.linhaRelacionada).filter(Boolean));
  for (const p of problemasOficiais(item.conferencia)) {
    if (linhas.has(p.idLocalRelacionado)) relacionadas.add(linhas.get(p.idLocalRelacionado));
  }
  const cadastro = !item.identidadePendente && item.conferencia?.vinculo?.idLocalCadastro;
  if (cadastro) relacionadas.add(linhas.get(cadastro));
  const mensagens = mensagensRevisao(item);
  return (
    <>
      <span className={`importacao-situacao importacao-${estilo}`}><Icone nome={icone} />{descricao}</span>
      {mensagens.map(m => <div className="importacao-aviso" key={m}>{m}</div>)}
      {item.identidadeConfirmada && <small className="identidade-confirmada">Identidade confirmada por você</small>}
      {permiteRevisar(item) && <Button type="button" className="button-secondary button-small identidade-revisar"
        disabled={ocupado} onClick={e => revisar(item, e.currentTarget)}>Revisar identidade</Button>}
      {[[acaoVacinacao(item), "vacina"], [acaoComparacao(item), "comparar"]].map(([acao, modo]) =>
        acao && <Button key={modo} type="button" className="button-secondary button-small identidade-revisar"
          disabled={ocupado} onClick={e => revisar(item, e.currentTarget, modo)}>{acao}</Button>)}
      {[...relacionadas].map((linha) => (
        <Button key={linha} className="importacao-linha" type="button"
          aria-haspopup="dialog" onClick={e => consultar(linha, e.currentTarget)}>Ver linha {linha}</Button>
      ))}
    </>
  );
}

export default function PreviaRebanho({ resultado, linhas, editar, tentar, atualizar, progresso, cancelar, decidir, propriedade, pendentesOcr = 0 }) {
  const [revisao, setRevisao] = useState(null);
  const [ativo, setAtivo] = useState(null);
  const [origem, setOrigem] = useState(null);
  const acionador = useRef(null);
  const [aba, setAba] = useState("todos");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(10);
  const titulo = useRef(null);
  const { itens, resumo } = resultado;
  const editados = resultado.rascunho.edicoes.size;
  const lista = useMemo(() => filtrarItens(itens, aba, busca), [itens, aba, busca]);
  const alvos = useMemo(() => alvosDoFiltro(lista), [lista]);
  function alterar(ids, incluir, controle) {
    const proximo = selecionar(resultado.rascunho, ids, incluir);
    if (proximo === resultado.rascunho) return;
    atualizar(proximo);
    requestAnimationFrame(() => {
      if (!controle.isConnected || controle.disabled) {
        document.getElementById("importacao-tab-" + aba)?.focus();
      }
    });
  }
  const paginaAtual = Math.min(pagina, Math.max(1, Math.ceil(lista.length / porPagina)));
  if (pagina !== paginaAtual) setPagina(paginaAtual);
  const inicio = (paginaAtual - 1) * porPagina;
  const origens = useMemo(() => new Map(itens.map(i => [i.idLocal, i.origem.linha])), [itens]);
  const pesos = new Set();
  const visiveis = lista.slice(inicio, inicio + porPagina).map(item => {
    const mostrarPeso = item.previsao && !pesos.has(item.previsao);
    if (mostrarPeso) pesos.add(item.previsao);
    return { ...item, id: item.idLocal, mostrarPeso };
  });
  const abas = [
    ["todos", "Todos", resumo.total], ["animal", "Animais", resumo.porTipo.animal],
    ["pesagem", "Pesagens", resumo.porTipo.pesagem], ["vacinacao", "Vacinações", resumo.porTipo.vacinacao],
    ["revisar", "Revisar", resumo.revisar], ["ignorados", "Ignorados", resumo.ignorados],
  ].map(([id, nome, total]) => ({ id, rotulo: <>{nome} <span>{total ?? 0}</span></> }));
  function abrir(item, botao) {
    acionador.current = botao;
    setAtivo(item);
  }

  function revisar(item, botao, modo = "identidade") {
    acionador.current = botao;
    setRevisao({ item, modo });
  }

  async function reconferir() {
    const nova = await tentar();
    if (!nova) return;
    if (nova.resumo.revisar === 0) setAba(atual => atual === "revisar" ? "todos" : atual);
    if (document.activeElement === document.body) titulo.current?.focus();
  }

  function consultar(linha, botao) {
    acionador.current = botao;
    const original = resultado.rascunho.original;
    const registro = original.itens.find(item => item.origem.linha === linha);
    setOrigem(registro?.origem.arquivo ? { ...registro.origem, texto: registro.textoOriginal, campos: registro.camposOriginais } :
      { linha, texto: original.textoOriginal.split(/\r\n?|\n/)[linha - 1] });
  }

  function fechar() {
    setOrigem(null);
    setRevisao(null);
    setAtivo(null);
    requestAnimationFrame(() => {
      if (acionador.current?.isConnected && !acionador.current.disabled) {
        acionador.current.focus({ preventScroll: true });
      } else {
        document.getElementById("importacao-tab-" + aba)?.focus();
      }
    });
  }

  const colunas = [
    { id: "tipo", rotulo: "Registro", render: (item) => <Registro item={item} abrir={abrir} ocupado={!!progresso} alterar={alterar} /> },
    { id: "brinco", rotulo: "Brinco", render: (item) => <strong>{item.referenciaAnimal || "Não informado"}</strong> },
    { id: "dados", rotulo: "Informações", render: (item) => <Dados item={item} editar={editar} linhas={origens} /> },
    { id: "situacao", rotulo: "Situação", render: (item) => <Situacao item={item} consultar={consultar} linhas={origens}
      revisar={revisar} ocupado={!!progresso} /> },
  ];

  useEffect(() => {
    titulo.current.focus({ preventScroll: true });
    titulo.current.scrollIntoView({ block: "start", behavior: "instant" });
  }, []);

  const original = resultado.rascunho.original;
  const fonteArquivo = original.itens[0]?.origem;

  return (
    <Card className="ui-table-panel importacao-previa">
      <div className="importacao-consulta">
        <div>
          <h2 ref={titulo} tabIndex={-1}>Prévia da lista</h2>
          {fonteArquivo?.ocr ? <p>{resumo.total} {resumo.total === 1 ? "registro" : "registros"} da transcrição da imagem</p> : fonteArquivo?.arquivo ? <p className="importacao-arquivo-nome">
            {resumo.total} {resumo.total === 1 ? "registro" : "registros"} · {fonteArquivo.arquivo}
            {fonteArquivo.planilha && ` · Planilha ${fonteArquivo.planilha}`}
          </p> : <p>{resumo.total} {resumo.total === 1 ? "registro" : "registros"} em {linhas} {linhas === 1 ? "linha" : "linhas"} de texto</p>}
        </div>
        <SearchInput type="search" aria-label="Buscar na prévia" placeholder="Buscar na prévia…"
          autoComplete="off" value={busca} onChange={(e) => { setBusca(e.target.value); setPagina(1); }} />
      </div>
      {fonteArquivo?.arquivo && !!original.erros.length && <ul aria-label="Avisos do arquivo">
        {original.erros.map((aviso, indice) => <li key={indice}>{aviso.mensagem ?? aviso}</li>)}
      </ul>}
      <div className="importacao-contagem" aria-live="polite" aria-atomic="true">
        <span>Incluídos <strong>{resumo.incluidos}</strong></span>
        <span>Ignorados <strong>{resumo.ignorados}</strong></span>
        {!!editados && <span>Editados <strong>{editados}</strong></span>}
        {(resultado.desatualizada || !!resultado.falhas) && !!resumo.incluidos &&
          <span>Revisão provisória <strong>{resumo.revisar}</strong></span>}
      </div>
      {pendentesOcr > 0 && <p className="importacao-aviso" role="status">
        Abra a revisão de identidade de cada linha incluída e compare o brinco com a imagem antes de conferir os registros.
      </p>}
      {progresso ? <div className="importacao-progresso">
        <p role="status">{progresso}</p>
        <Button type="button" className="button-secondary" onClick={cancelar}>Cancelar</Button>
      </div> : !resumo.incluidos ? <div className="importacao-falha" role="status">
        Todos os registros foram ignorados. Marque os que deseja incluir novamente.
      </div> : !resumo.conferiveis ? null : resultado.desatualizada ? <div className="importacao-falha" role="status">
        <span>Conferência desatualizada. Confira novamente os registros incluídos.</span>
        <Button type="button" startIcon="atualizar" disabled={pendentesOcr > 0} onClick={reconferir}>Conferir alterações</Button>
      </div> : <div className="importacao-resumo">
        <span>Animais únicos{resultado.falhas ? " · contagem parcial" : " incluídos"}</span>
        <span><strong>{resumo.novos}</strong> {resumo.novos === 1 ? "novo" : "novos"}</span>
        <span><strong>{resumo.existentes}</strong> já {resumo.existentes === 1 ? "cadastrado" : "cadastrados"}</span>
      </div>}
      {!progresso && !!resultado.falhas && <div role="alert" className="importacao-falha">
        <span>Conferência incompleta. {resultado.lotes > 1 && `${resultado.concluidos} de ${resultado.lotes} lotes conferidos. `}
          {itens.find(i => i.falha)?.falha}</span>
        {resultado.concluidos < resultado.lotes && <Button type="button" className="button-secondary" startIcon="atualizar"
          onClick={reconferir}>Tentar novamente</Button>}
      </div>}
      <p className="importacao-nota" role="status">
        <Icone nome={resumo.revisar ? "alerta" : "ajuda"} />
        <span>
          {!progresso && resumo.incluidos > 0 && (!resumo.conferiveis ? "Só há itens para revisão local. " :
            !resultado.desatualizada && !resultado.falhas && <>
              Conferência concluída. {resumo.revisar
                ? <strong>Revise {resumo.revisar} {resumo.revisar === 1 ? "registro" : "registros"}.</strong>
                : "Sem pendências."}{" "}
            </>)}
          Nenhum registro foi salvo.
        </span>
      </p>
      <Abas id="importacao" rotulo="Registros da prévia" itens={abas} ativa={aba}
        onChange={(id) => { setAba(id); setPagina(1); }} />
      {abas.filter(({ id }) => id !== aba).map(({ id }) => (
        <div hidden key={id} role="tabpanel" id={`importacao-panel-${id}`} aria-labelledby={`importacao-tab-${id}`} />
      ))}
      <div role="tabpanel" id={`importacao-panel-${aba}`} aria-labelledby={`importacao-tab-${aba}`}>
        <div className="importacao-selecao" role="group" aria-label="Seleção de registros">
          <div>
            <strong role="status">{lista.length} {lista.length === 1 ? "resultado" : "resultados"} no filtro</strong>
            <span id="alcance-filtro">Todas as páginas do filtro{["animal", "pesagem", "vacinacao"].includes(aba) && " · Inclui ignorados"}</span>
          </div>
          <div className="importacao-em-massa">
            <Button type="button" className="button-secondary button-small" aria-describedby="alcance-filtro" disabled={!alvos.incluir.length}
              onClick={e => alterar(alvos.incluir, true, e.currentTarget)}>Incluir do filtro ({alvos.incluir.length})</Button>
            <Button type="button" className="button-secondary button-small" aria-describedby="alcance-filtro" disabled={!alvos.ignorar.length}
              onClick={e => alterar(alvos.ignorar, false, e.currentTarget)}>Ignorar do filtro ({alvos.ignorar.length})</Button>
            {resumo.ignorados > 0 && <div className="importacao-lista-inteira">
              <Button type="button" className="button-secondary button-small" startIcon="atualizar" aria-describedby="alcance-lista"
                onClick={e => alterar(resultado.rascunho.ignorados, true, e.currentTarget)}>Incluir lista inteira ({resumo.ignorados})</Button>
              <span id="alcance-lista">Reinclui também os ignorados fora do filtro.</span>
            </div>}
          </div>
        </div>
        {visiveis.length ? (
          <>
            <TabelaResponsiva nome="Prévia da lista" colunas={colunas} itens={visiveis} />
            <Paginacao total={lista.length} pagina={paginaAtual} porPagina={porPagina}
              onPagina={(numero) => {
                setPagina(numero);
                titulo.current.focus();
              }}
              onPorPagina={(numero) => { setPorPagina(numero); setPagina(1); }} />
          </>
        ) : <EstadoVazio titulo="Nenhum registro encontrado" descricao="Confira a busca ou selecione outra aba." />}
      </div>
      {origem && <LinhaOriginal {...origem} fechar={fechar} />}
      {ativo && <EditorImportacao item={ativo} tipo={tipos[ativo.tipo][0]} rascunho={resultado.rascunho}
        fechar={fechar} concluir={proximo => {
          if (proximo !== resultado.rascunho) atualizar(proximo);
          fechar();
        }} />}
      {revisao && (revisao.modo === "identidade" ? <IdentidadeImportacao item={revisao.item} previa={resultado} propriedade={propriedade} fechar={fechar}
        editar={registro => { setRevisao(null); setAtivo(registro); }}
        atualizar={r => { atualizar(r); fechar(); }} decidir={nova => {
          if (nova.rascunho.aplicacoes.size < resultado.rascunho.aplicacoes.size) atualizar(nova.rascunho);
          else decidir(nova);
          fechar();
        }} /> :
        <RevisaoEvento item={revisao.item} comparar={revisao.modo === "comparar"} previa={resultado}
          propriedade={propriedade} fechar={fechar} editar={registro => { setRevisao(null); setAtivo(registro); }}
          atualizar={r => { atualizar(r); fechar(); }} />)}
    </Card>
  );
}
