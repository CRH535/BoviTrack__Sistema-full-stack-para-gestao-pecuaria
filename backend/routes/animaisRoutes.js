const express = require("express");
const { rotaComBanco } = require("../database/contextoRls");
const { normalizarPaginacao, responderPagina } = require("../utils/validacoes");
const { ErroCadastro } = require("../services/erroCadastro");
const { criarAnimal, validarDadosAnimal, validarVinculosAnimal } = require("../services/criarAnimal");
const { validarParametroId } = require("../middleware/validacao");
const { temAcessoPropriedade } = require("../services/acessoAnimais");
const { registrarErro } = require("../utils/log");

const router = express.Router();
router.param("id", validarParametroId);

router.get("/animais", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const paginacao = normalizarPaginacao(req.query);
    if (paginacao.erro) return responder(400, { mensagem: paginacao.erro });
    const { limite, offset } = paginacao.valor;
    const resultado = await cliente.query(`
            SELECT
                animais.id,
                animais.nome,
                animais.numero_brinco,
                animais.data_nascimento,
                animais.especie,
                animais.raca,
                animais.sexo,
                animais.peso,
                animais.propriedade_id,
                animais.mae_id,
                mae.nome AS mae,
                mae.numero_brinco AS mae_numero_brinco,
                propriedades.nome AS propriedade,
                COALESCE(
                  (
                    SELECT json_agg(
                      json_build_object('id', l.id, 'nome', l.nome)
                      ORDER BY l.nome, l.id
                    )
                    FROM animais_lotes al
                    JOIN lotes l ON l.id = al.lote_id
                    WHERE al.animal_id = animais.id
                      AND l.propriedade_id = animais.propriedade_id
                  ),
                  '[]'::json
                ) AS lotes
            FROM animais
            JOIN propriedades
                ON animais.propriedade_id = propriedades.id
            LEFT JOIN animais mae ON mae.id = animais.mae_id
            WHERE ($1 = 'admin' OR propriedades.usuario_id = $2)
            ORDER BY animais.id
            LIMIT $3 OFFSET $4
        `, [req.usuario.perfil, req.usuario.id, limite + 1, offset]);

    responder(200, responderPagina(res, resultado.rows, paginacao.valor));
  } catch (erro) {
    registrarErro("animais_rota_erro", erro, req);

    responder(500, {
      mensagem: "Erro ao buscar animais",
    });
  }
}));

router.get("/animais/:id", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const { id } = req.params;

    const resultado = await cliente.query(
      `SELECT
                animais.id,
                animais.nome,
                animais.numero_brinco,
                animais.data_nascimento,
                animais.especie,
                animais.raca,
                animais.sexo,
                animais.peso,
                animais.propriedade_id,
                animais.mae_id,
                mae.nome AS mae,
                mae.numero_brinco AS mae_numero_brinco,
                propriedades.nome AS propriedade,
                COALESCE(
                  (
                    SELECT json_agg(
                      json_build_object('id', l.id, 'nome', l.nome)
                      ORDER BY l.nome, l.id
                    )
                    FROM animais_lotes al
                    JOIN lotes l ON l.id = al.lote_id
                    WHERE al.animal_id = animais.id
                      AND l.propriedade_id = animais.propriedade_id
                  ),
                  '[]'::json
                ) AS lotes
             FROM animais
             JOIN propriedades
                ON animais.propriedade_id = propriedades.id
             LEFT JOIN animais mae ON mae.id = animais.mae_id
             WHERE animais.id = $1
               AND ($2 = 'admin' OR propriedades.usuario_id = $3)`,
      [id, req.usuario.perfil, req.usuario.id],
    );

    if (resultado.rows.length === 0) {
      return responder(404, {
        mensagem: "Animal não encontrado",
      });
    }

    responder(200, resultado.rows[0]);
  } catch (erro) {
    registrarErro("animais_rota_erro", erro, req);

    responder(500, {
      mensagem: "Erro ao buscar animal",
    });
  }
}));

router.get("/propriedades/:id/animais", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const paginacao = normalizarPaginacao(req.query);
    if (paginacao.erro) return responder(400, { mensagem: paginacao.erro });
    const { limite, offset } = paginacao.valor;
    const { id } = req.params;

    if (!(await temAcessoPropriedade(id, req.usuario, cliente))) {
      return responder(404, {
        mensagem: "Propriedade não encontrada",
      });
    }

    const resultado = await cliente.query(
      `SELECT *
             FROM animais
             WHERE propriedade_id = $1
             ORDER BY id
             LIMIT $2 OFFSET $3`,
      [id, limite + 1, offset],
    );

    responder(200, responderPagina(res, resultado.rows, paginacao.valor));
  } catch (erro) {
    registrarErro("animais_rota_erro", erro, req);

    responder(500, {
      mensagem: "Erro ao buscar animais da propriedade",
    });
  }
}));

