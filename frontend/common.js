/* =====================================================================
   SMART CAMPUS PARKING MANAGEMENT SYSTEM — common.js  (full-stack version)
   Shared by index.html, user.html and admin.html.

   DATA: nothing is stored in the browser. All users, vehicles, spaces, reservations and
   tickets live in MySQL and are read/written through the REST API (/api/*). The `sys`
   object below is only an in-memory copy of the latest server response, refreshed after
   every action and every 15 s, so the existing synchronous renderers keep working.
   AUTH: JWT in an HttpOnly cookie set by the server (JavaScript cannot read it).
   Authorisation is enforced by the server — the UI checks are only for convenience.
   ===================================================================== */

const COLORS = ['#e63946','#f5b800','#2a9d8f','#3a6ea5','#f4f1ea','#7a5cc7'];
const KINDS = {hatch:{name:'Hatchback',type:'Four-Wheeler'}, suv:{name:'SUV',type:'Four-Wheeler'}, scooter:{name:'Scooter',type:'Two-Wheeler'}, bike:{name:'Motorbike',type:'Two-Wheeler'}};
const typeIcon = t => t==='Two-Wheeler' ? '🏍️' : '🚗';
const zoneT = z => { const zz = (sys.zones||[]).find(x=>x.code===z); return (zz && zz.vehicleType) || (sys.spaces.find(s=>s.zone===z)||{}).vehicleType || ''; };  // vehicle type a zone is reserved for
const RATES = {};   // ₹ per hour by vehicle type — filled from parking_zones.hourly_rate on every refresh

/* ---------------- SMALL DOM HELPERS (null-safe) ---------------- */
const $ = id => document.getElementById(id);
const setHTML = (id, html) => { const el = $(id); if(el) el.innerHTML = html; };   // renderers never crash on a missing element
const val = id => { const el = $(id); return el ? el.value : ''; };
const esc = s => String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtT = ts => new Date(ts).toLocaleString('en-IN',{hour12:true,day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});
const fmtDur = ms => { const m=Math.floor(ms/60000); return m<60? m+' min' : (m/60).toFixed(1)+' hrs'; };
function flash(el, txt, ok=true){ if(!el) return; el.textContent=txt; el.className='msg show '+(ok?'ok':'err'); setTimeout(()=>el.classList.remove('show'),4000); }

/* ---------------- API CLIENT ---------------- */
const API = {
  async req(method, url, body){
    const opt = {method, credentials:'same-origin', headers:{'X-Requested-With':'fetch'}};   // header is required by the server's CSRF check
    if(body!==undefined){ opt.headers['Content-Type']='application/json'; opt.body=JSON.stringify(body); }
    let r; try{ r = await fetch(url, opt); }catch(e){ throw new Error('Cannot reach the server — is the backend running?'); }
    let d = null; try{ d = await r.json(); }catch(e){}
    if(!r.ok){
      if(r.status===401 && !url.startsWith('/api/auth/')){ location.replace('index.html'); }
      const err = new Error((d && d.error) || ('Request failed ('+r.status+')')); err.status = r.status; err.code = d && d.code; throw err;
    }
    return d;
  },
  get:  u => API.req('GET', u),
  post: (u,b) => API.req('POST', u, b===undefined ? {} : b),
  put:  (u,b) => API.req('PUT', u, b),
  patch:(u,b) => API.req('PATCH', u, b),
  del:  u => API.req('DELETE', u)
};

/* ---------------- DOMAIN OBJECTS (shape of what the API returns) ---------------- */
class ParkingTransaction {                 // one ticket: reservation (R…) or parking session (S…)
  constructor(o){ Object.assign(this, o); }
  elapsed(now){ return now - this.entry; }
}

/* ---------------- STORE (in-memory mirror of server state + API calls) ----------------
   Queries are synchronous (they read the mirror). Every mutating method is async: it calls
   the API, then re-reads server state. Business rules and ownership checks live on the server. */
