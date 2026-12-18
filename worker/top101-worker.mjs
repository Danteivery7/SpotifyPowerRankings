import { loadTop101, extractSpotifyIds } from '../assets/top101-ranking.mjs';
import { planSync } from '../scripts/top101-sync.mjs';
import { easternMs, easternDateKey, shiftEasternDays } from '../assets/live-rankings.js';

const ORIGIN = 'https://spotifypowerrankings.danteivery88.workers.dev';
const CLIENT = '2794b03b59a249b6a55006c083344dd0';
const PLAYLIST = '2z2sua7oEGEhO1hWqY3NU7';
const STATS_USER = '31c4puiblaxm3wzzwg3hfc7t75yq';
const START = Date.parse('2020-11-01T00:00:00-04:00');
const CALLBACK = ORIGIN + '/callback';
const SCOPES = 'playlist-read-private playlist-modify-public playlist-modify-private';
const playlistPath = '/playlists/' + PLAYLIST;
const SYNC_VERSION = 'top101-complete-v10';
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
  if(!r.ok)throw Error((path==='/me'?'profile':path.startsWith('/search?')?'search':method==='GET'?'playlist':'playlist_write')+'_http_'+r.status);
  return r.json();
}
async function owner(access) {
  const [me,list]=await Promise.all([spotify(access,'/me'),spotify(access,playlistPath+'?fields=id,owner(id),snapshot_id')]);
  if(!me.id||list.id!==PLAYLIST||list.owner?.id!==me.id)throw Error('owner_mismatch');
  return me.id;
}
async function readPlaylist(access) {
  const meta=()=>spotify(access,playlistPath+'?fields=id,owner(id),snapshot_id');
  const before=await meta(), uris=[], tracks=[];
  for(let offset=0;offset<1000;) {
    const p=await spotify(access,playlistPath+'/items?limit=50&offset='+offset);
    if(!Array.isArray(p.items))throw Error('Invalid Spotify playlist page');
    for(const row of p.items) {
      const t=row.item??row.track;
      if(row.is_local||t?.is_local||!/^spotify:track:[A-Za-z0-9]{22}$/.test(t?.uri||''))throw Error('Playlist contains a local or unavailable item');
      const stableUri=/^spotify:track:[A-Za-z0-9]{22}$/.test(t.linked_from?.uri||'')?t.linked_from.uri:t.uri;
      uris.push(stableUri);
      tracks.push({...t,uri:stableUri});
    }
    offset+=p.items.length;
    if(!p.next)break;
    if(!p.items.length||offset>=1000)throw Error('Incomplete playlist pagination');
  }
  const after=await meta();
  if(!before.snapshot_id||before.snapshot_id!==after.snapshot_id)throw Error('Playlist changed while reading; retry');
  return {uris,tracks,snapshot:after.snapshot_id,owner:after.owner?.id};
}

const norm = value => String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’‘]/g,"'").trim();
const clean = value=>norm(value).replace(/[^a-z0-9]+/g,' ').trim();
const uriFor = id => 'spotify:track:'+id;
const titleBase = value=>clean(norm(value)
  .replace(/[\[(](?:feat\.?|ft\.?|featuring|with)\s+[^)\]]+[\])]/g,'')
  .replace(/\s+[-–—]\s+(?:single version|album version|explicit version|original version)$/,'')
  .replace(/\s*[\[(](?:single version|album version|explicit version|original version)[\])]\s*$/,''));
