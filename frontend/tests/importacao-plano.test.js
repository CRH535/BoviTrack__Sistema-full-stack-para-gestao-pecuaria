import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { montarAceites } from "../src/services/planoImportacao.js";

const hash = n => n.toString(16).padStart(64,"0");

test("compacta 4.999 decisões individuais e preserva a ordem oficial das páginas", async () => {
  const ids = Array.from({length:4999},(_,i)=>hash(i+1));
  const paginas = new Map();
  for(let i=0;i<ids.length;i+=66) {
    paginas.set(1+i/66,{ efeitos:ids.slice(i,i+66).map(aceite=>({aceite})) });
  }
  const enviado = await montarAceites(paginas,new Set(ids),4999);
  assert.equal(enviado.mapas.length,76);
  assert.equal(enviado.mapas.join("").length,4999);
  assert.ok(new TextEncoder().encode(JSON.stringify(enviado)).length<6000);
  assert.equal(enviado.efeitos,createHash("sha256").update("importacao-v1:"+JSON.stringify(ids)).digest("hex"));
});

test("página faltante, voto ausente, efeito repetido e efeito alheio não viram aceites", async () => {
  const a=hash(1),b=hash(2);
  const pagina = (...ids)=>({ efeitos:ids.map(aceite=>({aceite})) });
  for (const [paginas,votos,n] of [
    [[ [2,pagina(a,b)] ],[a,b],2],
    [[ [1,pagina(a,b)] ],[a],2],
    [[ [1,pagina(a,a)] ],[a,b],2],
    [[ [1,pagina(a,b)] ],[a,b,hash(3)],2],
  ]) await assert.rejects(montarAceites(new Map(paginas),new Set(votos),n),{ codigo:"DECISOES_INCOMPLETAS" });
});
