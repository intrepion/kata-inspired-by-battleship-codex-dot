const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),http=require('node:http'),{spawnSync}=require('node:child_process'),{stripTypeScriptTypes}=require('node:module');
const {createInstrumenter}=require('istanbul-lib-instrument');
const {createCoverageMap}=require('istanbul-lib-coverage');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
const coverage=createCoverageMap({});
const modules=Object.fromEntries(['engine.ts','game.ts'].map(name=>{
 const instrumenter=createInstrumenter({esModules:false,parserPlugins:['typescript'],compact:false,coverageGlobalScope:'globalThis',coverageGlobalScopeFunc:false});
 const code=instrumenter.instrumentSync(fs.readFileSync(path.join(root,name),'utf8'),name);
 coverage.merge({[name]:instrumenter.lastFileCoverage()});
 return [name.replace('.ts','.js'),stripTypeScriptTypes(code,{mode:'strip'})];
}));
(async()=>{
const temp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'meridian-cov-'));
const hook=path.join(temp,'engine.cjs'), raw=path.join(temp,'engine.json');
fs.writeFileSync(hook,
 'const M=require("node:module"), original=M._extensions[".js"];\n'+
 'M._extensions[".js"]=(m,f)=>f=== '+JSON.stringify(path.join(root,'engine.js'))+' ? m._compile('+JSON.stringify(modules['engine.js'])+',f) : original(m,f);\n'+
 'process.on("exit",()=>require("node:fs").writeFileSync('+JSON.stringify(raw)+',JSON.stringify(globalThis.__coverage__??{})));\n');
try {
 const node=spawnSync(process.execPath,['--require',hook,'tests/engine.test.cjs'],{cwd:root,stdio:'inherit'});
 if(node.error)throw node.error;
 assert.equal(node.status,0);
 coverage.merge(JSON.parse(fs.readFileSync(raw)));
} finally { fs.rmSync(temp,{recursive:true,force:true}); }
const named=new Set(['/tests/browser.html','/tests/browser.js','/index.html','/styles.css','/icon.svg','/engine.js','/game.js']);
const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://127.0.0.1').pathname;
  if(!named.has(name)){res.writeHead(404).end();return;}
  const f=path.join(root,name.slice(1));
  res.setHeader('content-type',{'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml'}[path.extname(name)]);
  res.end(process.env.MERIDIAN_UNINSTRUMENTED?fs.readFileSync(f):modules[name.slice(1)]??fs.readFileSync(f));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;const origin='http://127.0.0.1:'+server.address().port;
try{
 browser=await chromium.launch();
 const page=await browser.newPage({viewport:{width:1280,height:1000}}), errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await page.goto(origin+'/tests/browser.html');await page.locator('#run').click();
 await page.waitForFunction(()=>/^(PASS|FAIL) ·/.test(document.title),{},{timeout:20000});
 const results=await page.locator('#results').innerText(); console.log(results);assert.match(await page.title(),/^PASS/);assert.deepEqual(errors,[]);
 if(!process.env.MERIDIAN_UNINSTRUMENTED){
  const data=await page.frameLocator('#game').locator('html').evaluate(()=>globalThis.__coverage__);
  assert.deepEqual(Object.keys(data).sort(),['engine.ts','game.ts']);coverage.merge(data);
  for(const file of coverage.files()){const c=coverage.fileCoverageFor(file).toSummary();console.log(file,c.lines.covered+'/'+c.lines.total,c.branches.covered+'/'+c.branches.total);}
  const c=coverage.getCoverageSummary();console.log('TOTAL',c.lines.covered+'/'+c.lines.total,c.branches.covered+'/'+c.branches.total);
  if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(coverage.toJSON()));
 }
}finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
