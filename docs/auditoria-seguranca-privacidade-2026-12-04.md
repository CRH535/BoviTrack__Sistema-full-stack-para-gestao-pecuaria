# Revisão de segurança e privacidade — 04/12/2026

Revisão local do worktree `carregamento-bovitrack`, na branch `feat/carregamento-bovitrack`, commit de referência `f2be9d976c00199e91ac4053e05e2a38a0072af9`. O diretório foi confirmado com `Get-Location` e Git. Havia alterações anteriores em backend, frontend, testes, runner e grafo, além de documentação e um hook novos. Elas foram preservadas por comparação SHA-256 com o inventário inicial.

O conector GitHub confirmou que o repositório é **público**, com branch padrão `main`. A referência local `origin/main` apontava para o mesmo commit. Isso não confirma a branch configurada na Vercel nem o código efetivamente executado em produção. Não houve commit, push, deploy, mudança de visibilidade, migration, consulta ao banco ou alteração de serviços externos nesta revisão.

## Cobertura e método

- Inventário inicial: 8.002 arquivos; 316 versionados presentes, 3 não versionados não ignorados e 7.683 ignorados. Destes, 7.370 eram arquivos de dependências. Foram examinados conteúdo, assinaturas de segredos, consumidores e regras de inclusão; extensões não determinaram remoções.
- Histórico por refs/reflogs: 84 commits, 2.778 objetos e 1.907 blobs. A leitura adicional de todos os objetos locais cobriu 2.975 objetos e 2.008 blobs, incluindo 101 blobs sem referência. Nenhum histórico foi reescrito, podado ou enviado a terceiros.
- Foram revisados os exemplos de configuração, manifests, locks, CI, regras Git/Vercel, documentos atuais e candidatos históricos, scripts de operação/backup, SQL de instalação, migrations, RLS, grants, rollbacks, testes, fixtures, saída Vite, snapshots e caches do grafo.
- Foram examinadas as 18 capturas de tela de `outputs/` e `frontend/test-results/`, em painel e com ampliação de exemplos administrativos e de verificação de email. Os dados visíveis correspondem às fixtures; as capturas de produção mostram o login sem credenciais preenchidas.
- O ZIP embutido em `frontend/playwright-report/index.html` foi descomprimido em memória: seis entradas JSON, sem correspondência com os segredos conhecidos ou assinaturas de tokens secretos. Não foi executado o conteúdo.
- Não foram localizados PDFs, planilhas, dumps ou arquivos compactados independentes no conteúdo próprio inventariado ou nos caminhos históricos alcançáveis. Dependências e imagens binárias não recebem a mesma garantia de interpretação que textos; houve busca binária por segredos conhecidos. Nos dois assets JPG/PNG de capa não foram identificados campos GPS pelo leitor de metadados utilizado.
- Não foram executados scripts administrativos, scripts de provisionamento/manutenção/publicação ou SQL encontrados. A execução limitou-se às ferramentas de leitura, analisadores temporários escritos para a auditoria e comandos de validação explicitamente solicitados, após revisão do seu comportamento.

## Achados e decisões

### A01 — Segredo JWT fixo em exemplo público

**Prioridade alta caso tenha sido reutilizado.** Localização inicial: `backend/.env.example:47`; após a correção, `JWT_SECRET` vazio em `:49`. O valor tinha formato de segredo utilizável, em vez de um placeholder identificável.

Exposição: arquivo versionado, presente no histórico do repositório público. Evidências sem o valor:

| Objeto Git | Localização |
| --- | --- |
| `dd26088788ee517d71d166cdc2a8c0798591d150` | `backend/.env.example:47`, inclusive no commit de referência |
| `35610c4b67a47adedff1203d38959822de216078` | versão anterior de `backend/.env.example:40` |
| `6b040eb495d6e5df28c678347061653e6e4a203c` | objeto local sem referência, conteúdo de exemplo, linha 45 |

Qualquer leitor pode recuperar o segredo nas versões públicas. Em instalação que o reutilize para assinar tokens, o leitor conhece a chave de assinatura. O fluxo legado de verificação usa `JWT_SECRET` em `backend/services/verificacaoEmail.js:31–41`; conhecer essa chave elimina sua confidencialidade, mas não comprova sozinho uma exploração completa, pois existem verificações adicionais. A autenticação atual por Supabase usa outro fluxo. Não foi constatado que esse valor esteja em produção ou no `.env` atual.

**Correção local:** substituído por campo vazio, com orientação de geração independente e aviso de que o valor anterior é público. O arquivo necessário foi mantido. O exemplo não pode mais ser copiado como uma configuração pronta do fluxo legado; esse fluxo exige configuração própria.

