import { useEffect, useMemo, useRef, useState } from "react";
import Button from "../ui/Button";
import Card from "../ui/Card";
import {
  prepararPlano,
  detalharPlano,
  emitirPlano,
  confirmarPlano,
  consultarAceitePlano,
  montarAceites,
} from "../../services/planoImportacao";
import { formatarDataSemFuso } from "../../utils/datas.js";

const numero = new Intl.NumberFormat("pt-BR");
const numeroPeso = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const peso = valor => {
  const n = Number(valor);
  return Number.isFinite(n) ? numeroPeso.format(n) : valor;
};
const mensagemErro = erro => erro?.response?.data?.mensagem || ({
  REVISAO_NECESSARIA: "A revisão precisa de ajustes. Volte à prévia e confira os registros indicados.",
  REVISAO_SUPERADA: "Uma revisão mais recente substituiu este plano. Volte à prévia para continuar.",
  APRESENTACAO_ALTERADA: "Os dados oficiais mudaram. Volte à prévia e confira novamente.",
  OPERACAO_EXPIRADA: "O prazo do plano terminou. Volte à prévia para preparar outro.",
  CONFIRMACAO_EXPIRADA: "O prazo deste aceite terminou. Volte à prévia para preparar uma nova confirmação.",
  ACEITES_INCOMPATIVEIS: "Os aceites não correspondem mais ao plano. Volte à prévia e confira novamente.",
  DECISOES_INCOMPLETAS: "Abra todas as partes e registre os aceites obrigatórios antes de confirmar.",
  RESPOSTA_INCOMPLETA: "O servidor não devolveu todos os dados do plano. Tente consultar novamente.",
}[erro?.response?.data?.codigo ?? erro?.codigo]) || "Não foi possível concluir esta etapa. Tente novamente.";

const reciboConfere = (recibo, plano) => recibo?.estado === "CONFIRMADA" &&
  recibo.operacao === plano.operacao && recibo.revisao === plano.revisao &&
  recibo.plano === plano.plano && recibo.apresentacao === plano.apresentacao &&
  typeof recibo.confirmadaEm === "string" && recibo.confirmadaEm.length > 0;
const estadoPlano = estado => ({ AGUARDA_CONFIRMACAO: "Aguardando confirmação",
  CONFIRMADA: "Autorização confirmada", INVALIDADA: "Plano invalidado", EXPIRADA: "Plano expirado" }[estado] ?? "Plano não disponível para confirmação");

function dadosRegistro(registro) {
  const dados = registro.dados ?? {};
  if (registro.tipo === "animal") return [dados.nome ?? registro.animal?.nome, dados.especie, dados.raca, dados.sexo,
    dados.data_nascimento && `Nascimento: ${formatarDataSemFuso(dados.data_nascimento)}`, dados.peso != null && `Peso cadastral: ${peso(dados.peso)} kg`].filter(Boolean);
  if (registro.tipo === "pesagem") return [dados.peso_kg != null && `Peso: ${peso(dados.peso_kg)} kg`,
    dados.data_pesagem && `Data: ${formatarDataSemFuso(dados.data_pesagem)}`, dados.tipo_pesagem, dados.metodo, dados.observacao].filter(Boolean);
  if (registro.tipo === "vacinacao") return [registro.produto?.nome ?? dados.vacina, registro.produto?.fabricante ?? dados.fabricante,
    dados.data_aplicacao && `Aplicação: ${formatarDataSemFuso(dados.data_aplicacao)}`, dados.proxima_dose && `Próxima dose: ${formatarDataSemFuso(dados.proxima_dose)}`,
    dados.observacao].filter(Boolean);
  return [];
}

function Resumo({ plano, confirmado }) {
  const totais = plano.totais ?? {};
  const apresentacao = plano.apresentacao && typeof plano.apresentacao === "object" ? plano.apresentacao : {};
  const itens = [
    ["Animais novos", totais.novos], ["Pesagens", totais.pesagens],
    ["Vacinações", totais.vacinacoes], ["Registros ignorados", totais.ignorados],
    ["Referências cadastrais", totais.referencias], ["Efeitos no plano", totais.efeitos],
    ["Aceites individuais exigidos", totais.aceitesObrigatorios],
  ].filter(([, valor]) => Number.isFinite(Number(valor)));
  return <>
    <dl className="plano-totais">
      {itens.map(([nome, valor]) => <div key={nome}><dt>{nome}</dt><dd>{numero.format(valor)}</dd></div>)}
    </dl>
    {(apresentacao.pendencias?.length || plano.pendencias?.length) > 0 && <section aria-labelledby="plano-pendencias">
      <h3 id="plano-pendencias">Pendências</h3>
      <ul>{[...(apresentacao.pendencias ?? []), ...(plano.pendencias ?? [])].map((p, i) =>
        <li key={`${p.codigo ?? p}-${i}`}>{typeof p === "string" ? p : p.mensagem ?? p.descricao ?? p.codigo}</li>)}</ul>
    </section>}
    {plano.estado && <p><strong>Estado:</strong> {estadoPlano(confirmado ? "CONFIRMADA" : plano.estado)}</p>}
    {plano.expiraEm && <p><strong>Válido até:</strong> {new Date(plano.expiraEm).toLocaleString("pt-BR")}</p>}
    {(plano.condicoes?.interrupcao || apresentacao.condicoes?.interrupcao) &&
      <p>{plano.condicoes?.interrupcao ?? apresentacao.condicoes.interrupcao}</p>}
    <p>Confirmar autoriza uma execução futura. Nenhum animal, pesagem ou vacinação é salvo nesta confirmação.</p>
  </>;
}

