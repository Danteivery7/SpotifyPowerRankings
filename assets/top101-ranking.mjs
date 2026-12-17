// All-time Power ranking; fail closed on incomplete or inconsistent data.
export async function rankTop101(fetchPage, n = 101, pageSize = 50) {
  const candidates = new Map();
  const lists = {
    COUNT: { offset: 0, previous: Infinity, done: false, seen: new Set(), field: 'plays' },
    TIME: { offset: 0, previous: Infinity, done: false, seen: new Set(), field: 'playedMs' },
  };
  for (let round = 0; round < 400; round++) {
    for (const [order, state] of Object.entries(lists)) {
      if (state.done) continue;
      const page = await fetchPage(order, state.offset, pageSize);
      if (!Array.isArray(page) || page.length > pageSize) throw new Error('Unexpected stats.fm page');
      if (!page.length) { state.done = true; state.previous = 0; continue; }
      for (const item of page) {
        if (!item.id || !Number.isFinite(item.plays) || !Number.isFinite(item.playedMs) ||
            item.plays < 0 || item.playedMs < 0 || state.seen.has(item.id) ||
            item[state.field] > state.previous) {
          throw new Error('stats.fm ordering or pagination could not be verified');
        }
        const old = candidates.get(item.id);
        if (old && (old.plays !== item.plays || old.playedMs !== item.playedMs)) {
          throw new Error('Listening totals changed during retrieval; retry');
        }
        state.seen.add(item.id);
        state.previous = item[state.field];
        candidates.set(item.id, old || item);
      }
      state.offset += page.length;
    }
    if (candidates.size < n) {
      if (lists.COUNT.done && lists.TIME.done) throw new Error('Fewer than the required tracks were returned');
      continue;
    }
    const all = [...candidates.values()];
    const maxPlays = Math.max(1, ...all.map(x => x.plays));
    const maxMs = Math.max(1, ...all.map(x => x.playedMs));
    const score = (plays, ms) => 100 * (0.75 * plays / maxPlays + 0.25 * ms / maxMs);
    const ranked = all.map(x => ({ ...x, powerScore: score(x.plays, x.playedMs) }))
      .sort((a, b) => b.powerScore - a.powerScore || b.plays - a.plays ||
        b.playedMs - a.playedMs || String(a.id).localeCompare(String(b.id)));
    const bound = score(lists.COUNT.previous, lists.TIME.previous);
    if ((lists.COUNT.done && lists.TIME.done) || ranked[n - 1].powerScore > bound + 1e-10) {
      return ranked.slice(0, n).map((item, index) => ({ ...item, rank: index + 1 }));
    }
  }
  throw new Error('Could not verify the complete Top 101 within the pagination limit');
}

export function normalizeTrack(raw) {
  const obj = raw?.track || {};
  const artists = Array.isArray(obj.artists) ? obj.artists : [];
  const albums = Array.isArray(obj.albums) ? obj.albums : [];
  const ids = obj.externalIds?.spotify ?? obj.externalIds?.spotifyIds ?? obj.spotifyId ?? obj.spotifyIds ?? [];
  const spotifyIds = [...new Set((Array.isArray(ids) ? ids : [ids]).map(x => typeof x === 'string' ? x.replace(/^spotify:track:/,'') : '').filter(x => /^[A-Za-z0-9]{22}$/.test(x)))];
  return {
    id: String(obj.id || ''),
    name: obj.name || 'Unknown',
    artist: artists.map(a => a.name).filter(Boolean).join(', '),
    image: obj.image || albums.find(x => x.image)?.image || artists.find(x => x.image)?.image || '',
    plays: Number(raw.streams ?? raw.count ?? NaN),
    playedMs: Number(raw.playedMs ?? raw.durationMs ?? NaN),
    spotifyIds,
  };
}

export async function loadTop101({userId, startMs, endMs, fetcher = fetch}) {
  return rankTop101(async (order, offset, limit) => {
    const query = new URLSearchParams({after: String(startMs), before: String(endMs), orderBy: order, offset: String(offset), limit: String(limit)});
    const response = await fetcher(`https://api.stats.fm/api/v1/users/${encodeURIComponent(userId)}/top/tracks?${query}`, {headers:{Accept:'application/json'}});
    if (!response.ok) throw new Error(`stats.fm returned ${response.status}`);
    const payload = await response.json();
    if (!Array.isArray(payload.items)) throw new Error('Missing stats.fm tracks');
    return payload.items.map(normalizeTrack);
  });
}
