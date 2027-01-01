const { bloquearAnimais } = require("./bloqueiosRebanho");
const { validarCamposPermitidos } = require("../utils/validacoes");
const { normalizarDadosVacinacao } = require("../utils/validacaoVacinacao");
const { ErroCadastro } = require("./erroCadastro");
const { conferirEventoManual } = require("./confirmacaoEvento");

async function validarVacinacao(cliente, ator, entrada, origemId) {
  const campos = validarCamposPermitidos(entrada, [
    "animal_id", "vacina_id", "data_aplicacao", "proxima_dose", "observacao",
  ]);
  const dados = campos.erro ? campos : normalizarDadosVacinacao(entrada);
  if (dados.erro) throw new ErroCadastro("DADOS_INVALIDOS", dados.erro);
  const { animal_id, vacina_id } = dados.valor;

  const ids = origemId ? [origemId, animal_id] : [animal_id];
  const animais = await bloquearAnimais(cliente, ator, ids);
  if (origemId && !animais.some(a => a.id === origemId)) throw new ErroCadastro("VACINACAO_NAO_ENCONTRADA");
  const animal = origemId ? animais.find(a => a.id === animal_id) : animais[0];
  if (!animal) throw new ErroCadastro("ANIMAL_NAO_ENCONTRADO");

  const { rows: [vacina] } = await cliente.query(
    `SELECT id, usuario_id, nome, fabricante
       FROM vacinas
      WHERE id = $1
        AND ($2 = 'admin' OR usuario_id = $3) FOR SHARE`,
    [vacina_id, ator.perfil, ator.id],
  );
  if (!vacina) throw new ErroCadastro("VACINA_NAO_ENCONTRADA");
  if (animal.usuario_id !== vacina.usuario_id) throw new ErroCadastro("TITULARES_DIFERENTES");
  return { dados: dados.valor, animal, vacina };
}

async function criarVacinacao(cliente, ator, entrada, manual) {
  const { dados, animal, vacina } = await validarVacinacao(cliente, ator, entrada);
  if (manual) await conferirEventoManual(cliente, ator, manual, animal, dados, null, vacina);
  const { animal_id, vacina_id, data_aplicacao, proxima_dose, observacao } = dados;
  const { rows: [vacinacao] } = await cliente.query(
    `INSERT INTO vacinacoes
       (animal_id, vacina_id, data_aplicacao, proxima_dose, observacao)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [animal_id, vacina_id, data_aplicacao, proxima_dose, observacao],
  );
  return { vacinacao };
}

module.exports = { criarVacinacao, validarVacinacao };
