const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),{WebSocketServer}=require('ws');
const PORT=process.env.PORT||3000,DB=path.join(__dirname,'users.json'),PAGE=fs.readFileSync(path.join(__dirname,'index.html'));
const users=Object.create(null);try{Object.assign(users,JSON.parse(fs.readFileSync(DB,'utf8')))}catch(e){}
const save=()=>fs.writeFileSync(DB,JSON.stringify(users)),tokens=new Map(),tries=new Map(),rooms=new Map();
const hash=(pw,salt)=>crypto.scryptSync(pw,salt,32).toString('hex');
const reply=(res,c,o)=>{res.writeHead(c,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(o))};

function login(req,res){let b='';
 req.on('data',d=>{b+=d;if(b.length>1024)req.destroy()});
 req.on('end',()=>{
  const ip=(req.headers['x-forwarded-for']||'').split(',')[0].trim()||req.socket.remoteAddress,n=(tries.get(ip)||0)+1;tries.set(ip,n);
  if(n>20)return reply(res,429,{e:'시도가 너무 많아요. 1분 뒤에 다시 해 주세요.'});
  let j;try{j=JSON.parse(b)}catch(e){return reply(res,400,{e:'요청 형식이 올바르지 않아요.'})}
  const id=String(j.id||'').trim(),pw=String(j.pw||'');
  if(!id)return reply(res,400,{e:'아이디를 입력해 주세요.'});
  if(id.length<2||id.length>16)return reply(res,400,{e:'아이디는 2자 이상 16자 이하여야 해요.'});
  if(!/^[A-Za-z0-9_가-힣]+$/.test(id))return reply(res,400,{e:'아이디에는 영문, 숫자, 한글, _만 쓸 수 있어요. 공백이나 다른 기호는 안 돼요.'});
  if(!pw)return reply(res,400,{e:'비밀번호를 입력해 주세요.'});
  if(pw.length<6)return reply(res,400,{e:'비밀번호는 6자 이상이어야 해요.'});
  if(pw.length>100)return reply(res,400,{e:'비밀번호는 100자 이하여야 해요.'});
  let u=users[id];
  if(!u){const salt=crypto.randomBytes(16).toString('hex');u=users[id]={salt,hash:hash(pw,salt)};try{save()}catch(e){delete users[id];console.error(e);return reply(res,500,{e:'서버가 계정을 저장하지 못했어요. 서버의 저장 공간(users.json)에 쓸 수 있는지 확인해 주세요.'})}}
  else if(!crypto.timingSafeEqual(Buffer.from(hash(pw,u.salt)),Buffer.from(u.hash)))return reply(res,401,{e:'이미 가입된 아이디예요. 비밀번호가 맞지 않아요. 새로 가입하려면 다른 아이디를 써 주세요.'});
  const token=crypto.randomBytes(24).toString('hex');tokens.set(token,id);reply(res,200,{token,name:id})})}

const srv=http.createServer((req,res)=>{
 if(req.method==='GET'&&req.url.split('?')[0]==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(PAGE)}
 if(req.method==='POST'&&req.url==='/api/login')return login(req,res);
 res.writeHead(404);res.end()});
setInterval(()=>tries.clear(),60000);

const wss=new WebSocketServer({server:srv,path:'/ws',maxPayload:2048});
wss.on('connection',(ws,req)=>{
 const q=new URL(req.url,'http://x').searchParams,code=(q.get('room')||'').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,20);let name=tokens.get(q.get('token')),guest=false;
 if(!name){const gn=String(q.get('guest')||'').trim();if(gn){if(!/^[A-Za-z0-9_가-힣 ]{1,12}$/.test(gn))return ws.close(4004);name=gn+'(손님)';guest=true}}
 if(!name||!code)return ws.close(4001);
 let room=rooms.get(code);if(!room){if(guest)return ws.close(4003);rooms.set(code,room=new Map())}
 if(room.size>=8)return ws.close(4002);
 const id=crypto.randomBytes(3).toString('hex'),me={name,p:{}},snap={};
 room.forEach((m,k)=>{snap[k]={name:m.name,p:m.p}});
 ws.send(JSON.stringify({t:'hi',id}));ws.send(JSON.stringify({t:'snap',peers:snap}));room.set(id,Object.assign(me,{ws}));
 const bc=o=>{const s=JSON.stringify(o);room.forEach((m,k)=>{if(k!==id&&m.ws.readyState===1)m.ws.send(s)})};
 ws.on('message',d=>{let j;try{j=JSON.parse(d)}catch(e){return}
  if(j.t!=='p'||!j.p||typeof j.p!=='object')return;
  const p={};for(const k of ['p','x','z','y','h','l','b','k','g','w','dn','rv','sd','ch'])if(k in j.p)p[k]=j.p[k];
  if(p.g!=null&&!(Array.isArray(p.g)&&p.g.length===2&&p.g.every(Number.isFinite)))delete p.g;
  if(p.rv!=null&&(typeof p.rv!=='string'||p.rv.length>12))delete p.rv;
  if(p.sd!=null&&!Number.isFinite(p.sd))delete p.sd;
  for(const k in p){if(p[k]===null)delete me.p[k];else me.p[k]=p[k]}
  bc({t:'p',id,name,p})});
 ws.on('close',()=>{room.delete(id);bc({t:'l',id});if(!room.size)rooms.delete(code)})});
srv.listen(PORT,()=>console.log('http://localhost:'+PORT));
