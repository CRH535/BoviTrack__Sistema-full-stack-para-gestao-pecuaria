const { bloquearAnimais } = require("../services/bloqueiosRebanho");
const express = require("express");
const { contextoManual, ConflitoEvento, conferirEventoManual } = require("./contextoEventoManual");
const { rotaComBanco } = require("../database/contextoRls");
const { registrarErro } = require("../utils/log");
const {
  buscarAnimalPermitido,
  buscarLoteCompativel,
  buscarMaeCompativel,
} = require("../services/acessoAnimais");
const {
  converterId,
  normalizarDataCalendario,
  normalizarDesmama,
  normalizarPaginacao,
  responderPagina,
  validarCamposPermitidos,
  normalizarTextoOpcional,
  normalizarNumeroFinito,
  idOpcionalInformado,
} = require("../utils/validacoes");
const { validarParametroId } = require("../middleware/validacao");
const { sincronizarPesoAtual } = require("../services/pesoAtual");

const router = express.Router();
router.param("animalId", validarParametroId);
router.param("id", validarParametroId);

async function buscarDesmamaPermitida(id, usuario, cliente, bloquear = false) {
  const resultado = await cliente.query(
    `SELECT d.*, d.xmin::text AS versao, a.propriedade_id, a.data_nascimento, a.nome AS animal,
            a.numero_brinco, a.mae_id AS mae_cadastrada_id
       FROM desmamas d
       JOIN animais a ON a.id = d.animal_id
       JOIN propriedades p ON p.id = a.propriedade_id
      WHERE d.id = $1
        AND ($2 = 'admin' OR p.usuario_id = $3)
      ${bloquear ? "FOR UPDATE OF d" : ""}`,
    [id, usuario.perfil, usuario.id],
  );
  return resultado.rows[0] || null;
}

// A validação do PostgreSQL também pede FOR SHARE na mãe. Reserve ambas
// em ordem antes de bloquear o manejo, inclusive quando a mãe vem do cadastro.
async function bloquearManejo(cliente, ator, id, maeInformada) {
  const origem = await buscarDesmamaPermitida(id, ator, cliente);
  if (!origem) return null;
  const ids = [origem.animal_id, origem.mae_id, origem.mae_cadastrada_id, maeInformada].filter(Boolean);
  const animais = await bloquearAnimais(cliente, ator, ids);
  if (!animais.some(a => a.id === origem.animal_id)) return null;
  const atual = await buscarDesmamaPermitida(id, ator, cliente, true);
  if (!atual || atual.animal_id !== origem.animal_id || atual.propriedade_id !== origem.propriedade_id ||
      atual.mae_id !== origem.mae_id ||
      atual.mae_cadastrada_id !== origem.mae_cadastrada_id) return null;
  return atual;
}

async function validarReferencias(dados, animal, usuario, cliente) {
  if (dados.maeId && !(await buscarMaeCompativel(dados.maeId, animal, usuario, cliente))) {
    return "A mãe deve ser uma fêmea da mesma propriedade e diferente do animal";
  }
  if (dados.loteDestinoId && !(await buscarLoteCompativel(dados.loteDestinoId, animal.propriedade_id, usuario, cliente))) {
    return "Lote de destino não encontrado na propriedade do animal";
  }
  return null;
}

async function buscarAlertasManejo(animalId, dataReferencia, cliente) {
  if (!dataReferencia) return [];
  const resultado = await cliente.query(
    `SELECT vc.id, vc.proxima_dose, v.nome AS vacina
       FROM vacinacoes vc
       JOIN vacinas v ON v.id = vc.vacina_id
      WHERE vc.animal_id = $1
        AND vc.proxima_dose BETWEEN $2::date - 3 AND $2::date + 3
      ORDER BY vc.proxima_dose`,
    [animalId, dataReferencia],
  );
  return resultado.rows.map((item) => ({
    tipo: "VACINACAO_PROXIMA",
    mensagem: "Existe uma vacinação programada próxima à data da desmama. Considere revisar o planejamento dos manejos.",
    ...item,
  }));
}

