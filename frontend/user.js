/* =====================================================================
   user.js — User Dashboard
   Everything here is scoped to the signed-in user (ME). The server only returns this user's
   records and rejects any attempt to touch another user's vehicles or reservations.
   ===================================================================== */

let ME = null;                             // set in init() once the server confirms a user session
const PAGE_TITLES = {dashboard:'My Dashboard — Live Availability', map:'Campus Parking Map', reserve:'Reserve Parking',
  reservations:'My Reservations', vehicles:'My Vehicles', payments:'Payments (Demo)', history:'My Parking History'};

const myVehicles = () => sys.vehiclesOf(ME.userId);
const myTx = () => sys.txOfUser(ME.userId);
const isReservation = t => t.status==='reserved' || t.viaReservation;
const feeEstimate = t => { const v=sys.vehicle(t.vehicleId); return Math.max(1, Math.ceil(t.elapsed(Date.now())/3600000)) * (RATES[v.type]||20); };

/* ---------------- RENDERERS (each is safe if its element is absent) ---------------- */
function renderChrome(){
  const u = sys.user(ME.userId);
  setHTML('whoBox', `<b>${esc(u.name)}</b>${esc(u.role)} · ${esc(u.contact)}`);
}
function renderStats(){
  const c = sys.counts(), res = sys.reservationsOf(ME.userId), act = sys.activeOf(ME.userId);
  setHTML('statCards', `
    <div class="card c-ok"><div class="lbl">Available Spaces</div><div class="val">${c.available}</div><div class="sub">of ${sys.spaces.length} total</div></div>
    <div class="card c-acc"><div class="lbl">🚗 Four-Wheeler Free</div><div class="val">${sys.freeFor('Four-Wheeler')}</div><div class="sub">spaces</div></div>
    <div class="card c-acc"><div class="lbl">🏍️ Two-Wheeler Free</div><div class="val">${sys.freeFor('Two-Wheeler')}</div><div class="sub">spaces</div></div>
    <div class="card c-warn"><div class="lbl">My Reservation</div><div class="val">${res.length?res[0].spaceId:'—'}</div><div class="sub">${res.length?'active':'none'}</div></div>
    <div class="card c-bad"><div class="lbl">Currently Parked</div><div class="val">${act.length}</div><div class="sub">my vehicle(s)</div></div>
    <div class="card c-pur"><div class="lbl">My Vehicles</div><div class="val">${myVehicles().length}</div><div class="sub">registered</div></div>`);
}
function renderAvailability(){
  const zones = [...new Set(sys.spaces.map(s=>s.zone))].sort();
  setHTML('zoneTable', '<tr><th>Zone</th><th>Type</th><th>Available spaces</th><th>Reserved</th><th>Occupied</th><th>Total</th></tr>' +
    zones.map(z=>{ const zs = sys.spaces.filter(s=>s.zone===z).sort((a,b)=>a.number-b.number);
      const free = zs.filter(s=>s.status==='available');
      return `<tr><td><b>${z}</b></td><td>${typeIcon(zoneT(z))} ${zoneT(z)}</td>
        <td>${free.length? '<div class="chips">'+free.map(s=>`<span class="badge b-ok">${s.id}</span>`).join('')+'</div>' : '<span class="badge b-bad">Full</span>'}</td>
        <td>${zs.filter(s=>s.status==='reserved').length}</td><td>${zs.filter(s=>s.status==='occupied').length}</td><td>${zs.length}</td></tr>`; }).join(''));
}
function renderFleet(){
  const mine = myVehicles();
  setHTML('fleet', mine.length ? mine.map(v=>{
    const t = sys.openTxFor(v.id);
    const badge = !t ? '<span class="badge b-ok">Outside — tap to reserve</span>'
      : t.status==='active' ? '<span class="badge b-bad">Bay '+t.spaceId+' · '+fmtDur(t.elapsed(Date.now()))+'</span>'
      : '<span class="badge b-warn">Reserved · Bay '+t.spaceId+'</span>';
    return `<div class="fcard" onclick="${t?`switchView('reservations')`:`goReserve('${v.id}')`}">${vimg(v)}<div><b>${esc(v.plate)}</b></div><div style="font-size:11px;color:var(--mut)">${KINDS[v.kind].name}</div><div style="margin-top:6px">${badge}</div></div>`; }).join('')
    : '<div class="empty" style="grid-column:1/-1">You have no registered vehicles yet — add one under <b>My Vehicles</b>.</div>');
}
function goReserve(vehicleId){ switchView('reserve'); const s=$('resVehicle'); if(s){ s.value=vehicleId; renderReserve(); } }
function renderRecent(){
  const rows = myTx().slice(-6).reverse();
  setHTML('recentTx', '<tr><th>ID</th><th>Vehicle</th><th>Space</th><th>Status</th></tr>' +
    (rows.length? rows.map(t=>`<tr><td>${t.id}</td><td>${vehicleLabel(t.vehicleId,false)}</td><td><b>${t.spaceId}</b></td><td>${statusBadge(t.status)}</td></tr>`).join('')
      : '<tr><td colspan="4" class="empty">No activity yet</td></tr>'));
}

