/* =========================================================
   DISSRJ website server
   - serves public/index.html
   - SQLite database: papers, readers (users), admins, downloads
   - admin (ID + password) uploads papers
   - registered readers (email + password) download full PDFs
   - everyone else sees paper details up to the abstract only
   ========================================================= */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const Database = require("better-sqlite3");

/* ---------- settings (.env) ---------- */
loadEnv(path.join(__dirname, ".env"));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, process.env.DATA_DIR || "data");
const PAPER_DIR = path.join(DATA_DIR, "papers");          // PDFs live here, NOT in public/
const MAX_MB = Number(process.env.MAX_UPLOAD_MB || 25);
fs.mkdirSync(PAPER_DIR, { recursive: true });

const SECRET = process.env.SESSION_SECRET || getOrCreateSecret(path.join(DATA_DIR, "secret.key"));
const COOKIE_SECURE = process.env.COOKIE_SECURE === "true";
/* the chief editor's authorized mobile: OTPs for login changes go only here */
const OWNER_PHONE = String(process.env.OWNER_PHONE || "8950296360").replace(/\D/g, "").slice(-10);

/* ---------- database ---------- */
const db = new Database(path.join(DATA_DIR, "dissrj.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS admins(
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE,
  password_hash TEXT NOT NULL, institution TEXT DEFAULT '', phone TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT DEFAULT (datetime('now')), last_login TEXT);
CREATE TABLE IF NOT EXISTS papers(
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL, authors TEXT NOT NULL, affiliation TEXT DEFAULT '',
  abstract TEXT DEFAULT '', keywords TEXT DEFAULT '',
  subject TEXT DEFAULT '', language TEXT DEFAULT 'English', paper_type TEXT DEFAULT 'Research Paper',
  volume TEXT DEFAULT '', issue_no TEXT DEFAULT '', period TEXT DEFAULT '', year TEXT DEFAULT '',
  pages TEXT DEFAULT '', doi TEXT DEFAULT '', sort_order INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',
  file_name TEXT, original_name TEXT, file_size INTEGER DEFAULT 0,
  views INTEGER DEFAULT 0, downloads INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS downloads(
  id INTEGER PRIMARY KEY, paper_id INTEGER REFERENCES papers(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, who TEXT, ip TEXT,
  at TEXT DEFAULT (datetime('now')));
`);

/* first admin comes from .env (ADMIN_ID / ADMIN_PASSWORD) */
if (!db.prepare("SELECT 1 FROM admins").get()) {
  const id = process.env.ADMIN_ID, pw = process.env.ADMIN_PASSWORD;
  if (!id || !pw) {
    console.error("\n  ✖ No admin account yet. Put ADMIN_ID and ADMIN_PASSWORD in the .env file, then start again.\n");
    process.exit(1);
  }
  db.prepare("INSERT INTO admins(username,password_hash) VALUES(?,?)").run(id, hashPassword(pw));
  console.log(`  ✔ Chief editor account "${id}" created. You can now remove ADMIN_PASSWORD from .env.`);
}

/* ---------- editor roles, OTP and site settings (added later; safe to run on old databases) ---------- */
{
  const cols = db.prepare("PRAGMA table_info(admins)").all().map(c => c.name);
  if (!cols.includes("role")) db.exec("ALTER TABLE admins ADD COLUMN role TEXT NOT NULL DEFAULT 'editor'");
  if (!cols.includes("name")) db.exec("ALTER TABLE admins ADD COLUMN name TEXT DEFAULT ''");
  // the first account is the chief editor (owner); others are editor members
  if (!db.prepare("SELECT 1 FROM admins WHERE role='owner'").get())
    db.prepare("UPDATE admins SET role='owner' WHERE id=(SELECT MIN(id) FROM admins)").run();
  db.exec(`
  CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS otps(id INTEGER PRIMARY KEY, purpose TEXT NOT NULL, code_hash TEXT NOT NULL,
    expires INTEGER NOT NULL, tries INTEGER DEFAULT 0, used INTEGER DEFAULT 0, created INTEGER NOT NULL);`);
}

/* ---------- helpers ---------- */
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
function getOrCreateSecret(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(48).toString("hex"), { mode: 0o600 });
  return fs.readFileSync(file, "utf8").trim();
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

/* who is logged in */
function currentUser(req) {
  const p = readToken(cookies(req).dissrj_user);
  if (!p || p.role !== "user") return null;
  const u = db.prepare("SELECT id,name,email,institution,phone,status FROM users WHERE id=?").get(p.id);
  return u && u.status === "active" ? u : null;
}
function currentAdmin(req) {
  const p = readToken(cookies(req).dissrj_admin);
  if (!p || p.role !== "admin") return null;
  return db.prepare("SELECT id,username,name,role FROM admins WHERE id=?").get(p.id) || null;
}
function needAdmin(req, res, next) {
  const a = currentAdmin(req);
  if (!a) return res.status(401).json({ error: "Editor login required." });
  req.admin = a; next();
}

function needOwner(req, res, next) {
  const a = currentAdmin(req);
  if (!a) return res.status(401).json({ error: "Editor login required." });
  if (a.role !== "owner") return res.status(403).json({ error: "Only the chief editor can do this." });
  req.admin = a; next();
}
/* owner actions also need a fresh OTP check (unlocked for 10 minutes) */
const unlocked = new Map();
function needUnlocked(req, res, next) {
  needOwner(req, res, () => {
    if ((unlocked.get(req.admin.id) || 0) > Date.now()) return next();
    res.status(403).json({ error: "Please verify with the OTP sent to the registered mobile first.", locked: true });
  });
}

/* ---------- OTP by SMS to the authorized mobile ---------- */
const phoneHint = () => "******" + OWNER_PHONE.slice(-4);
const otpHash = code => crypto.createHmac("sha256", SECRET).update(String(code)).digest("hex");
async function sendSms(code) {
  const provider = (process.env.SMS_PROVIDER || "console").toLowerCase(), key = process.env.SMS_API_KEY || "";
  if (provider === "fast2sms") {
    const url = `https://www.fast2sms.com/dev/bulkV2?route=otp&variables_values=${code}&flash=0&numbers=${OWNER_PHONE}`;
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
  console.log(`  [OTP] ${code} for ${phoneHint()}  (SMS_PROVIDER not set in .env, so no SMS was sent)`);
}
const otpTimes = [];
async function issueOtp(purpose) {
  const now = Date.now();
  while (otpTimes.length && now - otpTimes[0] > 3600e3) otpTimes.shift();
  if (otpTimes.length && now - otpTimes[otpTimes.length - 1] < 60e3) return { status: 429, error: "Please wait one minute before asking for another OTP." };
  if (otpTimes.length >= 6) return { status: 429, error: "Too many OTPs this hour. Please try again later." };
  const code = String(crypto.randomInt(100000, 1000000));
  try { await sendSms(code); }
  catch (e) { console.error("  ✖ OTP SMS failed:", e.message); return { status: 502, error: "Could not send the OTP SMS. Check the SMS settings in the .env file." }; }
  otpTimes.push(now);
  db.prepare("UPDATE otps SET used=1 WHERE purpose=? AND used=0").run(purpose);
  db.prepare("INSERT INTO otps(purpose,code_hash,expires,created) VALUES(?,?,?,?)").run(purpose, otpHash(code), now + 5 * 60e3, now);
  return { sent: true, to: phoneHint() };
}
function useOtp(purpose, code) {
  const o = db.prepare("SELECT * FROM otps WHERE purpose=? AND used=0 ORDER BY id DESC LIMIT 1").get(purpose);
  if (!o || o.expires < Date.now()) return "The OTP has expired. Please ask for a new one.";
  if (o.tries >= 5) { db.prepare("UPDATE otps SET used=1 WHERE id=?").run(o.id); return "Too many wrong tries. Please ask for a new OTP."; }
  const given = otpHash(String(code || "").replace(/\D/g, ""));
  if (!crypto.timingSafeEqual(Buffer.from(given), Buffer.from(o.code_hash))) {
    db.prepare("UPDATE otps SET tries=tries+1 WHERE id=?").run(o.id); return "Wrong OTP.";
  }
  db.prepare("UPDATE otps SET used=1 WHERE id=?").run(o.id);
  return null;
}

/* simple login throttle: 10 wrong tries per 15 min per IP */
const tries = new Map();
function throttle(key) {
  const now = Date.now(), t = tries.get(key) || { n: 0, until: now + 15 * 60e3 };
  if (now > t.until) { t.n = 0; t.until = now + 15 * 60e3; }
  return { blocked: t.n >= 10, fail() { t.n++; tries.set(key, t); }, ok() { tries.delete(key); } };
}

/* paper fields a visitor may see (never the stored file name) */
const PUBLIC_COLS = `id,title,authors,affiliation,abstract,keywords,subject,language,paper_type,
  volume,issue_no,period,year,pages,doi,sort_order,views,downloads,created_at,
  CASE WHEN file_name IS NULL THEN 0 ELSE 1 END AS has_file`;
const PAPER_FIELDS = ["title", "authors", "affiliation", "abstract", "keywords", "subject", "language",
  "paper_type", "volume", "issue_no", "period", "year", "pages", "doi", "sort_order", "status"];

/* ---------- app ---------- */
const app = express();
app.disable("x-powered-by");
app.set("trust proxy", true);
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => { res.set("X-Content-Type-Options", "nosniff"); next(); });

/* ===== reader accounts ===== */
app.post("/api/auth/register", (req, res) => {
  const name = clean(req.body.name, 120), email = clean(req.body.email, 200).toLowerCase();
  const password = String(req.body.password || "");
  if (!name || !emailOk(email)) return res.status(400).json({ error: "Please enter your name and a valid email." });
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters." });
  if (db.prepare("SELECT 1 FROM users WHERE email=?").get(email))
    return res.status(409).json({ error: "This email is already registered. Please log in." });
  const r = db.prepare("INSERT INTO users(name,email,password_hash,institution,phone) VALUES(?,?,?,?,?)")
    .run(name, email, hashPassword(password), clean(req.body.institution, 200), clean(req.body.phone, 30));
  setCookie(res, "dissrj_user", makeToken({ role: "user", id: r.lastInsertRowid }, 30), 30);
  res.json({ user: { id: r.lastInsertRowid, name, email } });
});

app.post("/api/auth/login", (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase(), password = String(req.body.password || "");
  const th = throttle("u:" + req.ip);
  if (th.blocked) return res.status(429).json({ error: "Too many attempts. Please try again in 15 minutes." });
  const u = db.prepare("SELECT * FROM users WHERE email=?").get(email);
  if (!u || !checkPassword(password, u.password_hash)) { th.fail(); return res.status(401).json({ error: "Wrong email or password." }); }
  if (u.status !== "active") return res.status(403).json({ error: "Your account is blocked. Please contact the editor." });
  th.ok();
  db.prepare("UPDATE users SET last_login=datetime('now') WHERE id=?").run(u.id);
  setCookie(res, "dissrj_user", makeToken({ role: "user", id: u.id }, 30), 30);
  res.json({ user: { id: u.id, name: u.name, email: u.email } });
});

app.post("/api/auth/logout", (req, res) => { clearCookie(res, "dissrj_user"); res.json({ ok: true }); });
app.get("/api/auth/me", (req, res) => res.json({ user: currentUser(req), admin: !!currentAdmin(req) }));

app.post("/api/auth/password", (req, res) => {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: "Please log in." });
  const row = db.prepare("SELECT password_hash FROM users WHERE id=?").get(u.id);
  if (!checkPassword(req.body.current || "", row.password_hash)) return res.status(400).json({ error: "Current password is wrong." });
  if (String(req.body.password || "").length < 6) return res.status(400).json({ error: "New password must be at least 6 characters." });
  db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hashPassword(req.body.password), u.id);
  res.json({ ok: true });
});

