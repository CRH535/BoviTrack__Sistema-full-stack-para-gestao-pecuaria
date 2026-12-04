-- Aplicar depois de recriar-bovitrack-auth.sql, como administrador do projeto.
-- O login PostgreSQL da API precisa poder assumir bovitrack_api.
BEGIN;
SET LOCAL search_path = pg_catalog, public, pg_temp;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'propriedades'
      AND column_name = 'usuario_id' AND udt_name = 'uuid') THEN
    RAISE EXCEPTION 'Execute no schema BoviTrack com proprietários Supabase UUID';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bovitrack_api') THEN
    CREATE ROLE bovitrack_api NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'bovitrack_api'
    AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)) THEN
    RAISE EXCEPTION 'A role bovitrack_api já existe com atributos incompatíveis';
  END IF;
END $$;

GRANT bovitrack_api TO postgres WITH SET TRUE, INHERIT FALSE;
CREATE SCHEMA IF NOT EXISTS bovitrack_app;
REVOKE ALL ON SCHEMA bovitrack_app FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA bovitrack_app, public TO bovitrack_api;

CREATE OR REPLACE FUNCTION bovitrack_app.requisicao()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb;
$$;

CREATE OR REPLACE FUNCTION bovitrack_app.uid()
RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT (bovitrack_app.requisicao()->>'sub')::uuid;
$$;

CREATE OR REPLACE FUNCTION bovitrack_app.ator_atual()
RETURNS TABLE (id uuid, perfil text) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = '' AS $$
  SELECT u.id, CASE WHEN u.raw_app_meta_data->>'bovitrack_perfil' = 'admin' THEN 'admin' ELSE 'usuario' END
  FROM auth.users u JOIN auth.sessions s ON s.user_id = u.id
  WHERE u.id = auth.uid() AND s.id = (auth.jwt()->>'session_id')::uuid
    AND NOT coalesce(u.is_anonymous, false) AND u.deleted_at IS NULL
    AND (u.banned_until IS NULL OR u.banned_until <= now())
    AND (s.not_after IS NULL OR s.not_after > now());
$$;

CREATE OR REPLACE VIEW bovitrack_app.contas WITH (security_barrier = true) AS
  SELECT u.id, coalesce(nullif(left(u.raw_user_meta_data->>'nome', 120), ''), u.email) AS nome,
         u.email, CASE WHEN u.raw_app_meta_data->>'bovitrack_perfil' = 'admin' THEN 'admin' ELSE 'usuario' END AS perfil,
         (u.banned_until IS NULL OR u.banned_until <= now()) AS ativo, u.created_at
    FROM auth.users u
   WHERE u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous, false)
     AND EXISTS (SELECT FROM bovitrack_app.ator_atual() ator WHERE ator.id = u.id OR ator.perfil = 'admin');

CREATE OR REPLACE FUNCTION bovitrack_app.conta_para_exclusao(alvo uuid)
RETURNS TABLE (id uuid, nome text, email text, perfil text)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.id, coalesce(nullif(left(u.raw_user_meta_data->>'nome', 120), ''), u.email::text),
         u.email::text, 'usuario'::text
  FROM auth.users u
  WHERE u.id = alvo AND u.deleted_at IS NULL
    AND u.raw_app_meta_data->>'bovitrack_perfil' IS DISTINCT FROM 'admin'
    AND auth.jwt()->>'finalidade' = 'exclusao'
    AND EXISTS (SELECT FROM bovitrack_app.ator_atual() ator
      WHERE ator.id = alvo OR (ator.perfil = 'admin'
        AND extract(epoch FROM now()) - (auth.jwt()->>'autenticado_em')::bigint BETWEEN 0 AND 900))
  FOR UPDATE;
$$;

