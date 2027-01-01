// Limites em unidades UTF-16 e linhas físicas. Recusar o texto inteiro evita prévias parciais.
const MAX_TEXTO = 512_000;
const MAX_LINHAS = 5_000;
const MAX_LINHA = 4_096;
const MAX_COLUNAS = 64;

const secoes = new Map([
  ["animais", "animal"], ["cadastro", "animal"], ["cadastro de animais", "animal"],
  ["pesagens", "pesagem"], ["pesagem", "pesagem"],
  ["vacinacao", "vacinacao"], ["vacinacoes", "vacinacao"],
]);

const rotulos = new Map([
  ["brinco", "numero_brinco"], ["nº brinco", "numero_brinco"], ["numero do brinco", "numero_brinco"],
  ["nome", "nome_generico"], ["nome do animal", "nome"], ["sexo", "sexo"],
  ["especie", "especie"], ["raca", "raca"], ["nascimento", "data_nascimento"],
  ["data de nascimento", "data_nascimento"], ["peso", "peso"], ["peso kg", "peso"],
  ["peso (kg)", "peso"], ["data da pesagem", "data_pesagem"],
  ["tipo de pesagem", "tipo_pesagem"], ["metodo", "metodo"],
  ["vacina", "vacina"], ["nome da vacina", "vacina"],
  ["aplicacao", "data_aplicacao"], ["data de aplicacao", "data_aplicacao"],
  ["proxima dose", "proxima_dose"], ["observacao", "observacao"],
  ["data", "data"], ["tipo", "tipo"], ["idade", "idade"],
]);

const camposAnimal = ["nome", "especie", "sexo", "raca", "data_nascimento"];
const camposPorTipo = {
  animal: [...camposAnimal, "peso"],
  pesagem: ["peso", "data_pesagem", "tipo_pesagem", "metodo", "observacao"],
  vacinacao: ["vacina", "data_aplicacao", "proxima_dose", "observacao"],
};
const obrigatorios = {
  animal: ["nome", "especie", "sexo"],
  pesagem: ["numero_brinco", "data_pesagem", "peso_kg", "tipo_pesagem"],
  vacinacao: ["numero_brinco", "vacina", "data_aplicacao"],
};
const sexos = new Map([["m", "M"], ["macho", "M"], ["f", "F"], ["femea", "F"]]);

function chave(texto) {
  return texto.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
}

function problema(codigo, campo, mensagem, linhaRelacionada) {
  const dados = { codigo, campo, mensagem };
  if (linhaRelacionada !== undefined) dados.linhaRelacionada = linhaRelacionada;
  return dados;
}

function dataCalendario(valor) {
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor);
  const iso = br ? br[3] + "-" + br[2] + "-" + br[1] : valor;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith("0000")) return;
  const data = new Date(iso + "T00:00:00Z");
  if (Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === iso) return iso;
}

export function interpretarCampo(item, campo, original) {
  const valor = original.trim();
  if (!valor) return;
  const pendente = (codigo, mensagem) => item.pendencias.push(problema(codigo, campo, mensagem));
  let resultado = valor;
  if (campo === "numero_brinco") {
    if (/^[0-9OI]+$/i.test(valor) && /\d/.test(valor) && /[OI]/i.test(valor)) {
      pendente("BRINCO_INCERTO", "Confira as letras O ou I entre os algarismos do brinco.");
    }
  } else if (campo.startsWith("data_") || campo === "proxima_dose") {
    resultado = dataCalendario(valor);
    if (!resultado) return pendente("DATA_INVALIDA", "Confira o calendário e informe o ano com quatro dígitos.");
  } else if (campo === "peso" || campo === "peso_kg") {
    const numero = valor.replace(/kg$/i, "").trimEnd();
    if (/^[\d.,]+$/.test(numero) && (/[.,].*[.,]/.test(numero) || /[.,]\d{3}$/.test(numero))) {
      return pendente("PESO_AMBIGUO", "Confira os separadores decimais e de milhar.");
    }
    resultado = Number(numero.replace(",", "."));
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(numero) || !Number.isFinite(resultado) || resultado > Number.MAX_SAFE_INTEGER / 100) {
      return pendente("PESO_INVALIDO", "Informe um peso legível, sem conversão de unidade.");
    }
  } else if (campo === "sexo") {
    resultado = sexos.get(chave(valor));
    if (!resultado) return pendente("SEXO_INVALIDO", "Confira o sexo informado.");
  } else if (campo === "tipo_pesagem" || campo === "metodo") {
    resultado = chave(valor).replace(/[ -]+/g, "_").toUpperCase();
  }
  item.campos[campo] = resultado;
}

