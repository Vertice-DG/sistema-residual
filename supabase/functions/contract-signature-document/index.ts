import { createClient } from "npm:@supabase/supabase-js@2.107.0";
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,x-client-info,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers});
Deno.serve(async request=>{
 if(request.method==='OPTIONS')return new Response(null,{headers});
 if(request.method!=='POST')return json({},405);
 try{
  // No user session is needed. The individual token AND code authorize this PDF only.
  if(Number(request.headers.get('Content-Length')||0)>2048)return json({},413);
  const reader=request.body?.getReader();if(!reader)return json({},400);
  let raw='',size=0;const decoder=new TextDecoder();
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2048){await reader.cancel();return json({},413);}raw+=decoder.decode(value,{stream:true});}
  raw+=decoder.decode();const input=JSON.parse(raw);
  if(!/^[a-f0-9]{32}$/.test(input.access_token)||! /^[A-F0-9]{12}$/.test(input.access_code))return json({error:'Link ou código inválido.'},403);
  const url=Deno.env.get('SUPABASE_URL')!;
  const anon=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{auth:{persistSession:false}});
  const {data,error}=await anon.rpc('client_contract_session',{access_token:input.access_token,access_code:input.access_code,signed_name:null,accepted_hash:null});
  if(error||!data?.attachment?.path)return json({error:'Link ou código inválido ou expirado.'},403);
  const service=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const result=await service.storage.from('contract-attachments').createSignedUrl(data.attachment.path,120);
  if(result.error)return json({error:'Não foi possível abrir o documento.'},503);
  return json({url:result.data.signedUrl,name:data.attachment.name});
 }catch{return json({error:'Não foi possível abrir o documento.'},400);}
});
