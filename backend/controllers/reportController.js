const reports = require('../models/reportModel');

const csvCell = x => {
  let s = x instanceof Date ? x.toISOString() : String(x ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;                 // neutralise spreadsheet formula injection
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

exports.summary = async (_req, res) => res.json(await reports.summary());
exports.daily = async (req, res) => res.json({ rows: await reports.daily(req.query.from, req.query.to) });
exports.monthly = async (req, res) => res.json({ rows: await reports.monthly(req.query.year) });
exports.transactions = async (_req, res) => res.json({ transactions: await reports.transactions({ closedLimit: 1000 }) });

exports.exportCsv = async (_req, res) => {
  const rows = await reports.exportRows();
  const head = ['Ticket', 'Vehicle', 'Type', 'Space', 'Entry (UTC)', 'Exit (UTC)', 'Minutes', 'Fee', 'Status', 'Payment', 'Owner'];
  const lines = [head, ...rows.map(r => ['S' + r.id, r.plate, r.vehicle_type, r.zone + r.space_number, r.entry_time, r.exit_time, r.duration_minutes, r.fee, r.status, r.method, r.owner])];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="parking_report.csv"');
  res.send('\uFEFF' + lines.map(l => l.map(csvCell).join(',')).join('\r\n'));
};
