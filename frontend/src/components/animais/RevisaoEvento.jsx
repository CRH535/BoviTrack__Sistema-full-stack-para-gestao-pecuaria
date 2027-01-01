import { useMemo, useState } from "react";
import Button, { IconButton } from "../ui/Button";
import useDialogoImportacao from "./useDialogoImportacao";
import { acaoComparacao, acaoVacinacao, desempate, historico, registrosRelacionados } from "../../utils/importacao/comparacao";
import { dadosExibidos, data, mensagensRevisao } from "../../utils/importacao/apresentacao";
import { decidirAplicacao, distinguivel } from "../../utils/importacao/decisoesVacinacao";
import { escolherVacina, selecionar } from "../../utils/importacao/rascunho";

function Historico({ item }) {
  const aviso = historico(item);
  if (!aviso) return null;
  const r = aviso.registro;
  return <section className="identidade-comparacao">
    <strong>Possível duplicidade no histórico</strong>
    <p>Já existe um registro compatível no sistema. Confira os dados antes de manter esta linha na lista.</p>
    {item.tipo === "pesagem" && r && Number.isFinite(r.peso_kg) && typeof r.data_pesagem === "string" &&
      <p>{dadosExibidos({ tipo: "pesagem", pendencias: [], campos: {
        peso_kg: r.peso_kg, data_pesagem: r.data_pesagem,
        tipo_pesagem: typeof r.tipo_pesagem === "string" ? r.tipo_pesagem : null,
        metodo: typeof r.metodo === "string" ? r.metodo : null,
      } }).filter(Boolean).join(" · ")}</p>}
    {Number.isInteger(aviso.quantidade) && <p>Ocorrências no histórico · {aviso.quantidade}</p>}
    {!!aviso.divergencias?.length && <p>Diferenças · {aviso.divergencias.map(c =>
      c === "proxima_dose" ? "próxima dose" : "observação").join(", ")}</p>}
  </section>;
}

function Registro({ item, nome, editar, ignorar, comparar }) {
  const v = item.conferencia?.vacinacao?.vacina;
  const linha = item.origem.linha;
  return <section className="identidade-bloco">
    <strong>Linha {linha} · {item.tipo === "pesagem" ? "Pesagem" : "Vacinação"}</strong>
    <p>Brinco {item.referenciaAnimal || "não informado"}{nome && " · " + nome}</p>
    <p>{dadosExibidos(item).filter(Boolean).join(" · ")}</p>
    {v?.codigo === "IDENTIFICADA" && v.fabricante && !item.campos.fabricante && <p>Fabricante · {v.fabricante}</p>}
    <details className="importacao-origem" open={!comparar}>
      <summary>Original da linha {linha}</summary>
      <pre>{item.textoOriginal}</pre>
    </details>
    <div className="identidade-acoes">
      <Button type="button" className="button-secondary button-small" onClick={() => editar(item)}>
        {comparar ? "Corrigir linha " + linha : "Corrigir dados"}
      </Button>
      <Button type="button" className="button-secondary button-small" onClick={() => ignorar(item)}>
        {comparar ? "Ignorar linha " + linha : "Ignorar este registro"}
      </Button>
    </div>
  </section>;
}

function Opcoes({ catalogo, produto, escolher }) {
  return <fieldset className="revisao-opcoes">
    <legend>Qual produto foi usado?</legend>
    {catalogo.opcoes.map(o => {
      const liberada = distinguivel(o, catalogo.opcoes);
      return <label key={o.id}>
        <input type="radio" name="produto" disabled={!liberada} checked={produto === o.id}
          onChange={() => escolher(o.id)} />
        <span>{o.nome} · {o.fabricante || "Fabricante não informado"}
          {!liberada && <small>O nome e o fabricante não distinguem este produto. Mantenha em revisão.</small>}
        </span>
      </label>;
    })}
    {catalogo.haMais && <p>Há outras opções no catálogo. Use “Corrigir dados” para refinar a busca pelo fabricante.</p>}
  </fieldset>;
}

