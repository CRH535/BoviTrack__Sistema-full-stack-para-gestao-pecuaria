const { bloquearAnimais } = require("../services/bloqueiosRebanho");
const express = require("express");
const { contextoManual, ConflitoEvento, conferirEventoManual } = require("./contextoEventoManual");
const { rotaComBanco } = require("../database/contextoRls");
const { normalizarPaginacao, responderPagina } = require("../utils/validacoes");
const { ErroCadastro } = require("../services/erroCadastro");
const { criarVacinacao, validarVacinacao } = require("../services/criarVacinacao");
const { validarParametroId } = require("../middleware/validacao");
const { registrarErro } = require("../utils/log");

const router = express.Router();
router.param("id", validarParametroId);

function responderErroVacinacao(erro, req, responder, mensagem) {
  if (erro instanceof ConflitoEvento) return responder(409, erro.corpo);
  if (erro instanceof ErroCadastro) {
    switch (erro.codigo) {
      case "DADOS_INVALIDOS": return responder(400, { mensagem: erro.message });
      case "VACINACAO_NAO_ENCONTRADA": return responder(404, { mensagem: "Vacinação não encontrada" });
      case "ANIMAL_NAO_ENCONTRADO": return responder(404, { mensagem: "Animal não encontrado" });
      case "VACINA_NAO_ENCONTRADA": return responder(404, { mensagem: "Vacina não encontrada" });
      case "TITULARES_DIFERENTES": return responder(400, { mensagem: "Animal e vacina pertencem a usuários diferentes" });
    }
  }
  registrarErro("vacinacoes_rota_erro", erro, req);
  responder(500, { mensagem });
}

router.post("/vacinacoes", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const { vacinacao } = await criarVacinacao(cliente, req.usuario, req.body, contextoManual(req, "criar"));
    responder(201, { mensagem: "Vacinação registrada com sucesso!", vacinacao });
  } catch (erro) {
    responderErroVacinacao(erro, req, responder, "Erro ao registrar vacinação");
  }
}));

router.get("/vacinacoes", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const paginacao = normalizarPaginacao(req.query);
    if (paginacao.erro) return responder(400, { mensagem: paginacao.erro });
    const { limite, offset } = paginacao.valor;
    const resultado = await cliente.query(`
            SELECT
                vacinacoes.id,
                vacinacoes.animal_id,
                animais.nome AS animal,
                vacinacoes.vacina_id,
                vacinas.nome AS vacina,
                vacinacoes.data_aplicacao,
                vacinacoes.proxima_dose,
                vacinacoes.observacao
            FROM vacinacoes
            JOIN animais
                ON vacinacoes.animal_id = animais.id
            JOIN propriedades
                ON animais.propriedade_id = propriedades.id
            JOIN vacinas
                ON vacinacoes.vacina_id = vacinas.id
            WHERE (
              $1 = 'admin'
              OR (propriedades.usuario_id = $2 AND vacinas.usuario_id = $2)
            )
            ORDER BY vacinacoes.id
            LIMIT $3 OFFSET $4
        `, [req.usuario.perfil, req.usuario.id, limite + 1, offset]);

    responder(200, responderPagina(res, resultado.rows, paginacao.valor));
  } catch (erro) {
    registrarErro("vacinacoes_rota_erro", erro, req);

    responder(500, {
      mensagem: "Erro ao buscar vacinações",
    });
  }
}));

// IMPORTANTE:
// esta rota deve ficar ANTES de /vacinacoes/:id

