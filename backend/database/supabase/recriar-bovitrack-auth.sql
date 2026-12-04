-- BoviTrack | Instalação nova em um projeto Supabase.
-- Execute o arquivo completo no SQL Editor como postgres, em um projeto sem
-- as tabelas do BoviTrack. A transação aborta se encontrar uma instalação anterior.
-- As contas são criadas pelo Supabase Auth (Authentication > Users).
-- IDs de negócio continuam inteiros; titular e autor referenciam auth.users(id).
-- Sem importação de dados. As rotas Express precisam ser adaptadas para esta base.
-- Fontes: supabase/001, supabase/004 e migrations/008, 017 e 018.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = public, pg_temp;

DO $$
DECLARE
  conflito text;
BEGIN
  IF to_regclass('auth.users') IS NULL OR to_regprocedure('auth.uid()') IS NULL
     OR to_regprocedure('auth.jwt()') IS NULL THEN
    RAISE EXCEPTION 'Execute em um projeto Supabase com Supabase Auth disponível';
  END IF;

  SELECT nome INTO conflito
    FROM unnest(ARRAY[
    'usuarios', 'sessoes_refresh', 'sessoes_refresh_usados', 'verificacoes_email',
    'limites_requisicao', 'propriedades', 'animais', 'lotes', 'vacinas', 'vacinacoes',
    'despesas', 'receitas', 'animais_lotes', 'producoes_leiteiras', 'pesagens', 'desmamas'
    ]) AS tabelas(nome)
    WHERE to_regclass(format('public.%I', nome)) IS NOT NULL
    LIMIT 1;
  IF conflito IS NOT NULL THEN
    RAISE EXCEPTION 'A instalação exige um projeto sem tabelas do BoviTrack. Já existe public.%', conflito;
  END IF;
END $$;

CREATE TABLE public.propriedades (
  id SERIAL PRIMARY KEY,
  nome VARCHAR(100) NOT NULL,
  cidade VARCHAR(100) NOT NULL,
  estado CHAR(2) NOT NULL,
  area NUMERIC(10, 2) NOT NULL,
  usuario_id UUID NOT NULL DEFAULT auth.uid(),
  CONSTRAINT propriedades_usuario_id_fkey
    FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE RESTRICT
);

CREATE INDEX propriedades_usuario_id_idx
  ON public.propriedades (usuario_id);

CREATE TABLE public.animais (
  id SERIAL PRIMARY KEY,
  nome VARCHAR(100) NOT NULL,
  especie VARCHAR(50) NOT NULL,
  raca VARCHAR(50),
  sexo CHAR(1),
  peso NUMERIC(10, 2),
  propriedade_id INTEGER NOT NULL,
  numero_brinco VARCHAR(50),
  data_nascimento DATE,
  mae_id INTEGER REFERENCES public.animais(id) ON DELETE SET NULL,
  CONSTRAINT animais_propriedade_id_fkey
    FOREIGN KEY (propriedade_id) REFERENCES public.propriedades(id)
);

CREATE UNIQUE INDEX animais_propriedade_numero_brinco_uidx
  ON public.animais (propriedade_id, numero_brinco)
  WHERE numero_brinco IS NOT NULL;

CREATE TABLE public.lotes (
  id SERIAL PRIMARY KEY,
  nome VARCHAR(100) NOT NULL,
  descricao VARCHAR(255),
  propriedade_id INTEGER NOT NULL,
  CONSTRAINT lotes_propriedade_id_fkey
    FOREIGN KEY (propriedade_id) REFERENCES public.propriedades(id)
);

CREATE TABLE public.vacinas (
  id SERIAL PRIMARY KEY,
  nome VARCHAR(100) NOT NULL,
  fabricante VARCHAR(100),
  descricao VARCHAR(255),
  usuario_id UUID NOT NULL DEFAULT auth.uid(),
  CONSTRAINT vacinas_usuario_id_fkey
    FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE RESTRICT
);

CREATE INDEX vacinas_usuario_id_idx
  ON public.vacinas (usuario_id);

