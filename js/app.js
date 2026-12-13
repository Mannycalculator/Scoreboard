// Live Scoreboard (MLB + NFL + NBA) with fade swap, auto-hide bars
const endpoints = {
  mlb: "https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/scoreboard",
  nfl: "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard",
  nba: "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard"
};

const leagueEl = document.getElementById("league");
const dateEl = document.getElementById("date");
const prevEl = document.getElementById("prev");
const nextEl = document.getElementById("next");
const autoEl = document.getElementById("autorotate");
const rotateSecsEl = document.getElementById("rotateSecs");

// Rotation speed: remembered in this browser between visits
try{ const saved = localStorage.getItem('rotateSecs'); if(saved && [...rotateSecsEl.options].some(o=>o.value===saved)) rotateSecsEl.value = saved; }catch{}
function rotateMs(){ return (Number(rotateSecsEl.value)||15) * 1000; }
const contentEl = document.getElementById("content");
const tickerEl = document.getElementById("ticker");

let idx = 0, games = [], pages = [], autorotateTimer = null, refreshTimer = null; // idx = current page

// helpers
function todayISO(){const d=new Date(); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);}
function espnDateParam(iso){return (iso||todayISO()).replaceAll("-","");}
function safeLogo(arr){ return (arr && arr.length) ? arr[0] : ""; }
// Prefer the logo variant made for dark backgrounds, like Apple Sports
function teamLogos(team){
  const list = (team.logos||[]).filter(l=>l && l.href);
  const dark = list.filter(l=>Array.isArray(l.rel) && l.rel.includes('dark'));
  const ordered = [...dark, ...list.filter(l=>!dark.includes(l))].map(l=>l.href);
  return ordered.length ? ordered : (team.logo ? [team.logo] : []);
}
function escapeHtml(s){ const map={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;', "'":'&#39;'}; return (s||"").replace(/[&<>\"']/g, ch => map[ch]); }
function clearTimers(){ if (autorotateTimer) clearInterval(autorotateTimer); if (refreshTimer) clearInterval(refreshTimer); autorotateTimer = refreshTimer = null; }
function stopAutoRotate(){ if(autorotateTimer) clearInterval(autorotateTimer); autorotateTimer=null; }
function startAutoRotate(){ stopAutoRotate(); if(!autoEl.checked || pages.length<=1) return; autorotateTimer=setInterval(()=>goToPage(idx+1), rotateMs()); }

// Slide: a copy of the current games glides out to the left while the next
// games glide in from the right, so the screen is never empty.
const CROSSFADE_MS = 1100;   // matches .xfade-in / .xfade-out in styles.css
let switching = false;
function goToPage(next){
  if(!pages.length || switching) return;
  switching = true;
  const ghost = contentEl.cloneNode(true);
  ghost.removeAttribute('id');
  ghost.setAttribute('aria-hidden','true');
  ghost.classList.remove('swap-in','xfade-in');
  ghost.classList.add('ghost','xfade-out');
  contentEl.after(ghost);
  idx = ((next % pages.length) + pages.length) % pages.length;
  render(true);
  contentEl.classList.remove('xfade-in','swap-in'); void contentEl.offsetWidth; contentEl.classList.add('xfade-in');
  setTimeout(()=>{ ghost.remove(); switching = false; }, CROSSFADE_MS);
}
function isAnyLive(){ return games.some(g=>g.statusName==='STATUS_IN_PROGRESS'); }
function startAutoRefreshIfLive(){ if(!isAnyLive()) return; refreshTimer=setInterval(load,30000); }

// MLB summary cache
const summaryCache = new Map();
async function loadSummary(gameId){
  const key=String(gameId);
  if (summaryCache.has(key) && (Date.now()-summaryCache.get(key)._ts<12000)) return summaryCache.get(key);
  const url=`https://site.api.espn.com/apis/site/v2/sports/baseball/mlb/summary?event=${encodeURIComponent(key)}`;
  const res=await fetch(url,{cache:'no-store'});
  const data=await res.json();
  const sit=data?.situation;
  const result={situation: sit ? {
    inning: sit.inning, inningState: sit.inningState, isTopInning: !!sit.isTopInning,
    balls: sit.balls, strikes: sit.strikes, outs: sit.outs,
    onFirst: !!sit.onFirst, onSecond: !!sit.onSecond, onThird: !!sit.onThird
  } : null};
  result._ts=Date.now();
  summaryCache.set(key,result);
  return result;
}

// NFL summary cache
const nflSummaryCache = new Map();
async function loadSummaryNFL(gameId){
  const key=String(gameId);
  if (nflSummaryCache.has(key) && (Date.now()-nflSummaryCache.get(key)._ts<12000)) return nflSummaryCache.get(key);
  const url=`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${encodeURIComponent(key)}`;
  const res=await fetch(url,{cache:'no-store'});
  const data=await res.json();
  const header = data?.header || {};
  const comp = (header?.competitions && header.competitions[0]) || (data?.competitions && data.competitions[0]) || {};
  const st = comp?.status || {};
  const sit = data?.situation || {};
  const out = {
    period: st.period ?? null,
    clock: st.displayClock ?? null,
    possession: sit?.possession ?? null,
    down: sit?.down ?? null,
    distance: sit?.distance ?? null,
    yardLine: sit?.yardLine ?? null,
    isRedZone: !!sit?.isRedZone
  };
  const result = { situation: out };
  result._ts = Date.now();
  nflSummaryCache.set(key, result);
  return result;
}

// NBA summary cache
const nbaSummaryCache = new Map();
async function loadSummaryNBA(gameId){
  const key=String(gameId);
  if (nbaSummaryCache.has(key) && (Date.now()-nbaSummaryCache.get(key)._ts<12000)) return nbaSummaryCache.get(key);
  const url=`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${encodeURIComponent(key)}`;
  const res=await fetch(url,{cache:'no-store'});
  const data=await res.json();
  const header = data?.header || {};
  const comp = (header?.competitions && header.competitions[0]) || (data?.competitions && data.competitions[0]) || {};
  const st = comp?.status || {};
  const out = {
    period: st.period ?? null,
    clock: st.displayClock ?? null
  };
  const result = { situation: out };
  result._ts = Date.now();
  nbaSummaryCache.set(key, result);
  return result;
}

function ordinal(n){ if(!n) return ""; const s=['th','st','nd','rd'], v=n%100; return n+(s[(v-20)%10]||s[v]||s[0]); }

// init
function setDateDefault(){ dateEl.value = todayISO(); }
setDateDefault();

// map
function mapEvent(e){
  const c=(e.competitions&&e.competitions[0])||{};
  const status=(c.status&&c.status.type)||{};
  const competitors=(c.competitors||[]).sort((a,b)=>a.homeAway.localeCompare(b.homeAway)); // away,home
  const [away,home]=competitors;
  const awayTeam=away?.team||{}, homeTeam=home?.team||{};
  const side=(comp,team,fallback)=>({
    name: team.displayName||team.name||fallback,
    short: team.shortDisplayName||team.name||team.displayName||fallback,
    abbr: team.abbreviation||"",
    record: comp?.records?.[0]?.summary||"",
    score: Number(comp?.score??0),
    logos: teamLogos(team),
    id: team.id
  });
  return {
    id:e.id, league:leagueEl.value, date:(new Date(e.date)).toISOString(), name:e.name,
    venue:c.venue?.fullName||"", start:e.date, statusName:status.name, statusDetail:status.detail,
    statusShort: status.shortDetail||status.detail||"",
    neutralSite: !!c.neutralSite,
    away: side(away,awayTeam,"Away"),
    home: side(home,homeTeam,"Home"),
    linescores:{
      away:(away?.linescores||[]).map(x=>x.value??x.displayValue??""),
      home:(home?.linescores||[]).map(x=>x.value??x.displayValue??"")
    }
  };
}

// load
async function load(){
  clearTimers();
  const league=leagueEl.value;
  const iso=dateEl.value||todayISO();
  const refreshing = games.length > 0; // league/date changes clear games first
  if(!refreshing) contentEl.innerHTML=`<div class="empty">Loading…</div>`;
  const url=`${endpoints[league]}?dates=${espnDateParam(iso)}`;
  try{
    const res=await fetch(url,{cache:'no-store'});
    const data=await res.json();
    games=(data.events||[]).map(mapEvent);
    if(!games.length){ pages=[]; tickerEl.textContent=""; contentEl.style.zoom=1; contentEl.style.height=""; contentEl.innerHTML=`<div class="empty">No ${league.toUpperCase()} games on ${iso}.</div>`; return; }
    buildPages();
    idx = refreshing ? Math.min(idx,pages.length-1) : 0;
    render(refreshing);
    startAutoRotate();
    startAutoRefreshIfLive();
  }catch(err){
    contentEl.innerHTML=`<div class="empty">Error loading scores. ${escapeHtml(err?.message||"")}</div>`;
  }
}

// ---- Pages: which games are on screen together ----
// Landscape: one big game at a time. Portrait: as many games as fit
// (stacked, like the Apple Sports list) without shrinking the text.
const GAME_GAP = 28;        // px between stacked games (before scaling)
const SCREEN_FILL = 0.95;   // use 95% of the screen
const CARD_WIDTH = 860;     // matches .game width in styles.css
const MIN_PORTRAIT_SCALE = 1.0;
function isPortrait(){ return window.innerHeight > window.innerWidth; }

function buildPages(){
  pages = [];
  if(!games.length) return;
  if(!isPortrait()){ pages = games.map((_,i)=>[i]); return; }
  // Measure every game card at natural size, off screen
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;left:-99999px;top:0;';
  probe.innerHTML = games.map(gameCardHtml).join('');
  document.body.appendChild(probe);
  const heights = [...probe.children].map(el=>el.offsetHeight + 90); // room for live details
  probe.remove();
  const scale = Math.max(MIN_PORTRAIT_SCALE, window.innerWidth*SCREEN_FILL/CARD_WIDTH);
  const room = window.innerHeight*SCREEN_FILL/scale;
  let page = [], used = 0;
  heights.forEach((h,i)=>{
    const need = (page.length ? GAME_GAP : 0) + h;
    if(page.length && used + need > room){ pages.push(page); page = []; used = 0; }
    used += (page.length ? GAME_GAP : 0) + h;
    page.push(i);
  });
  if(page.length) pages.push(page);
  // Even out the pages (e.g. 3+3+2 instead of 4+3+1)
  const perPage = Math.ceil(games.length / pages.length);
  pages = [];
  for(let i=0;i<games.length;i+=perPage) pages.push(games.slice(i,i+perPage).map((_,k)=>i+k));
}

function fitToScreen(){
  const cards = [...contentEl.querySelectorAll('.game')];
  if(!cards.length) return;
  contentEl.style.zoom = 1;
  contentEl.style.height = '';
  const width = Math.max(...cards.map(c=>c.offsetWidth));
  const total = cards.reduce((h,c)=>h+c.offsetHeight,0) + (cards.length-1)*GAME_GAP;
  const scale = Math.min(window.innerWidth*SCREEN_FILL/width, window.innerHeight*SCREEN_FILL/total);
  contentEl.style.zoom = scale;
  contentEl.style.height = (window.innerHeight/scale) + 'px';
}

let resizeTimer = null;
window.addEventListener('resize', ()=>{
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(()=>{
    const firstGame = pages[idx]?.[0] ?? 0;
    buildPages();
    idx = Math.max(0, pages.findIndex(p=>p.includes(firstGame)));
    clearTimers(); render(true); startAutoRotate(); startAutoRefreshIfLive();
  }, 200);
});

// render helpers
function timeLabel(g){ return new Date(g.start).toLocaleTimeString([], {hour:'numeric', minute:'2-digit'}); }

function buildLinescoreTable(g){
  const a=g.linescores.away,h=g.linescores.home;
  if((!a||!a.length)&&(!h||!h.length)) return "";
  const len=Math.max(a.length,h.length);
  const header=Array.from({length:len},(_,i)=>`<th>${i+1}</th>`).join("");
  const awayRow=Array.from({length:len},(_,i)=>`<td>${(a[i]??"")}</td>`).join("");
  const homeRow=Array.from({length:len},(_,i)=>`<td>${(h[i]??"")}</td>`).join("");
  return `
    <div class="linescore">
      <table class="table" role="table" aria-label="Line score">
        <thead><tr><th class="teamcell"></th>${header}<th>T</th></tr></thead>
        <tbody>
          <tr><td class="teamcell">${escapeHtml(g.away.abbr||g.away.short)}</td>${awayRow}<td class="total">${g.away.score}</td></tr>
          <tr><td class="teamcell">${escapeHtml(g.home.abbr||g.home.short)}</td>${homeRow}<td class="total">${g.home.score}</td></tr>
        </tbody>
      </table>
    </div>`;
}

function teamBlock(t){
  const logo = safeLogo(t.logos);
  return `<div class="g-team">
    <div class="g-logo">${logo?`<img alt="" src="${logo}" />`:""}</div>
    <div class="g-name">${escapeHtml(t.short)}</div>
    <div class="g-rec">${escapeHtml(t.record||"")}</div>
  </div>`;
}

function gameCardHtml(g){
  const n = g.statusName||"";
  const scheduled = n==='STATUS_SCHEDULED' || n==='STATUS_PRE';
  const live = n==='STATUS_IN_PROGRESS' || n==='STATUS_HALFTIME' || n==='STATUS_END_PERIOD';
  const final = n==='STATUS_FINAL' || /final/i.test(g.statusDetail||"");
  let mid, midClass = '';
  if(scheduled){ mid = timeLabel(g); midClass = 'sched'; }
  else if(live){ mid = escapeHtml(g.statusShort || 'Live'); midClass = 'live'; }
  else if(final){ mid = escapeHtml(g.statusShort || 'Final'); }
  else { mid = escapeHtml(g.statusShort || '—'); }
  // Like Apple Sports, the losing score is dimmed once the game is over
  const awayDim = final && g.away.score < g.home.score;
  const homeDim = final && g.home.score < g.away.score;
  const score = (t,dim)=> scheduled ? '<div class="g-score"></div>' : `<div class="g-score ${dim?'dim':''}">${t.score}</div>`;
  return `<article class="game" data-id="${escapeHtml(String(g.id))}">
    <div class="g-main">
      ${teamBlock(g.away)}
      ${score(g.away, awayDim)}
      <div class="g-mid ${midClass}">${mid}</div>
      ${score(g.home, homeDim)}
      ${teamBlock(g.home)}
    </div>
    <div class="g-sit"></div>
    ${scheduled ? '' : buildLinescoreTable(g)}
    ${g.venue?`<div class="g-venue">${escapeHtml(g.venue)}</div>`:""}
  </article>`;
}

function render(quiet=false){
  if(!games.length || !pages.length) return;
  idx = ((idx % pages.length) + pages.length) % pages.length;
  const shown = pages[idx].map(i=>games[i]);
  const first = pages[idx][0]+1, last = pages[idx][pages[idx].length-1]+1;
  const isoDate=(shown[0].date||"").slice(0,10);
  tickerEl.textContent=`${shown[0].league.toUpperCase()} • ${isoDate} • ${games.length} game${games.length>1?"s":""} • Showing ${first===last?first:`${first}–${last}`} of ${games.length}`;

  contentEl.innerHTML = shown.map(gameCardHtml).join('');
  fitToScreen();

  // fade in (skip on silent refreshes so the screen doesn't flicker)
  if(!quiet){ contentEl.classList.remove('swap-in','xfade-in'); void contentEl.offsetWidth; contentEl.classList.add('swap-in'); }

  // Live details for each game on screen
  shown.forEach(g=>{
    if(g.statusName!=='STATUS_IN_PROGRESS') return;
    const fill = html => {
      const el = contentEl.querySelector(`.game[data-id="${CSS.escape(String(g.id))}"] .g-sit`);
      if(el){ el.innerHTML = html; fitToScreen(); }
    };
    if(g.league==='mlb') loadSummary(g.id).then(d=>fill(renderSituationBlock(d.situation))).catch(()=>{});
    else if(g.league==='nfl') loadSummaryNFL(g.id).then(d=>fill(renderNFLSituationBlock(g, d.situation))).catch(()=>{});
  });
}

function renderSituationBlock(s){
  if(!s) return "";
  return `
    <div class="situation">
      <span class="badge">Count ${s.balls}–${s.strikes}</span>
      <span class="badge">${s.outs} out${s.outs===1?"":"s"}</span>
      <div class="base-diamond" aria-label="Runners on base">
        <div class="base third ${s.onThird?'on':''}"></div>
        <div class="base second ${s.onSecond?'on':''}"></div>
        <div class="base first ${s.onFirst?'on':''}"></div>
      </div>
    </div>`;
}

function renderNFLSituationBlock(g, s){
  if(!s) return "";
  const q = s.period ? `Q${s.period}` : "";
  const clk = s.clock || "";
  const dd = (s.down && s.distance) ? `${ordinal(s.down)} & ${s.distance}` : "";
  const spot = s.yardLine ? `${s.yardLine} yd line` : "";
  const rz = s.isRedZone ? `RED ZONE` : "";
  const poss = (s.possession && (g.home.abbr||g.home.name) && (g.away.abbr||g.away.name)) ?
      `Poss: ${(String(s.possession)===String(g.home.id) ? (g.home.abbr||g.home.name) : (String(s.possession)===String(g.away.id) ? (g.away.abbr||g.away.name) : ""))}`
      : "";
  const parts = [dd, spot, poss].filter(Boolean).map(p=>`<span class="badge">${p}</span>`);
  if(rz) parts.push(`<span class="badge alert">${rz}</span>`);
  return parts.length ? `<div class="situation nfl">${parts.join(" ")}</div>` : "";
}

function renderNBASituationBlock(s){
  if(!s) return "";
  const q = s.period ? `Q${s.period}` : "";
  const clk = s.clock || "";
  const parts = [q, clk].filter(Boolean);
  return parts.length ? `<div class="situation">${parts.map(p=>`<span class="badge">${p}</span>`).join(" ")}</div>` : "";
}

// listeners
// Manual prev/next also restarts the countdown so the next game gets its full time
prevEl.addEventListener("click", ()=>{ goToPage(idx-1); startAutoRotate(); });
nextEl.addEventListener("click", ()=>{ goToPage(idx+1); startAutoRotate(); });
rotateSecsEl.addEventListener("change", ()=>{
  try{ localStorage.setItem('rotateSecs', rotateSecsEl.value); }catch{}
  startAutoRotate();
});
leagueEl.addEventListener("change", ()=>{ games=[]; idx=0; load(); });
dateEl.addEventListener("change", ()=>{ games=[]; idx=0; load(); });
autoEl.addEventListener("change", ()=>{ clearTimers(); render(true); startAutoRotate(); startAutoRefreshIfLive(); });
window.addEventListener("keydown", (e)=>{ if(e.key==='ArrowLeft') prevEl.click(); if(e.key==='ArrowRight') nextEl.click(); });

// start
load();

// --- Auto-hide header/footer on inactivity ---
let _uiHideTimer = null;
const _HIDE_AFTER_MS = 5000; // 5s of no interaction
function showBars(){ const top=document.querySelector('.topbar'), bot=document.querySelector('.bottombar'); if(top) top.classList.remove('hidden'); if(bot) bot.classList.remove('hidden'); }
function hideBars(){ const top=document.querySelector('.topbar'), bot=document.querySelector('.bottombar'); if(top) top.classList.add('hidden'); if(bot) bot.classList.add('hidden'); }
function resetHideTimer(){ showBars(); if(_uiHideTimer) clearTimeout(_uiHideTimer); _uiHideTimer=setTimeout(hideBars,_HIDE_AFTER_MS); }
['mousemove','keydown','click','touchstart'].forEach(evt=>{ window.addEventListener(evt, resetHideTimer, {passive:true}); });
document.addEventListener('DOMContentLoaded', resetHideTimer);