router.get("/vacinacoes/proximas", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const paginacao = normalizarPaginacao(req.query);
    if (paginacao.erro) return responder(400, { mensagem: paginacao.erro });
    const { limite, offset } = paginacao.valor;
    const { periodo = "todos" } = req.query;

    const filtrosPeriodo = {
      hoje: "vacinacoes.proxima_dose = (CURRENT_TIMESTAMP AT TIME ZONE $5)::date",

      semana: `
                vacinacoes.proxima_dose BETWEEN (CURRENT_TIMESTAMP AT TIME ZONE $5)::date
                AND (CURRENT_TIMESTAMP AT TIME ZONE $5)::date + INTERVAL '7 days'
            `,

      futuro: "vacinacoes.proxima_dose > (CURRENT_TIMESTAMP AT TIME ZONE $5)::date",

      todos: "vacinacoes.proxima_dose IS NOT NULL",
    };

    const filtro = filtrosPeriodo[periodo];

    if (!filtro) {
      return responder(400, {
        mensagem: "Período inválido. Use hoje, semana, futuro ou todos",
      });
    }

    const resultado = await cliente.query(`
            SELECT
                vacinacoes.id,
                vacinacoes.animal_id,
                animais.nome AS animal,
                vacinacoes.vacina_id,
                vacinas.nome AS vacina,
                vacinacoes.data_aplicacao,
                vacinacoes.proxima_dose,
                vacinacoes.observacao
            FROM vacinacoes
            JOIN animais
                ON vacinacoes.animal_id = animais.id
            JOIN propriedades
                ON animais.propriedade_id = propriedades.id
            JOIN vacinas
                ON vacinacoes.vacina_id = vacinas.id
            WHERE ${filtro}
              AND $5::text IS NOT NULL
              AND (
                $1 = 'admin'
                OR (propriedades.usuario_id = $2 AND vacinas.usuario_id = $2)
              )
            ORDER BY vacinacoes.proxima_dose, vacinacoes.id
            LIMIT $3 OFFSET $4
        `, [req.usuario.perfil, req.usuario.id, limite + 1, offset, process.env.APP_TIMEZONE || "America/Sao_Paulo"]);

    responder(200, responderPagina(res, resultado.rows, paginacao.valor));
  } catch (erro) {
    registrarErro("vacinacoes_rota_erro", erro, req);

    responder(500, {
      mensagem: "Erro ao buscar próximas vacinações",
    });
  }
}));

router.get("/vacinacoes/:id", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const { id } = req.params;

    const resultado = await cliente.query(
      `SELECT
                vacinacoes.id,
                vacinacoes.animal_id,
                animais.nome AS animal,
                vacinacoes.vacina_id,
                vacinas.nome AS vacina,
                vacinacoes.data_aplicacao,
                vacinacoes.proxima_dose,
                vacinacoes.observacao
             FROM vacinacoes
             JOIN animais
                ON vacinacoes.animal_id = animais.id
             JOIN propriedades
                ON animais.propriedade_id = propriedades.id
             JOIN vacinas
                ON vacinacoes.vacina_id = vacinas.id
             WHERE vacinacoes.id = $1
               AND (
                 $2 = 'admin'
                 OR (propriedades.usuario_id = $3 AND vacinas.usuario_id = $3)
               )`,
      [id, req.usuario.perfil, req.usuario.id],
    );

    if (resultado.rows.length === 0) {
      return responder(404, {
        mensagem: "Vacinação não encontrada",
      });
    }

    responder(200, resultado.rows[0]);
  } catch (erro) {
    registrarErro("vacinacoes_rota_erro", erro, req);

    responder(500, {
      mensagem: "Erro ao buscar vacinação",
    });
  }
}));

async function localizarVacinacao(cliente, ator, id, origem) {
  const { rows: [atual] } = await cliente.query(
    `SELECT vc.id, vc.animal_id, vc.vacina_id, a.propriedade_id, vc.data_aplicacao,
            vc.xmin::text AS versao FROM vacinacoes vc
       JOIN animais a ON a.id = vc.animal_id
       JOIN propriedades p ON p.id = a.propriedade_id
       JOIN vacinas v ON v.id = vc.vacina_id
      WHERE vc.id = $1 AND ($2 = 'admin' OR (p.usuario_id = $3 AND v.usuario_id = $3))
      ${origem ? "FOR UPDATE OF vc" : ""}`,
    [id, ator.perfil, ator.id]);
  if (!atual || (origem && (atual.animal_id !== origem.animal_id ||
      atual.vacina_id !== origem.vacina_id || atual.propriedade_id !== origem.propriedade_id))) return null;
  return atual;
}