// Sem aspas ou escapes de CSV. Partes desconhecidas continuam disponíveis na origem.
function extrairParte(original, secao) {
  const valor = original.trim();
  const separador = original.indexOf(":");
  if (separador >= 0) {
    const rotulo = original.slice(0, separador);
    const campo = rotulos.get(chave(rotulo));
    if (campo) return { rotulo, campo, valor: original.slice(separador + 1) };
  }
  const marcado = /^(brinco|nº brinco|n[uú]mero do brinco|peso|data)\s+(.+)$/iu.exec(valor);
  if (marcado) return { rotulo: marcado[1], campo: rotulos.get(chave(marcado[1])), valor: marcado[2] };
  let campo = null;
  if (sexos.has(chave(valor))) campo = "sexo";
  else if (/^\d[\d.,]*\s*kg$/i.test(valor)) campo = "peso";
  else if (/^\d+\s+(?:mês|mes|meses|anos?|dias?)$/i.test(valor)) campo = "idade";
  else if (/^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}$/.test(valor)) campo = "data";
  else if (/^vacina\s+\S/i.test(valor) || secao === "vacinacao" && /^imunizante\s+\S/i.test(valor)) campo = "vacina";
  return { rotulo: null, campo, valor: original };
}

function identificarTipos(campos, secao) {
  const tem = (campo) => campos.has(campo);
  const vacinacao = tem("data_aplicacao") || tem("vacina") || tem("proxima_dose") || secao === "vacinacao";
  const pesagem = tem("data_pesagem") || tem("tipo_pesagem") || tem("metodo") || secao === "pesagem"
    || (tem("peso") && (tem("tipo") || (tem("data") && !vacinacao)));
  const animal = camposAnimal.some(tem) || tem("idade") || secao === "animal"
    || (tem("nome_generico") && tem("numero_brinco") && !pesagem && !vacinacao);
  return [animal && "animal", pesagem && "pesagem", vacinacao && "vacinacao"].filter(Boolean);
}

// Em tabelas mistas o cabeçalho define o significado, mas somente células
// preenchidas justificam um segundo candidato na mesma linha.
function tiposPresentes(tipos, valores) {
  if (tipos.length < 2) return tipos;
  const preenchidos = tipos.filter((tipo) => camposPorTipo[tipo].some((campo) => {
    if (campo === "peso" && tipo === "animal" && tipos.includes("pesagem")) return false;
    if (campo === "observacao") return false;
    return valores.get(campo)?.trim();
  }));
  return preenchidos;
}

