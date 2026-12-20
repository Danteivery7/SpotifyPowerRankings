import { loadTop101 } from './top101-ranking.mjs';
import { STATS_USER, getWindow, numberFormat, durationFormat } from './live-rankings.js';
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const accents = ['#caff4b','#708cff','#bb73ff','#ffd16f','#ff7189'];
let displayedAsOf=null;
function movementMark(move){
  if(move==='new')return '<small class="top101-movement new" title="New to the Top 101">NEW</small>';
  if(typeof move!=='number')return '<small class="top101-movement flat" title="First snapshot; no prior comparison">—</small>';
  const cls=move>0?'up':move<0?'down':'flat';
  return '<small class="top101-movement '+cls+'" title="Weekly rank movement">'+(move>0?'▲ '+move:move<0?'▼ '+Math.abs(move):'—')+'</small>';
}
async function load() {
  $('refresh').disabled = true;
  $('range').textContent = 'LOADING TOP 101';
  try {
    const response=await fetch('/spotify/rankings',{cache:'no-store'});
    const published=response.ok?await response.json():null;
    const hasSnapshot=published?.mode==='streams'&&Array.isArray(published?.items)&&published.items.length===101;
    const window=getWindow('allTime');
    const items=hasSnapshot?published.items:await loadTop101({userId:STATS_USER,startMs:window.startMs,endMs:window.endMs});
    displayedAsOf=hasSnapshot?published.asOf:null;
    $('rankings').innerHTML = items.map((item,index) => {
      const accent = accents[index % accents.length];
      const art = /^https:\/\//.test(item.image) ? '<img class="top25-art" src="'+esc(item.image)+'" alt="" loading="lazy">' : '<div class="top25-art art-fallback">♪</div>';
      return '<article class="top25-row'+(index < 5 ? ' featured' : '')+'" style="--accent:'+accent+'"><div class="top25-rank">'+item.rank+movementMark(item.movement)+'</div>'+art+'<div class="top25-name"><strong>'+esc(item.name)+'</strong><small>'+esc(item.artist)+'</small></div><div class="top25-stat"><small>STREAMS</small><strong>'+numberFormat(item.plays)+'</strong></div><div class="top25-stat"><small>LISTENING</small><strong>'+durationFormat(item.playedMs)+'</strong></div><div class="top25-power"><strong>'+numberFormat(item.plays)+'</strong><small>STREAM COUNT</small></div></article>';
    }).join('');
    $('range').textContent = hasSnapshot?'NOV 1, 2020 — '+new Date(published.asOf).toLocaleDateString('en-US',{timeZone:'America/New_York'}).toUpperCase()+' · SORTED BY STREAMS · VERIFIED SPOTIFY SNAPSHOT · WEEKLY MOVEMENT':'STREAM COUNT PREVIEW · '+window.label+' · PLAYLIST NOT YET VERIFIED';
    if(hasSnapshot&&published.excluded?.length){$('range').textContent+=' · '+published.excluded.map(x=>x.name+' (#'+x.sourceRank+') unavailable on Spotify; next eligible stream-ranked track included').join(' · ');}
  } catch (error) {
    $('range').textContent = 'RANKINGS UNAVAILABLE';
    $('rankings').textContent = 'Could not load the verified Top 101 rankings. '+error.message;
  } finally {
    $('refresh').disabled = false;
  }
}

$('refresh').onclick = load;
load();