CREATE TABLE public.vacinacoes (
  id SERIAL PRIMARY KEY,
  animal_id INTEGER NOT NULL,
  vacina_id INTEGER NOT NULL,
  data_aplicacao DATE NOT NULL,
  proxima_dose DATE,
  observacao VARCHAR(255),
  CONSTRAINT vacinacoes_animal_id_fkey
    FOREIGN KEY (animal_id) REFERENCES public.animais(id),
  CONSTRAINT vacinacoes_vacina_id_fkey
    FOREIGN KEY (vacina_id) REFERENCES public.vacinas(id)
);

CREATE TABLE public.despesas (
  id SERIAL PRIMARY KEY,
  descricao VARCHAR(150) NOT NULL,
  categoria VARCHAR(100) NOT NULL,
  valor NUMERIC(10, 2) NOT NULL,
  data DATE NOT NULL,
  propriedade_id INTEGER NOT NULL,
  forma_pagamento VARCHAR(100),
  CONSTRAINT despesas_propriedade_id_fkey
    FOREIGN KEY (propriedade_id) REFERENCES public.propriedades(id)
);

CREATE TABLE public.receitas (
  id SERIAL PRIMARY KEY,
  descricao VARCHAR(150) NOT NULL,
  categoria VARCHAR(100) NOT NULL,
  valor NUMERIC(14, 2) NOT NULL,
  data DATE NOT NULL,
  propriedade_id INTEGER NOT NULL,
  forma_recebimento VARCHAR(100),
  observacao VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT receitas_propriedade_id_fkey
    FOREIGN KEY (propriedade_id) REFERENCES public.propriedades(id) ON DELETE CASCADE,
  CONSTRAINT receitas_valor_check CHECK (valor > 0)
);

CREATE INDEX receitas_propriedade_data_idx
  ON public.receitas (propriedade_id, data DESC, id DESC);
CREATE INDEX receitas_categoria_idx ON public.receitas (categoria);

CREATE TABLE public.animais_lotes (
  animal_id INTEGER NOT NULL,
  lote_id INTEGER NOT NULL,
  PRIMARY KEY (animal_id, lote_id),
  CONSTRAINT animais_lotes_animal_id_fkey
    FOREIGN KEY (animal_id) REFERENCES public.animais(id) ON DELETE CASCADE,
  CONSTRAINT animais_lotes_lote_id_fkey
    FOREIGN KEY (lote_id) REFERENCES public.lotes(id) ON DELETE CASCADE
);

