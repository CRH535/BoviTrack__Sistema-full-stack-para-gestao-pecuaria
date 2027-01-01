import { expect,test } from "@playwright/test";

test.use({timezoneId:"America/Sao_Paulo"});
const id="b5050000-0000-4000-8000-000000000001";
const base="/propriedades/1/importacao";
const operacao={operacao:id,revisao:1,criadaEm:"2026-01-01T12:00:00Z",confirmadaEm:"2026-01-01T12:10:00Z"};

test("fotografia grande reinicia a paginação na mudança de versão e informa totais incompletos",async ({page})=>{
  const user={id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",email:"teste@example.test",aud:"authenticated",role:"authenticated",
    user_metadata:{nome:"Conta sintética"},app_metadata:{bovitrack_perfil:"usuario"}};
  const exp=Math.floor(Date.now()/1000)+3600;
  const b64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
  await page.addInitScript(({user,exp,token})=>{
    localStorage.setItem("bovitrack_preferences",JSON.stringify({tutorialByUser:{[user.id]:{status:"skipped",step:0}}}));
    localStorage.setItem("bovitrack-supabase-auth.bovitrack.test",JSON.stringify({user,access_token:token,
      expires_at:exp,refresh_token:"fixture",token_type:"bearer",expires_in:3600}));
  },{user,exp,token:[b64({alg:"HS256"}),b64({sub:user.id,exp,session_id:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}),"fixture"].join(".")});

  let mudanca=false;
  const leituras=[],escritas=[];
  const headers={"access-control-allow-origin":"*","access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"*"};
  await page.route("**/*",async route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.hostname==="127.0.0.1") return route.continue();
    if(req.method()==="OPTIONS") return route.fulfill({status:204,headers});
    if(url.hostname==="auth.bovitrack.test") return route.fulfill({headers,json:user});
    if(url.hostname!=="api.bovitrack.test") return route.abort();
    if (req.method()!=="GET") escritas.push(req.method());
    if (url.pathname==="/propriedades") return route.fulfill({headers,json:[{id:1,nome:"Propriedade sintética"}]});
    if (url.pathname===base+"/operacoes") return route.fulfill({headers,json:{operacoes:[operacao],temMais:false}});
    if (url.pathname===base+"/"+id+"/relatorio") {
      const versao=url.searchParams.get("versao");
      const pagina=Number(url.searchParams.get("pagina") ?? 1);
      leituras.push([pagina,versao]);
      if (pagina===2 && versao==="v1") {
        mudanca=true;
        return route.fulfill({status:409,headers,json:{codigo:"VERSAO_ALTERADA",versao:"v2"}});
      }
      const total=mudanca?198:14997;
      const itens=Array.from({length:20},(_,i)=>({idLocal:"a"+i,numero:1,posicao:i+1,
        brinco:String((mudanca?9900:12)+i).padStart(4,"0"),linha:i+2,tipo:"animal",classificacao:"CRIADO",motivos:[]}));
      return route.fulfill({headers,json:{operacao:id,revisao:1,escopoLote:null,versao:mudanca?"v2":"v1",
        estado:mudanca?"INVALIDADA":"PARCIAL",lotes:76,lotesConcluidos:1,lotesSemRecibo:75,totaisCompletos:!mudanca,
        totais:{candidatos:total,porSituacao:{CRIADO:198,NAO_PROCESSADO:total-198},
          porModalidade:{animal:{total:4999,porSituacao:{CRIADO:66}},pesagem:{total:4999,porSituacao:{CRIADO:66}},
            vacinacao:{total:4999,porSituacao:{CRIADO:66}}}},
        recuperacao:{ultimo:1,proximo:mudanca?null:2,acao:mudanca?"CONSULTAR_RECIBOS":"CONSULTAR_OU_RETOMAR_MESMA_PARTE"},
        pagina:{numero:1,itens,temMais:!mudanca}}});
    }
    return route.fulfill({headers,status:404,json:{}});
  });
  await page.goto("/animais/importar");
  await page.getByRole("button",{name:"Consultar importações",exact:true}).click();
  await page.getByRole("button",{name:/Ver importação autorizada/}).click();
  await expect(page.getByRole("heading",{name:"Execução da importação"})).toBeFocused();
  await expect(page.getByText(/14[. ]997 registros no relatório/)).toBeVisible();
  await expect(page.getByText("1 de 76 lotes concluídos",{exact:false})).toBeVisible();
  await expect(page.getByText("Brinco: 0012",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Próxima página",exact:true}).click();
  await expect(page.getByText(/totais estão incompletos/i)).toBeVisible();
  await expect(page.getByText("Brinco: 0012",{exact:true})).toHaveCount(0);
  await expect(page.getByText("Brinco: 9900",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Retomar execução"})).toHaveCount(0);
  const tentouPagina=leituras.findIndex(([pagina])=>pagina===2);
  expect(tentouPagina).toBeGreaterThan(0);
  expect(leituras.slice(0,tentouPagina).every(([pagina,versao])=>pagina===1 && versao===null)).toBe(true);
  expect(leituras.slice(tentouPagina)).toEqual([[2,"v1"],[1,null]]);
  expect(escritas).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