function interpretarLinha(origem, textoOriginal, originais, secao, problemas) {
  const chaves = new Set(originais.map((parte) => parte.campo).filter(Boolean));
  const contexto = identificarTipos(chaves, secao);
  const eventos = contexto.filter((tipo) => tipo !== "animal");
  function resolver(campo) {
    if (campo === "nome_generico") {
      if (contexto.includes("animal")) return "nome";
      if (secao === "vacinacao" && !chaves.has("vacina")) return "vacina";
    } else if (campo === "data" && eventos.length === 1) {
      return eventos[0] === "pesagem" ? "data_pesagem" : "data_aplicacao";
    } else if (campo === "tipo" && eventos.length === 1 && eventos[0] === "pesagem") {
      return "tipo_pesagem";
    } else if (!["nome_generico", "data", "tipo", "observacao"].includes(campo)) {
      return campo;
    } else if (campo === "observacao" && eventos.length === 1) {
      return campo;
    }
    return undefined;
  }

  const valores = new Map();
  for (const parte of originais) {
    const campo = resolver(parte.campo);
    if (campo === null) {
      problemas.push(problema("NAO_RECONHECIDO", null, "Revise o trecho ou a coluna sem identificação."));
    } else if (campo === "idade") {
      problemas.push(problema("IDADE_INFORMADA", campo, "Idade informada, sem data de nascimento deduzida."));
    } else if (campo === undefined) {
      problemas.push(problema("CAMPO_AMBIGUO", parte.campo, "Confirme o significado do campo."));
      if (parte.campo === "data" && parte.valor.trim() && !dataCalendario(parte.valor.trim())) {
        problemas.push(problema("DATA_INVALIDA", parte.campo, "Informe uma data completa e válida."));
      }
    } else if (valores.has(campo)) {
      valores.set(campo, null);
      problemas.push(problema("CAMPO_REPETIDO", campo, "Há mais de uma coluna ou valor para o mesmo campo."));
    } else {
      valores.set(campo, parte.valor);
    }
  }
  const tipos = tiposPresentes(contexto, valores);
  if (!tipos.length) {
    tipos.push("indefinido");
    problemas.push(problema("CONTEXTO_INSUFICIENTE", null, "Indique o tipo de registro."));
  }
  if (valores.has("peso") && !tipos.includes("animal") && !tipos.includes("pesagem")) {
    problemas.push(problema("PESO_SEM_CONTEXTO", "peso", "Indique se o peso é cadastral ou uma pesagem."));
  }

  return tipos.map((tipo) => {
    const item = {
      idLocal: origem.linha + "-" + tipo, tipo, origem, textoOriginal, camposOriginais: originais,
      campos: {}, referenciaAnimal: null, referenciaVacina: null, pendencias: [...problemas], avisos: [],
    };
    for (const [campo, valor] of valores) {
      if (valor === null) continue;
      if (campo !== "numero_brinco" && tipo !== "indefinido" && !camposPorTipo[tipo].includes(campo)) continue;
      if (campo === "peso" && tipo === "animal" && tipos.includes("pesagem")) continue;
      interpretarCampo(item, tipo === "pesagem" && campo === "peso" ? "peso_kg" : campo, valor);
    }
    completarItem(item);
    if (tipo === "vacinacao" && !chaves.has("data_aplicacao") && secao !== "vacinacao") {
      item.pendencias.push(problema("APLICACAO_INCERTA", "vacina", "Confirme se a vacina foi aplicada."));
    }
    return item;
  });
}

export function completarItem(item) {
  item.referenciaAnimal = item.campos.numero_brinco ?? null;
  item.referenciaVacina = item.campos.vacina ?? null;
  for (const campo of obrigatorios[item.tipo] ?? []) {
    if (!(campo in item.campos) && !item.pendencias.some(p => p.campo === campo)) {
      item.pendencias.push(problema("CAMPO_AUSENTE", campo, "Preencha o campo ausente para revisão."));
    }
  }
}

function relacionarPesagens(pesagens) {
  // null consulta qualquer valor, "" representa um campo ausente.
  // Duas amostras por chave bastam para não apontar para a própria linha.
  const indice = new Map();
  function chaveEvento(item, tipo, metodo) {
    const { data_pesagem, peso_kg } = item.campos;
    return JSON.stringify([item.referenciaAnimal, data_pesagem, peso_kg, tipo, metodo]);
  }
  for (const item of pesagens) {
    for (const tipo of [item.campos.tipo_pesagem ?? "", null]) {
      for (const metodo of [item.campos.metodo ?? "", null]) {
        const chave = chaveEvento(item, tipo, metodo);
        const amostras = indice.get(chave);
        if (!amostras) indice.set(chave, [item]);
        else if (amostras.length === 1) amostras.push(item);
      }
    }
  }

  // Um valor explícito só combina com ele mesmo ou com um campo em branco.
  const opcoes = (valor) => valor === undefined ? [null] : [valor, ""];
  for (const item of pesagens) {
    let outro;
    for (const tipo of opcoes(item.campos.tipo_pesagem)) {
      for (const metodo of opcoes(item.campos.metodo)) {
        const amostras = indice.get(chaveEvento(item, tipo, metodo));
        outro = amostras?.find((candidato) => candidato !== item);
        if (outro) break;
      }
      if (outro) break;
    }
    if (!outro) continue;
    const completa = [item, outro].every((i) => i.campos.tipo_pesagem && i.campos.metodo);
    const mensagem = completa ? "Pesagens equivalentes. Confira se houve duas medições."
      : "Pesagens compatíveis com tipo ou método ausente. Confira os dados.";
    item.avisos.push({
      ...problema("POSSIVEL_DUPLICIDADE", null, mensagem, outro.origem.linha),
      comparacao: completa ? "equivalente" : "incompleta",
    });
  }
}

