/* =========================================================
   DISSRJ website server
   - serves public/index.html
   - PostgreSQL database: papers (with their PDFs), readers, editors, downloads
   - editors (ID + password) upload papers
   - registered readers (email + password) download full PDFs
   - everyone else sees paper details up to the abstract only
   Runs on a normal Node host (npm start) and on Vercel (api/index.js).
   ========================================================= */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const { connect, databaseUrl } = require("./db");

/* ---------- settings (.env) ---------- */
loadEnv(path.join(__dirname, ".env"));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, process.env.DATA_DIR || "data");
const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 25);
const CHUNK = 3 * 1024 * 1024;               // PDFs are stored and sent in 3 MB parts (Vercel allows 4.5 MB per request)
const COOKIE_SECURE = process.env.COOKIE_SECURE === "true" || !!process.env.VERCEL;
/* the chief editor's authorized mobile: OTPs for login changes go only here */
const OWNER_PHONE = String(process.env.OWNER_PHONE || "8950296360").replace(/\D/g, "").slice(-10);
/* the chief editor's email: OTP copy (if email is set up) and new-submission notices */
const OWNER_EMAIL = process.env.OWNER_EMAIL || process.env.SMTP_USER || "";
const SUB_MAX_MB = Number(process.env.SUBMISSION_MAX_MB || 10);
const NOW = `to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS')`;
const NUM = col => `NULLIF(regexp_replace(${col},'[^0-9]','','g'),'')::int`;
const ORDER = `ORDER BY ${NUM("year")} DESC NULLS LAST, ${NUM("issue_no")} DESC NULLS LAST, sort_order, id`;

let db, SECRET;

/* ---------- database set-up (runs once per start) ---------- */
async function init() {
  if (!databaseUrl() && !process.env.VERCEL) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!db) db = await connect(DATA_DIR);   // keep one connection pool; retries reuse it
  await db.exec(`
  CREATE TABLE IF NOT EXISTS admins(
    id SERIAL PRIMARY KEY, username TEXT NOT NULL, password_hash TEXT NOT NULL,
    name TEXT DEFAULT '', role TEXT NOT NULL DEFAULT 'editor', unlocked_until BIGINT DEFAULT 0,
    created_at TEXT DEFAULT ${NOW});
  CREATE UNIQUE INDEX IF NOT EXISTS admins_username ON admins(lower(username));
  CREATE TABLE IF NOT EXISTS users(
    id SERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL,
    password_hash TEXT NOT NULL, institution TEXT DEFAULT '', phone TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active', created_at TEXT DEFAULT ${NOW}, last_login TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(lower(email));
  CREATE TABLE IF NOT EXISTS papers(
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL, authors TEXT NOT NULL, affiliation TEXT DEFAULT '',
    abstract TEXT DEFAULT '', keywords TEXT DEFAULT '',
    subject TEXT DEFAULT '', language TEXT DEFAULT 'English', paper_type TEXT DEFAULT 'Research Paper',
    volume TEXT DEFAULT '', issue_no TEXT DEFAULT '', period TEXT DEFAULT '', year TEXT DEFAULT '',
    pages TEXT DEFAULT '', doi TEXT DEFAULT '', sort_order INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'published',
    file_upload TEXT, original_name TEXT, file_size INTEGER DEFAULT 0,
    views INTEGER DEFAULT 0, downloads INTEGER DEFAULT 0,
    created_at TEXT DEFAULT ${NOW}, updated_at TEXT DEFAULT ${NOW});
  CREATE TABLE IF NOT EXISTS pdf_parts(
    paper_id INTEGER NOT NULL REFERENCES papers(id) ON DELETE CASCADE, upload TEXT NOT NULL,
    part INTEGER NOT NULL, data BYTEA NOT NULL, created BIGINT NOT NULL,
    PRIMARY KEY(paper_id, upload, part));
  CREATE TABLE IF NOT EXISTS downloads(
    id SERIAL PRIMARY KEY, paper_id INTEGER REFERENCES papers(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, who TEXT, ip TEXT, at TEXT DEFAULT ${NOW});
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS otps(id SERIAL PRIMARY KEY, purpose TEXT NOT NULL, code_hash TEXT NOT NULL,
    expires BIGINT NOT NULL, tries INTEGER DEFAULT 0, used INTEGER DEFAULT 0, created BIGINT NOT NULL);
  CREATE TABLE IF NOT EXISTS throttle(key TEXT PRIMARY KEY, n INTEGER NOT NULL, until BIGINT NOT NULL);
  CREATE TABLE IF NOT EXISTS submissions(
    id SERIAL PRIMARY KEY, code TEXT, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL, email TEXT NOT NULL, mobile TEXT DEFAULT '', designation TEXT DEFAULT '',
    institution TEXT DEFAULT '', coauthors TEXT DEFAULT '', subject TEXT DEFAULT '', language TEXT DEFAULT '',
    title TEXT NOT NULL, paper_type TEXT DEFAULT '', abstract TEXT DEFAULT '',
    file_upload TEXT, file_name TEXT, file_size INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'uploading', note TEXT DEFAULT '',
    created_at TEXT DEFAULT ${NOW}, updated_at TEXT DEFAULT ${NOW});
  CREATE TABLE IF NOT EXISTS covers(
    id SERIAL PRIMARY KEY, label TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL, data BYTEA NOT NULL,
    size INTEGER NOT NULL, is_current INTEGER DEFAULT 0, created_at TEXT DEFAULT ${NOW});
  CREATE TABLE IF NOT EXISTS sub_parts(
    sub_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE, upload TEXT NOT NULL,
    part INTEGER NOT NULL, data BYTEA NOT NULL, created BIGINT NOT NULL,
    PRIMARY KEY(sub_id, upload, part));
  `);

  /* key that signs login cookies: SESSION_SECRET, or one made once and kept in the database */
  SECRET = process.env.SESSION_SECRET;
  if (!SECRET) {
    await db.run("INSERT INTO meta(key,value) VALUES('secret',?) ON CONFLICT(key) DO NOTHING", crypto.randomBytes(48).toString("hex"));
    SECRET = (await db.get("SELECT value FROM meta WHERE key='secret'")).value;
  }

  /* first editor (the chief editor): from ADMIN_ID / ADMIN_PASSWORD if set, otherwise created on the
     Editor Login page with an OTP sent to the authorized email / mobile */
  const envId = (process.env.ADMIN_ID || "").trim(), envPw = process.env.ADMIN_PASSWORD || "";
  if (!(await db.get("SELECT 1 AS x FROM admins LIMIT 1"))) {
    if (envId && envPw) {
      await db.run("INSERT INTO admins(username,password_hash,name,role) VALUES(?,?,?,'owner') ON CONFLICT DO NOTHING", envId, hashPassword(envPw), "Chief Editor");
      console.log(`  ✔ Chief editor account "${envId}" created.`);
    } else console.log("  ℹ No editor account yet: open Editor Login and create it with an OTP.");
  }
  /* when ADMIN_ID / ADMIN_PASSWORD are changed (e.g. in Vercel), the chief editor's login follows them once;
     a later change made with the OTP stays until these settings are changed again */
  if (envId && envPw) {
    const sig = crypto.createHmac("sha256", "dissrj-admin-env").update(envId + "\0" + envPw).digest("hex");
    const last = await db.get("SELECT value FROM meta WHERE key='admin_env'");
    if (!last || last.value !== sig) {
      const owner = await db.get("SELECT id FROM admins WHERE role='owner' ORDER BY id LIMIT 1") || await db.get("SELECT id FROM admins ORDER BY id LIMIT 1");
      if (owner) {
        await db.run("UPDATE admins SET username=username||'-old'||id WHERE lower(username)=lower(?) AND id<>?", envId, owner.id);
        await db.run("UPDATE admins SET username=?, password_hash=?, role='owner' WHERE id=?", envId, hashPassword(envPw), owner.id);
        console.log(`  ✔ Chief editor login set to "${envId}" from ADMIN_ID / ADMIN_PASSWORD.`);
      }
      await db.run("INSERT INTO meta(key,value) VALUES('admin_env',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", sig);
    }
  }
  await db.run(`UPDATE admins SET role='owner' WHERE id=(SELECT MIN(id) FROM admins)
    AND NOT EXISTS(SELECT 1 FROM admins WHERE role='owner')`);
  return db;
}
/* start once; if it fails (database asleep, settings missing), the next request tries again */
let starting = null;
function ensureReady() {
  if (!starting) starting = init().catch(() => new Promise(r => setTimeout(r, 1500)).then(init))
    .catch(e => { starting = null; throw e; });
  return starting;
}
const ready = ensureReady();
ready.catch(() => {});

