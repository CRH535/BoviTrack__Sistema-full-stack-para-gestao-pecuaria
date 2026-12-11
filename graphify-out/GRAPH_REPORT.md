# Graph Report - BoviTrack__Sistema-full-stack-para-gestao-pecuaria  (2026-12-10)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 1980 nodes · 3558 edges · 178 communities (111 shown, 49 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 154 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `3ef67552`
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
- api.js
- vacinacoesRoutes.js
- usuariosController.js
- rehearse-production-snapshot.cjs
- Desmamas.jsx
- backup-production-readonly.cjs
- validacoes.js
- icons.test.js
- recriar-bovitrack-auth.sql
- backend-regressions-integration.js
- email-verification.js
- Lotes
- stage3-helpers.cjs
- What You Must Do When Invoked
- impactoExclusao.js
- calf-management.js
- usuariosRoutes.js
- graphify reference: extra exports and benchmark
- migrate-auth.js
- ClimaPropriedade.jsx
- Animais
- Lucros
- Usuarios
- services/verificacaoEmail.js
- rls-isolamento.js
- ListaAnimais.jsx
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
- check-restored-homologacao.cjs
- dependencies
- prepare-supabase-homologacao.cjs
- DashboardConteudo.jsx
- registrarEvento
- 008_criar_pesagens_desmamas.sql
- dependencies
- ControleDesmama
- prepare-release-sources.cjs
- 015_rls_autenticacao.sql
- email-feature-flag.js
- vercel.json
- test-isolation.cjs
- backup-restore-homologacao.cjs
- receitas.js
- 014_rls_contexto.sql
- production-admin-source.cjs
- propriedadesRoutes.js
- digest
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
- VerificarEmail
- transicoes.spec.js
- verificacaoEmailRoutes.js
- MinhaConta
- reachable
- Q: Onde estão os campos de senha de Login, Cadastro e usuários?
- test-isolated.cjs
- conectar-api-auth.sql
- maintenance/backend/package.json
- backend/package.json
- migrate-animal-lots.js
- test-release-maintenance.cjs
- atualizar-graphify.cjs
- bovitrack.spec.js
- backend/vercel.json
- playwright.config.js
- scripts
- Administração de contas — correção local
- migrate-milk-production.js
- email-optional.spec.js
- migrate-refresh-sessions.js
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
- public.validar_parentesco_animais
- 009_seguranca_sessoes_rate_limit.sql
- 013_verificacao_email.sql
- 020_estrutura_email_sem_revogar_sessoes.sql
- animais_lotes
- producoes_leiteiras
- public.sessoes_refresh
- public.producoes_leiteiras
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
- Favicon BoviTrack — cabeça bovina

## God Nodes (most connected - your core abstractions)
1. `Button()` - 38 edges
2. `registrarErro()` - 33 edges
3. `scripts` - 33 edges
4. `formatarDataSemFuso()` - 28 edges
5. `useFocoFormulario()` - 26 edges
6. `criarConfiguracaoPorUrl()` - 25 edges
7. `api` - 25 edges
8. `main()` - 24 edges
9. `converterId()` - 23 edges
10. `useAuth()` - 23 edges

## Surprising Connections (you probably didn't know these)
- `configuracaoAdmin()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/prepare-supabase-homologacao.cjs → backend/database/config.js
- `main()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/configure-production-vercel.cjs → backend/database/config.js
- `source()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/production-admin-source.cjs → backend/database/config.js
- `main()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/release-production.cjs → backend/database/config.js
- `inspecionar()` --calls--> `criarConfiguracaoPorUrl()`  [EXTRACTED]
  scripts/check-supabase-homologacao.cjs → backend/database/config.js

## Import Cycles
- None detected.

## Communities (178 total, 49 thin omitted)

### Community 0 - "Configuracoes.jsx"
Cohesion: 0.06
Nodes (40): App(), Configuracoes, AuthContext, AuthProvider(), logout(), reautenticar(), chaveSessaoSupabase, supabase (+32 more)

### Community 1 - "app.js"
Cohesion: 0.07
Nodes (27): animaisRoutes, { autenticar }, climaRoutes, { contextoRequisicao }, cors, { criarConfiguracaoCors }, dashboardRoutes, desmamasRoutes (+19 more)

### Community 2 - "test-supabase-isolated.cjs"
Cohesion: 0.11
Nodes (27): adminUrl, assert, backend, base64(), { chromium, expect }, { Client }, { createServer }, criarConta() (+19 more)