// Cada cópia aponta para a primeira linha, que aponta para a segunda.
// Se o catálogo separar produtos, a referência visível pode mudar de destino.
export function primeiraLinha(item) {
  const aviso = item.avisos.find(a => a.codigo === "LINHA_REPETIDA");
  if (aviso) return aviso.primeiraLinha ?? Math.min(item.origem.linha, aviso.linhaRelacionada);
}

// Antes da conferência, o fabricante só distingue candidatos. Depois dela,
// somente a identificação validada do catálogo distingue produtos.
export function relacionarVacinacoes(itens, { reconferir = false } = {}) {
  const grupos = new Map();
  function agrupar(chave, item, identidade) {
    if (!grupos.has(chave)) grupos.set(chave, { todos: [], produtos: new Map() });
    const grupo = grupos.get(chave);
    if (!grupo.produtos.has(identidade)) grupo.produtos.set(identidade, []);
    grupo.produtos.get(identidade).push(item);
    grupo.todos.push(item);
  }

  for (const item of itens) {
    if (item.ignorado || item.tipo !== "vacinacao") continue;
    const { data_aplicacao, vacina, fabricante } = item.campos;
    const produto = item.conferencia?.vacinacao?.vacina;
    const identidade = produto ? (produto.codigo === "IDENTIFICADA" ? produto.id : null) : fabricante || null;
    // Uma repetição local pode ter produtos oficiais distintos, mesmo sem brinco ou data.
    const linha = reconferir && primeiraLinha(item);
    if (linha) agrupar(linha, item, identidade);
    if (item.referenciaAnimal && data_aplicacao && vacina) {
      agrupar(JSON.stringify([item.referenciaAnimal, data_aplicacao, vacina]), item, identidade);
    }
  }

  // Uma referência por linha. Um produto indefinido pode coincidir com qualquer
  // candidato, sem ligar diretamente dois produtos distintos por transitividade.
  const outraLinha = (grupo, item) => grupo?.[0] === item ? grupo[1] : grupo?.[0];
  for (const [chave, { todos, produtos }] of grupos) {
    const textual = typeof chave === "number";
    if (textual && produtos.size === 1) continue;
    for (const [identidade, iguais] of produtos) {
      const alternativas = identidade === null ? todos : produtos.get(null);
      for (const item of iguais) {
        const relacionado = outraLinha(iguais, item) ?? outraLinha(alternativas, item);
        if (textual) {
          item.avisos = item.avisos.filter(a => a.codigo !== "LINHA_REPETIDA");
          if (relacionado) item.avisos.push({ ...problema("LINHA_REPETIDA", null,
            "Linha idêntica no texto.", relacionado.origem.linha), primeiraLinha: chave });
        } else if (relacionado) item.avisos.push(problema("POSSIVEL_DUPLICIDADE", null,
          "Evento semelhante, confira se houve mais de um registro.", relacionado.origem.linha));
      }
    }
  }
}

