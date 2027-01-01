import { useState } from "react";
import useDialogoImportacao from "./useDialogoImportacao";
import Button, { IconButton } from "../ui/Button";
import { TIPOS, METODOS } from "../../utils/opcoesPesagem";
import { aplicarEdicao, restaurarOriginal, valoresEdicao } from "../../utils/importacao/rascunho";
import { mensagensRevisao, rotulos } from "../../utils/importacao/apresentacao";

const opcoes = {
  sexo: [["M", "Macho"], ["F", "Fêmea"]],
  tipo_pesagem: TIPOS,
  metodo: METODOS,
};
const nomes = {
  ...rotulos, numero_brinco: "Número do brinco", data_nascimento: "Data de nascimento",
  peso: "Peso cadastral (kg)", peso_kg: "Peso (kg)", vacina: "Nome da vacina", data_aplicacao: "Data da aplicação",
};

function Campo({ item, campo, valor, erro, alterar }) {
  const id = "edicao-" + campo;
  const opcoesCampo = opcoes[campo];
  const data = campo.startsWith("data_") || campo === "proxima_dose";
  const decimal = campo === "peso" || campo === "peso_kg";
  // Um input date apagaria uma data inválida colada pelo produtor.
  const dataIlegivel = data && item.pendencias.some(p => p.codigo === "DATA_INVALIDA" && p.campo === campo);
  const props = {
    id, value: valor, onChange: e => alterar(campo, e.target.value),
    "aria-invalid": erro ? true : undefined, "aria-describedby": erro ? id + "-erro" : undefined,
  };
  return (
    <div className={campo === "observacao" ? "editor-largo" : undefined}>
      <label htmlFor={id}>{nomes[campo]}</label>
      {opcoesCampo ? <select {...props}>
        <option value="">Não informado</option>
        {valor && !opcoesCampo.some(([v]) => v === valor) && <option value={valor}>{valor} (revisar)</option>}
        {opcoesCampo.map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}
      </select> : campo === "observacao" ?
        <textarea {...props} rows={2} /> :
        <input {...props} type={data && !dataIlegivel ? "date" : "text"}
          placeholder={dataIlegivel ? "DD/MM/AAAA" : undefined} inputMode={decimal ? "decimal" : undefined} />}
      {erro && <small role="alert" id={id + "-erro"}>{erro}</small>}
    </div>
  );
}

export default function EditorImportacao({ item, tipo, rascunho, concluir, fechar }) {
  const dialogo = useDialogoImportacao();
  const [valores, setValores] = useState(() => valoresEdicao(item));
  const [erros, setErros] = useState({});
  const problemas = mensagensRevisao(item);

  function alterar(campo, valor) {
    setValores({ ...valores, [campo]: valor });
    if (erros[campo]) setErros({ ...erros, [campo]: undefined });
  }

  function aplicar(evento) {
    evento.preventDefault();
    const resultado = aplicarEdicao(rascunho, item.idLocal, valores);
    const [invalido] = Object.keys(resultado.erros);
    if (invalido) {
      setErros(resultado.erros);
      dialogo.current.querySelector("#edicao-" + invalido).focus();
      return;
    }
    concluir(resultado.rascunho);
  }

  return (
    <dialog ref={dialogo} className="panel confirmation-dialog editor-importacao"
      aria-labelledby="titulo-editor" aria-describedby="aviso-editor"
      onCancel={e => { e.preventDefault(); fechar(); }}>
      <form onSubmit={aplicar} autoComplete="off">
        <header>
          <div>
            <span className="eyebrow">Linha {item.origem.linha} · Prévia</span>
            <h2 id="titulo-editor">Editar {tipo.toLowerCase()}</h2>
          </div>
          <IconButton icon="fechar" label="Fechar editor" className="button-secondary" onClick={fechar} />
        </header>
        <div className="editor-corpo">
          <p id="aviso-editor">As alterações ficam nesta prévia. Nenhum registro será cadastrado.</p>
          {!!problemas.length && <div className="editor-revisao">
            <strong>Para revisar</strong>
            {problemas.map(m => <span key={m}>{m}</span>)}
          </div>}
          <div className="data-form">
            {Object.entries(valores).map(([campo, valor]) => <Campo key={campo} item={item}
              campo={campo} valor={valor} erro={erros[campo]} alterar={alterar} />)}
          </div>
          <details className="importacao-origem">
            <summary>Ver linha original</summary>
            <pre>{item.textoOriginal}</pre>
          </details>
          {item.editado && <Button type="button" className="button-secondary button-small" startIcon="atualizar"
            onClick={() => concluir(restaurarOriginal(rascunho, item.idLocal))}>Restaurar original</Button>}
        </div>
        <footer>
          <Button type="button" className="button-secondary" onClick={fechar}>Cancelar</Button>
          <Button type="submit" startIcon="concluir">Aplicar alterações</Button>
        </footer>
      </form>
    </dialog>
  );
}
