// Express e PostgreSQL descartável de scripts/test-supabase-isolated.cjs --execucao-ui.
const assert = require("node:assert/strict");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");
const { chromium,expect } = require("@playwright/test");
const { autorizar } = require("../../backend/tests/importacao-execucao-integration").fixtures;
const { cadastro,peso,dose } = require("../../backend/tests/importacao-controles-integration").fixtures;

module.exports = async function testar({ fixture,snapshot,propriedade,ana,senhaConta,idDaSessao,capturas,api,site }) {
  const browser=await chromium.launch();
  const rota=site+"/animais/importar";
  mkdirSync(capturas,{recursive:true});
  try {
    for(const [width,height,brinco] of [[1366,768,"0012"],[390,844,"0013"]]) {
      const page=await browser.newPage({viewport:{width,height},isMobile:width<640,hasTouch:width<640,
        timezoneId:"America/Sao_Paulo",serviceWorkers:"block",reducedMotion:"reduce"});
      const erros=[];
      const pedidos=[];
      let perder=true;
      page.on("pageerror",e=>erros.push(e.message));
      await page.route("**/*",async route=>{
        const req=route.request();
        if(new URL(req.url()).hostname!=="127.0.0.1") return route.abort();
        if(req.method()==="POST" && req.url().startsWith(api) && req.url().endsWith("/executar")) {
          const { numero }=req.postDataJSON();
          pedidos.push(numero);
          if(perder && numero===2){
            perder=false;
            if(width===1366) assert.equal((await route.fetch()).status(),200);
            return route.abort("failed");
          }
        }
        return route.continue();
      });
      await page.goto(site+"/login");
      await page.getByLabel("Email",{exact:true}).fill(ana.usuario.email);
      await page.getByLabel("Senha",{exact:true}).fill(senhaConta);
      const login=page.waitForResponse(r=>r.url().includes("/auth/v1/token?grant_type=password") && r.ok());
      await page.getByRole("button",{name:"Entrar",exact:true}).click();
      await login;
      await page.getByRole("button",{name:"Agora não",exact:true}).click({timeout:3500}).catch(e=>{
        if(e.name!=="TimeoutError") throw e;
      });
      const identidade={ usuario:{ id:ana.usuario.id,perfil:"usuario" }, autenticacao:{sessionId:idDaSessao(ana.token)} };
      const antes=await snapshot();
      const lotes=Array.from({length:3},(_,i)=>{
        const tag=i===0 ? brinco : brinco+"-"+i;
        return [cadastro("a"+i,tag),peso("p"+i,tag),dose("v"+i,tag)];
      });
      const {id}=await autorizar(identidade,propriedade.id,lotes);
      assert.deepEqual(await snapshot(),antes);
      async function abrir() {
        await page.getByRole("button",{name:"Consultar importações",exact:true}).click();
        await page.getByRole("button",{name:/Ver importação autorizada/}).first().click();
        await expect(page.getByRole("heading",{name:"Execução da importação"})).toBeFocused();
      }
      await page.goto(rota);
      await page.reload();
      await abrir();
      const iniciar=page.getByRole("button",{name:"Iniciar execução"});
      await expect(iniciar).toBeEnabled();
      assert.deepEqual(pedidos,[]);
      await iniciar.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByText(/resultado do lote ainda não foi confirmado/i)).toBeVisible();
      assert.deepEqual(pedidos,[1,2]);
      const consulta = async ()=>(await fixture.query(
        "SELECT numero FROM bovitrack_app.execucao_lotes WHERE operacao=$1 ORDER BY numero",[id])).rows.map(r=>r.numero);
      assert.deepEqual(await consulta(),width===1366?[1,2]:[1]);
      assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("bovitrack:importacao:"))),
        [`bovitrack:importacao:${id}:1:2`]);
      await page.screenshot({path:join(capturas,"recuperacao-"+width+".png"),fullPage:true});
      await page.reload();
      await abrir();
      if(width!==1366) {
        const repetir=page.getByRole("button",{name:"Repetir o mesmo lote"});
        await expect(repetir).toBeEnabled();
        assert.deepEqual(pedidos,[1,2]);
        await repetir.click();
        await expect(page.getByText(/2 de 3 lotes concluídos/)).toBeVisible();
        assert.deepEqual(pedidos,[1,2,2]);
      }
      const retomar=page.getByRole("button",{name:"Retomar execução"});
      await expect(retomar).toBeEnabled();
      assert.deepEqual(await consulta(),[1,2]);
      await retomar.click();
      await expect(page.getByText(/Todos os lotes foram concluídos/i)).toBeVisible();
      assert.deepEqual(await consulta(),[1,2,3]);
      assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith("bovitrack:importacao:"))),[]);
      assert.deepEqual(pedidos,width===1366?[1,2,3]:[1,2,2,3]);
      await expect(page.getByText(brinco,{exact:false}).first()).toBeVisible();
      const fim=await snapshot();
      for(const tabela of ["animais","pesagens","vacinacoes"]) assert.equal(fim[tabela].length,antes[tabela].length+3);
      for(const tabela of Object.keys(antes).filter(k=>!["animais","pesagens","vacinacoes"].includes(k)))
        assert.deepEqual(fim[tabela],antes[tabela]);
      assert.deepEqual(erros,[]);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(capturas,"concluida-"+width+".png"),fullPage:true});
      await page.close();
    }
  } finally { await browser.close(); }
  console.log("OK 5.6B Chromium 1366px/390px, início por teclado, recarga, perda antes/depois do commit, retomada exata e relatório");
};