async function buscarAlertasHistorico(animalId, cliente) {
  const resultado = await cliente.query(
    `SELECT DISTINCT vc.id, vc.proxima_dose, v.nome AS vacina
       FROM desmamas d
       JOIN vacinacoes vc
         ON vc.animal_id = d.animal_id
        AND vc.proxima_dose BETWEEN d.data_planejada - 3 AND d.data_planejada + 3
       JOIN vacinas v ON v.id = vc.vacina_id
      WHERE d.animal_id = $1
        AND d.status IN ('PLANEJADA', 'EM_ANDAMENTO')
      ORDER BY vc.proxima_dose, vc.id`,
    [animalId],
  );
  return resultado.rows.map((item) => ({
    tipo: "VACINACAO_PROXIMA",
    mensagem: "Existe uma vacinação programada próxima à data da desmama. Considere revisar o planejamento dos manejos.",
    ...item,
  }));
}

const SELECT_DESMAMA = `
  SELECT d.id, d.animal_id, a.nome AS animal, a.numero_brinco,
         a.data_nascimento, a.propriedade_id, p.nome AS propriedade,
         d.mae_id, m.nome AS mae, m.numero_brinco AS mae_brinco,
         d.data_planejada, d.data_inicio, d.data_fim, d.data_desmama,
         d.tipo_desmama, d.peso_desmama_id, pe.peso_kg AS peso_desmama,
         pe.metodo AS metodo_pesagem, d.lote_destino_id,
         l.nome AS lote_destino, d.status, d.suplementacao, d.observacao,
         d.created_at, d.updated_at,
         CASE WHEN d.data_desmama IS NOT NULL AND a.data_nascimento IS NOT NULL
              THEN d.data_desmama - a.data_nascimento ELSE NULL END AS idade_desmama_dias,
         up.peso_kg AS ultimo_peso, up.data_pesagem AS data_ultima_pesagem
    FROM desmamas d
    JOIN animais a ON a.id = d.animal_id
    JOIN propriedades p ON p.id = a.propriedade_id
    LEFT JOIN animais m ON m.id = d.mae_id
    LEFT JOIN pesagens pe ON pe.id = d.peso_desmama_id
    LEFT JOIN lotes l ON l.id = d.lote_destino_id
    LEFT JOIN LATERAL (
      SELECT px.peso_kg, px.data_pesagem
        FROM pesagens px WHERE px.animal_id = a.id
       ORDER BY px.data_pesagem DESC, px.id DESC LIMIT 1
    ) up ON TRUE`;

router.get("/animais/:animalId/desmamas", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const animalId = converterId(req.params.animalId);
    if (!animalId) return responder(400, { mensagem: "ID do animal inválido" });
    const paginacao = normalizarPaginacao(req.query);
    if (paginacao.erro) return responder(400, { mensagem: paginacao.erro });
    const animal = await buscarAnimalPermitido(animalId, req.usuario, cliente);
    if (!animal) return responder(404, { mensagem: "Animal não encontrado" });
    const resultado = await cliente.query(
      `${SELECT_DESMAMA}
        WHERE d.animal_id = $1
        ORDER BY d.data_planejada DESC, d.id DESC
        LIMIT $2 OFFSET $3`,
      [animalId, paginacao.valor.limite + 1, paginacao.valor.offset],
    );
    const eventos = responderPagina(res, resultado.rows, paginacao.valor);
    const alertas = await buscarAlertasHistorico(animalId, cliente);
    const definitivaResultado = await cliente.query(
      `${SELECT_DESMAMA}
        WHERE d.animal_id = $1
          AND d.status = 'CONCLUIDA'
          AND d.tipo_desmama <> 'TEMPORARIA'
        ORDER BY d.data_desmama DESC NULLS LAST, d.id DESC
        LIMIT 1`,
      [animalId],
    );
    const definitiva = definitivaResultado.rows[0] || null;
    responder(200, {
      eventos: eventos.map((item) => ({
        ...item,
        peso_desmama: item.peso_desmama == null ? null : Number(item.peso_desmama),
        ultimo_peso: item.ultimo_peso == null ? null : Number(item.ultimo_peso),
      })),
      status_atual: definitiva ? "DESMAMADO" : "NAO_DESMAMADO",
      desmama_definitiva: definitiva,
      alertas,
    });
  } catch (erro) {
    if (erro.code === "23514" && ["desmamas_referencias_consistentes", "desmamas_periodo_check", "desmamas_conclusao_check"].includes(erro.constraint)) {
      return responder(400, { mensagem: "Datas e referencias da desmama devem permanecer compativeis com o animal" });
    }
    registrarErro("desmamas_rota_erro", erro, req);
    responder(500, { mensagem: "Erro ao buscar histórico de desmama" });
  }
}));

