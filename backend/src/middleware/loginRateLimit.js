const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_FAILURES = 10;
const MAX_TRACKED_ACCOUNTS = 10000;

/** Limits failed attempts for the single configured admin account. */
export function createLoginRateLimit({ windowMs = DEFAULT_WINDOW_MS, maxFailures = DEFAULT_MAX_FAILURES, now = Date.now } = {}) {
  const failuresByAccount = new Map();

  return function loginRateLimit(req, res, next) {
    const currentTime = now();
    for (const [account, state] of failuresByAccount) {
      if (state.resetAt <= currentTime) failuresByAccount.delete(account);
    }

    const accountKey = String(process.env.ADMIN_USER || "admin").trim().toLowerCase();
    let state = failuresByAccount.get(accountKey);
    if (!state || state.resetAt <= currentTime) {
      state = { count: 0, resetAt: currentTime + windowMs };
      failuresByAccount.set(accountKey, state);
    }

    if (state.count >= maxFailures) {
      const retryAfter = Math.max(1, Math.ceil((state.resetAt - currentTime) / 1000));
      res.set("Retry-After", String(retryAfter));
      return res.status(429).json({ error: "Demasiados intentos. Espere antes de volver a iniciar sesión." });
    }

    req.registerLoginFailure = () => {
      state.count += 1;
      if (failuresByAccount.size > MAX_TRACKED_ACCOUNTS) failuresByAccount.delete(failuresByAccount.keys().next().value);
    };
    req.clearLoginFailures = () => failuresByAccount.delete(accountKey);
    next();
  };
}

export const loginRateLimit = createLoginRateLimit();
