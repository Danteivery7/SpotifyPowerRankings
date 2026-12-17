// Safe incremental playlist reconciliation. No mutations unless the caller explicitly disables dry-run.
export function resolveTop101(ranked, existing) {
  if (ranked.length !== 101 || ranked.some((x,i)=>x.rank!==i+1)) throw Error('Expected exactly 101 verified ranks');
  const known = new Set(existing);
  const chosen = ranked.map(x=>{
    const possible = [...new Set((x.spotifyIds || []).map(id=>'spotify:track:'+id))];
    const already = possible.filter(uri=>known.has(uri));
    if (already.length===1) return already[0];
    if (possible.length===1) return possible[0];
    throw Error('Cannot uniquely match rank '+x.rank+' ('+x.name+') to a Spotify track');
  });
  if (new Set(chosen).size!==101 || chosen.some(uri=>!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri))) throw Error('Duplicate or invalid Spotify IDs in Top 101');
  return chosen;
}

export function planSync(existing, desired) {
  if(desired.length!==101||new Set(desired).size!==101)throw Error('Invalid target');
  if(existing.some(uri=>!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri))||new Set(existing).size!==existing.length)throw Error('Existing playlist contains duplicate, local, or unavailable items; manual review required');
  const wanted=new Set(desired), have=new Set(existing);
  const add=desired.filter(uri=>!have.has(uri)), remove=existing.filter(uri=>!wanted.has(uri));
  const ops=[];
  for(let i=0;i<add.length;i+=100)ops.push({method:'POST',body:{uris:add.slice(i,i+100)}});
  for(let i=0;i<remove.length;i+=100)ops.push({method:'DELETE',body:{items:remove.slice(i,i+100).map(uri=>({uri}))}});
  const working=[...existing,...add].filter(uri=>wanted.has(uri));
  for(let i=0;i<desired.length;i++){
    if(working[i]===desired[i])continue;
    const from=working.indexOf(desired[i],i+1);
    if(from<0)throw Error('Could not plan reorder');
    let length=1;
    while(from+length<working.length&&i+length<desired.length&&working[from+length]===desired[i+length])length++;
    ops.push({method:'PUT',body:{range_start:from,insert_before:i,range_length:length}});
    working.splice(i,0,...working.splice(from,length));
  }
  if(JSON.stringify(working)!==JSON.stringify(desired))throw Error('Plan verification failed');
  return {add,remove,ops};
}

export async function syncTop101({ranked, readPlaylist, mutatePlaylist, dryRun=true}) {
  const before=await readPlaylist();
  if(!before.snapshot||!Array.isArray(before.uris))throw Error('Missing playlist snapshot');
  const desired=resolveTop101(ranked,before.uris);
  const plan=planSync(before.uris,desired);
  if(dryRun||!plan.ops.length)return {dryRun,added:plan.add.length,removed:plan.remove.length,operations:plan.ops.length,verified:!plan.ops.length};
  const current=await readPlaylist();
  if(current.snapshot!==before.snapshot||JSON.stringify(current.uris)!==JSON.stringify(before.uris))throw Error('Playlist changed before sync; retry next run');
  let snapshot=before.snapshot;
  for(const op of plan.ops){
    const body=op.method==='POST'?op.body:{...op.body,snapshot_id:snapshot};
    const result=await mutatePlaylist(op.method,body);
    if(!result?.snapshot_id)throw Error('Spotify did not confirm a new playlist snapshot; stop and reconcile on next run');
    snapshot=result.snapshot_id;
  }
  const after=await readPlaylist();
  if(JSON.stringify(after.uris)!==JSON.stringify(desired))throw Error('Spotify playlist differs from desired ranking after sync; stop and reconcile');
  return {dryRun:false,added:plan.add.length,removed:plan.remove.length,operations:plan.ops.length,verified:true};
}