class Store {
  constructor(){ this.me=null; this.users=[]; this.vehicles=[]; this.spaces=[]; this.zones=[]; this.transactions=[]; this.today=null; }
  async refresh(){
    const d = await API.get('/api/dashboard/bootstrap');
    this.me = d.me; this.users = d.users; this.vehicles = d.vehicles; this.spaces = d.spaces; this.zones = d.zones; this.today = d.today;
    this.transactions = d.transactions.map(o=>new ParkingTransaction(o));
    Object.keys(RATES).forEach(k=>delete RATES[k]); Object.assign(RATES, d.rates);
  }
  async _do(p){ const r = await p; await this.refresh(); return r; }

  /* --- queries --- */
  counts(){ const c={available:0,occupied:0,reserved:0}; this.spaces.forEach(s=>{ if(s.status in c) c[s.status]++; }); return c; }
  activeTx(){ return this.transactions.filter(t=>t.status==='active'); }
  reservedTx(){ return this.transactions.filter(t=>t.status==='reserved'); }
  vehicle(id){ return this.vehicles.find(v=>v.id===id); }
  user(id){ return this.users.find(u=>u.id===id); }
  space(id){ return this.spaces.find(s=>s.id===id); }
  freeFor(type){ return this.spaces.filter(s=>s.status==='available' && s.vehicleType===type).length; }
  liveUsers(){ return this.users.filter(u=>!u.removed); }
  liveVehicles(){ return this.vehicles.filter(v=>!v.removed); }
  vehiclesOf(userId){ return this.liveVehicles().filter(v=>v.ownerId===userId); }
  openTxFor(vehicleId){ return this.transactions.find(t=>t.vehicleId===vehicleId && (t.status==='active'||t.status==='reserved')); }
  txOfUser(userId){ return this.transactions.filter(t=>{ const v=this.vehicle(t.vehicleId); return v && v.ownerId===userId; }); }
  reservationsOf(userId){ return this.txOfUser(userId).filter(t=>t.status==='reserved'); }
  activeOf(userId){ return this.txOfUser(userId).filter(t=>t.status==='active'); }
  todayStats(){ return this.today || {entries:0, completed:0, revenue:0, occupancy:0}; }   // computed by the server (admin only)

  /* --- parking operations --- */
  allocate(vehicleId){ return this._do(API.post('/api/sessions/entry', {vehicleId})).then(r=>new ParkingTransaction(r.session)); }
  parkAt(vehicleId, spaceId){ return this._do(API.post('/api/sessions/entry', {vehicleId, spaceId})).then(r=>new ParkingTransaction(r.session)); }
  reserve(vehicleId, spaceId){ return this._do(API.post('/api/reservations', {vehicleId, spaceId})).then(r=>new ParkingTransaction(r.reservation)); }
  cancelReservation(txId){ return this._do(API.del('/api/reservations/'+encodeURIComponent(txId))); }
  startFromReservation(txId){ return this._do(API.post('/api/reservations/'+encodeURIComponent(txId)+'/start')).then(r=>new ParkingTransaction(r.session)); }
  checkout(txId, paymentMethod){ return this._do(API.post('/api/sessions/'+encodeURIComponent(txId)+'/checkout', paymentMethod?{paymentMethod}:{})).then(r=>new ParkingTransaction(r.session)); }

  /* --- vehicles --- */
  registerVehicle({ownerId, plate, kind, color, photo}){ return this._do(API.post('/api/vehicles', {ownerId, plate, kind, color, photo})); }
  removeVehicle(id){ return this._do(API.del('/api/vehicles/'+encodeURIComponent(id))); }
  setVehiclePhoto(id, dataUrl){ return this._do(API.put('/api/vehicles/'+encodeURIComponent(id), {photo: dataUrl||null})); }

  /* --- admin: users & spaces --- */
  addUser(name, role, contact, email, password){ return this._do(API.post('/api/users', {name, role, contact, email, password})); }
  removeUser(id){ return this._do(API.del('/api/users/'+encodeURIComponent(id))); }
  addSpace(zone, number, vehicleType){ return this._do(API.post('/api/spaces', {zone, number, vehicleType})).then(r=>r.id); }
  removeSpace(id){ return this._do(API.del('/api/spaces/'+encodeURIComponent(id))); }
  setSpaceStatus(id, status){ return this._do(API.patch('/api/spaces/'+encodeURIComponent(id)+'/status', {status})); }
}
const sys = new Store();