CREATE TABLE public.producoes_leiteiras (
  id SERIAL PRIMARY KEY,
  animal_id INTEGER NOT NULL,
  data DATE NOT NULL,
  turno VARCHAR(20) NOT NULL,
  quantidade_litros NUMERIC(10, 2) NOT NULL,
  observacao VARCHAR(500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT producoes_leiteiras_animal_id_fkey
    FOREIGN KEY (animal_id)
    REFERENCES public.animais(id)
    ON DELETE CASCADE,

  CONSTRAINT producoes_leiteiras_turno_check
    CHECK (turno IN ('manha', 'tarde', 'noite', 'ordenha_unica')),

  CONSTRAINT producoes_leiteiras_quantidade_check
    CHECK (quantidade_litros > 0)
);

CREATE INDEX producoes_leiteiras_animal_data_idx
  ON public.producoes_leiteiras (animal_id, data DESC);

CREATE INDEX animais_mae_id_idx ON animais (mae_id);

CREATE TABLE pesagens (
  id SERIAL PRIMARY KEY,
  animal_id INTEGER NOT NULL,
  data_pesagem DATE NOT NULL,
  peso_kg NUMERIC(10, 2) NOT NULL,
  tipo_pesagem VARCHAR(20) NOT NULL,
  metodo VARCHAR(20),
  lote_id INTEGER,
  observacao VARCHAR(500),
  registrado_por UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pesagens_animal_id_fkey
    FOREIGN KEY (animal_id) REFERENCES animais(id) ON DELETE CASCADE,
  CONSTRAINT pesagens_lote_id_fkey
    FOREIGN KEY (lote_id) REFERENCES lotes(id) ON DELETE SET NULL,
  CONSTRAINT pesagens_registrado_por_fkey
    FOREIGN KEY (registrado_por) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT pesagens_peso_check CHECK (peso_kg > 0),
  CONSTRAINT pesagens_tipo_check CHECK (
    tipo_pesagem IN (
      'NASCIMENTO', 'ROTINA', 'PRE_DESMAMA', 'DESMAMA',
      'POS_DESMAMA', 'SOBREANO', 'OUTRA'
    )
  ),
  CONSTRAINT pesagens_metodo_check CHECK (
    metodo IS NULL OR metodo IN ('BALANCA', 'FITA', 'ESTIMATIVA', 'OUTRO')
  )
);

CREATE INDEX pesagens_animal_data_idx
  ON pesagens (animal_id, data_pesagem DESC, id DESC);
CREATE INDEX pesagens_lote_id_idx ON pesagens (lote_id);
CREATE INDEX pesagens_tipo_idx ON pesagens (tipo_pesagem);

CREATE TABLE desmamas (
  id SERIAL PRIMARY KEY,
  animal_id INTEGER NOT NULL,
  mae_id INTEGER,
  data_planejada DATE NOT NULL,
  data_inicio DATE,
  data_fim DATE,
  data_desmama DATE,
  tipo_desmama VARCHAR(24) NOT NULL,
  peso_desmama_id INTEGER UNIQUE,
  lote_destino_id INTEGER,
  status VARCHAR(20) NOT NULL DEFAULT 'PLANEJADA',
  suplementacao VARCHAR(500),
  observacao VARCHAR(1000),
  registrado_por UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT desmamas_animal_id_fkey
    FOREIGN KEY (animal_id) REFERENCES animais(id) ON DELETE CASCADE,
  CONSTRAINT desmamas_mae_id_fkey
    FOREIGN KEY (mae_id) REFERENCES animais(id) ON DELETE SET NULL,
  CONSTRAINT desmamas_peso_desmama_id_fkey
    FOREIGN KEY (peso_desmama_id) REFERENCES pesagens(id) ON DELETE SET NULL,
  CONSTRAINT desmamas_lote_destino_id_fkey
    FOREIGN KEY (lote_destino_id) REFERENCES lotes(id) ON DELETE SET NULL,
  CONSTRAINT desmamas_registrado_por_fkey
    FOREIGN KEY (registrado_por) REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT desmamas_status_check CHECK (
    status IN ('PLANEJADA', 'EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA')
  ),
  CONSTRAINT desmamas_tipo_check CHECK (
    tipo_desmama IN (
      'CONVENCIONAL', 'LADO_A_LADO', 'ABRUPTA', 'PRECOCE',
      'TEMPORARIA', 'CONTROLADA', 'OUTRA'
    )
  ),
  CONSTRAINT desmamas_periodo_check CHECK (
    data_fim IS NULL OR (data_inicio IS NOT NULL AND data_fim >= data_inicio)
  ),
  CONSTRAINT desmamas_conclusao_check CHECK (
    status <> 'CONCLUIDA'
    OR (tipo_desmama = 'TEMPORARIA' AND data_inicio IS NOT NULL AND data_fim IS NOT NULL)
    OR (tipo_desmama <> 'TEMPORARIA' AND data_desmama IS NOT NULL)
  )
);

CREATE INDEX desmamas_animal_data_idx
  ON desmamas (animal_id, data_planejada DESC, id DESC);
CREATE INDEX desmamas_status_data_idx
  ON desmamas (status, data_planejada);
CREATE INDEX desmamas_lote_destino_id_idx
  ON desmamas (lote_destino_id);
CREATE UNIQUE INDEX desmamas_definitiva_unica_idx
  ON desmamas (animal_id)
  WHERE tipo_desmama <> 'TEMPORARIA' AND status <> 'CANCELADA';

-- Regras de integridade herdadas do BoviTrack.
CREATE FUNCTION public.validar_parentesco_animais()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE mae_propriedade INTEGER; mae_sexo CHAR(1);
BEGIN
  IF NEW.mae_id IS NOT NULL THEN
    IF NEW.mae_id = NEW.id THEN
      RAISE EXCEPTION 'Um animal nao pode ser sua propria mae'
        USING ERRCODE = '23514', CONSTRAINT = 'animais_parentesco_consistente';
    END IF;
    -- O bloqueio impede que outra transacao altere o sexo/propriedade da mae
    -- enquanto esta referencia e criada ou alterada.
    SELECT propriedade_id, sexo INTO mae_propriedade, mae_sexo
      FROM public.animais WHERE id = NEW.mae_id FOR SHARE;
    IF mae_propriedade IS DISTINCT FROM NEW.propriedade_id
       OR mae_sexo IS DISTINCT FROM 'F' THEN
      RAISE EXCEPTION 'A mae deve ser uma femea da mesma propriedade'
        USING ERRCODE = '23514', CONSTRAINT = 'animais_parentesco_consistente';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.animais filho
     WHERE filho.mae_id = NEW.id
       AND (NEW.sexo IS DISTINCT FROM 'F'
            OR filho.propriedade_id IS DISTINCT FROM NEW.propriedade_id)
  ) OR EXISTS (
    SELECT 1 FROM public.desmamas de
      JOIN public.animais filho ON filho.id = de.animal_id
     WHERE de.mae_id = NEW.id
       AND (NEW.sexo IS DISTINCT FROM 'F'
            OR filho.propriedade_id IS DISTINCT FROM NEW.propriedade_id)
  ) THEN
    RAISE EXCEPTION 'A mae vinculada deve permanecer femea na propriedade dos filhos'
      USING ERRCODE = '23514', CONSTRAINT = 'animais_parentesco_consistente';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.animais_lotes al JOIN public.lotes l ON l.id = al.lote_id
      WHERE al.animal_id = NEW.id AND l.propriedade_id <> NEW.propriedade_id
  ) OR EXISTS (
    SELECT 1 FROM public.vacinacoes vc JOIN public.vacinas v ON v.id = vc.vacina_id
      JOIN public.propriedades p ON p.id = NEW.propriedade_id
      WHERE vc.animal_id = NEW.id AND v.usuario_id <> p.usuario_id
  ) OR EXISTS (
    SELECT 1 FROM public.pesagens pe JOIN public.lotes l ON l.id = pe.lote_id
     WHERE pe.animal_id = NEW.id AND l.propriedade_id <> NEW.propriedade_id
  ) OR EXISTS (
    SELECT 1 FROM public.desmamas de
      LEFT JOIN public.animais m ON m.id = de.mae_id
      LEFT JOIN public.lotes l ON l.id = de.lote_destino_id
     WHERE de.animal_id = NEW.id
       AND (m.propriedade_id <> NEW.propriedade_id
            OR l.propriedade_id <> NEW.propriedade_id)
  ) THEN
    RAISE EXCEPTION 'O animal possui historico de manejo incompativel com a nova propriedade'
      USING ERRCODE = '23514', CONSTRAINT = 'animais_parentesco_consistente';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER animais_parentesco_consistente_trg