router.post("/animais/:animalId/desmamas", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const animalId = converterId(req.params.animalId);
    if (!animalId) return responder(400, { mensagem: "ID do animal inválido" });
    const animal = await buscarAnimalPermitido(animalId, req.usuario, cliente);
    if (!animal) return responder(404, { mensagem: "Animal não encontrado" });
    const normalizada = normalizarDesmama(req.body);
    if (normalizada.erro) return responder(400, { mensagem: normalizada.erro });
    const dados = normalizada.valor;
    dados.maeId = dados.maeId || animal.mae_id || null;
    if (dados.maeId) {
      const atuais = await bloquearAnimais(cliente, req.usuario, [animalId, dados.maeId]);
      const atual = atuais.find(a => a.id === animalId);
      if (!atual || atual.propriedade_id !== animal.propriedade_id || atual.mae_id !== animal.mae_id) {
        return responder(404, { mensagem: "Animal não encontrado" });
      }
    }
    const erroReferencias = await validarReferencias(dados, animal, req.usuario, cliente);
    if (erroReferencias) return responder(400, { mensagem: erroReferencias });

    if (dados.tipoDesmama !== "TEMPORARIA") {
      const ativa = await cliente.query(
        `SELECT 1 FROM desmamas
          WHERE animal_id = $1 AND tipo_desmama <> 'TEMPORARIA'
            AND status <> 'CANCELADA' LIMIT 1`,
        [animalId],
      );
      if (ativa.rows.length) return responder(409, { mensagem: "O animal já possui uma desmama definitiva registrada" });
    }

    const resultado = await cliente.query(
      `INSERT INTO desmamas
              (animal_id, mae_id, data_planejada, data_inicio, data_fim,
               tipo_desmama, lote_destino_id, status, suplementacao,
               observacao, registrado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [animalId, dados.maeId, dados.dataPlanejada, dados.dataInicio, dados.dataFim,
        dados.tipoDesmama, dados.loteDestinoId, dados.status,
        dados.suplementacao, dados.observacao, req.usuario.id],
    );
    const alertas = await buscarAlertasManejo(animalId, dados.dataPlanejada, cliente);
    responder(201, { mensagem: "Desmama planejada com sucesso!", desmama: resultado.rows[0], alertas });
  } catch (erro) {
    if (erro.code === "23505" && erro.constraint === "desmamas_definitiva_unica_idx") {
      return responder(409, { mensagem: "O animal já possui uma desmama definitiva registrada" });
    }
    if (erro.code === "23514" && ["desmamas_referencias_consistentes", "desmamas_periodo_check", "desmamas_conclusao_check"].includes(erro.constraint)) {
      return responder(400, { mensagem: "Datas e referencias da desmama devem permanecer compativeis com o animal" });
    }
    registrarErro("desmamas_rota_erro", erro, req);
    responder(500, { mensagem: "Erro ao planejar desmama" });
  }
}));

router.put("/desmamas/:id", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const id = converterId(req.params.id);
    if (!id) return responder(400, { mensagem: "ID da desmama inválido" });
    const atual = await bloquearManejo(cliente, req.usuario, id, converterId(req.body?.mae_id));
    if (!atual) { return responder(404, { mensagem: "Desmama não encontrada" }); }
    if (["CONCLUIDA", "CANCELADA"].includes(atual.status)) {
      return responder(409, { mensagem: "Eventos concluídos ou cancelados permanecem somente no histórico" });
    }
    const normalizada = normalizarDesmama(req.body);
    if (normalizada.erro) { return responder(400, { mensagem: normalizada.erro }); }
    const dados = normalizada.valor;
    dados.maeId = dados.maeId || atual.mae_cadastrada_id || null;
    const animal = await buscarAnimalPermitido(atual.animal_id, req.usuario, cliente, true);
    if (!animal) {
      return responder(404, { mensagem: "Desmama não encontrada" });
    }
    const erroReferencias = await validarReferencias(dados, animal, req.usuario, cliente);
    if (erroReferencias) { return responder(400, { mensagem: erroReferencias }); }

    const resultado = await cliente.query(
      `UPDATE desmamas SET mae_id=$1, data_planejada=$2, data_inicio=$3,
              data_fim=$4, tipo_desmama=$5, lote_destino_id=$6, status=$7,
              suplementacao=$8, observacao=$9, updated_at=CURRENT_TIMESTAMP
        WHERE id=$10 AND status IN ('PLANEJADA', 'EM_ANDAMENTO')
          AND EXISTS (SELECT 1 FROM animais a JOIN propriedades p ON p.id=a.propriedade_id
                       WHERE a.id=desmamas.animal_id AND ($11='admin' OR p.usuario_id=$12))
        RETURNING *`,
      [dados.maeId, dados.dataPlanejada, dados.dataInicio, dados.dataFim,
        dados.tipoDesmama, dados.loteDestinoId, dados.status,
        dados.suplementacao, dados.observacao, id, req.usuario.perfil, req.usuario.id],
    );
    if (!resultado.rows[0]) {
      return responder(404, { mensagem: "Desmama ativa não encontrada" });
    }
    const alertas = await buscarAlertasManejo(atual.animal_id, dados.dataPlanejada, cliente);
    responder(200, { mensagem: "Planejamento atualizado com sucesso!", desmama: resultado.rows[0], alertas });
  } catch (erro) {
    if (erro.code === "23505" && erro.constraint === "desmamas_definitiva_unica_idx") {
      return responder(409, { mensagem: "O animal já possui uma desmama definitiva registrada" });
    }
    if (erro.code === "23514" && ["desmamas_referencias_consistentes", "desmamas_periodo_check", "desmamas_conclusao_check"].includes(erro.constraint)) {
      return responder(400, { mensagem: "Datas e referencias da desmama devem permanecer compativeis com o animal" });
    }
    registrarErro("desmamas_rota_erro", erro, req);
    responder(500, { mensagem: "Erro ao atualizar desmama" });
  }
}));

router.post("/desmamas/:id/concluir", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const campos = validarCamposPermitidos(req.body, ["data_desmama", "data_fim", "peso_kg", "metodo", "lote_destino_id", "observacao"]);
    if (campos.erro) return responder(400, { mensagem: campos.erro });
    const observacao = normalizarTextoOpcional(req.body.observacao, "Observação", 1000);
    if (observacao.erro) return responder(400, { mensagem: observacao.erro });
    const id = converterId(req.params.id);
    if (!id) return responder(400, { mensagem: "ID da desmama inválido" });
    const atual = await bloquearManejo(cliente, req.usuario, id);
    if (!atual) {
      return responder(404, { mensagem: "Desmama não encontrada" });
    }
    if (atual.status === "CONCLUIDA") {
      return responder(409, { mensagem: "A desmama já foi concluída" });
    }
    if (atual.status === "CANCELADA") {
      return responder(409, { mensagem: "Uma desmama cancelada não pode ser concluída" });
    }

    const animal = await buscarAnimalPermitido(atual.animal_id, req.usuario, cliente, true);
    if (!animal) {
      return responder(404, { mensagem: "Desmama não encontrada" });
    }
    const loteInformado = idOpcionalInformado(req.body.lote_destino_id);
    const loteId = loteInformado ? converterId(req.body.lote_destino_id) : atual.lote_destino_id;
    if (loteInformado && !loteId) {
      return responder(400, { mensagem: "Lote de destino inválido" });
    }
    if (loteId && !(await buscarLoteCompativel(loteId, animal.propriedade_id, req.usuario, cliente))) {
      return responder(400, { mensagem: "Lote de destino não pertence à propriedade do animal" });
    }

    if (atual.tipo_desmama === "TEMPORARIA") {
      if (req.get("X-Confirmacao-Evento") !== undefined) return responder(400, { mensagem: "Confirmação não aplicável" });
      const dataFim = normalizarDataCalendario(req.body.data_fim, "Data de fim");
      if (dataFim.erro || !atual.data_inicio || dataFim.valor < String(atual.data_inicio)) {
        return responder(400, { mensagem: dataFim.erro || "Data de fim inválida para a desmama temporária" });
      }
      const resultado = await cliente.query(
        `UPDATE desmamas SET data_fim=$1, lote_destino_id=$2, status='CONCLUIDA',
                observacao=COALESCE($3, observacao), updated_at=CURRENT_TIMESTAMP
          WHERE id=$4 RETURNING *`,
        [dataFim.valor, loteId, observacao.valor, id],
      );
      if (resultado.rowCount !== 1) throw new Error("Desmama temporária não atualizada");
      return responder(200, { mensagem: "Período de desmama temporária concluído; o animal não foi marcado como definitivamente desmamado.", desmama: resultado.rows[0] });
    }

    const data = normalizarDataCalendario(req.body.data_desmama, "Data da desmama");
    const pesoValidado = normalizarNumeroFinito(req.body.peso_kg, "Peso", { minimo: 0.01, maximo: 1e6 });
    const peso = pesoValidado.valor;
    const metodos = new Set(["BALANCA", "FITA", "ESTIMATIVA", "OUTRO"]);
    const metodo = typeof req.body.metodo === "string" ? req.body.metodo.trim().toUpperCase() || null : null;
    const metodoInvalido = req.body.metodo !== undefined && req.body.metodo !== null && typeof req.body.metodo !== "string";
    if (data.erro || pesoValidado.erro || !Number.isFinite(peso) || peso <= 0 || peso > 1e6 || (metodoInvalido || (metodo && !metodos.has(metodo)))) {
      return responder(400, { mensagem: data.erro || "Informe um peso válido e um método permitido" });
    }
    if (animal.data_nascimento && data.valor < animal.data_nascimento) {
      return responder(400, { mensagem: "A desmama não pode ser anterior ao nascimento" });
    }

    await conferirEventoManual(cliente, req.usuario, contextoManual(req, "desmama"), animal, {
      dataPesagem: data.valor, pesoKg: peso, tipoPesagem: "DESMAMA", metodo,
      loteId, observacao: observacao.valor, observacaoPesagem: observacao.valor || atual.observacao,
    }, { id: atual.id, versao: atual.versao });
    const pesagem = await cliente.query(
      `INSERT INTO pesagens
              (animal_id, data_pesagem, peso_kg, tipo_pesagem, metodo,
               lote_id, observacao, registrado_por)
       VALUES ($1,$2,$3,'DESMAMA',$4,$5,$6,$7) RETURNING *`,
      [animal.id, data.valor, peso, metodo, loteId,
        observacao.valor || atual.observacao, req.usuario.id],
    );
    const resultado = await cliente.query(
      `UPDATE desmamas SET data_desmama=$1, peso_desmama_id=$2,
              lote_destino_id=$3, status='CONCLUIDA',
              observacao=COALESCE($4, observacao), updated_at=CURRENT_TIMESTAMP
        WHERE id=$5 RETURNING *`,
      [data.valor, pesagem.rows[0].id, loteId, observacao.valor, id],
    );
    if (resultado.rowCount !== 1) throw new Error("Desmama não atualizada");
    if (loteId) {
      await cliente.query(
        `INSERT INTO animais_lotes (animal_id, lote_id) VALUES ($1,$2)
         ON CONFLICT (animal_id, lote_id) DO NOTHING`,
        [animal.id, loteId],
      );
    }
    await sincronizarPesoAtual(cliente, animal.id);
    responder(200, { mensagem: "Desmama concluída e pesagem registrada com sucesso!", desmama: resultado.rows[0], pesagem: pesagem.rows[0] });
  } catch (erro) {
    if (erro instanceof ConflitoEvento) return responder(409, erro.corpo);
    if (erro.code === "23514" && ["desmamas_referencias_consistentes", "desmamas_periodo_check", "desmamas_conclusao_check"].includes(erro.constraint)) {
      return responder(400, { mensagem: "Datas e referencias da desmama devem permanecer compativeis com o animal" });
    }
    registrarErro("desmamas_rota_erro", erro, req);
    responder(500, { mensagem: "Erro ao concluir desmama" });
  }
}));

router.post("/desmamas/:id/cancelar", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const campos = validarCamposPermitidos(req.body, ["observacao"]);
    if (campos.erro) return responder(400, { mensagem: campos.erro });
    const observacao = normalizarTextoOpcional(req.body.observacao, "Observação", 1000);
    if (observacao.erro) return responder(400, { mensagem: observacao.erro });
    const id = converterId(req.params.id);
    if (!id) return responder(400, { mensagem: "ID da desmama inválido" });
    const resultado = await cliente.query(
      `UPDATE desmamas d SET status='CANCELADA',
              observacao=COALESCE($1, observacao), updated_at=CURRENT_TIMESTAMP
        WHERE d.id=$2 AND d.status IN ('PLANEJADA','EM_ANDAMENTO')
          AND EXISTS (
            SELECT 1 FROM animais a JOIN propriedades p ON p.id=a.propriedade_id
             WHERE a.id=d.animal_id AND ($3='admin' OR p.usuario_id=$4)
          ) RETURNING d.*`,
      [observacao.valor, id, req.usuario.perfil, req.usuario.id],
    );
    if (!resultado.rows[0]) return responder(404, { mensagem: "Desmama ativa não encontrada" });
    responder(200, { mensagem: "Planejamento cancelado e mantido no histórico.", desmama: resultado.rows[0] });
  } catch (erro) {
    if (erro.code === "23514" && ["desmamas_referencias_consistentes", "desmamas_periodo_check", "desmamas_conclusao_check"].includes(erro.constraint)) {
      return responder(400, { mensagem: "Datas e referencias da desmama devem permanecer compativeis com o animal" });
    }
    registrarErro("desmamas_rota_erro", erro, req);
    responder(500, { mensagem: "Erro ao cancelar desmama" });
  }
}));

router.get("/desmamas", rotaComBanco(async (req, res, cliente, responder) => {
  try {
    const paginacao = normalizarPaginacao(req.query);
    if (paginacao.erro) return responder(400, { mensagem: paginacao.erro });
    const { limite, offset } = paginacao.valor;
    const propriedadeId = req.query.propriedade_id ? converterId(req.query.propriedade_id) : null;
    const loteId = req.query.lote_id ? converterId(req.query.lote_id) : null;
    if (req.query.status !== undefined && typeof req.query.status !== "string") return responder(400, { mensagem: "Filtro invalido" });
    const status = req.query.status ? String(req.query.status).toUpperCase() : null;
    if (req.query.tipo !== undefined && typeof req.query.tipo !== "string") return responder(400, { mensagem: "Filtro invalido" });
    const tipo = req.query.tipo ? String(req.query.tipo).toUpperCase() : null;
    if (req.query.busca !== undefined && typeof req.query.busca !== "string") return responder(400, { mensagem: "Busca invalida" });
    const busca = (req.query.busca || "").trim();
    if (busca.length > 120) return responder(400, { mensagem: "Busca acima do limite permitido" });
    if ((req.query.propriedade_id && !propriedadeId) || (req.query.lote_id && !loteId)) {
      return responder(400, { mensagem: "Filtro de ID inválido" });
    }
    if (status && !["PLANEJADA", "EM_ANDAMENTO", "CONCLUIDA", "CANCELADA"].includes(status)) {
      return responder(400, { mensagem: "Status de desmama inválido" });
    }
    if (tipo && !["CONVENCIONAL", "LADO_A_LADO", "ABRUPTA", "PRECOCE", "TEMPORARIA", "CONTROLADA", "OUTRA"].includes(tipo)) {
      return responder(400, { mensagem: "Tipo de desmama inválido" });
    }
    const resultado = await cliente.query(
      `${SELECT_DESMAMA}
        WHERE ($1='admin' OR p.usuario_id=$2)
          AND ($3::integer IS NULL OR p.id=$3)
          AND ($4::integer IS NULL OR d.lote_destino_id=$4)
          AND ($5::text IS NULL OR d.status=$5)
          AND ($6::text IS NULL OR d.tipo_desmama=$6)
          AND ($7='' OR a.nome ILIKE '%'||$7||'%' OR COALESCE(a.numero_brinco,'') ILIKE '%'||$7||'%')
        ORDER BY CASE d.status WHEN 'EM_ANDAMENTO' THEN 1 WHEN 'PLANEJADA' THEN 2 WHEN 'CONCLUIDA' THEN 3 ELSE 4 END,
                 d.data_planejada DESC, d.id DESC LIMIT $8 OFFSET $9`,
      [req.usuario.perfil, req.usuario.id, propriedadeId, loteId, status, tipo, busca, limite + 1, offset],
    );
    const linhas = responderPagina(res, resultado.rows, paginacao.valor);
    responder(200, linhas.map((item) => ({
      ...item,
      peso_desmama: item.peso_desmama == null ? null : Number(item.peso_desmama),
      ultimo_peso: item.ultimo_peso == null ? null : Number(item.ultimo_peso),
    })));
  } catch (erro) {
    if (erro.code === "23514" && ["desmamas_referencias_consistentes", "desmamas_periodo_check", "desmamas_conclusao_check"].includes(erro.constraint)) {
      return responder(400, { mensagem: "Datas e referencias da desmama devem permanecer compativeis com o animal" });
    }
    registrarErro("desmamas_rota_erro", erro, req);
    responder(500, { mensagem: "Erro ao buscar desmamas" });
  }
}));

module.exports = router;
