/**
 * منصة الدروس — API على Cloudflare Workers + D1
 * نسخة السيرفر الأولى: تسجيل/تأكيد/دخول، حفظ المحاولات والمشاهدة، تقرير ولي الأمر، لوحة الأستاذ.
 * لا تعتمد على أي مكتبات خارجية.
 */

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") return cors(new Response(null, { status: 204 }), request, env);

    try {
      if (path === "/" || path === "/health") {
        return cors(json({ ok: true, service: "olom-api", time: new Date().toISOString() }), request, env);
      }

      if (path === "/register" && request.method === "POST") return cors(await register(request, env), request, env);
      if (path === "/verify" && request.method === "POST") return cors(await verify(request, env), request, env);
      if (path === "/login" && request.method === "POST") return cors(await login(request, env), request, env);

      if (path === "/me" && request.method === "GET") {
        const s = await requireStudent(request, env);
        return cors(json(publicStudent(s)), request, env);
      }
      if (path === "/attempt" && request.method === "POST") return cors(await saveAttempt(request, env), request, env);
      if (path === "/watch" && request.method === "POST") return cors(await saveWatch(request, env), request, env);
      if (path === "/progress" && request.method === "GET") return cors(await progress(request, env), request, env);
      if (path === "/report" && request.method === "GET") return cors(await report(request, env), request, env);

      if (path === "/admin/students" && request.method === "GET") return cors(await adminStudents(request, env), request, env);
      if (path.startsWith("/admin/student/") && request.method === "GET") {
        return cors(await adminStudent(request, env, decodeURIComponent(path.split("/").pop())), request, env);
      }
      if (path === "/admin/attempts" && request.method === "GET") return cors(await adminAttempts(request, env), request, env);

      return cors(json({ error: "not_found" }, 404), request, env);
    } catch (err) {
      const status = err && err.status ? err.status : 500;
      return cors(json({ error: err && err.message ? err.message : "server_error" }, status), request, env);
    }
  }
};

/* ================= إعدادات محفوظة في القاعدة ================= */

const CONFIG_CACHE = {};

async function getConfig(env, key, bytes) {
  if (env && env[key.toUpperCase()]) return env[key.toUpperCase()];
  if (CONFIG_CACHE[key]) return CONFIG_CACHE[key];
  let row = await env.DB.prepare("SELECT v FROM config WHERE k = ?").bind(key).first();
  if (!row) {
    const arr = crypto.getRandomValues(new Uint8Array(bytes || 32));
    let val = "";
    for (let i = 0; i < arr.length; i++) val += arr[i].toString(16).padStart(2, "0");
    await env.DB.prepare("INSERT OR IGNORE INTO config (k, v) VALUES (?, ?)").bind(key, val).run();
    row = await env.DB.prepare("SELECT v FROM config WHERE k = ?").bind(key).first();
  }
  if (!row) throw fail(500, "config_unavailable");
  CONFIG_CACHE[key] = row.v;
  return row.v;
}

/* ================= أدوات ================= */

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function cors(res, request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const okOrigin = allowed.length === 0 || allowed.includes(origin) ? (origin || "*") : allowed[0];
  const h = new Headers(res.headers);
  h.set("Access-Control-Allow-Origin", okOrigin);
  h.set("Vary", "Origin");
  h.set("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  h.set("Access-Control-Allow-Headers", "content-type,authorization");
  h.set("Access-Control-Max-Age", "86400");
  return new Response(res.body, { status: res.status, headers: h });
}

function fail(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function normalizePhone(v) {
  let d = String(v || "").replace(/[^\d]/g, "");
  if (d.indexOf("0020") === 0) d = d.slice(4);
  else if (d.indexOf("20") === 0 && d.length === 12) d = d.slice(2);
  if (d.length === 10 && d[0] === "1") d = "0" + d;
  return d;
}

function validMobile(v) {
  return /^01[0125]\d{8}$/.test(normalizePhone(v));
}

async function body(request) {
  try {
    return await request.json();
  } catch (e) {
    throw fail(400, "bad_json");
  }
}

function now() {
  return new Date().toISOString();
}

/* ================= التوكن (HMAC) ================= */

function b64url(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  return atob(s + pad);
}

async function hmacKey(env) {
  const secret = await getConfig(env, "token_secret", 32);
  if (!secret || secret.length < 20) throw fail(500, "missing_token_secret");
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function signToken(env, payload) {
  const bodyPart = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await hmacKey(env);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(bodyPart));
  return bodyPart + "." + b64url(sig);
}

async function verifyToken(env, token) {
  if (!token || token.indexOf(".") < 0) return null;
  const [bodyPart, sigPart] = token.split(".");
  const key = await hmacKey(env);
  const expected = b64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(bodyPart)));
  if (expected !== sigPart) return null;
  let payload;
  try {
    payload = JSON.parse(b64urlDecode(bodyPart));
  } catch (e) {
    return null;
  }
  if (!payload.exp || Date.now() > payload.exp) return null;
  return payload;
}