### Community 3 - "scripts"
Cohesion: 0.06
Nodes (33): scripts, db:check, db:check:deletions, db:check:security, dev, migrate:animal-lots, migrate:animals, migrate:auth (+25 more)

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
Cohesion: 0.13
Nodes (16): MENSAGENS, prepararVerificacao(), reenviarCodigo(), { registrarErro }, { validarCamposPermitidos }, verificacao, { VERIFICACAO_EMAIL: config }, verificarCodigo() (+8 more)

### Community 9 - "security-hardening.js"
Cohesion: 0.07
Nodes (32): { assinarContexto, transacao }, {
  audience,
  expiracaoAcesso,
  issuer,
}, criarSessaoRefresh(), criarTokenAcesso(), crypto, definirCookieRefresh(), duracaoEmMilissegundos(), encerrarTodasSessoes() (+24 more)

### Community 10 - "App.jsx"
Cohesion: 0.07
Nodes (27): Animais, Cadastro, Dashboard, Despesas, FichaAnimal, Login, Lotes, MinhaConta (+19 more)

### Community 11 - "api.js"
Cohesion: 0.27
Nodes (14): ColecaoRegistros(), FormularioCadastro(), VoltarInicio(), direcionarFormulario(), useFocoFormulario(), useMensagem(), CAMPOS_BUSCA, CAMPOS_BUSCA (+6 more)

### Community 12 - "vacinacoesRoutes.js"
Cohesion: 0.08
Nodes (25): { converterId }, validarParametroId(), { consultarClima }, express, router, { validarParametroId }, { converterId, normalizarPaginacao, responderPagina, validarCamposPermitidos, normalizarTextoObrigatorio, normalizarTextoOpcional }, express (+17 more)

### Community 13 - "usuariosController.js"
Cohesion: 0.18
Nodes (15): { criarUsuarioComum }, { registrarEvento, registrarErro }, responderCadastroOpcional(), responderCadastroPendente(), responderCriacaoUsuario(), verificacao, { VERIFICACAO_EMAIL, verificacaoEmailObrigatoria }, alterarAtivoUsuario() (+7 more)

### Community 14 - "rehearse-production-snapshot.cjs"
Cohesion: 0.10
Nodes (22): migration(), assert, bcrypt, { Client, Pool }, crypto, fs, hex(), main() (+14 more)

### Community 15 - "Desmamas.jsx"
Cohesion: 0.11
Nodes (11): Desmamas, Pesagens, RegistroFichaNotice(), Desmamas(), ROTULOS_STATUS, ROTULOS_TIPO, STATUS, TIPOS (+3 more)

### Community 16 - "backup-production-readonly.cjs"
Cohesion: 0.08
Nodes (31): assert, { Client }, crypto, {
  dpapi,
  privateDirectory,
  savePrivate,
}, fs, main(), output, path (+23 more)

### Community 17 - "validacoes.js"
Cohesion: 0.08
Nodes (46): {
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
}, express, normalizarDadosAnimal(), { registrarErro }, { rotaComBanco }, router, { validarParametroId }, express (+38 more)

### Community 18 - "icons.test.js"
Cohesion: 0.18
Nodes (7): check(), exactPath(), names, registry, root, sourceFiles, sourceRoot

### Community 19 - "recriar-bovitrack-auth.sql"
Cohesion: 0.12
Nodes (27): auth, animais_lotes_propriedade_consistente_trg, desmamas, desmamas_referencias_consistentes_trg, lotes_movimentacao_consistente_trg, pesagens, pesagens_referencias_consistentes_trg, public.animais (+19 more)

### Community 20 - "backend-regressions-integration.js"
Cohesion: 0.17
Nodes (18): encerrarSessaoRefresh(), hashToken(), { app }, assert, bcrypt, configuracaoUrl, confirmar(), { encerrarSessaoRefresh, renovarSessaoRefresh, hashToken } (+10 more)

### Community 21 - "email-verification.js"
Cohesion: 0.07
Nodes (28): configuracao, dotenv, DURACOES, { obterConfiguracaoEmail, verificacaoEmailObrigatoria }, validarAmbiente(), obterConfiguracaoEmail(), VERIFICACAO_EMAIL, templateVerificacaoEmail() (+20 more)

### Community 22 - "Lotes"
Cohesion: 0.31
Nodes (8): Lotes(), adicionarAnimalAoLote(), carregarAnimaisDoLote(), gerenciarAnimais(), limparFormulario(), recarregarLotes(), removerAnimalDoLote(), salvarLote()

### Community 23 - "stage3-helpers.cjs"
Cohesion: 0.09
Nodes (34): assert, crypto, fs, main(), {output,createLocalDatabase,writeLocal,attestLocal}, path, {applyMigration}, assert (+26 more)

