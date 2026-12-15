import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import subset from 'subset-font';
import * as icons from 'simple-icons';

const file = (path) => new URL(path, import.meta.url);
const c = JSON.parse(await readFile(file('config.json'), 'utf8'));
const font = await readFile(file('../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'));
let data;
try {
  const cache = JSON.parse(await readFile(file('data/github.json'), 'utf8'));
  if (cache.source === 'github-public' && cache.username === c.username) data = cache;
} catch (error) {
  if (!['ENOENT', undefined].includes(error.code) || !(error instanceof SyntaxError || error.code === 'ENOENT')) throw error;
}
const sample = !data && c.visibility.showSampleData;
if (sample) {
  const from = '2024-01-01', through = '2024-12-30';
  const days = Array.from({length:365}, (_,i) => ({
    date:new Date(Date.parse(from) + i * 86400000).toISOString().slice(0,10),
    contributionCount: i % 11 < 4 ? 2 : 0, contributionLevel: i % 11 < 4 ? 'SECOND_QUARTILE' : 'NONE'
  }));
  data = {from, through, days, total: days.reduce((sum,d)=>sum+d.contributionCount,0),
    streaks:{current:2,longest:4,longestEnd:'2024-01-04'},
    metrics:{commits:200,pulls:42,issues:24,stars:12,repositories:5},
    languages:[{name:'Java',bytes:60,color:'#b07219'},{name:'TypeScript',bytes:40,color:'#3178c6'}]};
}

const esc = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'')
  .replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeColor = (value, fallback) => /^#[a-f\d]{6}$/i.test(value ?? '') ? value : fallback;
const safeLink = (value, email = false) => {
  if (!value) return null;
  try {
    const url = new URL(email && !value.startsWith('mailto:') ? 'mailto:' + value : value);
    return (email ? url.protocol === 'mailto:' && /^[^?@\s]+@[^?@\s]+\.[^?@\s]+$/.test(url.pathname) && !url.search : url.protocol === 'https:' && !url.username && !url.password) ? url.href : null;
  } catch { return null; }
};
const chars = value => [...String(value ?? '')];
const fit = (value, limit) => chars(value).length > limit ? chars(value).slice(0,limit-1).join('') + '…' : value;
function wrap(value, limit) {
  const lines = [];
  for (const word of String(value).split(/\s+/)) {
    const last = lines.at(-1);
    if (last && chars(last + ' ' + word).length <= limit) lines[lines.length-1] += ' ' + word;
    else lines.push(fit(word,limit));
  }
  return lines;
}
const glyphs = {
  A:'0E11111F111111', B:'1E11111E11111E', C:'0F10101010100F', D:'1E11111111111E', E:'1F10101E10101F',
  F:'1F10101E101010', G:'0E11101711110F', H:'1111111F111111', I:'1F04040404041F', J:'0702020212120C',
  K:'11121418141211', L:'1010101010101F', M:'111B1515111111', N:'11191513111111', O:'0E11111111110E',
  P:'1E11111E101010', Q:'0E11111115120D', R:'1E11111E141211', S:'0F10100E01011E', T:'1F040404040404',
  U:'1111111111110E', V:'11111111110A04', W:'1111111515150A', X:'11110A040A1111', Y:'11110A04040404',
  Z:'1F01020408101F'
};
const iconNames = {'Spring Boot':'Springboot','Spring Data JPA':'Spring','Maven':'Apachemaven','Docker Compose':'Docker',SCSS:'Sass'};
const rect = (x,y,w,h,fill,r=3,extra='') => '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'" '+extra+'/>';
const square = (x,y,s,color) => rect(x,y,s,s,color,Math.min(4,s/4));
const textAt = (x,y,value,size,color,extra='') => '<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'" '+extra+'>'+esc(value)+'</text>';
const motion = (content,index,kind='reveal') => '<g class="'+kind+'" style="animation-name:'+kind+(index%9)+'">'+content+'</g>';
const center = 'text-anchor="middle"';
const icon = (name,x,y,size,color) => {
  const key = iconNames[name] ?? name.replace(/[^a-z0-9]/gi,'').replace(/^./, x=>x.toUpperCase()).replace(/(?<=.)[A-Z]/g,x=>x.toLowerCase());
  const brand = icons['si'+key];
  const paths = {
    Java:'M5 10h12v3a6 6 0 0 1-12 0zm12 1h2a2 2 0 0 1 0 4h-2M3 20h18M10 7c-4-3 4-2 1-6m4 6c-2-2 3-2 2-4',
    Email:'M2 5h20v14H2zM2 6l10 8 10-8',
    'WSL 2':'M3 5h18v14H3zm3 4 4 3-4 3m7 0h5',
    project:'M4 7l8-4 8 4v10l-8 4-8-4zm0 0 8 4 8-4m-8 4v10'
  };
  return '<g transform="translate('+x+' '+y+') scale('+size/24+')">' + (brand ?
    '<path d="'+brand.path+'" fill="'+color+'"/>' :
    '<path d="'+(paths[name] ?? paths.project)+'" fill="none" stroke="'+color+'" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>')+'</g>';
};

