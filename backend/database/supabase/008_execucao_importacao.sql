-- Aplicação única após 007. Autorizações anteriores não recebem selos retroativos.
BEGIN;
SET LOCAL search_path = pg_catalog, bovitrack_app, pg_temp;
SET LOCAL lock_timeout = '5s';

-- A limpeza pode descartar a preparação sem perder o recibo da operação.
CREATE TABLE bovitrack_app.autorizacoes_lote (
  operacao uuid NOT NULL REFERENCES importacoes ON DELETE CASCADE,
  numero integer NOT NULL CHECK (numero BETWEEN 1 AND 5000),
  selo text NOT NULL CHECK (selo ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (operacao, numero)
);
CREATE TABLE bovitrack_app.execucao_lotes (
  operacao uuid NOT NULL,
  numero integer NOT NULL,
  resultado jsonb NOT NULL CHECK (jsonb_typeof(resultado->'itens') = 'array'),
  concluido_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (operacao, numero),
  FOREIGN KEY (operacao, numero) REFERENCES autorizacoes_lote ON DELETE CASCADE
);
REVOKE ALL ON autorizacoes_lote, execucao_lotes FROM PUBLIC, anon, authenticated, bovitrack_api;
ALTER TABLE autorizacoes_lote ENABLE ROW LEVEL SECURITY;
ALTER TABLE execucao_lotes ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON autorizacoes_lote, execucao_lotes TO bovitrack_api;
CREATE POLICY consultar_autorizacao ON autorizacoes_lote FOR SELECT TO bovitrack_api
  USING (EXISTS (SELECT FROM importacoes o WHERE o.id=operacao));
CREATE POLICY consultar_recibo ON execucao_lotes FOR SELECT TO bovitrack_api
  USING (EXISTS (SELECT FROM importacoes o WHERE o.id=operacao));

-- Uma sucessora aberta em outra sessão não enxerga a anterior pela RLS.
-- Serializar só o mesmo rascunho, inclusive nesse caso.
CREATE FUNCTION bovitrack_app.coordenar_revisao() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(hashtextextended(
    concat_ws(':','revisao',NEW.autor,NEW.propriedade,NEW.rascunho),0));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION coordenar_revisao() FROM PUBLIC, anon, authenticated, bovitrack_api;
CREATE TRIGGER coordenar_revisao BEFORE INSERT ON importacoes FOR EACH ROW
  EXECUTE FUNCTION bovitrack_app.coordenar_revisao();

-- Única porta de escrita dos selos, origens e recibos. O dono verifica de novo
-- sessão, titular e prazo. A subchave da 007 não é legível pela aplicação.
CREATE FUNCTION bovitrack_app.registrar_execucao(alvo uuid, parte integer, corpo text, assinatura bytea)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o bovitrack_app.importacoes%ROWTYPE;
  segredo bytea;
  documento jsonb;
  mensagem text;
  instante timestamptz;
  quantidade integer;
BEGIN
  SELECT i.* INTO o FROM bovitrack_app.importacoes i
    JOIN bovitrack_app.ator_atual() a ON a.id=i.autor AND a.perfil=i.perfil
    JOIN public.propriedades p ON p.id=i.propriedade AND p.usuario_id=i.titular
    JOIN auth.sessions s ON s.user_id=i.autor AND s.id=(bovitrack_app.requisicao()->>'session_id')::uuid
    WHERE i.id=alvo AND i.estado='CONFIRMADA' AND i.contrato=1 AND i.encerrada_em IS NULL
      AND (i.autor=i.titular OR i.perfil='admin')
      AND i.sessao_ref=encode(sha256(convert_to(s.id::text,'UTF8')),'hex')
      AND (s.not_after IS NULL OR s.not_after>clock_timestamp())
    FOR UPDATE OF i FOR SHARE OF s;
  IF NOT FOUND OR parte IS NULL OR parte NOT BETWEEN 0 AND jsonb_array_length(o.manifesto)
     OR bovitrack_app.revisao_superada(alvo) THEN
    RAISE EXCEPTION 'Operação indisponível' USING ERRCODE='23514';
  END IF;
  SELECT chave INTO segredo FROM bovitrack_app.chave_aceite_importacao WHERE unica;
  mensagem := concat_ws(':','execucao-sql-v1',pg_current_xact_id(),o.id,o.revisao,o.aceite_ref,parte,corpo);
  IF segredo IS NULL OR assinatura IS NULL OR corpo IS NULL OR
     extensions.hmac(convert_to(mensagem,'UTF8'),segredo,'sha256') IS DISTINCT FROM assinatura THEN
    RAISE EXCEPTION 'Registro inválido' USING ERRCODE='23514';
  END IF;
  documento := corpo::jsonb;
  IF parte=0 THEN
    -- Apenas dentro do mesmo commit da mudança para CONFIRMADA.
    IF jsonb_array_length(documento) IS DISTINCT FROM jsonb_array_length(o.manifesto)
       OR NOT EXISTS (SELECT FROM bovitrack_app.importacoes
          WHERE id=alvo AND xmin=pg_current_xact_id()::xid) THEN
      RAISE EXCEPTION 'Autorização incompleta' USING ERRCODE='23514';
    END IF;
    INSERT INTO bovitrack_app.autorizacoes_lote(operacao,numero,selo)
      SELECT alvo,n,s FROM jsonb_array_elements_text(documento) WITH ORDINALITY AS t(s,n);
    instante := clock_timestamp();
  ELSE
    SELECT l.quantidade INTO quantidade FROM bovitrack_app.importacao_lotes l
      JOIN bovitrack_app.autorizacoes_lote USING (operacao,numero)
      WHERE l.operacao=alvo AND l.numero=parte;
    IF NOT FOUND OR jsonb_array_length(documento->'itens') IS DISTINCT FROM quantidade
       OR parte <> coalesce((SELECT max(numero) FROM bovitrack_app.execucao_lotes WHERE operacao=alvo),0)+1 THEN
      RAISE EXCEPTION 'Lote indisponível' USING ERRCODE='23514';
    END IF;
    -- Só eventos desta transação e desta propriedade, sem aceitar um ID avulso.
    INSERT INTO bovitrack_app.origens_eventos(operacao,pesagem,vacinacao)
      SELECT alvo,p.id,v.id FROM jsonb_array_elements(documento->'itens') t(r)
      JOIN bovitrack_app.importacao_itens i ON i.operacao=alvo AND i.numero=parte
        AND i.id_local=r->>'idLocal' AND i.tipo=r->>'tipo' AND NOT i.ignorado
      LEFT JOIN public.animais a ON a.id=(r->>'animalId')::integer AND a.propriedade_id=o.propriedade
        AND a.numero_brinco=i.brinco AND (i.destino IS NULL OR i.destino=a.id)
      LEFT JOIN public.pesagens p ON i.tipo='pesagem' AND p.id=(r->>'registroId')::integer
        AND p.animal_id=a.id AND p.xmin=pg_current_xact_id()::xid
      LEFT JOIN public.vacinacoes v ON i.tipo='vacinacao' AND v.id=(r->>'registroId')::integer
        AND v.animal_id=a.id AND v.xmin=pg_current_xact_id()::xid
        AND v.vacina_id=(i.evidencia #>> '{resultado,vacinacao,vacina,id}')::integer
      WHERE i.tipo IN ('pesagem','vacinacao');
    GET DIAGNOSTICS quantidade = ROW_COUNT;
    IF quantidade <> (SELECT count(*) FROM bovitrack_app.importacao_itens
      WHERE operacao=alvo AND numero=parte AND NOT ignorado AND tipo IN ('pesagem','vacinacao')) THEN
      RAISE EXCEPTION 'Origens incompletas' USING ERRCODE='23514';
    END IF;
    INSERT INTO bovitrack_app.execucao_lotes(operacao,numero,resultado)
      VALUES(alvo,parte,documento) RETURNING concluido_em INTO instante;
  END IF;
  IF clock_timestamp() >= o.expira_em THEN
    RAISE EXCEPTION 'Operação expirada' USING ERRCODE='23514';
  END IF;
  RETURN instante;
END $$;
REVOKE ALL ON FUNCTION registrar_execucao(uuid,integer,text,bytea) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION registrar_execucao(uuid,integer,text,bytea) TO bovitrack_api;
COMMIT;