const known = {
  '1005952':'32V1lmNttnvLfz5elMA0DI',
  '1489480':'3sHrjHEXLk9z7EzBappaG6',
  '1791363':'1uYHWD1phIKvMbIAMrhUGp',
  '1936971':'0dvpwiB6Ssz73GMGo164UQ',
  '1177589':'3qjKqmA2YeH0a8DRoKj8iy',
  '25656586':'02w1rM6spvEcbFxd63xCl2',
  '1489491':'2QErvFddvI9I4QokOsQXdC',
  '303665':'57vxBYXtHMk6H1aD29V7PU',
  '1397115':'2HbKqm4o0w5wEeEFXm2sD4',
  '350962':'62cnlJ7kDMSm2B4bj4o9Oz',
  '1489492':'27BgDmciSjoxTG0almHTpZ',
  '944834':'7sjwaBQ6M3aVigYfBjm1sL',
  '303653':'7szuecWAPwGoV1e5vGu8tl',
  '350963':'6ksv4PtmfcY56riQEX1mTK',
  '1489495':'0ifooM33X1iBxVYyOkSbXW',
  '25656584':'2Ghp894n1laIf2w98VeAOJ',
  '1489508':'7y2SOXPaH6ORTya7ROEzy0',
  '1936969':'5PfQQ0qp6tIvu6KGBQs6Ew',
  '33166':'1bAvtmTl0F9loyz9AwPwp7',
  '183289':'3mTpegrOwRn0oJjv4TSbEE',
  '183296':'1CivPhVrRCMZixFOQe3NKx',
  '183297':'2a3QH6bZDNpeC2YUMH5A2K',
  '183300':'2wAJTrFhCnQyNSD3oUgTZO',
  '183689':'0trHOzAhNpGCsGBEu7dOJo',
  '303661':'7MbRsDg7GPxNXoqyFqLv02',
  '350972':'4ZPdLEztrlZqbJkgHNw54L',
  '533173':'7sWRlDoTDX8geTR8zzr2vt',
  '533286':'4fy6HNnu1XXq2j1Y56EP2H',
  '552655':'71SDPonZOsIKNtqnaX8LXj',
  '586391':'7LR85XLWw2yXqKBSI5brbG',
  '666136':'7pNTNVFBlvO4QUSYsLVV9A',
  '1364810':'25GyyK9CyZRiDCsPY51fIT',
  '1365475':'22L7bfCiAkJo5xGSQgmiIO',
  '1365579':'5jXNOgH5A7yI76BU9kaP6N',
  '1937068':'4qikXelSRKvoCqFcHLB2H2',
  '2752480':'1pHmmvnRsCqI56r8NZecvq',
  '2752591':'7lL3MvFWFFSD25pBz72Agj',
  '23536851':'0Thqjtu54vKMP06pwZkAWp'
};
function catalogScore(rank,t){
  if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(t?.uri||'')||t.is_playable===false)return null;
  const title=titleBase(rank.name), actualTitle=titleBase(t.name);
  if(!title||title!==actualTitle)return null;
  const expected=(rank.artistNames?.length?rank.artistNames:rank.artist?[rank.artist]:[]).map(clean).filter(Boolean);
  if(rank.id==='2752480'&&!expected.length)expected.push('kanye west');
  const actual=(t.artists||[]).map(a=>clean(a.name)).filter(Boolean);
  if(!expected.length||!expected.every(a=>actual.includes(a)))return null;
  // A featured performer may be represented in the title on one service and in
  // the artist array on the other. Treat ordering of artist credits as irrelevant.
  const featured=clean(rank.name);
  const extraCredits=actual.some(a=>!expected.includes(a)&&!featured.includes(a));
  const distance=rank.durationMs>0&&t.duration_ms>0?Math.abs(rank.durationMs-t.duration_ms):null;
  if(distance!==null&&distance>5000)return null;
  if(rank.explicit!==undefined&&t.explicit!==undefined&&rank.explicit!==t.explicit)return null;
  if(rank.isrc&&t.external_ids?.isrc&&norm(rank.isrc)!==norm(t.external_ids.isrc))return null;
  const albums=(rank.albumNames||[]).map(clean);
  const album=clean(t.album?.name);
  const albumMatch=albums.some(a=>a===album||a.includes(album)&&album.length>4||album.includes(a)&&a.length>4);
  if(extraCredits&&!(albumMatch&&distance!==null&&distance<3000))return null;
  return 100+(albumMatch?15:0)+(distance!==null?Math.max(0,10-distance/500):0)+(rank.isrc&&norm(rank.isrc)===norm(t.external_ids?.isrc)?100:0);
}
function chooseMatch(rank,tracks,used){
  const candidates=[...new Map(tracks.map(t=>[t?.uri,t])).values()]
    .filter(t=>!used.has(t?.uri))
    .map(t=>({t,score:catalogScore(rank,t)})).filter(x=>x.score!==null)
    .sort((a,b)=>b.score-a.score||String(a.t.uri).localeCompare(String(b.t.uri)));
  return candidates[0]?.t.uri||null;
}
async function resolveTrack(rank,before,access,used,prior){
  // Prefer a previously verified URI or the matching recording already in the
  // playlist, not a new edition of a song merely because stats.fm lists another ID.
  const previous=prior?.[rank.id];
  if(previous&&!used.has(previous))return previous;
  const ids=[...new Set(rank.spotifyIds||[])].map(uriFor).filter(uri=>!used.has(uri));
  const retained=ids.find(uri=>before.uris.includes(uri));
  if(retained)return retained;
  const match=chooseMatch(rank,before.tracks,used);
  if(match)return match;
  if(ids.length)return ids[0];
  // These are independently looked-up Spotify catalog IDs, tied to stable
  // stats.fm record IDs rather than rank positions.
  const explicit=known[rank.id];
  if(explicit&&!used.has(uriFor(explicit)))return uriFor(explicit);
  let details={};
  try{
    const response=await fetch('https://api.stats.fm/api/v1/tracks/'+encodeURIComponent(rank.id),{headers:{Accept:'application/json'}});
    if(response.ok){const payload=await response.json();details=payload.item??payload.track??payload;}
  }catch{}
  const additional=extractSpotifyIds(details).map(uriFor).filter(uri=>!used.has(uri));
  if(additional.length)return additional.find(uri=>before.uris.includes(uri))||additional[0];
  const enriched={...rank,isrc:rank.isrc||String(details.isrc??details.externalIds?.isrc??''),artistNames:rank.artistNames?.length?rank.artistNames:(details.artists||[]).map(a=>a.name).filter(Boolean)};
  // The title track is track one on the verified Spotify album. Use its
  // catalog listing if the current playlist and search metadata differ.
  if(rank.id==='188127767'){
    try{
      const album=await spotify(access,'/albums/3bSNhnaQQXpC639OQ4pMyP/tracks?limit=10&offset=0');
      const hit=chooseMatch(enriched,album.items||[],used);
      if(hit)return hit;
    }catch{/* Continue with Spotify catalog search below. */}
  }
  const artist=enriched.artistNames?.[0]||rank.artist||(rank.id==='2752480'?'Kanye West':'');
  const base=titleBase(rank.name);
  const queries=[base+' '+artist,'track:'+base+' artist:'+artist,base+' '+(rank.albumNames?.[0]||'')];
  for(const q of [...new Set(queries)]){
    const result=await spotify(access,'/search?'+new URLSearchParams({q,type:'track',limit:'10'}));
    const found=chooseMatch(enriched,result.tracks?.items||[],used);
    if(found)return found;
  }
  return null;
}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function sundayCutoff(now=Date.now()){
  const [y,m,d]=easternDateKey(now).split('-').map(Number);
  const day=new Date(Date.UTC(y,m-1,d)).getUTCDay();
  let cutoff=shiftEasternDays(easternMs({year:y,month:m,day:d,hour:9}),-day);
  if(cutoff>now)cutoff=shiftEasternDays(cutoff,-7);
  return cutoff;
}
async function confirmUnchanged(access,before,account){
  const latest=await spotify(access,playlistPath+'?fields=id,owner(id),snapshot_id');
  if(latest.owner?.id!==account||latest.snapshot_id!==before.snapshot)throw Error('Concurrent playlist change detected');
}
async function publishVerified(store,target,actual){
  if(!equal(actual.uris,target.uris)||actual.uris.length!==101||new Set(actual.uris).size!==101)throw Error('No mutation confirmation');
  const previousRanks=new Map((target.previousRanks||[]).map(x=>[x.id,x.rank]));
  const items=target.ranked.map((x,i)=>({...x,spotifyUri:target.uris[i],movement:target.previousRanks?(previousRanks.has(x.id)?previousRanks.get(x.id)-x.rank:'new'):null}));
  await store.put('published',{week:target.week,asOf:target.cutoff,comparisonAsOf:target.previousRanks?target.comparisonCutoff:null,items});
  await store.put('rebuildComplete',true);
  await store.delete('target');
  await store.put('status',{state:'verified',matched:101,playlistCount:101,lastSyncedAt:new Date().toISOString(),writes:target.writes||0});
}
function safeSyncError(error) {
  const message=String(error?.message||'');
  if(/^(?:token_[a-z0-9_]+|(?:playlist|playlist_write|search|profile)_http_\d{3}|unmatched_rank_\d{1,3})$/.test(message))return message;
  if(/stats\.fm/i.test(message))return 'stats_source_failed';
  if(/duplicate|invalid target/i.test(message))return 'duplicate_or_invalid_items';
  if(/concurrent|changed while/i.test(message))return 'playlist_changed';
  if(/local or unavailable/i.test(message))return 'unavailable_playlist_item';
  if(/expired/i.test(message))return 'sync_expired';
  if(/ownership/i.test(message))return 'owner_mismatch';
  if(/confirmation/i.test(message))return 'write_unconfirmed';
  return 'sync_backend_error';
}

