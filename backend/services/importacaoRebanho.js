const { normalizarNumeroBrinco, validarCamposPermitidos } = require("../utils/validacoes");
const { normalizarDadosAnimal } = require("../utils/validacaoAnimal");
const { CAMPOS_PESAGEM, conferirPesagens } = require("./conferenciaPesagens");
const { CAMPOS_VACINACAO, conferirVacinacoes } = require("./conferenciaVacinacoes");

// Os dois limites são independentes: 200 itens e 100 KB de JSON no Express.
const LIMITE_ITENS = 200;
const CAMPOS = ["idLocal", "tipo", "numero_brinco", "incerto", "dados"];
const CAMPOS_COM_INCERTEZAS = [...CAMPOS, "aplicacaoIncerta", "vacinaIncerta"];
const CAMPOS_CADASTRO = ["nome", "especie", "sexo", "raca", "data_nascimento", "peso"];
const CAMPOS_POR_TIPO = new Map([
  ["animal", CAMPOS_CADASTRO], ["pesagem", CAMPOS_PESAGEM], ["vacinacao", CAMPOS_VACINACAO],
]);
const MENSAGENS = {
  ANIMAL_ENCONTRADO: "Animal encontrado na propriedade.",
  BRINCO_NAO_ENCONTRADO: "Brinco não encontrado nesta propriedade. Revise a identificação.",
  BRINCO_AUSENTE: "Informe o brinco do animal.",
  BRINCO_INVALIDO: "Informe o brinco como texto válido de até 50 caracteres.",
  BRINCO_INCERTO: "Confirme a identificação do animal antes de consultar o brinco.",
};

/**
 * Projeção de interpretarTexto: enviar somente idLocal, tipo, numero_brinco
 * (referenciaAnimal), incerto e, para candidatos, dados da modalidade.
 * Em vacinação com dados, projetar a pendência APLICACAO_INCERTA como
 * aplicacaoIncerta: true. Usar vacinaIncerta para dúvida sobre o produto.
 * Conservar os avisos e o texto da prévia no cliente, associados por idLocal.
 * Marcar incerto quando houver dúvida sobre o brinco ou a estrutura da linha,
 * ou se a identificação ainda aguarda confirmação.
 * Itens indefinidos ficam na revisão local. Nenhum resultado autoriza gravação.
 */
function validarLote(dados) {
  if (validarCamposPermitidos(dados, ["itens"]).erro || !Array.isArray(dados.itens) || !dados.itens.length) {
    return { erro: "Envie somente uma lista não vazia de itens." };
  }
  if (dados.itens.length > LIMITE_ITENS) {
    return { erro: `Envie no máximo ${LIMITE_ITENS} itens por conferência.` };
  }
  const ids = new Set();
  for (const [indice, item] of dados.itens.entries()) {
    const posicao = `Item ${indice + 1}`;
    const vacinacao = item?.tipo === "vacinacao" && item.dados !== undefined;
    if (validarCamposPermitidos(item, vacinacao ? CAMPOS_COM_INCERTEZAS : CAMPOS).erro) {
      return { erro: `${posicao}: estrutura inválida.` };
    }
    if (typeof item.idLocal !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(item.idLocal) || ids.has(item.idLocal)) {
      return { erro: `${posicao}: idLocal inválido ou repetido.` };
    }
    ids.add(item.idLocal);
    const campos = CAMPOS_POR_TIPO.get(item.tipo);
    if (!campos) return { erro: `${posicao}: tipo não suportado.` };
    if (item.dados !== undefined && validarCamposPermitidos(item.dados, campos).erro) {
      return { erro: `${posicao}: dados incompatíveis ou com campos não permitidos.` };
    }
    for (const campo of ["incerto", "aplicacaoIncerta", "vacinaIncerta"]) {
      if (item[campo] !== undefined && typeof item[campo] !== "boolean") {
        return { erro: `${posicao}: ${campo} deve ser booleano.` };
      }
    }
  }
  return { valor: dados.itens };
}

