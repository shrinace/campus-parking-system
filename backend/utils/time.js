const config = require('../config');
const MIN = 60000;
/** UTC instant at which the current local (campus-timezone) day started. */
function localDayStart(now = new Date(), offsetMin = config.tzOffsetMinutes) {
  const local = now.getTime() + offsetMin * MIN;
  const startLocal = local - (((local % 86400000) + 86400000) % 86400000);
  return new Date(startLocal - offsetMin * MIN);
}
module.exports = { localDayStart };
