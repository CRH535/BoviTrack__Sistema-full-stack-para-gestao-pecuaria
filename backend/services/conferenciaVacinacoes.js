const { normalizarProduto, normalizarEventoVacinacao } = require("../utils/validacaoVacinacao");
const { converterId } = require("../utils/validacoes");

const CAMPOS_VACINACAO = ["vacina", "fabricante", "data_aplicacao", "proxima_dose", "observacao"];
const LIMITE_OPCOES = 5;
const CAMPOS_REVISAO = ["proxima_dose", "observacao"];

function textoIncompativel(texto) {
  return texto && (texto.includes("\0") || !texto.isWellFormed());
}

function doseAnteriorAplicacao(data, proxima) {
  return Boolean(data && proxima && proxima < data);
}

function avaliar(item, resultado, referencia) {
  const { dados } = item;
  const { nome, fabricante } = normalizarProduto(dados.vacina, dados.fabricante);
  const evento = normalizarEventoVacinacao(dados);
  const pendencias = [];
  const avisos = [];
  const data = evento.data_aplicacao.valor;
  const proxima = evento.proxima_dose.valor;
  const ausente = dados.vacina == null || (typeof dados.vacina === "string" && !dados.vacina.trim());
  if (nome.erro || textoIncompativel(nome.valor)) {
    pendencias.push({ campo: "vacina", codigo: ausente ? "VACINA_AUSENTE" : "NOME_INVALIDO",
      mensagem: ausente ? "Informe o nome da vacina." : "Revise o nome da vacina." });
  }
  if (fabricante.erro || textoIncompativel(fabricante.valor)) {
    pendencias.push({ campo: "fabricante", codigo: "FABRICANTE_INVALIDO", mensagem: "Revise o fabricante." });
  }
  if (item.vacinaIncerta) {
    pendencias.push({ campo: "vacina", codigo: "VACINA_INCERTA", mensagem: "Confirme a identificação da vacina." });
  }
  const erroProduto = pendencias[0]?.codigo;
  for (const [campo, normalizado] of Object.entries(evento)) {
    if (normalizado.erro || textoIncompativel(normalizado.valor)) {
      pendencias.push({ campo, codigo: "CAMPO_INVALIDO",
        mensagem: campo === "observacao" ? "Revise a observação da vacinação." : normalizado.erro });
    }
  }
  if (doseAnteriorAplicacao(data, proxima)) {
    pendencias.push({ campo: "proxima_dose", codigo: "DOSE_ANTERIOR_APLICACAO",
      mensagem: "A próxima dose informada é anterior à aplicação. Confira as datas." });
  }
  if (item.aplicacaoIncerta) {
    pendencias.push({ campo: "data_aplicacao", codigo: "APLICACAO_INCERTA", mensagem: "Confirme se a vacina foi aplicada." });
  }

  const aplicacao = item.aplicacaoIncerta ? "INCERTA" : data ? "INFORMADA" : "INCOMPLETA";
  const vacinacao = { aplicacao, pendencias, avisos };
  if (erroProduto) vacinacao.vacina = { codigo: erroProduto };
  resultado.vacinacao = vacinacao;
  return {
    idLocal: item.idLocal, brinco: referencia.brinco, vacinacao,
    nome: nome.valor, fabricante: fabricante.valor, data, proxima_dose: proxima,
    observacao: textoIncompativel(evento.observacao.valor) ? undefined : evento.observacao.valor,
    animalId: resultado.vinculo.codigo === "ANIMAL_EXISTENTE" ? converterId(resultado.animal.id) : null,
    temporario: resultado.vinculo.codigo === "TEMPORARIO" ? resultado.vinculo.idLocalCadastro : null,
  };
}

