const assert = require("assert/strict");
const { dataHojeNoFuso } = require("../utils/validacoes");
let testesExecutados = 0;

function confirmar(nome, condicao) {
  assert.ok(condicao, nome);
  testesExecutados += 1;
  console.log(`OK ${nome}`);
}

module.exports = async function executar({ requisitar, criarIdentidade }) {
  const [identidadeA, identidadeB, identidadeAdmin] = await Promise.all([
    criarIdentidade("Receitas A"),
    criarIdentidade("Receitas B"),
    criarIdentidade("Receitas Admin", { admin: true }),
  ]);
  const tokenA = identidadeA.token;
  const tokenB = identidadeB.token;
  const tokenAdmin = identidadeAdmin.token;
  confirmar("logins de teste funcionam", [identidadeA, identidadeB, identidadeAdmin].every((r) => r.token));

  const propriedadeA = await requisitar("/propriedades", {
    metodo: "POST",
    token: tokenA,
    corpo: { nome: "Fazenda Receitas A", cidade: "Teste", estado: "SP", area: 10 },
  });
  const propriedadeB = await requisitar("/propriedades", {
    metodo: "POST",
    token: tokenB,
    corpo: { nome: "Fazenda Receitas B", cidade: "Teste", estado: "SP", area: 10 },
  });
  const idA = propriedadeA.dados.propriedade.id;
  const idB = propriedadeB.dados.propriedade.id;
  // Os filtros financeiros usam APP_TIMEZONE, inclusive na virada do dia UTC.
  const hoje = dataHojeNoFuso();

  await requisitar("/despesas", {
    metodo: "POST",
    token: tokenA,
    corpo: { descricao: "Custo A", categoria: "Teste", valor: 40, data: hoje, propriedade_id: idA },
  });

  const receitaA = await requisitar("/receitas", {
    metodo: "POST",
    token: tokenA,
    corpo: {
      descricao: "Venda de leite A",
      categoria: "Venda de leite",
      valor: 100,
      data: hoje,
      propriedade_id: idA,
      forma_recebimento: " Pix ",
      observacao: "Receita de teste",
    },
  });
  const receitaAntigaA = await requisitar("/receitas", {
    metodo: "POST",
    token: tokenA,
    corpo: { descricao: "Venda antiga A", categoria: "Outros", valor: 50, data: "2000-01-01", propriedade_id: idA },
  });
  const receitaB = await requisitar("/receitas", {
    metodo: "POST",
    token: tokenB,
    corpo: { descricao: "Venda B", categoria: "Venda de animais", valor: 300, data: hoje, propriedade_id: idB },
  });
  confirmar(
    "cadastro aceita campos obrigatórios e opcionais",
    receitaA.status === 201 && receitaA.dados.receita.forma_recebimento === "Pix" &&
      receitaAntigaA.status === 201 && receitaB.status === 201,
  );

  confirmar("valor zero é rejeitado", (await requisitar("/receitas", {
    metodo: "POST", token: tokenA,
    corpo: { descricao: "Inválida", categoria: "Outros", valor: 0, data: hoje, propriedade_id: idA },
  })).status === 400);
  confirmar("usuário não cadastra em propriedade alheia", (await requisitar("/receitas", {
    metodo: "POST", token: tokenA,
    corpo: { descricao: "Ataque", categoria: "Outros", valor: 1, data: hoje, propriedade_id: idB },
  })).status === 404);

  const listaA = await requisitar("/receitas", { token: tokenA });
  confirmar("listagem comum contém somente receitas próprias", listaA.status === 200 && listaA.dados.length === 2 && listaA.dados.every((r) => r.propriedade_id === idA));
  confirmar("GET por ID alheio é bloqueado", (await requisitar(`/receitas/${receitaB.dados.receita.id}`, { token: tokenA })).status === 404);
  confirmar("PUT alheio é bloqueado", (await requisitar(`/receitas/${receitaB.dados.receita.id}`, {
    metodo: "PUT", token: tokenA,
    corpo: { descricao: "Ataque", categoria: "Outros", valor: 1, data: hoje, propriedade_id: idA },
  })).status === 404);
  confirmar("DELETE alheio é bloqueado", (await requisitar(`/receitas/${receitaB.dados.receita.id}`, { metodo: "DELETE", token: tokenA })).status === 404);

  const resumoTodos = await requisitar(`/receitas/resumo?periodo=todos&propriedade_id=${idA}`, { token: tokenA });
  confirmar("lucro líquido usa receitas menos despesas", resumoTodos.status === 200 && resumoTodos.dados.receita_total === 150 && resumoTodos.dados.despesas_totais === 40 && resumoTodos.dados.lucro_liquido === 110);
  const resumoMes = await requisitar(`/receitas/resumo?periodo=mes&propriedade_id=${idA}`, { token: tokenA });
  confirmar("filtro mensal afeta receitas e despesas", resumoMes.dados.receita_total === 100 && resumoMes.dados.despesas_totais === 40 && resumoMes.dados.lucro_liquido === 60);
  const categoria = await requisitar(`/receitas?periodo=todos&categoria=${encodeURIComponent("Venda de leite")}`, { token: tokenA });
  confirmar("filtro por categoria funciona", categoria.status === 200 && categoria.dados.length === 1 && categoria.dados[0].id === receitaA.dados.receita.id);
  const personalizado = await requisitar(`/receitas?periodo=personalizado&data_inicio=${hoje}&data_fim=${hoje}`, { token: tokenA });
  confirmar("período personalizado funciona", personalizado.status === 200 && personalizado.dados.length === 1);

  const editada = await requisitar(`/receitas/${receitaA.dados.receita.id}`, {
    metodo: "PUT", token: tokenA,
    corpo: { descricao: "Venda editada", categoria: "Venda de leite", valor: 120, data: hoje, propriedade_id: idA, forma_recebimento: "Dinheiro", observacao: "Editada" },
  });
  confirmar("edição própria funciona", editada.status === 200 && Number(editada.dados.receita.valor) === 120);
  confirmar("exclusão própria funciona", (await requisitar(`/receitas/${receitaAntigaA.dados.receita.id}`, { metodo: "DELETE", token: tokenA })).status === 200);

  const listaAdmin = await requisitar("/receitas", { token: tokenAdmin });
  confirmar("administrador possui visão global", listaAdmin.status === 200 && listaAdmin.dados.some((r) => r.id === receitaA.dados.receita.id) && listaAdmin.dados.some((r) => r.id === receitaB.dados.receita.id));

  const dashboardA = await requisitar("/dashboard", { token: tokenA });
  confirmar("dashboard inclui receitas e lucro isolados", dashboardA.status === 200 && dashboardA.dados.resumo.total_receitas === 120 && dashboardA.dados.resumo.lucro_liquido === 80);
  return { verificacoes: testesExecutados };
};

if (require.main === module) require("./helpers/executar-caso-backend")("receitas");
