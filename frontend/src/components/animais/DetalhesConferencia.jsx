import { data, peso, rotulos, valorCadastro } from "../../utils/importacao/apresentacao";

const avisos = {
  SUBSTITUICAO_PESO_MANUAL: "O peso informado manualmente poderá ser substituído.",
  RESSINCRONIZACAO_COM_HISTORICO: "O peso poderá voltar ao valor da última pesagem do histórico.",
  REVISAR_CADASTRO: "O resultado depende da revisão do cadastro.",
  PRESSUPOE_NOVO_ID_MAIOR: "Há uma pesagem no mesmo dia. A previsão depende da ordem dos registros.",
  DESEMPATE_POR_ID_FUTURO: "Pesagens na mesma data têm pesos diferentes. A ordem poderá alterar o peso.",
};

function Previsao({ previsao: p, linhas, incerto }) {
  const indefinida = p.codigo === "INDETERMINADA";
  const condicional = p.codigo === "CONDICIONADA" || incerto;
  const ultima = p.ultimaPesagem;
  return (
    <details className="importacao-extra">
      <summary>{indefinida ? "Peso indeterminado" : condicional ? "Previsão condicionada" : "Previsão de peso"}</summary>
      <div>
        <span>{p.idLocalCadastro ? "Peso informado" : "Peso atual"} · {peso(p.pesoAtual)}</span>
        {!indefinida && <strong>Peso previsto · {peso(p.pesoPrevisto)}</strong>}
        {ultima && <span>Última pesagem no histórico · {data(ultima.data_pesagem)} · {peso(ultima.peso_kg)}</span>}
        {indefinida ? <span>Ainda não é possível prever o peso final.</span> :
          condicional && <span>O resultado depende da revisão e da seleção dos registros.</span>}
        {p.avisos.map(a => avisos[a] && <span key={a}>{avisos[a]}</span>)}
        {!!p.revisar.length && <span>Fora da previsão · {p.revisar.length === 1 ? "linha" : "linhas"} {p.revisar.map(id => linhas.get(id)).join(", ")}</span>}
      </div>
    </details>
  );
}

export default function DetalhesConferencia({ item, linhas, mostrarPeso }) {
  const r = item.conferencia;
  const comparacoes = r?.cadastro?.comparacoes.filter(c => c.codigo !== "EQUIVALENTE");
  const produto = r?.vacinacao?.vacina;
  return (
    <>
      {!!comparacoes?.length && <details className="importacao-extra">
        <summary>Comparar cadastro</summary>
        {comparacoes.map(c => <div key={c.campo}>
          <strong>{rotulos[c.campo]}</strong>
          <span>Atual · {valorCadastro(c.campo, c.atual)}</span>
          <span>Informado · {valorCadastro(c.campo, c.informado)}</span>
        </div>)}
      </details>}
      {produto?.codigo === "IDENTIFICADA" && produto.nome !== item.campos.vacina &&
        <span className="importacao-detalhes">Catálogo · {produto.nome}</span>}
      {produto?.codigo === "IDENTIFICADA" && produto.fabricante && produto.fabricante !== item.campos.fabricante &&
        <span className="importacao-detalhes">Fabricante · {produto.fabricante}</span>}
      {produto?.codigo === "VACINA_AMBIGUA" && <details className="importacao-extra">
        <summary>Vacinas compatíveis</summary>
        <div>{produto.opcoes.map(v => <span key={v.id}>{v.nome} · {v.fabricante || "Fabricante não informado"}</span>)}
          {produto.haMais && <span>Há outras opções no catálogo.</span>}
        </div>
      </details>}
      {mostrarPeso && <Previsao previsao={item.previsao} linhas={linhas} incerto={item.vinculoIncerto} />}
    </>
  );
}