export default function RevisaoEvento({ item, comparar, previa, propriedade, fechar, atualizar, editar }) {
  const dialogo = useDialogoImportacao();
  const [produto, escolher] = useState(null);
  const [limite, setLimite] = useState(20);
  const { itens, rascunho } = previa;
  const registros = useMemo(() => comparar ? registrosRelacionados(item, itens) : [item], [comparar, item, itens]);
  const temporarios = useMemo(() => new Map(itens.filter(i => i.tipo === "animal" && !i.ignorado)
    .map(i => [i.idLocal, i.campos.nome])), [itens]);
  const titulo = comparar ? acaoComparacao(item) : acaoVacinacao(item);
  const id = item.idLocal;
  const catalogo = item.conferencia?.vacinacao?.vacina;
  const ambiguo = catalogo?.codigo === "VACINA_AMBIGUA";
  const duvida = item.pendencias.some(p => p.codigo === "APLICACAO_INCERTA");
  const avisos = mensagensRevisao(item);
  const bloqueado = previa.desatualizada || !!previa.falhas;
  const ignorar = i => atualizar(selecionar(rascunho, [i.idLocal], false));
  return <dialog ref={dialogo} className="panel confirmation-dialog editor-importacao identidade-importacao revisao-evento"
    aria-labelledby="titulo-evento" onCancel={e => { e.preventDefault(); fechar(); }}>
    <form onSubmit={e => e.preventDefault()}>
      <header>
        <div>
          <span className="eyebrow">{propriedade} · Linha {item.origem.linha}</span>
          <h2 id="titulo-evento" data-foco tabIndex={-1}>{titulo}</h2>
        </div>
        <IconButton icon="fechar" label="Fechar revisão" className="button-secondary" onClick={fechar} />
      </header>
      <div className="editor-corpo">
        <p>As alterações ficam na prévia. Nenhum registro será salvo.</p>
        {comparar && <Historico item={item} />}
        {desempate(item) && <p>Há pesos diferentes na mesma data. Confira as medições.</p>}
        <div className={registros.length > 1 ? "revisao-comparacao" : undefined}>
          {registros.slice(0, limite).map(i => <Registro key={i.idLocal} item={i} comparar={comparar}
            nome={i.conferencia?.animal?.nome ?? temporarios.get(i.conferencia?.vinculo?.idLocalCadastro)}
            editar={editar} ignorar={ignorar} />)}
        </div>
        {registros.length > limite && <Button type="button" className="button-secondary button-small"
          onClick={() => setLimite(limite + 20)}>Ver mais registros</Button>}
        {!!avisos.length && <div className="editor-revisao">{avisos.map(a => <span key={a}>{a}</span>)}</div>}
        {!comparar && <>
          {bloqueado && <p>Conclua a conferência da lista para tomar uma nova decisão.</p>}
          {ambiguo && !bloqueado && <Opcoes catalogo={catalogo} produto={produto} escolher={escolher} />}
          {rascunho.escolhas.has(id) && <Button type="button" className="button-secondary button-small"
            onClick={() => atualizar(escolherVacina(previa, id, null))}>Desfazer escolha</Button>}
          {rascunho.aplicacoes.has(id) ? <Button type="button" className="button-secondary button-small"
            onClick={() => atualizar(decidirAplicacao(previa, id, false))}>Desfazer confirmação</Button> :
            duvida && <div className="revisao-pergunta">
              {item.podeConfirmarAplicacao ? <strong>Você confirma que {catalogo.nome} foi aplicada neste animal em {data(item.campos.data_aplicacao)}?</strong>
                : !item.campos.data_aplicacao ? "Use “Corrigir dados” para informar uma data de aplicação válida." :
                  "Confira a identidade, o produto e os dados antes de confirmar a aplicação."}
            </div>}
          {(item.podeConfirmarAplicacao || ambiguo) && <p>Depois da decisão, confira as alterações novamente.</p>}
        </>}
      </div>
      <footer>
        <Button type="button" className="button-secondary" onClick={fechar}>{!comparar && ambiguo ? "Cancelar" : "Manter em revisão"}</Button>
        {!comparar && ambiguo && !bloqueado && <Button type="button" disabled={produto === null}
          onClick={() => atualizar(escolherVacina(previa, id, produto))}>Usar esta vacina</Button>}
        {!comparar && item.podeConfirmarAplicacao && <Button type="button"
          onClick={() => atualizar(decidirAplicacao(previa, id, true))}>Sim, foi aplicada</Button>}
      </footer>
    </form>
  </dialog>;
}
