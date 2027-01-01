const { test } = require("node:test");
const assert = require("node:assert/strict");
const { seloLote, evidenciaLote } = require("../services/planoImportacao");
const { gravarLote } = require("../services/gravarLoteImportacao");

const o = { id: "operacao", abertura: "abertura", revisao: 1, plano: "plano", apresentacao: "apresentacao",
  efeitos_aceitos: "efeitos", aceite_ref: "ref", expira_em: new Date("2026-12-31T12:00:00Z") };
const propriedade = { id: 1, nome: "Teste" };
const selo = (extra = {}, n = 1, evidencia = "lote") => seloLote({ ...o, ...extra }, propriedade, n, evidencia);

test("o selo não é intercambiável entre operações, revisões, recibos ou lotes", () => {
  for (const campo of ["id","abertura","revisao","plano","apresentacao","efeitos_aceitos","aceite_ref"]) {
    assert.notEqual(selo({ [campo]: "outro" }), selo());
  }
  assert.notEqual(selo({},2), selo());
  assert.notEqual(selo({},1,"outro"), selo());
  assert.notEqual(seloLote(o, { ...propriedade, nome:"Outra" }, 1, "lote"), selo());
});

test("conteúdo, parecer e efeitos compõem a autorização independente da parte", () => {
  const evidencia = (resumo, parecer, efeitos) => evidenciaLote({ resumo, parecer }, { efeitos });
  const padrao = evidencia("parte", {}, [1,2]);
  assert.notEqual(evidencia("outra", {}, [1,2]), padrao);
  assert.notEqual(evidencia("parte", { alterado:true }, [1,2]), padrao);
  assert.notEqual(evidencia("parte", {}, [2,1]), padrao);
});

const referencia = { idLocal:"1", tipo:"animal", classificacao:"REFERENCIA_EXISTENTE", animal:{id:1}, motivos:[] };
const parte = { resultado: { previsoesPeso: [] } };
test("referências e ignorados preservam posição sem SQL de negócio", async () => {
  const registros = [{ idLocal:"0", tipo:"indefinido", classificacao:"IGNORADO", motivos:[] }, referencia];
  const r = await gravarLote({ query:assert.fail }, {}, o, parte, { registros, efeitos:[] });
  assert.deepEqual(r.itens.map(i => [i.idLocal,i.animalId,i.registroId]), [["0",null,null],["1",1,null]]);
});

test("efeito divergente ou medição determinante ausente impedem sucesso", async () => {
  const efeitos = [{ tipo:"PESO_ATUAL", destino:1, pesoPrevisto:123, origem:"IMPORTACAO" }];
  for (const rows of [[], [{ animal_id:1,peso_atual:122 }], [{ animal_id:1,peso_atual:123,pesagem_id:null }]]) {
    await assert.rejects(gravarLote({ query:async () => ({ rows }) }, {}, o, parte,
      { registros:[referencia], efeitos }), { codigo:"REVISAO_NECESSARIA" });
  }
});
