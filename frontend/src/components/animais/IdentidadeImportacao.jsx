import { useState } from "react";
import Button, { IconButton } from "../ui/Button";
import useDialogoImportacao from "./useDialogoImportacao";
import { dadosExibidos, rotulos, valorCadastro } from "../../utils/importacao/apresentacao";
import { decidirIdentidade, leituraLiteral } from "../../utils/importacao/identidade";
import { decidirLeitura, selecionar } from "../../utils/importacao/rascunho";

function Origem({ item }) {
  return <details className="importacao-origem">
    <summary>Ver linha original {item.origem.linha}</summary>
    <pre>{item.textoOriginal}</pre>
  </details>;
}

function Comparacao({ evidencia, animal }) {
  const mesmaIdentidade = animal && evidencia.animalId === animal.id;
  return <div className="identidade-comparacao">
    <strong>Divergência encontrada na linha {evidencia.linha}</strong>
    {evidencia.comparacoes.map(c => <div key={c.campo}>
      <strong>{rotulos[c.campo]}</strong>
      {mesmaIdentidade && <span>Na conferência que apontou a diferença · {valorCadastro(c.campo, c.atual)}</span>}
      <span>Informado na ocasião · {valorCadastro(c.campo, c.informado)}</span>
    </div>)}
    {evidencia.conflitos.map(campo => <span key={campo}>
      {rotulos[campo]} diferente em outro cadastro · {valorCadastro(campo, evidencia.campos[campo])}
    </span>)}
    {!evidencia.comparacoes.length && !evidencia.conflitos.length && <span>Identificação do cadastro incompleta.</span>}
  </div>;
}

