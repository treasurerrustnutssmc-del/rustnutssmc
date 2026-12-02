// Run with node scripts/preview-guest-pass.mjs. Serves fictional event data on loopback only.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname,resolve,sep,extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const port=Number(process.env.GUEST_FIXTURE_PORT || 8792);
const base='http://127.0.0.1:'+port;
const ride='00000000-0000-4000-8000-000000000001';
const card={id:randomUUID(),hostName:'Morgan · guest host',place:'West entrance beside the information tent',
  departsAt:'2030-04-07T00:20:00Z',contactText:'Look for the event flag.',recognition:{
    id:randomUUID(),description:'Blue bike with a silver luggage rack',portrait:{id:randomUUID()},bike:{id:randomUUID()}}};
const event={rideId:ride,title:'Fictional community ride',startsAt:'2030-04-07T02:00:00Z',endsAt:null,allDay:false,
  location:'Community park',cause:'Community fundraiser',about:'Local test event',jobs:['Marshal'],places:10,placesLeft:5,
  closesOn:null,bookingOpen:true,status:'on',declarationAvailable:false,
  event_url:'https://treasurerrustnutssmc-del.github.io/RUSTNUTS-APP/ride-68e58a114b/?charity='+ride};
const sessions=new Map();
const scenarios = {
  open:'Normal event and photos', withdrawn:'Withdraw meet-up', cancelled:'Cancel event',
  missing:'Remove event from public list', publicError:'Fail public event refresh', stateError:'Fail pass refresh',
  lost:'Lose next booking response after commit', photoError:'Fail photo download', short:'Expire photos after two seconds'
};
let scenario='open';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.jpg':'image/jpeg','.png':'image/png','.ico':'image/x-icon','.webp':'image/webp','.ttf':'font/ttf'};
http.createServer(async(req,res)=>{
  const {pathname}=new URL(req.url,base);
  const json=(status,value)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));};
  try {
    if(pathname==='/controls'){
      res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
      return res.end('<h1>Fictional guest-pass scenarios</h1><p>Active: '+scenarios[scenario]+'</p><p>Choose a scenario here, then refresh events or show photos on the booking tab.</p>'+
        Object.entries(scenarios).map(([id,label])=>'<form method="post" action="/controls/'+id+'"><button>'+label+'</button></form>').join(''));
    }
    if(pathname.startsWith('/controls/') && req.method==='POST'){
      const next=pathname.slice('/controls/'.length);
      if(req.headers.origin!==base || !Object.hasOwn(scenarios,next))return json(403,{});
      scenario=next;res.writeHead(303,{location:'/controls'});return res.end();
    }
    if(pathname==='/api/guest-charity-events'){
      if(scenario==='publicError')return json(503,{});
      return json(200,{events:scenario==='missing'?[]:[{...event,status:scenario==='cancelled'?'cancelled':'on'}]});
    }
    if(pathname==='/api/visit')return json(200,{ok:true});
    if(pathname.startsWith('/api/guest-pass/')){
      let body='';for await(const chunk of req){body+=chunk;if(body.length>8192)return json(400,{});}
      const b=JSON.parse(body);
      if(req.method!=='POST'||b.ride!==ride||!(/^[0-9a-f]{64}$/.test(b.token)))return json(400,{});
      if(pathname.endsWith('/book')&&!sessions.has(b.token))sessions.set(b.token,{request:b.request,meetup:null,
        receipt:{rideId:ride,reference:randomUUID(),expiresAt:new Date(Date.now()+3600000).toISOString()},partySize:1+Number(b.signup.pillion)+b.signup.guests});
      const s=sessions.get(b.token);
      const open=!['withdrawn','missing','cancelled'].includes(scenario);
      if(pathname.endsWith('/state') && scenario==='stateError')return json(503,{});
      if(pathname.endsWith('/book') && scenario==='lost'){
        scenario='open';return res.destroy();
      }
      if(pathname.endsWith('/state'))return json(200,{ok:true,state:s?{...s.receipt,booking:{status:'reserved',partySize:s.partySize},
        eventStatus:scenario==='cancelled'?'cancelled':scenario==='missing'?'unavailable':'on',
        meetups:open?[card]:[],meetup:s.meetup?{...s.meetup,status:open?'joined':'unavailable'}:null}:null});
      if(!s)return json(400,{error:'This event pass is unavailable.'});
      if(pathname.endsWith('/book'))return json(200,{ok:true,receipt:s.receipt});
      if(b.publication!==card.id)return json(400,{});
      if(pathname.endsWith('/meetup')){
        if(b.joined&&!open)return json(400,{error:'That guest meet-up is unavailable.'});
        s.meetup=b.joined?{id:b.publication,status:'joined',displayName:b.displayName,people:b.people}:null;return json(200,{ok:true});}
      if(pathname.endsWith('/photo'))return json(200,{ok:true,photo:{url:base+'/storage/v1/object/sign/guest-meetup-media/'+b.media+'.jpg?token=fixture',expiresAt:new Date(Date.now()+(scenario==='short'?2000:45000)).toISOString()}});
      return json(404,{});
    }
    if(pathname.startsWith('/storage/v1/object/sign/guest-meetup-media/')){
      if(scenario==='photoError')return json(503,{});
      res.writeHead(200,{'content-type':'image/jpeg','cache-control':'no-store'});return res.end(await readFile(resolve(root,'rustnuts-smc-logo.jpg')));
    }
    const file=resolve(root,'.'+(pathname==='/'?'/charity.html':decodeURIComponent(pathname)));
    if(!file.startsWith(root+sep)||!mime[extname(file)])return json(404,{});
    let content=await readFile(file);
    if(pathname==='/app/site-api.js')content=content.toString().replace('https://mfhbvsybudneimgbfjpy.supabase.co/functions/v1/site-api',base+'/api');
    res.writeHead(200,{'content-type':mime[extname(file)],'cache-control':'no-store'});res.end(content);
  }catch{json(400,{});}
}).listen(port,'127.0.0.1',()=>console.log('Fictional booking preview: '+base+'/charity.html'));