BEFORE INSERT OR UPDATE OF mae_id, propriedade_id, sexo ON public.animais
FOR EACH ROW EXECUTE FUNCTION public.validar_parentesco_animais();

-- A criacao/edicao da desmama deve bloquear a mae pelo mesmo motivo.
CREATE FUNCTION public.validar_referencias_desmama()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE propriedade_animal INTEGER; propriedade_lote INTEGER;
        animal_pesagem INTEGER; mae_propriedade INTEGER; mae_sexo CHAR(1);
BEGIN
  SELECT propriedade_id INTO propriedade_animal
    FROM public.animais WHERE id = NEW.animal_id FOR SHARE;
  -- Durante DELETE de mae e filho no mesmo comando, ON DELETE SET NULL pode
  -- atualizar esta desmama antes de ON DELETE CASCADE remove-la. O animal ja
  -- nao existe nesse instante. A FK animal_id continua rejeitando INSERT ou
  -- UPDATE normais que apontem para um animal inexistente.
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF NEW.mae_id IS NOT NULL THEN
    SELECT propriedade_id, sexo INTO mae_propriedade, mae_sexo
      FROM public.animais WHERE id = NEW.mae_id FOR SHARE;
    IF NEW.mae_id = NEW.animal_id
       OR mae_propriedade IS DISTINCT FROM propriedade_animal
       OR mae_sexo IS DISTINCT FROM 'F' THEN
      RAISE EXCEPTION 'A mae da desmama deve ser uma femea da mesma propriedade'
        USING ERRCODE = '23514', CONSTRAINT = 'desmamas_referencias_consistentes';
    END IF;
  END IF;
  IF NEW.lote_destino_id IS NOT NULL THEN
    SELECT propriedade_id INTO propriedade_lote
      FROM public.lotes WHERE id = NEW.lote_destino_id FOR SHARE;
    IF propriedade_lote IS DISTINCT FROM propriedade_animal THEN
      RAISE EXCEPTION 'O lote de destino deve pertencer a propriedade do animal'
        USING ERRCODE = '23514', CONSTRAINT = 'desmamas_referencias_consistentes';
    END IF;
  END IF;
  IF NEW.peso_desmama_id IS NOT NULL THEN
    SELECT animal_id INTO animal_pesagem
      FROM public.pesagens WHERE id = NEW.peso_desmama_id;
    IF animal_pesagem IS DISTINCT FROM NEW.animal_id THEN
      RAISE EXCEPTION 'A pesagem de desmama deve pertencer ao mesmo animal'
        USING ERRCODE = '23514', CONSTRAINT = 'desmamas_referencias_consistentes';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.validar_referencias_pesagem()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE propriedade_animal integer; propriedade_lote integer;