async function requireStudent(request, env) {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  const payload = await verifyToken(env, token);
  if (!payload || payload.role !== "student") throw fail(401, "unauthorized");
  const row = await env.DB.prepare("SELECT * FROM students WHERE phone = ?").bind(payload.sub).first();
  if (!row) throw fail(401, "unauthorized");
  return row;
}

async function requireAdmin(request, env) {
  const key = request.headers.get("X-Teacher-Key") || "";
  const expected = await getConfig(env, "teacher_key", 16);
  if (!expected || key !== expected) throw fail(401, "unauthorized");
}

function publicStudent(s) {
  return {
    phone: s.phone,
    name: s.name,
    parentPhone: s.parent_phone,
    gradeId: s.grade_id,
    createdAt: s.created_at,
    verified: !!s.verified
  };
}

/* ================= التسجيل والتأكيد والدخول ================= */

async function hashPin(pin, salt) {
  const data = new TextEncoder().encode(salt + ":" + pin);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return b64url(digest);
}

function randomCode() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(100000 + (a[0] % 900000));
}

async function register(request, env) {
  const b = await body(request);
  const name = String(b.name || "").trim();
  const phone = normalizePhone(b.phone);
  const parentPhone = normalizePhone(b.parentPhone);
  const gradeId = String(b.gradeId || "").trim();
  const pin = String(b.pin || "").trim();

  if (name.length < 3) throw fail(400, "name_too_short");
  if (!validMobile(phone)) throw fail(400, "bad_phone");
  if (!validMobile(parentPhone)) throw fail(400, "bad_parent_phone");
  if (parentPhone === phone) throw fail(400, "same_numbers");
  if (!/^\d{4,6}$/.test(pin)) throw fail(400, "bad_pin");

  const existing = await env.DB.prepare("SELECT phone, verified FROM students WHERE phone = ?").bind(phone).first();
  if (existing && existing.verified) throw fail(409, "already_registered");

  const salt = b64url(crypto.getRandomValues(new Uint8Array(12)));
  const code = randomCode();
  const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  await env.DB.prepare(
    `INSERT INTO students (phone, name, parent_phone, grade_id, pin_hash, pin_salt, verified, created_at, otp_code, otp_expires)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
     ON CONFLICT(phone) DO UPDATE SET name = excluded.name, parent_phone = excluded.parent_phone,
       grade_id = excluded.grade_id, pin_hash = excluded.pin_hash, pin_salt = excluded.pin_salt,
       otp_code = excluded.otp_code, otp_expires = excluded.otp_expires`
  ).bind(phone, name, parentPhone, gradeId, await hashPin(pin, salt), salt, now(), code, expires).run();

  // لحد ما نوصّل مزود رسايل، الكود بيرجع في الرد (وضع تجريبي). لو SMS_PROVIDER متضبط، مبنرجّعهوش.
  const devMode = !env.SMS_PROVIDER;
  return json({
    ok: true,
    phone,
    expires,
    code: devMode ? code : undefined,
    hint: devMode ? "وضع تجريبي: الكود ظاهر هنا لحد ما نوصّل مزود رسايل" : undefined
  });
}

