import { loadTop101 } from './top101-ranking.mjs';
import { STATS_USER, getWindow, numberFormat, durationFormat } from './live-rankings.js';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const accents = ['#caff4b','#708cff','#bb73ff','#ffd16f','#ff7189'];
async function load() {
  $('refresh').disabled = true;
  $('range').textContent = 'VERIFYING ALL-TIME POWER SCORES';
  $('rankings').innerHTML = '<div class="top25-loading">Loading verified rankings…</div>';
  try {
    const window = getWindow('allTime');
    const items = await loadTop101({userId: STATS_USER,startMs:window.startMs,endMs:window.endMs});
    $('rankings').innerHTML = items.map((item,index) => {
      const accent = accents[index % accents.length];
      const art = /^https:\/\//.test(item.image) ? '<img class="top25-art" src="'+esc(item.image)+'" alt="" loading="lazy">' : '<div class="top25-art art-fallback">♪</div>';
      return '<article class="top25-row'+(index < 5 ? ' featured' : '')+'" style="--accent:'+accent+'"><div class="top25-rank">'+item.rank+'</div>'+art+'<div class="top25-name"><strong>'+esc(item.name)+'</strong><small>'+esc(item.artist)+'</small></div><div class="top25-stat"><small>PLAYS</small><strong>'+numberFormat(item.plays)+'</strong></div><div class="top25-stat"><small>LISTENING</small><strong>'+durationFormat(item.playedMs)+'</strong></div><div class="top25-power"><strong>'+item.powerScore.toFixed(2)+'</strong><small>POWER</small></div></article>';
    }).join('');
    $('range').textContent = window.label+' · 101 VERIFIED RANKS';
  } catch (error) {
    $('range').textContent = 'RANKINGS UNAVAILABLE';
    $('rankings').textContent = 'Could not verify all 101 rankings. No playlist changes were made. '+error.message;
  } finally {
    $('refresh').disabled = false;
  }
}
$('refresh').onclick = load;
load();

async function connectionStatus(){
  const status = $('syncStatus'), link = $('connectSpotify');
  try{
    const response = await fetch('/spotify/status',{cache:'no-store'});
    if(!response.ok || !response.headers.get('content-type')?.includes('application/json'))throw Error('Backend not deployed');
    const data=await response.json();
    if(typeof data.connected!=='boolean')throw Error('Unexpected connection status');
    link.hidden=false;
    link.textContent=data.connected?'REAUTHORIZE SPOTIFY →':'CONNECT SPOTIFY →';
    const outcome=new URLSearchParams(location.search).get('spotify');
    const messages={queued:'Authorized. First sync queued.',syncing:'Playlist synchronization in progress.',verified:'Playlist synchronized and verified.',needs_review:'Sync stopped safely. Review is required before completion.',not_connected:'Connect your playlist owner account to enable automatic updates.'};
    status.textContent=(outcome==='failed'?'Authorization was not completed. ':'')+(messages[data.status]||'Connection status unknown.')+(data.lastSyncedAt?' Last verified: '+new Date(data.lastSyncedAt).toLocaleString('en-US',{timeZone:'America/New_York'})+' ET.':'');
    $('updated').textContent=data.connected?'SPOTIFY CONNECTED · SUNDAY SYNC':'PLAYLIST EDIT ACCESS NOT CONNECTED';
  }catch{
    link.hidden=true;
    status.textContent='The secure Spotify synchronization backend is not available on this deployment yet.';
  }
}
connectionStatus();