BEGIN
  IF NEW.lote_id IS NULL THEN RETURN NEW; END IF;
  SELECT propriedade_id INTO propriedade_animal FROM public.animais WHERE id = NEW.animal_id FOR SHARE;
  SELECT propriedade_id INTO propriedade_lote FROM public.lotes WHERE id = NEW.lote_id FOR SHARE;
  IF propriedade_animal IS NULL OR propriedade_lote IS DISTINCT FROM propriedade_animal THEN
    RAISE EXCEPTION 'O lote da pesagem deve pertencer a propriedade do animal'
      USING ERRCODE = '23514', CONSTRAINT = 'pesagens_referencias_consistentes';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.validar_movimentacao_lote()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT FROM public.animais_lotes al JOIN public.animais a ON a.id = al.animal_id
      WHERE al.lote_id = NEW.id AND a.propriedade_id <> NEW.propriedade_id
  ) OR EXISTS (
    SELECT FROM public.pesagens s JOIN public.animais a ON a.id = s.animal_id
      WHERE s.lote_id = NEW.id AND a.propriedade_id <> NEW.propriedade_id
  ) OR EXISTS (
    SELECT FROM public.desmamas d JOIN public.animais a ON a.id = d.animal_id
      WHERE d.lote_destino_id = NEW.id AND a.propriedade_id <> NEW.propriedade_id
  ) THEN
    RAISE EXCEPTION 'O lote possui historico incompativel com a nova propriedade'
      USING ERRCODE = '23514', CONSTRAINT = 'lotes_movimentacao_consistente';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.validar_vinculo_animal_lote() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE propriedade_animal integer; propriedade_lote integer;
BEGIN
  SELECT propriedade_id INTO propriedade_animal FROM public.animais WHERE id = NEW.animal_id FOR SHARE;
  SELECT propriedade_id INTO propriedade_lote FROM public.lotes WHERE id = NEW.lote_id FOR SHARE;
  IF propriedade_animal IS NULL OR propriedade_lote IS DISTINCT FROM propriedade_animal THEN
    RAISE EXCEPTION 'Vinculo animal e lote incompativel'
      USING ERRCODE = '23514', CONSTRAINT = 'animais_lotes_propriedade_consistente';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.validar_vinculo_vacinacao() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE dono_animal uuid; dono_vacina uuid;
BEGIN
  SELECT p.usuario_id INTO dono_animal FROM public.animais a
    JOIN public.propriedades p ON p.id = a.propriedade_id WHERE a.id = NEW.animal_id FOR SHARE OF a;
  SELECT usuario_id INTO dono_vacina FROM public.vacinas WHERE id = NEW.vacina_id;
  IF dono_animal IS NULL OR dono_vacina IS DISTINCT FROM dono_animal THEN
    RAISE EXCEPTION 'Vinculo animal e vacina incompativel'
      USING ERRCODE = '23514', CONSTRAINT = 'vacinacoes_proprietario_consistente';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.validar_vinculo_animal_lote(), public.validar_vinculo_vacinacao() FROM PUBLIC;