/* ---- map ---- */
function renderMap(){ renderMapZones({viewerId: ME.userId}); }
function slotAction(id){
  const sp = sys.space(id); if(!sp) return;
  const cur = sys.transactions.find(t=>t.spaceId===id && (t.status==='active'||t.status==='reserved'));
  const v = cur && sys.vehicle(cur.vehicleId);
  const mine = !!(v && v.ownerId===ME.userId);                 // other people's details are never shown
  let body = `<div class="kv"><span>Space</span><b>${sp.id}</b></div><div class="kv"><span>Status</span><b>${sp.status.toUpperCase()}</b></div>`;
  if(mine) body += `<div class="kv"><span>My vehicle</span><span>${vehicleLabel(cur.vehicleId,false)}</span></div>
                    <div class="kv"><span>${cur.status==='reserved'?'Reserved at':'Since'}</span><span>${fmtT(cur.entry)}</span></div>`;
  let actions = '<button class="btn ghost" onclick="closeModal()">Close</button>', note = '';
  if(sp.status==='available'){
    const eligible = myVehicles().find(x=>x.type===sp.vehicleType && !sys.openTxFor(x.id));
    if(sys.reservationsOf(ME.userId).length) note = 'You already have an active reservation. Cancel it to reserve another space.';
    else if(!eligible) note = 'You have no free '+sp.vehicleType+' registered, so you cannot reserve this bay.';
    else actions = `<button class="btn warn" onclick="quickReserve('${id}')">Reserve this space</button>` + actions;
  } else if(mine && cur.status==='reserved'){
    actions = `<button class="btn bad" onclick="closeModal();cancelRes('${cur.id}')">Cancel reservation</button>` + actions;
  }
  openModal(`${mine?'<div class="stage">'+vimg(v)+'</div>':''}<h3>Space ${sp.id}</h3><p class="sub">Zone ${sp.zone} (${sp.vehicleType}) · Slot ${sp.number}</p>${body}${note?`<div class="info warn">${note}</div>`:''}<div class="m-actions">${actions}</div>`);
}
function quickReserve(id){
  closeModal(); switchView('reserve');
  const sp = sys.space(id), mv = myVehicles().find(x=>x.type===sp.vehicleType && !sys.openTxFor(x.id));
  if(mv){ $('resVehicle').value = mv.id; renderReserve(); $('resSpace').value = id; }
}

