import { useEffect, useMemo, useRef } from "react";
import Button from "../ui/Button";
import Card from "../ui/Card";
import { useExecucaoImportacao } from "../../services/execucaoImportacao.js";
import "../../styles/execucao-importacao.css";

const situacoes = {
  CRIADO: "Criado",
  REFERENCIA_EXISTENTE: "Animal existente usado como referência",
  IGNORADO: "Ignorado",
  REVISAO_NECESSARIA: "Precisa de revisão",
  NAO_PROCESSADO: "Ainda não processado",
  REJEITADO: "Rejeitado",
};
const modalidades = {
  animal: "Animais",
  pesagem: "Pesagens",
  vacinacao: "Vacinações",
  indefinido: "Não reconhecidos",
};
const estados = {
  AUTORIZADA:"Autorizada para execução", PARCIAL:"Parcialmente concluída", CONCLUIDA:"Concluída",
  EXPIRADA:"Prazo encerrado", INVALIDADA:"Invalidada", SUPERADA:"Substituída por outra revisão",
  NOVA_AUTORIZACAO_NECESSARIA:"Aguardando nova autorização", AGUARDA_CONFIRMACAO:"Aguardando confirmação",
};
const motivosPermitidos = {
  CADASTRO_INVALIDO: "Cadastro incompleto",
  INVALIDA: "Os dados do registro são inválidos",
  BRINCO_AUSENTE: "Brinco não informado",
  BRINCO_INVALIDO: "Brinco inválido",
  BRINCO_INCERTO: "Brinco precisa ser conferido",
  CAMPO_INVALIDO: "Um dos campos precisa ser corrigido",
  CADASTRO_REPETIDO: "Cadastro repetido na lista",
  MESMO_BRINCO: "Brinco repetido na lista",
  DUPLICIDADE: "Possível registro duplicado",
  DESTINO_ALTERADO: "O vínculo do registro mudou e precisa ser conferido",
  CADASTRO_ALTERADO: "O cadastro relacionado foi alterado",
  PREVISAO_ALTERADA: "A previsão do registro foi alterada",
  PRODUTO_ALTERADO: "A vacina relacionada foi alterada",
  CONTEUDO_ALTERADO: "Os dados do registro foram alterados",
  VINCULO_PENDENTE: "O vínculo com um animal precisa ser conferido",
  SEM_CADASTRO_NO_LOTE: "O animal relacionado não está nesta importação",
  PENDENTE_IDENTIFICACAO: "A identidade do animal precisa ser confirmada",
  PENDENTE_AMBIGUIDADE: "Há mais de uma correspondência possível",
  VACINA_INCERTA: "A vacina precisa ser identificada",
  APLICACAO_INCERTA: "A aplicação precisa ser conferida",
  DATA_INVALIDA: "A data precisa ser corrigida",
  PRECISAO_PESO: "A precisão do peso precisa ser conferida",
  DOSE_ANTERIOR_APLICACAO: "A dose anterior à aplicação precisa ser conferida",
};

function quantidade(valor) {
  return Number.isFinite(valor) ? valor.toLocaleString("pt-BR") : "0";
}

function contar(totais, chave) {
  return totais?.porSituacao?.[chave] ?? 0;
}

function motivosDo(item) {
  if (!Array.isArray(item.motivos) || !item.motivos.length) return [];
  return [...new Set(item.motivos.map(motivo => {
    const codigo = typeof motivo === "string" ? motivo : motivo?.codigo;
    return motivosPermitidos[codigo] ?? "Confira os dados deste registro na revisão.";
  }))];
}

function ResumoModalidades({ totais }) {
  const entradas = Object.entries(totais?.porModalidade ?? {});
  if (!entradas.length) return <p className="execucao-importacao-sem-dados">Os totais por modalidade ainda não estão disponíveis.</p>;
  return <div className="execucao-importacao-modalidades">
    {entradas.map(([tipo, resumo]) => <article key={tipo}>
      <h3>{modalidades[tipo] ?? "Outros registros"}</h3>
      <p>{quantidade(resumo.total)} registros</p>
      <ul>{Object.entries(situacoes).map(([chave, nome]) => resumo.porSituacao?.[chave] > 0 &&
        <li key={chave}>{nome}: {quantidade(resumo.porSituacao[chave])}</li>)}</ul>
    </article>)}
  </div>;
}