/* ===== public paper data (abstract only, no file) ===== */
app.get("/api/papers", (req, res) => {
  const where = ["status='published'"], args = [];
  if (req.query.q) {
    where.push("(title LIKE ? OR authors LIKE ? OR keywords LIKE ? OR abstract LIKE ?)");
    const q = `%${clean(req.query.q, 100)}%`; args.push(q, q, q, q);
  }
  if (req.query.volume) { where.push("volume=?"); args.push(clean(req.query.volume)); }
  if (req.query.issue) { where.push("issue_no=?"); args.push(clean(req.query.issue)); }
  if (req.query.subject) { where.push("subject=?"); args.push(clean(req.query.subject)); }
  const rows = db.prepare(`SELECT ${PUBLIC_COLS} FROM papers WHERE ${where.join(" AND ")}
    ORDER BY CAST(year AS INTEGER) DESC, CAST(issue_no AS INTEGER) DESC, sort_order, id`).all(...args);
  res.json({ papers: rows });
});

app.get("/api/issues", (req, res) => {
  res.json({ issues: db.prepare(`SELECT volume, issue_no, period, year, COUNT(*) AS count
    FROM papers WHERE status='published' GROUP BY volume, issue_no, period, year
    ORDER BY CAST(year AS INTEGER) DESC, CAST(issue_no AS INTEGER) DESC`).all() });
});

