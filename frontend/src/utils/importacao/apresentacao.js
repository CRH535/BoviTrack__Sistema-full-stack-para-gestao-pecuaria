import { formatarDataSemFuso } from "../datas.js";
import { exigeRevisao } from "./conferencia.js";

const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
export const rotulos = {
  fabricante: "Fabricante",
  numero_brinco: "Brinco", nome: "Nome", nome_generico: "Nome", especie: "Espécie", sexo: "Sexo",
  raca: "Raça", data_nascimento: "Nascimento", peso: "Peso cadastral", peso_kg: "Peso",
  tipo_pesagem: "Tipo de pesagem", metodo: "Método", data_pesagem: "Data da pesagem",
  vacina: "Vacina", data_aplicacao: "Aplicação", proxima_dose: "Próxima dose",
  observacao: "Observação", data: "Data", tipo: "Tipo", idade: "Idade",
};
const incertezas = new Set(["BRINCO_INCERTO", "APLICACAO_INCERTA", "PESO_AMBIGUO",
  "CAMPO_AMBIGUO", "CABECALHO_AMBIGUO", "ESTRUTURA_AMBIGUA"]);
const descricoes = {
  ROTINA: "Rotina", NASCIMENTO: "Nascimento", PRE_DESMAMA: "Pré-desmama", DESMAMA: "Desmama",
  POS_DESMAMA: "Pós-desmama", SOBREANO: "Sobreano", OUTRA: "Outra",
  BALANCA: "Balança", FITA: "Fita", ESTIMATIVA: "Estimativa", OUTRO: "Outro",
};

export function contarLinhas(texto) {
  return texto ? 1 + (texto.match(/\r\n?|\n/g)?.length ?? 0) : 0;
}

export function mensagemRevisao(problema) {
  const campo = rotulos[problema.campo];
  if (problema.codigo === "CAMPO_AUSENTE") return `Preencha o campo “${campo ?? "Informação"}”.`;
  if (problema.codigo === "NAO_RECONHECIDO") return "Não foi possível identificar parte da linha. Confira o texto original.";
  return [campo, problema.mensagem].filter(Boolean).join(" · ");
}

export function situacaoItem(item) {
  if (item.ignorado) return ["ignorado", "Ignorado", "historico"];
  if (item.identidadePendente) return ["incerto", "Identidade pendente", "alerta"];
  if (item.cadastroIgnorado) return ["incerto", "Vínculo a conferir", "alerta"];
  if (item.tipo === "indefinido") return ["erro", "Não reconhecido", "alerta"];
  if (item.falha) return ["erro", "Conferência incompleta", "alerta"];
  const r = item.conferencia;
  if (r?.cadastro?.pendencias.some(p => p.codigo === "CADASTRO_REPETIDO")) return ["repetido", "Cadastro repetido", "historico"];
  if (r?.cadastro?.comparacoes.some(c => c.codigo === "DIVERGENTE")) return ["incerto", "Dados divergentes", "alerta"];
  if (r?.vacinacao?.aplicacao === "INCERTA") return ["incerto", "Aplicação incerta", "ajuda"];
  if (item.pendencias.some((p) => !incertezas.has(p.codigo))) return ["erro", "Precisa de revisão", "alerta"];
  if (item.pendencias.length) return ["incerto", "Informação incerta", "ajuda"];
  const evento = r?.pesagem ?? r?.vacinacao;
  if (evento?.avisos.some(a => a.codigo === "POSSIVEL_DUPLICIDADE_HISTORICA")) return ["repetido", "Possível duplicidade no histórico", "historico"];
  if (item.avisos.length || evento?.avisos.some(a => ["POSSIVEL_DUPLICIDADE_LOTE", "REPETICAO_TEXTUAL"].includes(a.codigo))) {
    return ["repetido", "Possível repetição", "historico"];
  }
  if (r) {
    if (r.cadastro?.codigo === "CADASTRO_INVALIDO") return ["erro", "Cadastro incompleto", "alerta"];
    if (["SEM_BRINCO", "IDENTIFICACAO_PENDENTE"].includes(r.cadastro?.codigo)) return ["incerto", "Identificação pendente", "ajuda"];
    if (exigeRevisao(item)) return ["incerto", "Revisão necessária", "alerta"];
    const titulo = r.cadastro ? (r.cadastro.codigo === "EXISTENTE" ? "Animal já cadastrado" : "Novo animal")
      : r.pesagem ? "Pesagem conferida" : "Vacinação conferida";
    return ["reconhecido", titulo, "concluir"];
  }
  if (item.aguardandoConferencia) return ["aguardando", "A conferir", "atualizar"];
  return ["reconhecido", "Dados reconhecidos", "concluir"];
}

