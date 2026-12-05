// Shared helpers for the API. Pattern from the @neondatabase/serverless README:
// const sql = neon(process.env.DATABASE_URL); then await sql`...` tagged-template queries.
import { neon } from "@neondatabase/serverless";
import { scryptSync, randomBytes, timingSafeEqual, createHash } from "node:crypto";

// Created on first use, so a missing connection string becomes a clear JSON error instead of a crashed function.
const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
let client;
export const sql = (...a) => (client ||= neon(url))(...a);

const pad = n => String(n).padStart(3, "0");
export const code = u => (u.role === "staff" ? "ST-" : "GM-") + pad(u.id);
export const idOf = c => { const m = /^GM-(\d+)$/.exec(c || ""); return m ? +m[1] : null; };

export const hash = p => { const s = randomBytes(16).toString("hex"); return s + ":" + scryptSync(p, s, 32).toString("hex"); };
export const verify = (p, h) => {
  const [s, k] = (h || "").split(":");
  if (!s || !k) return false;
  const a = scryptSync(p, s, 32), b = Buffer.from(k, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
};
const sha = s => createHash("sha256").update(s).digest("hex");

// Readable one-time codes without look-alike characters (no I, O, 0 or 1). 32 symbols, so no modulo bias.
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const makeCode = n => Array.from(randomBytes(n), x => ALPHA[x % 32]).join("");
export const normCode = s => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export const body = req => typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
export const send = (res, data, status = 200) => {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(data));
};
export const fail = (res, e) => {
  console.error(e);
  send(res, { err: url ? "Server error. Try again." : "The database is not connected yet. Add DATABASE_URL in Vercel and redeploy." }, 500);
};

// Only accept browser requests that come from this site.
export const sameOrigin = req => {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
};
export const ip = req => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "local";

// Counts attempts per key inside a time window. True means the limit is passed.
export const limited = async (key, max, secs) => {
  const [r] = await sql`INSERT INTO throttle(key, n, reset_at) VALUES(${key}, 1, now() + make_interval(secs => ${secs}::float8))
    ON CONFLICT (key) DO UPDATE SET
      n = CASE WHEN throttle.reset_at < now() THEN 1 ELSE throttle.n + 1 END,
      reset_at = CASE WHEN throttle.reset_at < now() THEN now() + make_interval(secs => ${secs}::float8) ELSE throttle.reset_at END
    RETURNING n`;
  return r.n > max;
};

// Shared sign-up and walk-in registration rules. Returns an error message or null.
export const check = f => {
  const name = String(f.name || "").trim(), email = String(f.email || "").trim().toLowerCase(), mobile = String(f.mobile || "").trim();
  if (!name || name.length > 80) return "Enter the full name.";
  if (email.length > 120 || !/^\S+@\S+\.\S+$/.test(email)) return "Enter a valid email address.";
  if (!/^\+?[\d\s-]{10,15}$/.test(mobile)) return "Enter a valid mobile number with 10 to 15 digits.";
  return null;
};
export const weak = p => {
  p = String(p || "");
  return p.length < 8 ? "Use a password with at least 8 characters." : p.length > 128 ? "Use at most 128 characters." : null;
};

// Login sessions: the browser holds a random token, the database holds only its SHA-256 hash.
const COOKIE = /(?:^|;\s*)gl=([a-f0-9]{48})/;
export const token = req => (COOKIE.exec(req.headers.cookie || "") || [])[1];
export const start = async (res, uid) => {
  const t = randomBytes(24).toString("hex");
  await sql`INSERT INTO sessions(token, user_id) VALUES(${sha(t)}, ${uid})`;
  res.setHeader("Set-Cookie", `gl=${t}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000`);
};
export const endSession = async req => { const t = token(req); if (t) await sql`DELETE FROM sessions WHERE token = ${sha(t)}`; };
export const who = async req => {
  const t = token(req);
  if (!t) return null;
  const [u] = await sql`SELECT u.id, u.name, u.email, u.mobile, u.role, u.plan, to_char(u.expires, 'YYYY-MM-DD') AS expires, u.suspended
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ${sha(t)} AND s.created_at > now() - interval '30 days' AND u.deleted_at IS NULL`;
  return u || null;
};
export const pub = u => ({ id: code(u), name: u.name, email: u.email, mobile: u.mobile, role: u.role, plan: u.plan, expires: u.expires, status: u.suspended ? "suspended" : "active", deleted: !!u.deleted });