app.get("/api/papers/:id", (req, res) => {
  const p = db.prepare(`SELECT ${PUBLIC_COLS} FROM papers WHERE id=? AND status='published'`).get(req.params.id);
  if (!p) return res.status(404).json({ error: "Paper not found." });
  db.prepare("UPDATE papers SET views=views+1 WHERE id=?").run(p.id);
  res.json({ paper: p, canDownload: !!(currentUser(req) || currentAdmin(req)) });
});

/* ===== full paper: registered readers (or admin) only ===== */
app.get("/api/papers/:id/download", (req, res) => {
  const user = currentUser(req), admin = currentAdmin(req);
  const p = db.prepare("SELECT * FROM papers WHERE id=?").get(req.params.id);
  if (!p || (p.status !== "published" && !admin)) return res.status(404).send("Paper not found.");
  if (!user && !admin) return res.redirect(`/#login?next=paper/${p.id}`);
  const file = p.file_name && path.join(PAPER_DIR, path.basename(p.file_name));
  if (!file || !fs.existsSync(file)) return res.status(404).send("The PDF for this paper has not been uploaded yet.");
  if (user) {
    db.prepare("INSERT INTO downloads(paper_id,user_id,who,ip) VALUES(?,?,?,?)").run(p.id, user.id, user.email, req.ip);
    db.prepare("UPDATE papers SET downloads=downloads+1 WHERE id=?").run(p.id);
  }
  const nice = (p.title.replace(/[^\w\s-]+/g, "").trim().replace(/\s+/g, "_").slice(0, 80) || "paper") + ".pdf";
  const inline = req.query.view === "1";
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="DISSRJ_${nice}"`,
    "Cache-Control": "private, no-store",
  });
  fs.createReadStream(file).pipe(res);
});

/* ===== admin ===== */
app.post("/api/admin/login", (req, res) => {
  const th = throttle("a:" + req.ip);
  if (th.blocked) return res.status(429).json({ error: "Too many attempts. Please try again in 15 minutes." });
  const a = db.prepare("SELECT * FROM admins WHERE username=?").get(clean(req.body.username, 100));
  if (!a || !checkPassword(req.body.password || "", a.password_hash)) { th.fail(); return res.status(401).json({ error: "Wrong editor ID or password." }); }
  th.ok();
  setCookie(res, "dissrj_admin", makeToken({ role: "admin", id: a.id }, 1), 1);
  res.json({ admin: { username: a.username } });
});
app.post("/api/admin/logout", (req, res) => { clearCookie(res, "dissrj_admin"); res.json({ ok: true }); });
app.get("/api/admin/me", needAdmin, (req, res) => res.json({
  admin: req.admin, phoneHint: phoneHint(),
  unlockedUntil: req.admin.role === "owner" ? Math.max(0, (unlocked.get(req.admin.id) || 0) - Date.now()) : 0,
}));
app.get("/api/admin/phone-hint", (req, res) => res.json({ phoneHint: phoneHint() }));
app.post("/api/admin/password", needAdmin, (req, res) => {
  if (req.admin.role === "owner") return res.status(403).json({ error: "The chief editor changes login details in “Members & Login”, with an OTP." });
  const row = db.prepare("SELECT password_hash FROM admins WHERE id=?").get(req.admin.id);
  if (!checkPassword(req.body.current || "", row.password_hash)) return res.status(400).json({ error: "Current password is wrong." });
  if (String(req.body.password || "").length < 8) return res.status(400).json({ error: "New password must be at least 8 characters." });
  db.prepare("UPDATE admins SET password_hash=? WHERE id=?").run(hashPassword(req.body.password), req.admin.id);
  res.json({ ok: true });
});

/* ===== OTP-protected: chief editor's login, editor members, forgotten password ===== */
app.post("/api/admin/otp", needOwner, async (req, res) => {
  const { status = 200, ...r } = await issueOtp("secure"); res.status(status).json(r);
});
app.post("/api/admin/otp/verify", needOwner, (req, res) => {
  const err = useOtp("secure", req.body.otp);
  if (err) return res.status(400).json({ error: err });
  unlocked.set(req.admin.id, Date.now() + 10 * 60e3);
  res.json({ ok: true, unlockedUntil: 10 * 60e3 });
});
/* forgot ID/password: OTP to the authorized mobile, no login needed */
app.post("/api/admin/reset/otp", async (req, res) => {
  const { status = 200, ...r } = await issueOtp("reset"); res.status(status).json(r);
});
app.post("/api/admin/reset", (req, res) => {
  const th = throttle("r:" + req.ip);
  if (th.blocked) return res.status(429).json({ error: "Too many attempts. Please try again in 15 minutes." });
  const username = clean(req.body.username, 60), pw = String(req.body.password || "");
  if (pw.length < 8) return res.status(400).json({ error: "New password must be at least 8 characters." });
  const err = useOtp("reset", req.body.otp);
  if (err) { th.fail(); return res.status(400).json({ error: err }); }
  const owner = db.prepare("SELECT id FROM admins WHERE role='owner'").get();
  if (username && db.prepare("SELECT 1 FROM admins WHERE username=? AND id<>?").get(username, owner.id))
    return res.status(409).json({ error: "That editor ID is already used by a member." });
  db.prepare("UPDATE admins SET password_hash=?" + (username ? ", username=?" : "") + " WHERE id=?")
    .run(...[hashPassword(pw), ...(username ? [username] : []), owner.id]);
  th.ok(); res.json({ ok: true });
});
app.post("/api/admin/account", needUnlocked, (req, res) => {
  const username = clean(req.body.username, 60), pw = String(req.body.password || "");
  if (!username && !pw) return res.status(400).json({ error: "Enter a new editor ID or a new password." });
  if (pw && pw.length < 8) return res.status(400).json({ error: "New password must be at least 8 characters." });
  if (username && db.prepare("SELECT 1 FROM admins WHERE username=? AND id<>?").get(username, req.admin.id))
    return res.status(409).json({ error: "That editor ID is already used by a member." });
  if (username) db.prepare("UPDATE admins SET username=? WHERE id=?").run(username, req.admin.id);
  if (pw) db.prepare("UPDATE admins SET password_hash=? WHERE id=?").run(hashPassword(pw), req.admin.id);
  res.json({ ok: true });
});
app.get("/api/admin/members", needOwner, (req, res) => {
  res.json({ members: db.prepare("SELECT id,username,name,role,created_at FROM admins ORDER BY role='owner' DESC, id").all() });
});
app.post("/api/admin/members", needUnlocked, (req, res) => {
  const name = clean(req.body.name, 120), username = clean(req.body.username, 60), pw = String(req.body.password || "");
  if (!name || !username || pw.length < 8) return res.status(400).json({ error: "Name, editor ID and a password of 8+ characters are required." });
  if (db.prepare("SELECT 1 FROM admins WHERE username=?").get(username)) return res.status(409).json({ error: "That editor ID is already used." });
  db.prepare("INSERT INTO admins(username,password_hash,name,role) VALUES(?,?,?,'editor')").run(username, hashPassword(pw), name);
  res.json({ ok: true });
});
app.post("/api/admin/members/:id/password", needUnlocked, (req, res) => {
  const m = db.prepare("SELECT role FROM admins WHERE id=?").get(req.params.id);
  if (!m || m.role === "owner") return res.status(404).json({ error: "Member not found." });
  if (String(req.body.password || "").length < 8) return res.status(400).json({ error: "Password must be at least 8 characters." });
  db.prepare("UPDATE admins SET password_hash=? WHERE id=?").run(hashPassword(req.body.password), req.params.id);
  res.json({ ok: true });
});
app.post("/api/admin/members/:id/remove", needUnlocked, (req, res) => {
  const m = db.prepare("SELECT role FROM admins WHERE id=?").get(req.params.id);
  if (!m || m.role === "owner") return res.status(404).json({ error: "Member not found." });
  db.prepare("DELETE FROM admins WHERE id=?").run(req.params.id);
  res.json({ ok: true });
});

/* ===== site details & editorial board, editable in the Editor Panel ===== */
const SETTING_KEYS = ["issn", "impact", "ugc", "volume", "currentIssue", "publisher", "chiefEditor", "editor",
  "email", "phone", "whatsapp", "address", "feeIndia", "feeForeign", "feeHard"];
function readSettings() {
  const s = {};
  for (const r of db.prepare("SELECT key,value FROM settings").all()) { try { s[r.key] = JSON.parse(r.value); } catch {} }
  return s;
}
app.get("/api/settings", (req, res) => res.json(readSettings()));
app.put("/api/admin/settings", needAdmin, (req, res) => {
  const put = db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  if (req.body.config && typeof req.body.config === "object") {
    const cfg = {};
    for (const k of SETTING_KEYS) if (req.body.config[k] !== undefined) cfg[k] = clean(req.body.config[k], 300);
    put.run("config", JSON.stringify(cfg));
  }
  if (Array.isArray(req.body.board)) {
    const board = req.body.board.slice(0, 80).map(b => ({ role: clean(b.role, 80), name: clean(b.name, 120), aff: clean(b.aff, 250), lead: !!b.lead }))
      .filter(b => b.name);
    put.run("board", JSON.stringify(board));
  }
  if (req.body.archiveFrom !== undefined) {
    const y = parseInt(req.body.archiveFrom, 10);
    if (y >= 1990 && y <= 2100) put.run("archiveFrom", JSON.stringify(y));
  }
  res.json({ ok: true, settings: readSettings() });
});

app.get("/api/admin/stats", needAdmin, (req, res) => {
  const one = sql => db.prepare(sql).get().n;
  res.json({
    papers: one("SELECT COUNT(*) n FROM papers"),
    users: one("SELECT COUNT(*) n FROM users"),
    downloads: one("SELECT COUNT(*) n FROM downloads"),
    views: one("SELECT COALESCE(SUM(views),0) n FROM papers"),
  });
});

/* PDF upload */
const upload = multer({
  storage: multer.diskStorage({
    destination: PAPER_DIR,
    filename: (req, f, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.pdf`),
  }),
  limits: { fileSize: MAX_MB * 1024 * 1024 },
  fileFilter: (req, f, cb) => {
    if (/\.pdf$/i.test(f.originalname)) cb(null, true);
    else cb(new Error("Only PDF files can be uploaded."));
  },
});
function isPdf(file) {
  const fd = fs.openSync(file, "r"), b = Buffer.alloc(5);
  fs.readSync(fd, b, 0, 5, 0); fs.closeSync(fd);
  return b.toString() === "%PDF-";
}
function uploadPdf(req, res, next) {
  upload.single("pdf")(req, res, err => {
    if (err) return res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? `PDF must be smaller than ${MAX_MB} MB.` : err.message });
    if (req.file && !isPdf(req.file.path)) { fs.unlinkSync(req.file.path); return res.status(400).json({ error: "That file is not a valid PDF." }); }
    next();
  });
}
function paperValues(body) {
  const v = {};
  for (const f of PAPER_FIELDS) if (body[f] !== undefined) v[f] = clean(body[f], f === "abstract" ? 20000 : 1000);
  if (v.sort_order !== undefined) v.sort_order = parseInt(v.sort_order, 10) || 0;
  if (v.status !== undefined && !["published", "draft"].includes(v.status)) v.status = "published";
  return v;
}