/* ---- SVG vehicle sprite (verbatim from original project) — injected into every page ---- */
const SVG_SPRITE = `
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
 <linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".35" stop-color="#fff" stop-opacity=".06"/><stop offset=".7" stop-color="#000" stop-opacity=".14"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
 <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c3e0ee"/><stop offset=".5" stop-color="#4b7389"/><stop offset="1" stop-color="#1c2f3d"/></linearGradient>
 <linearGradient id="tsh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".38"/><stop offset=".35" stop-color="#fff" stop-opacity=".32"/><stop offset=".6" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></linearGradient>
 <linearGradient id="eng" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b9098"/><stop offset=".5" stop-color="#454950"/><stop offset="1" stop-color="#1f2125"/></linearGradient>
 <radialGradient id="rim"><stop offset="0" stop-color="#eef0f3"/><stop offset=".7" stop-color="#a0a4ac"/><stop offset="1" stop-color="#585b62"/></radialGradient>
 <radialGradient id="hl"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff2b0"/><stop offset="1" stop-color="#f5c542" stop-opacity=".2"/></radialGradient>
 <radialGradient id="shad"><stop offset="0" stop-color="#000" stop-opacity=".6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
 <g id="wh"><circle r="13" fill="#0b0b0d"/><circle r="11" fill="#1b1b1e" stroke="#303034"/><circle r="8.6" fill="url(#rim)"/><path d="M0-8V8M-8 0H8M-5.7-5.7L5.7 5.7M5.7-5.7L-5.7 5.7" stroke="#656870" stroke-width="1.7"/><circle r="2.4" fill="#2a2c30"/></g>
 <path id="hb" d="M10 58V44Q10 38 18 36L34 32L50 16Q54 12 62 12H96Q106 12 112 18L130 34Q148 36 150 46V58Z"/>
 <path id="sb" d="M8 60V37Q8 32 14 31L30 28L38 12Q40 9 46 9H110Q116 9 119 13L133 30Q150 32 152 44V60Z"/>
 <g id="scb" stroke="rgba(0,0,0,.4)" stroke-width="1.1"><path d="M14 46Q13 31 36 29H66L80 42L56 47L50 54H22Q14 54 14 46Z"/><path d="M56 47L80 42H98L104 58L90 62H68L58 56Z"/><path d="M98 58L102 24Q104 17 111 19L120 24L115 58Z"/><path d="M117 50Q128 42 140 52L137 55Q128 49 119 55Z"/></g>
 <g id="bkb" stroke="rgba(0,0,0,.4)" stroke-width="1.1"><path d="M64 26Q80 12 102 20L110 30L66 36Z"/><path d="M14 30L40 25L54 34L26 41Z"/><path d="M120 46Q132 34 144 52L140 54Q131 43 122 51Z"/></g>

 <symbol id="s-hatch" viewBox="0 0 160 80"><ellipse cx="80" cy="71" rx="76" ry="6" fill="url(#shad)"/>
  <circle cx="40" cy="58" r="16" fill="#0b0c0e"/><circle cx="120" cy="58" r="16" fill="#0b0c0e"/>
  <use href="#hb" style="fill:var(--c)" stroke="rgba(0,0,0,.5)" stroke-width="1.2"/><use href="#hb" fill="url(#sh)"/>
  <circle cx="40" cy="58" r="15" fill="#0b0c0e"/><circle cx="120" cy="58" r="15" fill="#0b0c0e"/>
  <rect x="10" y="55" width="140" height="4" rx="2" fill="#17181b" opacity=".85"/>
  <path d="M36 32L50 18H66V32ZM70 18H94Q100 18 104 22L118 32H70Z" fill="url(#glass)" stroke="#15171a" stroke-width="1.2"/>
  <path d="M44 30L54 20H58L48 30ZM76 30L86 20H90L80 30Z" fill="#fff" opacity=".3"/>
  <path d="M68 32V54M110 33V54" stroke="rgba(0,0,0,.4)"/><rect x="73" y="38" width="10" height="2.6" rx="1.3" fill="rgba(0,0,0,.5)"/>
  <path d="M112 34h8l-1.5 5h-6z" style="fill:var(--c)" stroke="rgba(0,0,0,.55)"/>
  <path d="M141 40Q149 40 150 47L141 47Z" fill="url(#hl)"/><rect x="10" y="40" width="5" height="8" rx="2" fill="#d1121f"/><rect x="140" y="51" width="10" height="4" fill="#1a1b1e"/>
  <use href="#wh" transform="translate(40 58)"/><use href="#wh" transform="translate(120 58)"/></symbol>

 <symbol id="s-suv" viewBox="0 0 160 80"><ellipse cx="80" cy="72" rx="78" ry="6" fill="url(#shad)"/>
  <path d="M44 6H112" stroke="#1a1a1c" stroke-width="3" stroke-linecap="round"/><path d="M52 6V9M104 6V9" stroke="#1a1a1c" stroke-width="2"/>
  <use href="#sb" style="fill:var(--c)" stroke="rgba(0,0,0,.5)" stroke-width="1.2"/><use href="#sb" fill="url(#sh)"/>
  <circle cx="38" cy="60" r="18" fill="#0b0c0e"/><circle cx="122" cy="60" r="18" fill="#0b0c0e"/>
  <rect x="8" y="57" width="144" height="4" rx="2" fill="#17181b" opacity=".85"/>
  <path d="M42 28L47 14H66V28ZM71 14H108Q112 14 114 17L124 28H71Z" fill="url(#glass)" stroke="#15171a" stroke-width="1.2"/>
  <path d="M50 26L55 16H59L54 26ZM78 26L86 16H90L82 26Z" fill="#fff" opacity=".3"/>
  <path d="M69 28V56M111 29V56" stroke="rgba(0,0,0,.4)"/><rect x="73" y="35" width="10" height="2.8" rx="1.4" fill="rgba(0,0,0,.5)"/><rect x="114" y="36" width="9" height="2.8" rx="1.4" fill="rgba(0,0,0,.5)"/>
  <path d="M121 31h9l-1.5 5h-7z" style="fill:var(--c)" stroke="rgba(0,0,0,.55)"/>
  <path d="M143 38Q151 38 152 45L143 45Z" fill="url(#hl)"/><rect x="8" y="38" width="5" height="9" rx="2" fill="#d1121f"/><rect x="138" y="52" width="14" height="5" fill="#1a1b1e"/>
  <use href="#wh" transform="translate(38 60) scale(1.12)"/><use href="#wh" transform="translate(122 60) scale(1.12)"/></symbol>

 <symbol id="s-scooter" viewBox="0 0 160 80"><ellipse cx="80" cy="72" rx="74" ry="5" fill="url(#shad)"/>
  <path d="M117 24L128 59" stroke="#b9bcc2" stroke-width="4.5" stroke-linecap="round"/>
  <use href="#wh" transform="translate(34 60) scale(.95)"/><use href="#wh" transform="translate(128 60) scale(.95)"/>
  <path d="M18 57L52 61" stroke="#8d9097" stroke-width="5" stroke-linecap="round"/>
  <use href="#scb" style="fill:var(--c)"/><use href="#scb" fill="url(#sh)"/>
  <path d="M28 29Q48 18 68 28L64 33H31Z" fill="#251d1a" stroke="#000" stroke-opacity=".5"/><path d="M34 27Q48 21 62 27" stroke="#fff" stroke-opacity=".25" stroke-width="2" fill="none"/>
  <path d="M104 17L123 14" stroke="#1d1d20" stroke-width="4" stroke-linecap="round"/><path d="M111 15L107 6" stroke="#222" stroke-width="2"/><ellipse cx="106" cy="5" rx="4" ry="2.5" fill="url(#glass)"/>
  <circle cx="118" cy="27" r="5.5" fill="url(#hl)" stroke="#9a9ca2"/><rect x="13" y="38" width="4" height="7" rx="2" fill="#d1121f"/></symbol>

 <symbol id="s-bike" viewBox="0 0 160 80"><ellipse cx="80" cy="72" rx="76" ry="5" fill="url(#shad)"/>
  <path d="M132 58L110 22" stroke="#aeb2b9" stroke-width="5" stroke-linecap="round"/><path d="M137 58L115 22" stroke="#3b3e44" stroke-width="2"/>
  <path d="M30 60L68 49" stroke="#3a3d44" stroke-width="5" stroke-linecap="round"/>
  <use href="#wh" transform="translate(30 60) scale(1.08)"/><use href="#wh" transform="translate(132 60) scale(1.08)"/>
  <circle cx="132" cy="60" r="5" fill="none" stroke="#999" stroke-width="1.4"/>
  <path d="M72 56Q50 63 16 56" stroke="#9fa3aa" stroke-width="7" stroke-linecap="round" fill="none"/><path d="M18 56L14 55" stroke="#222" stroke-width="7" stroke-linecap="round"/>
  <rect x="62" y="36" width="36" height="21" rx="4" fill="url(#eng)" stroke="#111" stroke-opacity=".6"/><path d="M68 40H92M68 45H92M68 50H92" stroke="#000" stroke-opacity=".35"/>
  <path d="M38 25Q52 21 65 27L65 35H40Z" fill="#1d1b1c" stroke="#000" stroke-opacity=".5"/>
  <use href="#bkb" style="fill:var(--c)"/><use href="#bkb" fill="url(#sh)"/>
  <path d="M108 20L96 13" stroke="#222" stroke-width="4" stroke-linecap="round"/><path d="M104 22Q112 11 119 24Z" fill="rgba(160,205,230,.55)"/>
  <circle cx="115" cy="31" r="6.5" fill="url(#hl)" stroke="#8d9097"/><rect x="12" y="32" width="4" height="6" rx="2" fill="#d1121f"/></symbol>
</defs></svg>
`;