function identificar(opcoes, fabricante) {
  if (!opcoes.length) return { codigo: "VACINA_NAO_ENCONTRADA" };
  const compativeis = fabricante ? opcoes.filter((v) => v.fabricante === fabricante) : opcoes;
  if (!compativeis.length) return { codigo: "FABRICANTE_INCOMPATIVEL" };
  if (compativeis.length === 1) return { codigo: "IDENTIFICADA", ...compativeis[0] };
  return { codigo: "VACINA_AMBIGUA", opcoes: compativeis.slice(0, LIMITE_OPCOES),
    haMais: compativeis.length > LIMITE_OPCOES };
}

async function consultarCatalogo(cliente, propriedadeId, eventos) {
  const buscas = new Map();
  for (const e of eventos) {
    if (e.vacinacao.vacina) continue;
    const chave = JSON.stringify([e.nome, e.fabricante]);
    if (!buscas.has(chave)) buscas.set(chave, { nome: e.nome, fabricante: e.fabricante, opcoes: [], eventos: [] });
    buscas.get(chave).eventos.push(e);
  }
  if (!buscas.size) return;
  const pedidos = [...buscas.values()];
  // A propriedade define o titular até para administradores. Ordenar as
  // correspondências de fabricante antes do limite evita ocultar uma opção exata.
  const { rows } = await cliente.query(
    `SELECT indice, id, nome, fabricante FROM (
       SELECT r.indice::int, v.id, btrim(v.nome) AS nome, nullif(btrim(v.fabricante), '') AS fabricante,
              row_number() OVER (PARTITION BY r.indice ORDER BY
                (r.fabricante IS NOT NULL AND btrim(v.fabricante) IS NOT DISTINCT FROM r.fabricante) DESC, v.id) AS posicao
         FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS r(nome, fabricante, indice)
         JOIN propriedades p ON p.id = $1
         JOIN vacinas v ON v.usuario_id = p.usuario_id AND btrim(v.nome) = r.nome
     ) catalogo WHERE posicao <= $4 ORDER BY indice, posicao`,
    [propriedadeId, pedidos.map((p) => p.nome), pedidos.map((p) => p.fabricante), LIMITE_OPCOES + 1],
  );
  for (const { indice, id, nome, fabricante } of rows) {
    pedidos[indice - 1].opcoes.push({ id: converterId(id), nome, fabricante });
  }
  for (const pedido of pedidos) {
    const vacina = identificar(pedido.opcoes, pedido.fabricante);
    for (const { vacinacao } of pedido.eventos) {
      vacinacao.vacina = vacina;
      if (vacina.codigo !== "IDENTIFICADA") {
        const divergente = vacina.codigo === "FABRICANTE_INCOMPATIVEL";
        vacinacao.pendencias.push({
          campo: divergente ? "fabricante" : "vacina", codigo: vacina.codigo,
          mensagem: divergente ? "O fabricante não corresponde ao cadastro." :
            vacina.codigo === "VACINA_AMBIGUA" ? "Há mais de uma vacina compatível." : "Vacina não encontrada no catálogo.",
        });
      }
    }
  }
}

function marcarRepeticoes(grupo, textual) {
  if (grupo.length < 2) return;
  // Uma referência por ocorrência e, se necessário, outra por campo divergente.
  for (const e of grupo) {
    const outro = e === grupo[0] ? grupo[1] : grupo[0];
    e.vacinacao.avisos.push({
      codigo: textual ? "REPETICAO_TEXTUAL" : "POSSIVEL_DUPLICIDADE_LOTE",
      mensagem: textual ? "Texto repetido com identificação ou aplicação pendente." :
        "Mesmo animal, vacina e data. Confira se houve mais de uma aplicação.",
      idLocalRelacionado: outro.idLocal,
    });
  }
  if (textual) return;
  for (const campo of CAMPOS_REVISAO) {
    const primeiro = grupo.find((e) => e[campo] !== undefined);
    if (!primeiro) continue;
    const diferente = grupo.find((e) => e[campo] !== undefined && e[campo] !== primeiro[campo]);
    if (!diferente) continue;
    for (const e of grupo) {
      if (e[campo] === undefined) continue;
      const outro = e[campo] === primeiro[campo] ? diferente : primeiro;
      e.vacinacao.avisos.push({ codigo: "DIVERGENCIA_LOTE", campo, idLocalRelacionado: outro.idLocal,
        mensagem: "Os valores informados diferem entre as aplicações." });
    }
  }
}

