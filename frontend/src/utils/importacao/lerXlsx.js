import { BlobReader, ZipReader } from "@zip.js/zip.js";
import { identificarSecaoArquivo, mapearCabecalhoArquivo } from "./interpretarTexto.js";

const LIMITE_ARQUIVO = 5 * 1024 * 1024;
const LIMITE_ENTRADAS = 256;
const LIMITE_DESCOMPACTADO = 32 * 1024 * 1024;
const LIMITE_XML = 8 * 1024 * 1024;
const LIMITE_XML_TOTAL = 32 * 1024 * 1024;
const LIMITE_LINHAS = 5_000;
const LIMITE_COLUNAS = 64;
const LIMITE_CELULA = 4_096;
const LIMITE_TEXTO = 512_000;
const NS_PLANILHA = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_RELACIONAMENTOS = "http://schemas.openxmlformats.org/package/2006/relationships";
const NS_TIPOS_CONTEUDO = "http://schemas.openxmlformats.org/package/2006/content-types";

const falha = (codigo, mensagem) => Object.assign(new Error(mensagem), { codigo });
function parsearXml(xml) {
  if (typeof xml !== "string" || /<!DOCTYPE|<!ENTITY/i.test(xml) || typeof DOMParser === "undefined") {
    throw falha("XLSX_XML_NAO_PERMITIDO", "O arquivo XLSX contém uma declaração XML não permitida.");
  }
  const documento = new DOMParser().parseFromString(xml, "application/xml");
  if (documento.querySelector("parsererror") || documento.doctype || !documento.documentElement) {
    throw falha("XLSX_XML_INVALIDO", "O arquivo XLSX contém XML inválido ou uma declaração não permitida.");
  }
  return documento.documentElement;
}

function filhos(no, nome) {
  return no ? [...no.children].filter((filho) => filho.localName === nome) : [];
}

function nomeElemento(no) {
  return no?.localName;
}

function primeiro(no, nome) {
  return filhos(no, nome)[0];
}

function atributo(no, nome) {
  return no?.getAttribute(nome) ?? undefined;
}

function textoCompleto(no) {
  return no?.textContent ?? "";
}

function validarNomeParte(nome) {
  return typeof nome === "string" && !nome.startsWith("/") && !nome.includes("\\") &&
    !nome.split("/").some((segmento) => segmento === ".." || segmento === ".");
}

