# Confirmação de conta e recuperação de senha do BoviTrack

O frontend usa o Supabase Auth diretamente. O build do aplicativo não instala os modelos. Em **Authentication → Emails → Templates**, o assunto e o corpo são campos separados.

| Modelo | Assunto | Corpo | Retorno após a verificação |
| --- | --- | --- | --- |
| Confirm sign up | Confirme sua conta no BoviTrack | [confirmacao-conta.html](confirmacao-conta.html) | `/login` |
| Reset password | Redefina sua senha do BoviTrack | [recuperacao-senha.html](recuperacao-senha.html) | `/redefinir-senha` |

O [Supabase restringe a edição de modelos](https://supabase.com/docs/guides/auth/auth-email-templates#hosted-projects) em projetos Free criados a partir de 03/06/2026 com o serviço de envio padrão. Nesse caso, o painel e a API de gerenciamento bloqueiam a personalização. Verifique se a edição está disponível antes de testar o envio.

## Configuração por ambiente

1. Confira se o frontend e a API apontam para o mesmo projeto Supabase do ambiente. Use uma conta descartável e uma caixa de correio de teste na homologação.
2. Em **Authentication → URL Configuration**, confira a **Site URL** do frontend e autorize o endereço exato de retorno em **Redirect URLs**. Por exemplo, para desenvolvimento em `http://localhost:5173`, adicione `http://localhost:5173/redefinir-senha`. Se usar `127.0.0.1` ou outra porta, a origem é diferente. Em homologação ou produção, use o domínio HTTPS daquele ambiente seguido de `/redefinir-senha`. Preserve os retornos de cadastro e do Google.
3. Confirme o envio por e-mail, remetente, SMTP, limites e validade do link no Supabase. O contador da interface aguarda 60 segundos por reenvio para o último endereço na página. O provedor aplica os limites reais. Confira se o serviço de e-mail não reescreve ou abre o link antecipadamente.
4. Verifique se `/bovitrack-email.png` está disponível na Site URL. É uma cópia PNG da marca horizontal oficial para o cabeçalho do e-mail. O texto alternativo identifica o BoviTrack quando o cliente bloqueia imagens.
5. Guarde as versões anteriores. Confira **Sign In / Providers → Email → Email OTP expiration**. Os dois modelos informam 1 hora (3600 segundos). Se o prazo mudar, atualize ambos os textos. Salve cada assunto e HTML da tabela e confira os valores após recarregar. Preserve `{{ .ConfirmationURL }}` no botão para que o Supabase valide o link antes do retorno e `{{ .SiteURL }}` na imagem.
6. Faça um cadastro novo e confira o assunto, o corpo e o botão no e-mail recebido. Abra o link no mesmo perfil de navegador. O SDK trata o retorno em `/login` e pode iniciar a sessão automaticamente. Nesse caso, saia e teste o login por senha. A rota `/auth/callback` é exclusiva do Google.
7. Em `/recuperar-senha`, solicite a redefinição. Confira o segundo e-mail, a abertura de `/redefinir-senha` em outra aba, a expiração, a reutilização e a entrada com a nova senha. Confirme que a senha antiga deixou de funcionar e que o mesmo usuário mantém o acesso às suas propriedades. Confira separadamente as sessões abertas em outros aparelhos. Não registre links, tokens ou senhas nas evidências.

## Comportamento e limites

- O link usa [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow). Abra o link mais recente no mesmo perfil de navegador e dispositivo usados no pedido. Uma nova aba funciona. Um navegador embutido no aplicativo de e-mail pode exigir abrir o link no navegador original.
- O SDK de recuperação tem armazenamento próprio em memória. O verificador PKCE mais recente é transferido pelo armazenamento local do navegador. A aplicação usa o formato de chave de verificador do SDK 2.120.0, com o sufixo `-code-verifier`. Antes de atualizar a dependência, valide novamente o retorno em outra aba e a coexistência com Google.
- O formulário exige a troca do código pelo Supabase e um retorno de recuperação. Uma sessão normal do painel não é aceita. O formulário dura no máximo dez minutos após a troca, limitado também pela expiração da sessão. Recarregar a tela requer novo link. O prazo do link no e-mail é uma configuração separada no provedor.
- O medidor de força é orientativo. O formulário exige no mínimo oito caracteres e senhas coincidentes. O Supabase aplica a política adicional do projeto.
- Após a troca de senha, o frontend solicita o encerramento da sessão temporária com escopo local, descarta os dados da recuperação e exige novo login. Se não houver confirmação do servidor, a tela avisa. Isto não comprova a invalidação imediata de todo token existente em outros dispositivos.
- Para testes locais sem envio de e-mail, rode `npm --prefix frontend run test:transicoes -- recuperacao-senha.spec.js`. O servidor de teste usa domínios fictícios e as respostas de autenticação são simuladas. O servidor de desenvolvimento normal usa o Supabase configurado e pode enviar e-mails reais.

Referências do Supabase sobre [recuperação](https://supabase.com/docs/guides/auth/passwords), [modelos de e-mail](https://supabase.com/docs/guides/auth/auth-email-templates) e [limites](https://supabase.com/docs/guides/auth/rate-limits).