document.body.insertAdjacentHTML('afterbegin', SVG_SPRITE);   // vehicle illustrations available on every page

/* ---------------- VEHICLE VISUALS ---------------- */
let mapSel = null, justParked = null, vf = {kind:'hatch', color:COLORS[0]};
const side = (k,c) => `<svg viewBox="0 0 160 80"><use href="#s-${k}" style="--c:${c}"/></svg>`;
function readPhoto(file, cb){            // resize an uploaded photo and keep it as a data URL
  if(!file) return; const r = new FileReader();
  r.onload = () => { const im = new Image(); im.onload = () => { const s = Math.min(1, 520/im.width), c = document.createElement('canvas');
      c.width = Math.round(im.width*s); c.height = Math.round(im.height*s); c.getContext('2d').drawImage(im,0,0,c.width,c.height); cb(c.toDataURL('image/jpeg',.78)); };
    im.src = r.result; };
  r.readAsDataURL(file);
}
const vimg = v => v.photo ? `<img class="vphoto" alt="" src="${v.photo}">` : side(v.kind,v.color);
function loadPhoto(inp){ readPhoto(inp.files[0], d=>{ vf.photo=d; renderVForm(); }); }
function topSVG(k,c){
  if(KINDS[k].type==='Four-Wheeler'){ const suv=k==='suv';
    return `<svg viewBox="0 0 44 80"><rect x="3" y="12" width="6" height="15" rx="2" fill="#111"/><rect x="35" y="12" width="6" height="15" rx="2" fill="#111"/><rect x="3" y="54" width="6" height="15" rx="2" fill="#111"/><rect x="35" y="54" width="6" height="15" rx="2" fill="#111"/><rect x="6" y="3" width="32" height="74" rx="13" fill="${c}" stroke="rgba(0,0,0,.4)" stroke-width="1.2"/><rect x="6" y="3" width="32" height="74" rx="13" fill="url(#tsh)"/><path d="M11 26Q22 21 33 26L31 36H13Z" fill="url(#glass)"/><rect x="12" y="36" width="20" height="${suv?22:18}" rx="4" fill="rgba(0,0,0,.14)"/>${suv?'<path d="M14 38V56M30 38V56" stroke="#222" stroke-width="1.6"/>':''}<path d="M13 ${suv?60:57}H31L33 65Q22 69 11 65Z" fill="url(#glass)"/><rect x="9" y="4" width="7" height="3" rx="1.5" fill="#ffe27a"/><rect x="28" y="4" width="7" height="3" rx="1.5" fill="#ffe27a"/></svg>`; }
  const sc = k==='scooter';
  return `<svg viewBox="0 0 44 80"><rect x="20" y="3" width="4" height="18" rx="2" fill="#111"/><rect x="20" y="60" width="4" height="17" rx="2" fill="#111"/><path d="M9 24H35" stroke="#ddd" stroke-width="3.5" stroke-linecap="round"/><rect x="${sc?14:16}" y="27" width="${sc?16:12}" height="${sc?10:12}" rx="4" fill="${c}" stroke="rgba(0,0,0,.4)"/><ellipse cx="22" cy="49" rx="${sc?8:6}" ry="${sc?14:12}" fill="${c}" stroke="rgba(0,0,0,.4)"/><rect x="17" y="42" width="10" height="14" rx="4" fill="#222"/></svg>`;
}

