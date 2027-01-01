import { classificarColunasArquivo, identificarSecaoArquivo } from "./interpretarTexto.js";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_COLUMNS = 64;
const MAX_CELL = 4096;
const SEPARATORS = [",", ";", "\t"];

export class ErroCsv extends Error {
  constructor(codigo, mensagem, alternativas = []) {
    super(mensagem);
    this.name = "ErroCsv";
    this.codigo = codigo;
    this.alternativas = alternativas;
  }
}

function decodificar(entrada) {
  if (typeof entrada === "string") {
    if (new TextEncoder().encode(entrada).byteLength > MAX_BYTES) throw new ErroCsv("LIMITE_ARQUIVO", "O CSV excede 2 MiB. Reduza o arquivo antes de importar.");
    return entrada.replace(/^\uFEFF/, "");
  }
  const bytes = entrada instanceof ArrayBuffer ? new Uint8Array(entrada)
    : ArrayBuffer.isView(entrada) ? new Uint8Array(entrada.buffer, entrada.byteOffset, entrada.byteLength)
      : null;
  if (!bytes) throw new ErroCsv("ARQUIVO_INVALIDO", "Não foi possível ler o arquivo CSV.");
  if (bytes.byteLength > MAX_BYTES) throw new ErroCsv("LIMITE_ARQUIVO", "O CSV excede 2 MiB. Reduza o arquivo antes de importar.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    throw new ErroCsv("CODIFICACAO_INVALIDA", "O CSV não está em UTF-8 válido. Salve uma cópia UTF-8 e tente novamente.");
  }
}

function analisar(texto, separador) {
  const separadoresFisicos = texto.match(/\r\n|\r|\n/g)?.length ?? 0;
  const terminaEmNovaLinha = /(?:\r\n|\r|\n)$/.test(texto);
  const linhasFisicas = 1 + separadoresFisicos - (terminaEmNovaLinha ? 1 : 0);
  if (linhasFisicas > MAX_ROWS) throw new ErroCsv("LIMITE_LINHAS", "O CSV excede 5.000 linhas físicas. Divida o arquivo.");
  const linhas = [];
  let celulas = [];
  let valor = "";
  let estado = "inicio";
  let inicio = 0;
  let linha = 1;
  let linhaInicio = 1;
  let campoVisto = false;

  function finalizarCelula() {
    if (valor.length > MAX_CELL) throw new ErroCsv("LIMITE_CELULA", `A célula da linha ${linhaInicio} excede 4.096 caracteres.`);
    celulas.push({ valor });
    if (celulas.length > MAX_COLUMNS) throw new ErroCsv("LIMITE_COLUNAS", `A linha ${linhaInicio} excede 64 colunas.`);
    valor = "";
    estado = "inicio";
    campoVisto = false;
  }

  function finalizarLinha(fim) {
    finalizarCelula();
    if (linhas.length >= MAX_ROWS) throw new ErroCsv("LIMITE_LINHAS", "O CSV excede 5.000 registros. Divida o arquivo.");
    linhas.push({ linha: linhaInicio, celulas, textoOriginal: texto.slice(inicio, fim) });
    celulas = [];
    inicio = fim;
    linhaInicio = linha + 1;
  }

  for (let indice = 0; indice < texto.length; indice++) {
    const atual = texto[indice];
    if (estado === "aspas") {
      if (atual === '"') {
        if (texto[indice + 1] === '"') {
          valor += '"';
          indice++;
        } else estado = "apos-aspas";
      } else {
        valor += atual;
        if (atual === "\n") {
          linha++;
        } else if (atual === "\r" && texto[indice + 1] !== "\n") {
          linha++;
        }
      }
      continue;
    }

    if (estado === "apos-aspas") {
      if (atual === separador) finalizarCelula();
      else if (atual === "\r" || atual === "\n") {
        const fim = indice;
        finalizarLinha(fim);
        if (atual === "\r" && texto[indice + 1] === "\n") indice++;
        linha++;
        inicio = indice + 1;
        linhaInicio = linha;
      } else {
        throw new ErroCsv("SINTAXE_INVALIDA", `Há conteúdo fora das aspas na linha ${linha}. Confira as aspas do CSV.`);
      }
      continue;
    }

    if (estado === "inicio" && atual === '"') {
      estado = "aspas";
      campoVisto = true;
    } else if (atual === separador) {
      finalizarCelula();
      campoVisto = true;
    } else if (atual === "\r" || atual === "\n") {
      const fim = indice;
      finalizarLinha(fim);
      if (atual === "\r" && texto[indice + 1] === "\n") indice++;
      linha++;
      inicio = indice + 1;
      linhaInicio = linha;
    } else {
      if (atual === '"') throw new ErroCsv("SINTAXE_INVALIDA", `Aspas no meio de um campo sem escape na linha ${linha}.`);
      estado = "sem-aspas";
      valor += atual;
      campoVisto = true;
    }
    if (valor.length > MAX_CELL) throw new ErroCsv("LIMITE_CELULA", `A célula da linha ${linhaInicio} excede 4.096 caracteres.`);
  }

  if (estado === "aspas") throw new ErroCsv("SINTAXE_INVALIDA", `A aspa do campo na linha ${linhaInicio} não foi fechada.`);
  if (campoVisto || valor.length || celulas.length || estado === "apos-aspas") finalizarLinha(texto.length);
  return linhas;
}

