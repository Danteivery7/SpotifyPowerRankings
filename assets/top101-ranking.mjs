// Top 101 by cumulative stream count only. No Power Score or minutes in ranking.
// Fetch the entire boundary tie; stable ID order is the sole tiebreaker.
export async function rankTop101(fetchPage, n = 101, pageSize = 50) {
  const candidates = new Map();
  let offset=0, previous=Infinity;
  for(let round=0;round<400;round++){
    const page=await fetchPage('COUNT',offset,pageSize);
    if(!Array.isArray(page)||page.length>pageSize)throw Error('Unexpected stats.fm page');
    for(const item of page){
      if(!item.id||!Number.isSafeInteger(item.plays)||item.plays<0||item.plays>previous||candidates.has(item.id))throw Error('stats.fm ordering or pagination could not be verified');
      previous=item.plays;candidates.set(item.id,item);
    }
    offset+=page.length;
    const sorted=[...candidates.values()].sort((a,b)=>b.plays-a.plays||String(a.id).localeCompare(String(b.id),'en'));
    if(sorted.length>=n&&(!page.length||previous<sorted[n-1].plays))return sorted.slice(0,n).map((item,i)=>({...item,rank:i+1}));
    if(!page.length)throw Error('Fewer than required tracks were returned');
  }
  throw Error('Could not verify complete stream-count boundary');
}

// Accept only IDs explicitly associated with Spotify, never unrelated service IDs.
export function extractSpotifyIds(obj) {
  const found=new Set();
  const collect=value=>{
    if(Array.isArray(value)){value.forEach(collect);return;}
    if(value&&typeof value==='object'){for(const key of ['id','ids','uri','url','trackId','spotifyId','spotifyIds'])if(key in value)collect(value[key]);return;}
    if(typeof value!=='string')return;
    const id=value.trim().replace(/^spotify:track:/,'').replace(/^https:\/\/open\.spotify\.com\/track\//,'').split('?')[0];
    if(/^[A-Za-z0-9]{22}$/.test(id))found.add(id);
  };
  for(const value of [obj.spotifyId,obj.spotifyIds,obj.spotifyUri,obj.spotifyUrl,obj.externalIds?.spotify,obj.externalIds?.spotifyIds,obj.external_ids?.spotify,obj.externalUrls?.spotify,obj.external_urls?.spotify,obj.spotify])collect(value);
  for(const row of Array.isArray(obj.externalIds)?obj.externalIds:[]){
    if(String(row?.provider??row?.service??row?.source??row?.type??'').toLowerCase()==='spotify')collect(row);
  }
  return [...found];
}

export function normalizeTrack(raw) {
  const obj = raw?.track || {};
  const artists = Array.isArray(obj.artists) ? obj.artists : [];
  const albums = Array.isArray(obj.albums) ? obj.albums : [];
  const spotifyIds = extractSpotifyIds(obj);
  return {
    id: String(obj.id || ''),
    name: obj.name || 'Unknown',
    artist: artists.map(a => a.name).filter(Boolean).join(', '),
    image: obj.image || albums.find(x => x.image)?.image || artists.find(x => x.image)?.image || '',
    plays: Number(raw.streams ?? raw.count ?? NaN),
    playedMs: Number(raw.playedMs ?? raw.durationMs ?? NaN),
    spotifyIds,
    artistNames: artists.map(a=>a.name).filter(Boolean),
    albumNames: albums.map(a=>a.name).filter(Boolean),
    durationMs: Number(obj.durationMs ?? obj.duration ?? 0),
    isrc: String(obj.isrc ?? obj.externalIds?.isrc ?? ''),
    ...(typeof obj.explicit==='boolean'?{explicit:obj.explicit}:{}),
  };
}

export async function loadTop101({userId, startMs, endMs, fetcher = fetch, n = 101}) {
  return rankTop101(async (order, offset, limit) => {
    const query = new URLSearchParams({after: String(startMs), before: String(endMs), orderBy: order, offset: String(offset), limit: String(limit)});
    const response = await fetcher(`https://api.stats.fm/api/v1/users/${encodeURIComponent(userId)}/top/tracks?${query}`, {headers:{Accept:'application/json'}});
    if (!response.ok) throw new Error(`stats.fm returned ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload.items)) throw new Error('Missing stats.fm tracks');
    return payload.items.map(normalizeTrack);
  },n);
}
