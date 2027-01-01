const {
  converterId, idOpcionalInformado, normalizarDataNascimento, normalizarNumeroBrinco,
  normalizarTextoObrigatorio, normalizarTextoOpcional, normalizarNumeroFinito,
} = require("./validacoes");

function normalizarDadosAnimal(dados) {
  const propriedadeId = converterId(dados.propriedade_id);
  const temMae = idOpcionalInformado(dados.mae_id);
  const maeId = temMae ? converterId(dados.mae_id) : null;
  const sexo = typeof dados.sexo === "string" ? dados.sexo.trim().toUpperCase() : "";

  // A ordem mantém a primeira mensagem de erro do POST e do PUT individuais.
  const campos = {
    nome: normalizarTextoObrigatorio(dados.nome, "Nome", 100),
    especie: normalizarTextoObrigatorio(dados.especie, "Espécie", 50),
    raca: normalizarTextoOpcional(dados.raca, "Raça", 50),
    numero_brinco: normalizarNumeroBrinco(dados.numero_brinco),
    data_nascimento: normalizarDataNascimento(dados.data_nascimento),
    peso: dados.peso === undefined || dados.peso === null || dados.peso === ""
      ? { valor: null }
      : normalizarNumeroFinito(dados.peso, "Peso", { minimo: 0, maximo: 1e6 }),
    propriedade_id: propriedadeId ? { valor: propriedadeId } : { erro: "Propriedade inválida" },
    mae_id: temMae && !maeId ? { erro: "Mãe inválida" } : { valor: maeId },
    sexo: ["M", "F"].includes(sexo) ? { valor: sexo } : { erro: "Sexo deve ser M ou F" },
  };
  const valor = {};
  const erros = {};
  for (const [campo, resultado] of Object.entries(campos)) {
    if (resultado.erro) erros[campo] = resultado.erro;
    else valor[campo] = resultado.valor;
  }
  return { valor, erros, erro: Object.values(erros)[0] };
}

module.exports = { normalizarDadosAnimal };
