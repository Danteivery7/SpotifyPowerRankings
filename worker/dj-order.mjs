// DJ order only. Track selection and Spotify mutations remain in annual-top10.
const idOf = uri => /^spotify:track:([A-Za-z0-9]{22})$/.exec(uri||'')?.[1];
const bpmOK = n => typeof n==='number'&&Number.isFinite(n)&&n>=30&&n<=300;
const keyOK = n => Number.isInteger(n)&&n>=0&&n<=11;
const modeOK = n => n===0||n===1;
const valid = f => f&&bpmOK(f.tempo);
const record = f => ({tempo:f.tempo,key:keyOK(f.key)?f.key:null,mode:modeOK(f.mode)?f.mode:null,energy:typeof f.energy==='number'&&f.energy>=0&&f.energy<=1?f.energy:null});
const idFromHref = href => /^https:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]{22})(?:[/?#].*)?$/.exec(href||'')?.[1];
const recco = 'https://api.reccobeats.com/v1/audio-features';
const cachePrefix='annualTop10:audio:v1:';
// Independently corroborated song metadata for exact Spotify recordings missing
// from ReccoBeats. Energy remains unknown rather than being invented.
const verifiedFallbacks={
  '4MHbB0NZnCxCzlhEjPk7A0':{tempo:132,key:5,mode:0,energy:null,source:'https://songbpm.com/@joyner-lucas/gta-6-ihy3z',corroboration:'https://akorlab.com/en/chords/joyner-lucas/gta-6'},
  '5eCkYLL4aPhEk7wRlOMbpK':{tempo:137,key:1,mode:0,energy:null,source:'https://songbpm.com/@joyner-lucas/monsters-fh2s4',corroboration:'https://www.beatport.com/track/monsters/24439749'}
};
const minor=[5,12,7,2,9,4,11,6,1,8,3,10];
const major=[8,3,10,5,12,7,2,9,4,11,6,1];
export function camelot(f){return keyOK(f.key)&&modeOK(f.mode)?{n:(f.mode===1?major:minor)[f.key],letter:f.mode===1?'B':'A'}:null;}
export function transitionCost(a,b){
  const ratio=Math.log2(a.tempo/b.tempo);
  const tempo=Math.min(Math.abs(ratio),Math.abs(ratio-1)+0.018,Math.abs(ratio+1)+0.018)*100;
  const x=camelot(a),y=camelot(b);
  let harmonic=1.5;
  if(x&&y){
    const gap=Math.min(Math.abs(x.n-y.n),12-Math.abs(x.n-y.n));
    harmonic=x.letter===y.letter?(gap===0?0:gap===1?0.6:2.4+gap*0.5):gap===0?0.5:2.8+gap*0.4;
  }
  const energy=a.energy!=null&&b.energy!=null?Math.abs(a.energy-b.energy)*2:0;
  return tempo+harmonic+energy;
}
const compare=(a,b)=>a.uri.localeCompare(b.uri);
export function djOrder(items){
  if(!items.length||items.some(x=>!idOf(x.uri)||!valid(x))||new Set(items.map(x=>x.uri)).size!==items.length)throw Error('invalid_dj_features');
  const sorted=items.slice().sort(compare), n=sorted.length;
  if(n===1)return sorted;
  const costs=sorted.map((a,i)=>sorted.map((b,j)=>i===j?0:transitionCost(a,b)));
  // Try all start tracks for ordinary playlist sizes, then improve each open
  // path by reversing segments. No forced closing transition or BPM guessing.
  const score=path=>path.slice(1).reduce((sum,j,i)=>sum+costs[path[i]][j],0);
  let best=null,bestCost=Infinity;
  const starts=n<=100?Array.from({length:n},(_,i)=>i):Array.from({length:32},(_,i)=>Math.floor(i*n/32));
  for(const start of starts){
    const remaining=new Set(Array.from({length:n},(_,i)=>i));remaining.delete(start);
    const path=[start];
    while(remaining.size){
      const last=path.at(-1);let next=-1,low=Infinity;
      for(const j of remaining)if(costs[last][j]<low){low=costs[last][j];next=j;}
      path.push(next);remaining.delete(next);
    }
    const initial=score(path);if(initial<bestCost){best=path;bestCost=initial;}
  }
  for(let pass=0;pass<Math.min(n*2,100);pass++){
    let change=null, gain=1e-9;
    for(let i=0;i<n-1;i++)for(let j=i+1;j<n;j++){
      const left=i>0?costs[best[i-1]][best[i]]-costs[best[i-1]][best[j]]:0;
      const right=j<n-1?costs[best[j]][best[j+1]]-costs[best[i]][best[j+1]]:0;
      if(left+right>gain){gain=left+right;change=[i,j];}
    }
    if(!change)break;
    const [i,j]=change;best.splice(i,j-i+1,...best.slice(i,j+1).reverse());
  }
  // Prefer lower-energy opener when the same path works in reverse.
  if((sorted[best[0]].energy??0.5)>(sorted[best.at(-1)].energy??0.5))best.reverse();
  return best.map(i=>sorted[i]);
}
async function request(ids,fetcher){
  const response=await fetcher(recco+'?'+new URLSearchParams({ids:ids.join(',')}),{headers:{Accept:'application/json'}});
  if(response.status===404)return [];
  if(!response.ok){const e=Error('tempo_http_'+response.status);e.retryAfter=Number(response.headers.get('Retry-After'))||0;throw e;}
  const data=await response.json();if(!Array.isArray(data.content))throw Error('invalid_tempo_response');
  return data.content;
}
export async function loadDJFeatures(entries,store,fetcher=fetch){
  const records=new Map(),missing=[];
  for(const t of entries){
    const id=idOf(t.uri);if(!id)throw Error('invalid_dj_track_id');
    const saved=await store.get(cachePrefix+id);
    if(valid(saved))records.set(id,saved);else if(verifiedFallbacks[id]){const f=verifiedFallbacks[id];records.set(id,f);await store.put(cachePrefix+id,f);}else missing.push(t);
  }
  for(let i=0;i<missing.length;i+=20){
    const chunk=missing.slice(i,i+20), ids=chunk.map(t=>idOf(t.uri));
    const rows=await request(ids,fetcher);
    for(const t of chunk){
      const id=idOf(t.uri),isrc=t.external_ids?.isrc,actual=idOf(t.actualUri)||idOf(t.linked_from?.uri);
      let row=rows.find(x=>idFromHref(x.href)===id&&valid(x));
      if(!row&&isrc)row=rows.find(x=>x.isrc===isrc&&valid(x));
      if(!row&&actual&&actual!==id){const r=await request([actual],fetcher);row=r.find(x=>idFromHref(x.href)===actual&&valid(x));}
      if(!row&&isrc){const r=await request([isrc],fetcher);row=r.find(x=>x.isrc===isrc&&valid(x));}
      if(row){const f=record(row);records.set(id,f);await store.put(cachePrefix+id,f);}
    }
  }
  const unresolved=entries.filter(t=>!records.has(idOf(t.uri)));
  if(unresolved.length){const e=Error('missing_verified_bpm');e.missing=unresolved.map(t=>({uri:t.uri,name:t.name,artist:t.artists?.map(a=>a.name).join(', ')}));throw e;}
  return entries.map(t=>({uri:t.uri,...records.get(idOf(t.uri))}));
}
