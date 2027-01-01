-- Depois de 005_importacoes.sql. A expiração da revisão não apaga a procedência.
BEGIN;
SET LOCAL search_path = pg_catalog, bovitrack_app, pg_temp;
SET LOCAL lock_timeout = '5s';

CREATE TABLE bovitrack_app.origens_eventos (
  operacao uuid REFERENCES importacoes(id) ON DELETE SET NULL,
  pesagem integer UNIQUE REFERENCES public.pesagens(id) ON DELETE CASCADE,
  vacinacao integer UNIQUE REFERENCES public.vacinacoes(id) ON DELETE CASCADE,
  CHECK (num_nonnulls(pesagem, vacinacao) = 1)
);
CREATE INDEX origens_por_operacao ON origens_eventos(operacao);

-- Só o digest do comprovante consumido. Nenhuma observação ou dado da sessão.
CREATE TABLE bovitrack_app.confirmacoes_eventos (
  comprovante text PRIMARY KEY CHECK (comprovante ~ '^[0-9a-f]{64}$'),
  autor uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consumida_em timestamptz NOT NULL DEFAULT clock_timestamp()
);

REVOKE ALL ON origens_eventos, confirmacoes_eventos FROM PUBLIC, anon, authenticated, bovitrack_api;
ALTER TABLE origens_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE confirmacoes_eventos ENABLE ROW LEVEL SECURITY;
-- A API não cria, apaga ou modifica origens nesta etapa. A leitura segue o
-- evento oficial visível, mesmo para outro usuário autorizado ou outra sessão.
GRANT SELECT (pesagem, vacinacao) ON origens_eventos TO bovitrack_api;
CREATE POLICY origem_visivel ON origens_eventos FOR SELECT TO bovitrack_api USING (
  EXISTS (SELECT FROM public.pesagens p WHERE p.id = pesagem)
  OR EXISTS (SELECT FROM public.vacinacoes v WHERE v.id = vacinacao)
);
GRANT SELECT (comprovante), INSERT (comprovante, autor) ON confirmacoes_eventos TO bovitrack_api;
CREATE POLICY consumo_proprio ON confirmacoes_eventos TO bovitrack_api
  USING (autor = (SELECT id FROM bovitrack_app.ator_atual()))
  WITH CHECK (autor = (SELECT id FROM bovitrack_app.ator_atual()));
COMMIT;