// Relacionar cada ocorrência à primeira mantém o tamanho da saída linear, mesmo com muitas cópias.
function relacionar(itens) {
  const linhas = new Map();
  const pesagens = [];
  const cadastros = new Map();
  function registrar(indice, chave, item, codigo, mensagem) {
    const anterior = indice.get(chave);
    if (!anterior) {
      indice.set(chave, item);
      return;
    }
    if (anterior.origem.linha === item.origem.linha) return;
    item.avisos.push(problema(codigo, null, mensagem, anterior.origem.linha));
    if (!anterior.avisos.some((aviso) => aviso.codigo === codigo)) {
      anterior.avisos.push(problema(codigo, null, mensagem, item.origem.linha));
    }
  }

  const valoresPorCampo = new Map();
  for (const item of itens) {
    // A mesma linha pode originar vários candidatos ou mudar de sentido sob outro cabeçalho.
    // Os campos já incluem as edições. A ordem das colunas não faz parte da identidade.
    const campos = Object.keys(item.campos).sort().map(campo => [campo, item.campos[campo]]);
    const chaveLinha = JSON.stringify([item.tipo, item.textoOriginal, campos]);
    registrar(linhas, chaveLinha, item, "LINHA_REPETIDA", "Linha idêntica no texto.");
    const brinco = item.referenciaAnimal;
    if (!brinco) continue;
    const c = item.campos;
    if (item.tipo === "animal") {
      registrar(cadastros, brinco, item, "MESMO_BRINCO", "Outro cadastro usa o mesmo brinco.");
      for (const campo of camposPorTipo.animal) {
        if (c[campo] === undefined) continue;
        const chaveCampo = JSON.stringify([brinco, campo]);
        const grupo = valoresPorCampo.get(chaveCampo);
        if (!grupo) {
          valoresPorCampo.set(chaveCampo, { primeiro: item });
        } else if (!grupo.divergente && grupo.primeiro.campos[campo] !== c[campo]) {
          grupo.divergente = item;
        }
      }
    } else if (item.tipo === "pesagem" && c.data_pesagem && c.peso_kg !== undefined) {
      pesagens.push(item);
    }
  }
  // Inclui também as repetições do primeiro valor, antes ou depois da divergência.
  for (const item of itens) {
    if (item.tipo !== "animal" || !item.referenciaAnimal) continue;
    for (const campo of camposPorTipo.animal) {
      if (item.campos[campo] === undefined) continue;
      const { primeiro, divergente } = valoresPorCampo.get(JSON.stringify([item.referenciaAnimal, campo]));
      if (!divergente) continue;
      const outro = item.campos[campo] === primeiro.campos[campo] ? divergente : primeiro;
      item.pendencias.push(problema("CADASTRO_CONFLITANTE", campo,
        "Valores diferentes para o mesmo brinco.", outro.origem.linha));
    }
  }
  relacionarPesagens(pesagens);
  relacionarVacinacoes(itens);
}

export function recalcularRelacoes(original, itens) {
  relacionar(itens.filter(item => !item.ignorado));
  return { ...original, ...resumir(original.textoOriginal, itens, original.erros) };
}

function resumir(textoOriginal, itens, erros = []) {
  const resumo = { total: itens.length, porTipo: {}, comPendencias: 0, comAvisos: 0 };
  for (const item of itens) {
    item.situacao = item.pendencias.length || item.avisos.length ? "revisar" : "interpretado";
    resumo.porTipo[item.tipo] = (resumo.porTipo[item.tipo] ?? 0) + 1;
    if (item.pendencias.length) resumo.comPendencias++;
    if (item.avisos.length) resumo.comAvisos++;
  }
  return { textoOriginal, itens, resumo, erros };
}

export function classificarColunasArquivo(rotulosArquivo) {
  return mapearCabecalhoArquivo(rotulosArquivo.map(valor => ({ valor }))).classificacao;
}

export function identificarSecaoArquivo(valor) {
  return secoes.get(chave(String(valor ?? "")).replace(/:$/, "").trim()) ?? null;
}

export function mapearCabecalhoArquivo(celulas, atual = null) {
  const colunas = celulas.map(c => ({
    rotulo: String(c.rotulo ?? c.valor ?? ""),
    campo: c.campo ?? rotulos.get(chave(String(c.rotulo ?? c.valor ?? ""))) ?? null,
  }));
  const classificacao = classificarCabecalho(colunas, atual);
  const campos = colunas.map(c => c.campo).filter(Boolean);
  const perdeIdentificador = ["completo", "parcial"].includes(classificacao) &&
    atual?.colunas.some(c => c.campo === "numero_brinco") && !campos.includes("numero_brinco");
  const ambiguo = perdeIdentificador || new Set(campos).size < campos.length;
  return { colunas, classificacao: ambiguo ? "suspender" : classificacao };
}

function preservarMetadadosCelula(celula) {
  const metadados = {};
  for (const campo of ["valorBruto", "tipo", "estilo"]) {
    if (celula[campo] !== undefined) metadados[campo] = celula[campo];
  }
  return metadados;
}

