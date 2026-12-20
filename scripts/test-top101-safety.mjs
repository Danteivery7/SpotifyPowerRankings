// Deployment-blocking regression suite. Uses the real ranking, resolver and
// mutation planner against deterministic mocks. No real Spotify writes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const strip=s=>s.replace(/^import .*;\n/gm,'').replace(/^export (?=(?:async )?(?:function|class|const)\b)/gm,'').replace(/^export default \{/m,'const worker = {');
const uri=i=>'spotify:track:'+String(i).padStart(22,'0');
const track=(i,album='Actual Album',explicit=true,artist='Test Artist',duration=200000,albumType='album')=>({uri:uri(i),name:'Test Song',artists:[{name:artist}],album:{name:album,id:'album'+i,album_type:albumType},duration_ms:duration,explicit,is_playable:true});
const rank={id:'new-test',rank:100,name:'Test Song',artist:'Test Artist',artistNames:['Test Artist'],albumNames:['Actual Album'],durationMs:200000,explicit:true,spotifyIds:[]};
const good=track(1),wrong=track(2,'Wrong Album'),clean=track(3,'Actual Album',false),wrongArtist=track(4,'Actual Album',true,'Another Artist'),wrongLength=track(5,'Actual Album',true,'Test Artist',170000),compilation=track(6,'Greatest Hits'),single=track(7,'Test Song',true,'Test Artist',200000,'single');
let candidates=[wrong,clean,wrongArtist,wrongLength,compilation,single,good];
const fetcher=async url=>{
  if(url.includes('/search?'))return {ok:true,status:200,json:async()=>({tracks:{items:candidates}})};
  if(url.endsWith(good.uri.slice(14)))return {ok:true,status:200,json:async()=>good};
  throw Error('Unexpected mock URL '+url);
};
const f=new Function('fetch',[
  ...['scripts/top101-sync.mjs','assets/top101-ranking.mjs','worker/top101-worker.mjs'].map(p=>strip(source(p))),
  'return {rankTop101,planSync,resolveAlbumTrack,auditExplicit,versionRecord,versionMatches,loadVersionPins,versionKey,worker};'
].join('\n'))(fetcher);
const empty={tracks:[],uris:[]};
const choose=(r=rank)=>f.resolveAlbumTrack(r,empty,'test',new Set(),{},new Map());
assert.equal(await choose(),good.uri,'Correct original explicit album wins');
candidates=[wrong,clean,wrongArtist,wrongLength];
assert.equal(await choose(),null,'Wrong album, clean edit, artist and duration rejected');
candidates=[wrong,good];
assert.equal(await choose({...rank,albumNames:['Test Song']}),null,'Ambiguous album rejected');
const pin={...f.versionRecord(rank,good,good.uri),uncensoredPolicy:2};
const pins=new Map([[f.versionKey(rank),pin]]);
const store={get:async keys=>new Map(keys.filter(k=>pins.has(k)).map(k=>[k,pins.get(k)]))};
const saved=await f.loadVersionPins(store,[rank]);
assert.equal(await f.resolveAlbumTrack({...rank,albumNames:['Wrong Album']},{tracks:[good],uris:[good.uri]},'test',new Set(),saved,new Map()),good.uri,'Existing pin survives conflicting metadata');
await f.loadVersionPins(store,[{id:'different'}]);
assert.equal(await f.resolveAlbumTrack(rank,empty,'test',new Set(),await f.loadVersionPins(store,[rank]),new Map()),good.uri,'Returning song restores exact pin');
assert.equal(pins.size,1,'Absent track retains registry record');
assert.equal(f.versionMatches({...good,explicit:false},pin),false,'Explicit downgrade rejected');
assert.equal((await f.auditExplicit(rank,good.uri,{tracks:[good]},'test',new Set(),pin,new Map())).uri,good.uri,'Explicit pin unchanged');
const rows=Array.from({length:130},(_,i)=>({id:String(i+1).padStart(3,'0'),plays:200-i,playedMs:i*99999999}));
const orders=[];const ranked=await f.rankTop101(async(o,off,n)=>{orders.push(o);return rows.slice(off,off+n)});
assert.equal(ranked.length,101);assert.equal(ranked[0].id,'001');assert(orders.every(x=>x==='COUNT'));assert(ranked.every((x,i)=>i===0||x.plays<=ranked[i-1].plays));
const old=Array.from({length:101},(_,i)=>uri(i+1));
assert.equal(f.planSync(old,old).ops.length,0,'Unchanged chart does not write');
const target=old.slice();target.splice(50,1);target.unshift(uri(102));const plan=f.planSync(old,target);let actual=old.slice();
for(const op of plan.ops){
  if(op.method==='POST')actual.push(...op.body.uris);
  else if(op.method==='DELETE')actual=actual.filter(x=>!op.body.items.some(y=>y.uri===x));
  else{const chunk=actual.splice(op.body.range_start,op.body.range_length);actual.splice(op.body.insert_before,0,...chunk);}
}
assert.deepEqual(actual,target,'Changed chart reconciles exactly 101 in order');
let scheduled=0;const env={TOP101_SYNC:{idFromName:n=>n,get:()=>({fetch:async()=>{scheduled++}})}};const ctx={waitUntil:p=>p};
for(const date of ['2026-12-20T13:05:00Z','2026-12-20T14:05:00Z','2026-12-20T16:05:00Z','2026-12-21T05:05:00Z'])await f.worker.scheduled({scheduledTime:Date.parse(date)},env,ctx);
assert.equal(scheduled,2,'Sunday 09:05 and later catch-up only');
console.log('Top 101 safety regression suite passed.');
