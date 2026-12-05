# Administração de contas — correção local

Referência: `f2be9d976c00199e91ac4053e05e2a38a0072af9`, branch `feat/carregamento-bovitrack`.

## Comportamento

- A identidade continua no Supabase Auth. O servidor consulta `getUser`, usa apenas `app_metadata.bovitrack_perfil` para o perfil e confere a sessão/perfil no PostgreSQL com a role `bovitrack_api`. UUIDs de contas continuam separados dos IDs inteiros do domínio.
- Criação, edição e ativação usam a Admin API somente no backend. Ausência de chave, chave rejeitada, falha de conexão ou erro inesperado do provedor retornam HTTP 503 com `ADMIN_AUTH_INDISPONIVEL`. Não se devolvem mensagens internas do Supabase.
- Outros códigos: `EMAIL_DUPLICADO` (409), `DADOS_INVALIDOS` (400), `SEM_PERMISSAO` (403), `USUARIO_NAO_ENCONTRADO` (404), `CONFIRMACAO_INVALIDA` (400) e `REAUTENTICACAO_NECESSARIA` (403).
- A exclusão exige prévia carregada e texto exato `EXCLUIR`; o DELETE envia `{ "confirmacao": "EXCLUIR" }`. Falha na prévia oferece recarga; falha no envio mantém a prévia e exige digitar a confirmação novamente.
- A exclusão permanece na transação PostgreSQL existente, incluindo a conta Auth e as sessões. Não foi trocada por uma sequência de chamadas remotas à Admin API, que perderia a atomicidade.
- Reautenticação ocorre na própria `/usuarios`, com o email da conta atual fixado. Login por senha, botão **Retomar operação**, nova prévia e nova confirmação são etapas distintas. Nenhum DELETE é repetido automaticamente. Ativação/desativação também pede confirmação ao retomar.
- O limite continua em 900 segundos desde o evento `password` de `amr`. `iat` recente e `token_refresh` não renovam esse prazo. Envios ficam bloqueados durante a operação e a lista é relida do servidor após sucesso.

## Validação reproduzível

```powershell
npm run test:auth:supabase --prefix backend
node scripts/test-supabase-isolated.cjs
npm test --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
npm run test:transicoes --prefix frontend
```

O runner exige PostgreSQL dedicado em loopback, por padrão `postgresql://postgres@127.0.0.1:55432/postgres`; permite outra URL local em `BOVITRACK_TEST_POSTGRES_URL`. Ele cria e remove somente seu banco e login descartáveis e não usa as credenciais Supabase do `.env`.

Usa Express, SDK Supabase e PostgreSQL reais, com Auth/Admin HTTP simulados em loopback. Um administrador e dois produtores com propriedades distintas exercitam listagem, criação, edição, duplicidade, validação, desativação/reativação, chave ausente, indisponibilidade, acesso negado, proteção administrativa e sessão antiga/refresh. Há dados nos onze módulos do domínio; o teste compara todos os registros após rollback forçado e confirma a preservação integral do segundo produtor após a exclusão do primeiro. Testa exclusão sem dados e confirmações ausentes/incorretas.

No Chromium/Playwright, desktop 1366×900 e celular 390×844 cobrem senha incorreta, novo login, retorno mantido em `/usuarios`, retomada explícita, falha/recarga da prévia, sessão envelhecida no DELETE, confirmação exata e nova tentativa após erro de envio. O resultado final do DELETE nesses cenários de recuperação é simulado no navegador; as exclusões reais são exercitadas separadamente pela API no PostgreSQL descartável. Screenshots locais ficam em `outputs/admin-*.png`.

Não houve teste contra o Auth hospedado nem uso de chave secreta real. A homologação com a chave do projeto continua necessária. Os testes não comprovam a configuração atual da Vercel de produção.

Resultados em 04/12/2026: integração isolada aprovada, dois cenários de administração Playwright aprovados (um por viewport), 14 testes de transições aprovados, 10 testes unitários do frontend aprovados, teste de autenticação do backend aprovado (incluindo os seis casos de autenticação recente), lint e build aprovados. O erro `P0001` no log da integração é a falha induzida para provar rollback. Os erros de importação/API/logout da suíte de transições são falhas deliberadas dos testes de recuperação. O build conserva o aviso de chunk acima de 500 kB.

## Configuração de homologação e produção (não executada)

1. Antes de qualquer alteração remota, conferir branch/commit aprovados, projeto Vercel **bovitrack-api**, ambiente de destino e projeto Supabase indicado por `SUPABASE_URL` e `DATABASE_URL`. Frontend e API precisam apontar para o mesmo projeto Auth. Confirmar também a branch de produção vigente; ela não foi consultada remotamente nesta correção.
2. No dashboard desse projeto Supabase, abrir **Settings → API Keys** e obter/criar uma **secret key** `sb_secret_...`. Ela precisa pertencer ao mesmo projeto da URL e da chave publicável. O prefixo da chave não prova esse vínculo; confirmar pela origem no dashboard e por operações reais na homologação. Não colocar a chave no chat, código, logs ou frontend.
3. Na homologação, salvar `SUPABASE_SECRET_KEY` exclusivamente no backend (`backend/.env` ignorado pelo Git, ou variável Secret do ambiente de homologação da API). Usar os valores de URL/chaves/banco correspondentes ao ambiente. Não copiar a chave para nenhuma variável `VITE_*`.
4. Após autorização separada, em Vercel → **bovitrack-api → Settings → Environment Variables**, criar `SUPABASE_SECRET_KEY` como **Secret**, limitada ao ambiente **Production**. Não adicioná-la ao projeto frontend. Preview/homologação devem ter seus valores próprios e escopo explícito.
5. A nova variável só é consumida por um novo deployment. Publicação/redeploy depende de autorização separada. Não executar migrations para resolver uma chave ausente. Confirmar a configuração do schema Auth e da role existente sem alterar grants/RLS.
6. Antes de promover, homologar com contas fictícias autorizadas: criar/listar/editar, duplicidade, desativar/reativar, sessão antiga, login por senha e exclusão com dados. Conferir o estado no servidor e a preservação do outro produtor. Depois da publicação autorizada, repetir o fluxo permitido no destino; READY/health isolados não comprovam a Admin API.

Referências oficiais: [chaves Supabase](https://supabase.com/docs/guides/api/api-keys), [Admin createUser](https://supabase.com/docs/reference/javascript/auth-admin-createuser), [variáveis Vercel](https://vercel.com/docs/environment-variables), [Secret variables](https://vercel.com/docs/environment-variables/sensitive-environment-variables).

Nenhuma migration foi criada/alterada; não houve commit, push, publicação nem mudança na Vercel de produção.
