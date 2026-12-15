import { readFile, readdir } from 'node:fs/promises';
import { SaxesParser } from 'saxes';
const directory=new URL('cards/',import.meta.url);
const readme=await readFile(new URL('../README.md',import.meta.url),'utf8');
const cards=(await readdir(directory)).filter(name=>name.endsWith('.svg'));
if(!cards.length) throw new Error('No SVG cards generated');
const refs=new Set([...readme.matchAll(/profile\/cards\/([a-z0-9.-]+\.svg)/g)].map(match=>match[1]));
for(const name of refs) if(!cards.includes(name)) throw new Error('Missing README image '+name);
for(const name of cards) {
  const svg=await readFile(new URL(name,directory),'utf8');
  const parser=new SaxesParser({xmlns:true});
  parser.on('opentag',tag=>{
    if(['script','foreignObject','a','image'].includes(tag.local)) throw new Error('Unexpected SVG element in '+name);
  });
  parser.write(svg).close();
  if(!refs.has(name)||!svg.includes('prefers-reduced-motion:reduce')) throw new Error('Incomplete card '+name);
}
console.log('Validated '+cards.length+' standalone SVG files and README image paths.');
