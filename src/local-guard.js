const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

/**
 * Check that a request to a local dev server really targets a loopback host and,
 * when it carries an Origin header, comes from a page that server itself served.
 * Blocks DNS rebinding and cross-origin access. Any port is accepted in Host so
 * that port forwarding to localhost keeps working.
 *
 * @param {import('http').IncomingMessage} req
 * @returns {boolean}
 */
export function isTrustedLocalRequest(req) {
  const { host, origin } = req.headers;
  if (!host || !LOCAL_HOST.test(host)) return false;
  if (origin === undefined) return true;
  try {
    const url = new URL(origin);
    return url.host === new URL(`${url.protocol}//${host}`).host;
  } catch {
    return false;
  }
}

/** Express middleware: reject untrusted requests. Register before any other handler. */
export function localGuard(req, res, next) {
  if (isTrustedLocalRequest(req)) return next();
  res.status(403).send('Forbidden');
}

/** `verifyClient` hook for ws: reject untrusted WebSocket upgrades. */
export function verifyLocalClient({ req }, done) {
  done(isTrustedLocalRequest(req), 403, 'Forbidden');
}
