const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { ServerResponse } = require("node:http");
const { mock } = require("node:test");
const { digest } = require("../services/persistenciaImportacao");
const { cadastro, peso, dose, escala } = require("./importacao-controles-integration").fixtures;
const { consultarAceite } = require("../services/confirmacaoImportacao");
const { invalidar } = require("../services/operacoesImportacao");

module.exports = async function testar(ctx) {
  const { fixture,snapshot,ana,bia,api,propriedade,outra,idDaSessao } = ctx;
  assert.match((await fixture.query("SELECT current_database() nome")).rows[0].nome,/^bovitrack_supabase_test_[0-9a-f]{16}$/);
  const base=(prop=propriedade.id)=>`/propriedades/${prop}/importacao/plano`;
  const req = conta => ({ usuario:{id:conta.usuario.id,perfil:"usuario"},
    autenticacao:{sessionId:idDaSessao(conta.token)} });
  let maiorPedido=0;
  async function http(path,body,status=200,{ conta=ana,method=body===undefined?"GET":"POST" }={}) {
    const payload=body===undefined ? undefined : JSON.stringify(body);
    if(payload) maiorPedido=Math.max(maiorPedido,Buffer.byteLength(payload));
    const r=await fetch(api+path,{method,body:payload,headers:{Authorization:"Bearer "+conta.token,
      "Content-Type":"application/json"},signal:AbortSignal.timeout(15000)});
    assert.equal(r.status,status,method+" "+path.split("?")[0]);
    return r.json();
  }
  const antes=await snapshot();
  async function parte(itens, sessao, revisao, prop=propriedade.id, conta=ana) {
    const r=await http(`/propriedades/${prop}/importacao/conferir`,{ itens },200,{ conta });
    const previsoes=new Map((r.previsoesPeso ?? []).flatMap(p=>[...p.consideradas,...p.revisar].map(id=>[id,p])));
    return { sessao,revisao,itens,origens:itens.map((_,i)=>[i+2,0,0]),
      fotografia:digest([itens,r.itens.map(i=>[i,previsoes.get(i.idLocal) ?? null])]) };
  }
  async function preparar(tags,sessao=randomUUID(),revisao=1) {
    const partes=await Promise.all(tags.map((tag,i)=>parte([cadastro("a"+i,tag),peso("p"+i,tag)],sessao,revisao)));
    const resumos=[];
    for (const p of partes) resumos.push((await http(base()+"/parte",p)).resumo);
    const { id }=await http(base()+"/abrir",{ chave:randomUUID(),sessao,revisao,resumos });
    const rota=base()+"/"+id;
    assert.equal((await http(rota+"/fechar",{},409)).codigo,"PARTES_INCOMPLETAS");
    for (const [i,p] of partes.entries()) {
      const uri=rota+"/partes/"+(i+1);
      assert.deepEqual(await http(uri,p,200,{method:"PUT"}),await http(uri,p,200,{method:"PUT"}));
      if (i+1<partes.length) {
        assert.equal((await http(rota+"/fechar",{},409)).codigo,"PARTES_INCOMPLETAS");
        assert.equal((await http(rota+"/aceite",undefined,409)).codigo,"PREPARACAO_INCOMPLETA");
      }
    }
    return { rota,plano:await http(rota+"/fechar",{}) };
  }
  async function montar(rota,plano) {
    const aceites=[],mapas=[];
    for(let n=1;n<=plano.lotes;n++){
      const p=n===1?plano.pagina:await http(rota+"/paginas/"+n+"?apresentacao="+plano.apresentacao);
      const ids=p.efeitos.flatMap(e=>e.aceite?[e.aceite]:[]);
      mapas.push("1".repeat(ids.length));
      aceites.push(...ids);
    }
    assert.equal(aceites.length,plano.totais.aceitesObrigatorios);
    assert.equal(new Set(aceites).size,aceites.length);
    const { desafio }=await http(rota+"/desafio",{ apresentacao:plano.apresentacao });
    return {acao:"AUTORIZAR_PLANO",revisao:plano.revisao,apresentacao:plano.apresentacao,desafio,
      compacto:{mapas,efeitos:digest(aceites.sort())}};
  }

  const sessao=randomUUID();
  const invalido=await parte([cadastro("a","Inv")],sessao,1);
  invalido.itens[0].dados.nome="Alterado";
  assert.equal((await http(base()+"/parte",invalido,409)).codigo,"REVISAO_NECESSARIA");
  const { rota,plano }=await preparar(["0012","0013"],sessao);
  assert.equal(plano.estado,"AGUARDA_CONFIRMACAO");
  assert.equal(plano.pagina.efeitos[0].brinco,"0012");
  assert.equal(plano.condicoes.politicaDeExecucao,"LOTES_ATOMICOS_SEQUENCIAIS_V1");
  const entrada=await montar(rota,plano);
  assert.equal((await http(rota+"/aceite")).confirmadaEm,null);
  for(const compacto of [
    { ...entrada.compacto,mapas:["1"] },
    { ...entrada.compacto,mapas:["11","1"] },
    { ...entrada.compacto,mapas:["0","1"] },
    { ...entrada.compacto,efeitos:digest("efeito desconhecido") },
  ]) assert.equal((await http(rota+"/aceite",{ ...entrada,compacto },409)).codigo,"ACEITES_INCOMPATIVEIS");
  assert.equal((await http(rota+"/aceite",{...entrada,compacto:{...entrada.compacto,mapas:[true]}},400)).codigo,"ACEITES_INVALIDOS");
  assert.equal((await http(rota+"/aceite",{...entrada,revisao:2},409)).codigo,"REVISAO_INCOMPATIVEL");
  assert.equal((await http(rota+"/aceite",undefined,404,{conta:bia})).codigo,"OPERACAO_INDISPONIVEL");
  assert.equal((await http(rota.replace(base(),base(outra.id))+"/aceite",undefined,404)).codigo,"OPERACAO_INDISPONIVEL");
  const token=ana.token;
  await ctx.iniciarSessao(fixture,ana,"oauth");
  assert.equal((await http(rota+"/aceite",undefined,404)).codigo,"OPERACAO_INDISPONIVEL");
  ana.token=token;
  assert.equal((await http(rota+"/aceite")).confirmadaEm,null);

  // Simular a resposta HTTP perdida depois do commit efetivo.
  const end=ServerResponse.prototype.end;
  let perdida=false;
  const espiao=mock.method(ServerResponse.prototype,"end",function (...args) {
    if (this.req?.method==="POST" && this.req.url===rota+"/aceite" && this.statusCode===200 && !perdida) {
      perdida=true;
      this.destroy();
      return this;
    }
    return end.apply(this,args);
  });
  try { await assert.rejects(http(rota+"/aceite",entrada), /fetch failed/); }
  finally { espiao.mock.restore(); }
  assert.ok(perdida);
  const recibo=await http(rota+"/aceite");
  assert.equal(recibo.estado,"CONFIRMADA");
  assert.deepEqual(await http(rota+"/aceite",entrada),recibo);
  const diferente={...entrada,compacto:{...entrada.compacto,mapas:["11","1"]}};
  assert.equal((await http(rota+"/aceite",diferente,409)).codigo,"TENTATIVA_INCOMPATIVEL");

  const concorrente=await preparar(["0014"]);
  const primeiro=await montar(concorrente.rota,concorrente.plano);
  const segundo=await montar(concorrente.rota,concorrente.plano);
  const resultados=await Promise.all([primeiro,segundo].map(b=>fetch(api+concorrente.rota+"/aceite",{
    method:"POST",headers:{Authorization:"Bearer "+ana.token,"Content-Type":"application/json"},
    body:JSON.stringify(b),signal:AbortSignal.timeout(15000),
  }).then(r=>r.status)));
  assert.deepEqual(resultados.sort(),[200,409]);

  const antigo=await preparar(["SUP"],sessao,2);
  const antigoAceite=await montar(antigo.rota,antigo.plano);
  await preparar(["SUP"],sessao,3);
  assert.equal((await http(antigo.rota+"/aceite",antigoAceite,409)).codigo,"REVISAO_SUPERADA");
  const inval=await preparar(["INVAL"]);
  await invalidar(req(ana),inval.plano.operacao);
  await http(inval.rota+"/aceite",undefined,409);
  const exp=await preparar(["XP"]);
  await fixture.query("UPDATE bovitrack_app.importacoes SET expira_em=now()-interval '1 second' WHERE id=$1",[exp.plano.operacao]);
  assert.equal((await http(exp.rota+"/aceite",undefined,409)).codigo,"OPERACAO_EXPIRADA");
  const outro=await preparar(["NOVO"]);
  const prova=await montar(outro.rota,outro.plano);
  await fixture.query("INSERT INTO animais(nome,especie,sexo,propriedade_id,numero_brinco) VALUES('Fixture','Bovino','F',$1,'NOVO')",
    [propriedade.id]);
  const dadoAlterado=await snapshot();
  assert.equal((await http(outro.rota+"/aceite",prova,409)).codigo,"REVISAO_NECESSARIA");
  assert.deepEqual(await snapshot(),dadoAlterado);
  await fixture.query("DELETE FROM animais WHERE propriedade_id=$1 AND numero_brinco='NOVO'",[propriedade.id]);
  for (const confirmou of [false,true]) {
    const sessaoDaDose=randomUUID();
    const fonte=await parte([cadastro("a","DOSE"),dose("d","DOSE")],sessaoDaDose,1);
    fonte.origens[1]=[3,8,confirmou ? 8 : 0];
    const { resumo }=await http(base()+"/parte",fonte);
    const { id }=await http(base()+"/abrir",{ chave:randomUUID(),sessao:sessaoDaDose,revisao:1,resumos:[resumo] });
    const planoDose=base()+"/"+id;
    await http(planoDose+"/partes/1",fonte,200,{method:"PUT"});
    const resultado=await http(planoDose+"/fechar",{},confirmou ? 200 : 409);
    if (confirmou) {
      assert.equal(resultado.totais.vacinacoes,1);
      assert.equal((await http(planoDose+"/aceite",await montar(planoDose,resultado))).estado,"CONFIRMADA");
    } else assert.equal(resultado.codigo,"REVISAO_NECESSARIA");
  }
  assert.deepEqual(await snapshot(),antes);
  console.log("OK 5.6A HTTP apresentação, cobertura, duas abas, acesso, perda, replay, revisão e 11 tabelas");

  const alvo=await escala(ctx,req(ana));
  const caminho=base()+"/"+alvo;
  const grande=await http(caminho+"/fechar",{});
  assert.equal(grande.totais.aceitesObrigatorios,4999);
  const grandeEntrada=await montar(caminho,grande);
  const inicio=performance.now();
  assert.equal((await http(caminho+"/aceite",grandeEntrada)).estado,"CONFIRMADA");
  const duracao=performance.now()-inicio;
  const n=(await fixture.query("SELECT count(*)::integer AS total FROM bovitrack_app.execucao_lotes")).rows[0].total;
  assert.equal(n,0);
  assert.ok(maiorPedido<98000);
  assert.deepEqual(await snapshot(),antes);
  assert.equal((await consultarAceite(req(ana),alvo)).estado,"CONFIRMADA");
  console.log("OK 5.6A 4999 efeitos, 76 partes, máximo bytes HTTP",maiorPedido,
    "aceite bytes",Buffer.byteLength(JSON.stringify(grandeEntrada)),"confirmação ms",duracao.toFixed(1),"11 tabelas intactas");
};