function divergenciasAplicacao(diferencas, evento) {
  return CAMPOS_REVISAO.filter(campo => (!evento || evento[campo] !== undefined) && diferencas[campo]);
}

async function consultarHistorico(cliente, propriedadeId, eventos) {
  if (!eventos.length) return;
  // Uma resposta por referência, mesmo se o banco contiver várias aplicações.
  // Compara os campos opcionais sem devolver as observações do produtor.
  const { rows } = await cliente.query(
    `SELECT r.indice::int, count(*)::int AS quantidade,
            bool_or(vc.proxima_dose IS DISTINCT FROM r.proxima) AS proxima_dose,
            bool_or(nullif(btrim(vc.observacao), '') IS DISTINCT FROM r.obs) AS observacao
       FROM unnest($2::int[], $3::int[], $4::date[], $5::date[], $6::text[])
         WITH ORDINALITY AS r(animal, vacina, data, proxima, obs, indice)
       JOIN propriedades p ON p.id = $1
       JOIN animais a ON a.propriedade_id = p.id AND a.id = r.animal
       JOIN vacinas v ON v.usuario_id = p.usuario_id AND v.id = r.vacina
       JOIN vacinacoes vc ON vc.animal_id = a.id AND vc.vacina_id = v.id AND vc.data_aplicacao = r.data
      GROUP BY r.indice`,
    [propriedadeId, eventos.map((e) => e.animalId), eventos.map((e) => e.vacinacao.vacina.id),
      eventos.map((e) => e.data), eventos.map((e) => e.proxima_dose), eventos.map((e) => e.observacao)],
  );
  for (const r of rows) {
    const e = eventos[r.indice - 1];
    e.vacinacao.avisos.push({
      codigo: "POSSIVEL_DUPLICIDADE_HISTORICA", quantidade: r.quantidade,
      mensagem: "Já existe registro para o animal, vacina e data. Confira a aplicação.",
      divergencias: divergenciasAplicacao(r, e),
    });
  }
}

async function conferirVacinacoes(cliente, propriedadeId, itens, resultados, referencias) {
  const eventos = [];
  for (const [i, item] of itens.entries()) {
    if (item.tipo === "vacinacao" && item.dados) eventos.push(avaliar(item, resultados[i], referencias[i]));
  }
  await consultarCatalogo(cliente, propriedadeId, eventos);
  const grupos = new Map();
  const historico = [];
  for (const e of eventos) {
    const { vacina, aplicacao } = e.vacinacao;
    const animal = e.animalId ?? e.temporario;
    const resolvido = animal && vacina.id && aplicacao === "INFORMADA";
    if (resolvido && e.animalId) historico.push(e);
    if (!resolvido && !(e.brinco && e.nome && e.data)) continue;
    const chave = JSON.stringify(resolvido ? [animal, vacina.id, e.data] : [e.brinco, e.nome, e.fabricante, e.data]);
    if (!grupos.has(chave)) grupos.set(chave, { textual: !resolvido, itens: [] });
    grupos.get(chave).itens.push(e);
  }
  for (const grupo of grupos.values()) marcarRepeticoes(grupo.itens, grupo.textual);
  await consultarHistorico(cliente, propriedadeId, historico);
  for (const { vacinacao, animalId, temporario } of eventos) {
    if (vacinacao.pendencias.length || (!animalId && !temporario)) vacinacao.codigo = "PENDENTE";
    else vacinacao.codigo = vacinacao.avisos.length ? "REVISAR" : "VALIDA";
  }
}

module.exports = { CAMPOS_VACINACAO, conferirVacinacoes, doseAnteriorAplicacao, divergenciasAplicacao };