let portrait;
try {
  if (c.avatarMode !== 'terminal') portrait = await sharp(await readFile(file(c.avatar))).rotate()
    .resize(40,40,{fit:'cover',position:sharp.strategy.attention}).flatten({background:'#17253b'})
    .greyscale().normalise().raw().toBuffer();
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const cards = [];
const add = (id,w,h,alt,draw,width=100,url=null) => cards.push({id,w,h,alt,draw,width,url});
function pixelText(value,x,y,step,palette) {
  return chars(value.toUpperCase()).map((letter,i) =>
    (glyphs[letter]?.match(/../g) ?? []).flatMap((row,j)=>Array.from({length:5},(_,k)=>
      (parseInt(row,16) & (16>>k)) ? motion(square(x+(6*i+k)*step,y+j*step,step-2,palette[(i+k)%palette.length]),i+k) : '')).join('')
  ).join('');
}
function heading(t,title,caption) {
  return textAt(42,61,title,36,t.text) + (caption ? textAt(43,95,caption,19,t.muted) : '');
}
function mosaic(t,x,y,columns,rows,step) {
  return Array.from({length:columns*rows},(_,i)=>motion(square(x+i%columns*step,y+Math.floor(i/columns)*step,step-3,
    t.squares[(i*17+Math.floor(i/columns)*11)%5]),i)).join('');
}
add('hero',1280,420,c.name+' · '+c.role+' · '+c.specialization.join(', '),t=>{
  const terminal = rect(77,65,290,290,t.background,19,'stroke="'+t.border+'" stroke-width="2"') +
    mosaic(t,98,86,11,11,23) +
    rect(105,134,234,151,t.background,15,'stroke="'+t.accent+'" stroke-width="2"') +
    rect(106,170,232,1,t.border,0) +
    [126,143,160].map((x,i)=>square(x,150,8,t.squares[2+i])).join('') +
    [[147,193],[164,210],[181,227],[164,244],[147,261],
      [222,261],[239,261],[256,261],[273,261]].map(([x,y],i)=>
        motion(square(x,y,14,i<5?t.accent:t.text),i)).join('');
  const portraitArt = c.avatarMode === 'terminal' ? terminal : portrait ? Array.from({length:1600},(_,i)=>{
    const x=i%40, y=Math.floor(i/40);
    const distance=Math.hypot((x-19.5)/20,(y-19.5)/20);
    const shade=Math.min(6,Math.floor(portrait[i]*7/256));
    return distance>1.19 ? '' : motion(square(62+x*8,50+y*8,7,t.portrait[shade]),x+y);
  }).join('') : mosaic(t,70,78,16,14,18) + rect(85,114,240,178,t.background,16) + pixelText('NE',108,143,18,[t.accent]);
  const name = fit(c.headerName,10);
  const step = Math.min(17,Math.floor(740/(chars(name).length*6 || 1)));
  return '<rect x="1" y="1" width="1278" height="418" rx="23" fill="url(#wash)"/>'+
    rect(50,38,344,344,t.squares[0],18)+portraitArt+
    pixelText(name,444,65,step,[t.accent,t.accent,t.text])+
    '<g opacity="0" class="sweep">'+rect(445,61,60,125,'url(#shine)',0)+'</g>'+
    textAt(444,230,fit(c.name,33),32,t.text)+textAt(444,272,fit(c.role,37),28,t.text)+
    textAt(444,307,fit(c.specialization.join(' • '),57),22,t.muted)+
    (c.location.visible ? textAt(444,359,fit(c.location.display,31),21,t.muted) : '')+
    (c.status ? rect(897,330,331,48,t.squares[0],12)+square(914,349,10,t.accent)+textAt(937,361,fit(c.status,25),19,t.text):'');
});

const journey = c.experience.slice(0,7);
add('journey',1280,160+journey.length*49,'Engineering Journey · '+journey.map(item=>item.message).join('; '),t=>
  heading(t,'Engineering Journey','git log --graph --oneline')+
  textAt(1237,91,'decorative commit IDs',17,t.muted,'text-anchor="end"')+
  (journey.length ? '<path class="branch" d="M62 143v'+(journey.length-1)*49+'" pathLength="1" stroke="'+t.accent+'" stroke-width="2"/>' : '')+
  journey.map((item,i)=>{
    const y=143+i*49;
    const hash=createHash('sha256').update(item.message).digest('hex').slice(0,7);
    return motion(square(56,y-6,12,t.accent)+textAt(89,y+7,hash,20,t.accent)+
      textAt(199,y+7,fit(item.message,i ? 64 : 53),20,t.text)+
      (!i?textAt(989,y+6,'(HEAD -> main)',17,t.accent,'text-anchor="end"'):'')+
      textAt(1236,y+6,fit(item.date || item.status,23),17,t.muted,'text-anchor="end"'),i);
  }).join('')
);

const category = new Map(Object.entries(c.technologies).flatMap(([group,names])=>names.map(name=>[name,group])));
const featured = c.featured.slice(0,8);
const tools = [...category].filter(([name])=>!featured.includes(name));
add('stack',1280,330+Math.ceil(tools.length/4)*48,'Tech Stack · '+[...category.keys()].join(', '),t=>
  heading(t,'Tech Stack')+
  featured.map((name,i)=>{
    const x=42+i*151;
    return motion(rect(x,88,137,137,t.squares[0],13)+icon(name,x+47,105,43,t.accent)+
      textAt(x+68.5,179,fit(name,13),17,t.text,center)+
      textAt(x+68.5,204,category.get(name) ?? '',15,t.muted,center),i);
  }).join('')+
  textAt(42,285,'Tools & Environment',27,t.text)+
  tools.map(([name],i)=>{
    const x=43+i%4*302,y=313+Math.floor(i/4)*48;
    return motion(icon(name,x,y,22,t.accent)+textAt(x+34,y+18,fit(name,23),18,t.muted),i);
  }).join('')
);

const period = () => data ? (sample ? 'SAMPLE · ' : '')+data.from+' → '+data.through : 'GitHub data unavailable';
const metrics = [['commits','Commits'],['pulls','Pull requests'],['issues','Issues'],['stars','Stars'],['repositories','Repositories']];
add('activity',630,380,'GitHub Activity · '+(sample?'Sample data':metrics.map(([key,label])=>label+': '+(data?.metrics[key]??'Unavailable')).join(', ')),t=>{
  const max=Math.max(1,...metrics.map(([key])=>data?.metrics[key]??0));
  const positive=metrics.map(([key])=>data?.metrics[key]).filter(n=>n>0);
  const compress=max/Math.min(...positive)>6;
  return heading(t,'GitHub Activity',period())+rect(35,290,560,1,t.border,0)+metrics.map(([key,label],i)=>{
    const x=76+i*119,n=data?.metrics[key],height=n>0?Math.max(1,Math.round(6*(compress?Math.log1p(n)/Math.log1p(max):n/max))):0;
    return textAt(x,268-height*22,n??'Unavailable',n==null?15:25,t.text,center)+
      Array.from({length:height},(_,j)=>motion(square(x-9,271-j*22,18,t.squares[2+(j%3)]),i+j,'drop')).join('')+
      (height?'':rect(x-9,271,18,12,'none',3,'stroke="'+t.muted+'" stroke-dasharray="'+(n===0?'0':'3 3')+'"'))+
      textAt(x,318,label,15,t.muted,center);
  }).join('')+textAt(42,354,'Stars & repositories · public owned repositories',17,t.muted);
},49);

function percentages(languages) {
  const total=languages.reduce((sum,l)=>sum+l.bytes,0);
  if (!total) return [];
  const groups=languages.slice(0,7);
  if (languages.length>7) groups.push({name:'Other',bytes:languages.slice(7).reduce((sum,l)=>sum+l.bytes,0)});
  const rows=groups.map(l=>({...l,percent:Math.floor(100*l.bytes/total),remainder:100*l.bytes%total}));
  const missing=100-rows.reduce((sum,l)=>sum+l.percent,0);
  [...rows].sort((a,b)=>b.remainder-a.remainder).slice(0,missing).forEach(l=>l.percent++);
  return rows;
}
const languages=percentages(data?.languages??[]);
add('languages',630,380,'Languages · '+(sample?'Sample data':languages.map(l=>l.name+' '+l.percent+'%').join(', ')||'Unavailable'),t=>
  heading(t,'Languages',sample?'SAMPLE · Repository language bytes':'Language bytes · public owned repositories')+
  (languages.length ? languages.flatMap(l=>Array(l.percent).fill(safeColor(l.color,t.accent))) :
    Array(100).fill(t.squares[0])).map((color,i)=>motion(square(42+i%10*22,121+Math.floor(i/10)*22,18,color),i%10)).join('')+
  (languages.length ? languages.map((l,i)=>square(292,128+i*27,14,safeColor(l.color,t.accent))+
    textAt(320,141+i*27,fit(l.name,21),18,t.text)+textAt(588,141+i*27,l.percent+'%',18,t.muted,'text-anchor="end"')).join('') :
    textAt(292,151,'Unavailable',23,t.muted))
,49);

const levels=['NONE','FIRST_QUARTILE','SECOND_QUARTILE','THIRD_QUARTILE','FOURTH_QUARTILE'];
add('contributions',1280,420,'Contribution Activity · '+(sample?'Sample data':data?.days?data.total+' contributions, '+data.from+' to '+data.through:'Unavailable'),t=>{
  const days=new Map(data?.days?.map(d=>[d.date,d]));
  const start=data ? Date.parse(data.from) : Date.UTC(2024,0,7);
  const offset=new Date(start).getUTCDay();
  const finish=data?.streaks?.longestEnd?Date.parse(data.streaks.longestEnd):0;
  const begin=finish-((data?.streaks?.longest??0)-1)*86400000;
  let heat='', labels='', lastMonth=-3;
  for(let i=0;i<365;i++){
    const date=new Date(start+i*86400000),day=days.get(date.toISOString().slice(0,10));
    const col=Math.floor((i+offset)/7), row=(i+offset)%7,x=91+col*21,y=151+row*21;
    if (data?.days && (i===0||date.getUTCDate()===1) && col-lastMonth>=3 && col<52) {
      labels+=textAt(x,137,new Intl.DateTimeFormat('en',{month:'short',timeZone:'UTC'}).format(date),16,t.muted);
      lastMonth=col;
    }
    const highlight=day && finish && +date>=begin && +date<=finish;
    heat+=motion(rect(x,y,17,17,t.squares[Math.max(0,levels.indexOf(day?.contributionLevel))],4,
      highlight?'stroke="'+t.text+'" stroke-opacity=".65" stroke-width="1.4"':''),Math.floor(col*8/53));
  }
  return heading(t,'Contribution Activity',data?.days?period():'Contribution calendar unavailable')+labels+heat+
    ['Mon','Wed','Fri'].map((label,i)=>textAt(43,185+i*42,label,15,t.muted)).join('')+
    [[data?.total,'Contributions'],[data?.streaks?.current,'Current streak'],[data?.streaks?.longest,'Longest in period']].map(([n,label],i)=>
      textAt(43+i*287,355,n==null?'Unavailable':n+(i?' days':''),27,t.text)+textAt(43+i*287,386,label,18,t.muted)).join('')+
    textAt(946,382,'Less',16,t.muted)+t.squares.map((color,i)=>square(1001+i*23,366,17,color)).join('')+
    textAt(1125,382,'More',16,t.muted);
});

const projects=c.projects.slice(0,4).flatMap((p,i)=>{
  if(p.display==='hidden') return [];
  const full=p.display==='full'&&(p.visibility==='public'||c.visibility.allowPrivateProjectDetails);
  const name=full?p.name:p.anonymousName;
  return name?[{...p,i,name,description:full?p.description:p.anonymousDescription,tags:full?p.tags:[],language:full?p.language:null,url:full?safeLink(p.url):null}]:[];
});
if(projects.length) add('projects',1280,136,'Featured Projects · Selected work and engineering projects',t=>
  heading(t,'Featured Projects','Selected work and engineering projects')+mosaic(t,1105,41,7,3,17));
for(const p of projects) {
  add('project-'+(p.i+1),630,276,p.name+' · '+p.description,t=>{
    const accent=[t.accent,t.text,t.muted,t.accent][p.i];
    const lines=wrap(p.description,48);
    return mosaic(t,508,24,5,4,17)+rect(32,25,46,46,t.squares[0],10)+icon('project',42,35,26,accent)+
      motion(textAt(32,110,fit(p.name,33),29,t.text)+
      lines.slice(0,4).map((line,i)=>textAt(32,147+i*23,i===3&&lines.length>4?fit(line+' …',48):line,19,t.muted)).join('')+
      textAt(32,251,fit([p.language,...p.tags].filter(Boolean).join('  ·  '),54),17,accent),5);
  },49,p.url);
}

const socials=Object.entries(c.social).map(([name,value])=>[name,safeLink(value,name==='Email')]).filter(([,url])=>url);
if(socials.length) add('connect',1280,103,'Connect',t=>heading(t,'Connect')+mosaic(t,1105,24,7,3,17));
for(const [name,url] of socials) add('link-'+name.toLowerCase(),285,78,'Connect on '+name,t=>
  icon(name,20,23,32,t.accent)+textAt(67,49,name,25,t.text)+motion(square(249,33,12,t.accent),2),23,url);
add('footer',1280,140,'git push origin main · Everything up-to-date',t=>
  textAt(42,48,'$ git push origin main',25,t.text)+
  Array.from({length:19},(_,i)=>motion(square(43+i*23,75,16,t.squares[2+i%3]),Math.floor(i*8/19))).join('')+
  motion(textAt(504,91,'Everything up-to-date',21,t.accent),8)+
  textAt(42,121,'Built with Java, TypeScript and a little curiosity.',17,t.muted));

export function picture(card,theme) {
  const path='profile/cards/'+card.id;
  const img='<img src="'+path+'.'+(theme??'light')+'.svg" width="'+card.width+'%" alt="'+esc(card.alt)+'">';
  const markup=theme?img:'<picture><source media="(prefers-color-scheme: dark)" srcset="'+path+'.dark.svg">'+img+'</picture>';
  return card.url?'<a href="'+esc(card.url)+'">'+markup+'</a>':markup;
}
export function layout(theme) {
  const lines=[];
  let group=[];
  function flush(){if(group.length) lines.push('<p align="center">'+group.join(' ')+'</p>');group=[];}
  for(const card of cards){
    if(card.width===100||card.id==='project-1'||card.id==='link-github') flush();
    group.push(picture(card,theme));
    if(group.length>=Math.floor(100/card.width)) flush();
    if(card.id==='hero') lines.push(...c.bio.map(p=>esc(p)));
  }
  flush();
  return lines.join('\n\n');
}

async function render(){
  await mkdir(file('cards/'),{recursive:true});
  const output=new Set();
  const duration=Number.isFinite(c.animationDuration)&&c.animationDuration>0?c.animationDuration:12;
  const keyframes=Array.from({length:9},(_,i)=>['reveal','drop'].map(kind=>
    '@keyframes '+kind+i+'{0%,'+(i+0.1)+'%{opacity:.48;transform:translateY('+(kind==='drop'?-7:3)+'px)}'+
    (i+6.8)+'%,85%,95%,100%{opacity:1;transform:none}91%{opacity:.87;transform:none}}').join('')).join('');
  for(const card of cards) for(const theme of ['light','dark']){
    const t=Object.fromEntries(Object.entries(c.palette[theme]).map(([k,v])=>[k,Array.isArray(v)?v.map(s=>safeColor(s,'#2563EB')):safeColor(v,'#2563EB')]));
    const body=card.draw(t);
    const used=body.match(/<text\b[^>]*>(.*?)<\/text>/gs)?.join('')??'';
    const embedded=await subset(font,used+'éíáãçóúõê…→•&<>', {targetFormat:'woff2'});
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+card.w+'" height="'+card.h+'" viewBox="0 0 '+card.w+' '+card.h+'" role="img">'+
      '<title>'+esc(card.alt)+'</title><defs><linearGradient id="wash" x2="1" y2="1"><stop stop-color="'+t.squares[0]+'"/><stop offset=".58" stop-color="'+t.background+'"/></linearGradient>'+
      '<linearGradient id="shine"><stop stop-color="#FFFFFF" stop-opacity="0"/><stop offset=".5" stop-color="#FFFFFF" stop-opacity=".22"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient></defs>'+
      '<style>@font-face{font-family:JetBrains;src:url(data:font/woff2;base64,'+embedded.toString('base64')+') format("woff2")}'+
      'text{font-family:JetBrains,"JetBrains Mono",Consolas,monospace}.reveal,.drop,.branch,.sweep{animation-duration:'+duration+'s;animation-iteration-count:infinite;animation-timing-function:ease-in-out}'+
      keyframes+'.branch{animation-name:branch;stroke-dasharray:1}@keyframes branch{0%{stroke-dashoffset:1}15%,100%{stroke-dashoffset:0}}'+
      '.sweep{animation-name:sweep}@keyframes sweep{15%,39%{opacity:0;transform:translateX(0)}43%{opacity:1}52%,100%{opacity:0;transform:translateX(610px)}}'+
      '@media(prefers-reduced-motion:reduce){.reveal,.drop,.branch,.sweep{animation:none!important}}</style>'+
      rect(1,1,card.w-2,card.h-2,t.background,23,'stroke="'+t.border+'" stroke-width="2"')+body+'</svg>\n';
    const name=card.id+'.'+theme+'.svg';
    output.add(name);
    await writeFile(file('cards/'+name),svg);
  }
  for(const name of await readdir(file('cards/'))) if (/^(hero|journey|stack|activity|languages|contributions|projects|project-[1-4]|connect|link-(github|linkedin|email|instagram)|footer)\.(light|dark)\.svg$/.test(name)&&!output.has(name)) await unlink(file('cards/'+name));
  await writeFile(file('../README.md'),'<!-- Generated by profile/render.mjs -->\n\n'+layout()+
    '\n\n<details>\n<summary>Activity data and profile setup</summary>\n\n'+
    'The heatmap and contribution counts cover the displayed 365 UTC dates. GitHub defines eligible commits, pull requests and issues. Contribution data is withheld when the API indicates restricted or nonpublic activity. Streaks count consecutive calendar days within that window. Missing days break a streak, and today has until midnight UTC to become active.\n\n'+
    'Repository counts, received stars and language bytes include all owned public repositories, including forks. Language percentages use the largest remainder method. Followers are the current public follower count in the local cache. Journey hashes are decorative identifiers.\n\n'+
    'Edit the profile in `profile/config.json`. Keep private draft details out of any configuration you publish. Set `avatarMode` to `photo` and replace `profile/assets/avatar.png` to use a portrait. Run `npm ci`, `npm run fetch`, `npm run render` and `npm run preview`. For local refreshes use a GitHub token with public-only access in `GITHUB_TOKEN`.\n\n</details>\n');
  console.log('Generated '+output.size+' SVG cards and README.md.');
}

if (import.meta.main) await render();