CREATE TRIGGER animais_lotes_propriedade_consistente_trg
  BEFORE INSERT OR UPDATE OF animal_id,lote_id ON public.animais_lotes
  FOR EACH ROW EXECUTE FUNCTION public.validar_vinculo_animal_lote();
CREATE TRIGGER vacinacoes_proprietario_consistente_trg
  BEFORE INSERT OR UPDATE OF animal_id,vacina_id ON public.vacinacoes
  FOR EACH ROW EXECUTE FUNCTION public.validar_vinculo_vacinacao();

-- Indices para filtros por dono/propriedade, historicos e exclusao de FKs.
CREATE INDEX animais_propriedade_id_idx ON public.animais (propriedade_id);
CREATE INDEX lotes_propriedade_id_idx ON public.lotes (propriedade_id);
CREATE INDEX despesas_propriedade_data_idx ON public.despesas (propriedade_id, data DESC, id DESC);
CREATE INDEX vacinacoes_animal_data_idx ON public.vacinacoes (animal_id, data_aplicacao DESC, id DESC);
CREATE INDEX vacinacoes_vacina_id_idx ON public.vacinacoes (vacina_id);
CREATE INDEX animais_lotes_lote_id_idx ON public.animais_lotes (lote_id);
CREATE INDEX desmamas_mae_id_idx ON public.desmamas (mae_id);

CREATE TRIGGER pesagens_referencias_consistentes_trg
BEFORE INSERT OR UPDATE OF animal_id, lote_id ON public.pesagens
FOR EACH ROW EXECUTE FUNCTION public.validar_referencias_pesagem();

CREATE TRIGGER desmamas_referencias_consistentes_trg
BEFORE INSERT OR UPDATE OF animal_id, mae_id, lote_destino_id, peso_desmama_id ON public.desmamas
FOR EACH ROW EXECUTE FUNCTION public.validar_referencias_desmama();

CREATE TRIGGER lotes_movimentacao_consistente_trg
BEFORE UPDATE OF propriedade_id ON public.lotes
FOR EACH ROW EXECUTE FUNCTION public.validar_movimentacao_lote();

-- As FKs abaixo também são consultadas na remoção de um usuário do Auth.
CREATE INDEX pesagens_registrado_por_idx ON public.pesagens (registrado_por);
CREATE INDEX desmamas_registrado_por_idx ON public.desmamas (registrado_por);

