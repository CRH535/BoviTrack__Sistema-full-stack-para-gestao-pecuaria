// Express, Supabase simulado e PostgreSQL sintético do runner local.
const assert = require("node:assert/strict");
const { mkdirSync } = require("node:fs");
const { join } = require("node:path");
const { chromium,expect } = require("@playwright/test");

module.exports = async function testar({ fixture,snapshot,propriedade,ana,senhaConta,capturas,api,site }) {
  const antes=await snapshot();
  const browser=await chromium.launch();
  const rota=api+"/propriedades/"+propriedade.id+"/importacao/";
  mkdirSync(capturas,{recursive:true});
  try {
    for(const [width,height,brinco] of [[1366,768,"0012"],[390,844,"0013"]]) {
      const page=await browser.newPage({viewport:{width,height},isMobile:width<640,hasTouch:width<640,
        timezoneId:"America/Sao_Paulo",serviceWorkers:"block",reducedMotion:"reduce"});
      const erros=[];
      let postsAceite=0, perda=width===1366;
      page.on("pageerror",e=>erros.push(e.name));
      await page.route("**/*",async route=>{
        const request=route.request();
        const url=request.url();
        if(new URL(url).hostname!=="127.0.0.1") return route.abort();
        if(url.startsWith(rota) && url.endsWith("/aceite") && request.method()==="POST"){
          postsAceite++;
          if(perda){
            perda=false;
            const r=await route.fetch();
            assert.equal(r.status(),200);
            return route.abort("failed");
          }
        }
        return route.continue();
      });
      await page.goto(site+"/login");
      await page.getByLabel("Email",{exact:true}).fill(ana.usuario.email);
      await page.getByLabel("Senha",{exact:true}).fill(senhaConta);
      await page.getByRole("button",{name:"Entrar",exact:true}).click();
      await page.getByRole("button",{name:"Agora não",exact:true}).click({timeout:3500}).catch(e=>{
        if(e.name!=="TimeoutError") throw e;
      });
      await page.goto(site+"/animais/importar");
      await page.getByLabel("Lista do rebanho").fill(`Animais
Brinco;Nome;Espécie;Sexo
${brinco};Teste;Bovino;F
Pesagens
Brinco;Peso;Data;Tipo;Método
${brinco};350,75;15/12/2026;Rotina;Balança`);
      await page.getByRole("button",{name:"Analisar lista"}).click();
      const abrir=page.getByRole("button",{name:"Preparar plano definitivo"});
      await expect(abrir).toBeEnabled();
      await abrir.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading",{name:"Plano definitivo da importação"})).toBeFocused();
      await page.getByRole("button",{name:"Preparar plano",exact:true}).click();
      const checkbox=page.getByRole("checkbox",{name:/aceito/i});
      await expect(checkbox).toBeVisible({timeout:10000});
      await expect(page.getByText(/lotes concluídos serão mantidos/i)).toBeVisible();
      const confirmar=page.getByRole("button",{name:"Confirmar autorização do plano"});
      await expect(confirmar).toBeDisabled();
      await checkbox.focus();
      await page.keyboard.press("Space");
      await expect(confirmar).toBeEnabled();
      await expect(page.getByText(new RegExp("brinco "+brinco,"i")).first()).toBeVisible();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:join(capturas,"plano-"+width+".png"),fullPage:true});
      await confirmar.click();
      if(width===1366){
        const consultar=page.getByRole("button",{name:"Consultar estado do aceite"});
        await expect(consultar).toBeVisible();
        assert.equal(postsAceite,1);
        await consultar.click();
      }
      await expect(page.getByText(/Plano confirmado para execução futura/)).toBeVisible();
      assert.equal(postsAceite,1);
      assert.deepEqual(erros,[]);
      assert.deepEqual(await snapshot(),antes);
      assert.equal((await fixture.query("SELECT count(*)::int total FROM bovitrack_app.execucao_lotes")).rows[0].total,0);
      await page.screenshot({path:join(capturas,"autorizado-"+width+".png"),fullPage:true});
      await page.close();
    }
  } finally { await browser.close(); }
  console.log("OK 5.6A Chromium real 1366 e 390, teclado, recuperação HTTP pós-commit, capturas e 11 tabelas intactas");
};
