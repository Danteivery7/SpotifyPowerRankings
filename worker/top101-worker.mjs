import { loadTop101, extractSpotifyIds } from '../assets/top101-ranking.mjs';
import { planSync } from '../scripts/top101-sync.mjs';
import { annualStep, annualStatus, cycleDue } from './annual-top10.mjs';
import { easternMs, easternDateKey, shiftEasternDays } from '../assets/live-rankings.js';

const ORIGIN = 'https://spotifypowerrankings.danteivery88.workers.dev';
const CLIENT = '2794b03b59a249b6a55006c083344dd0';
const PLAYLIST = '2z2sua7oEGEhO1hWqY3NU7';
const STATS_USER = '31c4puiblaxm3wzzwg3hfc7t75yq';
const START = Date.parse('2020-11-01T00:00:00-04:00');
const CALLBACK = ORIGIN + '/callback';
const SCOPES = 'playlist-read-private playlist-modify-public playlist-modify-private';
const playlistPath = '/playlists/' + PLAYLIST;
const SYNC_VERSION = 'top101-streams-v24';
const RANKING_MODE = 'streams';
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
  if(r.status===429){const error=Error((method==='GET'?'playlist':'playlist_write')+'_http_429');error.retryAfter=Number(r.headers?.get('Retry-After'))||120;throw error;}
  if(!r.ok)throw Error((path==='/me'?'profile':path.startsWith('/search?')?'search':method==='GET'?'playlist':'playlist_write')+'_http_'+r.status);
  return r.json();
}
async function owner(access) {
  const [me,list]=await Promise.all([spotify(access,'/me'),spotify(access,playlistPath+'?fields=id,owner(id),snapshot_id')]);
  if(!me.id||list.id!==PLAYLIST||list.owner?.id!==me.id)throw Error('owner_mismatch');
  return me.id;
}
async function readPlaylist(access,path=playlistPath) {
  const meta=()=>spotify(access,path+'?fields=id,owner(id),snapshot_id');
  const before=await meta(), uris=[], tracks=[];
  for(let offset=0;offset<1000;) {
    const p=await spotify(access,path+'/items?limit=50&offset='+offset);
    if(!Array.isArray(p.items))throw Error('Invalid Spotify playlist page');
    for(const row of p.items) {
      const t=row.item??row.track;
      if(row.is_local||t?.is_local||!/^spotify:track:[A-Za-z0-9]{22}$/.test(t?.uri||''))throw Error('Playlist contains a local or unavailable item');
      const stableUri=/^spotify:track:[A-Za-z0-9]{22}$/.test(t.linked_from?.uri||'')?t.linked_from.uri:t.uri;
      uris.push(stableUri);
      tracks.push({...t,uri:stableUri,actualUri:t.uri});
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
// Canonical album overrides are keyed by song identity, never chart position.
const albums = {
  'dawn fm':['2nLOHgzXzwFEpl62zAgCEC'],
  'starboy':['2ODvWsOgouMbaA5xf0RkJe'],
  'after hours':['4yP0hdKOZPNshxUOjY0cZj','03NCvBIGqzLPhLoi4pDb3L'],
  'beauty behind the madness':['0P3oVJBFOv3TDXlYRhGL7s','7q6thErM1TVz3wu46kynOe'],
  'graduation':['3SZr5Pco2oqKFORCP3WNj9','0TkH5xirnI8LCHYusFZT5X','6V0srAdQfEIarFvIxAYilH'],
  'my beautiful dark twisted fantasy':['20r762YmB5HeofjMCiPMLv'],
  'kanye west presents good music cruel summer':['0cGgwoMge4N2zpTiP2GU6d','6ijvs54NaN3QNdXFVFtVOM'],
  'king':['0JE9TV4FzzTScTS0lJBeph','5EzUsu5KbmTvzJQn9RlbYH'],
  'urban legend':['1oFucub5OjyG4XPsDUzhil'],
  'illmatic':['3kEtdS2pH6hKcMU9Wioob1','4m8hVl40EM4vOU4LR6a8Sr'],
  'planet pit':['342dR8uYIvPHnzCBiN42AY']
};
// Include deliberately different source metadata (e.g. the longer Dawn FM
// album recording and the original Cruel Summer Clique, not a chopped remix).
const albumRules = [
  ['the weeknd','Dawn FM',['Dawn FM','Gasoline','How Do I Make You Love Me?','Take My Breath','Sacrifice','Out of Time','Is There Someone Else?','Less Than Zero','I Heard You’re Married']],
  ['the weeknd','Starboy',['Starboy','Party Monster','False Alarm','Reminder','Rockin’','Secrets','True Colors','Sidewalks','Six Feet Under','Love To Lay','A Lonely Night','Attention','Ordinary Life','Nothing Without You','Die For You','I Feel It Coming','All I Know']],
  ['the weeknd','After Hours',['After Hours','Blinding Lights','Save Your Tears','Heartless','In Your Eyes','Hardest To Love','Scared To Live']],
  ['the weeknd','Beauty Behind The Madness',['The Hills','In The Night','Losers']],
  ['kanye west','Graduation',['Stronger','Can’t Tell Me Nothing','I Wonder','Good Morning','Champion','Good Life','Homecoming']],
  ['kanye west','My Beautiful Dark Twisted Fantasy',['POWER','Monster','All Of The Lights']],
  ['kanye west','Kanye West Presents Good Music Cruel Summer',['Clique',"Don't Like.1",'Mercy.1','The One']],
  ['kanye west','The College Dropout',['Through the Wire','Slow Jamz']],
  ['t i','King',['What You Know','Top Back']],
  ['t i','Urban Legend',['Bring Em Out']],
  ['t i','Paper Trail',['Whatever You Like','Dead And Gone','Ready For Whatever']],
  ['nas','Illmatic',['N.Y. State of Mind']],
  ['mobb deep','The Infamous',['Shook Ones, Pt. II']],
  ['pitbull','Planet Pit',['International Love']],
  ['mark ronson','Uptown Special',['Uptown Funk']],
  ['lil wayne','I Am Not A Human Being',['Right Above It']],
  ['big sean','What You Expect',['What A Life']],
  ['dmx','The Definition of X: The Pick of the Litter',[]]
];
function albumKey(v){return clean(v).replace(/\s+(?:deluxe(?: edition| version)?|expanded edition|anniversary edition|(?:explicit|clean|edited|censored)(?: edition| version)?|remastered(?: \d+)?)$/,'').trim();}
function nonOriginalRelease(name){return /\b(?:greatest hits|best of|essential collection|the collection|compilation|official music video|itunes originals|v cast|screwed|chopped|karaoke|tribute|radio edit|sped up|slowed)\b/i.test(name||'');}
function studioCandidate(t){return t?.album?.album_type==='album'&&!nonOriginalRelease(t.album?.name)&&!cleanLabel(t);}
function sourceRelease(rank){const title=titleBase(rank.name);return (rank.albumNames||[]).find(a=>albumKey(a)!==title&&!/\bsingle\b/i.test(a)&&!nonOriginalRelease(a));}
function preferredAlbum(rank){
  const title=titleBase(rank.name), people=clean(rank.artist);
  for(const [artist,album,titles] of albumRules){
    if((people.includes(artist)||rank.id==='2752480'&&artist==='kanye west')&&titles.some(t=>titleBase(t)===title))return {name:album,key:albumKey(album),strict:true};
  }
  const source=sourceRelease(rank);
  return source?{name:source,key:albumKey(source),strict:true,source:true}:null;
}
function playable(t){return !!t&&t.is_playable!==false&&!t.restrictions?.reason&&/^spotify:track:[A-Za-z0-9]{22}$/.test(t.uri||'');}
function songIdentity(rank,t,preference){
  if(!playable(t)||cleanLabel(t))return false;
  const name=titleBase(rank.name),actual=titleBase(t.name);
  if(!name||name!==actual)return false;
  const expected=(rank.artistNames?.length?rank.artistNames:rank.artist?[rank.artist]:[]).map(clean).filter(Boolean);
  if(rank.id==='2752480'&&!expected.length)expected.push('kanye west');
  const artist=(t.artists||[]).map(a=>clean(a.name));
  const core=expected.filter(a=>a!=='dj molasses'&&a!=='drama');
  if(!core.length||!core.every(a=>artist.includes(a)))return false;
  const direct=(rank.spotifyIds||[]).some(id=>uriFor(id)===t.uri||uriFor(id)===t.linked_from?.uri);
  const isrc=rank.isrc&&t.external_ids?.isrc&&norm(rank.isrc)===norm(t.external_ids.isrc);
  const distance=rank.durationMs>0&&t.duration_ms>0?Math.abs(rank.durationMs-t.duration_ms):null;
  // Require matching recording length or an independently linked recording.
  // The individually approved extended/remix overrides are handled separately.
  if(distance!==null&&distance>8000&&!isrc)return false;
  const featured=clean(rank.name);
  if(artist.some(a=>!core.includes(a)&&!featured.includes(a))&&!direct&&!isrc&&!(albumMatches(t,preference)&&distance!==null&&distance<3000))return false;
  if(rank.explicit===true&&t.explicit!==true)return false;
  if(preference?.strict&&!albumMatches(t,preference))return false;
  if(nonOriginalRelease(t.album?.name)&&!albumMatches(t,preference))return false;
  return true;
}
function albumMatches(t,preference){
  return preference&&albumKey(t?.album?.name)===preference.key;
}
function chooseAlbumVersion(rank,tracks,used,preference){
  const valid=tracks.filter(t=>songIdentity(rank,t,preference)&&!used.has(t.uri));
  return valid.sort((a,b)=>{
    const score=t=>(albumMatches(t,preference)?100:0)+(t.album?.album_type==='album'?25:0)+(t.explicit?5:0)
      -(t.album?.name?.match(/deluxe|remaster|anniversary|edited|alternate world/i)?3:0);
    return score(b)-score(a)||String(a.uri).localeCompare(String(b.uri));
  })[0]||null;
}
async function albumTracks(access,id,name,cache){
  if(cache.has(id))return cache.get(id);
  const found=[];
  for(let offset=0;offset<100;){
    const page=await spotify(access,'/albums/'+id+'/tracks?limit=10&offset='+offset);
    for(const t of page.items||[])found.push({...t,album:{id,name,album_type:'album'}});
    if(!page.next||!page.items?.length)break;
    offset+=page.items.length;
  }
  cache.set(id,found);
  return found;
}
const FULL_TAKE_MY_BREATH='spotify:track:2vgUijXOTRMnWXDtvgMp2b';
const ORIGINAL_ROCKSTAR='spotify:track:0e7ipj03S05BNilyu5bRzt';
function isRockstar(rank){return String(rank.id)==='533286'||clean(rank.artist).includes('post malone')&&/^rockstar(?:\s+remix)?$/.test(titleBase(rank.name));}
function isOriginalRockstar(t){return playable(t)&&t.explicit===true&&titleBase(t.name)==='rockstar'&&albumKey(t.album?.name)==='beerbongs bentleys'&&(t.artists||[]).some(a=>clean(a.name)==='21 savage')&&(t.artists||[]).some(a=>clean(a.name)==='post malone')&&t.duration_ms>=215000&&t.duration_ms<=222000;}
function versionKey(rank){return 'trackVersion:'+String(rank.id);}
function versionRecord(rank,t,uri){return {uri,title:t.name,album:t.album?.name||null,albumId:t.album?.id||null,durationMs:t.duration_ms||null,artists:(t.artists||[]).map(a=>a.name),explicit:t.explicit??null,uncensoredPolicy:0,sourceId:String(rank.id)};}
function versionMatches(t,pin){
  return playable(t)&&t.uri===pin.uri&&(!pin.albumId||t.album?.id===pin.albumId)&&(!pin.title||t.name===pin.title)&&(!pin.durationMs||Math.abs(t.duration_ms-pin.durationMs)<1500)&&(pin.explicit!==true||t.explicit===true);
}
async function loadVersionPins(store,ranked){
  const keys=ranked.map(versionKey), found=await store.get(keys);
  return Object.fromEntries(ranked.flatMap(x=>found.has(versionKey(x))?[[x.id,found.get(versionKey(x))]]:[]));
}
function matchesBaseline(rank,t,uri){
  if(!playable(t))return false;
  if(isTakeMyBreath(rank))return isFullTakeMyBreath(t);
  if(isRockstar(rank))return /^rockstar(?:\s+remix)?$/.test(titleBase(t.name))&&(t.artists||[]).some(a=>clean(a.name)==='post malone');
  return rank.spotifyUri===uri||songIdentity(rank,t,preferredAlbum(rank))||(rank.spotifyIds||[]).some(id=>uriFor(id)===uri);
}
function isTakeMyBreath(rank){return titleBase(rank.name)==='take my breath'&&clean(rank.artist).includes('the weeknd');}
function isFullTakeMyBreath(t){return t?.name?.trim()==='Take My Breath'&&t?.duration_ms>=330000&&t.duration_ms<=350000&&albumKey(t.album?.name)==='dawn fm'&&playable(t);}
async function resolveAlbumTrack(rank,before,access,used,prior,cache,diagnostics){
  const preference=preferredAlbum(rank);
  // Verified source record: the explicit 2:18 Flamers 2 opener.
  if(String(rank.id)==='793130'&&!prior?.[rank.id]){
    const exact=uriFor('4YF1emA5i2eimJJ4DLa27A');
    const valid=t=>playable(t)&&t.explicit===true&&titleBase(t.name)==='intro'&&albumKey(t.album?.name)==='flamers 2'&&(t.artists||[]).some(a=>clean(a.name)==='meek mill')&&Math.abs(t.duration_ms-138370)<3000&&!used.has(t.uri);
    const describe=t=>({uri:t?.uri,name:t?.name,album:t?.album?.name,albumId:t?.album?.id,artists:t?.artists?.map(a=>a.name),durationMs:t?.duration_ms,explicit:t?.explicit,isPlayable:t?.is_playable,restriction:t?.restrictions?.reason,linkedFrom:t?.linked_from?.uri,used:used.has(t?.uri),valid:valid(t)});
    const current=before.tracks.find(t=>t.uri===exact&&valid(t));
    if(current)return exact;
    let meta=null, list=[], search=[];
    try{meta=await spotify(access,'/tracks/'+exact.slice(14));if(diagnostics)diagnostics.introDirect=describe(meta);if(valid(meta))return meta.uri;}catch(e){if(diagnostics)diagnostics.introDirect={error:String(e.message)};if(!/http_(400|403|404)/.test(e.message))throw e;}
    try{list=await albumTracks(access,'5xeG9ijS4cGYGmKXCycDYr','Flamers 2',cache);if(diagnostics)diagnostics.introAlbum=list.filter(t=>t.track_number===1||titleBase(t.name)==='intro').map(describe);const hit=list.find(t=>t.track_number===1&&valid(t));if(hit)return hit.uri;}catch(e){if(diagnostics)diagnostics.introAlbum={error:String(e.message)};if(!/http_(400|403|404)/.test(e.message))throw e;}
    const result=await spotify(access,'/search?'+new URLSearchParams({q:'track:Intro artist:Meek Mill album:Flamers 2',type:'track',limit:'10'}));
    search=result.tracks?.items||[];if(diagnostics)diagnostics.introSearch=search.map(describe);
    return search.find(valid)?.uri||null;
  }
  if(isRockstar(rank)){
    if(used.has(ORIGINAL_ROCKSTAR))return null;
    const current=before.tracks.find(t=>t.uri===ORIGINAL_ROCKSTAR&&isOriginalRockstar(t));
    if(current)return ORIGINAL_ROCKSTAR;
    // Exact explicit album recording confirmed against Spotify's catalog.
    const meta=await spotify(access,'/tracks/'+ORIGINAL_ROCKSTAR.slice(14));
    return isOriginalRockstar(meta)?ORIGINAL_ROCKSTAR:null;
  }
  // Permanent exact-recording override. No single, radio edit or short version.
  if(isTakeMyBreath(rank)){
    if(used.has(FULL_TAKE_MY_BREATH))return null;
    const current=before.tracks.find(t=>t.uri===FULL_TAKE_MY_BREATH&&isFullTakeMyBreath(t));
    if(current)return FULL_TAKE_MY_BREATH;
    try{
      const album=await albumTracks(access,'2nLOHgzXzwFEpl62zAgCEC','Dawn FM',cache);
      const exact=album.find(t=>t.track_number===4&&isFullTakeMyBreath(t)&&!used.has(t.uri));
      if(exact)return exact.uri;
    }catch(e){if(/http_429|http_401|http_5\d\d/.test(e.message))throw e;}
    // Independently verified Spotify catalog ID for track four of Dawn FM.
    return FULL_TAKE_MY_BREATH;
  }
  // Persisted pins outlive chart membership and outrank search/provider choices.
  // If a pinned recording becomes unavailable, stop instead of swapping editions.
  const pin=prior?.[rank.id];
  if(pin&&typeof pin==='object'){
    if(used.has(pin.uri))return null;
    if(before.tracks.some(t=>versionMatches(t,pin)))return pin.uri;
    const t=await spotify(access,'/tracks/'+pin.uri.slice(14));
    return versionMatches(t,pin)?pin.uri:null;
  }
  // If the album version is already there, keep it; avoid needless weekly churn.
  const same=before.tracks.filter(t=>songIdentity(rank,t,preference)&&!used.has(t.uri));
  const explicit=preference?.strict;
  const preferred=same.filter(t=>albumMatches(t,preference));
  const priorUri=prior?.[rank.id];
  const existing=chooseAlbumVersion(rank,preferred,used,preference);
  // Track-length override is essential for Take My Breath.
  const correctLength=t=>titleBase(rank.name)!=='take my breath'||!clean(rank.artist).includes('the weeknd')||Number(t.duration_ms)>=330000;
  if(existing&&correctLength(existing)&&(!explicit||!albums[preference.key]||albums[preference.key].includes(existing.album?.id)))return existing.uri;
  // A prior result is useful only after re-checking its album and availability.
  if(!preference&&same.some(t=>t.uri===priorUri))return priorUri;
  if(preference&&albums[preference.key]){
    for(const id of albums[preference.key]){
      try{
        const list=await albumTracks(access,id,preference.name,cache);
        const hit=chooseAlbumVersion(rank,list.filter(correctLength),used,preference);
        if(hit)return hit.uri;
      }catch(e){if(/http_429|http_401/.test(e.message))throw e;}
    }
  }
  // Generic album preference for all new songs, not just today's examples.
  // Search when the source is a single or compilation, or the current edition
  // is unavailable. Never accept unrelated titles just to fill a chart slot.
  if(!preference&&same.some(t=>t.album?.album_type==='album'&&correctLength(t)))return chooseAlbumVersion(rank,same.filter(t=>t.album?.album_type==='album'&&correctLength(t)),used,null).uri;
  const name=titleBase(rank.name);
  const artist=(rank.artistNames||[]).find(a=>a!=='DJ Molasses'&&a!=='Drama')||rank.artist||(rank.id==='2752480'?'Kanye West':'');
  const queries=preference?['track:'+name+' artist:'+artist+' album:'+preference.name,name+' '+artist]:['track:'+name+' artist:'+artist,name+' '+artist];
  let catalog=[];
  for(const q of [...new Set(queries)]){
    try{
      const result=await spotify(access,'/search?'+new URLSearchParams({q,type:'track',limit:'10'}));
      catalog.push(...(result.tracks?.items||[]));
    }catch(e){if(/http_(429|401|5\d\d)/.test(e.message))throw e;}
  }
  // Provider-linked catalog records are evidence, never blindly inserted.
  for(const id of [...new Set(rank.spotifyIds||[])].slice(0,5)){
    if(used.has(uriFor(id))||catalog.some(t=>t.uri===uriFor(id)))continue;
    try{catalog.push(await spotify(access,'/tracks/'+id));}
    catch(e){if(!/http_(400|403|404)/.test(e.message))throw e;}
  }
  const all=[...same,...catalog].filter(correctLength);
  const wanted=preference?all.filter(t=>albumMatches(t,preference)):all.filter(studioCandidate);
  const validAlbums=wanted.filter(t=>songIdentity(rank,t,preference)&&!used.has(t.uri));
  // When there is no reliable source album, conflicting studio releases must
  // not be decided by arbitrary catalog order. A provider-linked studio album
  // or one unambiguous album name is sufficient.
  if(!preference&&new Set(validAlbums.map(t=>albumKey(t.album?.name))).size>1){
    const linked=validAlbums.filter(t=>(rank.spotifyIds||[]).includes(t.uri.slice(14))||rank.isrc&&norm(t.external_ids?.isrc)===norm(rank.isrc));
    if(new Set(linked.map(t=>albumKey(t.album?.name))).size!==1)return null;
    return chooseAlbumVersion(rank,linked,used,null)?.uri||null;
  }
  const hit=chooseAlbumVersion(rank,wanted,used,preference);
  if(hit)return hit.uri;
  if(explicit)return null; // user-selected canonical release is not optional
  // No album exists for some legitimate single/remix releases. Retain an
  // identified playable recording, otherwise validate a provider ID by metadata.
  const standalone=t=>t.album?.album_type==='single'&&(rank.spotifyIds||[]).includes(t.uri.slice(14))&&!nonOriginalRelease(t.album?.name)&&!cleanLabel(t);
  const good=chooseAlbumVersion(rank,all.filter(standalone),used,preference);
  if(good)return good.uri;
  const uri=await resolveTrack(rank,before,access,used,{});
  if(!uri)return null;
  const existingTrack=before.tracks.find(t=>t.uri===uri);
  if(existingTrack)return songIdentity(rank,existingTrack,preference)&&(studioCandidate(existingTrack)||standalone(existingTrack))?uri:null;
  try{
    const meta=await spotify(access,'/tracks/'+uri.slice(14));
    return songIdentity(rank,meta,preference)&&correctLength(meta)&&(studioCandidate(meta)||standalone(meta))?uri:null;
  }catch(e){if(/http_429|http_401/.test(e.message))throw e;return null;}
}
// Spotify's explicit=false can mean either genuinely non-explicit or unknown.
// Never drop a naturally clean recording merely because it lacks an E badge.
const explicitTitle=t=>titleBase(String(t||'').replace(/\s*[-–—]\s*(?:clean|clean version|edited|edited version|radio edit|censored|explicit)\s*$/i,'').replace(/\s*[\[(](?:clean|clean version|edited|edited version|radio edit|censored|explicit)[\])]\s*$/i,''));
const cleanLabel=t=>/\b(?:clean(?: version| edit)?|edited(?: version)?|censored|radio edit)\b/i.test(t?.name||'')||/\b(?:clean|edited|censored)(?: version| edition)?\b/i.test(t?.album?.name||'');
const sameRecording=(a,b)=>{
  if(!playable(b)||explicitTitle(a.name)!==explicitTitle(b.name))return false;
  const aa=(a.artists||[]).map(x=>clean(x.name)).filter(Boolean).sort();
  const bb=(b.artists||[]).map(x=>clean(x.name)).filter(Boolean).sort();
  if(!aa.length||JSON.stringify(aa)!==JSON.stringify(bb))return false;
  if(a.duration_ms>0&&b.duration_ms>0&&Math.abs(a.duration_ms-b.duration_ms)>8000)return false;
  return true;
};
const explicitAlbumKey=v=>albumKey(v).replace(/\s+(?:clean|edited|censored|explicit)(?: version| edition)?$/,'').trim();
function selectExplicit(current,tracks,used){
  const eligible=tracks.filter(t=>t.explicit===true&&!cleanLabel(t)&&sameRecording(current,t)&&!used.has(t.uri)&&explicitAlbumKey(t.album?.name)===explicitAlbumKey(current.album?.name));
  const preferred=explicitAlbumKey(current.album?.name);
  // Keep the original album when a playable uncensored edition exists.
  const score=t=>(explicitAlbumKey(t.album?.name)===preferred?100:0)+(t.album?.album_type==='album'?20:0)-(Math.abs((t.duration_ms||0)-(current.duration_ms||0))/1000);
  return eligible.sort((a,b)=>score(b)-score(a)||String(a.uri).localeCompare(String(b.uri)))[0]||null;
}
function isKingPriority(rank){return ['top back','what you know'].includes(explicitTitle(rank.name))&&clean(rank.artist).includes('t i');}
async function findExplicitKing(rank,access,used,cache){
  const title=explicitTitle(rank.name);
  const expectedTrack=title==='top back'?9:3;
  // Spotify catalog ID of the explicit 4:42 King album recording,
  // independently cross-checked against the catalog metadata.
  const exactId=title==='top back'?'4LE8fR53Pjd6xmHBUlxArg':'0CAJdthKDdRjB2h8YOguN6';
  try{
    const t=await spotify(access,'/tracks/'+exactId);
    if(t.explicit===true&&playable(t)&&explicitAlbumKey(t.album?.name)==='king'&&explicitTitle(t.name)===title&&!used.has(t.uri)&&(t.artists||[]).some(a=>clean(a.name)==='t i')&&Math.abs(t.duration_ms-(title==='top back'?282000:274000))<5000)return t.uri;
  }catch(e){if(!/http_(400|403|404)/.test(e.message))throw e;}
  for(const id of ['2X7s6Gt8Xz2qEwlw4GVcQo',...albums.king]){
    try{
      const list=await albumTracks(access,id,'King',cache);
      const hit=list.find(t=>t.track_number===expectedTrack&&explicitTitle(t.name)===title&&t.explicit===true&&playable(t)&&!used.has(t.uri)&&(t.artists||[]).some(a=>clean(a.name)==='t i')&&(title==='top back'?Math.abs(t.duration_ms-282000)<5000:Math.abs(t.duration_ms-274000)<5000));
      if(hit){
        const meta=await spotify(access,'/tracks/'+hit.uri.slice(14));
        if(meta.explicit===true&&playable(meta)&&explicitAlbumKey(meta.album?.name)==='king'&&explicitTitle(meta.name)===title)return hit.uri;
      }
    }catch(e){if(!/http_(400|403|404)/.test(e.message))throw e;}
  }
  // Search results can include additional original album editions.
  const response=await spotify(access,'/search?'+new URLSearchParams({q:'track:'+title+' artist:T.I. album:King',type:'track',limit:'10'}));
  const hit=(response.tracks?.items||[]).find(t=>t.explicit===true&&playable(t)&&explicitAlbumKey(t.album?.name)==='king'&&explicitTitle(t.name)===title&&!used.has(t.uri)&&(t.artists||[]).some(a=>clean(a.name)==='t i')&&(title==='top back'?Math.abs(t.duration_ms-282000)<5000:Math.abs(t.duration_ms-274000)<5000));
  return hit?.uri||null;
}
async function auditExplicit(rank,uri,before,access,used,pin,cache){
  let current=before.tracks.find(t=>t.uri===uri);
  if(!current)current=await spotify(access,'/tracks/'+uri.slice(14));
  if(!playable(current))return {uri:null,reason:'unavailable'};
  if(current.explicit===true&&!cleanLabel(current)&&(!isKingPriority(rank)||explicitAlbumKey(current.album?.name)==='king'))return {uri,explicit:true,checked:true};
  if(isKingPriority(rank)){const correct=await findExplicitKing(rank,access,used,cache);return correct?{uri:correct,explicit:true,checked:true}:{uri:null,reason:'explicit_king_recording_not_found'};}
  if(pin&&versionMatches(current,pin)&&!cleanLabel(current)){
    if(pin.uncensoredPolicy===2)return {uri,explicit:current.explicit===true,checked:true};
    // Owner reviewed the current playlist. Spotify and stats.fm disagree on
    // the explicit flag for this one already-pinned song. Keep its exact
    // recording, disclose the metadata exception, and don't block the chart.
    // Do not generalize this exception to other newly discovered songs.
    if(String(rank.id)==='300033'&&explicitTitle(current.name)==='uptown funk'&&
      (current.artists||[]).some(a=>clean(a.name)==='mark ronson'))
      return {uri,explicit:current.explicit===true,checked:false,review:'existing_uptown_funk_explicit_label_unresolved'};
  }
  const topBack=explicitTitle(rank.name)==='top back'&&clean(rank.artist).includes('t i');
  // A previously audited non-explicit original may be reused. Known clean
  // edits and explicitly reported problems must always be rechecked.
  if(pin?.uncensoredPolicy===2&&pin.uri===uri&&pin.explicit===false&&!topBack&&!cleanLabel(current)&&rank.explicit!==true)return {uri,explicit:false,checked:true};
  const title=explicitTitle(current.name),artist=current.artists?.[0]?.name||rank.artist,album=current.album?.name||preferredAlbum(rank)?.name;
  const candidates=[];
  const search=async(q,type='track')=>spotify(access,'/search?'+new URLSearchParams({q,type,limit:'10'}));
  const trySearch=async q=>{const res=await search(q);candidates.push(...(res.tracks?.items||[]));};
  // Search the catalog for the same recording, including alternate album editions.
  await trySearch('track:'+title+' artist:'+artist+(album?' album:'+album:''));
  await trySearch(title+' '+artist);
  let found=selectExplicit(current,candidates,used);
  if(found&&explicitAlbumKey(found.album?.name)===explicitAlbumKey(album))return {uri:found.uri,explicit:true,checked:true};
  const options=albums[explicitAlbumKey(album)]||[];
  for(const id of options){
    if(id===current.album?.id)continue;
    try{candidates.push(...await albumTracks(access,id,album,cache));}
    catch(e){if(!/http_(400|403|404)/.test(e.message))throw e;}
  }
  found=selectExplicit(current,candidates,used);
  if(found&&explicitAlbumKey(found.album?.name)===explicitAlbumKey(album))return {uri:found.uri,explicit:true,checked:true};
  // Album search covers clean/explicit versions with distinct Spotify album IDs.
  if(album){
    const result=await search('album:'+album+' artist:'+artist,'album');
    const editions=(result.albums?.items||[]).filter(a=>a.id!==current.album?.id&&explicitAlbumKey(a.name)===explicitAlbumKey(album)).slice(0,3);
    for(const edition of editions){
      try{candidates.push(...await albumTracks(access,edition.id,edition.name,cache));}
      catch(e){if(!/http_(400|403|404)/.test(e.message))throw e;}
    }
  }
  found=selectExplicit(current,candidates,used);
  if(found)return {uri:found.uri,explicit:true,checked:true};
  let sourceExplicit=rank.explicit===true;
  if(!sourceExplicit){
    const response=await fetch('https://api.stats.fm/api/v1/tracks/'+encodeURIComponent(rank.id),{headers:{Accept:'application/json'}});
    if(response.ok){const data=await response.json();sourceExplicit=(data.item??data.track??data).explicit===true;}
  }
  if(topBack||sourceExplicit||cleanLabel(current)||pin?.explicit===true)return {uri:null,reason:'explicit_recording_not_found'};
  return {uri,explicit:current.explicit===true,checked:true};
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
// A confirmed market restriction is not a catalog-match ambiguity.
// Keep the 101 highest-streamed playable recordings; disclose the raw
// stream rank and exclusion rather than substituting an unrelated track.
async function fillMarketRestrictedIntro(target,before,access,store,diagnostics={}){
  if(target.uris.length!==101||target.uris.filter(x=>!x).length!==1)return false;
  const i=target.uris.findIndex(x=>!x),item=target.ranked[i];
  if(String(item?.id)!=='793130')return false;
  let evidence=diagnostics.introDirect;
  if(!evidence){
    const meta=await spotify(access,'/tracks/4YF1emA5i2eimJJ4DLa27A');
    evidence={uri:meta.uri,name:meta.name,album:meta.album?.name,artists:meta.artists?.map(a=>a.name),durationMs:meta.duration_ms,explicit:meta.explicit,isPlayable:meta.is_playable,restriction:meta.restrictions?.reason};
  }
  if(evidence.isPlayable!==false||evidence.restriction!=='market'||evidence.uri!==uriFor('4YF1emA5i2eimJJ4DLa27A')||titleBase(evidence.name)!=='intro'||albumKey(evidence.album)!=='flamers 2'||Math.abs(evidence.durationMs-138370)>3000)return false;
  const extended=await loadTop101({userId:STATS_USER,startMs:START,endMs:target.cutoff,n:102});
  if(extended.length!==102||target.ranked.some((x,j)=>x.id!==extended[j].id||x.plays!==extended[j].plays))throw Error('stats.fm stream boundary changed during market fallback');
  const next=extended[101],extraPins=await loadVersionPins(store,[next]);
  const prior={...target.prior,...extraPins},used=new Set(target.uris.filter(Boolean)),cache=new Map();
  const base=await resolveAlbumTrack(next,before,access,used,prior,cache);
  const audit=base?await auditExplicit(next,base,before,access,used,prior[next.id],cache):{uri:null};
  if(!audit.uri||used.has(audit.uri))return false;
  const remap=rank=>rank>i+1?rank-1:rank;
  target.excluded=[{id:item.id,name:item.name,artist:item.artist,plays:item.plays,sourceRank:i+1,spotifyUri:evidence.uri,reason:'market_unavailable',replacement:{id:next.id,name:next.name,artist:next.artist,plays:next.plays,sourceRank:102}}];
  target.ranked=extended.filter(x=>x.id!==item.id).map((x,j)=>({...x,sourceRank:x.rank,rank:j+1}));
  target.uris.splice(i,1);target.uris.push(audit.uri);
  target.prior=prior;
  for(const key of ['explicitChecks','explicitChanges','unmatched','review']){
    target[key]=(target[key]||[]).filter(x=>x.rank!==i+1).map(x=>({...x,rank:remap(x.rank)}));
  }
  target.explicitChecks.push({rank:101,uri:audit.uri,explicit:audit.explicit??null,reason:audit.reason||audit.review||null});
  if(audit.review)target.review.push({rank:101,id:next.id,name:next.name,artist:next.artist,reason:audit.review});
  if(base!==audit.uri)target.explicitChanges.push({rank:101,name:next.name,from:base,to:audit.uri});
  return true;
}

async function publishVerified(store,target,actual){
  if(!equal(actual.uris,target.uris)||actual.uris.length!==101||new Set(actual.uris).size!==101)throw Error('No mutation confirmation');
  if(target.mode!==RANKING_MODE||target.ranked.some((x,i)=>!Number.isSafeInteger(x.plays)||x.rank!==i+1||(i>0&&x.plays>target.ranked[i-1].plays)))throw Error('Invalid stream ranking target');
  const takeIndex=target.ranked.findIndex(isTakeMyBreath);
  if(takeIndex>=0&&!isFullTakeMyBreath(actual.tracks[takeIndex]))throw Error('take_my_breath_version_unconfirmed');
  const rockIndex=target.ranked.findIndex(isRockstar);
  if(rockIndex>=0&&(!isOriginalRockstar(actual.tracks[rockIndex])||actual.uris[rockIndex]!==ORIGINAL_ROCKSTAR))throw Error('rockstar_version_unconfirmed');
  if(target.explicitChecks?.some(x=>x.explicit===true&&actual.tracks[x.rank-1]?.explicit!==true))throw Error('explicit_version_unconfirmed');
  if(target.ranked.some((rank,i)=>isKingPriority(rank)&&(!actual.tracks[i]?.explicit||explicitAlbumKey(actual.tracks[i]?.album?.name)!=='king')))throw Error('explicit_king_recording_not_found');
  const checks=new Map((target.explicitChecks||[]).map(x=>[x.rank,x]));
  const pins=Object.fromEntries(target.ranked.map((rank,i)=>{const record=versionRecord(rank,actual.tracks[i],actual.uris[i]);const prior=target.prior?.[rank.id];const checked=checks.get(i+1);record.uncensoredPolicy=checked&&!checked.reason?2:prior?.uri===record.uri?prior.uncensoredPolicy||0:0;return [versionKey(rank),record];}));
  // Never delete these records when a song drops out of the chart.
  await store.put(pins);
  await store.put('versionRegistryInitialized',true);
  if(target.priority)await store.put('explicitKingPriorityComplete',true);
  if(target.explicitChecks?.length===101)await store.put('explicitAuditV15Complete',true);
  const previousRanks=new Map((target.previousRanks||[]).map(x=>[x.id,x.rank]));
  const items=target.ranked.map((x,i)=>({...x,...(isRockstar(x)?{name:'rockstar (feat. 21 Savage)',artist:'Post Malone, 21 Savage',image:actual.tracks[i]?.album?.images?.[0]?.url||x.image}:{}),spotifyUri:target.uris[i],spotifyAlbum:actual.tracks[i]?.album?.name||null,spotifyTitle:actual.tracks[i]?.name||null,spotifyExplicit:actual.tracks[i]?.explicit??null,spotifyDurationMs:actual.tracks[i]?.duration_ms||null,movement:target.previousRanks?(previousRanks.has(x.id)?previousRanks.get(x.id)-x.rank:'new'):null}));
  await store.put('published',{mode:RANKING_MODE,week:target.week,asOf:target.cutoff,comparisonAsOf:target.previousRanks?target.comparisonCutoff:null,excluded:target.excluded||[],items});
  await store.put('rebuildComplete',true);
  await store.delete('target');
  await store.put('status',{state:'verified',mode:RANKING_MODE,matched:101,playlistCount:101,excluded:target.excluded||[],takeMyBreath:takeIndex>=0?{rank:takeIndex+1,title:actual.tracks[takeIndex]?.name,album:actual.tracks[takeIndex]?.album?.name,durationMs:actual.tracks[takeIndex]?.duration_ms,uri:actual.uris[takeIndex]}:null,lastSyncedAt:new Date().toISOString(),writes:target.writes||0,pinnedVersions:101,explicitAudit:{checked:target.explicitChecks?.length||0,unresolved:[...(target.unmatched||[]),...(target.review||[])],explicitCount:actual.tracks.filter(t=>t.explicit===true).length,nonExplicitCount:actual.tracks.filter(t=>t.explicit!==true).length,changes:target.explicitChanges||[]},rockstar:rockIndex>=0?{rank:rockIndex+1,title:actual.tracks[rockIndex]?.name,album:actual.tracks[rockIndex]?.album?.name,durationMs:actual.tracks[rockIndex]?.duration_ms,uri:actual.uris[rockIndex]}:null,albumChanges:(target.changes||[]).map(x=>({rank:x.rank,name:x.name,from:x.from,to:actual.tracks[x.rank-1]?.album?.name||null})).filter(x=>x.from!==x.to),kingTracks:target.ranked.flatMap((rank,i)=>isKingPriority(rank)?[{rank:i+1,title:actual.tracks[i]?.name,album:actual.tracks[i]?.album?.name,explicit:actual.tracks[i]?.explicit,uri:actual.uris[i]}]:[])});
  if(target.priority){
    await store.put('status',{...(await store.get('status')),state:'queued',stage:'explicit_audit'});
    await store.setAlarm(Date.now()+5000);
  }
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
  if(['take_my_breath_version_unconfirmed','rockstar_version_unconfirmed','baseline_not_aligned','explicit_version_unconfirmed','explicit_king_recording_not_found'].includes(message))return message;
  if(/confirmation/i.test(message))return 'write_unconfirmed';
  return 'sync_backend_error';
}

export class Top101Sync {
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.busy=false;}
  kick(){if(!this.busy)this.ctx.waitUntil(this.alarm());}
  async runAnnual(){
    if(this.busy)return;
    this.busy=true;
    const store=this.ctx.storage;
    try{
      if(!cycleDue(Date.now(),await store.get('annualTop10:control')||{}))return;
      const weekly=await store.get('status');
      if(['queued','syncing'].includes(weekly?.state))return;
      // On Sundays the existing weekly job has priority; no annual work can
      // consume its alarm or refresh token while its scheduled sync is due.
      const day=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short'}).format(new Date());
      if(day==='Sun'&&((await store.get('published'))?.asOf!==sundayCutoff()||weekly?.state!=='verified'))return;
      await annualStep({store,userId:STATS_USER,token,spotify,readPlaylist,resolveAlbumTrack,auditExplicit,loadVersionPins,safeSyncError});
    }finally{this.busy=false;}
  }
  async fetch(req) {
    const route=new URL(req.url).pathname, store=this.ctx.storage;
    if(route==='/annual-status'&&req.method==='GET'){
      // Only the fixed, already-authorized, due cycle may be advanced.
      // Public callers cannot choose a playlist, year, song, or write action.
      if(!this.busy&&cycleDue(Date.now(),await store.get('annualTop10:control')||{}))this.ctx.waitUntil(this.runAnnual());
      return json(await annualStatus(store));
    }
    if(route==='/annual'&&req.method==='POST'){await this.runAnnual();return json(await annualStatus(store));}
    if(route==='/rankings')return json(await store.get('published')||{items:[]});
    if(route==='/status') {
      const auth=await store.get('auth');
      let last=await store.get('status');
      if(auth&&!this.busy&&await store.get('recoveryVersion')!==SYNC_VERSION){
        this.busy=true;
        try{
          const published=await store.get('published');
          // A deployment is not a new chart date. Leave a fully verified
          // playlist alone; only the Sunday schedule changes its ranking.
          // Recovery still queues an unfinished or unverified sync.
          if(last?.state==='verified'&&last.playlistCount===101&&published?.mode===RANKING_MODE&&published?.items?.length===101&&await store.get('versionRegistryInitialized')){
            await store.put('recoveryVersion',SYNC_VERSION);
          }else{
            await store.put('recoveryVersion',SYNC_VERSION);
            // Preserve a persisted in-flight job across deploys rather than
            // deleting its target/pending write and re-adding tracks.
            const pending=await store.get('target');
            if(pending?.mode===RANKING_MODE&&last?.state==='needs_review'&&last.reason==='unmatched_catalog_tracks'&&pending.uris?.length===101&&pending.uris.some(x=>!x)&&!pending.pending){
              // Resume only missing catalog records, not the 100 already verified.
              last={state:'queued',stage:'repairing_catalog',weekly:!!last?.weekly,matched:pending.uris.filter(Boolean).length,lastSyncedAt:last?.lastSyncedAt||null};
              await store.put('status',last);
            }else if(!pending||pending.mode!==RANKING_MODE||!['queued','syncing'].includes(last?.state)){
              await store.delete('target');
              last={state:'queued',weekly:!!last?.weekly,lastSyncedAt:last?.lastSyncedAt||null};
              await store.put('status',last);
            }
            // Do not override a rate-limit backoff on deployment.
            if(!await store.getAlarm())await store.setAlarm(Date.now()+1000);
          }
        }finally{this.busy=false;}
      }
      // Do not rely solely on an alarm to start or resume a queued job.
      // Status polling can drive only the already authorized, pending fixed-playlist job.
      if(auth&&!this.busy&&['queued','syncing'].includes(last?.state)&&last?.stage!=='retrying'&&!await store.getAlarm()){
        this.kick();
      }
      return json({connected:!!auth, status:last?.state||'not_connected', lastSyncedAt:last?.lastSyncedAt||null, stage:last?.stage||null, matched:last?.matched??null, remaining:last?.remaining??null, reason:last?.reason||null, playlistCount:last?.playlistCount??null,writes:last?.writes??null,unmatched:last?.unmatched||[],albumChanges:last?.albumChanges||[],takeMyBreath:last?.takeMyBreath||null,rockstar:last?.rockstar||null,pinnedVersions:last?.pinnedVersions??null,explicitAudit:last?.explicitAudit||null,explicitChanges:last?.explicitChanges||[],kingTracks:last?.kingTracks||[],mode:last?.mode||null,excluded:last?.excluded||[],catalogDiagnostics:last?.catalogDiagnostics||null,version:SYNC_VERSION});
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
      const published=await store.get('published');
      if(published?.mode===RANKING_MODE&&published?.asOf===sundayCutoff()&&last?.state==='verified')return json({queued:false,unchanged:true});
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
        const saved=await store.get('published');
        const initialized=await store.get('versionRegistryInitialized');
        const correction=!initialized&&!oldStatus.weekly&&saved?.mode===RANKING_MODE;
        const explicitAudit=!await store.get('explicitAuditV15Complete')&&!oldStatus.weekly&&saved?.mode===RANKING_MODE&&saved?.items?.length===101;
        const priority=explicitAudit&&!await store.get('explicitKingPriorityComplete');
        const maintenance=correction||explicitAudit;
        const cutoff=maintenance&&saved?.items?.length===101?saved.asOf:oldStatus.weekly?sundayCutoff():Date.now();
        const ranked=maintenance&&saved?.items?.length===101?saved.items:await loadTop101({userId:STATS_USER,startMs:START,endMs:cutoff});
        if(ranked.length!==101||ranked.some((x,i)=>x.rank!==i+1))throw Error('stats.fm incomplete Top 101');
        const comparisonCutoff=maintenance&&saved?.comparisonAsOf?saved.comparisonAsOf:oldStatus.weekly?shiftEasternDays(cutoff,-7):sundayCutoff(cutoff);
        let previousRanks=null;
        try{
          const last=await store.get('published');
          const prior=last?.mode===RANKING_MODE&&last?.asOf===comparisonCutoff?last.items:await loadTop101({userId:STATS_USER,startMs:START,endMs:comparisonCutoff});
          if(prior.length===101)previousRanks=prior.map(x=>({id:x.id,rank:x.rank}));
        }catch{/* Missing comparison does not block the playlist or create invented arrows. */}
        const prior=await loadVersionPins(store,ranked);
        target={mode:RANKING_MODE,ranked,uris:[],unmatched:[],prior,explicitChecks:[],explicitChanges:explicitAudit&&!priority?(oldStatus.explicitAudit?.changes||[]):[],review:[],explicitAudit,priority,created:Date.now(),originalSnapshot:before.snapshot,cutoff,week:easternDateKey(sundayCutoff(cutoff)),comparisonCutoff,previousRanks,writes:0,rebuild:before.uris.length!==101};
        // The owner has reviewed this existing playlist, except for rockstar.
        // For this migration, keep every other URI exactly as-is. Never infer
        // approval by position unless the song identities align with the chart.
        if(explicitAudit){
          if(before.uris.length!==101||new Set(before.uris).size!==101||ranked.some((x,i)=>!matchesBaseline(x,before.tracks[i],before.uris[i])))throw Error('baseline_not_aligned');
          target.baseline=before.uris.slice();
          if(priority){
            target.uris=before.uris.slice();
            const cache=new Map();
            for(let i=0;i<101;i++){
              const item=ranked[i];if(!isKingPriority(item))continue;
              const old=before.tracks[i];
              const chosen=old.explicit===true&&explicitAlbumKey(old.album?.name)==='king'&&!cleanLabel(old)?old.uri:await findExplicitKing(item,access,new Set(target.uris.filter((_,j)=>j!==i)),cache);
              if(!chosen)throw Error('explicit_king_recording_not_found');
              target.uris[i]=chosen;
              target.explicitChecks.push({rank:item.rank,uri:chosen,explicit:true,reason:null});
              if(old.uri!==chosen)target.explicitChanges.push({rank:item.rank,name:item.name,from:old.uri,to:chosen});
            }
            await store.put('backup',{uris:before.uris,snapshot:before.snapshot,created:Date.now()});
          }
        }else if(correction){
          if(before.uris.length!==101||new Set(before.uris).size!==101||ranked.some((x,i)=>!matchesBaseline(x,before.tracks[i],before.uris[i])))throw Error('baseline_not_aligned');
          const rock=ranked.findIndex(isRockstar);
          target.uris=before.uris.slice();
          if(rock>=0){
            const chosen=await resolveAlbumTrack(ranked[rock],before,access,new Set(before.uris.filter((_,i)=>i!==rock)),{},new Map());
            if(!chosen)throw Error('rockstar_version_unconfirmed');
            target.uris[rock]=chosen;
          }
          await store.put('backup',{uris:before.uris,snapshot:before.snapshot,created:Date.now()});
        }
        await store.put('target',target);
      }
      if(oldStatus.stage==='repairing_catalog'&&target?.uris?.length===101){
        if(target.originalSnapshot!==before.snapshot)throw Error('Concurrent playlist change detected');
        const used=new Set(target.uris.filter(Boolean)),cache=new Map(),diagnostics={};
        for(let i=0;i<target.uris.length;i++){
          if(target.uris[i])continue;
          const item=target.ranked[i];
          const base=await resolveAlbumTrack(item,before,access,used,target.prior,cache,diagnostics);
          const audit=base?await auditExplicit(item,base,before,access,used,target.prior?.[item.id],cache):{uri:null,reason:'catalog_match_failed'};
          if(audit.uri&&!used.has(audit.uri)){
            target.uris[i]=audit.uri;used.add(audit.uri);
            target.unmatched=target.unmatched.filter(x=>x.rank!==item.rank);
            target.explicitChecks=target.explicitChecks.filter(x=>x.rank!==item.rank);
            target.explicitChecks.push({rank:item.rank,uri:audit.uri,explicit:audit.explicit??null,reason:audit.reason||audit.review||null});
            if(audit.review)(target.review??=[]).push({rank:item.rank,id:item.id,name:item.name,artist:item.artist,reason:audit.review});
          }
        }
        if(target.uris.some(x=>!x))await fillMarketRestrictedIntro(target,before,access,store,diagnostics);
        await store.put('target',target);
        if(target.uris.some(x=>!x)){
          await store.put('status',{state:'needs_review',reason:'unmatched_catalog_tracks',matched:target.uris.filter(Boolean).length,unmatched:target.unmatched,playlistCount:before.uris.length,catalogDiagnostics:diagnostics,lastSyncedAt:oldStatus.lastSyncedAt||null});return;
        }
        await store.put('backup',{uris:before.uris,snapshot:before.snapshot,created:Date.now()});
        await store.put('status',{...oldStatus,state:'syncing',stage:'writing',matched:101,catalogDiagnostics:diagnostics});
      }
      if(target.ranked&&target.uris.length<101){
        if(target.originalSnapshot!==before.snapshot)throw Error('Concurrent playlist change detected');
        const used=new Set(target.uris);
        const cache=new Map();
        const stop=Math.min(101,target.uris.length+(target.explicitAudit?3:3));
        for(let i=target.uris.length;i<stop;i++){
          const item=target.ranked[i];
          // In the one-time audit use the exact existing version as the candidate.
          // For weekly new/returning tracks, resolve album and saved pin first.
          const baseUri=target.explicitAudit?target.baseline[i]:await resolveAlbumTrack(item,before,access,used,target.prior,cache);
          const audit=baseUri?await auditExplicit(item,baseUri,before,access,used,target.prior?.[item.id],cache):{uri:null,reason:'catalog_match_failed'};
          // For a maintenance audit, retain a genuinely unresolved existing track
          // and report it, rather than blocking confirmed corrections. Never approve it.
          const uri=audit.uri||(target.explicitAudit?baseUri:null);
          if(!audit.uri&&uri)target.unmatched.push({rank:item.rank,id:item.id,name:item.name,artist:item.artist,reason:audit.reason||null});
          if(audit.review)(target.review??=[]).push({rank:item.rank,id:item.id,name:item.name,artist:item.artist,reason:audit.review});
          target.explicitChecks.push({rank:item.rank,uri,explicit:audit.explicit??null,reason:audit.reason||audit.review||null});
          if(uri&&baseUri!==uri)target.explicitChanges.push({rank:item.rank,name:item.name,from:baseUri,to:uri});
          if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri||'')||used.has(uri)){
            target.unmatched.push({rank:item.rank,id:item.id,name:item.name,artist:item.artist,reason:audit.reason||null});
            target.uris.push(null);
          }else{used.add(uri);target.uris.push(uri);}
        }
        target.retries=0;
        await store.put('target',target);
        await store.put('status',{state:'syncing',stage:'matching',weekly:!!oldStatus.weekly,matched:target.uris.filter(Boolean).length,unmatched:target.unmatched,explicitChanges:target.explicitChanges,lastSyncedAt:oldStatus?.lastSyncedAt||null});
        if(target.uris.length<101){await store.setAlarm(Date.now()+2000);return;}
        if(target.uris.some(x=>!x)&&!target.explicitAudit){await fillMarketRestrictedIntro(target,before,access,store);await store.put('target',target);}
        if(target.unmatched.length&&!target.explicitAudit){await store.put('status',{state:'needs_review',reason:'unmatched_catalog_tracks',matched:target.uris.filter(Boolean).length,unmatched:target.unmatched,explicitChanges:target.explicitChanges,playlistCount:before.uris.length,lastSyncedAt:oldStatus?.lastSyncedAt||null});return;}
        await store.put('backup',{uris:before.uris,snapshot:before.snapshot,created:Date.now()});
        target.changes=target.ranked.map((x,i)=>({rank:x.rank,name:x.name,from:before.tracks[i]?.album?.name||null,oldUri:before.uris[i],newUri:target.uris[i]})).filter(x=>x.oldUri!==x.newUri);
        await store.put('target',target);
      }
      if(Date.now()-target.created>24*3600000)throw Error('Sync target expired; reauthorize or wait for next weekly run');
      if(target.mode!==RANKING_MODE||target.ranked.some((x,i)=>!Number.isSafeInteger(x.plays)||x.rank!==i+1||(i>0&&x.plays>target.ranked[i-1].plays))||target.uris.length!==101||target.uris.some(uri=>!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri||''))||new Set(target.uris).size!==101)throw Error('Invalid target');
      if(equal(before.uris,target.uris)){await publishVerified(store,target,before);return;}
      // Never issue two edits against a stale Spotify snapshot. Each batch
      // does exactly one edit, then re-reads the actual playlist before planning
      // the next. The persisted pending write prevents a duplicate POST when
      // Spotify's read API has not caught up.
      if(target.pending){
        if(equal(before.uris,target.pending.before)){
          if(Date.now()-target.pending.at<90000){
            await store.put('status',{state:'syncing',stage:'retrying',matched:101,playlistCount:before.uris.length});
            await store.setAlarm(Date.now()+5000);return;
          }
          // An unconfirmed write is not blindly repeated. Leave the actual list
          // intact and report the issue rather than adding a duplicate.
          throw Error('No mutation confirmation');
        }
        if(!equal(before.uris,target.pending.after))throw Error('Concurrent playlist change detected');
        target.pending=null;
        await store.put('target',target);
      }
      let op,after;
      if(new Set(before.uris).size!==before.uris.length){
        // Only a genuinely duplicated playlist requires replacement.
        const first=target.uris.slice(0,100);
        op={method:'PUT',body:{uris:first}};
        after=first;
      }else{
        const plan=planSync(before.uris,target.uris);
        op=plan.ops[0];
        if(!op){await publishVerified(store,target,before);return;}
        after=before.uris.slice();
        if(op.method==='POST')after.push(...op.body.uris);
        else if(op.method==='DELETE')after=after.filter(uri=>!op.body.items.some(t=>t.uri===uri));
        else if(op.method==='PUT'){
          const part=after.splice(op.body.range_start,op.body.range_length);
          const pos=op.body.insert_before>op.body.range_start?op.body.insert_before-part.length:op.body.insert_before;
          after.splice(pos,0,...part);
        }
      }
      await confirmUnchanged(access,before,auth.account);
      target.pending={before:before.uris,after,at:Date.now()};
      await store.put('target',target);
      const body=op.method==='POST'||op.body.uris?op.body:{...op.body,snapshot_id:before.snapshot};
      let result;
      try{result=await spotify(access,playlistPath+'/items',op.method,body);}
      catch(e){
        // An explicit HTTP 429 rejection has not executed the mutation.
        // Clear only this rejected request; retain uncertain 5xx writes.
        if(String(e.message)==='playlist_write_http_429'){
          target.pending=null;await store.put('target',target);
        }
        throw e;
      }
      if(!result.snapshot_id)throw Error('No mutation confirmation');
      target.writes++;target.retries=0;
      await store.put('target',target);
      await store.put('status',{state:'syncing',stage:'writing',matched:101,playlistCount:before.uris.length,remaining:null,lastSyncedAt:oldStatus?.lastSyncedAt||null});
      await store.setAlarm(Date.now()+5000);
    }catch(e){
      // Never guess missing track identities, and do not blindly repeat failed mutations.
      const target=await store.get('target');
      const reason=String(e.message||'');
      const transient=/http_(429|5\d\d)|stats\.fm returned (429|5\d\d)|Playlist changed while reading|No mutation confirmation|Concurrent playlist change detected/.test(reason);
      const attempts=(target?.retries||oldStatus?.retries||0);
      if(transient&&attempts<6){
        if(target){target.retries=attempts+1;await store.put('target',target);}
        await store.put('status',{...oldStatus,state:'syncing',stage:'retrying',retries:attempts+1,reason:safeSyncError(e),matched:target?.uris?.filter(Boolean).length??null});
        await store.setAlarm(Date.now()+Math.max(60000*(attempts+1),(e.retryAfter||0)*1000));return;
      }
      await store.delete('target');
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
    if(url.pathname==='/spotify/annual-status'&&url.origin===ORIGIN&&req.method==='GET')return stub(env).fetch('https://internal/annual-status');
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
    if(event.cron==='*/2 * 1,2,23 1,12 *'){
      const now=new Date(event.scheduledTime);
      const date=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,Number(x.value)]));
      const initial=date.year===2026&&date.month===12&&date.day===23;
      const annual=date.month===1&&(date.day===1||date.day===2)&&(date.day===2||date.hour>9||date.hour===9&&date.minute>=5);
      if(initial||annual)ctx.waitUntil(stub(env).fetch('https://internal/annual',{method:'POST'}));
      return;
    }
    const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(event.scheduledTime));
    const hour=Number(parts.find(x=>x.type==='hour')?.value),day=parts.find(x=>x.type==='weekday')?.value;
    if(day==='Sun'&&hour>=9)ctx.waitUntil(stub(env).fetch('https://internal/weekly',{method:'POST'}));
  }
};
