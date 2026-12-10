import {createClient} from 'npm:@supabase/supabase-js@2.107.0';
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,x-client-info,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store'};
Deno.serve(async request=>{
 const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
 if(request.method==='OPTIONS')return new Response(null,{headers});if(request.method!=='POST')return reply({},405);
 try{
  const authorization=request.headers.get('Authorization')||'';
  const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
  const {data:{user}}=await client.auth.getUser();if(!user)return reply({error:'Sessão expirada.'},401);
  const {data:can}=await client.rpc('has_app_permission',{required_permission:'proposals'});
  const {data:isClient}=await client.rpc('has_role',{_user_id:user.id,_role:'client'});
  if(can!==true||isClient!==false)return reply({error:'Sem permissão.'},403);
  const input=await request.json();if(typeof input?.target!=='string'||! /^[a-f0-9-]{36}$/.test(input.target))return reply({},400);
  const path=`${user.id}/${input.target}/contract.pdf`;
  const service=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const {data:object,error:lookup}=await service.rpc('contract_upload_identity',{file_path:path});if(lookup||!object)return reply({error:'Envie o PDF antes de cadastrar.'},400);
  const file=await client.storage.from('contract-attachments').download(path);if(file.error||!file.data?.size||file.data.size>20971520)return reply({error:'PDF indisponível ou acima de 20 MB.'},400);
  const bytes=await file.data.arrayBuffer();if(new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')return reply({error:'PDF inválido.'},400);
  const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
  const {error}=await service.rpc('verify_contract_upload',{file_path:path,object_id:object,file_hash:sha256,file_size:bytes.byteLength,actor:user.id});
  if(error)return reply({error:'O arquivo mudou. Envie novamente.'},409);
  return reply({sha256,size:bytes.byteLength});
 }catch{return reply({error:'Não foi possível conferir o PDF anexado.'},400);}
});