### Community 24 - "What You Must Do When Invoked"
Cohesion: 0.08
Nodes (24): For /graphify add and --watch, For /graphify query, For the commit hook and native CLAUDE.md integration, For --update and --cluster-only, /graphify, Honesty Rules, Interpreter guard for subcommands, Part A - Structural extraction for code files (+16 more)

### Community 25 - "impactoExclusao.js"
Cohesion: 0.15
Nodes (25): executar(), {
  obterImpactoExclusaoPropriedade,
  obterImpactoExclusaoUsuario,
}, pool, VERIFICACOES_ORFAOS, adicionarSemDuplicar(), agregarGrupos(), buscarPropriedadeAutorizada(), consultarRegistrosDaPropriedade() (+17 more)

### Community 26 - "calf-management.js"
Cohesion: 0.32
Nodes (9): calcularGMD(), calcularIdadeEmDias(), calcularP205(), dataUtc(), montarResumoPesagens(), ordenarPesagens(), assert, {
  calcularGMD,
  calcularIdadeEmDias,
  calcularP205,
  montarResumoPesagens,
} (+1 more)

### Community 27 - "usuariosRoutes.js"
Cohesion: 0.11
Nodes (25): autenticar(), exigirAutenticacaoRecente(), obterDadosSessao(), { registrarErro }, somenteAdmin(), { UUID, obterSupabaseAuth, serializarConta }, { excluirUsuarioComDados, obterImpactoExclusaoUsuario }, express (+17 more)

### Community 28 - "graphify reference: extra exports and benchmark"
Cohesion: 0.22
Nodes (8): graphify reference: extra exports and benchmark, Step 6b - Wiki (only if --wiki flag), Step 7 - Neo4j export (only if --neo4j or --neo4j-push flag), Step 7a - FalkorDB export (only if --falkordb or --falkordb-push flag), Step 7b - SVG export (only if --svg flag), Step 7c - GraphML export (only if --graphml flag), Step 7d - MCP server (only if --mcp flag), Step 8 - Token reduction benchmark (only if total_words > 5000)

### Community 29 - "migrate-auth.js"
Cohesion: 0.25
Nodes (8): bcrypt, email, executar(), fs, lerMigracao(), nome, path, pool

### Community 30 - "ClimaPropriedade.jsx"
Cohesion: 0.43
Nodes (5): ClimaDashboard(), ClimaPropriedade(), CONDICOES, descreverClima(), formatarMedida()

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
Nodes (23): assinarContexto(), comAtor(), transacao(), validacaoEmail, { assinarContexto, transacao }, { consumirLimite }, criarTicket(), criarVerificacaoEmailService() (+15 more)

### Community 35 - "rls-isolamento.js"
Cohesion: 0.12
Nodes (20): { criarConfiguracaoBanco }, obterPoolAutenticacao(), { Pool }, { registrarErro }, assert, dominio, { obterPoolAutenticacao }, tabelas (+12 more)

### Community 36 - "ListaAnimais.jsx"
Cohesion: 0.18
Nodes (12): Producao, colunas, ListaAnimais(), limpar(), pesquisar(), colunas, IconButton(), Card() (+4 more)

### Community 37 - "Despesas"
Cohesion: 0.38
Nodes (5): Despesas(), limparFormulario(), recarregarDespesas(), salvarDespesa(), formatarDataSemFuso()

### Community 38 - "contextoRls.js"
Cohesion: 0.12
Nodes (20): climaService, { comAtor, comAtorSupabase, identidadeDaRequisicao }, criarConsultarClima(), { ErroClima }, { registrarErro }, comAtorSupabase(), { conferirPoliticaEmail }, { createHmac } (+12 more)

### Community 39 - "ControlePesagens.jsx"
Cohesion: 0.10
Nodes (18): ConfirmacaoExclusao(), descreverRegistro(), detalhesResumo(), formatarData(), ResumoImpactoExclusao(), ROTULOS_RESUMO, ControlePesagens(), carregar() (+10 more)

### Community 40 - "release-production.cjs"
Cohesion: 0.11
Nodes (23): assert, { Client }, cliPath(), { criarConfiguracaoPorUrl }, fs, {
  loadReleaseEnv,
  validateConfig,
  assertReleaseCheckout,
}, main(), path (+15 more)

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

### Community 47 - "check-restored-homologacao.cjs"
Cohesion: 0.10
Nodes (20): assert, {carregar}, fs, path, {root,output,localName,localClient,writeLocal}, {spawnSync}, localClient(), root (+12 more)