// First request on a fresh server instance: check the schema version (one query), make sure the staff account exists,
// and tidy old data at most every 6 hours. The full table setup only runs when SCHEMA changes.
// The staff account is only created when STAFF_EMAIL and STAFF_PASSWORD are set in Vercel. There is no default password.
const SCHEMA = "3";
async function migrate() {
  await sql`CREATE TABLE IF NOT EXISTS users(id serial PRIMARY KEY, name text NOT NULL, email text UNIQUE NOT NULL, mobile text NOT NULL DEFAULT '', pass_hash text NOT NULL, role text NOT NULL DEFAULT 'member', plan text, expires date, suspended boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at timestamptz`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_hash text`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_expires timestamptz`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_tries int NOT NULL DEFAULT 0`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS consent_at timestamptz`;
  await sql`CREATE TABLE IF NOT EXISTS visits(id serial PRIMARY KEY, user_id int REFERENCES users(id), tried text, in_at timestamptz NOT NULL DEFAULT now(), out_at timestamptz, ok boolean NOT NULL)`;
  await sql`CREATE TABLE IF NOT EXISTS sessions(token text PRIMARY KEY, user_id int NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS member_log(id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id), staff_name text NOT NULL, summary text NOT NULL, note text NOT NULL DEFAULT '', before jsonb NOT NULL, after jsonb NOT NULL, undone boolean NOT NULL DEFAULT false, at timestamptz NOT NULL DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS throttle(key text PRIMARY KEY, n int NOT NULL, reset_at timestamptz NOT NULL)`;
  await sql`CREATE TABLE IF NOT EXISTS settings(key text PRIMARY KEY, value text NOT NULL)`;
  await sql`CREATE INDEX IF NOT EXISTS visits_in_idx ON visits(in_at)`;
  await sql`CREATE INDEX IF NOT EXISTS visits_user_idx ON visits(user_id, in_at)`;
  await sql`CREATE INDEX IF NOT EXISTS log_user_idx ON member_log(user_id, id)`;
  await sql`CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id)`;
  await sql`INSERT INTO settings(key, value) VALUES('gym_code', ${makeCode(10)}) ON CONFLICT (key) DO NOTHING`;
  await sql`INSERT INTO settings(key, value) VALUES('schema', ${SCHEMA}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
}
async function seedStaff() {
  if (!process.env.STAFF_EMAIL || !process.env.STAFF_PASSWORD) return;
  const [s] = await sql`SELECT 1 AS x FROM users WHERE role = 'staff' LIMIT 1`;
  if (!s) await sql`INSERT INTO users(name, email, pass_hash, role) VALUES('Front Desk', ${process.env.STAFF_EMAIL.trim().toLowerCase()}, ${hash(process.env.STAFF_PASSWORD)}, 'staff')`;
}
// Keep only what is needed: old sessions, counters, 12 months of visits and history, and removed members after 30 days.
async function tidy() {
  const [p] = await sql`SELECT value FROM settings WHERE key = 'tidied_at'`;
  if (p && Date.now() - Number(p.value) < 6 * 3600e3) return;
  await sql`DELETE FROM sessions WHERE created_at < now() - interval '30 days'`;
  await sql`DELETE FROM throttle WHERE reset_at < now() - interval '1 day'`;
  await sql`DELETE FROM visits WHERE in_at < now() - interval '12 months'`;
  await sql`DELETE FROM member_log WHERE at < now() - interval '12 months'`;
  await sql`UPDATE visits SET tried = 'unknown' WHERE tried IS NOT NULL AND tried <> 'unknown'`;
  await sql`UPDATE users SET name = 'Removed member', email = 'removed-' || id || '@invalid.local', mobile = '', pass_hash = '!', reset_hash = NULL, reset_expires = NULL
    WHERE role = 'member' AND deleted_at < now() - interval '30 days' AND email NOT LIKE 'removed-%@invalid.local'`;
  await sql`INSERT INTO settings(key, value) VALUES('tidied_at', ${String(Date.now())}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
}
let ready;
export const init = () => ready || (ready = (async () => {
  let v;
  try { [v] = await sql`SELECT value FROM settings WHERE key = 'schema'`; } catch { v = null; }
  if (!v || v.value !== SCHEMA) await migrate();
  await Promise.all([seedStaff(), tidy()]);
})().catch(e => { ready = null; throw e; }));

// The gym QR code. Created on the spot if the row is ever missing.
export const gymCode = async () => {
  const [g] = await sql`SELECT value FROM settings WHERE key = 'gym_code'`;
  if (g) return g.value;
  const [r] = await sql`INSERT INTO settings(key, value) VALUES('gym_code', ${makeCode(10)}) ON CONFLICT (key) DO UPDATE SET value = settings.value RETURNING value`;
  return r.value;
};
