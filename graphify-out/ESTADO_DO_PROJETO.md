# Estado do mapa do BoviTrack

Base: 68738d859cc733d66c326918a93325cd370f355b; branch feat/carregamento-bovitrack. Atualizado em 2026-12-05T14:36:12.119Z. Há alterações locais descritas em project-audit.json; o SHA é a base, não um commit dessas alterações.

## Cobertura verificada

- 1979 nós e 3557 relações.
- 188/188 arquivos JavaScript/React cobertos.
- 28/28 arquivos SQL cobertos.
- 0 caminhos de origem ausentes; 0 arestas quebradas.

## Correções

- Import em node -e resolvido contra o cwd raiz: frontend/playwright.config.js.

## Classificação de uso

- frontend_ativo: 380 nós.
- backend_ativo: 299 nós.
- teste: 267 nós.
- legado_fora_do_runtime_principal: 33 nós.
- operacional: 471 nós.
- fora_dos_entrypoints_mapeados: 290 nós.
- compatibilidade_legada: 1 nós.
- documentacao: 113 nós.
- sql_migracao_ou_historico: 93 nós.
- sql_rollback_manual: 1 nós.
- sql_instalacao_supabase_auth: 31 nós.

frontend_ativo e backend_ativo indicam alcance estático a partir de frontend/src/main.jsx e backend/app.js por imports relativos. Isso não prova execução em produção. fora_dos_entrypoints_mapeados não significa código morto. comAtor permanece como compatibilidade legada, inclusive para testes. SQL de instalação, migrations e rollback são caminhos diferentes: não executar todos em sequência.

## Limites

A cobertura SQL confirma extração estática e presença das fontes; não prova extração de toda regra, grant, política ou corpo PL/pgSQL. Relações INFERRED continuam sendo hipóteses. Nenhum banco foi consultado ou alterado.

## Atualização reproduzível

Execute na raiz: node scripts/atualizar-graphify.cjs. Exige Graphify e tree-sitter-sql no ambiente da ferramenta. O comando mantém backup local e não altera a aplicação. Após sua conclusão, atualize o vault separadamente.