/** Interpreta células estruturadas sem reconstruir uma linha delimitada. */
export function interpretarLinhasArquivo(registros, {
  fonte, arquivo, planilha = null, textoOriginal = "", problemasGlobais = [],
} = {}) {
  const recusar = (codigo, mensagem, linha) => resumir(textoOriginal, [], [problema(codigo, null, mensagem, linha)]);
  if (!Array.isArray(registros) || !["csv", "xlsx"].includes(fonte)) {
    return recusar("ARQUIVO_INVALIDO", "Não foi possível interpretar as linhas estruturadas do arquivo.");
  }
  if (registros.length > MAX_LINHAS) return recusar("LIMITE_LINHAS", "A planilha excede 5.000 linhas. Reduza o arquivo antes de importar.");

  const itens = [];
  const erros = problemasGlobais.map(p => problema(p.codigo, null, p.mensagem, p.linha));
  let secao = null;
  let cabecalho = null;
  let suspenso = false;
  let caracteres = 0;

  for (const registro of registros) {
    const linha = registro.linha;
    const celulas = registro.celulas;
    if (!Number.isInteger(linha) || linha < 1 || linha > MAX_LINHAS || !Array.isArray(celulas)) {
      return recusar("ARQUIVO_INVALIDO", "A estrutura das linhas do arquivo é inválida.");
    }
    if (celulas.length > MAX_COLUNAS) return recusar("LIMITE_COLUNAS", "A planilha excede 64 colunas.", linha);
    if (celulas.some(c => typeof c.valor !== "string" || c.valor.length > MAX_LINHA)) {
      return recusar("LIMITE_CELULA", "Uma célula excede 4.096 caracteres.", linha);
    }
    caracteres += celulas.reduce((soma, celula) => soma + celula.valor.length, 0);
    if (caracteres > MAX_TEXTO) return recusar("LIMITE_TEXTO", "A planilha excede 512.000 caracteres. Divida o arquivo.", linha);

    const valores = celulas.map(c => c.valor);
    if (valores.every(valor => !valor.trim())) continue;
    if (valores.length === 1) {
      const titulo = identificarSecaoArquivo(valores[0]);
      if (titulo) {
        secao = titulo;
        cabecalho = null;
        suspenso = false;
        continue;
      }
    }

    const problemas = [];
    const { colunas: colunasCandidatas, classificacao } = mapearCabecalhoArquivo(celulas, cabecalho);
    if (classificacao === "completo" || classificacao === "parcial") {
      const campos = new Set(colunasCandidatas.map(c => c.campo));
      campos.delete("nome_generico");
      const tipos = identificarTipos(campos, null);
      if (tipos.length && !tipos.includes(secao)) secao = null;
      cabecalho = { colunas: colunasCandidatas, linha };
      suspenso = false;
      continue;
    }
    if (classificacao === "suspender") {
      secao = null;
      cabecalho = null;
      suspenso = true;
    }

    let originais;
    const camposComProblema = new Set();
    if (suspenso || classificacao === "dados_ambiguos") {
      originais = celulas.map(c => ({ campo: null, rotulo: null, valor: c.valor, ...preservarMetadadosCelula(c) }));
      problemas.push(problema("CABECALHO_AMBIGUO", null, "Confira se a linha contém dados ou um novo cabeçalho."));
    } else if (cabecalho && celulas.length === cabecalho.colunas.length) {
      originais = celulas.map((celula, indice) => ({
        ...cabecalho.colunas[indice], valor: celula.valor, ...preservarMetadadosCelula(celula),
      }));
      for (let indice = 0; indice < celulas.length; indice++) {
        const p = celulas[indice].problema;
        if (p) {
          const campo = cabecalho.colunas[indice].campo;
          if (campo) camposComProblema.add(campo);
          problemas.push({ ...problema(p.codigo, campo, p.mensagem), valorOriginal: celulas[indice].valor });
        }
      }
    } else {
      originais = celulas.map(c => ({ campo: null, rotulo: null, valor: c.valor, ...preservarMetadadosCelula(c) }));
      problemas.push(problema(cabecalho ? "COLUNAS_IRREGULARES" : "SEM_CABECALHO", null,
        cabecalho ? "Confira a quantidade de colunas desta linha." : "Confira o cabeçalho e a posição das colunas."));
    }
    const original = typeof registro.textoOriginal === "string" ? registro.textoOriginal : valores.join(" · ");
    const origem = { fonte, arquivo, planilha, linha, linhaCabecalho: cabecalho?.linha ?? null, secao };
    const contexto = originais.some(parte => parte.campo) ? secao : null;
    const inicio = itens.length;
    itens.push(...interpretarLinha(origem, original, originais, contexto, problemas));
    if (camposComProblema.size) {
      for (const item of itens.slice(inicio)) {
        for (const campo of camposComProblema) {
          const campoItem = campo === "nome_generico" ? (item.tipo === "vacinacao" ? "vacina" : "nome")
            : campo === "peso" && item.tipo === "pesagem" ? "peso_kg" : campo;
          delete item.campos[campoItem];
        }
        if (camposComProblema.has("numero_brinco")) {
          item.pendencias.push(problema("BRINCO_INCERTO", "numero_brinco",
            "Confira o identificador antes de usar este registro na conferência."));
        }
        item.referenciaAnimal = item.campos.numero_brinco ?? null;
        for (const campo of camposComProblema) {
          const problemaCelula = problemas.find(p => p.campo === campo);
          if (problemaCelula) {
            const campoItem = campo === "nome_generico" ? (item.tipo === "vacinacao" ? "vacina" : "nome")
              : campo === "peso" && item.tipo === "pesagem" ? "peso_kg" : campo;
            item.pendencias.push({ ...problemaCelula, campo: campoItem });
          }
        }
        completarItem(item);
      }
    }
  }
  relacionar(itens);
  return { fonte, arquivo, planilha, ...resumir(textoOriginal, itens, erros) };
}

