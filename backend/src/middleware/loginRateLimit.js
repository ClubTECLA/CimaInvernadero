const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_FAILURES = 10;
const MAX_TRACKED_CLIENTS = 10000;

/** Limits failed attempts per configured account and client address. */
export function createLoginRateLimit({ windowMs = DEFAULT_WINDOW_MS, maxFailures = DEFAULT_MAX_FAILURES, now = Date.now } = {}) {
  const failuresByClient = new Map();

  return function loginRateLimit(req, res, next) {
    const currentTime = now();
    for (const [client, state] of failuresByClient) {
      if (state.resetAt <= currentTime) failuresByClient.delete(client);
    }

    const accountKey = String(process.env.ADMIN_USER || "admin").trim().toLowerCase();
    const clientAddress = String(req.ip || req.socket?.remoteAddress || "unknown").trim().toLowerCase();
    const clientKey = `${accountKey}:${clientAddress}`;
    let state = failuresByClient.get(clientKey);
    if (!state || state.resetAt <= currentTime) {
      state = { count: 0, resetAt: currentTime + windowMs };
      failuresByClient.set(clientKey, state);
    }

    if (state.count >= maxFailures) {
      const retryAfter = Math.max(1, Math.ceil((state.resetAt - currentTime) / 1000));
      res.set("Retry-After", String(retryAfter));
      return res.status(429).json({ error: "Demasiados intentos. Espere antes de volver a iniciar sesión." });
    }

    req.registerLoginFailure = () => {
      state.count += 1;
      if (failuresByClient.size > MAX_TRACKED_CLIENTS) failuresByClient.delete(failuresByClient.keys().next().value);
    };
    req.clearLoginFailures = () => failuresByClient.delete(clientKey);
    next();
  };
}

export const loginRateLimit = createLoginRateLimit();
