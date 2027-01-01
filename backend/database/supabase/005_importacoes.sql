-- Aplicação única após recriar-bovitrack-auth.sql e conectar-api-auth.sql.
BEGIN;
SET LOCAL search_path = pg_catalog, bovitrack_app, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE TABLE bovitrack_app.importacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  autor uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  propriedade integer NOT NULL REFERENCES public.propriedades ON DELETE CASCADE,
  titular uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  perfil text NOT NULL CHECK (perfil IN ('usuario','admin')),
  sessao_ref text NOT NULL CHECK (sessao_ref ~ '^[0-9a-f]{64}$'),
  rascunho text NOT NULL CHECK (rascunho ~ '^[0-9a-f]{64}$'),
  chave uuid NOT NULL,
  contrato integer NOT NULL CHECK (contrato > 0),
  revisao integer NOT NULL CHECK (revisao > 0),
  abertura text NOT NULL CHECK (abertura ~ '^[0-9a-f]{64}$'),
  manifesto jsonb NOT NULL CHECK (jsonb_typeof(manifesto) = 'array'
    AND jsonb_array_length(manifesto) BETWEEN 1 AND 5000),
  estado text NOT NULL DEFAULT 'PREPARANDO'
    CHECK (estado IN ('PREPARANDO','AGUARDA_CONFIRMACAO','INVALIDADA','EXPIRADA')),
  plano text CHECK (plano ~ '^[0-9a-f]{64}$'),
  criada_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  encerrada_em timestamptz,
  UNIQUE (autor, propriedade, chave),
  UNIQUE (autor, propriedade, rascunho, revisao),
  CHECK (estado <> 'AGUARDA_CONFIRMACAO' OR plano IS NOT NULL),
  CHECK ((estado IN ('INVALIDADA','EXPIRADA')) = (encerrada_em IS NOT NULL))
);
CREATE INDEX importacoes_propriedade ON importacoes(propriedade);
CREATE INDEX importacoes_titular ON importacoes(titular);
CREATE INDEX importacoes_prazo ON importacoes(expira_em);
CREATE INDEX importacoes_recentes ON importacoes(autor, propriedade, criada_em DESC);

CREATE TABLE bovitrack_app.importacao_lotes (
  operacao uuid NOT NULL REFERENCES importacoes ON DELETE CASCADE,
  numero integer NOT NULL CHECK (numero BETWEEN 1 AND 5000),
  versao integer NOT NULL CHECK (versao > 0),
  resumo text NOT NULL CHECK (resumo ~ '^[0-9a-f]{64}$'),
  quantidade integer NOT NULL CHECK (quantidade BETWEEN 1 AND 500),
  ativos integer NOT NULL CHECK (ativos BETWEEN 0 AND least(200, quantidade)),
  evidencia jsonb NOT NULL CHECK (jsonb_typeof(evidencia) = 'object'),
  recebido_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operacao, numero)
);