export const peso = (valor) => valor == null ? "Peso não informado" : numero.format(valor) + " kg";
export const data = (valor) => formatarDataSemFuso(valor, "Data não informada");
const descricao = (valor) => Object.hasOwn(descricoes, valor) ? descricoes[valor] : valor?.replaceAll("_", " ");

export function dadosExibidos(item) {
  const c = item.campos;
  switch (item.tipo) {
    case "animal": return [c.nome || "Nome não informado", c.especie || "Espécie não informada",
      c.sexo === "F" ? "Fêmea" : c.sexo === "M" ? "Macho" : "Sexo não informado", c.raca,
      c.data_nascimento && "Nascimento " + data(c.data_nascimento), c.peso != null && "Peso cadastral " + peso(c.peso)];
    case "pesagem": return [
      item.pendencias.some((p) => p.codigo === "PESO_INVALIDO") ? "Peso inválido" : peso(c.peso_kg),
      item.pendencias.some((p) => p.codigo === "DATA_INVALIDA") ? "Data inválida" : data(c.data_pesagem),
      descricao(c.tipo_pesagem) || "Tipo não informado",
      descricao(c.metodo), c.observacao];
    case "vacinacao": return [c.vacina || "Vacina não informada", c.fabricante, "Aplicação · " + data(c.data_aplicacao),
      c.proxima_dose && "Próxima dose " + data(c.proxima_dose), c.observacao];
    default: return [item.textoOriginal, "Confira a linha e informe o tipo de registro."];
  }
}

const normalizarBusca = (valor) => valor.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "");

export function filtrarItens(itens, aba, busca) {
  const termo = normalizarBusca(busca.trim());
  return itens.filter((item) => {
    if (aba === "revisar" && !exigeRevisao(item)) return false;
    if (aba === "pendencias" && !item.pendencias.length) return false;
    if (aba === "ignorados" && !item.ignorado) return false;
    if (!["todos", "revisar", "pendencias", "ignorados"].includes(aba) && item.tipo !== aba) return false;
    if (!termo) return true;
    const r = item.conferencia;
    return normalizarBusca([item.textoOriginal, item.referenciaAnimal, "linha " + item.origem.linha, ...dadosExibidos(item),
      situacaoItem(item)[1], r?.animal?.nome, r?.vacinacao?.vacina.fabricante, item.falha,
      ...mensagensRevisao(item), ...item.avisos.map(mensagemRevisao)].filter(Boolean).join(" ")).includes(termo);
  });
}

const vinculos = {
  TEMPORARIO: "Vínculo provisório com novo animal.",
  PENDENTE_AMBIGUIDADE: "Há dúvidas sobre o cadastro deste animal.",
  PENDENTE_CADASTRO: "Revise o cadastro antes de vincular este registro.",
  PENDENTE_IDENTIFICACAO: "Animal não identificado. Confira o brinco.",
  SEM_CADASTRO_NO_LOTE: "Animal não identificado. Confira o brinco ou inclua o cadastro.",
};

export function problemasOficiais(r) {
  const detalhe = r?.cadastro ?? r?.pesagem ?? r?.vacinacao;
  return detalhe ? [...detalhe.pendencias, ...(detalhe.avisos ?? [])] : [];
}

