/* =====================================================================
   user-payments.js — User Dashboard "Payments" (DEMO ONLY)
   All amounts, statuses and records come from the server (MySQL).
   Flow: Pay Now → choose method → confirm → processing → success / failed.
   ===================================================================== */
const PAY_METHODS = [
  {id:'upi',     name:'UPI',               icon:'🏦', hint:'Any UPI app',        demo:['Demo UPI ID','demo.user@upi']},
  {id:'phonepe', name:'PhonePe',           icon:'📱', hint:'UPI via PhonePe',    demo:['Demo account','PhonePe (simulated)']},
  {id:'gpay',    name:'Google Pay',        icon:'📲', hint:'UPI via Google Pay', demo:['Demo account','Google Pay (simulated)']},
  {id:'card',    name:'Credit/Debit Card', icon:'💳', hint:'Visa, RuPay etc.',   demo:['Demo card','XXXX XXXX XXXX 0000']}
];
const Pay = {data:null, seq:0, flow:null, token:0, busy:false};
const PROCESSING_MS = 1600;

/* the payment window cannot be dismissed while a payment is being processed */
const baseCloseModal = closeModal;
closeModal = function(){ if(Pay.busy) return; Pay.token++; baseCloseModal(); };

/* ---------------- PAYMENT SECTION ---------------- */
async function renderPayments(){
  const seq = ++Pay.seq;
  let d;
  try{ d = await API.get('/api/payments/my'); }
  catch(e){
    if(seq!==Pay.seq) return;
    setHTML('payError', `<div class="msg show err">⚠ Could not load payments: ${esc(e.message)} <button class="btn sm ghost" onclick="renderPayments()">Retry</button></div>`);
    return;
  }
  if(seq!==Pay.seq) return;                       // a newer request has been sent meanwhile
  Pay.data = d; setHTML('payError','');
  drawPayBanner(); drawPaySummary(); drawDues(); drawPayHistory();
}
function drawPayBanner(){
  const dues = Pay.data.dues, total = dues.reduce((s,x)=>s+x.amount,0);
  setHTML('payBanner', !dues.length ? '' : `<div class="pay-banner"><div><b>Parking fee: ${money(total)}</b>
      <span>${dues.length} unpaid parking session${dues.length>1?'s':''} · demo payment, no real money</span></div>
    <button class="btn ok pay-now" onclick="${dues.length===1?`payStart('${dues[0].sessionId}')`:`switchView('payments')`}">💳 Pay Now</button></div>`);
}
function drawPaySummary(){
  const d = Pay.data, due = d.dues.reduce((s,x)=>s+x.amount,0);
  setHTML('payCards', `
    <div class="card c-warn"><div class="lbl">Current Parking Fee</div><div class="val">${money(due)}</div><div class="sub">${d.dues.length} unpaid session(s)</div></div>
    <div class="card c-ok"><div class="lbl">Successful Payments</div><div class="val">${d.totals.successfulCount}</div><div class="sub">all time</div></div>
    <div class="card c-pur"><div class="lbl">Total Paid</div><div class="val">${money(d.totals.revenue)}</div><div class="sub">demo + counter</div></div>
    <div class="card c-bad"><div class="lbl">Failed Attempts</div><div class="val">${d.totals.failedCount}</div><div class="sub">no money involved</div></div>`);
}
function drawDues(){
  const dues = Pay.data.dues;
  setHTML('payDues', dues.length ? dues.map(x=>`
    <div class="due">
      <div class="due-head"><div><b>${esc(x.plate)}</b> <span class="badge b-mut">${esc(x.vehicleType)}</span></div>${payBadge(x.status)}</div>
      <div class="kv"><span>Ticket · Space</span><span>${x.sessionId} · ${esc(x.spaceId)}</span></div>
      <div class="kv"><span>Session</span><span>${x.parked?'<span class="badge b-bad">Parked now</span>':'<span class="badge b-mut">Exited</span>'}</span></div>
      <div class="kv"><span>Entry</span><span>${fmtFull(x.entry)}</span></div>
      <div class="kv"><span>Exit</span><span>${x.parked?'Still parked':fmtFull(x.exit)}</span></div>
      <div class="kv"><span>Duration</span><span>${fmtMins(x.minutes)}</span></div>
      <div class="kv"><span>Rate</span><span>${money(x.hourlyRate)}/hour · billed per started hour</span></div>
      <div class="due-amt"><span>${x.parked?'Fee so far':'Amount due'}</span><b>${money(x.amount)}</b></div>
      ${x.failureReason?`<div class="msg show err">Last attempt failed: ${esc(x.failureReason)}</div>`:''}
      <button class="btn ok block pay-now" onclick="payStart('${x.sessionId}')">💳 Pay Now</button>
      ${x.parked?'<div class="due-note">Paying now also checks your vehicle out and frees the bay.</div>':''}
    </div>`).join('')
    : '<div class="empty">✅ Nothing to pay right now. A fee appears here when your vehicle is parked, or after an exit that is not yet paid.</div>');
}
function drawPayHistory(){
  const rows = Pay.data.history;
  setHTML('payHistory', '<tr><th>Date &amp; time</th><th>Transaction ID</th><th>Ticket</th><th>Vehicle</th><th>Method</th><th>Amount</th><th>Status</th><th>Receipt</th></tr>' +
    (rows.length? rows.map(r=>`<tr>
      <td data-label="Date">${fmtFull(r.time)}</td><td data-label="Transaction ID"><span class="mono">${r.transactionId?esc(r.transactionId):'—'}</span></td>
      <td data-label="Ticket">${r.sessionId}</td><td data-label="Vehicle">${esc(r.plate)}</td><td data-label="Method">${esc(r.methodLabel)}</td>
      <td data-label="Amount"><b>${money(r.amount)}</b></td><td data-label="Status"><span>${payBadge(r.status)}${r.failureReason?`<small class="why">${esc(r.failureReason)}</small>`:''}</span></td>
      <td data-label="Receipt">${r.status==='successful'?`<button class="btn sm ghost" onclick="openPaymentReceipt('${r.transactionId}')">🧾 View</button>`:'—'}</td></tr>`).join('')
    : '<tr><td colspan="8" class="empty">No payments yet</td></tr>'));
}

