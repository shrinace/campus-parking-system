// Fee rule (unchanged from the original UI): billed per started hour, minimum 1 hour, at the zone's hourly rate.
function calcFee(entry, exit, hourlyRate) {
  const ms = Math.max(0, new Date(exit).getTime() - new Date(entry).getTime());
  const hours = Math.max(1, Math.ceil(ms / 3600000));
  return { minutes: Math.floor(ms / 60000), hours, fee: Math.round(hours * Number(hourlyRate) * 100) / 100 };
}
module.exports = { calcFee };