async function verify(request, env) {
  const b = await body(request);
  const phone = normalizePhone(b.phone);
  const code = String(b.code || "").trim();
  const row = await env.DB.prepare("SELECT * FROM students WHERE phone = ?").bind(phone).first();
  if (!row) throw fail(404, "not_registered");
  if (row.verified) throw fail(409, "already_verified");
  if (!row.otp_code || row.otp_code !== code) throw fail(400, "bad_code");
  if (row.otp_expires && Date.now() > new Date(row.otp_expires).getTime()) throw fail(400, "code_expired");

  await env.DB.prepare("UPDATE students SET verified = 1, otp_code = NULL, otp_expires = NULL, verified_at = ? WHERE phone = ?")
    .bind(now(), phone).run();

  const token = await signToken(env, { sub: phone, role: "student", exp: Date.now() + 90 * 24 * 3600 * 1000 });
  return json({ ok: true, token, student: publicStudent({ ...row, verified: 1 }) });
}

async function login(request, env) {
  const b = await body(request);
  const phone = normalizePhone(b.phone);
  const pin = String(b.pin || "").trim();
  const row = await env.DB.prepare("SELECT * FROM students WHERE phone = ?").bind(phone).first();
  if (!row) throw fail(404, "not_registered");
  if (!row.verified) throw fail(403, "not_verified");
  const hash = await hashPin(pin, row.pin_salt);
  if (hash !== row.pin_hash) throw fail(401, "bad_pin");
  const token = await signToken(env, { sub: phone, role: "student", exp: Date.now() + 90 * 24 * 3600 * 1000 });
  return json({ ok: true, token, student: publicStudent(row) });
}

/* ================= المحاولات والمشاهدة ================= */