function responderErroAnimal(erro, req, responder, mensagem) {
  if (erro instanceof ErroCadastro) {
    switch (erro.codigo) {
      case "DADOS_INVALIDOS": return responder(400, { mensagem: erro.message });
      case "ANIMAL_NAO_ENCONTRADO": return responder(404, { mensagem: "Animal não encontrado" });
      case "PROPRIEDADE_NAO_ENCONTRADA": return responder(404, { mensagem: "Propriedade não encontrada" });
      case "PROPRIA_MAE": return responder(400, { mensagem: "Um animal não pode ser sua própria mãe" });
      case "MAE_INCOMPATIVEL": return responder(400, { mensagem: "A mãe deve ser uma fêmea da mesma propriedade" });
    }
  }
  if (erro.code === "23514" && ["animais_parentesco_consistente", "desmamas_referencias_consistentes"].includes(erro.constraint)) {
    return responder(400, { mensagem: "O parentesco e o histórico de manejo devem permanecer compatíveis com o animal" });
  }
  if ((erro instanceof ErroCadastro && erro.codigo === "BRINCO_OCUPADO") ||
      (erro.code === "23505" && erro.constraint === "animais_propriedade_numero_brinco_uidx")) {
    return responder(409, { mensagem: "Ja existe um animal com este numero de brinco nesta propriedade" });
  }
  registrarErro("animais_rota_erro", erro, req);
  responder(500, { mensagem });
}

router.post("/animais", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const { animal } = await criarAnimal(cliente, req.usuario, req.body);
    responder(201, { mensagem: "Animal cadastrado com sucesso!", animal });
  } catch (erro) {
    responderErroAnimal(erro, req, responder, "Erro ao cadastrar animal");
  }
}));

router.put("/animais/:id", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const { id } = req.params;
    const dados = validarDadosAnimal(req.body);
    const { nome, numero_brinco, data_nascimento, especie, raca, sexo, peso, propriedade_id, mae_id } = dados;

    const propriedade = await validarVinculosAnimal(cliente, req.usuario, dados, id);

    const vinculoIncompativel = await cliente.query(
      `SELECT 1
         FROM animais_lotes al
         JOIN lotes l ON l.id = al.lote_id
        WHERE al.animal_id = $1
          AND l.propriedade_id <> $2
       UNION ALL
       SELECT 1
         FROM vacinacoes vc
         JOIN vacinas v ON v.id = vc.vacina_id
        WHERE vc.animal_id = $1
          AND v.usuario_id <> $3
       UNION ALL
       SELECT 1 FROM animais filho
        WHERE filho.mae_id = $1 AND filho.propriedade_id <> $2
       UNION ALL
       SELECT 1 FROM pesagens pe
        JOIN lotes lp ON lp.id = pe.lote_id
        WHERE pe.animal_id = $1 AND lp.propriedade_id <> $2
       UNION ALL
       SELECT 1 FROM desmamas de
        LEFT JOIN animais m ON m.id = de.mae_id
        LEFT JOIN lotes ld ON ld.id = de.lote_destino_id
        WHERE de.animal_id = $1
          AND (m.propriedade_id <> $2 OR ld.propriedade_id <> $2)
       LIMIT 1`,
      [id, propriedade_id, propriedade.usuario_id],
    );

    if (vinculoIncompativel.rows.length > 0) {
      return responder(400, {
        mensagem: "O animal possui lote ou vacinação incompatível com a nova propriedade",
      });
    }

    const resultado = await cliente.query(
      `UPDATE animais
             SET nome = $1,
                 numero_brinco = $2,
                 data_nascimento = $3,
                 especie = $4,
                 raca = $5,
                 sexo = $6,
                 peso = $7,
                 propriedade_id = $8,
                 mae_id = $9
             WHERE id = $10
               AND (
                 $11 = 'admin'
                 OR EXISTS (
                   SELECT 1
                     FROM propriedades p
                    WHERE p.id = animais.propriedade_id
                      AND p.usuario_id = $12
                 )
               )
             RETURNING *`,
      [
        nome,
        numero_brinco,
        data_nascimento,
        especie,
        raca,
        sexo,
        peso,
        propriedade_id,
        mae_id,
        id,
        req.usuario.perfil,
        req.usuario.id,
      ],
    );

    if (resultado.rows.length === 0) {
      return responder(404, {
        mensagem: "Animal não encontrado",
      });
    }

    responder(200, {
      mensagem: "Animal atualizado com sucesso!",
      animal: resultado.rows[0],
    });
  } catch (erro) {
    responderErroAnimal(erro, req, responder, "Erro ao atualizar animal");
  }
}));

router.delete("/animais/:id", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const { id } = req.params;

    // ON DELETE SET NULL também altera filhos e referências de manejo.
    await cliente.query(
      `SELECT a.id FROM animais a JOIN propriedades p ON p.id = a.propriedade_id
        WHERE ($2 = 'admin' OR p.usuario_id = $3)
          AND (a.id = $1 OR a.mae_id = $1 OR a.id IN
            (SELECT animal_id FROM desmamas WHERE mae_id = $1))
        ORDER BY a.id FOR UPDATE OF a`,
      [id, req.usuario.perfil, req.usuario.id]);
    const resultado = await cliente.query(
      `DELETE FROM animais a
             USING propriedades p
             WHERE a.id = $1
               AND p.id = a.propriedade_id
               AND ($2 = 'admin' OR p.usuario_id = $3)
             RETURNING a.*`,
      [id, req.usuario.perfil, req.usuario.id],
    );

    if (resultado.rows.length === 0) {
      return responder(404, {
        mensagem: "Animal não encontrado",
      });
    }

    responder(200, {
      mensagem: "Animal excluído com sucesso!",
      animal: resultado.rows[0],
    });
  } catch (erro) {
    registrarErro("animais_rota_erro", erro, req);

    responder(500, {
      mensagem: "Erro ao excluir animal",
    });
  }
}));
// =========================
// LOTES
// =========================

module.exports = router;