app.get("/api/admin/papers", needAdmin, (req, res) => {
  res.json({ papers: db.prepare(`SELECT *, CASE WHEN file_name IS NULL THEN 0 ELSE 1 END AS has_file FROM papers
    ORDER BY CAST(year AS INTEGER) DESC, CAST(issue_no AS INTEGER) DESC, sort_order, id`).all() });
});

app.post("/api/admin/papers", needAdmin, uploadPdf, (req, res) => {
  const v = paperValues(req.body);
  if (!v.title || !v.authors) { if (req.file) fs.unlinkSync(req.file.path); return res.status(400).json({ error: "Title and author(s) are required." }); }
  if (req.file) Object.assign(v, { file_name: req.file.filename, original_name: clean(req.file.originalname, 200), file_size: req.file.size });
  const cols = Object.keys(v);
  const r = db.prepare(`INSERT INTO papers(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")})`).run(...cols.map(c => v[c]));
  res.json({ id: r.lastInsertRowid });
});

app.put("/api/admin/papers/:id", needAdmin, uploadPdf, (req, res) => {
  const old = db.prepare("SELECT * FROM papers WHERE id=?").get(req.params.id);
  if (!old) { if (req.file) fs.unlinkSync(req.file.path); return res.status(404).json({ error: "Paper not found." }); }
  const v = paperValues(req.body);
  if (v.title === "" || v.authors === "") { if (req.file) fs.unlinkSync(req.file.path); return res.status(400).json({ error: "Title and author(s) are required." }); }
  if (req.file) {
    Object.assign(v, { file_name: req.file.filename, original_name: clean(req.file.originalname, 200), file_size: req.file.size });
    if (old.file_name) fs.rm(path.join(PAPER_DIR, path.basename(old.file_name)), { force: true }, () => {});
  }
  const cols = Object.keys(v);
  if (cols.length) db.prepare(`UPDATE papers SET ${cols.map(c => c + "=?").join(",")}, updated_at=datetime('now') WHERE id=?`)
    .run(...cols.map(c => v[c]), old.id);
  res.json({ ok: true });
});