/* ---------- helpers ---------- */
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, 64);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}
function checkPassword(pw, stored) {
  const [, saltHex, keyHex] = String(stored).split("$");
  if (!saltHex || !keyHex) return false;
  const key = crypto.scryptSync(String(pw), Buffer.from(saltHex, "hex"), 64);
  return crypto.timingSafeEqual(key, Buffer.from(keyHex, "hex"));
}
/* signed session tokens kept in an HttpOnly cookie */
function makeToken(payload, days) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + days * 864e5 })).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}
function readToken(tok) {
  if (!tok || !tok.includes(".")) return null;
  const [body, sig] = tok.split(".");
  const good = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp > Date.now() ? p : null; }
  catch { return null; }
}
function cookies(req) {
  const out = {};
  (req.headers.cookie || "").split(";").forEach(c => {
    const i = c.indexOf("="); if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return out;
}
function setCookie(res, name, value, days) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${Math.round(days * 86400)}`];
  if (COOKIE_SECURE) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}
const clearCookie = (res, name) => setCookie(res, name, "", 0);
const clean = (v, max = 500) => String(v ?? "").trim().slice(0, max);
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const toId = v => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };
/* lets route handlers be async: errors go to the error handler at the bottom */
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* who is logged in */
async function currentUser(req) {
  const p = readToken(cookies(req).dissrj_user);
  if (!p || p.role !== "user") return null;
  const u = await db.get("SELECT id,name,email,institution,phone,status FROM users WHERE id=?", p.id);
  return u && u.status === "active" ? u : null;
}
async function currentAdmin(req) {
  const p = readToken(cookies(req).dissrj_admin);
  if (!p || p.role !== "admin") return null;
  return (await db.get("SELECT id,username,name,role,unlocked_until FROM admins WHERE id=?", p.id)) || null;
}
const needAdmin = h(async (req, res, next) => {
  const a = await currentAdmin(req);
  if (!a) return res.status(401).json({ error: "Editor login required." });
  req.admin = a; next();
});
const needOwner = h(async (req, res, next) => {
  const a = await currentAdmin(req);
  if (!a) return res.status(401).json({ error: "Editor login required." });
  if (a.role !== "owner") return res.status(403).json({ error: "Only the chief editor can do this." });
  req.admin = a; next();
});
/* owner actions also need a fresh OTP check (unlocked for 10 minutes) */
const unlockLeft = a => Math.max(0, Number(a.unlocked_until || 0) - Date.now());
function needUnlocked(req, res, next) {
  needOwner(req, res, () => {
    if (unlockLeft(req.admin) > 0) return next();
    res.status(403).json({ error: "Please verify with the OTP sent to the registered mobile first.", locked: true });
  });
}

/* ---------- email (optional): Gmail or any SMTP server ---------- */
const mailReady = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);
let mailer = null;
async function sendMail(to, subject, text) {
  if (!mailReady() || !to) return false;
  if (!mailer) mailer = require("nodemailer").createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com", port: Number(process.env.SMTP_PORT || 465),
    secure: Number(process.env.SMTP_PORT || 465) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await mailer.sendMail({ from: `"DISSRJ" <${process.env.SMTP_USER}>`, to, subject, text });
  return true;
}
const emailHint = e => e.replace(/^(.{2})[^@]*(@.*)$/, "$1***$2");

/* ---------- OTP by SMS to the authorized mobile (and email, if set up) ---------- */
const phoneHint = () => "******" + OWNER_PHONE.slice(-4);
const smsReady = () => ["fast2sms", "msg91"].includes((process.env.SMS_PROVIDER || "").toLowerCase()) && !!process.env.SMS_API_KEY;
const otpHash = code => crypto.createHmac("sha256", SECRET).update(String(code)).digest("hex");
async function sendSms(code) {
  const provider = (process.env.SMS_PROVIDER || "console").toLowerCase(), key = process.env.SMS_API_KEY || "";
  if (provider === "fast2sms") {
    /* SMS_ROUTE=otp (default, needs Fast2SMS website verification) or q (Quick SMS, works without it) */
    const url = (process.env.SMS_ROUTE || "otp").toLowerCase() === "q"
      ? `https://www.fast2sms.com/dev/bulkV2?route=q&message=${encodeURIComponent(`${code} is your DISSRJ editor OTP. It is valid for 5 minutes. Do not share it.`)}&flash=0&numbers=${OWNER_PHONE}`
      : `https://www.fast2sms.com/dev/bulkV2?route=otp&variables_values=${code}&flash=0&numbers=${OWNER_PHONE}`;
    const r = await fetch(url, { headers: { authorization: key } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.return === false) throw new Error(JSON.stringify(d.message || d));
    return;
  }
  if (provider === "msg91") {
    const url = `https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(process.env.SMS_TEMPLATE_ID || "")}&mobile=91${OWNER_PHONE}&otp=${code}`;
    const r = await fetch(url, { method: "POST", headers: { authkey: key, "Content-Type": "application/json" }, body: "{}" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.type === "error") throw new Error(JSON.stringify(d.message || d));
    return;
  }
  // no SMS service set up yet: the code is printed in the server log instead
  console.log(`  [OTP] ${code} for ${phoneHint()}  (SMS_PROVIDER not set, so no SMS was sent)`);
}
async function issueOtp(purpose, detail) {
  const now = Date.now();
  const local = !process.env.VERCEL && process.env.NODE_ENV !== "production";
  if (!smsReady() && !mailReady() && !local) return { status: 503, error:
    "OTP cannot be sent: no SMS or email service is set up yet. In Vercel → Settings → Environment Variables add SMS_PROVIDER and SMS_API_KEY (Fast2SMS or MSG91), or SMTP_USER and SMTP_PASS (a Gmail address and its app password), then redeploy." };
  const s = await db.get("SELECT MAX(created) AS last, COUNT(*)::int AS n FROM otps WHERE created > ?", now - 3600e3);
  if (s.last && now - Number(s.last) < 60e3) return { status: 429, error: "Please wait one minute before asking for another OTP." };
  if (s.n >= 6) return { status: 429, error: "Too many OTPs this hour. Please try again later." };
  const code = String(crypto.randomInt(100000, 1000000));
  const to = [], fails = [];
  if (smsReady() || (!mailReady() && local)) {
    try { await sendSms(code); to.push(phoneHint()); }
    catch (e) { console.error("  ✖ OTP SMS failed:", e.message); fails.push("SMS: " + e.message.slice(0, 200)); }
  }
  if (mailReady() && OWNER_EMAIL) {
    try { await sendMail(OWNER_EMAIL, `${code} is your DISSRJ editor OTP`, `Your DISSRJ editor OTP is ${code}.\nIt is valid for 5 minutes. Do not share it with anyone.\n\nIf you did not ask for it, someone tried to change the editor login; you can ignore this email.`); to.push(emailHint(OWNER_EMAIL)); }
    catch (e) { console.error("  ✖ OTP email failed:", e.message); fails.push("Email: " + e.message.slice(0, 200)); }
  }
  if (!to.length) return { status: 502, error: "Could not send the OTP." + (detail ? " " + fails.join(" | ") : " Please check the SMS / email settings.") };
  await db.run("UPDATE otps SET used=1 WHERE purpose=? AND used=0", purpose);
  await db.run("INSERT INTO otps(purpose,code_hash,expires,created) VALUES(?,?,?,?)", purpose, otpHash(code), now + 5 * 60e3, now);
  await db.run("DELETE FROM otps WHERE created < ?", now - 7 * 864e5);
  return { sent: true, to: to.join(" and ") };
}
async function useOtp(purpose, code) {
  const o = await db.get("SELECT * FROM otps WHERE purpose=? AND used=0 ORDER BY id DESC LIMIT 1", purpose);
  if (!o || Number(o.expires) < Date.now()) return "The OTP has expired. Please ask for a new one.";
  if (o.tries >= 5) { await db.run("UPDATE otps SET used=1 WHERE id=?", o.id); return "Too many wrong tries. Please ask for a new OTP."; }
  const given = otpHash(String(code || "").replace(/\D/g, ""));
  if (!crypto.timingSafeEqual(Buffer.from(given), Buffer.from(o.code_hash))) {
    await db.run("UPDATE otps SET tries=tries+1 WHERE id=?", o.id); return "Wrong OTP.";
  }
  await db.run("UPDATE otps SET used=1 WHERE id=?", o.id);
  return null;
}

/* login throttle: 10 wrong tries per 15 min per IP (kept in the database, so it works on Vercel too) */
async function throttle(key) {
  const now = Date.now();
  let t = await db.get("SELECT n, until FROM throttle WHERE key=?", key);
  if (!t || Number(t.until) < now) t = { n: 0, until: now + 15 * 60e3 };
  return {
    blocked: t.n >= 10,
    fail: () => db.run("INSERT INTO throttle(key,n,until) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET n=excluded.n, until=excluded.until", key, t.n + 1, Number(t.until)),
    ok: () => db.run("DELETE FROM throttle WHERE key=?", key),
  };
}

/* paper fields a visitor may see */
const HAS_FILE = "CASE WHEN file_upload IS NOT NULL AND file_size>0 THEN 1 ELSE 0 END AS has_file";
const PUBLIC_COLS = `id,title,authors,affiliation,abstract,keywords,subject,language,paper_type,
  volume,issue_no,period,year,pages,doi,sort_order,views,downloads,created_at,file_size,${HAS_FILE}`;
const PAPER_FIELDS = ["title", "authors", "affiliation", "abstract", "keywords", "subject", "language",
  "paper_type", "volume", "issue_no", "period", "year", "pages", "doi", "sort_order", "status"];
const niceName = p => "DISSRJ_" + (p.title.replace(/[^\w\s-]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "paper") + ".pdf";

/* ---------- app ---------- */
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", true);
app.use((req, res, next) => { res.set("X-Content-Type-Options", "nosniff"); next(); });
/* set-up check: open /api/health to see what is missing (shows yes/no and setting names, never values) */
app.get("/api/health", async (req, res) => {
  const env = process.env, dbVars = Object.keys(env).filter(k => /^postgres(ql)?:\/\//.test(env[k] || "")).sort();
  const out = {
    database_address_found: !!databaseUrl(), database_settings_seen: dbVars,
    ADMIN_ID_set: !!env.ADMIN_ID, ADMIN_PASSWORD_set: !!env.ADMIN_PASSWORD, owner_email_for_otp: OWNER_EMAIL ? emailHint(OWNER_EMAIL) : "",
    otp_by_sms_ready: smsReady(), otp_by_email_ready: mailReady(), on_vercel: !!env.VERCEL,
  };
  try {
    await ensureReady(); out.database_connected = true;
    out.editor_account_exists = !!(await db.get("SELECT 1 AS x FROM admins LIMIT 1"));
    out.status = out.editor_account_exists ? "OK: the website is set up."
      : (smsReady() || mailReady()) ? "OK: now open Editor Login and create the chief editor ID and password with the OTP."
      : "ALMOST: add SMTP_USER and SMTP_PASS (or ADMIN_ID and ADMIN_PASSWORD) in Vercel, redeploy, then open Editor Login.";
  }
  catch (e) { out.database_connected = false; out.status = "NOT READY: " + e.message; }
  res.set("Cache-Control", "no-store").json(out);
});
/* until the database is connected, visitors still see the built-in Jan–Mar 2026 papers (abstracts only) */
const SEED = (() => { try { return require("./seed/papers.json").map((p, i) => ({ id: i + 1, title: p.title, authors: p.authors,
  affiliation: p.affiliation || "", abstract: p.abstract || "", keywords: p.keywords || "", subject: p.subject || "", language: p.language || "",
  paper_type: p.paper_type || "", volume: p.volume || "", issue_no: p.issue_no || "", period: p.period || "", year: p.year || "",
  pages: p.pages || "", doi: "", sort_order: p.sort_order || 0, views: 0, downloads: 0, created_at: "", file_size: 0, has_file: 0, status: "published" })); }
  catch { return []; } })();
function offline(req, res) {
  const P = req.path;
  if (req.method === "GET" && P === "/api/auth/me") return res.json({ user: null, admin: false, offline: true });
  if (req.method === "GET" && (P === "/api/settings")) return res.json({});
  if (req.method === "GET" && P === "/api/covers") return res.json({ covers: [] });
  if (req.method === "GET" && P === "/api/admin/phone-hint") return res.json({ phoneHint: phoneHint() });
  if (req.method === "GET" && P === "/api/issues") {
    const g = {}; for (const p of SEED) { const k = [p.volume, p.issue_no, p.period, p.year].join("|"); (g[k] = g[k] || { volume: p.volume, issue_no: p.issue_no, period: p.period, year: p.year, count: 0 }).count++; }
    return res.json({ issues: Object.values(g) });
  }
  if (req.method === "GET" && P === "/api/papers") {
    const q = clean(req.query.q, 100).toLowerCase();
    let list = SEED.filter(p => !q || (p.title + " " + p.authors + " " + p.keywords + " " + p.abstract).toLowerCase().includes(q));
    if (req.query.volume) list = list.filter(p => p.volume === req.query.volume);
    if (req.query.issue) list = list.filter(p => p.issue_no === req.query.issue);
    if (req.query.subject) list = list.filter(p => p.subject === req.query.subject);
    return res.json({ papers: list });
  }
  const m = req.method === "GET" && P.match(/^\/api\/papers\/(\d+)$/);
  if (m) { const p = SEED.find(x => x.id === Number(m[1])); return p ? res.json({ paper: p, canDownload: false }) : res.status(404).json({ error: "Paper not found." }); }
  return null;
}
/* wait for the database before answering */
app.use((req, res, next) => {
  if (req.path === "/api/health") return next();
  ensureReady().then(() => next(), e => {
    console.error("  ✖", e.message);
    if (!req.path.startsWith("/api/")) return next();
    if (offline(req, res) !== null) return;
    const forEditor = req.path.startsWith("/api/admin/");
    res.status(503).json({ error: forEditor ? "The website is not set up yet: " + e.message
      : "Login, downloads and paper submission are not available just now. Please try again later.", setup: e.message });
  });
});
app.use(express.json({ limit: "1mb" }));

/* ===== reader accounts ===== */
app.post("/api/auth/register", h(async (req, res) => {
  const name = clean(req.body.name, 120), email = clean(req.body.email, 200).toLowerCase();
  const password = String(req.body.password || "");
  if (!name || !emailOk(email)) return res.status(400).json({ error: "Please enter your name and a valid email." });
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters." });
  if (await db.get("SELECT 1 AS x FROM users WHERE lower(email)=?", email))
    return res.status(409).json({ error: "This email is already registered. Please log in." });
  const { row } = await db.run("INSERT INTO users(name,email,password_hash,institution,phone) VALUES(?,?,?,?,?) RETURNING id",
    name, email, hashPassword(password), clean(req.body.institution, 200), clean(req.body.phone, 30));
  setCookie(res, "dissrj_user", makeToken({ role: "user", id: row.id }, 30), 30);
  res.json({ user: { id: row.id, name, email } });
}));

app.post("/api/auth/login", h(async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase(), password = String(req.body.password || "");
  const th = await throttle("u:" + req.ip);
  if (th.blocked) return res.status(429).json({ error: "Too many attempts. Please try again in 15 minutes." });
  const u = await db.get("SELECT * FROM users WHERE lower(email)=?", email);
  if (!u || !checkPassword(password, u.password_hash)) { await th.fail(); return res.status(401).json({ error: "Wrong email or password." }); }
  if (u.status !== "active") return res.status(403).json({ error: "Your account is blocked. Please contact the editor." });
  await th.ok();
  await db.run(`UPDATE users SET last_login=${NOW} WHERE id=?`, u.id);
  setCookie(res, "dissrj_user", makeToken({ role: "user", id: u.id }, 30), 30);
  res.json({ user: { id: u.id, name: u.name, email: u.email } });
}));

app.post("/api/auth/logout", (req, res) => { clearCookie(res, "dissrj_user"); res.json({ ok: true }); });
app.get("/api/auth/me", h(async (req, res) => res.json({ user: await currentUser(req), admin: !!(await currentAdmin(req)) })));

app.post("/api/auth/password", h(async (req, res) => {
  const u = await currentUser(req);
  if (!u) return res.status(401).json({ error: "Please log in." });
  const row = await db.get("SELECT password_hash FROM users WHERE id=?", u.id);
  if (!checkPassword(req.body.current || "", row.password_hash)) return res.status(400).json({ error: "Current password is wrong." });
  if (String(req.body.password || "").length < 6) return res.status(400).json({ error: "New password must be at least 6 characters." });
  await db.run("UPDATE users SET password_hash=? WHERE id=?", hashPassword(req.body.password), u.id);
  res.json({ ok: true });
}));

/* ===== public paper data (abstract only, no file) ===== */
app.get("/api/papers", h(async (req, res) => {
  const where = ["status='published'"], args = [];
  if (req.query.q) {
    where.push("(title ILIKE ? OR authors ILIKE ? OR keywords ILIKE ? OR abstract ILIKE ?)");
    const q = `%${clean(req.query.q, 100).replace(/[\\%_]/g, "\\$&")}%`; args.push(q, q, q, q);
  }
  if (req.query.volume) { where.push("volume=?"); args.push(clean(req.query.volume)); }
  if (req.query.issue) { where.push("issue_no=?"); args.push(clean(req.query.issue)); }
  if (req.query.subject) { where.push("subject=?"); args.push(clean(req.query.subject)); }
  res.json({ papers: await db.all(`SELECT ${PUBLIC_COLS} FROM papers WHERE ${where.join(" AND ")} ${ORDER}`, ...args) });
}));

app.get("/api/issues", h(async (req, res) => {
  res.json({ issues: await db.all(`SELECT volume, issue_no, period, year, COUNT(*)::int AS count
    FROM papers WHERE status='published' GROUP BY volume, issue_no, period, year
    ORDER BY ${NUM("year")} DESC NULLS LAST, ${NUM("issue_no")} DESC NULLS LAST`) });
}));

app.get("/api/papers/:id", h(async (req, res) => {
  const id = toId(req.params.id);
  const p = id && await db.get(`SELECT ${PUBLIC_COLS} FROM papers WHERE id=? AND status='published'`, id);
  if (!p) return res.status(404).json({ error: "Paper not found." });
  await db.run("UPDATE papers SET views=views+1 WHERE id=?", p.id);
  res.json({ paper: p, canDownload: !!((await currentUser(req)) || (await currentAdmin(req))) });
}));

/* ===== full paper: registered readers (or editors) only ===== */
async function paperForReader(req, res) {
  const user = await currentUser(req), admin = await currentAdmin(req);
  const id = toId(req.params.id);
  const p = id && await db.get("SELECT id,title,status,file_upload,file_size,original_name FROM papers WHERE id=?", id);
  if (!p || (p.status !== "published" && !admin)) { res.status(404).json({ error: "Paper not found." }); return null; }
  if (!user && !admin) { res.status(401).json({ error: "Please log in with your registered email to download.", login: `/#login?next=paper/${p.id}` }); return null; }
  if (!p.file_upload) { res.status(404).json({ error: "The PDF for this paper has not been uploaded yet." }); return null; }
  return { p, user };
}
async function logDownload(p, user, req) {
  if (!user) return;
  await db.run("INSERT INTO downloads(paper_id,user_id,who,ip) VALUES(?,?,?,?)", p.id, user.id, user.email, req.ip);
  await db.run("UPDATE papers SET downloads=downloads+1 WHERE id=?", p.id);
}
/* the page fetches the PDF in parts: first this, then each part */
app.get("/api/papers/:id/file", h(async (req, res) => {
  const r = await paperForReader(req, res); if (!r) return;
  const { n } = await db.get("SELECT COUNT(*)::int AS n FROM pdf_parts WHERE paper_id=? AND upload=?", r.p.id, r.p.file_upload);
  if (req.query.log === "1") await logDownload(r.p, r.user, req);
  res.set("Cache-Control", "private, no-store").json({ name: niceName(r.p), size: r.p.file_size, parts: n });
}));
app.get("/api/papers/:id/file/:part", h(async (req, res) => {
  const r = await paperForReader(req, res); if (!r) return;
  const row = await db.get("SELECT data FROM pdf_parts WHERE paper_id=? AND upload=? AND part=?", r.p.id, r.p.file_upload, Number(req.params.part) | 0);
  if (!row) return res.status(404).json({ error: "Part not found." });
  res.set({ "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store" }).send(Buffer.from(row.data));
}));
/* direct link (works for any size on a normal server; on Vercel up to 4.5 MB) */
app.get("/api/papers/:id/download", h(async (req, res) => {
  if (!(await currentUser(req)) && !(await currentAdmin(req))) return res.redirect(`/#login?next=paper/${toId(req.params.id)}`);
  const r = await paperForReader(req, res); if (!r) return;
  const inline = req.query.view === "1";
  if (!inline) await logDownload(r.p, r.user, req);
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${niceName(r.p)}"`,
    "Cache-Control": "private, no-store",
  });
  const { n } = await db.get("SELECT COUNT(*)::int AS n FROM pdf_parts WHERE paper_id=? AND upload=?", r.p.id, r.p.file_upload);
  for (let i = 0; i < n; i++) {
    const row = await db.get("SELECT data FROM pdf_parts WHERE paper_id=? AND upload=? AND part=?", r.p.id, r.p.file_upload, i);
    res.write(Buffer.from(row.data));
  }
  res.end();
}));

/* ===== editors ===== */
app.post("/api/admin/login", h(async (req, res) => {
  const th = await throttle("a:" + req.ip);
  if (th.blocked) return res.status(429).json({ error: "Too many attempts. Please try again in 15 minutes." });
  const a = await db.get("SELECT * FROM admins WHERE lower(username)=lower(?)", clean(req.body.username, 100));
  if (!a && !(await db.get("SELECT 1 AS x FROM admins LIMIT 1"))) return res.status(409).json({ error: "No editor account yet. Use “Create the chief editor login” below, with the OTP." });
  if (!a || !checkPassword(req.body.password || "", a.password_hash)) { await th.fail(); return res.status(401).json({ error: "Wrong editor ID or password." }); }
  await th.ok();
  setCookie(res, "dissrj_admin", makeToken({ role: "admin", id: a.id }, 1), 1);
  res.json({ admin: { username: a.username } });
}));
app.post("/api/admin/logout", (req, res) => { clearCookie(res, "dissrj_admin"); res.json({ ok: true }); });
app.get("/api/admin/me", needAdmin, (req, res) => {
  const { id, username, name, role } = req.admin;
  res.json({ admin: { id, username, name, role }, phoneHint: [smsReady() || !mailReady() ? phoneHint() : "", mailReady() && OWNER_EMAIL ? emailHint(OWNER_EMAIL) : ""].filter(Boolean).join(" / "), unlockedUntil: role === "owner" ? unlockLeft(req.admin) : 0 });
});
app.get("/api/admin/phone-hint", h(async (req, res) => res.json({ phoneHint: [smsReady() || !mailReady() ? phoneHint() : "", mailReady() && OWNER_EMAIL ? emailHint(OWNER_EMAIL) : ""].filter(Boolean).join(" / "),
  setup: !(await db.get("SELECT 1 AS x FROM admins LIMIT 1")) })));
app.post("/api/admin/password", needAdmin, h(async (req, res) => {
  if (req.admin.role === "owner") return res.status(403).json({ error: "The chief editor changes login details in “Members & Login”, with an OTP." });
  const row = await db.get("SELECT password_hash FROM admins WHERE id=?", req.admin.id);
  if (!checkPassword(req.body.current || "", row.password_hash)) return res.status(400).json({ error: "Current password is wrong." });
  if (String(req.body.password || "").length < 8) return res.status(400).json({ error: "New password must be at least 8 characters." });
  await db.run("UPDATE admins SET password_hash=? WHERE id=?", hashPassword(req.body.password), req.admin.id);
  res.json({ ok: true });
}));

/* ===== OTP-protected: chief editor's login, editor members, forgotten password ===== */
app.post("/api/admin/otp", needOwner, h(async (req, res) => {
  const { status = 200, ...r } = await issueOtp("secure", true); res.status(status).json(r);
}));
app.post("/api/admin/otp/verify", needOwner, h(async (req, res) => {
  const err = await useOtp("secure", req.body.otp);
  if (err) return res.status(400).json({ error: err });
  await db.run("UPDATE admins SET unlocked_until=? WHERE id=?", Date.now() + 10 * 60e3, req.admin.id);
  res.json({ ok: true, unlockedUntil: 10 * 60e3 });
}));
/* forgot ID/password: OTP to the authorized mobile, no login needed */
app.post("/api/admin/reset/otp", h(async (req, res) => {
  const { status = 200, ...r } = await issueOtp("reset"); res.status(status).json(r);
}));
app.post("/api/admin/reset", h(async (req, res) => {
  const th = await throttle("r:" + req.ip);
  if (th.blocked) return res.status(429).json({ error: "Too many attempts. Please try again in 15 minutes." });
  const username = clean(req.body.username, 60), pw = String(req.body.password || "");
  if (pw.length < 8) return res.status(400).json({ error: "New password must be at least 8 characters." });
  const err = await useOtp("reset", req.body.otp);
  if (err) { await th.fail(); return res.status(400).json({ error: err }); }
  const owner = await db.get("SELECT id FROM admins WHERE role='owner'");
  if (!owner) {           /* first time: create the chief editor */
    if (!username) { return res.status(400).json({ error: "Enter the editor ID you want." }); }
    await db.run("INSERT INTO admins(username,password_hash,name,role) VALUES(?,?,?,'owner')", username, hashPassword(pw), "Chief Editor");
    await th.ok(); return res.json({ ok: true, created: true });
  }
  if (username && await db.get("SELECT 1 AS x FROM admins WHERE lower(username)=lower(?) AND id<>?", username, owner.id))
    return res.status(409).json({ error: "That editor ID is already used by a member." });
  await db.run("UPDATE admins SET password_hash=? WHERE id=?", hashPassword(pw), owner.id);
  if (username) await db.run("UPDATE admins SET username=? WHERE id=?", username, owner.id);
  await th.ok(); res.json({ ok: true });
}));
app.post("/api/admin/account", needUnlocked, h(async (req, res) => {
  const username = clean(req.body.username, 60), pw = String(req.body.password || "");
  if (!username && !pw) return res.status(400).json({ error: "Enter a new editor ID or a new password." });
  if (pw && pw.length < 8) return res.status(400).json({ error: "New password must be at least 8 characters." });
  if (username && await db.get("SELECT 1 AS x FROM admins WHERE lower(username)=lower(?) AND id<>?", username, req.admin.id))
    return res.status(409).json({ error: "That editor ID is already used by a member." });
  if (username) await db.run("UPDATE admins SET username=? WHERE id=?", username, req.admin.id);
  if (pw) await db.run("UPDATE admins SET password_hash=? WHERE id=?", hashPassword(pw), req.admin.id);
  res.json({ ok: true });
}));
app.get("/api/admin/members", needOwner, h(async (req, res) => {
  res.json({ members: await db.all("SELECT id,username,name,role,created_at FROM admins ORDER BY (role='owner') DESC, id") });
}));
app.post("/api/admin/members", needUnlocked, h(async (req, res) => {
  const name = clean(req.body.name, 120), username = clean(req.body.username, 60), pw = String(req.body.password || "");
  if (!name || !username || pw.length < 8) return res.status(400).json({ error: "Name, editor ID and a password of 8+ characters are required." });
  if (await db.get("SELECT 1 AS x FROM admins WHERE lower(username)=lower(?)", username)) return res.status(409).json({ error: "That editor ID is already used." });
  await db.run("INSERT INTO admins(username,password_hash,name,role) VALUES(?,?,?,'editor')", username, hashPassword(pw), name);
  res.json({ ok: true });
}));
app.post("/api/admin/members/:id/password", needUnlocked, h(async (req, res) => {
  const m = await db.get("SELECT role FROM admins WHERE id=?", toId(req.params.id));
  if (!m || m.role === "owner") return res.status(404).json({ error: "Member not found." });
  if (String(req.body.password || "").length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
  await db.run("UPDATE admins SET password_hash=? WHERE id=?", hashPassword(req.body.password), toId(req.params.id));
  res.json({ ok: true });
}));
app.post("/api/admin/members/:id/remove", needUnlocked, h(async (req, res) => {
  const m = await db.get("SELECT role FROM admins WHERE id=?", toId(req.params.id));
  if (!m || m.role === "owner") return res.status(404).json({ error: "Member not found." });
  await db.run("DELETE FROM admins WHERE id=?", toId(req.params.id));
  res.json({ ok: true });
}));

/* ===== site details & editorial board, editable in the Editor Panel ===== */
const SETTING_KEYS = ["issn", "impact", "ugc", "volume", "currentIssue", "publisher", "chiefEditor", "editor",
  "email", "phone", "whatsapp", "address", "feeIndia", "feeForeign", "feeHard"];
async function readSettings() {
  const s = {};
  for (const r of await db.all("SELECT key,value FROM settings")) { try { s[r.key] = JSON.parse(r.value); } catch {} }
  return s;
}
app.get("/api/settings", h(async (req, res) => res.json(await readSettings())));
app.put("/api/admin/settings", needAdmin, h(async (req, res) => {
  const put = (k, v) => db.run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", k, v);
  if (req.body.config && typeof req.body.config === "object") {
    const cfg = {};
    for (const k of SETTING_KEYS) if (req.body.config[k] !== undefined) cfg[k] = clean(req.body.config[k], 300);
    await put("config", JSON.stringify(cfg));
  }
  if (Array.isArray(req.body.board)) {
    const board = req.body.board.slice(0, 80).map(b => ({ role: clean(b.role, 80), name: clean(b.name, 120), aff: clean(b.aff, 250), lead: !!b.lead }))
      .filter(b => b.name);
    await put("board", JSON.stringify(board));
  }
  if (req.body.archiveFrom !== undefined) {
    const y = parseInt(req.body.archiveFrom, 10);
    if (y >= 1990 && y <= 2100) await put("archiveFrom", JSON.stringify(y));
  }
  res.json({ ok: true, settings: await readSettings() });
}));

app.get("/api/admin/stats", needAdmin, h(async (req, res) => {
  res.json(await db.get(`SELECT (SELECT COUNT(*)::int FROM papers) AS papers, (SELECT COUNT(*)::int FROM users) AS users,
    (SELECT COUNT(*)::int FROM downloads) AS downloads, (SELECT COALESCE(SUM(views),0)::int FROM papers) AS views,
    (SELECT COUNT(*)::int FROM submissions WHERE status='received') AS new_submissions`));
}));

/* ===== papers (details as JSON; the PDF is sent separately in parts) ===== */
function paperValues(body) {
  const v = {};
  for (const f of PAPER_FIELDS) if (body[f] !== undefined) v[f] = clean(body[f], f === "abstract" ? 20000 : 1000);
  if (v.sort_order !== undefined) v.sort_order = parseInt(v.sort_order, 10) || 0;
  if (v.status !== undefined && !["published", "draft"].includes(v.status)) v.status = "published";
  return v;
}
app.get("/api/admin/papers", needAdmin, h(async (req, res) => {
  res.json({ papers: await db.all(`SELECT id,title,authors,affiliation,abstract,keywords,subject,language,paper_type,volume,issue_no,
    period,year,pages,doi,sort_order,status,original_name,file_size,views,downloads,created_at,updated_at,${HAS_FILE} FROM papers ${ORDER}`) });
}));
app.post("/api/admin/papers", needAdmin, h(async (req, res) => {
  const v = paperValues(req.body);
  if (!v.title || !v.authors) return res.status(400).json({ error: "Title and author(s) are required." });
  const cols = Object.keys(v);
  const { row } = await db.run(`INSERT INTO papers(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")}) RETURNING id`, ...cols.map(c => v[c]));
  res.json({ id: row.id });
}));
app.put("/api/admin/papers/:id", needAdmin, h(async (req, res) => {
  const id = toId(req.params.id);
  if (!id || !(await db.get("SELECT 1 AS x FROM papers WHERE id=?", id))) return res.status(404).json({ error: "Paper not found." });
  const v = paperValues(req.body);
  if (v.title === "" || v.authors === "") return res.status(400).json({ error: "Title and author(s) are required." });
  const cols = Object.keys(v);
  if (cols.length) await db.run(`UPDATE papers SET ${cols.map(c => c + "=?").join(",")}, updated_at=${NOW} WHERE id=?`, ...cols.map(c => v[c]), id);
  res.json({ ok: true });
}));
/* PDF upload, one part (≤ 3 MB) per request: ?upload=<random id>&part=<0..>&total=<parts>&name=<file name> */
app.put("/api/admin/papers/:id/pdf", needAdmin, express.raw({ type: "application/octet-stream", limit: CHUNK + 1024 }), h(async (req, res) => {
  const id = toId(req.params.id), upload = String(req.query.upload || ""), part = Number(req.query.part), total = Number(req.query.total);
  const maxParts = Math.ceil(MAX_MB * 1024 * 1024 / CHUNK);
  if (!id || !(await db.get("SELECT 1 AS x FROM papers WHERE id=?", id))) return res.status(404).json({ error: "Paper not found." });
  if (!/^[a-f0-9]{16,64}$/.test(upload) || !Number.isInteger(part) || !Number.isInteger(total) || part < 0 || part >= total)
    return res.status(400).json({ error: "Bad upload request." });
  if (total > maxParts) return res.status(400).json({ error: `PDF must be smaller than ${MAX_MB} MB.` });
  const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!data.length) return res.status(400).json({ error: "Empty file part." });
  if (part === 0 && data.subarray(0, 5).toString() !== "%PDF-") return res.status(400).json({ error: "That file is not a valid PDF." });
  await db.run(`INSERT INTO pdf_parts(paper_id,upload,part,data,created) VALUES(?,?,?,?,?)
    ON CONFLICT(paper_id,upload,part) DO UPDATE SET data=excluded.data`, id, upload, part, data, Date.now());
  if (part < total - 1) return res.json({ ok: true, part });
  /* last part: check all parts arrived, then switch the paper to the new PDF */
  const s = await db.get("SELECT COUNT(*)::int AS n, COALESCE(SUM(length(data)),0)::int AS size FROM pdf_parts WHERE paper_id=? AND upload=?", id, upload);
  if (s.n !== total) return res.status(400).json({ error: "Some parts of the PDF did not arrive. Please upload it again." });
  if (s.size > MAX_MB * 1024 * 1024) {
    await db.run("DELETE FROM pdf_parts WHERE paper_id=? AND upload=?", id, upload);
    return res.status(400).json({ error: `PDF must be smaller than ${MAX_MB} MB.` });
  }
  await db.run(`UPDATE papers SET file_upload=?, file_size=?, original_name=?, updated_at=${NOW} WHERE id=?`, upload, s.size, clean(req.query.name, 200), id);
  await db.run("DELETE FROM pdf_parts WHERE paper_id=? AND upload<>?", id, upload);
  /* tidy up uploads that were never finished */
  await db.run("DELETE FROM pdf_parts p USING papers x WHERE x.id=p.paper_id AND p.created < ? AND p.upload IS DISTINCT FROM x.file_upload", Date.now() - 864e5);
  res.json({ ok: true, done: true, size: s.size });
}));
app.delete("/api/admin/papers/:id", needAdmin, h(async (req, res) => {
  const { count } = await db.run("DELETE FROM papers WHERE id=?", toId(req.params.id));
  if (!count) return res.status(404).json({ error: "Paper not found." });
  res.json({ ok: true });
}));

/* ===== paper submissions: authors log in, fill the form and upload their paper ===== */
const SUB_STATUS = ["received", "under_review", "revision", "accepted", "rejected", "published"];
const SUB_FIELDS = { name: 120, email: 200, mobile: 30, designation: 120, institution: 300, coauthors: 300, subject: 120,
  language: 40, title: 400, paper_type: 80, abstract: 5000 };
const fileKind = (name, head) => {
  if (/\.pdf$/i.test(name) && head.subarray(0, 5).toString() === "%PDF-") return "pdf";
  if (/\.docx$/i.test(name) && head[0] === 0x50 && head[1] === 0x4b) return "docx";
  if (/\.doc$/i.test(name) && head.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) return "doc";
  return null;
};
async function needUser(req, res) {
  const u = await currentUser(req);
  if (!u) res.status(401).json({ error: "Please log in to submit a paper.", login: "/#login?next=submit" });
  return u;
}
app.post("/api/submissions", express.json({ limit: "200kb" }), h(async (req, res) => {
  const u = await needUser(req, res); if (!u) return;
  const v = {}; for (const [k, max] of Object.entries(SUB_FIELDS)) v[k] = clean(req.body[k], max);
  v.email = (v.email || u.email).toLowerCase(); v.name = v.name || u.name;
  if (!v.name || !emailOk(v.email) || !v.title || !v.mobile || !v.institution || !v.subject)
    return res.status(400).json({ error: "Please fill in all required (*) fields." });
  const { n } = await db.get(`SELECT COUNT(*)::int AS n FROM submissions WHERE user_id=? AND created_at > to_char(now() AT TIME ZONE 'UTC' - interval '1 day','YYYY-MM-DD HH24:MI:SS')`, u.id);
  if (n >= 10) return res.status(429).json({ error: "You have submitted many papers today. Please try again tomorrow or contact the editor." });
  const cols = Object.keys(v);
  const { row } = await db.run(`INSERT INTO submissions(user_id,${cols.join(",")}) VALUES(?,${cols.map(() => "?").join(",")}) RETURNING id`, u.id, ...cols.map(c => v[c]));
  const code = `DISSRJ-${new Date().getFullYear()}-${String(row.id).padStart(4, "0")}`;
  await db.run("UPDATE submissions SET code=? WHERE id=?", code, row.id);
  res.json({ id: row.id, code });
}));
app.put("/api/submissions/:id/file", express.raw({ type: "application/octet-stream", limit: CHUNK + 1024 }), h(async (req, res) => {
  const u = await needUser(req, res); if (!u) return;
  const id = toId(req.params.id), upload = String(req.query.upload || ""), part = Number(req.query.part), total = Number(req.query.total);
  const sub = id && await db.get("SELECT * FROM submissions WHERE id=? AND user_id=?", id, u.id);
  if (!sub) return res.status(404).json({ error: "Submission not found." });
  if (sub.status !== "uploading") return res.status(400).json({ error: "This paper was already submitted." });
  if (!/^[a-f0-9]{16,64}$/.test(upload) || !Number.isInteger(part) || !Number.isInteger(total) || part < 0 || part >= total)
    return res.status(400).json({ error: "Bad upload request." });
  if (total > Math.ceil(SUB_MAX_MB * 1024 * 1024 / CHUNK)) return res.status(400).json({ error: `File must be smaller than ${SUB_MAX_MB} MB.` });
  const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), name = clean(req.query.name, 200);
  if (!data.length) return res.status(400).json({ error: "Empty file part." });
  if (part === 0 && !fileKind(name, data)) return res.status(400).json({ error: "Please upload a Word (.doc/.docx) or PDF file." });
  await db.run(`INSERT INTO sub_parts(sub_id,upload,part,data,created) VALUES(?,?,?,?,?)
    ON CONFLICT(sub_id,upload,part) DO UPDATE SET data=excluded.data`, id, upload, part, data, Date.now());
  if (part < total - 1) return res.json({ ok: true, part });
  const s2 = await db.get("SELECT COUNT(*)::int AS n, COALESCE(SUM(length(data)),0)::int AS size FROM sub_parts WHERE sub_id=? AND upload=?", id, upload);
  if (s2.n !== total) return res.status(400).json({ error: "Some parts of the file did not arrive. Please submit again." });
  if (s2.size > SUB_MAX_MB * 1024 * 1024) { await db.run("DELETE FROM sub_parts WHERE sub_id=?", id); return res.status(400).json({ error: `File must be smaller than ${SUB_MAX_MB} MB.` }); }
  await db.run(`UPDATE submissions SET file_upload=?, file_name=?, file_size=?, status='received', updated_at=${NOW} WHERE id=?`, upload, name, s2.size, id);
  await db.run("DELETE FROM sub_parts WHERE sub_id=? AND upload<>?", id, upload);
  /* emails, if email is set up (never blocks the submission) */
  const site = (await readSettings()).config || {};
  const editorMail = OWNER_EMAIL || site.email || "";
  sendMail(editorMail, `New paper submission ${sub.code}: ${sub.title.slice(0, 80)}`,
    `New paper submitted on the DISSRJ website.\n\nPaper ID: ${sub.code}\nTitle: ${sub.title}\nAuthor: ${sub.name}\nEmail: ${sub.email}\nMobile: ${sub.mobile}\nInstitution: ${sub.institution}\nSubject: ${sub.subject}\n\nOpen the Editor Panel → Submissions to download the paper and set its status.`).catch(e => console.error("  ✖ submission email:", e.message));
  sendMail(sub.email, `We received your paper – ${sub.code}`,
    `Dear ${sub.name},\n\nThank you for submitting your paper to DISSRJ – Deepak: An International Social Science Research Journal.\n\nPaper ID: ${sub.code}\nTitle: ${sub.title}\n\nYou can follow its status any time: log in on the website and open "Check Paper Status".\n\nEditor, DISSRJ`).catch(e => console.error("  ✖ author email:", e.message));
  res.json({ ok: true, done: true, code: sub.code });
}));
app.get("/api/submissions/mine", h(async (req, res) => {
  const u = await needUser(req, res); if (!u) return;
  res.json({ submissions: await db.all(`SELECT id,code,title,status,note,file_name,created_at,updated_at FROM submissions
    WHERE user_id=? ORDER BY id DESC`, u.id) });
}));
/* editors */
app.get("/api/admin/submissions", needAdmin, h(async (req, res) => {
  res.json({ submissions: await db.all(`SELECT id,code,name,email,mobile,designation,institution,coauthors,subject,language,title,
    paper_type,abstract,file_name,file_size,status,note,created_at,updated_at FROM submissions ORDER BY id DESC LIMIT 500`) });
}));
app.patch("/api/admin/submissions/:id", needAdmin, h(async (req, res) => {
  const id = toId(req.params.id), st = String(req.body.status || "");
  if (st && !SUB_STATUS.includes(st)) return res.status(400).json({ error: "Unknown status." });
  const sub = id && await db.get("SELECT * FROM submissions WHERE id=?", id);
  if (!sub) return res.status(404).json({ error: "Submission not found." });
  await db.run(`UPDATE submissions SET status=?, note=?, updated_at=${NOW} WHERE id=?`, st || sub.status, clean(req.body.note, 2000), id);
  if (st && st !== sub.status) sendMail(sub.email, `Status of your paper ${sub.code}: ${st.replace("_", " ")}`,
    `Dear ${sub.name},\n\nThe status of your paper "${sub.title}" (${sub.code}) is now: ${st.replace("_", " ").toUpperCase()}.${req.body.note ? "\n\nNote from the editor: " + clean(req.body.note, 2000) : ""}\n\nEditor, DISSRJ`).catch(e => console.error("  ✖ status email:", e.message));
  res.json({ ok: true });
}));
app.delete("/api/admin/submissions/:id", needAdmin, h(async (req, res) => {
  await db.run("DELETE FROM submissions WHERE id=?", toId(req.params.id)); res.json({ ok: true });
}));
app.get("/api/admin/submissions/:id/file", needAdmin, h(async (req, res) => {
  const sub = await db.get("SELECT id,code,file_upload,file_name,file_size FROM submissions WHERE id=?", toId(req.params.id));
  if (!sub || !sub.file_upload) return res.status(404).json({ error: "No file for this submission." });
  const { n } = await db.get("SELECT COUNT(*)::int AS n FROM sub_parts WHERE sub_id=? AND upload=?", sub.id, sub.file_upload);
  const ext = (sub.file_name.match(/\.(pdf|docx?)$/i) || [".pdf"])[0].toLowerCase();
  res.set("Cache-Control", "private, no-store").json({ name: `${sub.code}${ext}`, size: sub.file_size, parts: n });
}));
app.get("/api/admin/submissions/:id/file/:part", needAdmin, h(async (req, res) => {
  const sub = await db.get("SELECT id,file_upload FROM submissions WHERE id=?", toId(req.params.id));
  const row = sub && await db.get("SELECT data FROM sub_parts WHERE sub_id=? AND upload=? AND part=?", sub.id, sub.file_upload, Number(req.params.part) | 0);
  if (!row) return res.status(404).json({ error: "Part not found." });
  res.set({ "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store" }).send(Buffer.from(row.data));
}));