/* ---------------- PAYMENT FLOW ---------------- */
const closeBtn = '<button class="btn ghost" onclick="closeModal()">Close</button>';
const payShell = (title, body) => demoStrip() + `<h3>${title}</h3>` + body;

/* step 1 — choose a method */
function payStart(sessionId){
  const x = Pay.data && Pay.data.dues.find(d=>d.sessionId===sessionId);
  if(!x){ switchView('payments'); return; }
  Pay.token++; Pay.flow = {sessionId};
  openModal(payShell('Choose a payment method', `
    <p class="sub">${esc(x.plate)} · ticket ${x.sessionId} · space ${esc(x.spaceId)} · ${fmtMins(x.minutes)}</p>
    <div class="receipt"><div class="cap">${x.parked?'FEE SO FAR':'AMOUNT DUE'}</div><div class="big">${money(x.amount)}</div></div>
    <div class="methods">${PAY_METHODS.map(m=>`<button class="method" onclick="payChoose('${m.id}')"><span class="m-ico">${m.icon}</span><b>${m.name}</b><small>${m.hint}</small></button>`).join('')}</div>
    <div id="payStepMsg"></div>
    <div class="m-actions"><button class="btn ghost" onclick="closeModal()">Cancel</button></div>`));
}
/* step 2 — the server creates the pending transaction (and calculates the amount) */
async function payChoose(method, note){
  if(!Pay.flow) return;
  const token = ++Pay.token;
  document.querySelectorAll('.method').forEach(b=>b.disabled=true);
  setHTML('payStepMsg', spinner('Preparing your demo transaction…'));
  try{
    const d = await API.post('/api/payments/initiate', {sessionId: Pay.flow.sessionId, method});
    if(token!==Pay.token) return;                  // window was closed meanwhile
    Pay.flow = {sessionId: Pay.flow.sessionId, method, payment: d.payment, endsSession: d.endsSession};
    payConfirmScreen(note);
    renderPayments();
  }catch(e){
    if(token!==Pay.token) return;
    openModal(payShell('Payment not started', `<div class="msg show err">⚠ ${esc(e.message)}</div><div class="m-actions">${closeBtn}</div>`));
    renderPayments();
  }
}
/* step 3 — confirmation screen */
function payConfirmScreen(note){
  const p = Pay.flow.payment, m = PAY_METHODS.find(x=>x.id===Pay.flow.method);
  openModal(payShell('Confirm demo payment', `
    ${note?`<div class="info warn">${esc(note)}</div>`:''}
    <div class="receipt"><div class="cap">AMOUNT</div><div class="big">${money(p.amount)}</div></div>
    <div class="kv"><span>Payment method</span><b>${m.icon} ${m.name}</b></div>
    <div class="kv"><span>${m.demo[0]}</span><span>${m.demo[1]}</span></div>
    <div class="kv"><span>Demo transaction ID</span><span class="mono">${esc(p.transactionId)}</span></div>
    <div class="kv"><span>Vehicle · Ticket</span><span>${esc(p.plate)} · ${p.sessionId}</span></div>
    <div class="info">Nothing to type. Never enter a real card number, UPI PIN or OTP — this demo does not need them.</div>
    ${Pay.flow.endsSession?`<div class="info warn">Confirming also checks out ${esc(p.plate)} and frees space ${esc(p.spaceId)}.</div>`:''}
    <label class="check"><input type="checkbox" id="payFail"> Simulate a failed payment (for testing)</label>
    <div class="m-actions"><button class="btn ghost" onclick="payStart('${p.sessionId}')">← Back</button>
      <button class="btn ok" onclick="payConfirm()">Confirm Demo Payment</button></div>`));
}
/* step 4 — simulated processing, then the result */
async function payConfirm(){
  if(Pay.busy || !Pay.flow || !Pay.flow.payment) return;
  const p = Pay.flow.payment, fail = !!($('payFail') && $('payFail').checked);
  Pay.busy = true;
  openModal(payShell('Processing payment', `<div class="processing"><span class="spin big" aria-hidden="true"></span><b>Processing ${money(p.amount)}…</b><span>Please wait, do not close this window</span></div>`));
  const wait = new Promise(res=>setTimeout(res, PROCESSING_MS));
  let result = null, error = null;
  try{ result = await API.post('/api/payments/'+encodeURIComponent(p.transactionId)+'/confirm', {amount: p.amount, simulateFailure: fail}); }
  catch(e){ error = e; }
  await wait;
  Pay.busy = false;
  if(error && error.code==='FEE_CHANGED'){        // a new billing hour started: show the new amount first
    payStart(p.sessionId); await payChoose(Pay.flow.method || p.method, error.message); return;
  }
  if(error) payErrorScreen(p, error);
  else if(result.payment.status==='successful') paySuccessScreen(result.payment);
  else payFailedScreen(result.payment);
  try{ await sys.refresh(); }catch(e){}
  renderAll();
}
function paySuccessScreen(p){
  openModal(payShell('', `<div class="result ok"><span class="tick">✓</span><h3>Payment Successful</h3><div class="big">${money(p.amount)}</div></div>
    <div class="kv"><span>Transaction ID</span><span class="mono">${esc(p.transactionId)}</span></div>
    <div class="kv"><span>Receipt No.</span><span>${esc(p.receiptNo)}</span></div>
    <div class="kv"><span>Method</span><span>${esc(p.methodLabel)}</span></div>
    <div class="kv"><span>Paid on</span><span>${fmtFull(p.time)}</span></div>
    <div class="kv"><span>Vehicle · Space</span><span>${esc(p.plate)} · ${esc(p.spaceId)}</span></div>
    <div class="m-actions"><button class="btn ghost" onclick="closeModal()">Done</button><button class="btn" onclick="openPaymentReceipt('${p.transactionId}')">🧾 View Receipt</button></div>`));
}
function payFailedScreen(p){
  openModal(payShell('', `<div class="result bad"><span class="tick">✕</span><h3>Payment Failed</h3><div class="big">${money(p.amount)}</div></div>
    <p class="sub" style="text-align:center">${esc(p.failureReason||'The demo payment was not completed.')}</p>
    <div class="kv"><span>Transaction ID</span><span class="mono">${esc(p.transactionId)}</span></div>
    <div class="m-actions">${closeBtn}<button class="btn ok" onclick="payRetry('${p.sessionId}')">Try Again</button></div>`));
}
async function payRetry(sessionId){ await renderPayments(); payStart(sessionId); }
function payErrorScreen(p, e){
  const unsure = !e.status || e.status>=500;       // no clear answer from the server
  openModal(payShell(unsure?'Result not confirmed':'Payment Failed', `<div class="msg show err">⚠ ${esc(e.message)}</div>
    ${unsure?'<div class="info">Check <b>Payment History</b> before trying again. A session can never be paid twice.</div>':''}
    <div class="m-actions">${closeBtn}<button class="btn" onclick="closeModal();switchView('payments')">View Payment History</button></div>`));
}