function identificarReferencia(item) {
  const { valor, erro } = normalizarNumeroBrinco(item.numero_brinco);
  // NUL não cabe em text e um surrogate isolado seria substituído ao codificar em UTF-8.
  if (erro || (valor && (valor.includes("\0") || !valor.isWellFormed()))) return { codigo: "BRINCO_INVALIDO" };
  if (!valor) return { codigo: "BRINCO_AUSENTE" };
  if (item.incerto) return { codigo: "BRINCO_INCERTO", brincoIncerto: valor };
  return { brinco: valor };
}

function vazio(valor) {
  return valor == null || (typeof valor === "string" && !valor.trim());
}

function avaliarCadastro(item, propriedadeId, animal, referencia) {
  const { valor, erros } = normalizarDadosAnimal({
    ...item.dados, propriedade_id: propriedadeId, numero_brinco: item.numero_brinco,
  });
  const pendencias = [];
  const comparacoes = [];
  for (const campo of CAMPOS_CADASTRO) {
    // Em um animal identificado, ausência de informação nunca pede remoção.
    if (animal && vazio(item.dados[campo])) continue;
    if (erros[campo]) {
      pendencias.push({ campo, codigo: "CAMPO_INVALIDO", mensagem: erros[campo] });
    } else if (animal) {
      // O driver entrega DATE como YYYY-MM-DD e NUMERIC pode vir como texto.
      const atual = animal[campo];
      const informado = valor[campo];
      if (vazio(atual)) {
        comparacoes.push({ campo, codigo: "INFORMACAO_NOVA", atual: null, informado });
      } else if ((campo === "peso" ? Number(atual) : atual.trim()) === informado) {
        comparacoes.push({ campo, codigo: "EQUIVALENTE" });
      } else {
        comparacoes.push({ campo, codigo: "DIVERGENTE", atual, informado });
      }
    }
  }

  let codigo;
  if (referencia.codigo === "BRINCO_AUSENTE") {
    codigo = "SEM_BRINCO";
    pendencias.push({ campo: "numero_brinco", codigo: "REVISAO_IDENTIDADE",
      mensagem: "Confirme a identidade do animal antes de prosseguir sem brinco." });
  } else if (referencia.codigo) {
    codigo = "IDENTIFICACAO_PENDENTE";
    pendencias.push({ campo: "numero_brinco", codigo: referencia.codigo, mensagem: MENSAGENS[referencia.codigo] });
  } else if (animal) codigo = "EXISTENTE";
  else codigo = pendencias.length ? "CADASTRO_INVALIDO" : "NOVO_CANDIDATO";

  return { idLocal: item.idLocal, valor, cadastro: { codigo, pendencias, comparacoes } };
}

// Dois exemplos distintos bastam para apontar um conflito para cada linha,
// mesmo em grupos grandes. Não completar campos de uma linha com os de outra.
function marcarRepeticoes(grupo) {
  for (const candidato of grupo) {
    const outro = candidato === grupo[0] ? grupo[1] : grupo[0];
    candidato.cadastro.pendencias.push({
      campo: "numero_brinco", codigo: "CADASTRO_REPETIDO", idLocalRelacionado: outro.idLocal,
    });
    if (candidato.cadastro.codigo === "NOVO_CANDIDATO") candidato.cadastro.codigo = "CADASTRO_REPETIDO";
  }
  for (const campo of CAMPOS_CADASTRO) {
    const informados = grupo.filter((c) => !vazio(c.valor[campo]));
    if (informados.length < 2) continue;
    const primeiro = informados[0];
    const diferente = informados.find((c) => c.valor[campo] !== primeiro.valor[campo]);
    if (!diferente) continue;
    for (const candidato of informados) {
      const outro = candidato.valor[campo] === primeiro.valor[campo] ? diferente : primeiro;
      candidato.cadastro.pendencias.push({
        campo, codigo: "CADASTRO_CONFLITANTE", idLocalRelacionado: outro.idLocal,
      });
    }
  }
}

