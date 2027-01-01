import { expect, test } from "@playwright/test";

test.use({ timezoneId: "America/Sao_Paulo" });

const fazenda = { id: 1, nome: "Fazenda de teste", cidade: "Campinas", estado: "SP", area: 10 };
const rota = "/animais/importar";
const efeito1 = { aceite: "a".repeat(64), brinco: "0012", tipo: "PESO_ATUAL", pesoAtual: null,
  pesoPrevisto: 350, origem: "CADASTRO", avisos: [], exigeAceite: true };
const efeito2 = { aceite: "b".repeat(64), brinco: "0013", tipo: "PESO_ATUAL", pesoAtual: 300,
  pesoPrevisto: 420, origem: "PESAGEM", avisos: ["Peso futuro"], exigeAceite: true };
const plano = {
  operacao: "op-teste", revisao: 4, plano: "c".repeat(64), apresentacao: "d".repeat(64), estado: "AGUARDA_CONFIRMACAO",
  lotes: 2, condicoes: { interrupcao: "Se a importação parar, os lotes concluídos serão mantidos." },
  totais: { novos: 2, pesagens: 1, vacinacoes: 0, ignorados: 0, referencias: 0, efeitos: 2, aceitesObrigatorios: 2 },
  expiraEm: new Date(Date.now() + 3_600_000).toISOString(),
  pagina: { numero: 1, registros: [{ idLocal: "novo-0012", tipo: "animal", brinco: "0012",
    dados: { nome: "Lua", especie: "Bovino", peso: 350 }, motivos: [] }], efeitos: [efeito1] },
};

async function ambiente(page, { perderResposta = false } = {}) {
  const usuario = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", email: "teste@example.test", aud: "authenticated",
    role: "authenticated", user_metadata: { nome: "Conta de teste" },
    app_metadata: { bovitrack_perfil: "usuario" }, created_at: "2026-01-01T00:00:00Z" };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const b64 = valor => Buffer.from(JSON.stringify(valor)).toString("base64url");
  await page.addInitScript(({ user, token, expira }) => {
    localStorage.setItem("bovitrack_preferences", JSON.stringify({ tutorialByUser: { [user.id]: { status: "skipped", step: 0 } } }));
    localStorage.setItem("bovitrack-supabase-auth.bovitrack.test", JSON.stringify({ user, access_token: token,
      expires_at: expira, refresh_token: "fixture", token_type: "bearer", expires_in: 3600 }));
  }, { user: usuario, token: [b64({ alg: "HS256", typ: "JWT" }), b64({ exp, sub: usuario.id }), "fixture"].join("."), expira: exp });
  let aceiteFalhou = false;
  let reciboSalvo = false;
  let revisaoAberta = null;
  const envios = [];
  const headers = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, PUT, OPTIONS", "access-control-allow-headers": "*" };
  await page.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.hostname === "127.0.0.1" && req.method() === "GET") return route.continue();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.hostname === "auth.bovitrack.test") return route.fulfill({ headers, json: usuario });
    if (url.hostname !== "api.bovitrack.test") return route.abort();
    const path = url.pathname;
    if (req.method() === "GET" && path === "/propriedades") return route.fulfill({ headers, json: [fazenda] });
    if (req.method() === "POST" && path === "/propriedades/1/importacao/conferir") {
      const itens = req.postDataJSON().itens;
      return route.fulfill({ headers, json: { itens: itens.map(item => ({ idLocal: item.idLocal, tipo: item.tipo,
        codigo: "BRINCO_NAO_ENCONTRADO", cadastro: { codigo: "NOVO_CANDIDATO", referenciaTemporaria: item.idLocal,
          pendencias: [], comparacoes: [] } })), escopoPrevisao: "REQUISICAO_ATUAL", previsoesPeso: [] } });
    }
    if (req.method() === "POST" && path === "/propriedades/1/importacao/plano/parte") {
      return route.fulfill({ headers, json: { resumo: req.postDataJSON().fotografia } });
    }
    if (req.method() === "POST" && path === "/propriedades/1/importacao/plano/abrir") {
      revisaoAberta = req.postDataJSON().revisao;
      return route.fulfill({ headers, json: { id: plano.operacao, revisao: revisaoAberta } });
    }
    if (req.method() === "PUT" && path.startsWith(`/propriedades/1/importacao/plano/${plano.operacao}/partes/`)) return route.fulfill({ headers, json: {} });
    if (req.method() === "POST" && path === `/propriedades/1/importacao/plano/${plano.operacao}/fechar`) return route.fulfill({ headers, json: { ...plano, revisao: revisaoAberta } });
    if (req.method() === "GET" && path.endsWith("/paginas/2")) return route.fulfill({ headers, json: {
      operacao: plano.operacao, revisao: revisaoAberta, plano: plano.plano, numero: 2,
      registros: [{ idLocal: "novo-0013", tipo: "pesagem", brinco: "0013", dados: { peso_kg: 420, data_pesagem: "2026-12-15", metodo: "Balança" }, motivos: [] }], efeitos: [efeito2],
    } });
    if (req.method() === "POST" && path.endsWith("/desafio")) return route.fulfill({ headers, json: { desafio: "desafio-teste", expiraEm: "2027-01-01T00:00:00.000Z" } });
    if (req.method() === "POST" && path.endsWith("/aceite")) {
      envios.push(req.postDataJSON());
      if (perderResposta && !aceiteFalhou) {
        aceiteFalhou = true;
        return route.fulfill({ status: 504, headers, json: { mensagem: "Resposta indisponível" } });
      }
      reciboSalvo = true;
      return route.fulfill({ headers, json: { estado: "CONFIRMADA", operacao: plano.operacao,
        revisao: revisaoAberta, plano: plano.plano, apresentacao: plano.apresentacao,
        confirmadaEm: "2026-12-30T15:00:00.000Z" } });
    }
    if (req.method() === "GET" && path.endsWith("/aceite")) return route.fulfill({ headers, json: reciboSalvo ? {
      estado: "CONFIRMADA", operacao: plano.operacao, revisao: revisaoAberta, plano: plano.plano,
      apresentacao: plano.apresentacao, confirmadaEm: "2026-12-30T15:00:00.000Z",
    } : { estado: "AGUARDA_CONFIRMACAO", operacao: plano.operacao, revisao: revisaoAberta, confirmadaEm: null } });
    return route.fulfill({ headers, status: 404, json: {} });
  });
  return { envios };
}

