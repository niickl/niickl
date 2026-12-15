import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { layout } from './render.mjs';
const port = Number(process.env.PORT ?? 4173);
const sections = ['light','dark'].map(theme =>
  '<section class="'+theme+'"><div class="frame"><header>'+theme+' theme</header>'+layout(theme)+'</div></section>').join('');
const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>GitHub profile preview</title><style>*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,sans-serif}'+
  'section{padding:24px 16px;background:#fff;color:#1f2328}.dark{background:#0d1117;color:#f0f6fc}.frame{max-width:896px;margin:auto}'+
  'header{text-transform:capitalize;font-weight:600;margin-bottom:16px}p{margin:16px 0}img{vertical-align:middle;height:auto}'+
  '@media(max-width:480px){section{padding:16px 8px}}</style><main>'+sections+'</main></html>';
const server = createServer(async (req,res)=>{
  const path = new URL(req.url,'http://localhost').pathname;
  if(path==='/') {
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    return res.end(html);
  }
  if(/^\/profile\/cards\/[a-z0-9-]+\.(light|dark)\.svg$/.test(path)){
    try {
      const svg=await readFile(new URL('..'+path,import.meta.url));
      res.writeHead(200,{'Content-Type':'image/svg+xml; charset=utf-8'});
      return res.end(svg);
    } catch(error) {
      if(error.code!=='ENOENT') {
        res.writeHead(500);
        return res.end('Could not read card');
      }
    }
  }
  res.writeHead(404);
  res.end('Not found');
});
server.listen(port,'127.0.0.1',()=>console.log('Preview at http://127.0.0.1:'+server.address().port));
