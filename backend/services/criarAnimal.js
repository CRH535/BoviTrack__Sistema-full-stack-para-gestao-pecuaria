const { validarCamposPermitidos } = require("../utils/validacoes");
const { normalizarDadosAnimal } = require("../utils/validacaoAnimal");
const { ErroCadastro } = require("./erroCadastro");
const { bloquearAnimais } = require("./bloqueiosRebanho");

function validarDadosAnimal(entrada) {
  const campos = validarCamposPermitidos(entrada, [
    "nome", "numero_brinco", "data_nascimento", "especie", "raca", "sexo", "peso", "propriedade_id", "mae_id",
  ]);
  const dados = campos.erro ? campos : normalizarDadosAnimal(entrada);
  if (dados.erro) throw new ErroCadastro("DADOS_INVALIDOS", dados.erro);
  return dados.valor;
}

async function validarVinculosAnimal(cliente, ator, dados, idAtual) {
  const { propriedade_id, mae_id, numero_brinco } = dados;
  const { rows: [propriedade] } = await cliente.query(
    `SELECT id, usuario_id
       FROM propriedades
      WHERE id = $1
        AND ($2 = 'admin' OR usuario_id = $3) FOR KEY SHARE`,
    [propriedade_id, ator.perfil, ator.id],
  );
  if (idAtual) {
    // A FK do destino e o trigger de parentesco não devem inverter a ordem.
    // A ausência do animal continua precedendo o erro da propriedade no PUT.
    const ids = propriedade && mae_id ? [Number(idAtual), mae_id] : [Number(idAtual)];
    const atuais = await bloquearAnimais(cliente, ator, ids);
    if (!atuais.some(a => a.id === Number(idAtual))) throw new ErroCadastro("ANIMAL_NAO_ENCONTRADO");
  }
  if (!propriedade) throw new ErroCadastro("PROPRIEDADE_NAO_ENCONTRADA");

  if (mae_id) {
    if (mae_id === Number(idAtual)) throw new ErroCadastro("PROPRIA_MAE");
    const mae = await cliente.query(
      `SELECT id FROM animais
        WHERE id = $1 AND propriedade_id = $2 AND sexo = 'F'`,
      [mae_id, propriedade_id],
    );
    if (!mae.rows.length) throw new ErroCadastro("MAE_INCOMPATIVEL");
  }

  if (numero_brinco) {
    const brinco = await cliente.query(
      `SELECT 1
         FROM animais
        WHERE propriedade_id = $1
          AND numero_brinco = $2${idAtual ? " AND id <> $3" : ""}`,
      idAtual ? [propriedade_id, numero_brinco, idAtual] : [propriedade_id, numero_brinco],
    );
    if (brinco.rows.length) throw new ErroCadastro("BRINCO_OCUPADO");
  }
  return propriedade;
}

async function criarAnimal(cliente, ator, entrada) {
  const dados = validarDadosAnimal(entrada);
  await validarVinculosAnimal(cliente, ator, dados);
  const { nome, numero_brinco, data_nascimento, especie, raca, sexo, peso, propriedade_id, mae_id } = dados;
  const { rows: [animal] } = await cliente.query(
    `INSERT INTO animais
       (nome, numero_brinco, data_nascimento, especie, raca, sexo, peso, propriedade_id, mae_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING *`,
    [nome, numero_brinco, data_nascimento, especie, raca, sexo, peso, propriedade_id, mae_id],
  );
  return { animal };
}

module.exports = { criarAnimal, validarDadosAnimal, validarVinculosAnimal };
