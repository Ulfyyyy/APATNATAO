import { sql, init, hash, verify, body, send, fail, check, weak, start, endSession, sameOrigin, ip, limited, normCode } from "../lib/db.js";

const DUMMY = hash("not-a-real-password");
const CLEAR = "gl=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0";

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") return send(res, { err: "Use POST." }, 405);
    if (!sameOrigin(req)) return send(res, { err: "Request blocked." }, 403);
    await init();
    const b = body(req), email = String(b.email || "").trim().toLowerCase().slice(0, 120), me = ip(req);

    if (b.action === "logout") {
      await endSession(req);
      res.setHeader("Set-Cookie", CLEAR);
      return send(res, { ok: 1 });
    }

    if (b.action === "signup") {
      if (await limited("signup:" + me, 10, 3600)) return send(res, { err: "Too many sign-ups from this connection. Try again later." }, 429);
      const bad = check(b) || weak(b.pass) || (b.agree === true ? null : "Please tick the box to accept the privacy policy.");
      if (bad) return send(res, { err: bad });
      if ((await sql`SELECT 1 FROM users WHERE email = ${email}`).length) return send(res, { err: "That email already has an account. Log in instead." });
      const [u] = await sql`INSERT INTO users(name, email, mobile, pass_hash, consent_at) VALUES(${String(b.name).trim()}, ${email}, ${String(b.mobile).trim()}, ${hash(b.pass)}, now()) RETURNING id`;
      await start(res, u.id);
      return send(res, { ok: 1 });
    }

    if (b.action === "login") {
      if ((await limited("login:" + email, 8, 900)) || (await limited("login-ip:" + me, 40, 900))) return send(res, { err: "Too many attempts. Wait 15 minutes and try again." }, 429);
      const [u] = await sql`SELECT id, pass_hash FROM users WHERE email = ${email} AND deleted_at IS NULL`;
      const good = verify(String(b.pass || "").slice(0, 128), u ? u.pass_hash : DUMMY);
      if (!u || !good) return send(res, { err: "Email or password is incorrect." });
      await start(res, u.id);
      return send(res, { ok: 1 });
    }

    // Forgot password: the front desk issues a one-time code, and the member sets a new password with it.
    if (b.action === "reset") {
      if ((await limited("reset:" + email, 6, 1800)) || (await limited("reset-ip:" + me, 30, 1800))) return send(res, { err: "Too many attempts. Wait 30 minutes or ask the front desk for a new code." }, 429);
      const bad = weak(b.pass);
      if (bad) return send(res, { err: bad });
      const nope = { err: "That code is not valid or has expired. Ask the front desk for a new one." };
      const [u] = await sql`SELECT id, reset_hash FROM users WHERE email = ${email} AND deleted_at IS NULL AND reset_hash IS NOT NULL AND reset_expires > now() AND reset_tries < 5`;
      if (!u) return send(res, nope);
      if (!verify(normCode(b.code), u.reset_hash)) {
        await sql`UPDATE users SET reset_tries = reset_tries + 1 WHERE id = ${u.id}`;
        return send(res, nope);
      }
      await sql`UPDATE users SET pass_hash = ${hash(String(b.pass))}, reset_hash = NULL, reset_expires = NULL, reset_tries = 0 WHERE id = ${u.id}`;
      await sql`DELETE FROM sessions WHERE user_id = ${u.id}`;
      return send(res, { ok: 1 });
    }

    send(res, { err: "Unknown action." }, 400);
  } catch (e) {
    fail(res, e);
  }
}
