BEGIN;
SET LOCAL search_path = pg_catalog, bovitrack_app, pg_temp;
SET LOCAL lock_timeout = '5s';

-- Somente totais da seleção fechada. Não retém dados individuais após o expurgo.
CREATE TABLE bovitrack_app.resumo_lotes_importacao (
  operacao uuid NOT NULL REFERENCES bovitrack_app.importacoes ON DELETE CASCADE,
  numero integer NOT NULL CHECK (numero BETWEEN 1 AND 5000),
  tipo text NOT NULL CHECK (tipo IN ('animal','pesagem','vacinacao','indefinido')),
  ignorado boolean NOT NULL,
  quantidade integer NOT NULL CHECK (quantidade BETWEEN 1 AND 500),
  PRIMARY KEY (operacao, numero, tipo, ignorado)
);
REVOKE ALL ON resumo_lotes_importacao FROM PUBLIC, anon, authenticated, bovitrack_api;
ALTER TABLE resumo_lotes_importacao ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON resumo_lotes_importacao TO bovitrack_api;
CREATE POLICY ler_resumo ON resumo_lotes_importacao FOR SELECT TO bovitrack_api
  USING (EXISTS (SELECT FROM importacoes o WHERE o.id=operacao));

-- Instalações com uma preparação ainda retida podem recuperá-la. Uma parte
-- já expurgada não tem informações suficientes para reconstruir seus totais.
INSERT INTO bovitrack_app.resumo_lotes_importacao
  SELECT i.operacao,i.numero,i.tipo,i.ignorado,count(*)::integer
    FROM bovitrack_app.importacao_itens i JOIN bovitrack_app.importacoes o ON o.id=i.operacao
    WHERE o.plano IS NOT NULL
    GROUP BY i.operacao,i.numero,i.tipo,i.ignorado;

CREATE FUNCTION bovitrack_app.resumir_importacao_fechada() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  INSERT INTO bovitrack_app.resumo_lotes_importacao
    SELECT NEW.id,i.numero,i.tipo,i.ignorado,count(*)::integer
    FROM bovitrack_app.importacao_itens i WHERE i.operacao=NEW.id
    GROUP BY i.numero,i.tipo,i.ignorado;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION resumir_importacao_fechada() FROM PUBLIC, anon, authenticated, bovitrack_api;
CREATE TRIGGER resumir_importacao_fechada AFTER UPDATE OF plano ON importacoes
  FOR EACH ROW WHEN (OLD.plano IS NULL AND NEW.plano IS NOT NULL AND NEW.estado='AGUARDA_CONFIRMACAO')
  EXECUTE FUNCTION bovitrack_app.resumir_importacao_fechada();
COMMIT;