function classificarCabecalho(colunas, atual) {
  const conhecidas = colunas.filter((coluna) => coluna.campo);
  if (conhecidas.length === colunas.length) return "completo";
  if (!conhecidas.length) return "dados";

  if (colunas.some(({ rotulo }) => sexos.has(chave(rotulo)))) {
    return conhecidas.length >= 2 ? "dados_ambiguos" : "dados";
  }
  // Uma célula vazia, numérica ou de data entre vários rótulos não confirma a ordem.
  if (colunas.some(({ rotulo }) => !rotulo.trim() || /^\d[\d.,/-]*(?:\s*kg)?$/i.test(rotulo.trim()))) {
    return conhecidas.length >= 2 ? "suspender" : "dados";
  }
  if (!atual) return "parcial";

  // A assinatura compara identidades, nunca determina a posição usada para ler células.
  const assinatura = (lista) => JSON.stringify(lista.map((c) => c.campo ?? "?" + chave(c.rotulo)).sort());
  if (atual.colunas && assinatura(colunas) === assinatura(atual.colunas)) return "parcial";
  const campos = new Set(conhecidas.map((c) => c.campo));
  if (campos.size >= 2 && colunas.length - conhecidas.length === 1) return "parcial";
  return "suspender";
}

function campoRotulado(trecho) {
  const indice = trecho.indexOf(":");
  return indice < 0 ? undefined : rotulos.get(chave(trecho.slice(0, indice)));
}

function separadorTabela(original, cabecalho) {
  if (cabecalho && original.includes(cabecalho.separador)) return cabecalho.separador;
  if (original.includes(":") && original.split("|").some(campoRotulado)) return null;
  if (original.includes("\t")) return "\t";
  return original.includes(";") ? ";" : null;
}

function separarTexto(original, secao, problemas) {
  const blocos = original.split("|");
  if (!blocos.some(campoRotulado)) return original.split(/\|| - /);

  const partes = [];
  for (const bloco of blocos) {
    const segmentos = bloco.split(" - ");
    // Com apenas o brinco rotulado, exigir outros sinais de uma lista semiestruturada.
    if (blocos.length === 1 && segmentos.length >= 3 && campoRotulado(segmentos[0]) === "numero_brinco"
        && !segmentos.slice(1).some(campoRotulado)) {
      const sinais = new Set(segmentos.slice(1).map((s) => extrairParte(s, secao).campo).filter(Boolean));
      if (sinais.size < 2) problemas.push(problema("ESTRUTURA_AMBIGUA", null, "Confira os limites do brinco e dos demais campos."));
      return segmentos;
    }
    // Dentro de um bloco rotulado, só outro rótulo explícito encerra o valor.
    let inicio = 0;
    for (let i = 1; i < segmentos.length; i++) {
      if (!campoRotulado(segmentos[i])) continue;
      partes.push(segmentos.slice(inicio, i).join(" - "));
      inicio = i;
    }
    partes.push(segmentos.slice(inicio).join(" - "));
  }
  return partes;
}

