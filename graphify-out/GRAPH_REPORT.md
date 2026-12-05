# Graph Report - carregamento-bovitrack  (2026-12-05)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 1979 nodes · 3557 edges · 188 communities (121 shown, 49 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 154 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `68738d85`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- PreferencesProvider.jsx
- app.js
- test-supabase-isolated.cjs
- scripts
- desmamasRoutes.js
- devDependencies
- BoviTrack HTML entry
- ControleLeiteiro
- registrarErro
- security-hardening.js
- App.jsx
- api.js
- lotesRoutes.js
- backend-regressions.js
- stage3-helpers.cjs
- Desmamas.jsx
- backup-production-readonly.cjs
- validacoes.js
- icons.test.js
- recriar-bovitrack-auth.sql
- backend-regressions-integration.js
- email-verification.js
- Lotes
- test-stage3-guards.cjs
- What You Must Do When Invoked
- impactoExclusao.js
- calf-management.js
- usuariosRoutes.js
- graphify reference: extra exports and benchmark
- migrate-auth.js
- DashboardConteudo.jsx
- Animais
- Lucros
- Usuarios
- services/verificacaoEmail.js
- email-feature-flag.js
- Button.jsx
- Despesas
- contextoRls.js
- ControlePesagens.jsx
- release-production.cjs
- Vacinas
- check-database.js
- BoviTrack
- migrate-to-supabase.js
- migrate-users.js
- migrate-expenses.js
- obterPoolAutenticacao
- dependencies
- prepare-supabase-homologacao.cjs
- Configuracoes.jsx
- verificacaoEmailRoutes.js
- 008_criar_pesagens_desmamas.sql
- dependencies
- criarConfiguracaoPorUrl
- prepare-release-sources.cjs
- 015_rls_autenticacao.sql
- rehearse-production-snapshot.cjs
- vercel.json
- check-supabase-homologacao.cjs
- usuariosController.js
- receitas.js
- 014_rls_contexto.sql
- config.js
- propriedadesRoutes.js
- rls-isolamento.js
- graphify reference: query, path, explain
- graphify reference: add a URL and watch a folder
- graphify reference: commit hook and native CLAUDE.md integration
- graphify reference: incremental update and cluster-only
- graphify reference: GitHub clone and cross-repo merge
- graphify reference: transcribe video and audio
- BoviTrack
- extraction-spec.md
- Q: Como adicionar o proprietário das propriedades somente para administradores no BoviTrack?
- tests/clima.js
- formatarDataSemFuso
- Revisão de segurança e privacidade — 04/12/2026
- Q: Quais componentes e estilos causam overflow e sobreposição no Dashboard do BoviTrack?
- csrf.js
- transicoes.spec.js
- authRoutes.js
- MinhaConta
- config/email.js
- Q: Onde estão os campos de senha de Login, Cadastro e usuários?
- test-isolated.cjs
- conectar-api-auth.sql
- maintenance/backend/package.json
- backend/package.json
- migrate-animal-lots.js
- test-release-maintenance.cjs
- atualizar-graphify.cjs
- bovitrack.spec.js
- sessoes.js
- backend/vercel.json
- playwright.config.js
- scripts
- Administração de contas — correção local
- migrate-milk-production.js
- email-optional.spec.js
- migrate-refresh-sessions.js
- test-isolation.cjs
- ui-interactions.spec.js
- navigation-images.spec.js
- icon-search.spec.js
- Propriedades
- final-flows.spec.js
- frontend/package.json
- 001_schema_bovitrack.sql
- pool.js
- migrate-animals.js
- migrate-calf-management.js
- 016_rls_verificacao_email.sql
- Lucros.jsx
- @playwright/test
- @types/react-dom
- globals
- migrate-integrity.js
- public.validar_parentesco_animais
- receitasRoutes.js
- 009_seguranca_sessoes_rate_limit.sql
- 013_verificacao_email.sql
- 020_estrutura_email_sem_revogar_sessoes.sql
- animais_lotes
- producoes_leiteiras
- public.sessoes_refresh
- public.producoes_leiteiras
- FichaAnimal
- propriedades
- vacinas
- animais
- public.animais
- public.animais_lotes
- public.desmamas
- public.despesas
- public.limites_requisicao
- public.lotes
- public.pesagens
- public.producoes_leiteiras
- public.propriedades
- public.receitas
- public.sessoes_refresh
- public.sessoes_refresh_usados
- public.usuarios
- public.vacinacoes
- public.vacinas
- public.verificacoes_email
- public.animais
- public.animais_lotes
- public.desmamas
- public.despesas
- public.limites_requisicao
- public.lotes
- public.pesagens
- public.producoes_leiteiras
- public.propriedades
- public.receitas
- public.sessoes_refresh
- public.sessoes_refresh_usados
- public.usuarios
- public.vacinacoes
- public.vacinas
- despesas
- Vacinacoes
- ListaAnimais
- registrarEvento
- digest
- producoesLeiteirasRoutes.js
- reachable
- Favicon BoviTrack — cabeça bovina