-- RLS por UUID validado pelo Supabase. A administração global e exclusões
-- protegidas ficam reservadas ao futuro fluxo administrativo do backend.
DO $$
DECLARE
  item record;
  leitura text;
  escrita text;
  criacao text;
  colunas_editaveis text;
  sequencia text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('propriedades',
      'usuario_id = (SELECT auth.uid())',
      'usuario_id = (SELECT auth.uid())',
      'usuario_id = (SELECT auth.uid())', true),
    ('vacinas',
      'usuario_id = (SELECT auth.uid())',
      'usuario_id = (SELECT auth.uid())',
      'usuario_id = (SELECT auth.uid())', true),
    ('animais','EXISTS (SELECT FROM public.propriedades p WHERE p.id = animais.propriedade_id)',NULL,NULL,true),
    ('lotes','EXISTS (SELECT FROM public.propriedades p WHERE p.id = lotes.propriedade_id)',NULL,NULL,true),
    ('despesas','EXISTS (SELECT FROM public.propriedades p WHERE p.id = despesas.propriedade_id)',NULL,NULL,true),
    ('receitas','EXISTS (SELECT FROM public.propriedades p WHERE p.id = receitas.propriedade_id)',NULL,NULL,true),
    ('producoes_leiteiras','EXISTS (SELECT FROM public.animais a WHERE a.id = producoes_leiteiras.animal_id)',NULL,NULL,true),
    ('animais_lotes',
      'EXISTS (SELECT FROM public.animais a CROSS JOIN public.lotes l WHERE a.id = animais_lotes.animal_id AND l.id = animais_lotes.lote_id)',
      'EXISTS (SELECT FROM public.animais a JOIN public.lotes l USING (propriedade_id) WHERE a.id = animais_lotes.animal_id AND l.id = animais_lotes.lote_id)',
      NULL,false),
    ('vacinacoes',
      'EXISTS (SELECT FROM public.animais a CROSS JOIN public.vacinas v WHERE a.id = vacinacoes.animal_id AND v.id = vacinacoes.vacina_id)',
      'EXISTS (SELECT FROM public.animais a JOIN public.propriedades p ON p.id = a.propriedade_id JOIN public.vacinas v USING (usuario_id) WHERE a.id = vacinacoes.animal_id AND v.id = vacinacoes.vacina_id)',
      NULL,true),
    ('pesagens',
      'EXISTS (SELECT FROM public.animais a WHERE a.id = pesagens.animal_id)',
      'EXISTS (SELECT FROM public.animais a WHERE a.id = pesagens.animal_id AND (pesagens.lote_id IS NULL OR EXISTS (SELECT FROM public.lotes l WHERE l.id = pesagens.lote_id AND l.propriedade_id = a.propriedade_id)))',
      NULL,true),
    ('desmamas',
      'EXISTS (SELECT FROM public.animais a WHERE a.id = desmamas.animal_id)',
      'EXISTS (SELECT FROM public.animais a WHERE a.id = desmamas.animal_id
         AND (desmamas.mae_id IS NULL OR EXISTS (SELECT FROM public.animais m WHERE m.id = desmamas.mae_id AND m.id <> a.id AND m.sexo = ''F'' AND m.propriedade_id = a.propriedade_id))
         AND (desmamas.lote_destino_id IS NULL OR EXISTS (SELECT FROM public.lotes l WHERE l.id = desmamas.lote_destino_id AND l.propriedade_id = a.propriedade_id))
         AND (desmamas.peso_desmama_id IS NULL OR EXISTS (SELECT FROM public.pesagens s WHERE s.id = desmamas.peso_desmama_id AND s.animal_id = a.id)))',
      NULL,true)
  ) AS regras(tabela, ler, escrever, inserir, atualizar)
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', item.tabela);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', item.tabela);
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO authenticated', item.tabela);
    IF item.tabela <> 'animais_lotes' THEN
      sequencia := pg_get_serial_sequence(format('public.%I', item.tabela), 'id');
      EXECUTE format('REVOKE ALL ON SEQUENCE %s FROM PUBLIC, anon, authenticated', sequencia);
      EXECUTE format('GRANT USAGE ON SEQUENCE %s TO authenticated', sequencia);
    END IF;

    -- Usuários anônimos do Supabase Auth também recebem a role authenticated.
    EXECUTE format('CREATE POLICY rls_exigir_conta ON public.%I AS RESTRICTIVE TO authenticated
        USING ((SELECT auth.uid()) IS NOT NULL AND NOT coalesce((SELECT auth.jwt()) ->> ''is_anonymous'' = ''true'', false))',
      item.tabela);

    leitura := item.ler;
    escrita := coalesce(item.escrever, leitura);
    criacao := coalesce(item.inserir, escrita);
    IF item.tabela IN ('pesagens','desmamas') THEN
      criacao := format('(%s) AND registrado_por = (SELECT auth.uid())', criacao);
    END IF;
    EXECUTE format('CREATE POLICY rls_select ON public.%I FOR SELECT TO authenticated USING (%s)', item.tabela, leitura);
    EXECUTE format('CREATE POLICY rls_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)', item.tabela, criacao);
    IF item.atualizar THEN
      SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
        INTO colunas_editaveis
        FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = item.tabela
         AND column_name NOT IN ('id', 'usuario_id', 'registrado_por', 'created_at');
      EXECUTE format('GRANT UPDATE (%s) ON public.%I TO authenticated', colunas_editaveis, item.tabela);
      EXECUTE format('CREATE POLICY rls_update ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', item.tabela, leitura, escrita);
    END IF;
    IF item.tabela NOT IN ('desmamas','propriedades') THEN
      EXECUTE format('GRANT DELETE ON public.%I TO authenticated', item.tabela);
      EXECUTE format('CREATE POLICY rls_delete ON public.%I FOR DELETE TO authenticated USING (%s)', item.tabela, leitura);
    END IF;
  END LOOP;
END $$;

COMMIT;