function alvoInterno(base, alvo) {
  if (!alvo || /^[a-z][a-z\d+.-]*:/i.test(alvo) || alvo.startsWith("//") || alvo.includes("\\") || /[?#]/.test(alvo)) {
    throw falha("XLSX_RELACIONAMENTO_EXTERNO", "O arquivo XLSX aponta para um recurso externo.");
  }
  const absoluto = alvo.startsWith("/");
  const partes = absoluto ? [] : base.split("/").slice(0, -1);
  for (const segmento of (absoluto ? alvo.slice(1) : alvo).split("/")) {
    if (!segmento || segmento === ".") continue;
    if (segmento === "..") {
      if (!partes.length) throw falha("XLSX_PARTE_INVALIDA", "O arquivo XLSX contém uma referência inválida.");
      partes.pop();
    } else {
      partes.push(decodeURIComponent(segmento));
    }
  }
  const caminho = partes.join("/");
  if (!validarNomeParte(caminho)) throw falha("XLSX_PARTE_INVALIDA", "O arquivo XLSX contém uma referência inválida.");
  return caminho;
}

function relacionamentos(xml) {
  const raiz = parsearXml(xml);
  if (nomeElemento(raiz) !== "Relationships" || raiz.namespaceURI !== NS_RELACIONAMENTOS) throw falha("XLSX_XML_INVALIDO", "A lista de relações XLSX usa uma raiz ou namespace inválido.");
  const mapa = new Map();
  for (const relacao of filhos(raiz, "Relationship")) {
    const id = atributo(relacao, "Id");
    if (!id || mapa.has(id)) throw falha("XLSX_XML_INVALIDO", "A lista de relações XLSX contém identificadores ausentes ou duplicados.");
    mapa.set(id, {
      id,
      tipo: atributo(relacao, "Type"),
      destino: atributo(relacao, "Target"),
      externo: atributo(relacao, "TargetMode")?.toLowerCase() === "external",
    });
  }
  return mapa;
}

async function lerParte(entrada, bytesXml, signal) {
  if (!entrada || entrada.directory || entrada.encrypted || entrada.uncompressedSize > LIMITE_XML) {
    throw falha("XLSX_PARTE_INVALIDA", "Uma parte necessária do XLSX está ausente, criptografada ou excede o limite.");
  }
  const pedacos = [];
  let bytesLidos = 0;
  const escritor = {
    size: 0,
    writable: new WritableStream({
      write(pedaco) {
        bytesLidos += pedaco.byteLength;
        if (bytesLidos > LIMITE_XML || bytesLidos > entrada.uncompressedSize) {
          throw falha("XLSX_XML_LIMITE", "Uma parte XLSX excedeu o limite de descompactação.");
        }
        pedacos.push(pedaco.slice());
      },
    }),
  };
  await entrada.getData(escritor, {
    checkCrc32: true,
    checkLocalDirectory: true,
    strictness: "strict",
    signal,
  });
  if (bytesLidos !== entrada.uncompressedSize) {
    throw falha("XLSX_ZIP_INVALIDO", "O tamanho descompactado de uma parte XLSX não corresponde ao declarado.");
  }
  const bytes = new Uint8Array(bytesLidos);
  let posicao = 0;
  for (const pedaco of pedacos) {
    bytes.set(pedaco, posicao);
    posicao += pedaco.byteLength;
  }
  let texto;
  try {
    texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw falha("XLSX_XML_INVALIDO", "Uma parte XLSX não contém texto UTF-8 válido.");
  }
  const total = bytesXml + entrada.uncompressedSize;
  if (total > LIMITE_XML_TOTAL) throw falha("XLSX_XML_LIMITE", "O conteúdo XLSX excedeu o limite total de XML.");
  return { texto, bytes: total };
}

function colunaDaCelula(referencia) {
  const letras = /^([A-Z]+)/i.exec(referencia)?.[1]?.toUpperCase();
  if (!letras) return null;
  let coluna = 0;
  for (const letra of letras) coluna = coluna * 26 + letra.charCodeAt(0) - 64;
  return coluna;
}

function linhaDaCelula(referencia) {
  const linha = /\d+$/.exec(referencia)?.[0];
  return linha ? Number(linha) : null;
}

function lerFormatos(raiz) {
  const personalizados = new Map(filhos(primeiro(raiz, "numFmts"), "numFmt").map((formato) => [
    Number(atributo(formato, "numFmtId")), atributo(formato, "formatCode") ?? "",
  ]));
  return filhos(primeiro(raiz, "cellXfs"), "xf").map((xf) => {
    const id = Number(atributo(xf, "numFmtId") ?? 0);
    const formato = personalizados.get(id) ?? "";
    const builtInData = [14, 15, 16, 17, 22].includes(id);
    const stripped = formato.replace(/"(?:[^"]|"")*"|\\.|_.|\*./g, "").replace(/\[[^\]]*\]/g, "");
    const data = builtInData || /y/i.test(stripped) && /[dm]/i.test(stripped);
    const zeros = /^0{2,}$/.test(stripped);
    return { data, zeros: zeros ? stripped.length : 0 };
  });
}

function decimalParaData(serial, sistema1904) {
  if (!Number.isFinite(serial) || serial < 0 || serial > 73415 || !Number.isInteger(serial)) return null;
  if (!sistema1904 && serial === 60) return null;
  const base = sistema1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
  const dias = sistema1904 ? serial : serial - (serial > 60 ? 1 : 0);
  const data = new Date(base + dias * 86_400_000);
  const iso = data.toISOString().slice(0, 10);
  return /^(?:19|20)\d{2}-\d{2}-\d{2}$/.test(iso) ? iso : null;
}