export default function PlanoImportacao({ propriedade, previa, sessao, proximaRevisao, voltar, acompanhar }) {
  const [plano, setPlano] = useState(null);
  const [pagina, setPagina] = useState(1);
  const [paginas, setPaginas] = useState(() => new Map());
  const [aceitos, setAceitos] = useState(() => new Set());
  const [carregando, setCarregando] = useState(false);
  const [progresso, setProgresso] = useState("");
  const [erro, setErro] = useState("");
  const [estado, setEstado] = useState("");
  const [prazoEncerrado, setPrazoEncerrado] = useState(false);
  const [ultimaEntrada, setUltimaEntrada] = useState(null);
  const [repetirMesma, setRepetirMesma] = useState(false);
  const controller = useRef(null);
  const titulo = useRef(null);

  useEffect(() => { titulo.current?.focus({ preventScroll: true }); }, []);

  function iniciar() {
    controller.current?.abort();
    controller.current = new AbortController();
    return controller.current;
  }

  async function preparar() {
    setPrazoEncerrado(false);
    const atual = iniciar();
    const proxima = proximaRevisao();
    setCarregando(true); setProgresso("Preparando o plano…"); setErro(""); setEstado(""); setPlano(null); setPaginas(new Map()); setAceitos(new Set());
    try {
      const resultado = await prepararPlano(previa, propriedade, {
        signal: atual.signal, sessao, revisao: proxima, progresso: setProgresso,
      });
      if (atual.signal.aborted) return;
      setPlano(resultado);
      const inicial = resultado.pagina;
      if (inicial && Number.isInteger(inicial.numero)) setPaginas(new Map([[inicial.numero, inicial]]));
      setPagina(inicial?.numero ?? 1);
    } catch (e) {
      if (!atual.signal.aborted) setErro(mensagemErro(e));
    } finally {
      if (!atual.signal.aborted) { setCarregando(false); setProgresso(""); }
    }
  }

  async function abrirPagina(n) {
    if (!plano || paginas.has(n) || carregando) { setPagina(n); return; }
    const atual = iniciar(); setCarregando(true); setErro("");
    try {
      const resultado = await detalharPlano(propriedade, plano, n, { signal: atual.signal });
      if (atual.signal.aborted) return;
      setPaginas(prev => new Map(prev).set(n, resultado));
      setPagina(n);
    } catch (e) {
      if (!atual.signal.aborted) setErro(mensagemErro(e));
    } finally {
      if (!atual.signal.aborted) setCarregando(false);
    }
  }

  const totalPaginas = Number.isInteger(plano?.lotes) && plano.lotes > 0 ? plano.lotes : 0;
  const efeitos = useMemo(() => [...paginas.values()].flatMap(p => p.efeitos ?? []), [paginas]);
  const obrigatorios = efeitos.filter(e => e.exigeAceite && typeof e.aceite === "string").map(e => e.aceite);
  const aceitesUnicos = new Set(obrigatorios);
  const coberturaExata = !!plano && totalPaginas > 0 && paginas.size === totalPaginas &&
    aceitesUnicos.size === Number(plano.totais?.aceitesObrigatorios) &&
    obrigatorios.length === aceitesUnicos.size && [...aceitesUnicos].every(id => aceitos.has(id)) &&
    aceitos.size === aceitesUnicos.size;
  const atual = paginas.get(pagina);
  useEffect(() => {
    if (!plano?.expiraEm) return;
    const restantes = Date.parse(plano.expiraEm) - Date.now();
    if (!Number.isFinite(restantes)) return;
    const id = setTimeout(() => setPrazoEncerrado(true), Math.max(0, restantes));
    return () => clearTimeout(id);
  }, [plano?.expiraEm]);

  const aptoParaAceite = !prazoEncerrado && !!plano && plano.estado === "AGUARDA_CONFIRMACAO" &&
    typeof plano.apresentacao === "string" && plano.apresentacao.length > 0 &&
    !(plano.pendencias?.length);

  function decidir(id, marcado) {
    setAceitos(prev => {
      const proximo = new Set(prev);
      if (marcado) proximo.add(id); else proximo.delete(id);
      return proximo;
    });
  }

  async function enviar(entradaExistente = null) {
    if (!plano || !aptoParaAceite || carregando || (!entradaExistente && !coberturaExata)) return;
    const atual = iniciar(); setCarregando(true); setErro("");
    let confirmacaoEnviada = false;
    try {
      let entrada = entradaExistente;
      if (!entrada) {
        const compacto = await montarAceites(paginas, aceitos, plano.totais.aceitesObrigatorios);
        const desafio = await emitirPlano(propriedade, plano, { signal: atual.signal });
        if (typeof desafio?.desafio !== "string" || !desafio.desafio) {
          throw Object.assign(new Error("DESAFIO_INCOMPLETO"), { codigo: "RESPOSTA_INCOMPLETA" });
        }
        entrada = { acao: "AUTORIZAR_PLANO", revisao: plano.revisao,
          apresentacao: plano.apresentacao, desafio: desafio.desafio, compacto };
        setUltimaEntrada(entrada);
      }
      confirmacaoEnviada = true;
      const resposta = await confirmarPlano(propriedade, plano, entrada, { signal: atual.signal });
      if (atual.signal.aborted) return;
      if (!reciboConfere(resposta, plano)) throw Object.assign(new Error("RECIBO_NAO_CONFERE"), { reciboInvalido: true });
      setEstado("CONFIRMADA"); setRepetirMesma(false); setUltimaEntrada(null);
    } catch (e) {
      if (!atual.signal.aborted) {
        setErro(mensagemErro(e));
        const statusHttp = e?.response?.status;
        if (e.reciboInvalido || (confirmacaoEnviada && (!statusHttp || statusHttp >= 500))) {
          setEstado("RESULTADO_PENDENTE_DE_CONSULTA");
          setRepetirMesma(false);
        } else if (confirmacaoEnviada && [404, 409].includes(statusHttp)) {
          setEstado("PLANO_INVALIDADO");
          setUltimaEntrada(null);
        }
      }
    } finally {
      if (!atual.signal.aborted) setCarregando(false);
    }
  }

  async function consultar() {
    if (!plano || carregando) return;
    const atual = iniciar(); setCarregando(true); setErro("");
    try {
      const resposta = await consultarAceitePlano(propriedade, plano, { signal: atual.signal });
      if (atual.signal.aborted) return;
      const mesmaOperacao = resposta?.operacao === plano.operacao && resposta?.revisao === plano.revisao;
      if (!mesmaOperacao) throw Object.assign(new Error("O estado consultado não corresponde à revisão aberta."), { respostaInvalida: true });
      if (resposta?.estado === "CONFIRMADA") {
        if (!reciboConfere(resposta, plano)) throw Object.assign(new Error("RECIBO_NAO_CONFERE"), { respostaInvalida: true });
        setEstado("CONFIRMADA");
        setUltimaEntrada(null); setRepetirMesma(false);
      } else {
        setEstado("PENDENTE");
        setRepetirMesma(!!ultimaEntrada);
      }
    } catch (e) {
      if (!atual.signal.aborted) {
        setErro(mensagemErro(e));
        if ([404, 409].includes(e?.response?.status)) setEstado("CONSULTA_INDISPONIVEL");
      }
    } finally {
      if (!atual.signal.aborted) setCarregando(false);
    }
  }

  return <Card className="importacao-plano" aria-busy={carregando}>
    <header className="importacao-plano-cabecalho">
      <div><h2 ref={titulo} tabIndex={-1}>Plano definitivo da importação</h2>
        <p>Confira os dados e decida cada efeito que exige seu aceite.</p></div>
      <Button type="button" className="button-secondary" startIcon="voltar" onClick={voltar}
        disabled={carregando || estado === "RESULTADO_PENDENTE_DE_CONSULTA"}>Voltar à prévia</Button>
    </header>
    {!plano && <div className="importacao-plano-preparar">
      <p>A preparação revalida a revisão oficial da importação. Nenhum registro de negócio será salvo.</p>
      <Button type="button" onClick={preparar} loading={carregando}>Preparar plano</Button>
      {progresso && <p role="status">{progresso} Nenhum registro de negócio foi salvo.</p>}
    </div>}
    {plano && <>
      <Resumo plano={prazoEncerrado ? { ...plano, estado:"EXPIRADA" } : plano} confirmado={estado === "CONFIRMADA"} />
      {totalPaginas > 1 && <nav className="importacao-plano-paginacao" aria-label="Partes do plano">
        <Button type="button" className="button-secondary" disabled={pagina <= 1 || carregando} onClick={() => abrirPagina(pagina - 1)}>Parte anterior</Button>
        <span>Parte {pagina} de {totalPaginas}</span>
        <Button type="button" className="button-secondary" disabled={pagina >= totalPaginas || carregando} onClick={() => abrirPagina(pagina + 1)}>Próxima parte</Button>
      </nav>}
      {atual && <section aria-label={`Registros da parte ${pagina}`} className="importacao-plano-registros">
        {(atual.registros ?? []).map((registro, i) => <article key={registro.idLocal ?? `${registro.brinco}-${i}`}>
          <h3>{({ animal: "Animal", pesagem: "Pesagem", vacinacao: "Vacinação" })[registro.tipo] ?? "Registro"} · brinco {registro.brinco ?? "não informado"}</h3>
          {!!dadosRegistro(registro).length && <p>{dadosRegistro(registro).join(" · ")}</p>}
          {registro.motivos?.length > 0 && <p>{registro.motivos.map(m => typeof m === "string" ? m : m.mensagem ?? m.codigo).join(" · ")}</p>}
        </article>)}
        {(atual.efeitos ?? []).map((efeito, i) => <article className="importacao-plano-efeito" key={efeito.aceite ?? `${efeito.brinco}-${efeito.tipo}-${i}`}>
          <div><h3>{efeito.tipo === "PESO_ATUAL" ? "Peso previsto" : efeito.tipo} · brinco {efeito.brinco}</h3>
            {efeito.pesoAtual != null && <p>Peso atual: {peso(efeito.pesoAtual)} kg</p>}
            {efeito.pesoPrevisto != null && <p>Peso previsto: {peso(efeito.pesoPrevisto)} kg</p>}
            {!!efeito.avisos?.length && <ul>{efeito.avisos.map((aviso, n) => <li key={n}>{typeof aviso === "string" ? aviso : aviso.mensagem ?? aviso.codigo}</li>)}</ul>}
          </div>
          {efeito.exigeAceite && <label><input type="checkbox" checked={aceitos.has(efeito.aceite)}
            disabled={!efeito.aceite || carregando || Boolean(estado)}
            onChange={e => decidir(efeito.aceite, e.target.checked)} /> Aceito este efeito</label>}
        </article>)}
        {!atual.efeitos?.length && <p>Esta parte não contém efeitos adicionais.</p>}
      </section>}
      <p role="status">Partes conferidas: {paginas.size} de {totalPaginas}. Aceites selecionados: {aceitos.size} de {plano.totais?.aceitesObrigatorios ?? 0}.</p>
      {estado === "CONFIRMADA" && <div role="status" className="importacao-plano-sucesso">
        Plano confirmado para execução futura. Nenhum animal, pesagem ou vacinação foi salvo nesta etapa.
      </div>}
      {estado === "CONFIRMADA" && <Button type="button" onClick={()=>acompanhar(plano)}>
        Acompanhar execução
      </Button>}
      {estado === "PLANO_INVALIDADO" && <p role="status">O plano não pode mais ser confirmado. Volte à prévia e faça uma nova conferência.</p>}
      {estado === "CONSULTA_INDISPONIVEL" && <p role="status">Não foi possível localizar este aceite. Volte à prévia e consulte uma nova revisão antes de confirmar.</p>}
      {estado === "RESULTADO_PENDENTE_DE_CONSULTA" && <div role="alert">
        O resultado da confirmação não foi recebido. Consulte o estado antes de tentar novamente.
      </div>}
      {erro && <p role="alert">{erro}</p>}
      <footer className="importacao-plano-acoes">
        {estado === "RESULTADO_PENDENTE_DE_CONSULTA" && <Button type="button" className="button-secondary" onClick={consultar} disabled={carregando}>Consultar estado do aceite</Button>}
        {repetirMesma && ultimaEntrada && <Button type="button" onClick={() => enviar(ultimaEntrada)} disabled={carregando}>Repetir a mesma confirmação</Button>}
        {!['CONFIRMADA', 'RESULTADO_PENDENTE_DE_CONSULTA', 'PLANO_INVALIDADO', 'CONSULTA_INDISPONIVEL'].includes(estado) &&
        (!ultimaEntrada || estado !== "PENDENTE") && <Button type="button" onClick={() => enviar()} disabled={!coberturaExata || !aptoParaAceite || carregando}>
          Confirmar autorização do plano
        </Button>}
      </footer>
      {!aptoParaAceite && estado !== "CONFIRMADA" && <p role="status">Este plano tem pendências ou não está apto à confirmação. Volte à prévia para corrigir os registros.</p>}
      {aptoParaAceite && !coberturaExata && estado !== "CONFIRMADA" && <p>Abra todas as partes e aceite cada efeito obrigatório para habilitar a confirmação.</p>}
    </>}
  </Card>;
}
