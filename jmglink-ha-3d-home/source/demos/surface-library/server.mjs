import http from 'node:http';
import {readFile} from 'node:fs/promises';
const root=new URL('./dist/',import.meta.url);
http.createServer(async(req,res)=>{
 if(req.method!=='GET'){res.writeHead(405);res.end();return;}
 const name=new URL(req.url,'http://localhost').pathname;
 const files={'/':'index.html','/index.html':'index.html','/app.js':'app.js','/app.css':'app.css'};
 if(!files[name]){res.writeHead(404);res.end();return;}
 try{const data=await readFile(new URL(files[name],root));res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"connect-src 'none'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'"});res.end(data);}catch{res.writeHead(500);res.end('Preview build unavailable');}
}).listen(18753,'127.0.0.1',()=>console.log('Surface library preview: http://127.0.0.1:18753 (isolated; no API proxy)'));