export class Top101Sync {
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.busy=false;}
  kick(){if(!this.busy)this.ctx.waitUntil(this.alarm());}
  async fetch(req) {
    const route=new URL(req.url).pathname, store=this.ctx.storage;
    if(route==='/rankings')return json(await store.get('published')||{items:[]});
    if(route==='/status') {
      const auth=await store.get('auth');
      let last=await store.get('status');
      if(auth&&!this.busy&&await store.get('recoveryVersion')!==SYNC_VERSION){
        this.busy=true;
        try{
          await store.put('recoveryVersion',SYNC_VERSION);
          await store.delete('target');
          last={state:'queued',lastSyncedAt:last?.lastSyncedAt||null};
          await store.put('status',last);
          await store.setAlarm(Date.now()+1000);
        }finally{this.busy=false;}
      }
      // Do not rely solely on an alarm to start or resume a queued job.
      // Status polling can drive only the already authorized, pending fixed-playlist job.
      if(auth&&!this.busy&&['queued','syncing'].includes(last?.state)){
        this.kick();
      }
      return json({connected:!!auth, status:last?.state||'not_connected', lastSyncedAt:last?.lastSyncedAt||null, stage:last?.stage||null, matched:last?.matched??null, remaining:last?.remaining??null, reason:last?.reason||null, playlistCount:last?.playlistCount??null,writes:last?.writes??null,unmatched:last?.unmatched||[],version:SYNC_VERSION});
    }
    if(route==='/authorize'&&req.method==='POST') {
      if(this.busy)return json({error:'sync_busy'},409);
      this.busy=true;
      let accepted=false;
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
        await store.put('recoveryVersion',SYNC_VERSION);
        await store.put('status',{state:'queued'});
        await store.setAlarm(Date.now()+1000);
        accepted=true;
        return json({connected:true});
      }catch(e){
        const message=String(e?.message||'');
        const safe=/^(token_(invalid_grant|invalid_client|invalid_request|unsupported_grant_type|invalid_scope|http_\d{3})|(profile|playlist)_http_\d{3}|owner_mismatch|missing_scopes|missing_refresh_token)$/.test(message)?message:'backend_error';
        console.warn('Spotify connection failed:',safe);
        return json({error:safe},400);
      }
      finally{this.busy=false;if(accepted)this.kick();}
    }
    if(route==='/weekly'&&req.method==='POST') {
      const last=await store.get('status');
      if(await store.get('auth')&&!this.busy&&!['queued','syncing'].includes(last?.state)){
        await store.delete('target');
        await store.put('status',{state:'queued',weekly:true,lastSyncedAt:last?.lastSyncedAt||null});
        await store.setAlarm(Date.now()+1000);
        this.kick();
      }
      return json({queued:true});
    }
    return json({error:'Not found'},404);
  }
  async alarm(){
    if(this.busy)return;
    this.busy=true;
    const store=this.ctx.storage;
    const oldStatus=await store.get('status');
    try{
      const auth=await store.get('auth');
      if(!auth||!['queued','syncing'].includes(oldStatus?.state))return;
      await store.put('status',{...oldStatus,state:'syncing',stage:oldStatus?.stage||'reading'});
      const grant=await token({grant_type:'refresh_token',refresh_token:auth.refresh});
      if(grant.refresh_token)await store.put('auth',{account:auth.account,refresh:grant.refresh_token});
      const access=grant.access_token;
      const before=await readPlaylist(access);
      if(before.owner!==auth.account)throw Error('Playlist ownership changed');
      let target=await store.get('target');
      if(!target){
        await store.put('status',{state:'syncing',stage:'ranking',weekly:!!oldStatus.weekly,lastSyncedAt:oldStatus?.lastSyncedAt||null});
        const cutoff=oldStatus.weekly?sundayCutoff():Date.now();
        const ranked=await loadTop101({userId:STATS_USER,startMs:START,endMs:cutoff});
        if(ranked.length!==101||ranked.some((x,i)=>x.rank!==i+1))throw Error('stats.fm incomplete Top 101');
        const comparisonCutoff=oldStatus.weekly?shiftEasternDays(cutoff,-7):sundayCutoff(cutoff);
        let previousRanks=null;
        try{
          const last=await store.get('published');
          const prior=last?.asOf===comparisonCutoff?last.items:await loadTop101({userId:STATS_USER,startMs:START,endMs:comparisonCutoff});
          if(prior.length===101)previousRanks=prior.map(x=>({id:x.id,rank:x.rank}));
        }catch{/* Missing comparison does not block the playlist or create invented arrows. */}
        const published=await store.get('published');
        const prior=Object.fromEntries((published?.items||[]).map(x=>[x.id,x.spotifyUri]));
        target={ranked,uris:[],unmatched:[],prior,created:Date.now(),originalSnapshot:before.snapshot,cutoff,week:easternDateKey(sundayCutoff(cutoff)),comparisonCutoff,previousRanks,writes:0,rebuild:!await store.get('rebuildComplete')};
        await store.put('target',target);
      }
      if(target.ranked&&target.uris.length<101){
        if(target.originalSnapshot!==before.snapshot)throw Error('Concurrent playlist change detected');
        const used=new Set(target.uris);
        const stop=Math.min(101,target.uris.length+6);
        for(let i=target.uris.length;i<stop;i++){
          const item=target.ranked[i];
          const uri=await resolveTrack(item,before,access,used,target.prior);
          if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri||'')||used.has(uri)){
            target.unmatched.push({rank:item.rank,id:item.id,name:item.name,artist:item.artist});
            target.uris.push(null);
          }else{used.add(uri);target.uris.push(uri);}
        }
        await store.put('target',target);
        await store.put('status',{state:'syncing',stage:'matching',weekly:!!oldStatus.weekly,matched:target.uris.filter(Boolean).length,unmatched:target.unmatched,lastSyncedAt:oldStatus?.lastSyncedAt||null});
        if(target.uris.length<101){await store.setAlarm(Date.now()+2000);return;}
        if(target.unmatched.length){await store.put('status',{state:'needs_review',reason:'unmatched_catalog_tracks',matched:target.uris.filter(Boolean).length,unmatched:target.unmatched,playlistCount:before.uris.length,lastSyncedAt:oldStatus?.lastSyncedAt||null});return;}
        await store.put('backup',{uris:before.uris,snapshot:before.snapshot,created:Date.now()});
      }
      if(Date.now()-target.created>24*3600000)throw Error('Sync target expired; reauthorize or wait for next weekly run');
      if(target.uris.length!==101||target.uris.some(uri=>!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri||''))||new Set(target.uris).size!==101)throw Error('Invalid target');
      if(equal(before.uris,target.uris)){await publishVerified(store,target,before);return;}
      // Initial clean rebuild (also handles pre-existing duplicate IDs).
      // Replace the first 100 in one request, rather than leaving an empty playlist.
      // The 101st is appended only after checking the actual first 100.
      if(target.rebuild||new Set(before.uris).size!==before.uris.length){
        const first=target.uris.slice(0,100);
        if(!equal(before.uris,first)){
          await confirmUnchanged(access,before,auth.account);
          const result=await spotify(access,playlistPath+'/items','PUT',{uris:first});
          if(!result.snapshot_id)throw Error('No mutation confirmation');
          target.writes++;
          await store.put('target',target);
        }
        const prefix=await readPlaylist(access);
        if(prefix.owner!==auth.account||!equal(prefix.uris,first))throw Error('No mutation confirmation');
        await confirmUnchanged(access,prefix,auth.account);
        const result=await spotify(access,playlistPath+'/items','POST',{uris:target.uris.slice(100)});
        if(!result.snapshot_id)throw Error('No mutation confirmation');
        target.writes++;
        await store.put('target',target);
        await publishVerified(store,target,await readPlaylist(access));
        return;
      }
      // Later Sundays use incremental edits only when the exact ordered list changes.
      const plan=planSync(before.uris,target.uris);
      let snapshot=before.snapshot;
      for(const op of plan.ops.slice(0,8)){
        await confirmUnchanged(access,{snapshot},auth.account);
        const body=op.method==='POST'?op.body:{...op.body,snapshot_id:snapshot};
        const result=await spotify(access,playlistPath+'/items',op.method,body);
        if(!result.snapshot_id)throw Error('No mutation confirmation');
        snapshot=result.snapshot_id;
        target.writes++;
      }
      await store.put('target',target);
      await store.put('status',{state:'syncing',stage:'writing',matched:101,remaining:Math.max(0,plan.ops.length-8),lastSyncedAt:oldStatus?.lastSyncedAt||null});
      await store.setAlarm(Date.now()+2000);
    }catch(e){
      // Never guess missing track identities, and do not blindly repeat failed mutations.
      await store.delete('target');
      const reason=String(e.message||'');
      const reauth=reason==='token_invalid_grant'||reason==='profile_http_401'||reason==='playlist_http_401'||reason==='playlist_write_http_401';
      if(reauth)await store.delete('auth');
      await store.put('status',{state:reauth?'reauthorize':'needs_review',reason:safeSyncError(e),lastSyncedAt:oldStatus?.lastSyncedAt||null});
      console.warn('Top101 sync stopped:',safeSyncError(e));
    }finally{this.busy=false;}
  }
}

function stub(env){return env.TOP101_SYNC.get(env.TOP101_SYNC.idFromName('only-top101-playlist'));}
export default {
  async fetch(req,env){
    const url=new URL(req.url);
    if(url.origin!==ORIGIN&&['/callback','/spotify/connect','/spotify/status'].includes(url.pathname))return json({error:'Use the official site'},400);
    if(url.pathname==='/spotify/status')return stub(env).fetch('https://internal/status');
    if(url.pathname==='/spotify/rankings')return stub(env).fetch('https://internal/rankings');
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
