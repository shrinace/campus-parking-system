class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
module.exports = {
  HttpError,
  badRequest: m => new HttpError(400, m),
  unauthorized: (m = 'Please sign in') => new HttpError(401, m),
  forbidden: (m = 'You do not have permission to do that') => new HttpError(403, m),
  notFound: (m = 'Not found') => new HttpError(404, m),
  conflict: m => new HttpError(409, m),
};