**Pendência:** identificar todos os ambientes que copiaram esse valor e rotacionar `JWT_SECRET` nesses ambientes, coordenando a invalidação dos tokens dependentes. Não basta corrigir o exemplo. Uma limpeza de histórico, se desejada, deve ser uma operação separada, após rotação, com revisão de branches, tags, clones e forks. Nada disso foi executado.

### A02 — Arquivos operacionais elegíveis para upload desnecessário

**Prioridade média, defesa preventiva de publicação.** Localizações: `.vercelignore:1–11` original, diretórios `backend/scripts/`, `backend/database/migrations/`, `backend/database/supabase/`, `backend/database/rollback/`, `docs/`, `scripts/` e `release/`. Não havia `.vercelignore` próprio em frontend/backend. As regras antigas já excluíam `.env*`, grafo e outputs, mas deixavam documentação e SQL administrativo elegíveis em contextos de upload.

Risco concreto: disponibilizar a pessoas com acesso às fontes de deployment material administrativo e procedimentos que o runtime não utiliza, ampliando a distribuição sem necessidade. **Elegibilidade para upload não prova que arquivos foram enviados ou servidos publicamente.** Não foi demonstrado vazamento HTTP desses arquivos. Identificadores e arquitetura não substituem autenticação e não concedem acesso sozinhos.

**Correção local:** regras explícitas na raiz e novas regras relativas aos Root Directories `frontend` e `backend`. Foram excluídos do upload os diretórios operacionais identificados, ambientes, relatórios e saídas locais. No frontend, `tests/icons.test.js` continua incluído porque é chamado pelo prebuild e lê fontes/assets. No backend, módulos de configuração, pools, contexto RLS, rotas e serviços continuam incluídos. Nenhum SQL ou script foi removido do checkout ou do histórico.

**Impacto:** testes de integração e operações administrativas devem usar o checkout ou pacote operacional apropriado; não o pacote do runtime. Releases já materializados em `outputs/` permanecem inalterados, inclusive seus manifests; não herdam estas correções. Uma publicação futura precisa materializar novamente a versão revisada. A ordem de rollout e os pré-requisitos do banco não foram alterados.

### A03 — Caminhos pessoais e evidências operacionais no histórico

**Prioridade baixa, privacidade e distribuição.** Caminhos de perfil local aparecem em versões históricas de `BOVITRACK_REFORMULACAO_VISUAL.md:66`, `CORRECAO_VULNERABILIDADES_NPM.md:13,113,153`, `DEPLOY_PRODUCAO_BOVITRACK.md:19`, `HOMOLOGACAO_RLS_BOVITRACK.md:61` e arquivos antigos `.graphify_python`/`.graphify_root`. Os documentos citados não estão mais no estado atual. Não foram reproduzidos os valores pessoais.

Qualquer leitor das versões públicas pode conhecer partes do layout local e usá-las para reconhecimento ou engenharia social. Isso não entrega acesso ao computador. Autores e emails de commits também são metadados acessíveis no Git; não foram reproduzidos nem alterados.

No estado local, `.git:1`, `graphify-out/.graphify_root:1` e `outputs/admin-deploy-path.txt:1` contêm referências locais. O primeiro sustenta o worktree; os demais registram a origem do grafo/snapshot. Foram preservados por uso real ou dúvida sobre dependências externas. Grafo/outputs já estavam excluídos da publicação. Remover documentos atuais não apaga os registros históricos.

**Pendência:** decidir separadamente se vale sanitizar caminhos históricos. Em novos relatos, preferir caminhos relativos. Não reescrever a autoria nem o histórico incidentalmente.

### A04 — Scripts de manutenção podem registrar email administrativo

**Prioridade baixa; risco prospectivo de logs.** `backend/scripts/migrate-auth.js:39–42,62–73` compõe mensagens com email administrativo e escreve mensagens de erro no terminal. O email vem da configuração/banco, não é uma credencial fixa embutida no script. Não foi encontrado um log local com esse dado real.

Quem receber o log de uma execução pode conhecer um identificador pessoal de conta. O script é necessário ao provisionamento legado e pode atualizar a senha de administrador; não foi executado, removido ou modificado. A nova exclusão impede seu envio no pacote de runtime.

**Recomendação pendente:** mascarar identificadores e padronizar erros administrativos antes de compartilhar logs de futuras operações. Não publicar logs brutos. A sanitização existente em `backend/utils/log.js` foi preservada; ela não cobre automaticamente todo `console.log` dos scripts administrativos.

## Material confidencial necessário preservado