/* ===== cover images: editors upload, everyone sees ===== */
const imageMime = b => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? "image/jpeg"
  : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "image/png"
  : b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" ? "image/webp" : null;
app.get("/api/covers", h(async (req, res) => {
  res.set("Cache-Control", "no-store").json({ covers: await db.all("SELECT id,label,is_current,created_at FROM covers ORDER BY is_current DESC, id DESC") });
}));
app.get("/api/covers/:id", h(async (req, res) => {
  const c = await db.get("SELECT mime,data FROM covers WHERE id=?", toId(String(req.params.id).replace(/\.\w+$/, "")));
  if (!c) return res.status(404).json({ error: "Cover not found." });
  res.set({ "Content-Type": c.mime, "Cache-Control": "public, max-age=31536000, immutable" }).send(Buffer.from(c.data));
}));
app.post("/api/admin/covers", needAdmin, express.raw({ type: ["image/*", "application/octet-stream"], limit: CHUNK }), h(async (req, res) => {
  const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), mime = imageMime(data);
  if (!mime) return res.status(400).json({ error: "Please choose a JPG, PNG or WebP image." });
  const cur = req.query.current === "1";
  if (cur) await db.run("UPDATE covers SET is_current=0");
  const { row } = await db.run("INSERT INTO covers(label,mime,data,size,is_current) VALUES(?,?,?,?,?) RETURNING id",
    clean(req.query.label, 200), mime, data, data.length, cur ? 1 : 0);
  res.json({ ok: true, id: row.id });
}));
app.post("/api/admin/covers/:id/current", needAdmin, h(async (req, res) => {
  const id = toId(req.params.id);
  if (!(await db.get("SELECT 1 AS x FROM covers WHERE id=?", id))) return res.status(404).json({ error: "Cover not found." });
  await db.run("UPDATE covers SET is_current=CASE WHEN id=? THEN 1 ELSE 0 END", id);
  res.json({ ok: true });
}));
app.patch("/api/admin/covers/:id", needAdmin, h(async (req, res) => {
  await db.run("UPDATE covers SET label=? WHERE id=?", clean(req.body.label, 200), toId(req.params.id)); res.json({ ok: true });
}));
app.delete("/api/admin/covers/:id", needAdmin, h(async (req, res) => {
  await db.run("DELETE FROM covers WHERE id=?", toId(req.params.id)); res.json({ ok: true });
}));

