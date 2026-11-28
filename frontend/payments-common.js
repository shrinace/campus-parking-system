/* =====================================================================
   payments-common.js — DEMO payments: labels and receipts (user + admin)
   DEMO PAYMENT – NO REAL MONEY TRANSFERRED. No card number, UPI PIN or
   password is ever asked for, sent or stored.
   ===================================================================== */
const DEMO_NOTICE = 'DEMO PAYMENT – NO REAL MONEY TRANSFERRED';
const demoStrip = () => `<div class="demo-strip" role="note">⚠ ${DEMO_NOTICE}</div>`;
const money = n => '₹' + Number(n).toLocaleString('en-IN', {maximumFractionDigits:2});
const fmtFull = ts => ts ? new Date(ts).toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}) : '—';
const fmtMins = m => m==null ? '—' : m<60 ? m+' min' : Math.floor(m/60)+' hr '+(m%60)+' min';
function payBadge(status){
  const m = {pending:['b-warn','Pending'], successful:['b-ok','Successful'], failed:['b-bad','Failed'], refunded:['b-mut','Refunded']}[status] || ['b-mut',status];
  return `<span class="badge ${m[0]}">${esc(m[1])}</span>`;
}
const spinner = text => `<div class="loading"><span class="spin" aria-hidden="true"></span> ${esc(text)}</div>`;

/* ---------------- RECEIPT ---------------- */
let currentReceipt = null;
function receiptRows(r){
  return [['Receipt No.', r.receiptNo], ['Transaction ID', r.transactionId], ['Paid on', fmtFull(r.time)], ['Payment method', r.methodLabel],
    ['Name', r.user.name], ['Email', r.user.email], ['Vehicle', r.plate+' ('+r.vehicleType+')'], ['Parking ticket', r.sessionId],
    ['Space', r.spaceId], ['Entry', fmtFull(r.entry)], ['Exit', fmtFull(r.exit)], ['Duration', fmtMins(r.minutes)], ['Status', 'Successful']];
}
function receiptHTML(r){
  return `<div class="rc">
    <div class="rc-head"><b>Smart Campus Parking</b><span>Parking Payment Receipt</span></div>
    <div class="rc-demo">${DEMO_NOTICE}</div>
    <table class="rc-table">${receiptRows(r).map(([k,v])=>`<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
    <div class="rc-total"><span>Amount paid (demo)</span><b>${money(r.amount)}</b></div>
    <p class="rc-foot">Computer-generated receipt for a college project demonstration. It is not proof of any real payment.</p>
  </div>`;
}
async function openPaymentReceipt(txnId){
  openModal(demoStrip()+spinner('Loading receipt…'));
  try{
    const d = await API.get('/api/payments/'+encodeURIComponent(txnId)+'/receipt');
    currentReceipt = d.receipt;
    openModal(`${receiptHTML(d.receipt)}<div class="m-actions"><button class="btn ghost" onclick="closeModal()">Close</button>
      <button class="btn ghost" onclick="downloadReceipt()">⬇ Download</button><button class="btn" onclick="printReceipt()">🖨 Print / Save PDF</button></div>`);
  }catch(e){
    openModal(`${demoStrip()}<div class="msg show err">⚠ ${esc(e.message)}</div><div class="m-actions"><button class="btn ghost" onclick="closeModal()">Close</button></div>`);
  }
}
/* Prints only the receipt (see the @media print rules in payments.css). */
function printReceipt(){
  if(!currentReceipt) return;
  let area = $('printArea');
  if(!area){ area = document.createElement('div'); area.id = 'printArea'; document.body.appendChild(area); }
  area.innerHTML = receiptHTML(currentReceipt);
  document.body.classList.add('print-receipt');
  window.addEventListener('afterprint', ()=>{ document.body.classList.remove('print-receipt'); area.innerHTML=''; }, {once:true});
  window.print();
}
/* Saves a self-contained .html file that opens in any browser (and can be printed from there). */
function downloadReceipt(){
  const r = currentReceipt; if(!r) return;
  const css = 'body{font-family:Segoe UI,Arial,sans-serif;background:#fff;color:#111;margin:24px}.rc{max-width:480px;margin:auto;border:1px solid #999;border-radius:8px;padding:22px}'+
    '.rc-head b{display:block;font-size:20px}.rc-head span{color:#555;font-size:13px}.rc-demo{margin:14px 0;border:2px dashed #b45309;color:#92400e;font-weight:700;text-align:center;padding:8px;font-size:13px}'+
    'table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:6px 0;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}td{text-align:right;word-break:break-word}th{color:#555;font-weight:400}'+
    '.rc-total{display:flex;justify-content:space-between;align-items:center;margin-top:14px;font-size:15px}.rc-total b{font-size:26px}.rc-foot{font-size:11px;color:#666;margin-top:14px}';
  const page = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Demo receipt ${esc(r.receiptNo)}</title><style>${css}</style></head><body>${receiptHTML(r)}</body></html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([page], {type:'text/html'}));
  a.download = 'demo-receipt-'+r.transactionId+'.html';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
}