| Arquivo/grupo e localização | Classificação e decisão |
| --- | --- |
| `backend/.env:8,12` | URI PostgreSQL com credencial e chave secreta Supabase. Apenas local e ignorado; necessário ao ambiente. Comparação literal da URI, componente de senha e chave contra todos os 2.008 blobs não encontrou essas credenciais. Também não apareceram em outros arquivos próprios locais ou nos bundles examinados. Preservado sem alteração. Isso não prova ausência em outros computadores, logs remotos ou conversas; validade e permissões das credenciais não foram exercitadas. |
| `backend/.env` — TLS e login | Configurado com `verify-full` e CA. O nome de login não corresponde ao padrão administrativo `postgres`; não houve consulta de grants/atributos para comprovar sua limitação real. A URI aponta para fora de loopback, apesar do comentário local anterior à variável mencionar um endereço reservado de teste. Não confiar nesse comentário para autorizar testes/escritas. Arquivo preservado. |
| `frontend/.env:1–3` e `frontend/src/auth/supabase.js:3–14` | API URL, URL Supabase e chave publicável. A chave publicável pode estar no navegador; não é chave secreta. Nenhum segredo de backend foi encontrado no conjunto de variáveis frontend. Preservados. |
| `backend/.env.example`, `frontend/.env.example`, `release/production-config.example` | Modelos necessários. Além da correção A01, campos secretos permanecem vazios ou placeholders; não foi confundido certificado CA público com chave privada. |
| `backend/database/` | Schema, migrations, grants, políticas RLS e rollback necessários à manutenção/recuperação. O rollback reduz proteções quando executado e exige o procedimento apropriado; não é motivo para apagá-lo. Foram preservadas todas as 21 migrations e os SQL existentes. |
| `backend/database/supabase/conectar-api-auth.sql:15–26,38–93` | Role sem login/BYPASSRLS, funções privilegiadas em schema restrito, checagens de ator/sessão e revogações de PUBLIC/anon/authenticated. Não se concluiu que todo SECURITY DEFINER seja vulnerável. Nada foi aplicado ou alterado. |
| `scripts/production-admin-source.cjs:10–23`, `scripts/supabase-homologacao.json:2–9` | Identificadores de projeto, região, host de pooler, roles e marcador de ambiente; detalhes operacionais, sem senha. Usados por guardas para impedir destino incorreto. Preservados; ocultá-los não substitui permissões. |
| `scripts/backup-production-readonly.cjs`, `scripts/windows-private-store.cjs` e executores de release | Ferramentas necessárias; separação de credenciais, TLS, leitura da origem e armazenamento privado/DPAPI foram inspecionados estaticamente. Não comprovam segurança de uma execução real. O backup usa arquivo transitório de senha antes de `initdb`, em diretório com ACL privada; o sufixo DPAPI desse arquivo não significa cifragem nessa etapa. Nenhuma dessas operações foi executada. |
| `.github/workflows/ci.yml:8–29` e testes/fixtures | Senha fixa do PostgreSQL descartável em loopback e valores simulados identificados pelo uso. Não são, por si, credenciais de produção. CI com `contents: read` e checkout sem persistir credenciais. Mantidos. |
| `outputs/`, `frontend/test-results/`, `frontend/playwright-report/` | Evidências locais ignoradas, screenshots com fixtures e snapshots com manifests. Sem segredo conhecido encontrado; utilidade para rastreabilidade e investigação. Mantidos integralmente, fora da publicação. Metadados de deploy locais foram lidos como evidência histórica, não como confirmação de produção atual. |
| `graphify-out/` e `.codex/` | Ferramentas/grafo de navegação, incluindo alterações anteriores do usuário. Mantidos byte a byte. Não foram alterados arquivos de código; não houve necessidade de reconstruir o grafo. A consulta Graphify foi executada. |
| Assets, dependências e lockfiles | Consumidores e imports preservados. Emails de autores/licenças de bibliotecas não foram classificados automaticamente como dados de usuários do BoviTrack. Há dependências antigas no histórico; nenhuma foi apagada ou atualizada. |
| `README.md` e `docs/administracao-validacao.md` | Documentação funcional e evidência do trabalho existente. Sem segredo real identificado nesses textos atuais. Mantidos; não incluídos no runtime pelas novas regras. |

**Lixeira:** nenhum arquivo movido. Não houve item atual comprovado simultaneamente dispensável e sensível. O arquivo necessário com segredo fixo foi corrigido pontualmente; credenciais locais necessárias e evidências úteis foram preservadas. Nenhum arquivo foi excluído permanentemente.

## Validação após as correções