/* ---- reserve ---- */
function renderReserve(){
  const selV = $('resVehicle'); if(!selV) return;
  const prev = selV.value, mine = myVehicles();
  selV.innerHTML = mine.length ? mine.map(v=>{ const o = sys.openTxFor(v.id);
      return `<option value="${v.id}" ${o?'disabled':''}>${esc(v.plate)} (${v.type})${o?' — '+(o.status==='active'?'parked':'reserved'):''}</option>`; }).join('')
    : '<option value="">No vehicles registered</option>';
  if(prev && mine.some(v=>v.id===prev && !sys.openTxFor(v.id))) selV.value = prev;
  const rv = sys.vehicle(selV.value);
  const av = sys.spaces.filter(s=>s.status==='available' && (!rv || s.vehicleType===rv.type)).sort((a,b)=>a.zone.localeCompare(b.zone)||a.number-b.number);
  setHTML('resSpace', av.map(s=>`<option value="${s.id}">${s.id} (Zone ${s.zone})</option>`).join('') || '<option value="">None available</option>');
  const existing = sys.reservationsOf(ME.userId);
  const btn = $('resBtn'), info = $('resInfo'); let why = '';
  if(!mine.length) why = 'Register a vehicle first (My Vehicles) before reserving a space.';
  else if(existing.length) why = 'You already have an active reservation (space '+existing[0].spaceId+'). Cancel it to reserve another space.';
  else if(!mine.some(v=>!sys.openTxFor(v.id))) why = 'All of your vehicles are already parked or reserved.';
  if(btn) btn.disabled = !!why;
  if(info){ info.style.display = why ? 'block' : 'none'; info.className = 'info warn'; info.textContent = why; }
}
async function doReserve(){
  try{
    if(!val('resVehicle')) throw new Error('Please select a vehicle');
    if(!val('resSpace')) throw new Error('Please select a parking space');
    const tx = await sys.reserve(val('resVehicle'), val('resSpace'), ME.userId);
    flash($('resMsg'), '✅ Space '+tx.spaceId+' reserved for '+sys.vehicle(tx.vehicleId).plate);
    renderAll();
  }catch(e){ flash($('resMsg'), '⚠️ '+e.message, false); }
}

/* ---- my reservations ---- */
function renderMyReservations(){
  const rows = myTx().filter(isReservation).reverse();
  setHTML('resTable', '<tr><th>Ticket</th><th>Vehicle</th><th>Space</th><th>Reserved At</th><th>Status</th><th></th></tr>' +
    (rows.length? rows.map(t=>`<tr><td>${t.id}</td><td>${vehicleLabel(t.vehicleId,false)}</td><td><b>${t.spaceId}</b></td><td>${fmtT(t.entry)}</td><td>${statusBadge(t.status)}</td>
      <td>${t.status==='reserved'?`<button class="btn sm bad" onclick="cancelRes('${t.id}')">Cancel</button>`:''}</td></tr>`).join('')
      : '<tr><td colspan="6" class="empty">You have no reservations</td></tr>'));
  const act = sys.activeOf(ME.userId);
  setHTML('activeTable', '<tr><th>Ticket</th><th>Vehicle</th><th>Space</th><th>Entry Time</th><th>Duration</th><th>Fee so far</th></tr>' +
    (act.length? act.map(t=>`<tr><td>${t.id}</td><td>${vehicleLabel(t.vehicleId,false)}</td><td><b>${t.spaceId}</b></td><td>${fmtT(t.entry)}</td><td>${fmtDur(t.elapsed(Date.now()))}</td><td>₹${feeEstimate(t)}</td></tr>`).join('')
      : '<tr><td colspan="6" class="empty">None of your vehicles is parked right now</td></tr>'));
}
async function cancelRes(txId){
  if(!confirm('Cancel this reservation? The space will be released.')) return;
  try{ await sys.cancelReservation(txId, ME.userId); renderAll(); }catch(e){ alert(e.message); }
}

/* ---- history ---- */
function renderHistory(){
  const all = myTx(), done = all.filter(t=>t.status==='completed');
  setHTML('historyCards', `
    <div class="card c-ok"><div class="lbl">Completed Sessions</div><div class="val">${done.length}</div></div>
    <div class="card c-pur"><div class="lbl">Total Paid</div><div class="val">₹${done.filter(t=>t.paymentMethod).reduce((s,t)=>s+t.fee,0)}</div></div>
    <div class="card c-warn"><div class="lbl">Cancelled Reservations</div><div class="val">${all.filter(t=>t.status==='cancelled').length}</div></div>
    <div class="card c-bad"><div class="lbl">Active Now</div><div class="val">${all.filter(t=>t.status==='active').length}</div></div>`);
  const rows = all.slice().reverse();
  setHTML('historyTable', '<tr><th>Ticket</th><th>Vehicle</th><th>Space</th><th>Entry / Reserved</th><th>Exit</th><th>Duration</th><th>Fee</th><th>Status</th></tr>' +
    (rows.length? rows.map(t=>`<tr><td>${t.id}</td><td>${vehicleLabel(t.vehicleId,false)}</td><td><b>${t.spaceId}</b></td><td>${fmtT(t.entry)}</td>
      <td>${t.exit?fmtT(t.exit):'—'}</td><td>${t.status==='completed'?fmtDur(t.exit-t.entry):t.status==='active'?fmtDur(t.elapsed(Date.now())):'—'}</td>
      <td>${t.fee?'₹'+t.fee:'—'}</td><td>${statusBadge(t.status)}${t.status==='completed'&&!t.paymentMethod?` <button class="btn sm warn" onclick="switchView('payments')">Payment due</button>`:''}</td></tr>`).join('')
      : '<tr><td colspan="8" class="empty">No parking history yet</td></tr>'));
}