### Community 48 - "dependencies"
Cohesion: 0.11
Nodes (19): dependencies, bcryptjs, cors, dotenv, express, helmet, jsonwebtoken, pg (+11 more)

### Community 49 - "prepare-supabase-homologacao.cjs"
Cohesion: 0.05
Nodes (62): app, main(), main(), assert, { Client }, { criarConfiguracaoPorUrl }, inspecionar(), main() (+54 more)

### Community 50 - "DashboardConteudo.jsx"
Cohesion: 0.20
Nodes (9): itens, DashboardConteudo(), moeda(), aliases, caminhos, Icone(), IlustracaoModulo(), imagens (+1 more)

### Community 51 - "registrarEvento"
Cohesion: 0.15
Nodes (17): criarConfiguracaoCors(), normalizarOrigem(), obterOrigensPermitidas(), {
  normalizarOrigem,
  obterOrigensPermitidas,
}, origemDoReferer(), protegerContraCsrf(), { registrarEvento }, { consumirLimite } (+9 more)

### Community 52 - "008_criar_pesagens_desmamas.sql"
Cohesion: 0.23
Nodes (15): usuarios, propriedades, vacinas, desmamas, desmamas_referencias_consistentes_trg, lotes_movimentacao_consistente_trg, pesagens, pesagens_referencias_consistentes_trg (+7 more)

### Community 53 - "dependencies"
Cohesion: 0.18
Nodes (11): axios, dependencies, axios, react, react-dom, react-router-dom, @supabase/supabase-js, @supabase/supabase-js (+3 more)

### Community 54 - "ControleDesmama"
Cohesion: 0.24
Nodes (7): ControleDesmama(), abrirConclusao(), cancelar(), carregar(), concluir(), planejar(), salvar()

### Community 55 - "prepare-release-sources.cjs"
Cohesion: 0.14
Nodes (12): archive, assert, crypto, directory, extracted, fs, manifest, path (+4 more)

### Community 56 - "015_rls_autenticacao.sql"
Cohesion: 0.14
Nodes (9): bovitrack_seg.consumir_limite(), bovitrack_seg.contar_sessoes(), bovitrack_seg.credencial_login(), bovitrack_seg.rodar_refresh(), public.sessoes_refresh, public.sessoes_refresh_usados, public.usuarios, usuarios_email_alterado (+1 more)

### Community 57 - "email-feature-flag.js"
Cohesion: 0.17
Nodes (15): { app }, assert, check(), { comAtor, transacao }, crypto, dominio, fixture, flag() (+7 more)

### Community 58 - "vercel.json"
Cohesion: 0.50
Nodes (3): headers, rewrites, $schema

### Community 59 - "test-isolation.cjs"
Cohesion: 0.29
Nodes (6): assert, configResult, path, result, root, { spawnSync }

### Community 60 - "backup-restore-homologacao.cjs"
Cohesion: 0.18
Nodes (10): assert, { carregar, configuracaoAdmin, confirmarDestino }, { Client }, crypto, fs, { output, pgBin, ident, createLocalDatabase, writeLocal, fingerprint, securitySnapshot, postgresEnv }, path, { spawnSync } (+2 more)

### Community 61 - "receitas.js"
Cohesion: 0.05
Nodes (45): pool, { app, pool }, { app }, assert, bcrypt, confirmar(), executar(), criarConjunto() (+37 more)

### Community 62 - "014_rls_contexto.sql"
Cohesion: 0.18
Nodes (5): bovitrack_seg.chaves_contexto, bovitrack_seg.identidade_assinada(), bovitrack_seg.sessao_atual(), public.sessoes_refresh, public.usuarios

### Community 63 - "production-admin-source.cjs"
Cohesion: 0.20
Nodes (9): assert, attest(), { criarConfiguracaoPorUrl }, dotenv, fs, path, root, { spawnSync } (+1 more)

### Community 64 - "propriedadesRoutes.js"
Cohesion: 0.12
Nodes (16): {
  excluirPropriedadeComDados,
  obterImpactoExclusaoPropriedade,
}, express, { normalizarPaginacao, responderPagina, validarCamposPermitidos, normalizarTextoObrigatorio, normalizarNumeroFinito, normalizarEstado }, { registrarErro, registrarEvento }, { rotaComBanco }, router, { validarParametroId }, { alterarAtivoUsuario, criarUsuarioComum } (+8 more)

