import { sql, init, who, send, fail, code, pub, gymCode } from "../lib/db.js";

// Visits left open for more than 14 hours (a member who forgot to scan out) are ignored everywhere.
export default async function handler(req, res) {
  try {
    await init();
    const u = await who(req);
    const q = new URL(req.url, "http://x").searchParams.get("tz") || "";
    const tz = /^[A-Za-z0-9_+\-\/]{1,40}$/.test(q) ? q : "UTC";
    const inside = sql`SELECT count(*)::int AS n FROM visits WHERE ok AND out_at IS NULL AND in_at > now() - interval '14 hours'`;
    if (!u) {
      const [[{ n }], [{ c }]] = await Promise.all([inside, sql`SELECT count(*)::int AS c FROM users WHERE role = 'staff'`]);
      return send(res, { me: null, inside: n, setup: c === 0, users: [], visits: [], hours: [], log: [] });
    }

    // Peak hours as counts per hour of day (6 AM to 8 PM) in the viewer's time zone. No individual visit times leave the server.
    const hoursQ = (async () => {
      try { return await sql`SELECT extract(hour FROM in_at AT TIME ZONE ${tz})::int AS h, count(*)::int AS c FROM visits WHERE ok AND in_at > now() - interval '30 days' GROUP BY 1`; }
      catch { return await sql`SELECT extract(hour FROM in_at AT TIME ZONE 'UTC')::int AS h, count(*)::int AS c FROM visits WHERE ok AND in_at > now() - interval '30 days' GROUP BY 1`; }
    })();
    const toHours = rows => { const h = Array(14).fill(0); rows.forEach(r => { if (r.h >= 6 && r.h < 20) h[r.h - 6] = r.c; }); return h; };

    if (u.role === "staff") {
      const [inn, rows, us, vs, lg, gym] = await Promise.all([
        inside, hoursQ,
        sql`SELECT id, name, email, mobile, role, plan, to_char(expires, 'YYYY-MM-DD') AS expires, suspended, (deleted_at IS NOT NULL) AS deleted FROM users WHERE role = 'member' ORDER BY id`,
        sql`SELECT v.user_id, u.name, v.in_at, v.out_at, v.ok FROM visits v LEFT JOIN users u ON u.id = v.user_id
          WHERE v.in_at > now() - interval '30 days' ORDER BY v.in_at DESC LIMIT 500`,
        sql`SELECT id, user_id, staff_name, summary, note, before, after, undone, at FROM member_log ORDER BY id DESC LIMIT 300`,
        gymCode()
      ]);
      return send(res, {
        me: pub(u), inside: inn[0].n, hours: toHours(rows), gym: { code: gym },
        users: us.map(pub),
        visits: vs.map(r => ({ m: r.user_id ? code({ id: r.user_id, role: "member" }) : "unknown", name: r.name || "Unknown ID", in: r.in_at, out: r.out_at, ok: r.ok })),
        log: lg.map(r => ({ id: r.id, m: code({ id: r.user_id, role: "member" }), by: r.staff_name, summary: r.summary, note: r.note, before: r.before, after: r.after, undone: r.undone, at: r.at }))
      });
    }
    const [inn, rows, vs] = await Promise.all([inside, hoursQ, sql`SELECT in_at, out_at FROM visits WHERE user_id = ${u.id} AND ok ORDER BY in_at DESC LIMIT 200`]);
    send(res, { me: pub(u), inside: inn[0].n, hours: toHours(rows), users: [], log: [], visits: vs.map(r => ({ m: code(u), in: r.in_at, out: r.out_at, ok: true })) });
  } catch (e) {
    fail(res, e);
  }
}
