import { sql, init, fail, who, body, send, check, hash, idOf, makeCode, normCode, same, sameOrigin, limited } from "../lib/db.js";

const addDays = (s, k) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const snap = async id => (await sql`SELECT plan, to_char(expires, 'YYYY-MM-DD') AS expires, suspended, (deleted_at IS NOT NULL) AS deleted FROM users WHERE id = ${id} AND role = 'member'`)[0];
const apply = (id, s) => sql`UPDATE users SET plan = ${s.plan}, expires = ${s.expires}::date, suspended = ${s.suspended}, deleted_at = CASE WHEN ${s.deleted}::boolean THEN COALESCE(deleted_at, now()) ELSE NULL END WHERE id = ${id}`;
const record = (id, by, summary, note, before, after) => sql`INSERT INTO member_log(user_id, staff_name, summary, note, before, after) VALUES(${id}, ${by}, ${summary}, ${note}, ${JSON.stringify(before)}::jsonb, ${JSON.stringify(after)}::jsonb)`;
const findMember = id => sql`SELECT id, name, suspended, expires IS NULL AS none, expires < CURRENT_DATE AS expired FROM users WHERE id = ${id} AND role = 'member' AND deleted_at IS NULL`;

// One scan checks a member in, the next scan checks them out. Denied attempts are logged without the typed text.
async function toggle(m) {
  const [open] = await sql`SELECT id FROM visits WHERE user_id = ${m.id} AND ok AND out_at IS NULL AND in_at > now() - interval '14 hours' LIMIT 1`;
  if (open) {
    const [r] = await sql`UPDATE visits SET out_at = now() WHERE id = ${open.id} RETURNING (extract(epoch FROM out_at - in_at) / 60)::float AS mins`;
    return { k: "out", name: m.name, mins: Math.max(1, Math.round(r.mins)) };
  }
  const why = m.suspended ? "suspended" : m.none ? "none" : m.expired ? "expired" : null;
  await sql`INSERT INTO visits(user_id, ok) VALUES(${m.id}, ${!why})`;
  return why ? { k: "no", why, name: m.name } : { k: "ok", name: m.name };
}

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") return send(res, { err: "Use POST." }, 405);
    if (!sameOrigin(req)) return send(res, { err: "Request blocked." }, 403);
    await init();
    const u = await who(req);
    if (!u) return send(res, { err: "Please log in again." }, 401);
    const b = body(req), staff = u.role === "staff";

    // Members check in and out by scanning the gym QR code, which proves they are at the gym.
    if (b.op === "gymscan") {
      if (staff) return send(res, { err: "Staff use the Front desk page to scan members." }, 403);
      if (await limited("gymscan:" + u.id, 20, 600)) return send(res, { err: "Too many tries. Wait a few minutes." }, 429);
      const [s] = await sql`SELECT value FROM settings WHERE key = 'gym_code'`;
      if (!same(normCode(b.code), normCode(s.value))) return send(res, { err: "That is not the gym code. Scan the QR code at the gym." });
      const [m] = await findMember(u.id);
      return send(res, await toggle(m));
    }

    if (!staff) return send(res, { err: "Staff only." }, 403);

    // Staff scan a member's pass (QR scanner or typed ID).
    if (b.op === "scan") {
      const n = idOf(String(b.id || "").toUpperCase());
      const [m] = n ? await findMember(n) : [];
      if (!m) {
        await sql`INSERT INTO visits(tried, ok) VALUES('unknown', false)`;
        return send(res, { k: "no", why: "unknown" });
      }
      return send(res, await toggle(m));
    }

    // Staff set a new gym QR code. Old posters stop working.
    if (b.op === "gymcode") {
      const c = makeCode(10);
      await sql`UPDATE settings SET value = ${c} WHERE key = 'gym_code'`;
      return send(res, { ok: 1, code: c });
    }

    if (b.op === "manage") {
      // Every change is recorded with a before and after snapshot, so the latest one can be undone.
      if (b.act === "undo") {
        const [e] = await sql`SELECT id, user_id, summary, before, undone FROM member_log WHERE id = ${Number(b.logId) || 0}`;
        const [last] = e ? await sql`SELECT max(id) AS id FROM member_log WHERE user_id = ${e.user_id}` : [];
        if (!e || e.undone || last.id !== e.id) return send(res, { err: "Only the latest change to a member can be undone." });
        const cur = await snap(e.user_id);
        await apply(e.user_id, e.before);
        await sql`UPDATE member_log SET undone = true WHERE id = ${e.id}`;
        await record(e.user_id, u.name, "Undid: " + e.summary, "", cur, e.before);
        return send(res, { ok: 1, summary: "Undid: " + e.summary });
      }
      const n = idOf(String(b.id || "").toUpperCase());
      const before = n && await snap(n);
      if (!before) return send(res, { err: "Member not found." }, 404);

      // One-time password reset code, shown once to staff. Only its hash is stored.
      if (b.act === "resetcode") {
        if (before.deleted) return send(res, { err: "Restore this member first." });
        const c = makeCode(8);
        await sql`UPDATE users SET reset_hash = ${hash(c)}, reset_expires = now() + make_interval(mins => 60), reset_tries = 0 WHERE id = ${n}`;
        await record(n, u.name, "Issued a password reset code", "", before, before);
        return send(res, { ok: 1, summary: "Reset code issued", code: c });
      }

      const today = /^\d{4}-\d{2}-\d{2}$/.test(b.today || "") ? b.today : (await sql`SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS d`)[0].d;
      const note = String(b.note || "").trim().slice(0, 200);
      const after = { ...before };
      let summary;
      if (b.act === "adjust") {
        if (before.deleted) return send(res, { err: "Restore this member first." });
        const days = Math.trunc(Number(b.days));
        if (!days || Math.abs(days) > 3650) return send(res, { err: "Enter a number of days from 1 to 3650. Use a minus sign to remove days." });
        if (days < 0 && !before.expires) return send(res, { err: "This member has no membership to reduce." });
        // Adding extends from the current expiry if still valid, otherwise from today. Removing counts back from the expiry.
        after.expires = days > 0 ? addDays(before.expires && before.expires > today ? before.expires : today, days) : addDays(before.expires, days);
        after.plan = ["Monthly", "Annual"].includes(b.plan) ? b.plan : (before.plan || "Custom");
        summary = (days > 0 ? "Added " : "Removed ") + Math.abs(days) + " day" + (Math.abs(days) === 1 ? "" : "s");
      } else if (b.act === "toggle") {
        if (before.deleted) return send(res, { err: "Restore this member first." });
        after.suspended = !before.suspended;
        summary = after.suspended ? "Suspended account" : "Restored account";
      } else if (b.act === "remove") {
        if (before.deleted) return send(res, { err: "Already removed." });
        after.deleted = true;
        summary = "Removed member";
      } else if (b.act === "restore") {
        if (!before.deleted) return send(res, { err: "This member is not removed." });
        after.deleted = false;
        summary = "Restored removed member";
      } else return send(res, { err: "Unknown action." }, 400);
      await apply(n, after);
      if (b.act === "remove") {
        await sql`DELETE FROM sessions WHERE user_id = ${n}`;
        await sql`UPDATE visits SET out_at = now() WHERE user_id = ${n} AND ok AND out_at IS NULL`;
      }
      await record(n, u.name, summary, note, before, after);
      return send(res, { ok: 1, summary, expires: after.expires });
    }

    // Walk-in registration. The account gets a random password and a one-time setup code (valid 24 hours) for the member to choose their own.
    if (b.op === "register") {
      const bad = check(b);
      if (bad) return send(res, { err: bad });
      const email = String(b.email).trim().toLowerCase();
      if ((await sql`SELECT 1 FROM users WHERE email = ${email}`).length) return send(res, { err: "That email already has an account." });
      const c = makeCode(8);
      await sql`INSERT INTO users(name, email, mobile, pass_hash, reset_hash, reset_expires) VALUES(${String(b.name).trim()}, ${email}, ${String(b.mobile).trim()}, ${hash(makeCode(16))}, ${hash(c)}, now() + make_interval(hours => 24))`;
      return send(res, { ok: 1, code: c });
    }

    send(res, { err: "Unknown request." }, 400);
  } catch (e) {
    fail(res, e);
  }
}