const callbackParams = new URLSearchParams(location.search);
const outcome = callbackParams.get('spotify');
const reason = callbackParams.get('reason');
const explanations = {
  missing_session:'The browser lost the secure login session. Retry in the same browser tab without private browsing.',
  state_mismatch:'The login session did not match. Close other authorization tabs and connect once.',
  missing_code:'Spotify did not return an authorization code.',
  access_denied:'Spotify permissions were declined.',
  token_invalid_grant:'Spotify rejected the authorization code. Start a fresh connection.',
  token_invalid_client:'Spotify rejected the app configuration. Check the client ID and registered callback.',
  token_invalid_scope:'Spotify rejected the requested permissions.',
  missing_scopes:'Not all required playlist permissions were granted.',
  missing_refresh_token:'Spotify did not grant background access.',
  owner_mismatch:'The signed-in Spotify account does not own the configured playlist.',
  profile_http_403:'Spotify blocked profile access. Check that the app owner has Premium and the signed-in account is allowed in the developer app.',
  playlist_http_403:'Spotify blocked playlist access. Check the account, app permissions and Premium status.',
  playlist_http_404:'Spotify could not access the configured playlist.',
  sync_busy:'An update is already running.',
  backend_error:'The server could not finish authorization.'
};
let pollTimer;
let lastDisplayedSync=null;
async function connectionStatus(){
  const status = $('syncStatus'), link = $('connectSpotify');
  try{
    const response = await fetch('/spotify/status',{cache:'no-store'});
    if(!response.ok || !response.headers.get('content-type')?.includes('application/json'))throw Error('Backend not deployed');
    const data=await response.json();
    if(typeof data.connected!=='boolean')throw Error('Unexpected connection status');
    link.hidden=data.connected;
    link.style.display=data.connected?'none':'inline-flex';
    link.textContent='CONNECT SPOTIFY →';
    const messages={queued:'Spotify connected. First sync queued.',syncing:'Spotify connected. Playlist synchronization in progress.',verified:'Playlist synchronized and verified: exactly 101 songs.',needs_review:'Spotify connected, but the sync stopped safely. Review is required.',reauthorize:'Spotify access expired. Reconnect to resume weekly updates.',not_connected:'Connect your playlist owner account to enable automatic updates.'};
    let message=messages[data.status]||'Connection status unknown.';
    if(!data.connected&&outcome==='failed')message='Authorization did not complete. '+(explanations[reason]||'Connection failed.')+(reason?' ['+reason+']':'');
    if(!data.connected&&outcome==='connected')message='Spotify returned successfully, but the server has not confirmed the saved connection.';
    if(data.connected&&data.status==='syncing'){
      if(data.stage==='reading')message='Reading the actual Spotify playlist and checking editing access…';
      if(data.stage==='ranking')message='Retrieving all-time rankings for Spotify…';
      if(data.stage==='matching')message='Matching Spotify tracks: '+(data.matched??0)+' / 101.';
      if(data.stage==='writing')message='Updating the actual Spotify playlist. '+(data.remaining??0)+' remaining planned edits.';
    }
    if(data.status==='needs_review'&&data.reason){
      const detail={
        stats_source_failed:'Stats.fm could not return a verified ranking to the sync server.',
        duplicate_or_invalid_items:'The playlist or ranked target contains duplicate or invalid items.',
        playlist_changed:'The playlist changed during synchronization.',
        unavailable_playlist_item:'A local or unavailable Spotify item prevented safe synchronization.',
        playlist_write_http_403:'Spotify refused playlist editing despite the saved authorization.',
        playlist_write_http_400:'Spotify rejected a playlist edit request.',
        playlist_write_http_429:'Spotify rate limited the playlist update.',
        playlist_http_403:'Spotify refused playlist reading.',
        search_http_403:'Spotify refused catalog searching.',
        sync_backend_error:'The server could not finish the sync.',
      };
      message='Sync stopped: '+(detail[data.reason]||(/^unmatched_rank_/.test(data.reason)?'Could not verify the Spotify track at rank #'+data.reason.split('_').at(-1)+'.':data.reason))+' ['+data.reason+']';
    }
    if(data.status==='verified'&&data.mode==='streams'&&data.lastSyncedAt&&data.lastSyncedAt!==lastDisplayedSync){lastDisplayedSync=data.lastSyncedAt;load();}
    if(data.status==='verified'&&data.mode!=='streams')message='Stream-count migration pending.';
    if(data.status==='verified'&&data.mode==='streams'&&data.writes===0)message+=' No changes needed.';
    if(data.lastSyncedAt)message+=' Last verified: '+new Date(data.lastSyncedAt).toLocaleString('en-US',{timeZone:'America/New_York'})+' ET.';
    status.textContent=message;
    $('updated').textContent=data.connected?'SPOTIFY CONNECTED · SUNDAY SYNC':'PLAYLIST EDIT ACCESS NOT CONNECTED';
    if(data.connected||outcome==='connected')pollTimer=setTimeout(connectionStatus,10000);
  }catch{
    link.hidden=true;
    link.style.display='none';
    status.textContent='The secure Spotify synchronization backend is not available on this deployment yet.';
  }
}
connectionStatus();
