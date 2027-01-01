-- Aplicação única após 006_eventos_importados.sql. Não concede execução de negócio.
BEGIN;
SET LOCAL search_path = pg_catalog, bovitrack_app, pg_temp;
SET LOCAL lock_timeout = '5s';
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
DO $$
BEGIN
  IF to_regprocedure('extensions.hmac(bytea,bytea,text)') IS NULL THEN
    RAISE EXCEPTION 'pgcrypto deve estar no schema extensions';
  END IF;
END $$;

-- O administrador provisiona somente a subchave de validação do aceite SQL.
-- Sem chave, a transição falha fechada. A chave dos desafios nunca entra no banco.
CREATE TABLE bovitrack_app.chave_aceite_importacao (
  unica boolean PRIMARY KEY DEFAULT true CHECK (unica),
  chave bytea NOT NULL CHECK (octet_length(chave) = 32)
);
REVOKE ALL ON chave_aceite_importacao FROM PUBLIC, anon, authenticated, bovitrack_api;
ALTER TABLE chave_aceite_importacao ENABLE ROW LEVEL SECURITY;

ALTER TABLE importacoes
  DROP CONSTRAINT importacoes_estado_check,
  ADD CONSTRAINT importacoes_estado_check CHECK (estado IN
    ('PREPARANDO','AGUARDA_CONFIRMACAO','CONFIRMADA','INVALIDADA','EXPIRADA')),
  ADD COLUMN confirmada_em timestamptz,
  ADD COLUMN apresentacao text,
  ADD COLUMN efeitos_aceitos text,
  ADD COLUMN aceite_ref text,
  ADD CONSTRAINT integridade_aceite CHECK (
    (num_nonnulls(confirmada_em, apresentacao, efeitos_aceitos, aceite_ref) = 0 AND estado <> 'CONFIRMADA')
    OR (num_nonnulls(confirmada_em, apresentacao, efeitos_aceitos, aceite_ref) = 4
        AND estado IN ('CONFIRMADA','INVALIDADA','EXPIRADA') AND plano IS NOT NULL
        AND apresentacao ~ '^[a-f0-9]{64}$' AND efeitos_aceitos ~ '^[a-f0-9]{64}$'
        AND aceite_ref ~ '^[a-f0-9]{64}$'));
-- A política da 005 não revela revisões de outra sessão. Expor só a existência
-- de uma sucessora da revisão que o ator atual pode consultar.
CREATE FUNCTION bovitrack_app.revisao_superada(alvo uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT FROM bovitrack_app.importacoes o JOIN bovitrack_app.importacoes s
      ON (s.autor,s.propriedade,s.rascunho) = (o.autor,o.propriedade,o.rascunho)
        AND s.revisao > o.revisao
    JOIN bovitrack_app.ator_atual() a ON a.id=o.autor AND a.perfil=o.perfil
    JOIN public.propriedades p ON p.id=o.propriedade AND p.usuario_id=o.titular
    WHERE o.id=alvo AND (o.autor=o.titular OR o.perfil='admin')
      AND o.sessao_ref=encode(sha256(convert_to(bovitrack_app.requisicao()->>'session_id','UTF8')),'hex')
  )
$$;

-- O trigger da 005 continua protegendo todos os UPDATEs diretos da role.
-- Esta função de finalidade única revalida o escopo porque opera como dona.
-- O serviço só assina o recibo após a revalidação integral e o aceite exato.
CREATE FUNCTION bovitrack_app.confirmar_importacao(alvo uuid, versao integer, revisada text,
  efeitos text, recibo text, prazo bigint, assinatura bytea) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o bovitrack_app.importacoes%ROWTYPE;
  segredo bytea;
  mensagem text;
  instante timestamptz;
BEGIN
  SELECT i.* INTO o FROM bovitrack_app.importacoes i
    JOIN bovitrack_app.ator_atual() a ON a.id=i.autor AND a.perfil=i.perfil
    JOIN public.propriedades p ON p.id=i.propriedade AND p.usuario_id=i.titular
    JOIN auth.sessions s ON s.user_id=i.autor AND s.id=(bovitrack_app.requisicao()->>'session_id')::uuid
    WHERE i.id=alvo AND i.estado='AGUARDA_CONFIRMACAO' AND i.revisao=versao
      AND i.contrato=1 AND i.plano IS NOT NULL AND i.encerrada_em IS NULL
      AND (i.autor=i.titular OR i.perfil='admin')
      AND i.sessao_ref=encode(sha256(convert_to(s.id::text,'UTF8')),'hex')
      AND (s.not_after IS NULL OR s.not_after>clock_timestamp())
    FOR UPDATE OF i;
  IF NOT FOUND OR bovitrack_app.revisao_superada(alvo) THEN
    RAISE EXCEPTION 'Operação indisponível' USING ERRCODE='23514';
  END IF;
  SELECT chave INTO segredo FROM bovitrack_app.chave_aceite_importacao WHERE unica;
  mensagem := concat_ws(':','aceite-sql-v1',o.id,o.abertura,o.plano,o.revisao,revisada,efeitos,recibo,prazo);
  IF segredo IS NULL OR assinatura IS NULL OR prazo IS NULL OR
     extensions.hmac(convert_to(mensagem,'UTF8'),segredo,'sha256') IS DISTINCT FROM assinatura THEN
    RAISE EXCEPTION 'Aceite inválido' USING ERRCODE='23514';
  END IF;
  -- Os existentes já foram bloqueados. Para cadastros novos, conferir os
  -- brincos de todos os lotes no último comando, inclusive o primeiro lote.
  IF EXISTS (
    SELECT FROM bovitrack_app.importacao_itens i
    JOIN public.animais a ON a.propriedade_id=o.propriedade AND a.numero_brinco=i.brinco
    WHERE i.operacao=alvo AND NOT i.ignorado AND i.tipo='animal' AND i.destino IS NULL
  ) THEN
    RETURN NULL;
  END IF;
  instante := clock_timestamp();
  IF instante >= o.expira_em OR extract(epoch FROM instante)*1000 >= prazo THEN
    RAISE EXCEPTION 'Prazo do aceite encerrado' USING ERRCODE='23514';
  END IF;
  UPDATE bovitrack_app.importacoes SET estado='CONFIRMADA', confirmada_em=instante,
    apresentacao=revisada, efeitos_aceitos=efeitos, aceite_ref=recibo
    WHERE id=alvo AND estado='AGUARDA_CONFIRMACAO' AND revisao=versao AND aceite_ref IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Aceite indisponível' USING ERRCODE='23514'; END IF;
  RETURN instante;
END $$;
REVOKE ALL ON FUNCTION revisao_superada(uuid),
  confirmar_importacao(uuid,integer,text,text,text,bigint,bytea) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION revisao_superada(uuid),
  confirmar_importacao(uuid,integer,text,text,text,bigint,bytea) TO bovitrack_api;
COMMIT;
