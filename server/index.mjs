import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {categories} from '../shared/categories.mjs';
const assets = {'/':'index.html','/app.js':'app.js','/style.css':'style.css'};
const types = {'/':'text/html; charset=utf-8','/app.js':'text/javascript; charset=utf-8','/style.css':'text/css; charset=utf-8'};
export function makeServer(){
 return createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('Cache-Control','no-store');
  const path = (req.url || '/').split('?')[0];
  if(req.method!=='GET'){res.writeHead(405,{Allow:'GET'});return res.end();}
  if(path==='/api/health'||path==='/api/categories'){
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
   return res.end(JSON.stringify(path==='/api/health'?{status:'ok',mode:'prototype'}:categories));
  }
  if(!Object.hasOwn(assets,path)){res.writeHead(404);return res.end('Não encontrado');}
  try{
   const body=await readFile(new URL('../web/'+assets[path],import.meta.url));
   res.writeHead(200,{'Content-Type':types[path]});res.end(body);
  }catch{res.writeHead(500);res.end('Erro interno');}
 });
}
if(process.argv[1]===fileURLToPath(import.meta.url)) makeServer().listen(Number(process.env.PORT||3000),'127.0.0.1',()=>console.log('LivreLocal: http://127.0.0.1:'+ (process.env.PORT||3000)));
