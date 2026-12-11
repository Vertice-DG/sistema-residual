import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
const {outputFiles}=await build({entryPoints:['workers/residual.ts'],bundle:true,format:'esm',platform:'node',write:false});
const module=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));const worker=module.default;
const originalFetch=global.fetch;
const result={billing:{mode:'measured',frequency:null,amount:null,first_due:null,method:null},number:'EXT-01',client_name:'Cliente de teste',cnpj:null,subject:'Coleta',equipment:'Caçamba 15 m³',scope:'Coleta mensal',payment_terms:'10 dias após execução',due_days:10,term_months:12,starts_on:null,ends_on:null,address:null,prices:[{description:'Coleta',price:650,unit:'viagem',minimum:null}],notes:[],evidence:[{field:'Preço',quote:'Coleta: R$ 650,00 por viagem'}]};
const request=(headers={Authorization:'Bearer test',apikey:'public'})=>{const form=new FormData();form.append('file',new File(['%PDF-'+ 'Contrato teste '.repeat(20)],'contrato.pdf',{type:'application/pdf'}));return new Request('https://residual.app.br/api/contracts/read',{method:'POST',headers,body:form});};
function setup({can=true,client=false,limited=false,output=result}={}){let calls=0;global.fetch=async url=>Response.json(String(url).endsWith('/auth/v1/user')?{id:'actor'}:String(url).endsWith('has_app_permission')?can:client);const env={CONTRACT_READ_LIMIT:{limit:async()=>({success:!limited})},AI:{toMarkdown:async()=>[{data:'Contrato teste: coleta 650 reais por viagem. '.repeat(5)}],run:async()=>{calls++;return {response:JSON.stringify(output)};}},ASSETS:{fetch:async()=>new Response('static')}};return {env,count:()=>calls};}
test.afterEach(()=>{global.fetch=originalFetch;});
test('anônimo não envia documento à IA',async()=>{const s=setup();assert.equal((await worker.fetch(request({}),s.env)).status,401);assert.equal(s.count(),0);});
test('cliente externo não usa leitura comercial mesmo com permissão forjada',async()=>{const s=setup({client:true});assert.equal((await worker.fetch(request(),s.env)).status,403);assert.equal(s.count(),0);});
test('sem permissão e excesso de tentativas não chamam IA',async()=>{for(const [config,status] of [[{can:false},403],[{limited:true},429]]){const s=setup(config);assert.equal((await worker.fetch(request(),s.env)).status,status);assert.equal(s.count(),0);}});
test('sugestões mantêm preço e lacunas, sem criar contrato',async()=>{const s=setup();const r=await worker.fetch(request(),s.env);assert.equal(r.status,200);assert.deepEqual((await r.json()).suggestions,result);assert.equal(s.count(),1);});
test('resultado inválido não vira campo preenchido',async()=>{const s=setup({output:{...result,due_days:-10}});assert.equal((await worker.fetch(request(),s.env)).status,502);});
test('origem não autorizada é bloqueada e páginas públicas continuam estáticas',async()=>{const s=setup();assert.equal((await worker.fetch(request({Origin:'https://invalid.example'}),s.env)).status,403);assert.equal(await(await worker.fetch(new Request('https://residual.app.br/assinar/'),s.env)).text(),'static');});
test('datas inválidas e datas incompletas não viram vencimentos sugeridos',async()=>{
 for(const [key,date] of [['starts_on','2026-02-30'],['ends_on','10/12/2027'],['first_due','2027-01']]){
  const output=key==='first_due'?{...result,billing:{...result.billing,first_due:date}}:{...result,[key]:date};
  const s=setup({output});assert.equal((await worker.fetch(request(),s.env)).status,502);
 }
});
test('mensalidade fixa mantém primeiro vencimento e vigência, sem gerar parcela na leitura',async()=>{
 const output={...result,starts_on:'2026-12-10',ends_on:'2027-12-10',billing:{mode:'fixed',frequency:'monthly',amount:650,first_due:'2027-01-15',method:'Boleto'}};
 const s=setup({output}),r=await worker.fetch(request(),s.env);
 assert.equal(r.status,200);assert.deepEqual((await r.json()).suggestions,output);
});

test('formatos da IA extraem somente a resposta final, sem expor raciocínio',()=>{
 assert.deepEqual(module.finalModelOutput({choices:[{message:{content:JSON.stringify(result)}}]}),result);
 assert.deepEqual(module.finalModelOutput({output:[{type:'reasoning',content:[{type:'output_text',text:'private'}]},{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(result)}]}]}),result);
 assert.equal(module.finalModelOutput({output:[{type:'reasoning',summary:[{text:'private'}]}]}),undefined);
 assert.equal(module.finalModelOutput({response:'not json'}),undefined);
});