/* One parking bay. The server only sends vehicle details (plate, colour, photo, owner) for bays the viewer may see
   (admin: all · user: own). Anyone else's vehicle arrives as just {status, vehicleType} and is drawn as a neutral grey vehicle. */
function slotHTML(s, ctx={}){
  const o = s.occ || null;
  const v = o && o.vehicleId ? sys.vehicle(o.vehicleId) : null;
  const cls = s.status==='available'?'avail':s.status==='occupied'?'occ':'res';
  const mv = mapSel && sys.vehicle(mapSel);
  const fit = (s.status==='available' && mv && s.vehicleType===mv.type) ? ' fit' : '';
  const ghost = s.status==='reserved'?'ghost':'';
  let body;
  if(s.status==='maintenance') body = `<span class="pmark">🔧</span><small>MAINTENANCE</small>`;
  else if(!o) body = `<span class="pmark">P</span><small>AVAILABLE</small>`;
  else if(v) body = `<span class="car ${ghost} ${justParked===s.id?'arrive':''}">${topSVG(v.kind,v.color)}</span><span class="pl">${esc(v.plate)}</span>`;
  else body = `<span class="car ${ghost}">${topSVG(o.vehicleType==='Two-Wheeler'?'scooter':'hatch','#64748b')}</span><span class="pl">${s.status==='reserved'?'Reserved':'Occupied'}</span>`;
  const mine = (ctx.viewerId && v) ? ' mine' : '';
  return `<div class="slot ${cls}${fit}${mine}" onclick="slotAction('${s.id}')"><span class="sid">${s.id}</span>${body}</div>`;
}
function renderMapZones(ctx={}){
  const zones = [...new Set(sys.spaces.map(s=>s.zone))].sort();
  setHTML('mapZones', zones.map(z=>`
    <div class="zone"><h4>ZONE ${z} · ${typeIcon(zoneT(z))} ${zoneT(z).toUpperCase()} PARKING</h4><div class="slots">
      ${sys.spaces.filter(s=>s.zone===z).sort((a,b)=>a.number-b.number).map(s=>slotHTML(s,ctx)).join('')}
    </div></div>`).join(''));
}