function textoCelula(celula, compartilhadas) {
  const tipo = atributo(celula, "t");
  const valor = primeiro(celula, "v");
  if (tipo === "inlineStr") return textoCompleto(primeiro(celula, "is"));
  if (tipo === "s") {
    const indice = Number(valor?.textContent);
    if (!Number.isInteger(indice) || indice < 0 || indice >= compartilhadas.length) {
      throw falha("XLSX_XML_INVALIDO", "Uma célula XLSX referencia texto compartilhado inexistente.");
    }
    return compartilhadas[indice];
  }
  if (tipo === "str" || tipo === "e" || tipo === "b") return valor?.textContent ?? "";
  return valor?.textContent ?? "";
}

function carregarLinhas(raiz, compartilhadas, formatos, sistema1904, avisos) {
  const folhas = new Map();
  const colsOcultas = new Set();
  for (const coluna of filhos(primeiro(raiz, "cols"), "col")) {
    if (atributo(coluna, "hidden") !== "1" && atributo(coluna, "hidden") !== "true") continue;
    const inicio = Number(atributo(coluna, "min"));
    const fim = Number(atributo(coluna, "max"));
    if (Number.isInteger(inicio) && Number.isInteger(fim) && inicio > 0 && fim >= inicio) {
      for (let indice = inicio; indice <= Math.min(fim, LIMITE_COLUNAS); indice += 1) colsOcultas.add(indice);
    }
  }
  if (colsOcultas.size) avisos.push({ codigo: "COLUNAS_OCULTAS", mensagem: "Colunas ocultas foram ignoradas. Revise os dados incluídos." });
  const linhasXml = filhos(raiz, "sheetData").flatMap((dados) => filhos(dados, "row"));
  if (linhasXml.length > LIMITE_LINHAS) throw falha("XLSX_LIMITE_LINHAS", "A planilha excede 5.000 linhas. Nenhum registro parcial foi importado.");
  let totalTexto = 0;
  const linhasVistas = new Set();
  const linhasOcultas = new Set();
  for (const linhaNo of linhasXml) {
    const numeroLinha = Number(atributo(linhaNo, "r"));
    if (!Number.isInteger(numeroLinha) || numeroLinha < 1 || numeroLinha > LIMITE_LINHAS) {
      throw falha("XLSX_LIMITE_LINHAS", "A planilha contém posição de linha fora do limite de 5.000.");
    }
    if (linhasVistas.has(numeroLinha)) throw falha("XLSX_XML_INVALIDO", "A planilha contém posições de linha duplicadas.");
    linhasVistas.add(numeroLinha);
    if (atributo(linhaNo, "hidden") === "1" || atributo(linhaNo, "hidden") === "true") {
      linhasOcultas.add(numeroLinha);
      avisos.push({ codigo: "LINHA_OCULTA", linha: numeroLinha, mensagem: `A linha ${numeroLinha} está oculta e foi ignorada.` });
      continue;
    }
    const celulas = [];
    const colunasVistas = new Set();
    for (const celula of filhos(linhaNo, "c")) {
      const referencia = atributo(celula, "r") ?? "";
      const coluna = colunaDaCelula(referencia);
      const linhaReferencia = linhaDaCelula(referencia);
      if (!coluna || coluna > LIMITE_COLUNAS || linhaReferencia !== numeroLinha) {
        throw falha("XLSX_LIMITE_COLUNAS", "A planilha contém uma célula fora do limite de 64 colunas ou com referência inválida.");
      }
      if (colunasVistas.has(coluna)) throw falha("XLSX_XML_INVALIDO", "A planilha contém coordenadas de célula duplicadas.");
      colunasVistas.add(coluna);
      while (celulas.length < coluna) celulas.push({ valor: "" });
      if (colsOcultas.has(coluna)) {
        celulas[coluna - 1] = { valor: "", coluna };
        continue;
      }
      const tipo = atributo(celula, "t");
      const formula = primeiro(celula, "f");
      const estilo = Number(atributo(celula, "s") ?? 0);
      const numero = textoCelula(celula, compartilhadas);
      let valor = numero;
      const problema = [];
      if (tipo === "e") problema.push({ codigo: "ERRO_CELULA", mensagem: "A célula contém um erro da planilha. Informe um valor válido." });
      if (formula) problema.push({ codigo: "FORMULA_NAO_AVALIADA", mensagem: "A célula contém fórmula. Confira o resultado e informe o valor manualmente." });
      if (!formula && (!tipo || tipo === "n") && /^\d+$/.test(numero)) {
        if (/^\d+$/.test(numero) && formatos[estilo]?.zeros && numero.length <= formatos[estilo].zeros) {
          valor = numero.padStart(formatos[estilo].zeros, "0");
        }
      }
      const formulaTexto = formula ? `=${textoCompleto(formula)}` : "";
      totalTexto += valor.length + (formula ? numero.length + formulaTexto.length : 0);
      if (valor.length > LIMITE_CELULA || numero.length > LIMITE_CELULA || formulaTexto.length > LIMITE_CELULA || totalTexto > LIMITE_TEXTO) {
        throw falha("XLSX_LIMITE_TEXTO", "O conteúdo da planilha excede o limite. Nenhum registro parcial foi importado.");
      }
      celulas[coluna - 1] = { valor: formulaTexto || valor, coluna, tipo: tipo ?? "n", estilo, valorBruto: numero,
        ...(problema.length ? { problema: problema[0] } : {}) };
    }
    folhas.set(numeroLinha, celulas);
  }
  let celulasMescladas = 0;
  const coordenadasMescladas = new Set();
  for (const mesclagem of filhos(primeiro(raiz, "mergeCells"), "mergeCell")) {
    const referencia = atributo(mesclagem, "ref") ?? "";
    const partes = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(referencia);
    if (!partes) throw falha("XLSX_XML_INVALIDO", "A planilha contém uma mesclagem inválida.");
    const inicioColuna = colunaDaCelula(partes[1]);
    const inicioLinha = Number(partes[2]);
    const fimColuna = colunaDaCelula(partes[3]);
    const fimLinha = Number(partes[4]);
    if (!inicioColuna || !inicioLinha || inicioColuna > LIMITE_COLUNAS || fimColuna > LIMITE_COLUNAS || fimLinha > LIMITE_LINHAS) {
      throw falha("XLSX_LIMITE_MESCLAGEM", "A planilha mescla células fora dos limites aceitos.");
    }
    if (fimColuna < inicioColuna || fimLinha < inicioLinha) throw falha("XLSX_XML_INVALIDO", "A planilha contém um intervalo mesclado invertido.");
    for (let linha = inicioLinha; linha <= fimLinha; linha += 1) {
      if (linhasOcultas.has(linha)) continue;
      const celulas = folhas.get(linha) ?? [];
      for (let coluna = inicioColuna; coluna <= fimColuna; coluna += 1) {
        if (linha === inicioLinha && coluna === inicioColuna) continue;
        const coordenada = `${coluna}:${linha}`;
        celulasMescladas += 1;
        if (celulasMescladas > LIMITE_LINHAS * LIMITE_COLUNAS || coordenadasMescladas.has(coordenada)) {
          throw falha("XLSX_LIMITE_MESCLAGEM", "A planilha contém mesclagens sobrepostas ou excessivamente grandes.");
        }
        coordenadasMescladas.add(coordenada);
        celulas[coluna - 1] ??= { valor: "", coluna };
        celulas[coluna - 1].problema ??= { codigo: "MESCLAGEM_CELULA", mensagem: "A célula pertence a um intervalo mesclado. Confira a linha e a coluna." };
      }
      folhas.set(linha, celulas);
    }
  }
  const registros = [...folhas.entries()].sort(([a], [b]) => a - b).map(([linha, celulas]) => ({
    linha,
    celulas: celulas.map((celula) => celula ?? { valor: "" }),
  }));
  let cabecalhos = [];
  let larguraCabecalho = 0;
  let cabecalhoAtual = null;
  for (const registro of registros) {
    if (registro.celulas.length === 1 && identificarSecaoArquivo(registro.celulas[0].valor)) {
      cabecalhos = [];
      cabecalhoAtual = null;
      larguraCabecalho = 0;
      continue;
    }
    for (let coluna = registro.celulas.length; cabecalhoAtual && coluna < larguraCabecalho; coluna += 1) {
      registro.celulas.push({ valor: "", coluna: coluna + 1 });
    }
    const mapeamento = mapearCabecalhoArquivo(registro.celulas, cabecalhoAtual);
    if (mapeamento.colunas.some((coluna) => coluna.campo) && ["completo", "parcial"].includes(mapeamento.classificacao)) {
      cabecalhos = mapeamento.colunas;
      cabecalhoAtual = { colunas: cabecalhos, linha: registro.linha };
      larguraCabecalho = Math.max(registro.celulas.length, cabecalhos.length);
      continue;
    }
    for (const celula of registro.celulas) {
      const cabecalho = cabecalhos[celula.coluna - 1];
      const numero = celula.valorBruto ?? celula.valor;
      const campoData = /^(?:data(?:_|$)|proxima_dose$)/.test(cabecalho?.campo ?? "");
      if (["numero_brinco"].includes(cabecalho?.campo) && celula.tipo !== "inlineStr" && celula.tipo !== "s" && numero.trim() !== "") {
        const soDigitos = /^\d+$/.test(numero);
        const maiorQuePrecisao = (numero.match(/\d/g) ?? []).length > 15;
        const mascaraSegura = soDigitos && formatos[celula.estilo]?.zeros && numero.length <= formatos[celula.estilo].zeros;
        if (!celula.problema && (maiorQuePrecisao || !mascaraSegura)) {
          celula.problema = { codigo: "IDENTIFICADOR_NUMERICO_INCERTO", mensagem: maiorQuePrecisao
            ? "O valor numérico excede a precisão segura de um identificador."
            : "A célula numérica não confirma os zeros pretendidos no identificador." };
        }
      } else if (celula.tipo === "d" && campoData) {
        const data = /^\d{4}-\d{2}-\d{2}$/.test(numero) ? new Date(`${numero}T00:00:00Z`) : null;
        const dataCivil = data && !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === numero ? numero : null;
        if (dataCivil) celula.valor = dataCivil;
        else celula.problema ??= { codigo: "DATA_PLANILHA_AMBIGUA", mensagem: "A célula contém uma data com horário ou formato ambíguo. Confira e informe a data civil." };
      } else if (campoData && celula.tipo !== "inlineStr" && celula.tipo !== "s" && numero.trim() !== "") {
        if (celula.tipo === "n" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(numero) && formatos[celula.estilo]?.data) {
          const data = /^[+-]?\d+$/.test(numero) ? decimalParaData(Number(numero), sistema1904) : null;
          if (data) celula.valor = data;
          else celula.problema ??= { codigo: "DATA_PLANILHA_AMBIGUA", mensagem: "A data serial da planilha está fora da faixa interpretável. Confira e informe a data." };
        } else {
          celula.problema ??= { codigo: "DATA_PLANILHA_AMBIGUA", mensagem: "A célula numérica está em uma coluna de data, mas não tem formato de data inequívoco." };
        }
      }
    }
  }
  return registros;
}