/* readers */
app.get("/api/admin/users", needAdmin, h(async (req, res) => {
  res.json({ users: await db.all(`SELECT u.id,u.name,u.email,u.institution,u.phone,u.status,u.created_at,u.last_login,
    (SELECT COUNT(*)::int FROM downloads d WHERE d.user_id=u.id) AS downloads FROM users u ORDER BY u.id DESC`) });
}));
app.post("/api/admin/users", needAdmin, h(async (req, res) => {
  const name = clean(req.body.name, 120), email = clean(req.body.email, 200).toLowerCase(), pw = String(req.body.password || "");
  if (!name || !emailOk(email) || pw.length < 6) return res.status(400).json({ error: "Name, valid email and a password of 6+ characters are required." });
  if (await db.get("SELECT 1 AS x FROM users WHERE lower(email)=?", email)) return res.status(409).json({ error: "This email is already registered." });
  await db.run("INSERT INTO users(name,email,password_hash,institution,phone) VALUES(?,?,?,?,?)",
    name, email, hashPassword(pw), clean(req.body.institution, 200), clean(req.body.phone, 30));
  res.json({ ok: true });
}));
app.patch("/api/admin/users/:id", needAdmin, h(async (req, res) => {
  const id = toId(req.params.id);
  if (req.body.status && ["active", "blocked"].includes(req.body.status))
    await db.run("UPDATE users SET status=? WHERE id=?", req.body.status, id);
  if (req.body.password) {
    if (String(req.body.password).length < 6) return res.status(400).json({ error: "Password must be at least 6 characters." });
    await db.run("UPDATE users SET password_hash=? WHERE id=?", hashPassword(req.body.password), id);
  }
  res.json({ ok: true });
}));
app.delete("/api/admin/users/:id", needAdmin, h(async (req, res) => {
  await db.run("DELETE FROM users WHERE id=?", toId(req.params.id)); res.json({ ok: true });
}));
app.get("/api/admin/downloads", needAdmin, h(async (req, res) => {
  res.json({ downloads: await db.all(`SELECT d.at, d.who, d.ip, p.title, p.id AS paper_id
    FROM downloads d LEFT JOIN papers p ON p.id=d.paper_id ORDER BY d.id DESC LIMIT 300`) });
}));

app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));
app.use("/api", (err, req, res, next) => {
  console.error("  ✖", err);
  res.status(err.status === 413 ? 413 : 500).json({ error: err.status === 413 ? "That part is too large." : "Something went wrong on the server. Please try again." });
});

/* ---------- website (on Vercel the public/ folder is served directly) ---------- */
const PUBLIC = path.join(__dirname, "public");
app.use(express.static(PUBLIC, { index: "index.html", maxAge: "1h" }));
app.get("*", (req, res) => res.sendFile(path.join(PUBLIC, "index.html"))); // /about, /contact … handled by the page router

if (require.main === module) {
  ensureReady().then(() => app.listen(PORT, () => console.log(`  ✔ DISSRJ website running at http://localhost:${PORT}  (editor login: http://localhost:${PORT}/#editor)  [database: ${db.kind}]`)),
    e => { console.error("\n  ✖ " + e.message + "\n"); process.exit(1); });
}
module.exports = { app, ready, getDb: () => db, hashPassword, CHUNK };
