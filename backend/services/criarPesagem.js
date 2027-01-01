const { converterId, normalizarPesagem } = require("../utils/validacoes");
const { buscarAnimalPermitido, buscarLoteCompativel } = require("./acessoAnimais");
const { sincronizarPesoAtual } = require("./pesoAtual");
const { ErroCadastro } = require("./erroCadastro");
const { conferirEventoManual } = require("./confirmacaoEvento");

async function validarLote(cliente, ator, animal, pesagem) {
  if (pesagem.loteId && !(await buscarLoteCompativel(pesagem.loteId, animal.propriedade_id, ator, cliente))) {
    throw new ErroCadastro("LOTE_INCOMPATIVEL");
  }
}

// Primitiva privada. A operação individual só retorna depois de sincronizar o histórico.
async function inserirPesagem(cliente, ator, animalId, pesagem, manual) {
  // FOR UPDATE OF a já mantém o animal bloqueado até o fim desta transação.
  const animal = await buscarAnimalPermitido(animalId, ator, cliente, true);
  if (!animal) throw new ErroCadastro("ANIMAL_NAO_ENCONTRADO");
  await validarLote(cliente, ator, animal, pesagem);
  if (manual) await conferirEventoManual(cliente, ator, manual, animal, pesagem);
  const { rows: [registro] } = await cliente.query(
    `INSERT INTO pesagens
       (animal_id, data_pesagem, peso_kg, tipo_pesagem, metodo,
        lote_id, observacao, registrado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [animalId, pesagem.dataPesagem, pesagem.pesoKg, pesagem.tipoPesagem,
      pesagem.metodo, pesagem.loteId, pesagem.observacao, ator.id],
  );
  return registro;
}

async function criarPesagem(cliente, ator, id, entrada, manual) {
  const animalId = converterId(id);
  if (!animalId) throw new ErroCadastro("ANIMAL_INVALIDO");
  const dados = normalizarPesagem(entrada);
  if (dados.erro) throw new ErroCadastro("DADOS_INVALIDOS", dados.erro);

  const pesagem = await inserirPesagem(cliente, ator, animalId, dados.valor, manual);
  await sincronizarPesoAtual(cliente, animalId);
  return { pesagem };
}

module.exports = { criarPesagem, validarLote };