export function mensagensConferencia(item) {
  const r = item.conferencia;
  const mensagens = new Set();
  if (item.identidadePendente) mensagens.add(item.origem?.ocr ?
    "Confirme a qual animal pertence este registro da imagem." :
    "Há uma divergência de identificação neste brinco. Revise o animal antes de associar o evento.");
  if (item.previsaoBloqueada && !item.identidadePendente) mensagens.add("Para ver a previsão, revise a identidade das demais pesagens.");
  if (item.leituraConfirmada) mensagens.add("Grafia do brinco confirmada por você.");
  if (item.escolhaInvalidada) mensagens.add("A escolha não foi confirmada. Desfaça a escolha ou corrija o produto e confira novamente.");
  else if (item.escolhaPendente) mensagens.add("Produto escolhido. Confira as alterações para validar a vacina.");
  if (item.escolhaConfirmada) mensagens.add("Vacina escolhida por você e conferida.");
  if (item.aplicacaoAConferir) mensagens.add("Aplicação aguardando nova conferência.");
  if (item.aplicacaoConfirmada) mensagens.add("Aplicação confirmada por você e conferida.");
  if (item.cadastroIgnorado) mensagens.add("O cadastro deste brinco foi ignorado. Confira o vínculo novamente.");
  if (!r) return [...mensagens];
  if (r.animal && (item.tipo !== "animal" || r.animal.nome !== item.campos.nome)) mensagens.add("Animal · " + r.animal.nome);
  if (!item.identidadePendente) {
    if (item.vinculoIncerto) mensagens.add("O vínculo depende da revisão do novo cadastro.");
    else if (r.vinculo) mensagens.add(vinculos[r.vinculo.codigo]);
  }
  for (const p of problemasOficiais(r)) {
    if (item.pendencias.some(l => l.codigo === p.codigo && (l.campo === p.campo || p.codigo === "APLICACAO_INCERTA"))) continue;
    if (p.codigo === "CADASTRO_REPETIDO") continue;
    if (p.codigo === "POSSIVEL_DUPLICIDADE_LOTE" && item.avisos.some(a => a.codigo === "POSSIVEL_DUPLICIDADE")) {
      continue;
    }
    if (p.codigo === "POSSIVEL_DUPLICIDADE_HISTORICA") {
      mensagens.add(r.pesagem ? "Já há uma pesagem compatível no histórico." : "Já há uma aplicação compatível no histórico.");
      if (p.divergencias?.length) mensagens.add("Diferenças no histórico · " + p.divergencias.map(c => rotulos[c]).join(", "));
    } else if (p.codigo === "CADASTRO_CONFLITANTE") mensagens.add(rotulos[p.campo] + " diferente em outro cadastro.");
    else if (p.codigo === "CAMPO_INVALIDO") {
      if (!item.pendencias.some(l => l.campo === p.campo)) mensagens.add("Confira o campo “" + (rotulos[p.campo] ?? "Informação") + "”.");
    } else if (p.mensagem) mensagens.add(mensagemRevisao(p));
  }
  return [...mensagens].filter(Boolean);
}

// Os avisos completos continuam no registro. Agrupe apenas a explicação exibida.
export function mensagensRevisao(item) {
  const mensagens = new Set([item.falha, ...item.pendencias.map(mensagemRevisao)].filter(Boolean));
  const repetida = item.avisos.some(a => a.codigo === "LINHA_REPETIDA");
  const duplicada = item.avisos.some(a => a.codigo === "POSSIVEL_DUPLICIDADE");
  for (const aviso of item.avisos) {
    if (repetida && duplicada && aviso.codigo === "LINHA_REPETIDA") continue;
    if (repetida && aviso.codigo === "POSSIVEL_DUPLICIDADE") {
      mensagens.add(aviso.comparacao === "incompleta"
        ? "Linha repetida. Confira o tipo ou método de pesagem ausente."
        : "Linha repetida. Confira se houve mais de um registro.");
    } else mensagens.add(mensagemRevisao(aviso));
  }
  for (const mensagem of mensagensConferencia(item)) mensagens.add(mensagem);
  return [...mensagens];
}

export function valorCadastro(campo, conteudo) {
  if (conteudo == null) return "Sem informação";
  if (campo === "peso") return peso(conteudo);
  if (campo === "data_nascimento") return data(conteudo);
  if (campo === "sexo") return conteudo === "F" ? "Fêmea" : "Macho";
  return conteudo;
}
