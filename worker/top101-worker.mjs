import { loadTop101 } from '../assets/top101-ranking.mjs';
import { resolveTop101, planSync } from '../scripts/top101-sync.mjs';

const ORIGIN = 'https://spotifypowerrankings.danteivery88.workers.dev';
const CLIENT = '2794b03b59a249b6a55006c083344dd0';
const PLAYLIST = '2z2sua7oEGEhO1hWqY3NU7';
const STATS_USER = '31c4puiblaxm3wzzwg3hfc7t75yq';
const START = Date.parse('2020-11-01T00:00:00-04:00');
const CALLBACK = ORIGIN + '/callback';
const SCOPES = 'playlist-read-private playlist-modify-public playlist-modify-private';
const playlistPath = '/playlists/' + PLAYLIST;
const json = (obj, status=200) => Response.json(obj,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const cookies = req => Object.fromEntries((req.headers.get('Cookie')||'').split(';').map(x=>x.trim().split('=')).filter(x=>x.length===2));
const COOKIE = '__Host-spr-pkce';
const cookie = value => COOKIE+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+ (value?600:0);

async function token(body) {
  const r=await fetch('https://accounts.spotify.com/api/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...body,client_id:CLIENT})});
  if(!r.ok) {
    const data=await r.json().catch(()=>({}));
    const allowed=['invalid_grant','invalid_client','invalid_request','unsupported_grant_type','invalid_scope'];
    const reason=allowed.includes(data.error)?data.error:'http_'+r.status;
    throw Error('token_'+reason);
  }
  const data=await r.json();
  if(!data.access_token)throw Error('Spotify did not return an access token');
  return data;
}
async function spotify(access,path,method='GET',body) {
  const r=await fetch('https://api.spotify.com/v1'+path,{method,headers:{Authorization:'Bearer '+access,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  if(!r.ok)throw Error((path==='/me'?'profile':'playlist')+'_http_'+r.status);
  return r.json();
}
async function owner(access) {
  const [me,list]=await Promise.all([spotify(access,'/me'),spotify(access,playlistPath+'?fields=id,owner(id),snapshot_id')]);
  if(!me.id||list.id!==PLAYLIST||list.owner?.id!==me.id)throw Error('owner_mismatch');
  return me.id;
}
async function readPlaylist(access) {
  const meta=()=>spotify(access,playlistPath+'?fields=id,owner(id),snapshot_id');
  const before=await meta(), uris=[];
  for(let offset=0;offset<1000;) {
    const p=await spotify(access,playlistPath+'/items?limit=50&offset='+offset);
    if(!Array.isArray(p.items))throw Error('Invalid Spotify playlist page');
    for(const row of p.items) {
      const t=row.item??row.track;
      if(row.is_local||t?.is_local||!/^spotify:track:[A-Za-z0-9]{22}$/.test(t?.uri||''))throw Error('Playlist contains a local or unavailable item');
      uris.push(t.uri);
    }
    offset+=p.items.length;
    if(!p.next)break;
    if(!p.items.length||offset>=1000)throw Error('Incomplete playlist pagination');
  }
  const after=await meta();
  if(!before.snapshot_id||before.snapshot_id!==after.snapshot_id)throw Error('Playlist changed while reading; retry');
  return {uris,snapshot:after.snapshot_id,owner:after.owner?.id};
}

export class Top101Sync {
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.busy=false;}
  async fetch(req) {
    const route=new URL(req.url).pathname, store=this.ctx.storage;
    if(route==='/status') {
      const auth=await store.get('auth'), last=await store.get('status');
      return json({connected:!!auth, status:last?.state||'not_connected', lastSyncedAt:last?.lastSyncedAt||null});
    }
    if(route==='/authorize'&&req.method==='POST') {
      if(this.busy)return json({error:'sync_busy'},409);
      this.busy=true;
      try {
        const {code,verifier}=await req.json();
        const grant=await token({grant_type:'authorization_code',code,code_verifier:verifier,redirect_uri:CALLBACK});
        if(!grant.refresh_token)throw Error('missing_refresh_token');
        const scopes=new Set((grant.scope||'').split(' '));
        if(!SCOPES.split(' ').every(x=>scopes.has(x)))throw Error('missing_scopes');
        const account=await owner(grant.access_token);
        const prior=await store.get('auth');
        if(prior&&prior.account!==account)throw Error('owner_mismatch');
        await store.put('auth',{account,refresh:grant.refresh_token});
        await store.delete('target');
        await store.put('status',{state:'queued'});
        await store.setAlarm(Date.now()+1000);
        return json({connected:true});
      }catch(e){
        const message=String(e?.message||'');
        const safe=/^(token_(invalid_grant|invalid_client|invalid_request|unsupported_grant_type|invalid_scope|http_\d{3})|(profile|playlist)_http_\d{3}|owner_mismatch|missing_scopes|missing_refresh_token)$/.test(message)?message:'backend_error';
        console.warn('Spotify connection failed:',safe);
        return json({error:safe},400);
      }
      finally{this.busy=false;}
    }
    if(route==='/weekly'&&req.method==='POST') {
      if(await store.get('auth')&&!this.busy&&!await store.getAlarm())await store.setAlarm(Date.now()+1000);
      return json({queued:true});
    }
    return json({error:'Not found'},404);
  }
  async alarm(){
    if(this.busy){await this.ctx.storage.setAlarm(Date.now()+60000);return;}
    this.busy=true;
    const store=this.ctx.storage;
    const oldStatus=await store.get('status');
    try{
      const auth=await store.get('auth');
      if(!auth)return;
      const grant=await token({grant_type:'refresh_token',refresh_token:auth.refresh});
      if(grant.refresh_token)await store.put('auth',{account:auth.account,refresh:grant.refresh_token});
      const access=grant.access_token;
      const before=await readPlaylist(access);
      if(before.owner!==auth.account)throw Error('Playlist ownership changed');
      let target=await store.get('target');
      if(!target){
        // Freeze one cutoff for the whole reconciliation.
        const ranked=await loadTop101({userId:STATS_USER,startMs:START,endMs:Date.now()});
        target={uris:resolveTop101(ranked,before.uris),created:Date.now()};
        await store.put('target',target);
        await store.put('backup',{uris:before.uris,snapshot:before.snapshot,created:Date.now()});
      }
      if(Date.now()-target.created>24*3600000)throw Error('Sync target expired; reauthorize or wait for next weekly run');
      const plan=planSync(before.uris,target.uris);
      if(!plan.ops.length){
        await store.delete('target');
        await store.put('status',{state:'verified',lastSyncedAt:new Date().toISOString()});
        return;
      }
      let snapshot=before.snapshot;
      // Bound each invocation; re-read and re-plan before the next batch.
      for(const op of plan.ops.slice(0,8)){
        const latest=await spotify(access,playlistPath+'?fields=id,owner(id),snapshot_id');
        if(latest.owner?.id!==auth.account||latest.snapshot_id!==snapshot)throw Error('Concurrent playlist change detected');
        const body=op.method==='POST'?op.body:{...op.body,snapshot_id:snapshot};
        const result=await spotify(access,playlistPath+'/items',op.method,body);
        if(!result.snapshot_id)throw Error('No mutation confirmation');
        snapshot=result.snapshot_id;
      }
      await store.put('status',{state:'syncing',lastSyncedAt:oldStatus?.lastSyncedAt||null});
      await store.setAlarm(Date.now()+60000);
    }catch(e){
      // Never guess missing track identities, and do not blindly repeat failed mutations.
      await store.delete('target');
      const reason=String(e.message||'');
      const reauth=reason==='token_invalid_grant'||reason==='profile_http_401'||reason==='playlist_http_401';
      if(reauth)await store.delete('auth');
      await store.put('status',{state:reauth?'reauthorize':'needs_review',lastSyncedAt:oldStatus?.lastSyncedAt||null});
      console.warn('Top101 sync stopped:',String(e.message||'Unknown error').slice(0,200));
    }finally{this.busy=false;}
  }
}

function stub(env){return env.TOP101_SYNC.get(env.TOP101_SYNC.idFromName('only-top101-playlist'));}
export default {
  async fetch(req,env){
    const url=new URL(req.url);
    if(url.origin!==ORIGIN&&['/callback','/spotify/connect','/spotify/status'].includes(url.pathname))return json({error:'Use the official site'},400);
    if(url.pathname==='/spotify/status')return stub(env).fetch('https://internal/status');
    if(url.pathname==='/spotify/connect'&&req.method==='GET'){
      const state=random(), verifier=random();
      const challenge=b64url(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
      const p=new URLSearchParams({client_id:CLIENT,response_type:'code',redirect_uri:CALLBACK,scope:SCOPES,state,code_challenge_method:'S256',code_challenge:challenge,show_dialog:'false'});
      return new Response(null,{status:302,headers:{Location:'https://accounts.spotify.com/authorize?'+p,'Set-Cookie':cookie(state+'.'+verifier),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    if(url.pathname==='/callback'&&req.method==='GET'){
      const [state,verifier]=(cookies(req)[COOKIE]||'').split('.');
      const code=url.searchParams.get('code');
      let result='failed', reason='missing_code';
      if(url.searchParams.get('error')==='access_denied')reason='access_denied';
      else if(code){
        if(!state||!verifier)reason='missing_session';
        else if(state!==url.searchParams.get('state'))reason='state_mismatch';
        else{
          try{
            const r=await stub(env).fetch('https://internal/authorize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,verifier})});
            if(r.ok){result='connected';reason='';}
            else{const body=await r.json().catch(()=>({}));reason=body.error||'backend_error';}
          }catch{reason='backend_error';}
        }
      }
      const params=new URLSearchParams({spotify:result,...(reason?{reason}:{})});
      return new Response(null,{status:303,headers:{Location:ORIGIN+'/top101.html?'+params,'Set-Cookie':cookie(''),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
    }
    return env.ASSETS.fetch(req);
  },
  async scheduled(event,env,ctx){
    const hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'}).format(new Date(event.scheduledTime)));
    if(hour===9)ctx.waitUntil(stub(env).fetch('https://internal/weekly',{method:'POST'}));
  }
};
