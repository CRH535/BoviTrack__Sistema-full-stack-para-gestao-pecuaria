const {
  converterId, normalizarDataCalendario, normalizarTextoObrigatorio, normalizarTextoOpcional,
} = require("./validacoes");

function normalizarProduto(nome, fabricante) {
  return {
    nome: normalizarTextoObrigatorio(nome, "Nome da vacina", 100),
    fabricante: normalizarTextoOpcional(fabricante, "Fabricante", 100),
  };
}

// Eventos temporários também podem ser validados, sem forjar animal_id ou vacina_id.
function normalizarEventoVacinacao(dados) {
  const aplicacao = normalizarDataCalendario(dados.data_aplicacao, "Data de aplicação");
  const proxima = dados.proxima_dose !== undefined && dados.proxima_dose !== null && dados.proxima_dose !== ""
    ? normalizarDataCalendario(dados.proxima_dose, "Próxima dose")
    : { valor: null };
  const observacao = normalizarTextoOpcional(dados.observacao, "Observação", 255);
  return { data_aplicacao: aplicacao, proxima_dose: proxima, observacao };
}

function normalizarDadosVacinacao(dados) {
  const animalId = converterId(dados.animal_id);
  const vacinaId = converterId(dados.vacina_id);
  const evento = normalizarEventoVacinacao(dados);
  const erro = (!animalId && "Animal inválido") || (!vacinaId && "Vacina inválida") ||
    evento.data_aplicacao.erro || evento.proxima_dose.erro || evento.observacao.erro;
  if (erro) return { erro };
  return { valor: {
    animal_id: animalId, vacina_id: vacinaId, data_aplicacao: evento.data_aplicacao.valor,
    proxima_dose: evento.proxima_dose.valor, observacao: evento.observacao.valor,
  } };
}

module.exports = { normalizarProduto, normalizarEventoVacinacao, normalizarDadosVacinacao };