/* vehicle form (kind / colour / photo preview) — used by user.html and admin.html */
function renderVForm(){
  if(!$('vKinds')) return;
  setHTML('vKinds', Object.keys(KINDS).map(k=>`<div class="kind ${vf.kind===k?'on':''}" onclick="vf.kind='${k}';renderVForm()">${side(k,vf.color)}${KINDS[k].name}</div>`).join(''));
  setHTML('vSw', COLORS.map(c=>`<div class="sw ${vf.color===c?'on':''}" style="background:${c}" onclick="vf.color='${c}';renderVForm()"></div>`).join(''));
  setHTML('vPrev', vimg(vf));
}

/* ---------------- SHARED RENDERERS / LABELS ---------------- */
function statusBadge(s){ const m={active:['b-bad','Parked'],completed:['b-ok','Completed'],reserved:['b-warn','Reserved'],cancelled:['b-mut','Cancelled']};
  return '<span class="badge '+m[s][0]+'">'+m[s][1]+'</span>'; }
function vehicleLabel(vid, showOwner=true){ const v=sys.vehicle(vid); const u=v?sys.user(v.ownerId):null;
  if(!v) return '?';
  return '<span class="thumb">'+vimg(v)+'</span>'+esc(v.plate)+' <span class="badge b-mut">'+esc(v.type)+'</span>'+(showOwner?' · '+esc(u?u.name:'?'):''); }