export default function IdentidadeImportacao({ item, previa, propriedade, fechar, editar, atualizar, decidir }) {
  const dialogo = useDialogoImportacao();
  const [selecionados, setSelecionados] = useState(new Set());
  const [limite, setLimite] = useState(50);
  const { rascunho } = previa;
  const brinco = item.referenciaAnimal;
  const literal = leituraLiteral(item);
  const leitura = literal || item.leituraConfirmada;
  const relacionados = previa.itens.filter(i => brinco ? i.referenciaAnimal === brinco : i.idLocal === item.idLocal);
  const cadastros = relacionados.filter(i => i.tipo === "animal");
  const eventos = relacionados.filter(i => !i.ignorado && ["pesagem", "vacinacao"].includes(i.tipo));
  const pesagens = eventos.filter(i => i.tipo === "pesagem").length;
  const encontrado = relacionados.find(i => !i.ignorado && i.conferencia?.animal)?.conferencia.animal;
  const evidencias = rascunho.evidencias.get(brinco) ?? [];
  const origens = new Map(previa.itens.map(i => [i.idLocal, i]));
  const destino = eventos.find(i => i.destinoIdentidade)?.destinoIdentidade;
  const temporario = destino?.tipo === "TEMPORARIO";
  const selecionaveis = eventos.some(i => i.destinoIdentidade && i.identidadePendente);
  const revisarLeitura = literal || (item.leituraConfirmada && !item.identidadePendente &&
    !item.identidadeConfirmada && !item.conflitoCadastro);

  function alterar(id, marcado) {
    const proximo = new Set(selecionados);
    if (marcado) proximo.add(id);
    else proximo.delete(id);
    setSelecionados(proximo);
  }

  function aplicar(ids, confirmar) {
    const nova = decidirIdentidade(previa, item.idLocal, ids, confirmar);
    if (nova !== previa) decidir(nova);
  }

  function acoes(registro) {
    return <div className="identidade-acoes">
      {!registro.ignorado && <Button type="button" className="button-secondary button-small" startIcon="editar"
        onClick={() => editar(registro)}>Corrigir linha {registro.origem.linha}</Button>}
      <Button type="button" className="button-secondary button-small"
        onClick={() => atualizar(selecionar(rascunho, [registro.idLocal], !!registro.ignorado))}>
        {registro.ignorado ? "Incluir" : "Ignorar"} linha {registro.origem.linha}
      </Button>
    </div>;
  }

  return (
    <dialog ref={dialogo} className="panel confirmation-dialog editor-importacao identidade-importacao"
      aria-labelledby="titulo-identidade" aria-describedby="aviso-identidade"
      onCancel={e => { e.preventDefault(); fechar(); }}>
      <form onSubmit={e => { e.preventDefault(); if (selecionados.size) aplicar(selecionados, true); }}>
        <header>
          <div>
            <span className="eyebrow">{propriedade} · Linha {item.origem.linha}</span>
            <h2 id="titulo-identidade" tabIndex={-1} data-foco>Revisar identidade</h2>
          </div>
          <IconButton icon="fechar" label="Fechar revisão" className="button-secondary" onClick={fechar} />
        </header>
        <div className="editor-corpo">
          <strong>Brinco {brinco || "não informado"}</strong>
          <p id="aviso-identidade">A decisão vale só nesta prévia. Nenhum cadastro será alterado.</p>
          {leitura && <section className="identidade-bloco">
            <strong>{literal ? "Confira a grafia do brinco" : "Grafia confirmada por você"}</strong>
            <p>Confirme apenas se leu exatamente “{brinco}”. Depois, confira a lista novamente para identificar o animal.</p>
            <Origem item={item} />
            <Button type="button" className="button-secondary button-small"
              onClick={() => atualizar(decidirLeitura(rascunho, item.idLocal, literal))}>
              {literal ? "Confirmar leitura de " + brinco : "Desfazer leitura"}
            </Button>
            {revisarLeitura && acoes(item)}
          </section>}
          {!revisarLeitura && <>
            {encontrado && <section className="identidade-bloco">
              <strong>Animal encontrado · {encontrado.nome}</strong>
              <p>Brinco {encontrado.numero_brinco} · {propriedade}</p>
            </section>}
            {evidencias.slice(0, limite).map(e => <div key={e.idLocal}>
              <Comparacao evidencia={e} animal={encontrado} />
              {origens.get(e.idLocal)?.referenciaAnimal !== brinco && <Origem item={origens.get(e.idLocal)} />}
            </div>)}
            {cadastros.slice(0, limite).map(c => <section key={c.idLocal} className="identidade-bloco">
              <strong>Cadastro da lista · Linha {c.origem.linha}{c.ignorado && " · Ignorado"}</strong>
              <p>{dadosExibidos(c).filter(Boolean).join(" · ")}</p>
              <Origem item={c} />
              {acoes(c)}
            </section>)}
            {!destino && <div className="editor-revisao" role="status">
              {previa.falhas || previa.desatualizada ? "Confira as alterações antes de confirmar a identidade." :
                "Corrija os dados ou ignore o registro conflitante e confira a lista novamente. Só é possível confirmar eventos com vínculo autorizado."}
            </div>}
            <section className="identidade-eventos">
              <h3>Eventos incluídos</h3>
              <p>{pesagens} {pesagens === 1 ? "pesagem" : "pesagens"} · {eventos.length - pesagens} {eventos.length - pesagens === 1 ? "vacinação" : "vacinações"}</p>
              {selecionaveis && <p>Marque somente os eventos que pertencem a {destino.nome}{temporario && " (cadastro novo)"}.</p>}
              {eventos.slice(0, limite).map(evento => {
                const id = evento.idLocal;
                const rotulo = (evento.tipo === "pesagem" ? "Pesagem" : "Vacinação") + " · Linha " + evento.origem.linha;
                const habilitado = evento.identidadePendente && evento.destinoIdentidade;
                return <div className="identidade-evento" key={id}>
                  <label>
                    {habilitado && <input type="checkbox" aria-label={rotulo} checked={selecionados.has(id)}
                      onChange={e => alterar(id, e.target.checked)} />}
                    <span>{rotulo}<span className="importacao-detalhes">{dadosExibidos(evento).filter(Boolean).join(" · ")}</span></span>
                  </label>
                  {!habilitado && destino && !evento.identidadeConfirmada &&
                    <p>Confira o brinco e o vínculo desta linha antes de confirmar.</p>}
                  <Origem item={evento} />
                  {rascunho.decisoes.has(id) && <Button type="button" className="button-secondary button-small"
                    onClick={() => aplicar([id], false)}>Desfazer confirmação da linha {evento.origem.linha}</Button>}
                  {id === item.idLocal && acoes(evento)}
                </div>;
              })}
            </section>
            {Math.max(eventos.length, cadastros.length, evidencias.length) > limite &&
              <Button type="button" className="button-secondary button-small" onClick={() => setLimite(limite + 50)}>Mostrar mais linhas</Button>}
          </>}
        </div>
        <footer>
          {selecionados.size > 0 && <p>Confirmo que {selecionados.size === 1 ? "o registro marcado pertence" : "os registros marcados pertencem"} a {destino.nome}, brinco {brinco}.</p>}
          <Button type="button" className="button-secondary" onClick={fechar}>Cancelar</Button>
          {!revisarLeitura && selecionaveis && <Button type="submit" disabled={!selecionados.size}>Confirmar identidade ({selecionados.size})</Button>}
        </footer>
      </form>
    </dialog>
  );
}