/**
 * Interpretação local, sem validação oficial ou resolução de IDs.
 * @param {string} texto Texto colado, preservado integralmente mesmo se exceder um limite.
 * @returns {{textoOriginal: string, itens: object[], resumo: object, erros: object[]}}
 * Cada candidato tem origem (linha física a partir de 1), camposOriginais ordenados,
 * campos normalizados, referências textuais e problemas com código, campo e linha relacionada.
 * "interpretado" indica apenas que a leitura sintática não encontrou pendências.
 */
export function interpretarTexto(texto) {
  const recusar = (codigo, mensagem, linha) => resumir(texto, [], [problema(codigo, null, mensagem, linha)]);
  if (texto.length > MAX_TEXTO) return recusar("LIMITE_TEXTO", "Limite de 512.000 caracteres. Divida o texto.");
  const linhas = texto.replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  if (linhas.length > MAX_LINHAS) return recusar("LIMITE_LINHAS", "Divida o texto em até 5.000 linhas.");
  const itens = [];
  let secao = null;
  let cabecalho = null;
  for (const [indice, original] of linhas.entries()) {
    const linha = indice + 1;
    if (original.length > MAX_LINHA) return recusar("LIMITE_LINHA", "Limite de 4.096 caracteres por linha.", linha);
    if (!original.trim()) continue;
    const titulo = secoes.get(chave(original).replace(/:$/, "").trim());
    if (titulo) {
      secao = titulo;
      cabecalho = null;
      continue;
    }

    const problemas = [];
    // O delimitador da tabela tem precedência sobre pontuação interna das células.
    const separador = separadorTabela(original, cabecalho);
    const partes = separador ? original.split(separador) : separarTexto(original, secao, problemas);
    if (partes.length > MAX_COLUNAS) return recusar("LIMITE_COLUNAS", "Limite de 64 campos por linha.", linha);
    let originais;
    if (separador) {
      const colunas = partes.map((rotulo) => ({ rotulo, campo: rotulos.get(chave(rotulo)) ?? null }));
      const estrutura = classificarCabecalho(colunas, cabecalho);
      if (estrutura === "completo" || estrutura === "parcial") {
        // "Nome" sozinho não deve substituir uma seção explícita de vacinação.
        const campos = new Set(colunas.map((coluna) => coluna.campo));
        campos.delete("nome_generico");
        const tipos = identificarTipos(campos, null);
        if (tipos.length && !tipos.includes(secao)) secao = null;
        cabecalho = { colunas, separador, linha };
        continue;
      }
      if (estrutura === "suspender") cabecalho = { separador, suspenso: true };
      if (cabecalho?.suspenso || estrutura === "dados_ambiguos") {
        problemas.push(problema("CABECALHO_AMBIGUO", null, "Confira se a linha contém dados ou um novo cabeçalho."));
      }
      if (cabecalho?.suspenso) {
        secao = null;
      } else if (separador !== cabecalho?.separador || partes.length !== cabecalho.colunas.length) {
        const codigo = cabecalho ? "COLUNAS_IRREGULARES" : "SEM_CABECALHO";
        problemas.push(problema(codigo, null, "Confira o cabeçalho e a posição das colunas."));
      } else {
        originais = partes.map((valor, i) => ({ ...cabecalho.colunas[i], valor }));
      }
    } else {
      cabecalho = null;
      if (!problemas.length) originais = partes.map((parte) => extrairParte(parte, secao));
    }
    originais ??= partes.map((valor) => ({ campo: null, rotulo: null, valor }));
    const origem = { fonte: "texto", linha, linhaCabecalho: cabecalho?.linha ?? null, secao };
    const contexto = originais.some((parte) => parte.campo) ? secao : null;
    itens.push(...interpretarLinha(origem, original, originais, contexto, problemas));
  }
  relacionar(itens);
  return resumir(texto, itens);
}