export default function ExecucaoImportacao({ operacao, voltar }) {
  const titulo = useRef(null);
  const { relatorio, busy, gravando, erro, pendente, consultado, atualizado, bloqueada, executar, consultar, paginar, pausar } = useExecucaoImportacao(operacao);
  const pagina = relatorio?.pagina;
  const itens = pagina?.itens ?? [];
  const podeContinuar = ["AUTORIZADA", "PARCIAL"].includes(relatorio?.estado);
  const acaoRelatorio = relatorio?.recuperacao?.acao;
  const podeIniciar = atualizado && podeContinuar && !bloqueada && pendente == null && relatorio?.recuperacao?.proximo != null;
  const mostrarRetomar = relatorio?.lotesConcluidos > 0;
  const descricao = useMemo(() => {
    if (!relatorio) return "Consulte o relatório para confirmar o estado da importação.";
    if (relatorio.estado === "CONCLUIDA") return "Todos os lotes foram concluídos.";
    if (relatorio.estado === "SUPERADA" || acaoRelatorio === "NOVA_REVISAO") return "Esta revisão precisa ser refeita antes de continuar.";
    if (gravando) return pendente ? `Executando lote ${pendente}…` : "Consultando o progresso da execução…";
    if (pendente != null) return `O resultado do lote ainda não foi confirmado. Consulte o lote ${pendente} antes de continuar.`;
    if (relatorio.recuperacao?.proximo != null) return `Próximo lote disponível: ${relatorio.recuperacao.proximo}.`;
    return "A execução está pausada ou não pode continuar neste momento.";
  }, [acaoRelatorio, gravando, pendente, relatorio]);

  useEffect(() => {
    titulo.current?.focus({ preventScroll: true });
  }, []);

  async function mudarPagina(numero) {
    await paginar(numero);
    requestAnimationFrame(() => titulo.current?.focus({ preventScroll: true }));
  }

  const onInicio = () => executar(mostrarRetomar ? "retomar" : "iniciar");
  const iniciarRotulo = mostrarRetomar ? "Retomar execução" : "Iniciar execução";
  const total = relatorio?.totais?.candidatos ?? 0;

  return <Card className="execucao-importacao">
    <header className="execucao-importacao-cabecalho">
      <div>
        <h2 ref={titulo} tabIndex={-1}>Execução da importação</h2>
        <p>Acompanhe os lotes e consulte os resultados desta revisão.</p>
      </div>
      <Button type="button" className="button-secondary" onClick={voltar}>Voltar</Button>
    </header>

    <section aria-labelledby="execucao-estado-titulo" className="execucao-importacao-estado">
      <h3 id="execucao-estado-titulo">Estado: {estados[relatorio?.estado] ?? (busy ? "Consultando" : "Indisponível")}</h3>
      <p aria-live="polite" aria-atomic="true">{descricao}</p>
      <p>A execução para no primeiro lote afetado por uma falha. Os lotes concluídos permanecem salvos.</p>
      {relatorio && <p>{quantidade(relatorio.lotesConcluidos)} de {quantidade(relatorio.lotes)} lotes concluídos · {quantidade(relatorio.lotesSemRecibo)} sem recibo</p>}
      {!relatorio?.totaisCompletos && relatorio && <p className="execucao-importacao-aviso" role="status">Os totais estão incompletos; alguns detalhes anteriores não estão disponíveis.</p>}
      {(bloqueada || acaoRelatorio === "NOVA_REVISAO") && <p className="execucao-importacao-aviso">Volte para revisar e confirmar um plano para o saldo. Os lotes concluídos continuam salvos.</p>}
    </section>

    <div className="execucao-importacao-acoes" aria-label="Ações da execução">
      {podeIniciar && <Button type="button" disabled={busy} loading={busy} onClick={onInicio}>{iniciarRotulo}</Button>}
      {pendente != null && consultado && atualizado && !bloqueada && <Button type="button" className="button-secondary" disabled={busy} loading={busy} onClick={executar}>Repetir o mesmo lote</Button>}
      <Button type="button" className="button-secondary" disabled={busy} loading={busy} onClick={() => consultar()}>Consultar resultado</Button>
      {gravando && <Button type="button" className="button-secondary" onClick={pausar}>Parar após este lote</Button>}
    </div>

    {erro && <p className="execucao-importacao-erro" role="alert">{erro}</p>}

    <section aria-labelledby="execucao-totais-titulo">
      <h3 id="execucao-totais-titulo">Resultado dos registros</h3>
      <p>{quantidade(total)} registros no relatório</p>
      <dl className="execucao-importacao-totais">
        {Object.entries(situacoes).map(([chave, nome]) => <div key={chave}><dt>{nome}</dt><dd>{quantidade(contar(relatorio?.totais, chave))}</dd></div>)}
      </dl>
      <h3>Totais por modalidade</h3>
      <ResumoModalidades totais={relatorio?.totais} />
    </section>

    <section aria-labelledby="execucao-registros-titulo">
      <h3 id="execucao-registros-titulo">Detalhes dos registros</h3>
      {itens.length ? <ul className="execucao-importacao-registros">
        {itens.map((item, indice) => <li key={`${item.numero}-${item.posicao ?? indice}`}>
          <div className="execucao-importacao-registro-meta">
            <strong>{modalidades[item.tipo] ?? "Registro"}</strong>
            <span>Linha {item.linha ?? "não informada"}</span>
          </div>
          <p><strong>Brinco:</strong> {item.brinco || "Não informado"}</p>
          <p><strong>Resultado:</strong> {situacoes[item.classificacao] ?? "Resultado indisponível"}</p>
          {motivosDo(item).length > 0 && <ul aria-label="Motivos">
            {motivosDo(item).map((motivo, i) => <li key={`${i}-${motivo}`}>{motivo}</li>)}
          </ul>}
        </li>)}
      </ul> : <p className="execucao-importacao-sem-dados">Nenhum registro nesta página. Consulte o relatório para atualizar.</p>}
      <nav className="execucao-importacao-paginacao" aria-label="Paginação dos resultados">
        <Button type="button" className="button-secondary" disabled={busy || !pagina || pagina.numero <= 1} onClick={() => mudarPagina(pagina.numero - 1)}>Página anterior</Button>
        <span>Página {pagina?.numero ?? 1}</span>
        <Button type="button" className="button-secondary" disabled={busy || !pagina?.temMais} onClick={() => mudarPagina((pagina?.numero ?? 1) + 1)}>Próxima página</Button>
      </nav>
    </section>
  </Card>;
}