async function saveAttempt(request, env) {
  const s = await requireStudent(request, env);
  const b = await body(request);
  const examId = String(b.examId || "").trim();
  const lessonId = String(b.lessonId || "").trim();
  const chapterId = String(b.chapterId || "").trim();
  const answers = Array.isArray(b.answers) ? b.answers : [];
  const correct = Number(b.correct || 0);
  const total = Number(b.total || 0);
  if (!examId || !total) throw fail(400, "bad_attempt");

  const pct = Math.round((correct / total) * 100);
  const isFirst = (await env.DB.prepare("SELECT COUNT(*) AS n FROM attempts WHERE phone = ? AND exam_id = ?")
    .bind(s.phone, examId).first()).n === 0;

  await env.DB.prepare(
    `INSERT INTO attempts (phone, exam_id, lesson_id, chapter_id, answers, correct, total, pct, is_official, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(s.phone, examId, lessonId, chapterId, JSON.stringify(answers), correct, total, pct, isFirst ? 1 : 0, now()).run();

  const first = await env.DB.prepare(
    "SELECT pct, created_at FROM attempts WHERE phone = ? AND exam_id = ? AND is_official = 1 ORDER BY id LIMIT 1"
  ).bind(s.phone, examId).first();

  return json({ ok: true, pct, correct, total, isOfficial: isFirst, officialPct: first ? first.pct : pct });
}

async function saveWatch(request, env) {
  const s = await requireStudent(request, env);
  const b = await body(request);
  const lessonId = String(b.lessonId || "").trim();
  const seconds = Math.max(0, Math.min(3600, Number(b.seconds || 0)));
  const duration = Math.max(0, Number(b.duration || 0));
  if (!lessonId || !seconds) throw fail(400, "bad_watch");

  await env.DB.prepare(
    `INSERT INTO watch (phone, lesson_id, seconds, duration, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(phone, lesson_id) DO UPDATE SET seconds = seconds + excluded.seconds,
       duration = MAX(duration, excluded.duration), updated_at = excluded.updated_at`
  ).bind(s.phone, lessonId, Math.round(seconds), Math.round(duration), now()).run();

  const row = await env.DB.prepare("SELECT seconds, duration FROM watch WHERE phone = ? AND lesson_id = ?")
    .bind(s.phone, lessonId).first();
  return json({ ok: true, seconds: row.seconds, duration: row.duration });
}

async function progress(request, env) {
  const s = await requireStudent(request, env);
  const attempts = await env.DB.prepare(
    "SELECT exam_id, lesson_id, pct, correct, total, is_official, created_at FROM attempts WHERE phone = ? ORDER BY id"
  ).bind(s.phone).all();
  const watch = await env.DB.prepare("SELECT lesson_id, seconds, duration, updated_at FROM watch WHERE phone = ?")
    .bind(s.phone).all();
  return json({ ok: true, student: publicStudent(s), attempts: attempts.results, watch: watch.results });
}

async function report(request, env) {
  const s = await requireStudent(request, env);
  return json({ ok: true, report: await buildReport(env, s) });
}

async function buildReport(env, s) {
  const attempts = (await env.DB.prepare(
    `SELECT a.exam_id, a.lesson_id, a.chapter_id, a.pct, a.correct, a.total, a.is_official, a.created_at
     FROM attempts a WHERE a.phone = ? ORDER BY a.id`
  ).bind(s.phone).all()).results;
  const watch = (await env.DB.prepare("SELECT lesson_id, seconds, duration, updated_at FROM watch WHERE phone = ?")
    .bind(s.phone).all()).results;

  const official = {};
  const best = {};
  attempts.forEach((a) => {
    if (a.is_official && official[a.exam_id] === undefined) official[a.exam_id] = a.pct;
    best[a.exam_id] = Math.max(best[a.exam_id] || 0, a.pct);
  });

  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const weekAttempts = attempts.filter((a) => new Date(a.created_at).getTime() >= weekAgo);
  const weekMinutes = Math.round(
    watch.filter((w) => new Date(w.updated_at).getTime() >= weekAgo).reduce((n, w) => n + w.seconds, 0) / 60
  );
  const totalSeconds = watch.reduce((n, w) => n + w.seconds, 0);

  const weak = Object.keys(official)
    .filter((examId) => official[examId] < 70)
    .map((examId) => {
      const a = attempts.filter((x) => x.exam_id === examId)[0];
      return { examId, lessonId: a.lesson_id, chapterId: a.chapter_id, official: official[examId], best: best[examId] };
    })
    .sort((a, b) => a.official - b.official);

  return {
    student: publicStudent(s),
    official,
    best,
    attemptsCount: attempts.length,
    watchMinutes: Math.round(totalSeconds / 60),
    watch,
    weak,
    week: {
      minutes: weekMinutes,
      exams: weekAttempts.length,
      avg: weekAttempts.length
        ? Math.round(weekAttempts.reduce((n, a) => n + a.pct, 0) / weekAttempts.length)
        : null
    },
    generatedAt: now()
  };
}

/* ================= لوحة الأستاذ ================= */

async function adminStudents(request, env) {
  await requireAdmin(request, env);
  const rows = (await env.DB.prepare(
    `SELECT s.phone, s.name, s.parent_phone, s.grade_id, s.created_at, s.verified,
            (SELECT COUNT(*) FROM attempts a WHERE a.phone = s.phone) AS attempts,
            (SELECT ROUND(AVG(a.pct)) FROM attempts a WHERE a.phone = s.phone AND a.is_official = 1) AS avg_official,
            (SELECT COALESCE(SUM(w.seconds),0) FROM watch w WHERE w.phone = s.phone) AS watch_seconds,
            (SELECT MAX(a.created_at) FROM attempts a WHERE a.phone = s.phone) AS last_activity
     FROM students s ORDER BY s.created_at DESC`
  ).all()).results;
  return json({ ok: true, count: rows.length, students: rows });
}

async function adminStudent(request, env, phone) {
  await requireAdmin(request, env);
  const row = await env.DB.prepare("SELECT * FROM students WHERE phone = ?").bind(normalizePhone(phone)).first();
  if (!row) throw fail(404, "not_found");
  return json({ ok: true, report: await buildReport(env, row) });
}

async function adminAttempts(request, env) {
  await requireAdmin(request, env);
  const url = new URL(request.url);
  const limit = Math.min(500, Number(url.searchParams.get("limit") || 200));
  const rows = (await env.DB.prepare(
    "SELECT phone, exam_id, lesson_id, pct, correct, total, is_official, created_at FROM attempts ORDER BY id DESC LIMIT ?"
  ).bind(limit).all()).results;
  return json({ ok: true, count: rows.length, attempts: rows });
}