CREATE TABLE bovitrack_app.importacao_itens (
  operacao uuid NOT NULL,
  numero integer NOT NULL,
  posicao integer NOT NULL CHECK (posicao BETWEEN 1 AND 500),
  linha integer NOT NULL CHECK (linha BETWEEN 1 AND 5000),
  item jsonb NOT NULL CHECK (jsonb_typeof(item) = 'object'),
  id_local text GENERATED ALWAYS AS (item->>'idLocal') STORED NOT NULL CHECK (length(id_local) BETWEEN 1 AND 64),
  tipo text GENERATED ALWAYS AS (item->>'tipo') STORED NOT NULL
    CHECK (tipo IN ('animal','pesagem','vacinacao','indefinido')),
  -- Mesmo conjunto de espaços externos de String.trim em normalizarNumeroBrinco.
  -- O texto original continua em item e os zeros e espaços internos são literais.
  brinco text GENERATED ALWAYS AS (btrim(item->>'numero_brinco',
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')) STORED,
  ignorado boolean GENERATED ALWAYS AS (coalesce((item->>'ignorado')::boolean,false)) STORED,
  evidencia jsonb,
  destino integer GENERATED ALWAYS AS ((evidencia #>> '{resultado,animal,id}')::integer) STORED,
  dependencia text GENERATED ALWAYS AS (evidencia #>> '{resultado,vinculo,idLocalCadastro}') STORED,
  PRIMARY KEY (operacao, id_local),
  UNIQUE (operacao, numero, posicao),
  UNIQUE (operacao, numero, id_local),
  FOREIGN KEY (operacao, numero) REFERENCES importacao_lotes ON DELETE CASCADE,
  FOREIGN KEY (operacao, numero, dependencia) REFERENCES importacao_itens(operacao, numero, id_local),
  CHECK (ignorado = (evidencia IS NULL)),
  CHECK (ignorado OR (tipo <> 'indefinido' AND jsonb_typeof(evidencia) = 'object'))
);
CREATE INDEX importacao_brincos ON importacao_itens(operacao, brinco) WHERE NOT ignorado;
CREATE INDEX importacao_destinos ON importacao_itens(operacao, destino) WHERE destino IS NOT NULL;

REVOKE ALL ON importacoes, importacao_lotes, importacao_itens FROM PUBLIC, anon, authenticated, bovitrack_api;
GRANT SELECT ON importacoes TO bovitrack_api;
GRANT INSERT (autor, propriedade, titular, perfil, sessao_ref, rascunho, chave, contrato,
  revisao, abertura, manifesto, expira_em) ON importacoes TO bovitrack_api;
GRANT SELECT, INSERT ON importacao_lotes, importacao_itens TO bovitrack_api;
GRANT UPDATE (estado, plano, expira_em, encerrada_em) ON importacoes TO bovitrack_api;
ALTER TABLE importacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE importacao_lotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE importacao_itens ENABLE ROW LEVEL SECURITY;

-- O acesso à propriedade já passa pela RLS de domínio. O autor e a sessão
-- também precisam coincidir, mesmo quando o ator é administrador.
CREATE POLICY escopo ON importacoes TO bovitrack_api USING (
  autor = (SELECT id FROM bovitrack_app.ator_atual())
  AND perfil = (SELECT perfil FROM bovitrack_app.ator_atual())
  AND sessao_ref = (SELECT encode(sha256(convert_to(bovitrack_app.requisicao()->>'session_id','UTF8')), 'hex'))
  AND EXISTS (SELECT FROM public.propriedades p WHERE p.id = propriedade AND p.usuario_id = titular)
);

CREATE POLICY ler ON importacao_lotes FOR SELECT TO bovitrack_api USING (
  EXISTS (SELECT FROM importacoes o WHERE o.id = operacao AND o.encerrada_em IS NULL AND o.expira_em > now())
);
CREATE POLICY anexar ON importacao_lotes FOR INSERT TO bovitrack_api WITH CHECK (
  EXISTS (SELECT FROM importacoes o WHERE o.id = operacao AND o.estado = 'PREPARANDO'
    AND o.expira_em > now() AND o.contrato = versao AND o.manifesto->>(numero - 1) = resumo)
);
CREATE POLICY ler ON importacao_itens FOR SELECT TO bovitrack_api USING (
  EXISTS (SELECT FROM importacoes o WHERE o.id = operacao AND o.encerrada_em IS NULL AND o.expira_em > now())
);
CREATE POLICY anexar ON importacao_itens FOR INSERT TO bovitrack_api WITH CHECK (
  EXISTS (SELECT FROM importacoes o WHERE o.id = operacao AND o.estado = 'PREPARANDO' AND o.expira_em > now())
);

-- A RLS de INSERT observa o início do comando. Espere pela transição em
-- andamento e confira novamente o pai antes de terminar o INSERT. O lock
-- conflita com UPDATE/INVALIDAÇÃO, mas é compatível com KEY SHARE das FKs.
CREATE FUNCTION bovitrack_app.validar_anexo_importacao() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  alvo uuid;
  pai record;
BEGIN
  FOR alvo IN SELECT DISTINCT operacao FROM novas ORDER BY operacao LOOP
    SELECT estado, expira_em INTO pai FROM bovitrack_app.importacoes
      WHERE id = alvo FOR NO KEY UPDATE;
    IF NOT FOUND OR pai.estado <> 'PREPARANDO' OR pai.expira_em <= clock_timestamp() THEN
      RAISE EXCEPTION 'Operação indisponível para anexos' USING ERRCODE='23514';
    END IF;
  END LOOP;

  -- Cada posição é positiva e única. Limitar também pelo tamanho declarado
  -- impede anexos excedentes mesmo sob uma fotografia de leitura anterior.
  IF TG_TABLE_NAME = 'importacao_itens' THEN
    IF EXISTS (
      SELECT FROM (SELECT operacao, numero, max(posicao) AS ultima
                   FROM novas GROUP BY operacao, numero) n
      LEFT JOIN bovitrack_app.importacao_lotes l USING (operacao, numero)
      WHERE l.numero IS NULL OR n.ultima > l.quantidade
    ) THEN
      RAISE EXCEPTION 'Posição fora do lote' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION bovitrack_app.validar_anexo_importacao() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validar_anexo AFTER INSERT ON importacao_lotes
  REFERENCING NEW TABLE AS novas FOR EACH STATEMENT WHEN (current_user = 'bovitrack_api')
  EXECUTE FUNCTION bovitrack_app.validar_anexo_importacao();
CREATE TRIGGER validar_anexo AFTER INSERT ON importacao_itens
  REFERENCING NEW TABLE AS novas FOR EACH STATEMENT WHEN (current_user = 'bovitrack_api')
  EXECUTE FUNCTION bovitrack_app.validar_anexo_importacao();

-- O UPDATE já bloqueia a operação. Conferir apenas a estrutura persistida.
-- A elegibilidade, as decisões e o cálculo do plano continuam no serviço.
CREATE FUNCTION bovitrack_app.transicao_importacao() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  completa boolean;
BEGIN
  IF OLD.encerrada_em IS NULL AND NEW.estado IN ('INVALIDADA','EXPIRADA')
    AND NEW.plano IS NOT DISTINCT FROM OLD.plano AND NEW.expira_em = OLD.expira_em THEN
    RETURN NEW;
  END IF;
  IF OLD.estado <> 'PREPARANDO' OR OLD.encerrada_em IS NOT NULL OR OLD.expira_em <= clock_timestamp()
     OR NEW.estado <> 'AGUARDA_CONFIRMACAO' OR NEW.plano IS NULL OR OLD.contrato <> 1 THEN
    RAISE EXCEPTION 'Transição de importação inválida' USING ERRCODE='23514';
  END IF;

  -- A PK dá um lote por número. A FK composta impede órfãos. A unicidade
  -- das posições, junto de count e max, prova a sequência completa 1..N.
  -- Dentro do lote, a chave de cada evento temporário é o ID do pai.
  -- A unicidade de id_local garante no máximo um cadastro nessa janela.
  WITH itens AS (
    SELECT numero, posicao, id_local, tipo, brinco, ignorado, dependencia, destino,
           evidencia->'resultado' AS resultado,
           max(brinco) FILTER (WHERE tipo = 'animal' AND NOT ignorado
             AND dependencia IS NULL AND destino IS NULL
             AND evidencia #> '{resultado,cadastro,referenciaTemporaria}' = to_jsonb(id_local))
             OVER (PARTITION BY numero, coalesce(dependencia, id_local)) AS brinco_pai
      FROM bovitrack_app.importacao_itens WHERE operacao = OLD.id
  ), contagens AS MATERIALIZED (
    SELECT i.numero, count(*) AS total, count(*) FILTER (WHERE NOT i.ignorado) AS ativos,
           max(i.posicao) AS ultima,
           bool_and(i.ignorado OR (
             i.resultado->'idLocal' = to_jsonb(i.id_local) AND i.resultado->'tipo' = to_jsonb(i.tipo)
             AND CASE WHEN i.resultado #>> '{vinculo,codigo}' = 'TEMPORARIO' THEN
               i.tipo IN ('pesagem','vacinacao') AND i.destino IS NULL
               AND i.dependencia IS NOT NULL
               AND i.resultado #> '{vinculo,idLocalCadastro}' = to_jsonb(i.dependencia)
               AND i.brinco <> '' AND i.brinco_pai = i.brinco
             ELSE i.dependencia IS NULL END
           ) IS TRUE) AS vinculos
      FROM itens i
     GROUP BY i.numero
  )
  SELECT count(*) = jsonb_array_length(OLD.manifesto)
    AND count(DISTINCT l.resumo) = count(*) AND sum(c.ativos) > 0
    AND bool_and((l.versao = OLD.contrato AND OLD.manifesto->(l.numero - 1) = to_jsonb(l.resumo)
      AND l.quantidade = c.total AND l.ativos = c.ativos AND c.ultima = c.total AND c.vinculos) IS TRUE)
    INTO completa
    FROM bovitrack_app.importacao_lotes l LEFT JOIN contagens c USING (numero)
   WHERE l.operacao = OLD.id;

  IF completa IS NOT TRUE OR OLD.expira_em <= clock_timestamp() OR NEW.expira_em <= clock_timestamp() THEN
    RAISE EXCEPTION 'Preparação incompleta ou inválida' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION bovitrack_app.transicao_importacao() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER transicao_importacao BEFORE UPDATE ON importacoes
  FOR EACH ROW WHEN (current_user = 'bovitrack_api')
  EXECUTE FUNCTION bovitrack_app.transicao_importacao();
COMMIT;