function resolverVinculo(grupo, animal) {
  // Peso pode mudar sem colocar a identidade do animal em dúvida.
  const ambiguo = grupo.some(({ cadastro }) =>
    cadastro.codigo === "IDENTIFICACAO_PENDENTE" ||
    cadastro.comparacoes.some((c) => c.codigo === "DIVERGENTE" && c.campo !== "peso") ||
    cadastro.pendencias.some((p) => p.codigo === "CADASTRO_CONFLITANTE" && p.campo !== "peso"));
  if (ambiguo || (!animal && grupo.length > 1)) return { codigo: "PENDENTE_AMBIGUIDADE" };
  if (animal) return { codigo: "ANIMAL_EXISTENTE" };
  const [candidato] = grupo;
  if (candidato.cadastro.codigo !== "NOVO_CANDIDATO") return { codigo: "PENDENTE_CADASTRO" };
  candidato.cadastro.referenciaTemporaria = candidato.idLocal;
  return { codigo: "TEMPORARIO", idLocalCadastro: candidato.idLocal };
}

async function conferirLote(cliente, propriedadeId, itens) {
  const temPesagens = itens.some((item) => item.tipo === "pesagem" && item.dados);
  const referencias = itens.map(identificarReferencia);
  const brincos = [...new Set(referencias.map((ref) => ref.brinco).filter(Boolean))];
  const encontrados = new Map();
  if (brincos.length) {
    const temCadastros = itens.some((item) => item.tipo === "animal" && item.dados);
    const extras = temCadastros ? ", especie, sexo, raca, data_nascimento, peso" : temPesagens ? ", peso" : "";
    const { rows } = await cliente.query(
      `SELECT id, numero_brinco, nome${extras} FROM animais
        WHERE propriedade_id = $1 AND numero_brinco = ANY($2::text[])`,
      [propriedadeId, brincos],
    );
    for (const animal of rows) encontrados.set(animal.numero_brinco, animal);
  }

  const grupos = new Map();
  const resultados = itens.map((item, indice) => {
    const { idLocal, tipo } = item;
    const referencia = referencias[indice];
    const animal = encontrados.get(referencia.brinco);
    const codigo = referencia.codigo ?? (animal ? "ANIMAL_ENCONTRADO" : "BRINCO_NAO_ENCONTRADO");
    const resultado = { idLocal, tipo, codigo, mensagem: MENSAGENS[codigo] };
    if (animal) resultado.animal = { id: animal.id, numero_brinco: animal.numero_brinco, nome: animal.nome };
    if (tipo === "animal" && item.dados) {
      const candidato = avaliarCadastro(item, propriedadeId, animal, referencia);
      resultado.cadastro = candidato.cadastro;
      // Uma indicação incerta só pode bloquear uma escolha, nunca identificar um animal.
      const chave = referencia.brinco ?? referencia.brincoIncerto;
      if (chave) {
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push(candidato);
      }
    }
    return resultado;
  });

  const vinculos = new Map();
  for (const [brinco, grupo] of grupos) {
    if (grupo.length > 1) marcarRepeticoes(grupo);
    vinculos.set(brinco, resolverVinculo(grupo, encontrados.get(brinco)));
  }
  for (const [indice, resultado] of resultados.entries()) {
    if (resultado.tipo === "animal") continue;
    const { brinco } = referencias[indice];
    if (!brinco) resultado.vinculo = { codigo: "PENDENTE_IDENTIFICACAO" };
    else resultado.vinculo = vinculos.get(brinco) ??
      { codigo: resultado.animal ? "ANIMAL_EXISTENTE" : "SEM_CADASTRO_NO_LOTE" };
  }
  if (itens.some((item) => item.tipo === "vacinacao" && item.dados)) {
    await conferirVacinacoes(cliente, propriedadeId, itens, resultados, referencias);
  }
  if (!temPesagens) return { itens: resultados };
  const previsoesPeso = await conferirPesagens(cliente, propriedadeId, itens, resultados, {
    referencias, encontrados, cadastros: grupos,
  });
  return { itens: resultados, escopoPrevisao: "REQUISICAO_ATUAL", previsoesPeso };
}

async function conferirBrincos(cliente, propriedadeId, itens) {
  return (await conferirLote(cliente, propriedadeId, itens)).itens;
}

module.exports = { LIMITE_ITENS, validarLote, conferirBrincos, conferirLote };
