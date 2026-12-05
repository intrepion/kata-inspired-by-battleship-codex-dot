const fs=require('node:fs'), os=require('node:os'), path=require('node:path'), assert=require('node:assert/strict'), {spawnSync}=require('node:child_process'), {createServer}=require('node:http');
process.chdir(path.resolve(__dirname,'../../..'));
const dir='';
const {chromium}=require(dir+'playwright'),ts=require(dir+'typescript'),{createInstrumenter}=require(dir+'istanbul-lib-instrument'),{createCoverageMap}=require(dir+'istanbul-lib-coverage');
const stage=fs.mkdtempSync(path.join(os.tmpdir(),'quiet-meridian-')), zero={};
const files=['index.html','styles.css','tests/browser.html','tests/browser.js','engine.js','game.js'];
const server=createServer((req,res)=>{
 const f=req.url.slice(1);
 if(!files.includes(f)){res.writeHead(404).end();return;}
 res.writeHead(200,{'content-type':f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':'text/html'}).end(fs.readFileSync(path.join(stage,f)));
});
async function run(){
fs.cpSync('tests',path.join(stage,'tests'),{recursive:true});
for(const f of files.slice(0,2))fs.copyFileSync(f,path.join(stage,f));
for(const f of ['engine.ts','game.ts']){
 const i=createInstrumenter({parserPlugins:['typescript'],compact:false});
 const marked=i.instrumentSync(fs.readFileSync(f,'utf8'),f);
 zero[f]=i.lastFileCoverage();
 fs.writeFileSync(path.join(stage,f.replace('.ts','.js')),ts.transpileModule(marked,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText);
}
fs.appendFileSync(path.join(stage,'tests/engine.test.cjs'), '\nrequire("node:test").after(()=>require("node:fs").writeFileSync("unit.json",JSON.stringify(globalThis.__coverage__)));');
assert.equal(spawnSync(process.execPath,['--test','tests/engine.test.cjs'],{cwd:stage,stdio:'inherit'}).status,0);
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
 await page.goto(url+'tests/browser.html');
 await page.frameLocator('#game').locator('#fleet').waitFor();
 await page.locator('#run').click();
 await page.waitForFunction(()=>/^(PASS|FAIL)/.test(document.title));
 assert.match(await page.title(),/^PASS/,await page.locator('#results').innerText());
 assert.deepEqual(errors,[]);
 const map=createCoverageMap(zero);
 map.merge(JSON.parse(fs.readFileSync(path.join(stage,'unit.json'),'utf8')));
 map.merge(await page.frameLocator('#game').locator('body').evaluate(()=>globalThis.__coverage__));
 console.log(await page.locator('#results').innerText());
 console.log(JSON.stringify(map.getCoverageSummary().toJSON()));

}finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{server.close();fs.rmSync(stage,{recursive:true,force:true});});
