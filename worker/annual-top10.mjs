// Fixed owner-authorized yearly collection. Never writes to the Top 101 playlist.
// All persistent state is namespaced, and the initial sort never changes membership.
import { loadTop101, normalizeTrack } from '../assets/top101-ranking.mjs';

export const ANNUAL_PLAYLIST = '5uJTSGX8zEeK7I4v2u1jbJ';
export const ANNUAL_PATH = '/playlists/' + ANNUAL_PLAYLIST;
export const ANNUAL_VERSION = 'annual-top10-v1';
const START = Date.parse('2020-11-01T00:00:00-04:00');
const FIRST_YEAR = 2026;
const key = 'annualTop10:';
const eq = (a,b)=>JSON.stringify(a)===JSON.stringify(b);
const validUri = s=>/^spotify:track:[A-Za-z0-9]{22}$/.test(s||'');
const fail = code=>{throw Error(code);};
const clean = s=>String(s??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

export function songKey(x){
  const artist = clean(x.artistNames?.[0] || x.artists?.[0]?.name || x.artist?.split(',')[0] || (String(x.id)==='2752480'?'Kanye West':''));
  let name = clean(String(x.name??'').replace(/[\[(](?:feat\.?|ft\.?|featuring|with)\s+[^)\]]+[\])]/gi,'')
    .replace(/\s*[-–—]\s*(?:single|album|explicit|original|clean|edited|censored|radio edit)(?: version| edition)?$/i,'')
    .replace(/\s*[\[(](?:single|album|explicit|original|clean|edited|censored|radio edit)(?: version| edition)?[\])]\s*$/i,''));
  if(artist==='post malone' && (String(x.id)==='533286'||name==='rockstar remix'))name='rockstar';
  if(!artist||!name)fail('missing_song_identity');
  return artist+'|'+name;
}
export function yearBounds(year){
  return {startMs:year===2020?START:Date.UTC(year,0,1,5),endMs:Date.UTC(year+1,0,1,5)};
}
export function cycleDue(now,control={}){
  const f = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const p=Object.fromEntries(f.formatToParts(new Date(now)).map(x=>[x.type,x.value]));
  const year=Number(p.year);
  const yearReady=Number(p.month)!==1||Number(p.day)!==1||Number(p.hour)>9||Number(p.hour)===9&&Number(p.minute)>=5;
  if(year>FIRST_YEAR&&yearReady){
    const next=Math.max(FIRST_YEAR,(control.lastYear??FIRST_YEAR-1)+1);
    return next<year?'year-'+next:null;
  }
  return !control.initialVerified&&year<=FIRST_YEAR?'initial':null;
}
// Annual qualification is a union, not ten new tracks per year.
// Only the first reconciliation can delete provisional 2026-only tracks.
export function membership(existing,history,yearly,first){
  const prior=new Set(history.map(songKey)), newest=new Map(yearly.map(r=>[songKey(r),r]));
  const present=new Set(existing.map(songKey));
  if(present.size!==existing.length)fail('duplicate_existing_song');
  if(first&&[...prior].some(k=>!present.has(k)))fail('historical_membership_mismatch');
  const kept=first?existing.filter(t=>prior.has(songKey(t))||newest.has(songKey(t))):existing.slice();
  const missing=[...newest].filter(([k])=>!present.has(k)).map(([,r])=>r);
  return {kept,missing};
}
export function nextOperation(existing,desired){
  if(!desired.length||new Set(desired).size!==desired.length||new Set(existing).size!==existing.length||[...existing,...desired].some(x=>!validUri(x)))fail('invalid_playlist_plan');
  const wanted=new Set(desired),have=new Set(existing);
  const add=desired.filter(x=>!have.has(x)).slice(0,100);
  if(add.length)return {method:'POST',body:{uris:add},after:[...existing,...add]};
  const remove=existing.filter(x=>!wanted.has(x)).slice(0,100);
  if(remove.length){const gone=new Set(remove);return {method:'DELETE',body:{items:remove.map(uri=>({uri}))},after:existing.filter(x=>!gone.has(x))};}
  for(let i=0;i<desired.length;i++){
    if(existing[i]===desired[i])continue;
    const from=existing.indexOf(desired[i],i+1);if(from<0)fail('reorder_missing_song');
    let length=1;
    while(from+length<existing.length&&i+length<desired.length&&existing[from+length]===desired[i+length])length++;
    const after=existing.slice();after.splice(i,0,...after.splice(from,length));
    return {method:'PUT',body:{range_start:from,insert_before:i,range_length:length},after};
  }
  if(!eq(existing,desired))fail('reorder_plan_mismatch');
  return null;
}
async function lifetimeCounts({entries,userId,endMs,fetcher=fetch}){
  // Match by the same recording/song identity, not public Spotify popularity.
  // stats.fm returns cumulative COUNT order. The highest matching source row
  // is used, as in the existing Top 101 ranking; never sum duplicate editions.
  const pending=new Map(entries.map(t=>[songKey(t),t])), counts=new Map(), seen=new Set();
  if(pending.size!==entries.length)fail('duplicate_target_song');
  let offset=0,previous=Infinity;
  for(let page=0;page<200&&pending.size;page++){
    const params=new URLSearchParams({after:String(START),before:String(endMs),orderBy:'COUNT',offset:String(offset),limit:'50'});
    const resp=await fetcher('https://api.stats.fm/api/v1/users/'+encodeURIComponent(userId)+'/top/tracks?'+params,{headers:{Accept:'application/json'}});
    if(!resp.ok)fail('stats.fm returned '+resp.status);
    const payload=await resp.json();
    if(!Array.isArray(payload.items)||payload.items.length>50)fail('invalid_stats_page');
    for(const raw of payload.items){
      const rank=normalizeTrack(raw);
      if(!rank.id||seen.has(rank.id)||!Number.isSafeInteger(rank.plays)||rank.plays<0||rank.plays>previous)fail('invalid_stream_order');
      previous=rank.plays;seen.add(rank.id);
      let k;try{k=songKey(rank);}catch{k=null;}
      const direct=[...pending].filter(([,track])=>(rank.spotifyIds||[]).some(id=>track.uri==='spotify:track:'+id||track.actualUri==='spotify:track:'+id)||rank.isrc&&track.external_ids?.isrc&&clean(rank.isrc)===clean(track.external_ids.isrc));
      if(direct.length>1)fail('ambiguous_recording_identity');
      if(direct.length===1)k=direct[0][0];
      if(!pending.has(k))continue;
      counts.set(k,rank.plays);pending.delete(k);
    }
    offset+=payload.items.length;if(!payload.items.length)break;
  }
  if(pending.size)fail('unmatched_lifetime_songs');
  return entries.map((t,i)=>({uri:t.uri,plays:counts.get(songKey(t)),i})).sort((a,b)=>b.plays-a.plays||a.i-b.i);
}
async function yearly(userId,year){
  return loadTop101({userId,...yearBounds(year),n:10});
}
function publicSummary(status,control){
  return {version:ANNUAL_VERSION,playlistId:ANNUAL_PLAYLIST,playlistName:status?.publicName??null,state:status?.state||'not_started',cycle:status?.cycle??null,reason:status?.reason??null,playlistCount:status?.playlistCount??null,added:status?.added??null,removed:status?.removed??null,writes:status?.writes??0,initialVerified:!!control?.initialVerified,lastAnnualYear:control?.lastYear??null,lastVerifiedAt:status?.lastVerifiedAt??null};
}
export async function annualStatus(store){
  return publicSummary(await store.get(key+'status'),await store.get(key+'control'));
}
export async function annualStep({store,now=Date.now(),userId,token,spotify,readPlaylist,resolveAlbumTrack,auditExplicit,loadVersionPins,safeSyncError}){
  const control=await store.get(key+'control')||{};
  const cycle=cycleDue(now,control);
  if(!cycle)return annualStatus(store);
  let status=await store.get(key+'status')||{};
  let target=await store.get(key+'target');
  if(status.cycle===cycle&&(status.state==='needs_review'||status.retryAt>now))return annualStatus(store);
  if(target&&target.cycle!==cycle){
    await store.put(key+'status',{...status,state:'needs_review',reason:'unfinished_prior_cycle'});
    return annualStatus(store);
  }
  if(status.cycle!==cycle)status={cycle,state:'queued',writes:0};
  const auth=await store.get('auth');
  if(!auth){await store.put(key+'status',{...status,state:'needs_review',reason:'spotify_not_connected'});return annualStatus(store);}
  try{
    const grant=await token({grant_type:'refresh_token',refresh_token:auth.refresh});
    if(grant.refresh_token)await store.put('auth',{account:auth.account,refresh:grant.refresh_token});
    const access=grant.access_token;
    const meta=await spotify(access,ANNUAL_PATH+'?fields=id,name,owner(id),snapshot_id,public');
    if(meta.id!==ANNUAL_PLAYLIST||meta.owner?.id!==auth.account)fail('annual_owner_mismatch');
    const before=await readPlaylist(access,ANNUAL_PATH);
    if(before.owner!==auth.account||before.snapshot!==meta.snapshot_id)fail('annual_concurrent_change');
    status.publicName=meta.public===true?String(meta.name||''):null;
    status.playlistCount=before.uris.length;
    if(new Set(before.uris).size!==before.uris.length||!before.uris.length)fail('duplicate_or_empty_playlist');
    if(!target){
      await store.put(key+'status',{...status,state:'planning'});
      let entries=before.tracks.slice(),added=0,removed=0;
      const versions=await store.get(key+'versions')||{};
      // Preserve the owner's curated recording IDs, including a provisional
      // song that leaves in 2026 and qualifies again in a later year.
      for(const t of before.tracks){
        const k=songKey(t);
        if(!versions[k])versions[k]={uri:t.uri,title:t.name,albumId:t.album?.id||null,durationMs:t.duration_ms||null,explicit:t.explicit??null,uncensoredPolicy:0};
      }
      if(cycle!=='initial'){
        const year=Number(cycle.slice(5)),first=year===FIRST_YEAR;
        const history=[];
        if(first)for(let y=2020;y<year;y++)history.push(...await yearly(userId,y));
        const current=await yearly(userId,year);
        const {kept,missing}=membership(entries,history,current,first);
        entries=kept.slice();removed=before.tracks.length-kept.length;
        const used=new Set(entries.map(t=>t.uri)),cache=new Map();
        // Read existing approved version pins, but never write into Top 101 state.
        const prior=missing.length?await loadVersionPins(store,missing):{};
        for(const rank of missing)if(versions[songKey(rank)])prior[rank.id]=versions[songKey(rank)];
        for(const rank of missing){
          const base=await resolveAlbumTrack(rank,before,access,used,prior,cache,{});
          const audit=base?await auditExplicit(rank,base,before,access,used,prior?.[rank.id],cache):null;
          if(!validUri(audit?.uri)||used.has(audit.uri))fail('annual_catalog_match_failed');
          const track=await spotify(access,'/tracks/'+audit.uri.slice(14));
          if(track.is_playable===false||track.restrictions?.reason||songKey(track)!==songKey(rank))fail('annual_recording_mismatch');
          used.add(audit.uri);entries.push({...track,uri:audit.uri});added++;
          versions[songKey(rank)]={uri:audit.uri,title:track.name,albumId:track.album?.id||null,durationMs:track.duration_ms||null,explicit:track.explicit??null,uncensoredPolicy:audit.checked?2:0};
        }
      }
      const ranked=await lifetimeCounts({entries,userId,endMs:now});
      const desired=ranked.map(x=>x.uri);
      if(cycle==='initial'&&(desired.length!==before.uris.length||desired.some(x=>!before.uris.includes(x))))fail('initial_membership_changed');
      if(new Set(desired).size!==desired.length||!desired.length)fail('duplicate_target_song');
      target={cycle,desired,expected:before.uris.slice(),snapshot:before.snapshot,added,removed,writes:0,pending:null};
      // Save a recoverable backup before any mutation.
      await store.put(key+'versions',versions);
      await store.put(key+'backup',{uris:before.uris,snapshot:before.snapshot,cycle,created:now});
      await store.put(key+'target',target);
    }
    if(target.pending){
      if(eq(before.uris,target.pending.after)){
        target.expected=before.uris.slice();target.snapshot=before.snapshot;target.pending=null;
        await store.put(key+'target',target);
      }else if(eq(before.uris,target.pending.before)&&now-target.pending.at<90000){
        await store.put(key+'status',{...status,state:'syncing',reason:'awaiting_spotify_readback',retryAt:now+5000});
        return annualStatus(store);
      }else fail('annual_unconfirmed_or_concurrent_write');
    }
    if(!eq(before.uris,target.expected)||before.snapshot!==target.snapshot)fail('annual_concurrent_change');
    if(eq(before.uris,target.desired)){
      const lastVerifiedAt=new Date(now).toISOString();
      const next={...control,initialVerified:true,...(cycle==='initial'?{}:{lastYear:Number(cycle.slice(5))})};
      await store.put(key+'status',{...status,state:'verified',reason:null,retryAt:0,retries:0,playlistCount:before.uris.length,added:target.added,removed:target.removed,writes:target.writes,lastVerifiedAt});
      await store.put(key+'control',next);
      await store.delete(key+'target');
      return annualStatus(store);
    }
    const op=nextOperation(before.uris,target.desired);
    if(!op)fail('annual_missing_operation');
    const check=await spotify(access,ANNUAL_PATH+'?fields=id,owner(id),snapshot_id');
    if(check.id!==ANNUAL_PLAYLIST||check.owner?.id!==auth.account||check.snapshot_id!==before.snapshot)fail('annual_concurrent_change');
    target.pending={before:before.uris.slice(),after:op.after,at:Date.now()};
    await store.put(key+'target',target);
    const body=op.method==='POST'?op.body:{...op.body,snapshot_id:before.snapshot};
    let result;
    try{result=await spotify(access,ANNUAL_PATH+'/items',op.method,body);}
    catch(e){
      if(String(e.message)==='playlist_write_http_429'){target.pending=null;await store.put(key+'target',target);}
      throw e;
    }
    if(!result.snapshot_id)fail('annual_unconfirmed_or_concurrent_write');
    target.writes++;await store.put(key+'target',target);
    await store.put(key+'status',{...status,state:'syncing',reason:null,retries:0,retryAt:Date.now()+3000,writes:target.writes,added:target.added,removed:target.removed});
  }catch(e){
    const reason=String(e?.message||'');
    const transient=/http_(429|5\d\d)|stats\.fm returned (429|5\d\d)/.test(reason);
    const retries=(status.retries||0)+1;
    const safe=/^(annual_[a-z_]+|[a-z_]+_playlist|missing_song_identity|duplicate_[a-z_]+|historical_membership_mismatch|unmatched_lifetime_songs|invalid_[a-z_]+|initial_membership_changed|ambiguous_recording_identity|reorder_[a-z_]+)$/.test(reason)?reason:safeSyncError(e);
    await store.put(key+'status',{...status,state:transient&&retries<=8?'syncing':'needs_review',reason:safe,retries,retryAt:transient?Date.now()+Math.max(60000*retries,(e.retryAfter||0)*1000):0});
  }
  return annualStatus(store);
}