/* ---- my vehicles ---- */
function renderVehicles(){
  renderVForm();
  const mine = myVehicles();
  setHTML('vehTable', '<tr><th>Vehicle</th><th>Plate</th><th>Type</th><th>Status</th><th>Photo</th><th></th></tr>' +
    (mine.length? mine.map(v=>{ const o = sys.openTxFor(v.id);
      const st = !o ? '<span class="badge b-ok">Outside</span>' : o.status==='active' ? '<span class="badge b-bad">Parked · '+o.spaceId+'</span>' : '<span class="badge b-warn">Reserved · '+o.spaceId+'</span>';
      return `<tr><td><span class="thumb">${vimg(v)}</span></td><td><b>${esc(v.plate)}</b></td><td>${v.type}</td><td>${st}</td>
        <td><label class="btn sm ghost" style="cursor:pointer;display:inline-block;margin:0">📷 ${v.photo?'Change':'Add'}<input type="file" accept="image/*" hidden onchange="setPhoto('${v.id}',this)"></label>${v.photo?` <button class="btn sm ghost" onclick="clearPhoto('${v.id}')">✕</button>`:''}</td>
        <td><button class="btn sm bad" onclick="removeVehicle('${v.id}')" ${o?'disabled title="In use"':''}>Remove</button></td></tr>`; }).join('')
      : '<tr><td colspan="6" class="empty">No vehicles registered yet</td></tr>'));
}
async function addVehicle(){
  try{
    await sys.registerVehicle({ownerId:ME.userId, plate:val('vPlate'), kind:vf.kind, color:vf.color, photo:vf.photo}, ME.userId);
    $('vPlate').value=''; vf.photo=null; $('vPhoto').value='';
    flash($('vehMsg'), '✅ Vehicle registered.'); renderAll();
  }catch(e){ flash($('vehMsg'), '⚠ '+e.message, false); }
}
async function removeVehicle(id){
  if(!confirm('Remove this vehicle from your account? Its past parking history is kept.')) return;
  try{ await sys.removeVehicle(id, ME.userId); renderAll(); }catch(e){ alert(e.message); }
}
async function setPhoto(id,inp){ readPhoto(inp.files[0], async d=>{ try{ await sys.setVehiclePhoto(id,d,ME.userId); renderAll(); }catch(e){ alert(e.message); } }); }
async function clearPhoto(id){ try{ await sys.setVehiclePhoto(id,null,ME.userId); renderAll(); }catch(e){ alert(e.message); } }

/* ---------------- RENDER ALL (only this page's renderers) ---------------- */
const RENDERERS = [renderChrome, renderStats, renderZoneBars, renderAvailability, renderFleet, renderRecent, renderMap,
                   renderReserve, renderMyReservations, renderHistory, renderVehicles, renderPayments];
function renderAll(){ if(ME) RENDERERS.forEach(fn=>fn()); }

/* ---------------- INIT ---------------- */
(async function init(){
  ME = await requireRole('user');          // loads this user's data from the server; redirects to login if not signed in
  if(!ME) return;
  initNav(); startClock(); renderAll();
  watchData(()=>{
    const me = sys.user(ME.userId);
    if(!me || me.removed){ location.replace('index.html'); return; }   // account removed by an admin
    renderAll();
  });
})();