app.delete("/api/admin/papers/:id", needAdmin, (req, res) => {
  const p = db.prepare("SELECT file_name FROM papers WHERE id=?").get(req.params.id);
  if (!p) return res.status(404).json({ error: "Paper not found." });
  db.prepare("DELETE FROM papers WHERE id=?").run(req.params.id);
  if (p.file_name) fs.rm(path.join(PAPER_DIR, path.basename(p.file_name)), { force: true }, () => {});
  res.json({ ok: true });
});

/* readers */
app.get("/api/admin/users", needAdmin, (req, res) => {
  res.json({ users: db.prepare(`SELECT u.id,u.name,u.email,u.institution,u.phone,u.status,u.created_at,u.last_login,
    (SELECT COUNT(*) FROM downloads d WHERE d.user_id=u.id) AS downloads FROM users u ORDER BY u.id DESC`).all() });
});
app.post("/api/admin/users", needAdmin, (req, res) => {
  const name = clean(req.body.name, 120), email = clean(req.body.email, 200).toLowerCase(), pw = String(req.body.password || "");
  if (!name || !emailOk(email) || pw.length < 6) return res.status(400).json({ error: "Name, valid email and a password of 6+ characters are required." });
  if (db.prepare("SELECT 1 FROM users WHERE email=?").get(email)) return res.status(409).json({ error: "This email is already registered." });
  db.prepare("INSERT INTO users(name,email,password_hash,institution,phone) VALUES(?,?,?,?,?)")
    .run(name, email, hashPassword(pw), clean(req.body.institution, 200), clean(req.body.phone, 30));
  res.json({ ok: true });
});
app.patch("/api/admin/users/:id", needAdmin, (req, res) => {
  if (req.body.status && ["active", "blocked"].includes(req.body.status))
    db.prepare("UPDATE users SET status=? WHERE id=?").run(req.body.status, req.params.id);
  if (req.body.password) {
    if (String(req.body.password).length < 6) return res.status(400).json({ error: "Password must be at least 6 characters." });
    db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hashPassword(req.body.password), req.params.id);
  }
  res.json({ ok: true });
});
app.delete("/api/admin/users/:id", needAdmin, (req, res) => {
  db.prepare("DELETE FROM users WHERE id=?").run(req.params.id); res.json({ ok: true });
});
app.get("/api/admin/downloads", needAdmin, (req, res) => {
  res.json({ downloads: db.prepare(`SELECT d.at, d.who, d.ip, p.title, p.id AS paper_id
    FROM downloads d LEFT JOIN papers p ON p.id=d.paper_id ORDER BY d.id DESC LIMIT 300`).all() });
});

app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));

/* ---------- website ---------- */
const PUBLIC = path.join(__dirname, "public");
app.use(express.static(PUBLIC, { index: "index.html", maxAge: "1h" }));
app.get("*", (req, res) => res.sendFile(path.join(PUBLIC, "index.html"))); // /about, /contact … handled by the page router

if (require.main === module) {
  app.listen(PORT, () => console.log(`  ✔ DISSRJ website running at http://localhost:${PORT}  (editor login: http://localhost:${PORT}/#editor)`));
}
module.exports = { app, db, PAPER_DIR, hashPassword };