### Community 65 - "digest"
Cohesion: 0.67
Nodes (3): after, before, digest()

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
Cohesion: 0.12
Nodes (26): ResumoAnimal(), colunas, VacinacaoAnimal(), ROTULOS_TIPO, STATUS, TIPOS, RESUMO_INICIAL, ROTULOS_TURNO (+18 more)

### Community 80 - "Revisão de segurança e privacidade — 04/12/2026"
Cohesion: 0.17
Nodes (11): A01 — Segredo JWT fixo em exemplo público, A02 — Arquivos operacionais elegíveis para upload desnecessário, A03 — Caminhos pessoais e evidências operacionais no histórico, A04 — Scripts de manutenção podem registrar email administrativo, Achados e decisões, Cobertura e método, Limites e próximos passos, Material confidencial necessário preservado (+3 more)

### Community 81 - "Q: Quais componentes e estilos causam overflow e sobreposição no Dashboard do BoviTrack?"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: Quais componentes e estilos causam overflow e sobreposição no Dashboard do BoviTrack?, Source Nodes

### Community 82 - "VerificarEmail"
Cohesion: 0.47
Nodes (5): mensagemInicial(), VerificarEmail(), reenviar(), tratarFalha(), verificar()

### Community 83 - "transicoes.spec.js"
Cohesion: 0.24
Nodes (9): abrirMenu(), abrirRota(), animal, entrar(), headers, json(), preparar(), prepararFormularios() (+1 more)

### Community 84 - "verificacaoEmailRoutes.js"
Cohesion: 0.08
Nodes (29): verificacaoEmailObrigatoria(), conferirPoliticaEmail(), { obterPoolAutenticacao }, politicaEmail(), { verificacaoEmailObrigatoria }, express, limitarCadastro, limitarCadastroEmail (+21 more)

### Community 86 - "reachable"
Cohesion: 0.67
Nodes (3): reachable(), read(), resolveImport()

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
Nodes (12): Lucros, Lancamentos(), GraficoFinanceiro(), moeda(), PainelFinanceiro(), Distribuicao(), CATEGORIAS_SUGERIDAS, FILTROS_INICIAIS (+4 more)

### Community 125 - "public.validar_parentesco_animais"
Cohesion: 0.33
Nodes (4): public.validar_parentesco_animais(), public.animais, public.lotes, public.pesagens

### Community 127 - "009_seguranca_sessoes_rate_limit.sql"
Cohesion: 0.50
Nodes (3): public.limites_requisicao, public.sessoes_refresh_usados, public.sessoes_refresh

### Community 130 - "animais_lotes"
Cohesion: 0.67
Nodes (3): animais, animais_lotes, lotes

### Community 181 - "Vacinacoes"
Cohesion: 0.47
Nodes (4): Vacinacoes(), limparFormulario(), recarregarVacinacoes(), salvarVacinacao()

## Knowledge Gaps
- **861 isolated node(s):** `DEFAULT_PREFERENCES`, `DEFAULT_TUTORIAL_STATE`, `THEMES`, `TUTORIAL_STATUSES`, `animaisRoutes` (+856 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1122 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **49 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `main()` connect `prepare-supabase-homologacao.cjs` to `app.js`, `services/verificacaoEmail.js`, `contextoRls.js`, `security-hardening.js`, `migrate-to-supabase.js`, `impactoExclusao.js`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Why does `criarConfiguracaoPorUrl()` connect `migrate-to-supabase.js` to `release-production.cjs`, `security-hardening.js`, `backup-production-readonly.cjs`, `prepare-supabase-homologacao.cjs`, `production-admin-source.cjs`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **Why does `registrarErro()` connect `registrarErro` to `propriedadesRoutes.js`, `app.js`, `rls-isolamento.js`, `desmamasRoutes.js`, `contextoRls.js`, `vacinacoesRoutes.js`, `usuariosController.js`, `migrate-to-supabase.js`, `pool.js`, `validacoes.js`, `registrarEvento`, `usuariosRoutes.js`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **What connects `DEFAULT_PREFERENCES`, `DEFAULT_TUTORIAL_STATE`, `THEMES` to the rest of the system?**
  _861 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Configuracoes.jsx` be split into smaller, more focused modules?**
  _Cohesion score 0.055191256830601096 - nodes in this community are weakly interconnected._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.0735632183908046 - nodes in this community are weakly interconnected._
- **Should `test-supabase-isolated.cjs` be split into smaller, more focused modules?**
  _Cohesion score 0.10846560846560846 - nodes in this community are weakly interconnected._
## Estado do projeto e cobertura

Consulte [ESTADO_DO_PROJETO.md](ESTADO_DO_PROJETO.md) para cobertura, classificações, correções e limites.