## God Nodes (most connected - your core abstractions)
1. `Button()` - 38 edges
2. `registrarErro()` - 33 edges
3. `scripts` - 32 edges
4. `formatarDataSemFuso()` - 28 edges
5. `useFocoFormulario()` - 26 edges
6. `criarConfiguracaoPorUrl()` - 25 edges
7. `api` - 25 edges
8. `main()` - 24 edges
9. `useAuth()` - 23 edges
10. `converterId()` - 23 edges

## Surprising Connections (you probably didn't know these)
- `main()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/configure-production-vercel.cjs → backend/database/config.js
- `source()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/production-admin-source.cjs → backend/database/config.js
- `main()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/release-production.cjs → backend/database/config.js
- `inspecionar()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/check-supabase-homologacao.cjs → backend/database/config.js
- `configuracaoAdmin()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/prepare-supabase-homologacao.cjs → backend/database/config.js

## Import Cycles
- None detected.

## Communities (188 total, 49 thin omitted)

### Community 0 - "PreferencesProvider.jsx"
Cohesion: 0.06
Nodes (37): App(), AuthContext, AuthProvider(), logout(), reautenticar(), chaveSessaoSupabase, supabase, obterElementosFocaveis() (+29 more)

### Community 1 - "app.js"
Cohesion: 0.07
Nodes (27): animaisRoutes, { autenticar }, climaRoutes, { contextoRequisicao }, cors, { criarConfiguracaoCors }, dashboardRoutes, desmamasRoutes (+19 more)

### Community 2 - "test-supabase-isolated.cjs"
Cohesion: 0.11
Nodes (27): adminUrl, assert, backend, base64(), { chromium, expect }, { Client }, { createServer }, criarConta() (+19 more)

### Community 3 - "scripts"
Cohesion: 0.06
Nodes (32): scripts, db:check, db:check:deletions, db:check:security, migrate:animal-lots, migrate:animals, migrate:auth, migrate:bezerros (+24 more)

### Community 4 - "desmamasRoutes.js"
Cohesion: 0.09
Nodes (24): {
  buscarAnimalPermitido,
  buscarLoteCompativel,
  buscarMaeCompativel,
}, {
  converterId,
  normalizarDataCalendario,
  normalizarDesmama,
  normalizarPaginacao,
  responderPagina,
  validarCamposPermitidos,
  normalizarTextoOpcional,
  normalizarNumeroFinito,
  idOpcionalInformado,
}, express, { registrarErro }, { rotaComBanco }, router, { sincronizarPesoAtual }, { validarParametroId } (+16 more)

### Community 5 - "devDependencies"
Cohesion: 0.12
Nodes (17): @babel/parser, eslint, @eslint/js, eslint-plugin-react-hooks, eslint-plugin-react-refresh, devDependencies, @babel/parser, eslint (+9 more)

### Community 6 - "BoviTrack HTML entry"
Cohesion: 0.50
Nodes (4): Gestão pecuária de animais, lotes, vacinações e despesas, BoviTrack HTML entry, Ponto de montagem React root, Inicialização antecipada de tema

### Community 7 - "ControleLeiteiro"
Cohesion: 0.25
Nodes (12): ControleLeiteiro(), abrirNovoRegistro(), aplicarIntervalo(), aplicarPeriodo(), atualizarControleLeiteiro(), carregarHistorico(), carregarResumo(), excluirProducao() (+4 more)

### Community 8 - "registrarErro"
Cohesion: 0.17
Nodes (12): MENSAGENS, reenviarCodigo(), { registrarErro }, { validarCamposPermitidos }, verificacao, { VERIFICACAO_EMAIL: config }, verificarCodigo(), express (+4 more)

### Community 9 - "security-hardening.js"
Cohesion: 0.11
Nodes (16): { app }, assert, { consumirLimite }, {
  converterId,
  normalizarDataCalendario,
  normalizarPaginacao,
  validarCamposPermitidos,
}, { criarConfiguracaoPorUrl }, {
  encerrarTodasSessoes,
  lerRefreshToken,
  renovarSessaoRefresh,
  verificarTokenAcesso,
}, { exigirAutenticacaoRecente }, fs (+8 more)

### Community 10 - "App.jsx"
Cohesion: 0.08
Nodes (26): Animais, Cadastro, Despesas, FichaAnimal, Login, Lotes, MinhaConta, Producao (+18 more)

### Community 11 - "api.js"
Cohesion: 0.23
Nodes (17): IlustracaoModulo(), imagens, ColecaoRegistros(), FormularioCadastro(), VoltarInicio(), direcionarFormulario(), useFocoFormulario(), useMensagem() (+9 more)

### Community 12 - "lotesRoutes.js"
Cohesion: 0.10
Nodes (19): { converterId }, validarParametroId(), { consultarClima }, express, router, { validarParametroId }, { converterId, normalizarPaginacao, responderPagina, validarCamposPermitidos, normalizarTextoObrigatorio, normalizarTextoOpcional }, express (+11 more)

### Community 13 - "backend-regressions.js"
Cohesion: 0.17
Nodes (15): alterarAtivoUsuario(), bcrypt, criarErroValidacao(), criarUsuarioComum(), { excluirUsuarioComDados }, { obterPoolAutenticacao }, { validarCamposPermitidos }, validarSenha() (+7 more)

### Community 14 - "stage3-helpers.cjs"
Cohesion: 0.09
Nodes (34): main(), assert, { carregar, configuracaoAdmin, confirmarDestino }, { Client }, crypto, fs, main(), { output, pgBin, ident, createLocalDatabase, writeLocal, fingerprint, securitySnapshot, postgresEnv } (+26 more)

### Community 15 - "Desmamas.jsx"
Cohesion: 0.11
Nodes (11): Desmamas, Pesagens, RegistroFichaNotice(), Desmamas(), ROTULOS_STATUS, ROTULOS_TIPO, STATUS, TIPOS (+3 more)

### Community 16 - "backup-production-readonly.cjs"
Cohesion: 0.06
Nodes (39): assert, { Client }, crypto, {
  dpapi,
  privateDirectory,
  savePrivate,
}, fs, output, path, {
  pgBin,
  postgresEnv,
  fingerprint,
  securitySnapshot,
  ident,
  root,
} (+31 more)

### Community 17 - "validacoes.js"
Cohesion: 0.09
Nodes (47): prepararVerificacao(), {
  converterId,
  idOpcionalInformado,
  normalizarDataNascimento,
  normalizarNumeroBrinco,
  normalizarPaginacao,
  responderPagina,
  validarCamposPermitidos,
  normalizarTextoObrigatorio,
  normalizarTextoOpcional,
  normalizarNumeroFinito,
}, express, normalizarDadosAnimal(), { registrarErro }, { rotaComBanco }, router, { validarParametroId } (+39 more)

### Community 18 - "icons.test.js"
Cohesion: 0.18
Nodes (7): check(), exactPath(), names, registry, root, sourceFiles, sourceRoot

### Community 19 - "recriar-bovitrack-auth.sql"
Cohesion: 0.12
Nodes (27): auth, animais_lotes_propriedade_consistente_trg, desmamas, desmamas_referencias_consistentes_trg, lotes_movimentacao_consistente_trg, pesagens, pesagens_referencias_consistentes_trg, public.animais (+19 more)

### Community 20 - "backend-regressions-integration.js"
Cohesion: 0.17
Nodes (19): encerrarSessaoRefresh(), hashToken(), renovarSessaoRefresh(), { app }, assert, bcrypt, configuracaoUrl, confirmar() (+11 more)

### Community 21 - "email-verification.js"
Cohesion: 0.10
Nodes (15): templateVerificacaoEmail(), allowResend(), { app }, assert, { criarSessaoRefresh, criarTokenAcesso, hashToken }, crypto, emailService, jwt (+7 more)

### Community 22 - "Lotes"
Cohesion: 0.31
Nodes (8): Lotes(), adicionarAnimalAoLote(), carregarAnimaisDoLote(), gerenciarAnimais(), limparFormulario(), recarregarLotes(), removerAnimalDoLote(), salvarLote()

### Community 23 - "test-stage3-guards.cjs"
Cohesion: 0.07
Nodes (37): app, assert, crypto, fs, main(), {output,createLocalDatabase,writeLocal,attestLocal}, path, assert (+29 more)

### Community 24 - "What You Must Do When Invoked"
Cohesion: 0.08
Nodes (24): For /graphify add and --watch, For /graphify query, For the commit hook and native CLAUDE.md integration, For --update and --cluster-only, /graphify, Honesty Rules, Interpreter guard for subcommands, Part A - Structural extraction for code files (+16 more)

### Community 25 - "impactoExclusao.js"
Cohesion: 0.20
Nodes (21): executar(), {
  obterImpactoExclusaoPropriedade,
  obterImpactoExclusaoUsuario,
}, pool, VERIFICACOES_ORFAOS, adicionarSemDuplicar(), agregarGrupos(), buscarPropriedadeAutorizada(), consultarRegistrosDaPropriedade() (+13 more)

### Community 26 - "calf-management.js"
Cohesion: 0.32
Nodes (9): calcularGMD(), calcularIdadeEmDias(), calcularP205(), dataUtc(), montarResumoPesagens(), ordenarPesagens(), assert, {
  calcularGMD,
  calcularIdadeEmDias,
  calcularP205,
  montarResumoPesagens,
} (+1 more)

### Community 27 - "usuariosRoutes.js"
Cohesion: 0.10
Nodes (26): autenticar(), exigirAutenticacaoRecente(), obterDadosSessao(), { registrarErro }, somenteAdmin(), { UUID, obterSupabaseAuth, serializarConta }, conferirSessao(), { excluirUsuarioComDados, obterImpactoExclusaoUsuario } (+18 more)

### Community 28 - "graphify reference: extra exports and benchmark"
Cohesion: 0.22
Nodes (8): graphify reference: extra exports and benchmark, Step 6b - Wiki (only if --wiki flag), Step 7 - Neo4j export (only if --neo4j or --neo4j-push flag), Step 7a - FalkorDB export (only if --falkordb or --falkordb-push flag), Step 7b - SVG export (only if --svg flag), Step 7c - GraphML export (only if --graphml flag), Step 7d - MCP server (only if --mcp flag), Step 8 - Token reduction benchmark (only if total_words > 5000)

### Community 29 - "migrate-auth.js"
Cohesion: 0.25
Nodes (8): bcrypt, email, executar(), fs, lerMigracao(), nome, path, pool

### Community 30 - "DashboardConteudo.jsx"
Cohesion: 0.17
Nodes (11): Dashboard, ClimaDashboard(), ClimaPropriedade(), DashboardConteudo(), moeda(), Distribuicao(), Dashboard(), resumoInicial (+3 more)

### Community 31 - "Animais"
Cohesion: 0.38
Nodes (5): Animais(), limparFormulario(), recarregarAnimais(), salvarAnimal(), obterDataAtualLocal()

### Community 32 - "Lucros"
Cohesion: 0.29
Nodes (3): Lucros(), limparFormulario(), salvarReceita()

### Community 33 - "Usuarios"
Cohesion: 0.24
Nodes (9): Usuarios(), abrirExclusaoUsuario(), alterarSituacao(), excluirUsuario(), fecharFormulario(), recarregarUsuarios(), retomarOperacao(), salvarUsuario() (+1 more)

### Community 34 - "services/verificacaoEmail.js"
Cohesion: 0.13
Nodes (21): obterConfiguracaoEmail(), validacaoEmail, { assinarContexto, transacao }, { consumirLimite }, criarTicket(), criarVerificacaoEmailService(), solicitarCodigo(), verificarCodigo() (+13 more)

### Community 35 - "email-feature-flag.js"
Cohesion: 0.12
Nodes (20): transacao(), assert, pool, testarRollbackDaPropriedade(), { transacao }, { app }, assert, check() (+12 more)

### Community 36 - "Button.jsx"
Cohesion: 0.22
Nodes (11): colunas, colunas, colunas, Button(), IconButton(), Card(), Carregamento(), EstadoVazio() (+3 more)

### Community 37 - "Despesas"
Cohesion: 0.38
Nodes (5): Despesas(), limparFormulario(), recarregarDespesas(), salvarDespesa(), formatarDataSemFuso()

### Community 38 - "contextoRls.js"
Cohesion: 0.19
Nodes (16): climaService, { comAtor, comAtorSupabase, identidadeDaRequisicao }, criarConsultarClima(), { ErroClima }, { registrarErro }, assinarContexto(), comAtor(), comAtorSupabase() (+8 more)

### Community 39 - "ControlePesagens.jsx"
Cohesion: 0.10
Nodes (18): ConfirmacaoExclusao(), descreverRegistro(), detalhesResumo(), formatarData(), ResumoImpactoExclusao(), ROTULOS_RESUMO, ControlePesagens(), carregar() (+10 more)

### Community 40 - "release-production.cjs"
Cohesion: 0.09
Nodes (30): assert, { Client }, cliPath(), { criarConfiguracaoPorUrl }, fs, {
  loadReleaseEnv,
  validateConfig,
  assertReleaseCheckout,
}, main(), path (+22 more)

### Community 41 - "Vacinas"
Cohesion: 0.47
Nodes (4): Vacinas(), limparFormulario(), recarregarVacinas(), salvarVacina()

### Community 42 - "check-database.js"
Cohesion: 0.40
Nodes (5): executar(), pool, TABELAS, TABELAS_COM_SEQUENCE, verificar()

### Community 43 - "BoviTrack"
Cohesion: 0.15
Nodes (12): Banco de dados legado e RLS, Banco novo de desenvolvimento, BoviTrack, Conectar a API ao schema Supabase Auth, Configuração, Dados existentes e diagnósticos, Estrutura e arquitetura, Instalação e execução local (+4 more)

### Community 44 - "migrate-to-supabase.js"
Cohesion: 0.15
Nodes (22): ambientePg(), assinaturaColuna(), { Client }, colunasDaTabela(), configuracaoDestino(), copiarTabela(), corrigirSequences(), criarBackup() (+14 more)

### Community 45 - "migrate-users.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 46 - "migrate-expenses.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 47 - "obterPoolAutenticacao"
Cohesion: 0.21
Nodes (10): { criarConfiguracaoBanco }, obterPoolAutenticacao(), { Pool }, { registrarErro }, assert, dominio, { obterPoolAutenticacao }, tabelas (+2 more)

### Community 48 - "dependencies"
Cohesion: 0.11
Nodes (19): dependencies, bcryptjs, cors, dotenv, express, helmet, jsonwebtoken, pg (+11 more)

### Community 49 - "prepare-supabase-homologacao.cjs"
Cohesion: 0.07
Nodes (45): inspecionar(), main(), validarAllowlist(), validarUrl(), assert, carregar(), { Client }, configuracaoAdmin() (+37 more)

### Community 50 - "Configuracoes.jsx"
Cohesion: 0.12
Nodes (9): Configuracoes, AppErrorBoundary, AppSidebar(), itens, aliases, caminhos, Icone(), IconeConfiguracoes() (+1 more)

### Community 51 - "verificacaoEmailRoutes.js"
Cohesion: 0.13
Nodes (15): conferirPoliticaEmail(), { obterPoolAutenticacao }, politicaEmail(), { verificacaoEmailObrigatoria }, controller, envioIp, express, { limitarRequisicoes } (+7 more)

### Community 52 - "008_criar_pesagens_desmamas.sql"
Cohesion: 0.23
Nodes (15): usuarios, propriedades, vacinas, desmamas, desmamas_referencias_consistentes_trg, lotes_movimentacao_consistente_trg, pesagens, pesagens_referencias_consistentes_trg (+7 more)

### Community 53 - "dependencies"
Cohesion: 0.18
Nodes (11): axios, dependencies, axios, react, react-dom, react-router-dom, @supabase/supabase-js, @supabase/supabase-js (+3 more)

### Community 54 - "criarConfiguracaoPorUrl"
Cohesion: 0.12
Nodes (16): criarConfiguracaoPorUrl(), { Client }, { criarConfiguracaoPorUrl }, executar(), fs, path, { Client }, { criarConfiguracaoPorUrl } (+8 more)

### Community 55 - "prepare-release-sources.cjs"
Cohesion: 0.14
Nodes (12): archive, assert, crypto, directory, extracted, fs, manifest, path (+4 more)

### Community 56 - "015_rls_autenticacao.sql"
Cohesion: 0.14
Nodes (9): bovitrack_seg.consumir_limite(), bovitrack_seg.contar_sessoes(), bovitrack_seg.credencial_login(), bovitrack_seg.rodar_refresh(), public.sessoes_refresh, public.sessoes_refresh_usados, public.usuarios, usuarios_email_alterado (+1 more)

### Community 57 - "rehearse-production-snapshot.cjs"
Cohesion: 0.15
Nodes (12): assert, bcrypt, { Client, Pool }, crypto, fs, hex(), {
  optionalEmailFiles,
  applyMigration,
}, output (+4 more)

### Community 58 - "vercel.json"
Cohesion: 0.50
Nodes (3): headers, rewrites, $schema

### Community 59 - "check-supabase-homologacao.cjs"
Cohesion: 0.13
Nodes (14): assert, { Client }, { criarConfiguracaoPorUrl }, path, PROJETOS_PROTEGIDOS, { readFileSync }, { spawnSync }, validarIdentidade() (+6 more)

### Community 60 - "usuariosController.js"
Cohesion: 0.16
Nodes (13): configuracao, dotenv, DURACOES, { obterConfiguracaoEmail, verificacaoEmailObrigatoria }, validarAmbiente(), verificacaoEmailObrigatoria(), { criarUsuarioComum }, { registrarEvento, registrarErro } (+5 more)

### Community 61 - "receitas.js"
Cohesion: 0.05
Nodes (45): pool, { app, pool }, { app }, assert, bcrypt, confirmar(), executar(), criarConjunto() (+37 more)

### Community 62 - "014_rls_contexto.sql"
Cohesion: 0.18
Nodes (5): bovitrack_seg.chaves_contexto, bovitrack_seg.identidade_assinada(), bovitrack_seg.sessao_atual(), public.sessoes_refresh, public.usuarios

### Community 63 - "config.js"
Cohesion: 0.31
Nodes (9): analisarUrl(), configurarSsl(), criarConfiguracaoBanco(), criarConfiguracaoLegada(), fs, inteiroPositivo(), PARAMETROS_SSL_URL, path (+1 more)

### Community 64 - "propriedadesRoutes.js"
Cohesion: 0.20
Nodes (8): {
  excluirPropriedadeComDados,
  obterImpactoExclusaoPropriedade,
}, express, { normalizarPaginacao, responderPagina, validarCamposPermitidos, normalizarTextoObrigatorio, normalizarNumeroFinito, normalizarEstado }, { registrarErro, registrarEvento }, { rotaComBanco }, router, { validarParametroId }, normalizarEstado()

### Community 65 - "rls-isolamento.js"
Cohesion: 0.24
Nodes (10): assert, { comAtor, transacao }, criarAtor(), fixture, { hashToken, renovarSessaoRefresh }, hex(), { obterPoolAutenticacao }, pool (+2 more)

### Community 69 - "graphify reference: query, path, explain"
Cohesion: 0.33
Nodes (5): For /graphify explain, For /graphify path, graphify reference: query, path, explain, Step 0 — Constrained query expansion (REQUIRED before traversal), Step 1 — Traversal

### Community 70 - "graphify reference: add a URL and watch a folder"
Cohesion: 0.50
Nodes (3): For /graphify add, For --watch, graphify reference: add a URL and watch a folder

### Community 71 - "graphify reference: commit hook and native CLAUDE.md integration"
Cohesion: 0.50
Nodes (3): For git commit hook, For native CLAUDE.md integration, graphify reference: commit hook and native CLAUDE.md integration

### Community 72 - "graphify reference: incremental update and cluster-only"
Cohesion: 0.50
Nodes (3): For --cluster-only, For --update (incremental re-extraction), graphify reference: incremental update and cluster-only

### Community 75 - "BoviTrack"
Cohesion: 0.25
Nodes (7): Ambiente e escopo, BoviTrack, Dados e permissões, graphify, Interface e datas, Memória do projeto no Obsidian, Validação e publicação

### Community 77 - "Q: Como adicionar o proprietário das propriedades somente para administradores no BoviTrack?"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: Como adicionar o proprietário das propriedades somente para administradores no BoviTrack?, Source Nodes

### Community 78 - "tests/clima.js"
Cohesion: 0.12
Nodes (22): climaService, criarClimaService(), { criarOpenMeteoProvider }, LIMIARES_ALERTA, criarOpenMeteoProvider(), buscarCoordenadas(), consultar(), encontrar() (+14 more)

### Community 79 - "formatarDataSemFuso"
Cohesion: 0.10
Nodes (28): ResumoAnimal(), VacinacaoAnimal(), ControleDesmama(), abrirConclusao(), cancelar(), carregar(), concluir(), planejar() (+20 more)

### Community 80 - "Revisão de segurança e privacidade — 04/12/2026"
Cohesion: 0.17
Nodes (11): A01 — Segredo JWT fixo em exemplo público, A02 — Arquivos operacionais elegíveis para upload desnecessário, A03 — Caminhos pessoais e evidências operacionais no histórico, A04 — Scripts de manutenção podem registrar email administrativo, Achados e decisões, Cobertura e método, Limites e próximos passos, Material confidencial necessário preservado (+3 more)

### Community 81 - "Q: Quais componentes e estilos causam overflow e sobreposição no Dashboard do BoviTrack?"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: Quais componentes e estilos causam overflow e sobreposição no Dashboard do BoviTrack?, Source Nodes

### Community 82 - "csrf.js"
Cohesion: 0.42
Nodes (7): criarConfiguracaoCors(), normalizarOrigem(), obterOrigensPermitidas(), {
  normalizarOrigem,
  obterOrigensPermitidas,
}, origemDoReferer(), protegerContraCsrf(), { registrarEvento }

### Community 83 - "transicoes.spec.js"
Cohesion: 0.24
Nodes (9): abrirMenu(), abrirRota(), animal, entrar(), headers, json(), preparar(), prepararFormularios() (+1 more)

### Community 84 - "authRoutes.js"
Cohesion: 0.15
Nodes (13): express, limitarCadastro, limitarCadastroEmail, limitarEnvioIp, { limitarRequisicoes }, { obterIpCliente }, { politicaEmail }, { protegerContraCsrf } (+5 more)

### Community 86 - "config/email.js"
Cohesion: 0.28
Nodes (7): VERIFICACAO_EMAIL, criarEmailService(), enviar(), enviarVerificacao(), { Resend }, { templateVerificacaoEmail }, { VERIFICACAO_EMAIL, obterConfiguracaoEmail }

### Community 87 - "Q: Onde estão os campos de senha de Login, Cadastro e usuários?"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: Onde estão os campos de senha de Login, Cadastro e usuários?, Source Nodes

### Community 88 - "test-isolated.cjs"
Cohesion: 0.12
Nodes (18): adminUrl, bcrypt, { Client }, crypto, databaseUrl, env, lerSql(), loginAuth (+10 more)

### Community 89 - "conectar-api-auth.sql"
Cohesion: 0.27
Nodes (6): auth.sessions, bovitrack_app.ator_atual(), bovitrack_app.conta_para_exclusao(), bovitrack_app.contar_sessoes(), bovitrack_app.contas, auth.users

### Community 90 - "maintenance/backend/package.json"
Cohesion: 0.33
Nodes (5): engines, node, name, private, version

### Community 91 - "backend/package.json"
Cohesion: 0.22
Nodes (8): author, description, keywords, license, main, name, type, version

### Community 92 - "migrate-animal-lots.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 93 - "test-release-maintenance.cjs"
Cohesion: 0.40
Nodes (3): assert, handler, http

### Community 94 - "atualizar-graphify.cjs"
Cohesion: 0.06
Nodes (30): back, backup, broken, code, codeMissing, counts, cp, crypto (+22 more)

### Community 95 - "bovitrack.spec.js"
Cohesion: 0.12
Nodes (17): abrirMenu(), db, dismissTutorial(), login(), navegar(), { Pool }, require, prepararCodigoEmail() (+9 more)

### Community 96 - "sessoes.js"
Cohesion: 0.17
Nodes (15): { assinarContexto, transacao }, {
  audience,
  expiracaoAcesso,
  issuer,
}, criarSessaoRefresh(), criarTokenAcesso(), crypto, definirCookieRefresh(), duracaoEmMilissegundos(), encerrarTodasSessoes() (+7 more)

### Community 97 - "backend/vercel.json"
Cohesion: 0.40
Nodes (4): buildCommand, framework, rewrites, $schema

### Community 99 - "scripts"
Cohesion: 0.18
Nodes (11): scripts, build, dev, lint, prebuild, preview, start, test (+3 more)

### Community 100 - "Administração de contas — correção local"
Cohesion: 0.40
Nodes (4): Administração de contas — correção local, Comportamento, Configuração de homologação e produção (não executada), Validação reproduzível

### Community 101 - "migrate-milk-production.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 102 - "email-optional.spec.js"
Cohesion: 0.50
Nodes (3): db, { Pool }, require

### Community 103 - "migrate-refresh-sessions.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 104 - "test-isolation.cjs"
Cohesion: 0.29
Nodes (6): assert, configResult, path, result, root, { spawnSync }

### Community 105 - "ui-interactions.spec.js"
Cohesion: 0.33
Nodes (3): db, { Pool }, require

### Community 106 - "navigation-images.spec.js"
Cohesion: 0.12
Nodes (11): db, { Pool }, require, db, items, { Pool }, require, db (+3 more)

### Community 108 - "icon-search.spec.js"
Cohesion: 0.50
Nodes (3): db, { Pool }, require

### Community 109 - "Propriedades"
Cohesion: 0.36
Nodes (6): Propriedades(), excluirPropriedade(), fecharExclusao(), limparFormulario(), recarregarPropriedades(), salvarPropriedade()

### Community 110 - "final-flows.spec.js"
Cohesion: 0.40
Nodes (3): db, { Pool }, require

### Community 111 - "frontend/package.json"
Cohesion: 0.29
Nodes (6): name, overrides, minimatch, private, type, version

### Community 112 - "001_schema_bovitrack.sql"
Cohesion: 0.42
Nodes (9): public.animais, public.animais_lotes, public.despesas, public.lotes, public.propriedades, public.receitas, public.usuarios, public.vacinacoes (+1 more)

### Community 113 - "pool.js"
Cohesion: 0.40
Nodes (4): { criarConfiguracaoBanco }, pool, { Pool, types }, { registrarErro }

### Community 114 - "migrate-animals.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 115 - "migrate-calf-management.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 116 - "016_rls_verificacao_email.sql"
Cohesion: 0.25
Nodes (4): bovitrack_seg.email_ultimo(), bovitrack_seg.email_usuario(), public.usuarios, public.verificacoes_email

### Community 117 - "Lucros.jsx"
Cohesion: 0.19
Nodes (12): Lucros, Lancamentos(), GraficoFinanceiro(), moeda(), PainelFinanceiro(), Kpi(), CATEGORIAS_SUGERIDAS, FILTROS_INICIAIS (+4 more)

### Community 124 - "migrate-integrity.js"
Cohesion: 0.29
Nodes (6): { Client }, { criarConfiguracaoPorUrl }, executar(), fs, path, { registrarErro }

### Community 125 - "public.validar_parentesco_animais"
Cohesion: 0.33
Nodes (4): public.validar_parentesco_animais(), public.animais, public.lotes, public.pesagens

### Community 126 - "receitasRoutes.js"
Cohesion: 0.18
Nodes (8): construirFiltro(), {
  converterId,
  normalizarDataCalendario,
  normalizarNumeroFinito,
  normalizarPaginacao,
  normalizarTextoObrigatorio,
  normalizarTextoOpcional,
  responderPagina,
  validarCamposPermitidos,
}, express, PERIODOS, { registrarErro }, { rotaComBanco }, router, { validarParametroId }

### Community 127 - "009_seguranca_sessoes_rate_limit.sql"
Cohesion: 0.50
Nodes (3): public.limites_requisicao, public.sessoes_refresh_usados, public.sessoes_refresh

### Community 130 - "animais_lotes"
Cohesion: 0.67
Nodes (3): animais, animais_lotes, lotes

### Community 134 - "FichaAnimal"
Cohesion: 0.67
Nodes (3): FichaAnimal(), atualizarAnimal(), atualizarManejo()

### Community 181 - "Vacinacoes"
Cohesion: 0.47
Nodes (4): Vacinacoes(), limparFormulario(), recarregarVacinacoes(), salvarVacinacao()

### Community 182 - "ListaAnimais"
Cohesion: 1.00
Nodes (3): ListaAnimais(), limpar(), pesquisar()

### Community 183 - "registrarEvento"
Cohesion: 0.23
Nodes (10): { consumirLimite }, limitarRequisicoes(), { registrarErro, registrarEvento }, consumirLimite(), crypto, hashChave(), { obterPoolAutenticacao }, { registrarErro } (+2 more)

### Community 184 - "digest"
Cohesion: 0.67
Nodes (3): after, before, digest()

### Community 185 - "producoesLeiteirasRoutes.js"
Cohesion: 0.25
Nodes (7): { buscarAnimalPermitido }, {
  converterId,
  normalizarDataCalendario,
  normalizarProducaoLeiteira,
  normalizarPaginacao,
  responderPagina,
}, express, { registrarErro }, { rotaComBanco }, router, { validarParametroId }

### Community 186 - "reachable"
Cohesion: 0.67
Nodes (3): reachable(), read(), resolveImport()

## Knowledge Gaps
- **860 isolated node(s):** `DEFAULT_PREFERENCES`, `DEFAULT_TUTORIAL_STATE`, `THEMES`, `TUTORIAL_STATUSES`, `animaisRoutes` (+855 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1121 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **49 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `main()` connect `prepare-supabase-homologacao.cjs` to `sessoes.js`, `app.js`, `services/verificacaoEmail.js`, `email-feature-flag.js`, `contextoRls.js`, `test-stage3-guards.cjs`, `impactoExclusao.js`, `config.js`?**
  _High betweenness centrality (0.019) - this node is a cross-community bridge._
- **Why does `criarConfiguracaoPorUrl()` connect `criarConfiguracaoPorUrl` to `release-production.cjs`, `security-hardening.js`, `migrate-to-supabase.js`, `backup-production-readonly.cjs`, `prepare-supabase-homologacao.cjs`, `check-supabase-homologacao.cjs`, `migrate-integrity.js`, `config.js`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **Why does `main()` connect `stage3-helpers.cjs` to `release-production.cjs`, `rehearse-production-snapshot.cjs`, `app.js`, `backup-production-readonly.cjs`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **What connects `DEFAULT_PREFERENCES`, `DEFAULT_TUTORIAL_STATE`, `THEMES` to the rest of the system?**
  _860 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `PreferencesProvider.jsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05909090909090909 - nodes in this community are weakly interconnected._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.0735632183908046 - nodes in this community are weakly interconnected._
- **Should `test-supabase-isolated.cjs` be split into smaller, more focused modules?**
  _Cohesion score 0.10846560846560846 - nodes in this community are weakly interconnected._
## Estado do projeto e cobertura

Consulte [ESTADO_DO_PROJETO.md](ESTADO_DO_PROJETO.md) para cobertura, classificações, correções e limites.