async function abrirPlano(page) {
  await page.goto(rota);
  const outros = Array.from({ length:199 },(_,i)=>`T${i};Animal ${i+1};Bovino;F;`);
  await page.getByLabel("Lista do rebanho").fill(["Animais","Brinco;Nome;Espécie;Sexo;Peso",
    "0012;Lua;Bovino;F;350",...outros,"0013;Sol;Bovino;M;420"].join("\n"));
  await page.getByRole("button", { name: "Analisar lista" }).click();
  await expect(page.getByRole("heading", { name: "Prévia da lista" })).toBeFocused();
  await page.locator(".importacao-previa tbody tr").first().getByRole("button",{ name:"Editar" }).click();
  await page.getByLabel("Nome",{ exact:true }).fill("Lua revisada");
  await page.getByRole("button",{ name:"Aplicar alterações" }).click();
  await page.getByRole("button",{ name:"Conferir alterações" }).click();
  await page.getByRole("button", { name: "Preparar plano definitivo" }).click();
  await expect(page.getByRole("heading", { name: "Plano definitivo da importação" })).toBeFocused();
  await page.getByRole("button", { name: "Preparar plano" }).click();
  await expect(page.getByText("Peso previsto · brinco 0012")).toBeVisible();
}

test("exige todas as partes e os aceites, mostra o plano e preserva a prévia ao voltar", async ({ page }) => {
  await ambiente(page);
  await abrirPlano(page);
  await expect(page.getByRole("heading", { name: "Animal · brinco 0012" })).toBeVisible();
  const confirmar = page.getByRole("button", { name: "Confirmar autorização do plano" });
  await expect(confirmar).toBeDisabled();
  await page.getByRole("button", { name: "Próxima parte" }).click();
  await expect(page.getByText("Peso previsto · brinco 0013")).toBeVisible();
  await page.getByLabel("Aceito este efeito").check();
  await page.getByRole("button", { name: "Parte anterior" }).click();
  await page.getByLabel("Aceito este efeito").check();
  await expect(confirmar).toBeEnabled();
  await page.getByRole("button", { name: "Voltar à prévia" }).click();
  await expect(page.getByRole("heading", { name: "Prévia da lista" })).toBeVisible();
  await expect(page.getByText("Lua revisada",{ exact:true })).toBeVisible();
  await page.getByRole("button", { name: "Preparar plano definitivo" }).click();
  await expect(page.getByRole("heading", { name: "Plano definitivo da importação" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Preparar plano" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("consulta o resultado pendente e só repete a confirmação idêntica", async ({ page }) => {
  const { envios } = await ambiente(page, { perderResposta: true });
  await abrirPlano(page);
  await page.getByRole("button", { name: "Próxima parte" }).click();
  await page.getByLabel("Aceito este efeito").check();
  await page.getByRole("button", { name: "Parte anterior" }).click();
  await page.getByLabel("Aceito este efeito").check();
  await page.getByRole("button", { name: "Confirmar autorização do plano" }).click();
  await expect(page.getByRole("button", { name: "Consultar estado do aceite" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Voltar à prévia" })).toBeDisabled();
  await page.getByRole("button", { name: "Consultar estado do aceite" }).click();
  await expect(page.getByRole("button", { name: "Repetir a mesma confirmação" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirmar autorização do plano" })).toHaveCount(0);
  await page.getByRole("button", { name: "Repetir a mesma confirmação" }).click();
  await expect(page.getByText(/Plano confirmado para execução futura/)).toBeVisible();
  expect(envios).toHaveLength(2);
  expect(envios[1]).toEqual(envios[0]);
  expect(envios[0].compacto.mapas).toEqual(["1", "1"]);
  expect(envios[0].compacto.efeitos).toMatch(/^[a-f0-9]{64}$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