function avaliar(linhas) {
  const naoVazias = linhas.filter(linha => linha.celulas.some(celula => celula.valor.trim()));
  let largura = null;
  let reconhecido = false;
  let invalidas = 0;
  for (const linha of naoVazias) {
    const valores = linha.celulas.map(c => c.valor);
    if (valores.length === 1 && identificarSecaoArquivo(valores[0])) {
      largura = null;
      continue;
    }
    const estrutura = classificarColunasArquivo(valores);
    if (estrutura === "completo" || estrutura === "parcial") {
      largura = valores.length;
      reconhecido = true;
    } else if (largura === null || valores.length !== largura) invalidas++;
  }
  return { linhas: naoVazias, reconhecido, consistencia: invalidas ? 0 : 1 };
}

export function lerCsv(entrada, { separador } = {}) {
  const texto = decodificar(entrada);
  if (!texto.trim()) throw new ErroCsv("ARQUIVO_VAZIO", "O CSV está vazio. Selecione outro arquivo.");
  const candidatos = separador ? [separador] : SEPARATORS;
  const avaliados = [];
  const falhas = [];
  for (const candidato of candidatos) {
    if (!SEPARATORS.includes(candidato)) throw new ErroCsv("SEPARADOR_INVALIDO", "Escolha vírgula, ponto e vírgula ou tabulação.");
    try {
      const resultado = avaliar(analisar(texto, candidato));
      if (separador || resultado.reconhecido && resultado.consistencia === 1) {
        avaliados.push({ separador: candidato, ...resultado });
      }
    } catch (erro) {
      if (!(erro instanceof ErroCsv)) throw erro;
      if (separador) throw erro;
      falhas.push(erro);
    }
  }
  if (!avaliados.length) {
    const limite = falhas.find(erro => erro.codigo.startsWith("LIMITE_"));
    if (limite) throw limite;
    const sintaxe = falhas.find(erro => erro.codigo === "SINTAXE_INVALIDA");
    if (sintaxe && falhas.every(erro => erro.codigo === "SINTAXE_INVALIDA")) throw sintaxe;
    throw new ErroCsv("SEPARADOR_NAO_IDENTIFICADO", "Não foi possível identificar o separador do CSV. Escolha vírgula, ponto e vírgula ou tabulação.", SEPARATORS);
  }
  const primeira = avaliados[0];
  const distintas = avaliados.filter(opcao => opcao.linhas.some((linha, indice) =>
    JSON.stringify(linha.celulas.map(c => c.valor)) !== JSON.stringify(primeira.linhas[indice]?.celulas.map(c => c.valor))));
  if (!separador && distintas.length) {
    throw new ErroCsv("SEPARADOR_AMBIGUO", "Mais de uma divisão do CSV parece possível. Escolha o separador.",
      [primeira.separador, ...distintas.map(opcao => opcao.separador)]);
  }
  return { linhas: primeira.linhas, separador: primeira.separador, textoOriginal: texto };
}
