# Graph Report - carregamento-bovitrack  (2026-12-04)

## Corpus Check
- 263 files · ~230,283 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 1739 nodes · 3319 edges · 121 communities (108 shown, 8 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 156 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f2be9d97`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Configuracoes.jsx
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
- useFocoFormulario
- vacinacoesRoutes.js
- backend-regressions.js
- backup-restore-homologacao.cjs
- Desmamas.jsx
- backup-production-readonly.cjs
- validacoes.js
- icons.test.js
- Button.jsx
- backend-regressions-integration.js
- email-verification.js
- Lotes
- rehearse-legacy-upgrade.cjs
- What You Must Do When Invoked
- config/email.js
- calf-management.js
- usuariosRoutes.js
- graphify reference: extra exports and benchmark
- migrate-auth.js
- api.js
- Animais
- Lucros
- Usuarios
- services/verificacaoEmail.js
- email-feature-flag.js
- lotesRoutes.js
- Despesas
- contextoRls.js
- production-admin-source.cjs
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
- BoviTrack Login Hero Image
- authRoutes.js
- sessoes.js
- dependencies
- stage3-helpers.cjs
- prepare-release-sources.cjs
- pesagensRoutes.js
- FichaAnimal
- vercel.json
- Green B Leaf Brand Mark
- receitasRoutes.js
- auth-permissions.js
- milk-production.js
- ControleDesmama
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
- receitas.js
- Q: Quais componentes e estilos causam overflow e sobreposição no Dashboard do BoviTrack?
- ConfirmacaoExclusao.jsx
- transicoes.spec.js
- calf-management-integration.js
- MinhaConta
- VerificarEmail
- Q: Onde estão os campos de senha de Login, Cadastro e usuários?
- test-isolated.cjs
- app
- maintenance/backend/package.json
- backend/package.json
- migrate-animal-lots.js
- test-release-maintenance.cjs
- test-isolation.cjs
- bovitrack.spec.js
- verificacaoEmailRoutes.js
- backend/vercel.json
- playwright.config.js
- scripts
- Administração de contas — correção local
- migrate-milk-production.js
- email-optional.spec.js
- migrate-refresh-sessions.js
- csrf.js
- ui-interactions.spec.js
- navigation-images.spec.js
- icon-search.spec.js
- Propriedades
- final-flows.spec.js
- frontend/package.json
- bancoFixture.js
- pool.js
- migrate-animals.js
- migrate-calf-management.js
- Lucros.jsx
- @playwright/test
- @types/react-dom
- globals

## God Nodes (most connected - your core abstractions)
1. `Button()` - 38 edges
2. `registrarErro()` - 33 edges
3. `scripts` - 32 edges
4. `formatarDataSemFuso()` - 28 edges
5. `useFocoFormulario()` - 26 edges
6. `criarConfiguracaoPorUrl()` - 25 edges
7. `api` - 25 edges
8. `main()` - 24 edges
9. `converterId()` - 23 edges
10. `useAuth()` - 23 edges

## Surprising Connections (you probably didn't know these)
- `inspecionar()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/check-supabase-homologacao.cjs → backend/database/config.js
- `main()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/configure-production-vercel.cjs → backend/database/config.js
- `configuracaoAdmin()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/prepare-supabase-homologacao.cjs → backend/database/config.js
- `source()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/production-admin-source.cjs → backend/database/config.js
- `main()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/release-production.cjs → backend/database/config.js

## Import Cycles
- None detected.

## Communities (121 total, 8 thin omitted)

### Community 0 - "Configuracoes.jsx"
Cohesion: 0.06
Nodes (39): Configuracoes, AuthContext, AuthProvider(), logout(), reautenticar(), chaveSessaoSupabase, supabase, IconeConfiguracoes() (+31 more)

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
Cohesion: 0.10
Nodes (20): {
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
}, express, { registrarErro }, { rotaComBanco }, router, { sincronizarPesoAtual }, { validarParametroId } (+12 more)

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
Cohesion: 0.09
Nodes (30): { criarUsuarioComum }, { registrarEvento, registrarErro }, responderCadastroOpcional(), responderCadastroPendente(), responderCriacaoUsuario(), verificacao, { VERIFICACAO_EMAIL, verificacaoEmailObrigatoria }, MENSAGENS (+22 more)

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
Cohesion: 0.09
Nodes (20): App(), Cadastro, Dashboard, FichaAnimal, Login, Producao, Usuarios, AdminRoute() (+12 more)

### Community 11 - "useFocoFormulario"
Cohesion: 0.13
Nodes (25): Animais, Despesas, Lotes, MinhaConta, Propriedades, Vacinacoes, Vacinas, ListaAnimais() (+17 more)

### Community 12 - "vacinacoesRoutes.js"
Cohesion: 0.15
Nodes (12): { converterId }, validarParametroId(), { consultarClima }, express, router, { validarParametroId }, express, { normalizarPaginacao, responderPagina, validarCamposPermitidos, converterId, normalizarDataCalendario, normalizarTextoOpcional } (+4 more)

### Community 13 - "backend-regressions.js"
Cohesion: 0.16
Nodes (17): encerrarSessaoRefresh(), alterarAtivoUsuario(), bcrypt, criarErroValidacao(), criarUsuarioComum(), { excluirUsuarioComDados }, { obterPoolAutenticacao }, { validarCamposPermitidos } (+9 more)

### Community 14 - "backup-restore-homologacao.cjs"
Cohesion: 0.10
Nodes (27): assert, { carregar, configuracaoAdmin, confirmarDestino }, { Client }, crypto, fs, main(), { output, pgBin, ident, createLocalDatabase, writeLocal, fingerprint, securitySnapshot, postgresEnv }, path (+19 more)

### Community 15 - "Desmamas.jsx"
Cohesion: 0.11
Nodes (11): Desmamas, Pesagens, RegistroFichaNotice(), Desmamas(), ROTULOS_STATUS, ROTULOS_TIPO, STATUS, TIPOS (+3 more)

### Community 16 - "backup-production-readonly.cjs"
Cohesion: 0.08
Nodes (32): assert, { Client }, crypto, {
  dpapi,
  privateDirectory,
  savePrivate,
}, fs, main(), output, path (+24 more)

### Community 17 - "validacoes.js"
Cohesion: 0.11
Nodes (37): {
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
}, express, normalizarDadosAnimal(), { registrarErro }, { rotaComBanco }, router, { validarParametroId }, express (+29 more)

### Community 18 - "icons.test.js"
Cohesion: 0.18
Nodes (7): check(), exactPath(), names, registry, root, sourceFiles, sourceRoot

### Community 19 - "Button.jsx"
Cohesion: 0.12
Nodes (23): colunas, colunas, VacinacaoAnimal(), RESUMO_INICIAL, ROTULOS_TURNO, TURNOS, colunas, aliases (+15 more)

### Community 20 - "backend-regressions-integration.js"
Cohesion: 0.18
Nodes (15): { app }, assert, bcrypt, configuracaoUrl, confirmar(), { encerrarSessaoRefresh, renovarSessaoRefresh, hashToken }, esperarLocks(), { excluirUsuarioComDados } (+7 more)

### Community 21 - "email-verification.js"
Cohesion: 0.09
Nodes (22): VERIFICACAO_EMAIL, templateVerificacaoEmail(), criarEmailService(), enviar(), enviarVerificacao(), { Resend }, { templateVerificacaoEmail }, { VERIFICACAO_EMAIL, obterConfiguracaoEmail } (+14 more)

### Community 22 - "Lotes"
Cohesion: 0.31
Nodes (8): Lotes(), adicionarAnimalAoLote(), carregarAnimaisDoLote(), gerenciarAnimais(), limparFormulario(), recarregarLotes(), removerAnimalDoLote(), salvarLote()

### Community 23 - "rehearse-legacy-upgrade.cjs"
Cohesion: 0.10
Nodes (27): assert, crypto, fs, main(), {output,createLocalDatabase,writeLocal,attestLocal}, path, {applyMigration}, assert (+19 more)

### Community 24 - "What You Must Do When Invoked"
Cohesion: 0.08
Nodes (24): For /graphify add and --watch, For /graphify query, For the commit hook and native CLAUDE.md integration, For --update and --cluster-only, /graphify, Honesty Rules, Interpreter guard for subcommands, Part A - Structural extraction for code files (+16 more)

### Community 25 - "config/email.js"
Cohesion: 0.29
Nodes (7): configuracao, dotenv, DURACOES, { obterConfiguracaoEmail, verificacaoEmailObrigatoria }, validarAmbiente(), obterConfiguracaoEmail(), verificacaoEmailObrigatoria()

### Community 26 - "calf-management.js"
Cohesion: 0.32
Nodes (9): calcularGMD(), calcularIdadeEmDias(), calcularP205(), dataUtc(), montarResumoPesagens(), ordenarPesagens(), assert, {
  calcularGMD,
  calcularIdadeEmDias,
  calcularP205,
  montarResumoPesagens,
} (+1 more)

### Community 27 - "usuariosRoutes.js"
Cohesion: 0.06
Nodes (52): autenticar(), exigirAutenticacaoRecente(), obterDadosSessao(), { registrarErro }, somenteAdmin(), { UUID, obterSupabaseAuth, serializarConta }, conferirSessao(), excluirConta() (+44 more)

### Community 28 - "graphify reference: extra exports and benchmark"
Cohesion: 0.22
Nodes (8): graphify reference: extra exports and benchmark, Step 6b - Wiki (only if --wiki flag), Step 7 - Neo4j export (only if --neo4j or --neo4j-push flag), Step 7a - FalkorDB export (only if --falkordb or --falkordb-push flag), Step 7b - SVG export (only if --svg flag), Step 7c - GraphML export (only if --graphml flag), Step 7d - MCP server (only if --mcp flag), Step 8 - Token reduction benchmark (only if total_words > 5000)

### Community 29 - "migrate-auth.js"
Cohesion: 0.25
Nodes (8): bcrypt, email, executar(), fs, lerMigracao(), nome, path, pool

### Community 30 - "api.js"
Cohesion: 0.19
Nodes (12): ClimaDashboard(), ClimaPropriedade(), DashboardConteudo(), moeda(), Dashboard(), resumoInicial, api, API_URL (+4 more)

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
Nodes (20): validacaoEmail, { assinarContexto, transacao }, { consumirLimite }, criarTicket(), criarVerificacaoEmailService(), solicitarCodigo(), verificarCodigo(), crypto (+12 more)

### Community 35 - "email-feature-flag.js"
Cohesion: 0.12
Nodes (20): { app }, assert, check(), { comAtor, transacao }, crypto, dominio, fixture, flag() (+12 more)

### Community 36 - "lotesRoutes.js"
Cohesion: 0.13
Nodes (14): { converterId, normalizarPaginacao, responderPagina, validarCamposPermitidos, normalizarTextoObrigatorio, normalizarTextoOpcional }, express, { registrarErro }, { rotaComBanco }, router, { validarParametroId }, express, { normalizarPaginacao, responderPagina, validarCamposPermitidos, normalizarTextoObrigatorio, normalizarTextoOpcional } (+6 more)

### Community 37 - "Despesas"
Cohesion: 0.38
Nodes (5): Despesas(), limparFormulario(), recarregarDespesas(), salvarDespesa(), formatarDataSemFuso()

### Community 38 - "contextoRls.js"
Cohesion: 0.19
Nodes (17): climaService, { comAtor, comAtorSupabase, identidadeDaRequisicao }, criarConsultarClima(), { ErroClima }, { registrarErro }, assinarContexto(), comAtor(), comAtorSupabase() (+9 more)

### Community 39 - "production-admin-source.cjs"
Cohesion: 0.22
Nodes (8): assert, { criarConfiguracaoPorUrl }, dotenv, fs, path, root, { spawnSync }, { validateConfig }

### Community 40 - "release-production.cjs"
Cohesion: 0.08
Nodes (32): assert, { Client }, cliPath(), { criarConfiguracaoPorUrl }, fs, {
  loadReleaseEnv,
  validateConfig,
  assertReleaseCheckout,
}, main(), path (+24 more)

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
Cohesion: 0.06
Nodes (53): analisarUrl(), configurarSsl(), criarConfiguracaoBanco(), criarConfiguracaoLegada(), criarConfiguracaoPorUrl(), fs, inteiroPositivo(), PARAMETROS_SSL_URL (+45 more)

### Community 45 - "migrate-users.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 46 - "migrate-expenses.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 47 - "obterPoolAutenticacao"
Cohesion: 0.16
Nodes (14): { criarConfiguracaoBanco }, obterPoolAutenticacao(), { Pool }, { registrarErro }, conferirPoliticaEmail(), { obterPoolAutenticacao }, politicaEmail(), { verificacaoEmailObrigatoria } (+6 more)

### Community 48 - "dependencies"
Cohesion: 0.11
Nodes (19): dependencies, bcryptjs, cors, dotenv, express, helmet, jsonwebtoken, pg (+11 more)

### Community 49 - "prepare-supabase-homologacao.cjs"
Cohesion: 0.05
Nodes (60): criarTokenAcesso(), assert, { Client }, { criarConfiguracaoPorUrl }, inspecionar(), main(), path, PROJETOS_PROTEGIDOS (+52 more)

### Community 50 - "BoviTrack Login Hero Image"
Cohesion: 0.60
Nodes (5): Agricultural Landscape, Cultivated Green Fields, Farm Buildings, Golden-Hour Light, BoviTrack Login Hero Image

### Community 51 - "authRoutes.js"
Cohesion: 0.15
Nodes (13): express, limitarCadastro, limitarCadastroEmail, limitarEnvioIp, { limitarRequisicoes }, { obterIpCliente }, { politicaEmail }, { protegerContraCsrf } (+5 more)

### Community 52 - "sessoes.js"
Cohesion: 0.18
Nodes (14): { assinarContexto, transacao }, {
  audience,
  expiracaoAcesso,
  issuer,
}, criarSessaoRefresh(), crypto, definirCookieRefresh(), duracaoEmMilissegundos(), encerrarTodasSessoes(), gerarIdentificadorSessao() (+6 more)

### Community 53 - "dependencies"
Cohesion: 0.18
Nodes (11): axios, dependencies, axios, react, react-dom, react-router-dom, @supabase/supabase-js, @supabase/supabase-js (+3 more)

### Community 54 - "stage3-helpers.cjs"
Cohesion: 0.09
Nodes (24): assert, {carregar}, fs, path, {root,output,localName,localClient,writeLocal}, {spawnSync}, assert, { Client } (+16 more)

### Community 55 - "prepare-release-sources.cjs"
Cohesion: 0.14
Nodes (12): archive, assert, crypto, directory, extracted, fs, manifest, path (+4 more)

### Community 56 - "pesagensRoutes.js"
Cohesion: 0.18
Nodes (11): { bloquearAnimalParaPeso, sincronizarPesoAtual }, {
  buscarAnimalPermitido,
  buscarLoteCompativel,
}, {
  converterId,
  normalizarDataCalendario,
  normalizarPesagem,
  normalizarPaginacao,
  responderPagina,
}, express, { montarResumoPesagens }, { registrarErro }, { rotaComBanco }, router (+3 more)

### Community 57 - "FichaAnimal"
Cohesion: 0.67
Nodes (3): FichaAnimal(), atualizarAnimal(), atualizarManejo()

### Community 58 - "vercel.json"
Cohesion: 0.50
Nodes (3): headers, rewrites, $schema

### Community 59 - "Green B Leaf Brand Mark"
Cohesion: 0.67
Nodes (3): Bold White Letter B, Green B Leaf Brand Mark, Mint Green Leaf Sprout

### Community 60 - "receitasRoutes.js"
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

### Community 61 - "auth-permissions.js"
Cohesion: 0.29
Nodes (9): { app }, assert, bcrypt, confirmar(), executar(), criarConjunto(), login(), pool (+1 more)

### Community 62 - "milk-production.js"
Cohesion: 0.29
Nodes (9): { app }, assert, confirmar(), dataNoFuso(), executar(), login(), pool, requisitar() (+1 more)

### Community 63 - "ControleDesmama"
Cohesion: 0.24
Nodes (7): ControleDesmama(), abrirConclusao(), cancelar(), carregar(), concluir(), planejar(), salvar()

### Community 64 - "propriedadesRoutes.js"
Cohesion: 0.20
Nodes (8): {
  excluirPropriedadeComDados,
  obterImpactoExclusaoPropriedade,
}, express, { normalizarPaginacao, responderPagina, validarCamposPermitidos, normalizarTextoObrigatorio, normalizarNumeroFinito, normalizarEstado }, { registrarErro, registrarEvento }, { rotaComBanco }, router, { validarParametroId }, normalizarEstado()

### Community 65 - "rls-isolamento.js"
Cohesion: 0.24
Nodes (12): hashToken(), renovarSessaoRefresh(), assert, { comAtor, transacao }, criarAtor(), fixture, { hashToken, renovarSessaoRefresh }, hex() (+4 more)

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
Cohesion: 0.29
Nodes (6): Ambiente e escopo, BoviTrack, Dados e permissões, graphify, Interface e datas, Validação e publicação

### Community 77 - "Q: Como adicionar o proprietário das propriedades somente para administradores no BoviTrack?"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: Como adicionar o proprietário das propriedades somente para administradores no BoviTrack?, Source Nodes

### Community 78 - "tests/clima.js"
Cohesion: 0.12
Nodes (22): climaService, criarClimaService(), { criarOpenMeteoProvider }, LIMIARES_ALERTA, criarOpenMeteoProvider(), buscarCoordenadas(), consultar(), encontrar() (+14 more)

### Community 79 - "formatarDataSemFuso"
Cohesion: 0.11
Nodes (26): ResumoAnimal(), ROTULOS_TIPO, STATUS, TIPOS, ControlePesagens(), carregar(), confirmarExclusao(), novo() (+18 more)

### Community 80 - "receitas.js"
Cohesion: 0.26
Nodes (11): { app }, assert, bcrypt, confirmar(), { dataHojeNoFuso }, executar(), limpar(), login() (+3 more)

### Community 81 - "Q: Quais componentes e estilos causam overflow e sobreposição no Dashboard do BoviTrack?"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: Quais componentes e estilos causam overflow e sobreposição no Dashboard do BoviTrack?, Source Nodes

### Community 82 - "ConfirmacaoExclusao.jsx"
Cohesion: 0.27
Nodes (6): ConfirmacaoExclusao(), descreverRegistro(), detalhesResumo(), formatarData(), ResumoImpactoExclusao(), ROTULOS_RESUMO

### Community 83 - "transicoes.spec.js"
Cohesion: 0.24
Nodes (9): abrirMenu(), abrirRota(), animal, entrar(), headers, json(), preparar(), prepararFormularios() (+1 more)

### Community 84 - "calf-management-integration.js"
Cohesion: 0.28
Nodes (7): { app }, assert, confirmar(), emails, executar(), pool, requisitar()

### Community 86 - "VerificarEmail"
Cohesion: 0.47
Nodes (5): mensagemInicial(), VerificarEmail(), reenviar(), tratarFalha(), verificar()

### Community 87 - "Q: Onde estão os campos de senha de Login, Cadastro e usuários?"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: Onde estão os campos de senha de Login, Cadastro e usuários?, Source Nodes

### Community 88 - "test-isolated.cjs"
Cohesion: 0.12
Nodes (18): adminUrl, bcrypt, { Client }, crypto, databaseUrl, env, lerSql(), loginAuth (+10 more)

### Community 89 - "app"
Cohesion: 0.40
Nodes (4): app, pool, { app, pool }, main()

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

### Community 94 - "test-isolation.cjs"
Cohesion: 0.25
Nodes (7): ./frontend/playwright.config.js, assert, configResult, path, result, root, { spawnSync }

### Community 95 - "bovitrack.spec.js"
Cohesion: 0.12
Nodes (17): abrirMenu(), db, dismissTutorial(), login(), navegar(), { Pool }, require, prepararCodigoEmail() (+9 more)

### Community 96 - "verificacaoEmailRoutes.js"
Cohesion: 0.17
Nodes (11): controller, envioIp, express, { limitarRequisicoes }, { normalizarEmail }, { obterIpCliente }, { politicaEmail }, { protegerContraCsrf } (+3 more)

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

### Community 104 - "csrf.js"
Cohesion: 0.42
Nodes (7): criarConfiguracaoCors(), normalizarOrigem(), obterOrigensPermitidas(), {
  normalizarOrigem,
  obterOrigensPermitidas,
}, origemDoReferer(), protegerContraCsrf(), { registrarEvento }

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

### Community 112 - "bancoFixture.js"
Cohesion: 0.50
Nodes (3): { Pool }, runtime, url

### Community 113 - "pool.js"
Cohesion: 0.40
Nodes (4): { criarConfiguracaoBanco }, pool, { Pool, types }, { registrarErro }

### Community 114 - "migrate-animals.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 115 - "migrate-calf-management.js"
Cohesion: 0.40
Nodes (3): fs, path, pool

### Community 117 - "Lucros.jsx"
Cohesion: 0.18
Nodes (13): Lucros, Lancamentos(), GraficoFinanceiro(), moeda(), PainelFinanceiro(), Distribuicao(), Kpi(), CATEGORIAS_SUGERIDAS (+5 more)

## Knowledge Gaps
- **822 isolated node(s):** `express`, `cors`, `helmet`, `{ transacao }`, `{ registrarErro }` (+817 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 966 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `main()` connect `prepare-supabase-homologacao.cjs` to `app.js`, `services/verificacaoEmail.js`, `contextoRls.js`, `migrate-to-supabase.js`, `sessoes.js`, `app`, `usuariosRoutes.js`?**
  _High betweenness centrality (0.032) - this node is a cross-community bridge._
- **Why does `criarConfiguracaoPorUrl()` connect `migrate-to-supabase.js` to `release-production.cjs`, `security-hardening.js`, `production-admin-source.cjs`, `prepare-supabase-homologacao.cjs`?**
  _High betweenness centrality (0.029) - this node is a cross-community bridge._
- **Why does `main()` connect `backup-restore-homologacao.cjs` to `release-production.cjs`, `app.js`, `backup-production-readonly.cjs`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **What connects `express`, `cors`, `helmet` to the rest of the system?**
  _822 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Configuracoes.jsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05649717514124294 - nodes in this community are weakly interconnected._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.0735632183908046 - nodes in this community are weakly interconnected._
- **Should `test-supabase-isolated.cjs` be split into smaller, more focused modules?**
  _Cohesion score 0.10846560846560846 - nodes in this community are weakly interconnected._