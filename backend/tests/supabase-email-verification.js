const assert = require("node:assert/strict");
const { chromium, expect } = require("../../frontend/node_modules/@playwright/test");

module.exports = async function testarCadastroSupabase({
  requisitar, criarIdentidade, senhaConta, iniciarCadastroPendente, confirmarCadastroLocal,
  alterarDisponibilidadeAuth, frontendUrl, authUrl,
}) {
  let cenarios = 0;
  const conferir = () => { cenarios += 1; };
  const anonimo = await requisitar("/auth/me");
  assert.equal(anonimo.status, 401);
  conferir();
  const invalido = await requisitar("/auth/me", { token: "token-invalido" });
  assert.equal(invalido.status, 401);
  assert.equal(invalido.dados.codigo, "TOKEN_INVALIDO");
  conferir();

  const identidade = await criarIdentidade("Fixture de disponibilidade");
  alterarDisponibilidadeAuth(false);
  try {
    const indisponivel = await requisitar("/auth/me", { token: identidade.token });
    assert.equal(indisponivel.status, 503);
    assert.equal(indisponivel.dados.codigo, "AUTH_UNAVAILABLE");
    conferir();
  } finally {
    alterarDisponibilidadeAuth(true);
  }
  assert.equal((await requisitar("/auth/me", { token: identidade.token })).status, 200);
  conferir();
  const admin = await criarIdentidade("Admin da fixture", { admin: true });

  iniciarCadastroPendente();
  const email = "cadastro-pendente@example.test";
  const navegador = await chromium.launch();
  try {
    const pagina = await navegador.newPage({ reducedMotion: "reduce" });
    await pagina.goto(frontendUrl + "/cadastro");
    await pagina.getByLabel("Nome", { exact: true }).fill("Produtor pendente");
    await pagina.getByLabel("Email", { exact: true }).fill(email);
    await pagina.getByLabel("Senha", { exact: true }).fill(senhaConta);
    await pagina.getByLabel("Confirmar senha", { exact: true }).fill(senhaConta);
    const cadastro = pagina.waitForResponse((r) => r.url().startsWith(authUrl + "/auth/v1/signup") && r.request().method() === "POST");
    await pagina.getByRole("button", { name: "Criar conta", exact: true }).click();
    const resposta = await cadastro;
    assert.equal(resposta.status(), 200);
    assert.equal((await resposta.json()).access_token, undefined);
    await expect(pagina).toHaveURL(/\/login$/);
    await expect(pagina.getByRole("status")).toHaveText("Confira seu email para confirmar o cadastro.");
    conferir();

    const entrar = async () => {
      await pagina.getByLabel("Email", { exact: true }).fill(email);
      await pagina.getByLabel("Senha", { exact: true }).fill(senhaConta);
      await pagina.getByRole("button", { name: "Entrar", exact: true }).click();
    };
    await entrar();
    await expect(pagina.getByRole("alert")).toHaveText("Confirme seu email antes de entrar");
    await expect(pagina).toHaveURL(/\/login$/);
    conferir();

    // Simula somente a mudança de estado no provedor, sem enviar e-mail.
    confirmarCadastroLocal(email);
    const dashboard = pagina.waitForResponse((r) => r.url().endsWith("/dashboard") && r.status() === 200);
    await entrar();
    const cabecalhos = await (await dashboard).request().allHeaders();
    const sessao = await requisitar("/auth/me", { token: cabecalhos.authorization?.replace(/^Bearer /, "") });
    assert.equal(sessao.status, 200);
    assert.equal(sessao.dados.usuario.email, email);
    conferir();

    await pagina.addInitScript((id) => localStorage.setItem("bovitrack_preferences", JSON.stringify({
      tutorialByUser: { [id]: { status: "skipped", step: 0 } },
    })), sessao.dados.usuario.id);
    await pagina.goto(frontendUrl + "/minha-conta");
    await pagina.getByRole("button", { name: "Editar informações" }).click();
    const nomeEditado = "Titular editado";
    const novoEmail = "troca-pendente@example.test";
    await pagina.getByLabel("Nome", { exact: true }).fill(nomeEditado);
    await pagina.getByLabel("Email", { exact: true }).fill(novoEmail);
    const troca = pagina.waitForResponse((r) => r.url().startsWith(authUrl + "/auth/v1/user") && r.request().method() === "PUT");
    await pagina.getByRole("button", { name: "Salvar alterações" }).click();
    const respostaTroca = await troca;
    assert.equal(respostaTroca.status(), 200);
    const dadosTroca = respostaTroca.request().postDataJSON();
    assert.deepEqual(dadosTroca.data, { nome: nomeEditado });
    assert.equal(dadosTroca.email, novoEmail);
    await expect(pagina.getByText("Confira seus emails para confirmar a troca de endereço.")).toBeVisible();
    const contaEditada = await requisitar(`/usuarios/${sessao.dados.usuario.id}`, { token: admin.token });
    assert.equal(contaEditada.status, 200);
    assert.equal(contaEditada.dados.nome, nomeEditado);
    assert.equal(contaEditada.dados.email, email);
    assert.equal(contaEditada.dados.perfil, "usuario");
    conferir();
  } finally {
    await navegador.close();
  }
  console.log(`OK Supabase cadastro: ${cenarios} cenários`);
  return { verificacoes: cenarios };
};

if (require.main === module) require("./helpers/executar-caso-backend")("email-verification");