router.put("/vacinacoes/:id", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const { id } = req.params;
    const origem = await localizarVacinacao(cliente, req.usuario, id);
    if (!origem) return responder(404, { mensagem: "Vacinação não encontrada" });
    const { dados, animal, vacina } =
      await validarVacinacao(cliente, req.usuario, req.body, origem.animal_id);
    const atual = await localizarVacinacao(cliente, req.usuario, id, origem);
    if (!atual) {
      return responder(404, { mensagem: "Vacinação não encontrada" });
    }
    await conferirEventoManual(cliente, req.usuario, contextoManual(req, "editar"), animal, dados, atual, vacina);
    const { animal_id, vacina_id, data_aplicacao, proxima_dose, observacao } = dados;

    const resultado = await cliente.query(
      `UPDATE vacinacoes
             SET animal_id = $1,
                 vacina_id = $2,
                 data_aplicacao = $3,
                 proxima_dose = $4,
                 observacao = $5
             WHERE id = $6
               AND (
                 $7 = 'admin'
                 OR EXISTS (
                   SELECT 1
                     FROM animais a_atual
                     JOIN propriedades p_atual
                       ON p_atual.id = a_atual.propriedade_id
                    WHERE a_atual.id = vacinacoes.animal_id
                      AND p_atual.usuario_id = $8
                 )
               )
             RETURNING *`,
      [
        animal_id,
        vacina_id,
        data_aplicacao,
        proxima_dose,
        observacao,
        id,
        req.usuario.perfil,
        req.usuario.id,
      ],
    );

    if (resultado.rows.length === 0) {
      return responder(404, {
        mensagem: "Vacinação não encontrada",
      });
    }

    responder(200, {
      mensagem: "Vacinação atualizada com sucesso!",
      vacinacao: resultado.rows[0],
    });
  } catch (erro) {
    responderErroVacinacao(erro, req, responder, "Erro ao atualizar vacinação");
  }
}));

router.delete("/vacinacoes/:id", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const { id } = req.params;

    const origem = await localizarVacinacao(cliente, req.usuario, id);
    if (!origem || !(await bloquearAnimais(cliente, req.usuario, [origem.animal_id])).length ||
        !await localizarVacinacao(cliente, req.usuario, id, origem)) {
      return responder(404, { mensagem: "Vacinação não encontrada" });
    }
    const resultado = await cliente.query(
      `DELETE FROM vacinacoes vc
             USING animais a, propriedades p
             WHERE vc.id = $1
               AND a.id = vc.animal_id
               AND p.id = a.propriedade_id
               AND ($2 = 'admin' OR p.usuario_id = $3)
             RETURNING vc.*`,
      [id, req.usuario.perfil, req.usuario.id],
    );

    if (resultado.rows.length === 0) {
      return responder(404, {
        mensagem: "Vacinação não encontrada",
      });
    }

    responder(200, {
      mensagem: "Vacinação excluída com sucesso!",
      vacinacao: resultado.rows[0],
    });
  } catch (erro) {
    registrarErro("vacinacoes_rota_erro", erro, req);

    responder(500, {
      mensagem: "Erro ao excluir vacinação",
    });
  }
}));

// =========================
// HISTÓRICO DO ANIMAL
// =========================

router.get("/animais/:id/vacinacoes", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const paginacao = normalizarPaginacao(req.query);
    if (paginacao.erro) return responder(400, { mensagem: paginacao.erro });
    const { limite, offset } = paginacao.valor;
    const { id } = req.params;

    const animalExiste = await cliente.query(
      `SELECT a.id
         FROM animais a
         JOIN propriedades p ON p.id = a.propriedade_id
        WHERE a.id = $1
          AND ($2 = 'admin' OR p.usuario_id = $3)`,
      [id, req.usuario.perfil, req.usuario.id],
    );

    if (animalExiste.rows.length === 0) {
      return responder(404, {
        mensagem: "Animal não encontrado",
      });
    }

    const resultado = await cliente.query(
      `SELECT
                vacinacoes.id,
                vacinacoes.vacina_id,
                vacinas.nome AS vacina,
                vacinacoes.data_aplicacao,
                vacinacoes.proxima_dose,
                vacinacoes.observacao
             FROM vacinacoes
             JOIN vacinas
                ON vacinacoes.vacina_id = vacinas.id
             JOIN animais
                ON animais.id = vacinacoes.animal_id
             JOIN propriedades
                ON propriedades.id = animais.propriedade_id
             WHERE vacinacoes.animal_id = $1
               AND vacinas.usuario_id = propriedades.usuario_id
             ORDER BY vacinacoes.data_aplicacao DESC, vacinacoes.id DESC
             LIMIT $2 OFFSET $3`,
      [id, limite + 1, offset],
    );

    responder(200, responderPagina(res, resultado.rows, paginacao.valor));
  } catch (erro) {
    registrarErro("vacinacoes_rota_erro", erro, req);

    responder(500, {
      mensagem: "Erro ao buscar vacinações do animal",
    });
  }
}));
// =========================
// CONTROLE LEITEIRO
// =========================

module.exports = router;