CREATE OR REPLACE FUNCTION bovitrack_app.remover_conta(alvo uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  WITH autorizada AS MATERIALIZED (SELECT id FROM bovitrack_app.conta_para_exclusao(alvo)),
  excluida AS (DELETE FROM auth.users u USING autorizada a WHERE u.id = a.id RETURNING u.id)
  SELECT EXISTS (SELECT FROM excluida);
$$;

CREATE OR REPLACE FUNCTION bovitrack_app.contar_sessoes(alvo uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT count(*)::integer FROM auth.sessions s
  WHERE s.user_id = alvo AND (s.not_after IS NULL OR s.not_after > now())
    AND EXISTS (SELECT FROM bovitrack_app.ator_atual() ator WHERE ator.id = alvo OR ator.perfil = 'admin');
$$;

REVOKE ALL ON FUNCTION bovitrack_app.requisicao(), bovitrack_app.uid(), bovitrack_app.contar_sessoes(uuid),
  bovitrack_app.ator_atual(), bovitrack_app.conta_para_exclusao(uuid),
  bovitrack_app.remover_conta(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION bovitrack_app.requisicao(), bovitrack_app.uid(), bovitrack_app.contar_sessoes(uuid),
  bovitrack_app.ator_atual(), bovitrack_app.conta_para_exclusao(uuid),
  bovitrack_app.remover_conta(uuid) TO bovitrack_api;
REVOKE ALL ON bovitrack_app.contas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON bovitrack_app.contas TO bovitrack_api;

DO $$
DECLARE
  tabela text;
  regra record;
  exp text;
  colunas text;
  seq text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['propriedades','vacinas','animais','lotes','despesas','receitas',
    'producoes_leiteiras','animais_lotes','vacinacoes','pesagens','desmamas'] LOOP
    IF NOT EXISTS (SELECT FROM pg_policies p WHERE p.schemaname = 'public'
      AND p.tablename = tabela AND p.policyname = 'rls_select') THEN
      RAISE EXCEPTION 'Faltam as políticas do schema Supabase em public.%', tabela;
    END IF;

    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', tabela);
    EXECUTE format('GRANT SELECT, INSERT, DELETE ON public.%I TO bovitrack_api', tabela);
    EXECUTE format('DROP POLICY IF EXISTS api_sessao_ativa ON public.%I', tabela);
    EXECUTE format('CREATE POLICY api_sessao_ativa ON public.%I AS RESTRICTIVE TO bovitrack_api
      USING ((SELECT EXISTS (SELECT FROM bovitrack_app.ator_atual() ator
        WHERE ator.perfil = bovitrack_app.requisicao()->>''perfil'')))', tabela);
    IF tabela <> 'animais_lotes' THEN
      SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
        INTO colunas FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = tabela
         AND column_name NOT IN ('id','usuario_id','registrado_por','created_at');
      EXECUTE format('GRANT UPDATE (%s) ON public.%I TO bovitrack_api', colunas, tabela);
      seq := pg_get_serial_sequence(format('public.%I', tabela), 'id');
      EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated', seq);
      EXECUTE format('GRANT USAGE ON SEQUENCE %s TO bovitrack_api', seq);
    END IF;

    FOR regra IN SELECT policyname, cmd, qual, with_check FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tabela
        AND policyname IN ('rls_select','rls_insert','rls_update','rls_delete') LOOP
      exp := '';
      IF regra.qual IS NOT NULL THEN
        exp := format(' USING (%s)', replace(regra.qual, 'auth.uid()', 'bovitrack_app.uid()'));
        IF tabela IN ('propriedades','vacinas') THEN
          exp := format(' USING ((%s) OR (SELECT bovitrack_app.requisicao()->>''perfil'') = ''admin'')',
            replace(regra.qual, 'auth.uid()', 'bovitrack_app.uid()'));
        END IF;
      END IF;
      IF regra.with_check IS NOT NULL THEN
        IF regra.cmd = 'UPDATE' AND tabela IN ('propriedades','vacinas') THEN
          exp := exp || format(' WITH CHECK ((%s) OR (SELECT bovitrack_app.requisicao()->>''perfil'') = ''admin'')',
            replace(regra.with_check, 'auth.uid()', 'bovitrack_app.uid()'));
        ELSE
          exp := exp || format(' WITH CHECK (%s)', replace(regra.with_check, 'auth.uid()', 'bovitrack_app.uid()'));
        END IF;
      END IF;
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', 'api_' || regra.policyname, tabela);
      EXECUTE format('CREATE POLICY %I ON public.%I FOR %s TO bovitrack_api%s',
        'api_' || regra.policyname, tabela, regra.cmd, exp);
    END LOOP;

    IF tabela IN ('propriedades','desmamas') THEN
      exp := CASE tabela WHEN 'propriedades' THEN
        '(usuario_id = (SELECT bovitrack_app.uid()) OR (SELECT bovitrack_app.requisicao()->>''perfil'') = ''admin'')'
        ELSE 'EXISTS (SELECT FROM public.animais a WHERE a.id = desmamas.animal_id)' END;
      EXECUTE format('DROP POLICY IF EXISTS api_exclusao_protegida ON public.%I', tabela);
      EXECUTE format('CREATE POLICY api_exclusao_protegida ON public.%I FOR DELETE TO bovitrack_api
        USING ((%s) AND (SELECT bovitrack_app.requisicao()->>''finalidade'') = ''exclusao'')', tabela, exp);
    END IF;
  END LOOP;
END $$;

COMMIT;