function renderZoneBars(){            // aggregate zone occupancy — contains no personal data, safe for both dashboards
  const zones = [...new Set(sys.spaces.map(s=>s.zone))];
  setHTML('zoneBars', zones.map(z=>{
    const zs = sys.spaces.filter(s=>s.zone===z);
    const occ = zs.filter(s=>s.status==='occupied').length;
    const res = zs.filter(s=>s.status==='reserved').length;
    const pct = Math.round(occ/zs.length*100);
    return `<div style="margin-bottom:14px">
      <div style="display:flex;justify-content:space-between;font-size:13px">
        <b>Zone ${z} · ${typeIcon(zoneT(z))} ${zoneT(z)}</b><span style="color:var(--mut)">${occ}/${zs.length} occupied${res?' · '+res+' reserved':''}</span></div>
      <div class="bar"><i style="width:${pct}%;background:linear-gradient(90deg,var(--acc),var(--purple))"></i></div></div>`;
  }).join(''));
}

/* ---------------- CSV ---------------- */
const csvCell = x => { const s = String(x??''); return /[",\n]/.test(s) ? '"'+s.replace(/"/g,'""')+'"' : s; };
function downloadCSV(filename, headerArr, rows){
  const text = [headerArr, ...rows].map(r=>r.map(csvCell).join(',')).join('\n');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type:'text/csv'}));
  a.download=filename; document.body.appendChild(a); a.click(); a.remove();
}

/* ---------------- SESSION / AUTH (server-side; JWT lives in an HttpOnly cookie) ---------------- */
async function logout(){ try{ await API.post('/api/auth/logout'); }catch(e){} location.href = 'index.html'; }
/* Page guard: loads server state (this also proves the cookie is valid); wrong role or no login → redirect. */
async function requireRole(role){
  try{ await sys.refresh(); }catch(e){ if(e.status!==401) alert(e.message); location.replace('index.html'); return null; }
  const me = sys.me;
  if(!me || me.role!==role){ location.replace(me && me.role==='admin' ? 'admin.html' : 'user.html'); return null; }
  return me;                       // {role, userId, name}
}
/* Keep the page in sync with changes made elsewhere (other admins/users) by polling the server. */
function watchData(onData, ms=15000){
  setInterval(async()=>{ try{ await sys.refresh(); onData(); }catch(e){} }, ms);
}

/* ---------------- NAVIGATION / MODAL / CLOCK ---------------- */
function switchView(v){
  const sec = $('view-'+v); if(!sec) return;            // view does not exist on this page
  document.querySelectorAll('.view').forEach(s=>s.classList.remove('active'));
  sec.classList.add('active');
  document.querySelectorAll('.nav button').forEach(b=>b.classList.toggle('active', b.dataset.view===v));
  const t = $('pageTitle'); if(t && typeof PAGE_TITLES!=='undefined') t.textContent = PAGE_TITLES[v] || v;
  if(typeof renderAll==='function') renderAll();
}
function initNav(){ document.querySelectorAll('.nav button').forEach(b=>b.onclick=()=>switchView(b.dataset.view)); }
function openModal(html){ const m=$('modalBox'); if(!m) return; m.innerHTML=html; $('overlay').classList.add('show'); }
function closeModal(){ const o=$('overlay'); if(o) o.classList.remove('show'); }
function tick(){ const c=$('clock'); if(c) c.textContent = new Date().toLocaleString('en-IN',{weekday:'short',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true}); }
function startClock(){ tick(); setInterval(tick,1000); }