function caminhoRelacoes(caminho) {
  const barra = caminho.lastIndexOf("/");
  return `${caminho.slice(0, barra + 1)}_rels/${caminho.slice(barra + 1)}.rels`;
}

export async function abrirXlsx(arquivo, { signal } = {}) {
  if (!arquivo || typeof arquivo.name !== "string" || typeof arquivo.size !== "number" || typeof arquivo.slice !== "function") {
    throw falha("XLSX_ARQUIVO_INVALIDO", "Selecione um arquivo XLSX válido.");
  }
  if (!/\.xlsx$/i.test(arquivo.name)) throw falha("XLSX_FORMATO_INVALIDO", "Selecione um arquivo com extensão .xlsx.");
  if (!arquivo.size) throw falha("XLSX_ARQUIVO_VAZIO", "O arquivo XLSX está vazio.");
  if (arquivo.size > LIMITE_ARQUIVO) throw falha("XLSX_LIMITE_ARQUIVO", "O arquivo XLSX excede 5 MiB. Divida a planilha e tente novamente.");
  const leitor = new ZipReader(new BlobReader(arquivo), { signal, checkOverlappingEntry: true, strictness: "strict" });
  try {
    const entradas = new Map();
    let totalDeclarado = 0;
    for await (const entrada of leitor.getEntriesGenerator({ signal })) {
      if (entradas.size >= LIMITE_ENTRADAS) throw falha("XLSX_LIMITE_ENTRADAS", "O arquivo XLSX excede 256 partes ZIP. Nenhum dado parcial foi lido.");
      if (!validarNomeParte(entrada.filename)) throw falha("XLSX_NOME_PARTE_INVALIDO", "O arquivo XLSX contém um caminho de parte inválido.");
      if (entrada.encrypted || entrada.zipCrypto) throw falha("XLSX_CRIPTOGRAFADO", "Arquivos XLSX criptografados não são aceitos.");
      const nome = entrada.filename.replace(/^\//, "");
      if (entradas.has(nome)) throw falha("XLSX_PARTE_DUPLICADA", "O arquivo XLSX contém nomes de partes duplicados.");
      if (!Number.isSafeInteger(entrada.uncompressedSize) || entrada.uncompressedSize < 0) throw falha("XLSX_ZIP_INVALIDO", "O arquivo XLSX declara um tamanho inválido.");
      totalDeclarado += entrada.uncompressedSize;
      if (totalDeclarado > LIMITE_DESCOMPACTADO) throw falha("XLSX_LIMITE_DESCOMPACTADO", "O conteúdo descompactado excede 32 MiB. Nenhum dado parcial foi lido.");
      if (/vbaProject|activex|externalLinks/i.test(nome)) throw falha("XLSX_CONTEUDO_NAO_SUPORTADO", "O arquivo contém macros, controles ativos ou vínculos externos.");
      entradas.set(nome, entrada);
    }
    if (leitor.warnings?.length) throw falha("XLSX_ZIP_AMBIGUO", "A estrutura ZIP do arquivo é ambígua ou inválida.");
    if (!entradas.has("[Content_Types].xml") || !entradas.has("xl/workbook.xml")) {
      throw falha("XLSX_PACOTE_INVALIDO", "O arquivo não contém as partes obrigatórias de uma pasta XLSX.");
    }
    const tiposConteudo = await lerParte(entradas.get("[Content_Types].xml"), 0, signal);
    const tipos = parsearXml(tiposConteudo.texto);
    if (nomeElemento(tipos) !== "Types" || tipos.namespaceURI !== NS_TIPOS_CONTEUDO) throw falha("XLSX_XML_INVALIDO", "O manifesto XLSX usa uma raiz ou namespace inválido.");
    const tiposOverride = filhos(tipos, "Override");
    if (tiposOverride.some((no) => /macroEnabled|vbaProject/i.test(atributo(no, "ContentType") ?? ""))) {
      throw falha("XLSX_CONTEUDO_NAO_SUPORTADO", "Arquivos XLSM ou pastas com macros não são aceitos.");
    }
    if (!tiposOverride.some((no) => atributo(no, "PartName") === "/xl/workbook.xml" && atributo(no, "ContentType") === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")) {
      throw falha("XLSX_PACOTE_INVALIDO", "O manifesto não declara uma pasta XLSX compatível.");
    }
    let bytesXml = tiposConteudo.bytes;
    const relacoesCache = new Map();
    for (const [nome, entrada] of entradas) {
      if (!nome.endsWith(".rels")) continue;
      const conteudo = await lerParte(entrada, bytesXml, signal);
      bytesXml = conteudo.bytes;
      const relacoesParte = relacionamentos(conteudo.texto);
      if ([...relacoesParte.values()].some((relacao) => relacao.externo)) {
        throw falha("XLSX_RELACIONAMENTO_EXTERNO", "O arquivo XLSX aponta para um recurso externo.");
      }
      relacoesCache.set(nome, relacoesParte);
    }
    const relacoesEntrada = entradas.get("xl/_rels/workbook.xml.rels");
    const relacoes = relacoesCache.get("xl/_rels/workbook.xml.rels");
    if (!relacoesEntrada || !relacoes) throw falha("XLSX_PACOTE_INVALIDO", "O arquivo não contém relações válidas da pasta XLSX.");
    const workbookTexto = await lerParte(entradas.get("xl/workbook.xml"), bytesXml, signal);
    bytesXml = workbookTexto.bytes;
    const workbook = parsearXml(workbookTexto.texto);
    if (nomeElemento(workbook) !== "workbook" || workbook.namespaceURI !== NS_PLANILHA) throw falha("XLSX_FORMATO_INVALIDO", "A pasta XLSX usa uma raiz ou namespace SpreadsheetML não suportado.");
    const listaAbas = filhos(primeiro(workbook, "sheets"), "sheet");
    if (!listaAbas.length || listaAbas.length > 20) throw falha("XLSX_LIMITE_PLANILHAS", "A pasta XLSX precisa ter entre 1 e 20 planilhas.");
    const relacaoAbas = [];
    for (const aba of listaAbas) {
      const id = aba.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      const relacao = relacoes.get(id);
      if (!relacao || !/\/worksheet$/.test(relacao.tipo ?? "") || relacao.externo) {
        throw falha("XLSX_RELACIONAMENTO_INVALIDO", "Uma planilha aponta para um destino inválido ou externo.");
      }
      const caminho = alvoInterno("xl/workbook.xml", relacao.destino);
      if (!caminho.startsWith("xl/worksheets/") || !entradas.has(caminho)) {
        throw falha("XLSX_RELACIONAMENTO_INVALIDO", "Uma planilha aponta para uma parte ausente ou inesperada.");
      }
      const estado = atributo(aba, "state") ?? "visible";
      if (!["visible", "hidden", "veryHidden"].includes(estado)) throw falha("XLSX_XML_INVALIDO", "Uma planilha tem estado de visibilidade inválido.");
      relacaoAbas.push({ nome: atributo(aba, "name"), estado, caminho });
    }
    if (new Set(relacaoAbas.map((aba) => aba.nome)).size !== relacaoAbas.length || relacaoAbas.some((aba) => !aba.nome)) {
      throw falha("XLSX_XML_INVALIDO", "A pasta XLSX contém nomes de planilhas inválidos ou repetidos.");
    }
    const compartilhadas = [];
    let caracteresCompartilhados = 0;
    if (entradas.has("xl/sharedStrings.xml")) {
      const entrada = await lerParte(entradas.get("xl/sharedStrings.xml"), bytesXml, signal);
      bytesXml = entrada.bytes;
      const raiz = parsearXml(entrada.texto);
      if (nomeElemento(raiz) !== "sst" || raiz.namespaceURI !== NS_PLANILHA) throw falha("XLSX_FORMATO_INVALIDO", "Os textos compartilhados usam uma raiz ou namespace SpreadsheetML não suportado.");
      for (const item of filhos(raiz, "si")) {
        const texto = textoCompleto(item);
        caracteresCompartilhados += texto.length;
        if (compartilhadas.length >= LIMITE_TEXTO || texto.length > LIMITE_CELULA || caracteresCompartilhados > LIMITE_TEXTO) {
          throw falha("XLSX_LIMITE_TEXTO", "O arquivo contém texto compartilhado demais para ler com segurança.");
        }
        compartilhadas.push(texto);
      }
    }
    let formatos = [];
    if (entradas.has("xl/styles.xml")) {
      const entrada = await lerParte(entradas.get("xl/styles.xml"), bytesXml, signal);
      bytesXml = entrada.bytes;
      const raiz = parsearXml(entrada.texto);
      if (nomeElemento(raiz) !== "styleSheet" || raiz.namespaceURI !== NS_PLANILHA) throw falha("XLSX_FORMATO_INVALIDO", "Os estilos usam uma raiz ou namespace SpreadsheetML não suportado.");
      formatos = lerFormatos(raiz);
    }
    const sistema1904 = ["1", "true"].includes(atributo(primeiro(workbook, "workbookPr"), "date1904"));
    const cache = new Map();
    const planilhas = relacaoAbas.map((aba) => ({ nome: aba.nome, visivel: aba.estado === "visible", estado: aba.estado }));
    let fechado = false;
    const fechar = async () => {
      if (fechado) return;
      fechado = true;
      await leitor.close();
    };
    async function lerPlanilha(nome, opcoes = {}) {
      try {
      if (opcoes.signal?.aborted || signal?.aborted) throw falha("XLSX_LEITURA_CANCELADA", "A leitura do arquivo XLSX foi cancelada.");
      const aba = relacaoAbas.find((item) => item.nome === nome);
      if (!aba || aba.estado !== "visible") throw falha("XLSX_PLANILHA_INDISPONIVEL", "Selecione uma planilha visível.");
      if (cache.has(nome)) return cache.get(nome);
      const entrada = await lerParte(entradas.get(aba.caminho), bytesXml, opcoes.signal ?? signal);
      const relsCaminho = caminhoRelacoes(aba.caminho);
      if (relacoesCache.has(relsCaminho) && relacoesCache.get(relsCaminho).size) {
        throw falha("XLSX_RELACIONAMENTO_EXTERNO", "A planilha contém vínculos auxiliares externos ou não suportados.");
      }
      const raiz = parsearXml(entrada.texto);
      if (nomeElemento(raiz) !== "worksheet" || raiz.namespaceURI !== NS_PLANILHA) throw falha("XLSX_FORMATO_INVALIDO", "A planilha usa uma raiz ou namespace SpreadsheetML não suportado.");
      const avisos = [];
      const registros = carregarLinhas(raiz, compartilhadas, formatos, sistema1904, avisos);
      if (!registros.some((registro) => registro.celulas.some((celula) => celula.valor.trim()))) {
        throw falha("XLSX_PLANILHA_VAZIA", "A planilha selecionada está vazia. Escolha outra planilha ou arquivo.");
      }
      const resultado = { arquivo: arquivo.name, planilha: nome, registros, problemasGlobais: avisos };
      cache.set(nome, resultado);
      return resultado;
      } catch (erro) {
        await fechar().catch(() => {});
        if (opcoes.signal?.aborted || signal?.aborted) throw falha("XLSX_LEITURA_CANCELADA", "A leitura do arquivo XLSX foi cancelada.");
        throw erro;
      }
    }
    return { arquivo: arquivo.name, planilhas, lerPlanilha, fechar };
  } catch (erro) {
    await leitor.close().catch(() => {});
    if (signal?.aborted) throw falha("XLSX_LEITURA_CANCELADA", "A leitura do arquivo XLSX foi cancelada.");
    if (erro?.codigo) throw erro;
    throw falha("XLSX_ARQUIVO_ILEGIVEL", "Não foi possível ler este arquivo XLSX. Confira se ele não está vazio ou corrompido.");
  }
}

export const limitesXlsx = Object.freeze({
  arquivo: LIMITE_ARQUIVO,
  entradas: LIMITE_ENTRADAS,
  descompactado: LIMITE_DESCOMPACTADO,
  xml: LIMITE_XML,
  xmlTotal: LIMITE_XML_TOTAL,
  linhas: LIMITE_LINHAS,
  colunas: LIMITE_COLUNAS,
  celula: LIMITE_CELULA,
  texto: LIMITE_TEXTO,
});

export const xlsxInternos = Object.freeze({ parsearXml, decimalParaData, lerFormatos, alvoInterno });