| Verificação | Resultado observado |
| --- | --- |
| `npm run lint --prefix frontend` | Aprovado. |
| `npm test --prefix frontend` | 10 testes aprovados. Aviso experimental do Node sobre localStorage, sem falhas. |
| `npm run test:auth:supabase --prefix backend` | 1 teste aprovado, com HTTP/Auth simulados em loopback e PostgreSQL indisponível; não escreve no banco real. Inclui casos de autenticação recente. |
| `npm run build --prefix frontend -- --outDir <diretorio-temporario-da-auditoria>/build` | Aprovado; prebuild com 2 testes de ícones aprovado. Saída fora do checkout, preservando `frontend/dist`. Avisos de chunk acima de 500 kB e diretório externo; não são comprovação de vulnerabilidade. |
| `npm audit --json --prefix backend` / frontend | Zero vulnerabilidades reportadas em ambos nesta consulta. Não houve atualização automática de dependências. |
| Manifesto local segundo os `.vercelignore` de cada módulo | 54 arquivos backend e 120 frontend incluídos no inventário sem dependências instaladas; exclusões esperadas verificadas. Não é manifesto real gerado por um deployment da Vercel. |
| Imports no conjunto elegível | 142 referências relativas backend e 296 frontend resolvidas; módulos/fontes/assets necessários presentes. Parâmetros de assets Vite foram considerados. |
| Bundle novo e `frontend/dist` existente | 64 arquivos em cada, nenhum source map e nenhuma correspondência literal com os segredos conhecidos, incluindo o JWT antigo. Também houve busca por assinaturas de tokens. URLs e chave publicável não foram tratadas como segredo. |
| Preservação | Os 632 arquivos próprios inicialmente inventariados continuam presentes; somente `.vercelignore` e `backend/.env.example` tiveram conteúdo alterado. Novos arquivos: dois `.vercelignore` de módulo e este relatório. Alterações anteriores, `.env`, snapshots, screenshots, migrations e grafo intactos. |
| `git diff --check` nos arquivos versionados corrigidos | Aprovado. Branch e commit mantidos; índice Git não foi alterado. |

## Limites e próximos passos

1. Rotacionar o JWT antigo somente nos ambientes em que tiver sido reutilizado. Sua exposição pública está confirmada; sua utilização atual não. Não foi encontrada evidência que obrigue a revogar a chave secreta Supabase ou senha PostgreSQL atuais nesta varredura. Se houver evidência externa de exposição, a rotação deve ser coordenada separadamente.
2. Considerar tornar o repositório privado, se a intenção for limitar a distribuição futura do código e da documentação proprietária. Retirar documentação de um repositório público não impede cópia do código nem desfaz clones/forks já obtidos. Isso é uma decisão de proteção intelectual e distribuição, distinta de corrigir autorização e isolamento. A visibilidade não foi alterada.
3. Avaliar limpeza de histórico separadamente, após rotação e inventário dos consumidores. Não foi realizada busca remota em forks, caches, branches não disponíveis localmente ou históricos de deployments. Objetos sem referência encontrados no armazenamento local não foram presumidos públicos.
4. Testes que escrevem em PostgreSQL, suites E2E e scripts de isolamento/provisionamento foram deliberadamente omitidos para respeitar a proibição de executar SQL/scripts encontrados e evitar o banco real. Não houve validação atual de isolamento com dois usuários no banco, de grants, RLS instalada, entrega de email ou Admin API hospedada. Os controles não foram modificados nesta revisão.
5. Não houve acesso às configurações/variáveis de produção da Vercel nem tentativa de autenticação com credenciais reais. As novas regras foram validadas localmente; configurações remotas, arquivos efetivamente enviados/servidos e o fluxo completo exigem homologação/publicação autorizada em outra execução.
6. Busca de segredos por padrões, comparação literal e revisão dirigida não demonstra ausência de todo segredo, dado pessoal ou falha de aplicação. Material cifrado, conteúdo visual e dependências têm limitações próprias. Nenhuma conclusão de que o sistema esteja seguro decorre desta revisão ou da retirada de conteúdo.

## Referências de interpretação

- [Repositório GitHub](https://github.com/CRH535/BoviTrack__Sistema-full-stack-para-gestao-pecuaria): visibilidade consultada pelo conector autorizado nesta execução.
- [Supabase: API keys](https://supabase.com/docs/guides/getting-started/api-keys): distinção entre chave publicável e chave secreta.
- [Vercel: exclusões de deployment](https://vercel.com/docs/deployments/vercel-ignore): `.vercelignore`, upload de fontes e precedência do arquivo por projeto em monorepos. Upload e conteúdo servido não foram equiparados nesta auditoria.
