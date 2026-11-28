/* =====================================================================
   admin-payments.js — Admin Dashboard "Payments" (DEMO ONLY)
   Every transaction of every user, with filters, totals and receipts.
   The server allows these calls for administrators only.
   ===================================================================== */
const AdmPay = {seq:0};

function admPayFilters(){
  const q = new URLSearchParams();
  [['from','fFrom'],['to','fTo'],['userId','fUser'],['status','fStatus']].forEach(([k,id])=>{ if(val(id)) q.set(k, val(id)); });
  return q.toString();
}
function admPayUsers(){
  const sel = $('fUser'); if(!sel) return;
  const prev = sel.value;
  const html = '<option value="">All users</option>' + sys.users.map(u=>`<option value="${u.id}">${esc(u.name)} — ${esc(u.email)}${u.removed?' (removed)':''}</option>`).join('');
  if(sel.dataset.html !== html){ sel.innerHTML = html; sel.dataset.html = html; sel.value = prev; }   // do not rebuild while unchanged
}
async function renderAdminPayments(){
  const sec = $('view-payments'); if(!sec || !sec.classList.contains('active')) return;   // only fetch while the tab is open
  admPayUsers();
  const seq = ++AdmPay.seq, qs = admPayFilters();
  let d;
  try{ d = await API.get('/api/payments'+(qs?'?'+qs:'')); }
  catch(e){
    if(seq!==AdmPay.seq) return;
    setHTML('admPayError', `<div class="msg show err">⚠ ${esc(e.message)}</div>`);
    setHTML('admPayCards',''); setHTML('admPayTable',''); setHTML('admPayCount',''); return;
  }
  if(seq!==AdmPay.seq) return;
  setHTML('admPayError','');
  const t = d.totals, all = d.overall, scope = qs ? 'matching filters' : 'all time';
  setHTML('admPayCards', `
    <div class="card c-ok"><div class="lbl">Successful Payments</div><div class="val">${t.successfulCount}</div><div class="sub">${scope}${qs?` · ${all.successfulCount} all time`:''}</div></div>
    <div class="card c-pur"><div class="lbl">Total Demo Revenue</div><div class="val">${money(t.revenue)}</div><div class="sub">${money(t.onlineRevenue)} online · ${money(t.counterRevenue)} counter${qs?`<br>${money(all.revenue)} all time`:''}</div></div>
    <div class="card c-warn"><div class="lbl">Pending</div><div class="val">${t.pendingCount}</div><div class="sub">${scope}</div></div>
    <div class="card c-bad"><div class="lbl">Failed</div><div class="val">${t.failedCount}</div><div class="sub">${scope}</div></div>`);
  const rows = d.transactions, total = t.successfulCount + t.pendingCount + t.failedCount;
  setHTML('admPayCount', rows.length ? `Showing ${rows.length}${total>rows.length?' of '+total+' (narrow the filters to see older ones)':''} record(s)` : '');
  setHTML('admPayTable', '<tr><th>Date &amp; time</th><th>Transaction ID</th><th>User</th><th>Vehicle</th><th>Method</th><th>Amount</th><th>Status</th><th>Action</th></tr>' +
    (rows.length? rows.map(r=>{
      let action = '—';
      if(r.status==='successful') action = `<button class="btn sm ghost" onclick="openPaymentReceipt('${r.transactionId}')">🧾 Receipt</button>`;
      else if(r.status==='pending' && r.exit) action = `<button class="btn sm ok" onclick="admCollect('${r.sessionId}',${r.amount})">Collect cash</button>`;
      return `<tr><td data-label="Date">${fmtFull(r.time)}</td>
        <td data-label="Transaction ID"><span><span class="mono">${r.transactionId?esc(r.transactionId):'—'}</span><small class="why">Ticket ${r.sessionId}</small></span></td>
        <td data-label="User"><span><b>${esc(r.user.name)}</b><small class="why">${esc(r.user.email)}</small></span></td>
        <td data-label="Vehicle">${esc(r.plate)}</td><td data-label="Method">${esc(r.methodLabel)}</td><td data-label="Amount"><b>${money(r.amount)}</b></td>
        <td data-label="Status"><span>${payBadge(r.status)}${r.failureReason?`<small class="why">${esc(r.failureReason)}</small>`:r.source==='due'?'<small class="why">Exited, not yet paid</small>':''}</span></td>
        <td data-label="Action">${action}</td></tr>`; }).join('')
    : `<tr><td colspan="8" class="empty">No transactions ${qs?'match these filters':'yet'}</td></tr>`));
}
function admPayApply(){ setHTML('admPayTable', `<tr><td>${spinner('Loading transactions…')}</td></tr>`); renderAdminPayments(); }
function admPayReset(){ ['fFrom','fTo','fUser','fStatus'].forEach(id=>{ if($(id)) $(id).value=''; }); admPayApply(); }
async function admCollect(sessionId, amount){
  if(!confirm('Record '+money(amount)+' received in cash for ticket '+sessionId+'? (demo record)')) return;
  try{ await API.post('/api/payments/collect', {sessionId}); await sys.refresh(); }catch(e){ alert(e.message); }
  renderAll();
}
