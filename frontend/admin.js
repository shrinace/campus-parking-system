/* =====================================================================
   admin.js — Admin Dashboard
   Full view of spaces, users, vehicles, reservations, entry/exit and revenue.
   (Server enforces the admin role on every API call — see backend/middleware/auth.js.)
   ===================================================================== */

let ADMIN = null;                          // set in init() once the server confirms an admin session
const PAGE_TITLES = {dashboard:'Dashboard — Live Availability', map:'Campus Parking Map', entry:'Vehicle Entry', exit:'Vehicle Exit & Billing',
  reserve:'Space Reservations', users:'Registered Users', vehicles:'Registered Vehicles', spaces:'Parking Spaces — Management', payments:'Payment Management (Demo)', reports:'Reports & Revenue'};

const vehicleOption = v => `<option value="${v.id}">${esc(v.plate)} — ${esc(sys.user(v.ownerId)?.name||'')} (${v.type})</option>`;

/* ---------------- DASHBOARD ---------------- */
function renderStats(){
  const c = sys.counts(); const t = sys.todayStats();
  setHTML('statCards', `
    <div class="card c-acc"><div class="lbl">Total Spaces</div><div class="val">${sys.spaces.length}</div><div class="sub">all zones</div></div>
    <div class="card c-ok"><div class="lbl">Available</div><div class="val">${c.available}</div><div class="sub">ready to allocate</div></div>
    <div class="card c-bad"><div class="lbl">Occupied</div><div class="val">${c.occupied}</div><div class="sub">vehicles parked</div></div>
    <div class="card c-warn"><div class="lbl">Reserved</div><div class="val">${c.reserved}</div><div class="sub">booked slots</div></div>
    <div class="card c-pur"><div class="lbl">Today's Revenue</div><div class="val">₹${t.revenue}</div><div class="sub">${t.completed} checkouts</div></div>`);
}
function renderRecent(){
  const rows = sys.transactions.slice(-6).reverse();
  setHTML('recentTx', '<tr><th>ID</th><th>Vehicle</th><th>Space</th><th>Status</th></tr>' +
    (rows.length? rows.map(t=>`<tr><td>${t.id}</td><td>${vehicleLabel(t.vehicleId)}</td><td><b>${t.spaceId}</b></td>
      <td>${statusBadge(t.status)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">No transactions yet</td></tr>'));
}
function renderFleet(){
  setHTML('fleet', sys.liveVehicles().map(v=>{ const t = sys.activeTx().find(x=>x.vehicleId===v.id); const r = !t && sys.openTxFor(v.id);
    return `<div class="fcard" onclick="${t?`showReceipt('${t.id}')`:`goEntry('${v.id}')`}">${vimg(v)}<div><b>${esc(v.plate)}</b></div><div style="font-size:11px;color:var(--mut)">${esc(sys.user(v.ownerId)?.name||'')} · ${KINDS[v.kind].name}</div><div style="margin-top:6px">${t?'<span class="badge b-bad">Bay '+t.spaceId+' · '+fmtDur(t.elapsed(Date.now()))+'</span>':r?'<span class="badge b-warn">Reserved · Bay '+r.spaceId+'</span>':'<span class="badge b-ok">Outside — tap to park</span>'}</div></div>`; }).join('')
    || '<div class="empty" style="grid-column:1/-1">No vehicles registered</div>');
}
function goEntry(id){ switchView('entry'); $('entryVehicle').value=id; entryHint(); }
async function simulateArrival(){
  const free = sys.liveVehicles().filter(v=>!sys.openTxFor(v.id));
  if(!free.length){ alert('All registered vehicles are already parked or reserved.'); return; }
  try{ await sys.allocate(free[0].id); renderAll(); }catch(e){ alert(e.message); }
}

/* ---------------- MAP ---------------- */
function renderTray(){
  const busy = sys.transactions.filter(t=>t.status==='active'||t.status==='reserved');
  const busyIds = busy.map(t=>t.vehicleId);
  if(mapSel && busyIds.includes(mapSel)) mapSel = null;
  setHTML('mapTray', sys.liveVehicles().map(v=>{ const b = busy.find(t=>t.vehicleId===v.id);
    return `<div class="chip ${mapSel===v.id?'sel':''} ${b?'dim':''}" ${b?'':`onclick="pickMap('${v.id}')"`}>${vimg(v)}<b>${esc(v.plate)}</b><div style="color:var(--mut)">${b?(b.status==='active'?'Parked':'Reserved'):KINDS[v.kind].name}</div></div>`; }).join(''));
}
function renderMap(){ renderTray(); renderMapZones({}); }
function pickMap(id){ mapSel = mapSel===id ? null : id; renderMap(); }
async function mapPark(id){
  if(!mapSel || sys.space(id).status!=='available') return false;
  try{ await sys.parkAt(mapSel,id); justParked=id; mapSel=null; renderAll(); setTimeout(()=>{justParked=null},900); }catch(e){ alert(e.message); }
  return true;
}
async function slotAction(id){ if(await mapPark(id)) return;
  const sp = sys.space(id); if(!sp) return;
  const cur = sys.transactions.find(t=>t.spaceId===id && (t.status==='active'||t.status==='reserved'));
  let body = `<div class="kv"><span>Space</span><b>${sp.id}</b></div>
              <div class="kv"><span>Status</span><b>${sp.status.toUpperCase()}</b></div>`;
  if(cur) body += `<div class="kv"><span>Vehicle</span><span>${vehicleLabel(cur.vehicleId)}</span></div>
              <div class="kv"><span>Since</span><span>${fmtT(cur.entry)}</span></div>`;
  let actions = '<button class="btn ghost" onclick="closeModal()">Close</button>';
  if(sp.status==='available'){
    actions = `<button class="btn warn" onclick="quickReserve('${id}')">Reserve</button>
               <button class="btn ok" onclick="quickPark('${id}')">Park Vehicle</button>` + actions;
  } else if(sp.status==='reserved'){
    actions = `<button class="btn ok" onclick="quickStart('${cur.id}')">Start Parking</button>
               <button class="btn bad" onclick="quickCancel('${cur.id}')">Cancel</button>` + actions;
  } else if(sp.status==='occupied'){
    actions = `<button class="btn bad" onclick="quickExit('${cur.id}')">Checkout / Exit</button>` + actions;
  }
  openModal(`${cur?'<div class="stage">'+vimg(sys.vehicle(cur.vehicleId))+'</div>':''}<h3>Space ${sp.id}</h3><p class="sub">Zone ${sp.zone} (${sp.vehicleType}) · Slot ${sp.number}</p>${body}<div class="m-actions">${actions}</div>`);
}
function quickReserve(id){
  closeModal(); switchView('reserve');
  const sp = sys.space(id), cv = sys.vehicle($('resVehicle').value);
  if(!cv || cv.type!==sp.vehicleType){ const m = sys.liveVehicles().find(x=>x.type===sp.vehicleType && !sys.openTxFor(x.id)) || sys.liveVehicles().find(x=>x.type===sp.vehicleType); if(m) $('resVehicle').value = m.id; }
  renderReserve(); $('resSpace').value = id;
}
function quickPark(id){ closeModal(); switchView('entry'); }
async function quickStart(txId){ try{ await sys.startFromReservation(txId); closeModal(); renderAll(); }catch(e){ alert(e.message); } }
async function quickCancel(txId){ try{ await sys.cancelReservation(txId); closeModal(); renderAll(); }catch(e){ alert(e.message); } }
function quickExit(txId){ closeModal(); showReceipt(txId); }

/* ---------------- ENTRY ---------------- */
function entryVisual(){
  const id = val('entryVehicle'), v = sys.vehicle(id);
  setHTML('entryStage', v ? vimg(v) : '');
  setHTML('entryGallery', sys.liveVehicles().map(x=>`<div class="fcard ${x.id===id?'sel':''}" onclick="$('entryVehicle').value='${x.id}';entryHint()">${vimg(x)}<div><b>${esc(x.plate)}</b></div><div style="color:var(--mut);font-size:11px">${KINDS[x.kind].name}</div></div>`).join(''));
}
function renderEntry(){
  const sel = $('entryVehicle'); if(!sel) return;
  const prev = sel.value;
  sel.innerHTML = sys.liveVehicles().map(vehicleOption).join('') || '<option value="">No vehicles registered</option>';
  if(prev && sys.vehicle(prev) && !sys.vehicle(prev).removed) sel.value = prev;
  entryHint();
}
function entryHint(){ entryVisual();
  const v = sys.vehicle(val('entryVehicle'));
  const h = $('entryHint'); if(h) h.textContent = v ? `${typeIcon(v.type)} ${v.type} → parks only in ${v.type} zone(s) · ${sys.freeFor(v.type)} space(s) free` : '';
}
async function doEntry(){
  try{
    const tx = await sys.allocate(val('entryVehicle'));
    flash($('entryMsg'), `✅ Space ${tx.spaceId} allocated. Entry recorded at ${fmtT(tx.entry)}.`);
    renderAll();
  }catch(e){ flash($('entryMsg'), '⚠ '+e.message, false); }
}

/* ---------------- EXIT / BILLING ---------------- */
function renderExit(){
  const act = sys.activeTx();
  setHTML('activeTable', '<tr><th>Ticket</th><th>Vehicle</th><th>Space</th><th>Entry Time</th><th>Duration</th><th></th></tr>' +
    (act.length? act.map(t=>`<tr><td>${t.id}</td><td>${vehicleLabel(t.vehicleId)}</td><td><b>${t.spaceId}</b></td>
      <td>${fmtT(t.entry)}</td><td>${fmtDur(t.elapsed(Date.now()))}</td>
      <td><button class="btn sm bad" onclick="showReceipt('${t.id}')">Checkout</button></td></tr>`).join('')
    : '<tr><td colspan="6" class="empty">No vehicles currently parked</td></tr>'));
}
function showReceipt(txId){
  const t = sys.transactions.find(x=>x.id===txId); if(!t || t.status!=='active') return;
  const v = sys.vehicle(t.vehicleId); const rate = RATES[v.type]||20;
  const est = Math.max(1, Math.ceil(t.elapsed(Date.now())/3600000)) * rate;
  openModal(`<div class="stage">${vimg(v)}</div><h3>🧾 Parking Receipt</h3><p class="sub">Confirm vehicle exit — space will be released</p>
    <div class="kv"><span>Ticket</span><b>${t.id}</b></div>
    <div class="kv"><span>Vehicle</span><span>${esc(v.plate)} (${v.type})</span></div>
    <div class="kv"><span>Owner</span><span>${esc(sys.user(v.ownerId)?.name||'?')}</span></div>
    <div class="kv"><span>Space</span><b>${t.spaceId}</b></div>
    <div class="kv"><span>Entry</span><span>${fmtT(t.entry)}</span></div>
    <div class="kv"><span>Duration</span><span>${fmtDur(t.elapsed(Date.now()))}</span></div>
    <div class="receipt"><div style="font-size:12px;color:var(--mut)">PARKING FEE</div>
      <div class="big">₹${est}</div><div style="font-size:11px;color:var(--mut)">₹${rate}/hr · min 1 hr</div></div>
    <div class="m-actions"><button class="btn ghost" onclick="closeModal()">Cancel</button>
    <button class="btn warn" onclick="confirmExit('${t.id}','later')" title="Record the exit now; the owner pays from the User Dashboard">Exit · User Pays Online</button>
    <button class="btn ok" onclick="confirmExit('${t.id}')">Confirm Exit & Pay</button></div>`);
}
async function confirmExit(txId, paymentMethod){
  let t; try{ t = await sys.checkout(txId, paymentMethod); }catch(e){ alert(e.message); closeModal(); renderAll(); return; }
  openModal(`<div class="stage"><span class="drive-out">${vimg(sys.vehicle(t.vehicleId))}</span></div><h3>✅ Exit Recorded</h3><p class="sub">Space ${t.spaceId} is now available</p>
    <div class="receipt"><div style="font-size:12px;color:var(--mut)">${t.paymentMethod?'AMOUNT PAID':'PAYMENT PENDING — owner can pay from the User Dashboard'}</div>
      <div class="big">₹${t.fee}</div><div style="font-size:12px;color:var(--mut)">${fmtT(t.exit)}</div></div>
    <div class="m-actions"><button class="btn" onclick="closeModal();renderAll()">Done</button></div>`);
  renderAll();
}

/* ---------------- RESERVATIONS (all users) ---------------- */
function renderReserve(){
  const selV = $('resVehicle'); if(!selV) return;
  const prevV = selV.value;
  selV.innerHTML = sys.liveVehicles().map(vehicleOption).join('') || '<option value="">No vehicles registered</option>';
  if(prevV) selV.value = prevV;
  const rv = sys.vehicle(selV.value);
  const av = sys.spaces.filter(s=>s.status==='available' && (!rv || s.vehicleType===rv.type));
  setHTML('resSpace', av.map(s=>`<option value="${s.id}">${s.id} (Zone ${s.zone})</option>`).join('') || '<option value="">None available</option>');
  const rows = sys.transactions.filter(t=>t.status==='reserved' || t.viaReservation).reverse();
  setHTML('resTable', '<tr><th>Ticket</th><th>Vehicle</th><th>Space</th><th>Reserved At</th><th>Status</th><th></th></tr>' +
    (rows.length? rows.map(t=>`<tr><td>${t.id}</td><td>${vehicleLabel(t.vehicleId)}</td><td><b>${t.spaceId}</b></td>
      <td>${fmtT(t.entry)}</td><td>${statusBadge(t.status)}</td>
      <td>${t.status==='reserved'?`<button class="btn sm ok" onclick="parkFromRes('${t.id}')">Park Now</button>
          <button class="btn sm bad" onclick="cancelRes('${t.id}')">Cancel</button>`:''}</td></tr>`).join('')
    : '<tr><td colspan="6" class="empty">No reservations</td></tr>'));
}
async function doReserve(){
  try{
    if(!val('resVehicle')) throw new Error('Please select a valid vehicle');
    if(!val('resSpace')) throw new Error('Please select a parking space');
    const tx = await sys.reserve(val('resVehicle'), val('resSpace'));       // one-reservation-per-user rule enforced inside sys.reserve
    flash($('resMsg'), '✅ Space '+tx.spaceId+' reserved for '+sys.vehicle(tx.vehicleId).plate);
    renderAll();
  }catch(e){ flash($('resMsg'), '⚠️ '+e.message, false); }
}
async function parkFromRes(id){ try{ await sys.startFromReservation(id); renderAll(); }catch(e){ alert(e.message); } }
async function cancelRes(id){ try{ await sys.cancelReservation(id); renderAll(); }catch(e){ alert(e.message); } }

/* ---------------- USERS ---------------- */
function renderUsers(){
  setHTML('userTable', '<tr><th>ID</th><th>Name</th><th>Role</th><th>Email</th><th>Contact</th><th>Vehicles</th><th></th></tr>' +
    (sys.liveUsers().map(u=>{ const vs = sys.vehiclesOf(u.id), inUse = vs.some(v=>sys.openTxFor(v.id));
      return `<tr><td>${u.id}</td><td>${esc(u.name)}</td><td><span class="badge b-acc">${esc(u.role)}</span></td><td>${esc(u.email)}</td><td>${esc(u.contact)}</td><td>${vs.length}</td>
        <td><button class="btn sm bad" onclick="removeUser('${u.id}')" ${inUse?'disabled title="Has an active session or reservation"':''}>Remove</button></td></tr>`; }).join('')
      || '<tr><td colspan="7" class="empty">No users</td></tr>'));
}
async function addUser(){
  try{ await sys.addUser(val('uName'), val('uRole'), val('uContact'), val('uEmail'), val('uPass')); $('uName').value=''; $('uContact').value=''; $('uEmail').value=''; $('uPass').value=''; flash($('userMsg'),'✅ User added.'); renderAll(); }
  catch(e){ flash($('userMsg'), '⚠ '+e.message, false); }
}
async function removeUser(id){
  const u = sys.user(id); if(!u) return;
  if(!confirm('Remove '+u.name+' and their registered vehicles? Past tickets are kept in reports.')) return;
  try{ await sys.removeUser(id); renderAll(); }catch(e){ alert(e.message); }
}

/* ---------------- VEHICLES ---------------- */
function renderVehicles(){
  renderVForm();
  const owner = $('vOwner');
  if(owner){ const prev = owner.value; owner.innerHTML = sys.liveUsers().map(u=>`<option value="${u.id}">${esc(u.name)} (${esc(u.role)})</option>`).join(''); if(prev) owner.value = prev; }
  setHTML('vehTable', '<tr><th>Vehicle</th><th>Plate</th><th>Type</th><th>Owner</th><th>Status</th><th>Photo</th><th></th></tr>' +
    (sys.liveVehicles().map(v=>{ const o = sys.openTxFor(v.id);
      const st = !o ? '<span class="badge b-ok">Outside</span>' : o.status==='active' ? '<span class="badge b-bad">Parked · '+o.spaceId+'</span>' : '<span class="badge b-warn">Reserved · '+o.spaceId+'</span>';
      return `<tr><td><span class="thumb">${vimg(v)}</span></td><td><b>${esc(v.plate)}</b></td><td>${v.type}</td><td>${esc(sys.user(v.ownerId)?.name||'?')}</td><td>${st}</td>
        <td><label class="btn sm ghost" style="cursor:pointer;display:inline-block;margin:0">📷 ${v.photo?'Change':'Add'}<input type="file" accept="image/*" hidden onchange="setPhoto('${v.id}',this)"></label>${v.photo?` <button class="btn sm ghost" onclick="clearPhoto('${v.id}')">✕</button>`:''}</td>
        <td><button class="btn sm bad" onclick="removeVehicle('${v.id}')" ${o?'disabled title="In use"':''}>Remove</button></td></tr>`; }).join('')
      || '<tr><td colspan="7" class="empty">No vehicles</td></tr>'));
}
async function addVehicle(){
  try{
    await sys.registerVehicle({ownerId:val('vOwner'), plate:val('vPlate'), kind:vf.kind, color:vf.color, photo:vf.photo});
    $('vPlate').value=''; vf.photo=null; $('vPhoto').value='';
    flash($('vehMsg'), '✅ Vehicle registered.'); renderAll();
  }catch(e){ flash($('vehMsg'), '⚠ '+e.message, false); }
}
async function removeVehicle(id){
  if(!confirm('Remove this vehicle? Past tickets are kept in reports.')) return;
  try{ await sys.removeVehicle(id); renderAll(); }catch(e){ alert(e.message); }
}
async function setPhoto(id,inp){ readPhoto(inp.files[0], async d=>{ try{ await sys.setVehiclePhoto(id,d); renderAll(); }catch(e){ alert(e.message); } }); }
async function clearPhoto(id){ try{ await sys.setVehiclePhoto(id,null); renderAll(); }catch(e){ alert(e.message); } }

/* ---------------- PARKING SPACES ---------------- */
function renderSpaces(){
  setHTML('spaceTable', '<tr><th>Space</th><th>Zone</th><th>Type</th><th>Status</th><th></th></tr>' +
    sys.spaces.slice().sort((a,b)=>a.id.localeCompare(b.id)).map(s=>`<tr><td><b>${s.id}</b></td><td>${s.zone}</td><td>${typeIcon(s.vehicleType)} ${s.vehicleType}</td>
      <td>${s.status==='maintenance'?'<span class="badge b-mut">Maintenance</span>':statusBadge(s.status==='available'?'completed':s.status==='occupied'?'active':'reserved').replace('Completed','Available').replace('Parked','Occupied')}</td>
      <td>${s.status==='available'||s.status==='maintenance'?`<button class="btn sm ghost" onclick="toggleMaint('${s.id}','${s.status}')">${s.status==='maintenance'?'Restore':'🔧 Maintenance'}</button> <button class="btn sm bad" onclick="delSpace('${s.id}')">Remove</button>`:'<span style="color:var(--mut);font-size:11px">in use</span>'}</td></tr>`).join(''));
}
async function addSpace(){
  try{ const id = await sys.addSpace(val('spZone'), parseInt(val('spNum')), val('spType'));
    flash($('admMsg'), `✅ Space ${id} added.`); renderAll();
  }catch(e){ flash($('admMsg'), '⚠ '+e.message, false); }
}
function syncSpType(){            // an existing zone keeps its type; a new zone lets the admin choose
  const z = $('spZone'), ty = $('spType'); if(!z || !ty) return;
  const t = zoneT(z.value);
  if(t) ty.value = t;
  ty.disabled = !!t;
}
async function toggleMaint(id,st){ try{ await sys.setSpaceStatus(id, st==='maintenance'?'available':'maintenance'); renderAll(); }catch(e){ alert(e.message); } }
async function delSpace(id){
  try{ await sys.removeSpace(id); renderAll(); }catch(e){ alert(e.message); }
}

/* ---------------- REPORTS & REVENUE (aggregated by the server from the payments table) ---------------- */
async function renderReports(){
  const sec = $('view-reports'); if(!sec || !sec.classList.contains('active')) return;   // only fetch while the tab is open
  let s, d, m;
  try{ [s, d, m] = await Promise.all([API.get('/api/reports/summary'), API.get('/api/reports/daily'), API.get('/api/reports/monthly')]); }catch(e){ return; }
  const t = s.today || sys.todayStats();
  setHTML('reportCards', `
    <div class="card c-acc"><div class="lbl">Entries Today</div><div class="val">${t.entries}</div></div>
    <div class="card c-ok"><div class="lbl">Exits Today</div><div class="val">${t.completed}</div></div>
    <div class="card c-pur"><div class="lbl">Revenue Today</div><div class="val">₹${t.revenue}</div></div>
    <div class="card c-pur"><div class="lbl">Total Revenue</div><div class="val">₹${s.totalRevenue}</div><div class="sub">${s.completedSessions} paid sessions</div></div>
    <div class="card c-acc"><div class="lbl">Average Fee</div><div class="val">₹${s.averageFee}</div></div>
    <div class="card c-warn"><div class="lbl">Occupancy Rate</div><div class="val">${t.occupancy}%</div></div>`);
  const revRows = (rows,label) => '<tr><th>'+label+'</th><th>Sessions</th><th>Revenue</th></tr>' +
    (rows.map(r=>`<tr><td><b>${esc(r.key)}</b></td><td>${r.sessions}</td><td>₹${r.revenue}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">No completed sessions yet</td></tr>');
  setHTML('revTypeTable', revRows(s.byType,'Vehicle Type')); setHTML('revZoneTable', revRows(s.byZone,'Zone'));
  const per = (rows,label) => '<tr><th>'+label+'</th><th>Sessions</th><th>Revenue</th></tr>' +
    (rows.map(r=>`<tr><td><b>${esc(r.period)}</b></td><td>${r.sessions}</td><td>₹${r.revenue}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">No payments in this range</td></tr>');
  setHTML('revDailyTable', per(d.rows,'Day (last 30)')); setHTML('revMonthlyTable', per(m.rows,'Month (this year)'));
  const rows = sys.transactions.slice().reverse();
  setHTML('txTable', '<tr><th>Ticket</th><th>Vehicle</th><th>Space</th><th>Entry</th><th>Exit</th><th>Fee</th><th>Status</th></tr>' +
    (rows.length? rows.map(x=>`<tr><td>${x.id}</td><td>${vehicleLabel(x.vehicleId)}</td><td><b>${x.spaceId}</b></td>
      <td>${fmtT(x.entry)}</td><td>${x.exit?fmtT(x.exit):'—'}</td><td>${x.fee?'₹'+x.fee:'—'}</td><td>${statusBadge(x.status)}${x.status==='completed'&&!x.paymentMethod?' <span class="badge b-warn">Unpaid</span>':''}</td></tr>`).join('')
    : '<tr><td colspan="7" class="empty">No data</td></tr>'));
}
function exportCSV(){ location.href = '/api/reports/export.csv'; }    // server-generated CSV (admin cookie required)

/* ---------------- RENDER ALL (only this page's renderers) ---------------- */
const RENDERERS = [syncSpType, renderStats, renderZoneBars, renderRecent, renderMap, renderEntry, renderExit,
                   renderReserve, renderUsers, renderVehicles, renderSpaces, renderAdminPayments, renderReports, renderFleet];
function renderAll(){ if(ADMIN) RENDERERS.forEach(fn=>fn()); }

/* ---------------- INIT ---------------- */
(async function init(){
  ADMIN = await requireRole('admin');      // loads server state; redirects to the login page if not an admin
  if(!ADMIN) return;
  initNav(); startClock(); renderAll();
  watchData(renderAll);                    // poll the server every 15 s (live availability, durations, other admins' changes)
})();
