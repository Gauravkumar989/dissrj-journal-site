/* =========================================================
   Database connection (PostgreSQL)
   - Online (Vercel, Render, any host): set DATABASE_URL (or POSTGRES_URL)
     to a Postgres database, e.g. Neon. Vercel's Neon integration sets it.
   - On your own computer with no DATABASE_URL: a built-in Postgres
     (PGlite) keeps everything in the data/ folder. Nothing to install.
   SQL is written with ? placeholders; they become $1, $2 … here.
   ========================================================= */
const path = require("path");

/* the database address: DATABASE_URL, POSTGRES_URL, or any *_URL that holds a postgres:// address
   (Vercel may add a prefix such as STORAGE_DATABASE_URL when the database is connected) */
function databaseUrl() {
  const e = process.env;
  if (e.DATABASE_URL || e.POSTGRES_URL) return e.DATABASE_URL || e.POSTGRES_URL;
  const names = Object.keys(e).filter(k => /URL$/.test(k) && /^postgres(ql)?:\/\//.test(e[k] || ""));
  const pick = names.find(k => /DATABASE_URL$/.test(k) && !/UNPOOLED|NON_POOLING/.test(k))
    || names.find(k => !/UNPOOLED|NON_POOLING/.test(k)) || names[0];
  return pick ? e[pick] : "";
}

const toPg = sql => { let i = 0; return sql.replace(/\?/g, () => "$" + ++i); };

async function connect(dataDir) {
  const url = databaseUrl();
  let query, exec, kind;
  if (url) {
    const { Pool } = require("pg");
    const local = /localhost|127\.0\.0\.1/.test(url);
    const pool = new Pool({ connectionString: url, max: Number(process.env.DB_POOL || 3),
      ssl: local || /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false } });
    query = async (sql, args) => { const r = await pool.query(sql, args); return { rows: r.rows, count: r.rowCount }; };
    exec = sql => pool.query(sql);
    kind = "postgres";
  } else {
    if (process.env.VERCEL) throw new Error("No database is connected. In Vercel open your project → Storage → Create Database → Neon (Postgres) → Connect to this project (tick Production, Preview and Development), then Deployments → ⋯ → Redeploy.");
    const { PGlite } = await import("@electric-sql/pglite");
    const pg = new PGlite(path.join(dataDir, "pgdata"));
    await pg.waitReady;
    query = async (sql, args) => { const r = await pg.query(sql, args); return { rows: r.rows, count: r.affectedRows ?? 0 }; };
    exec = sql => pg.exec(sql);
    kind = "pglite";
  }
  const db = {
    kind,
    exec,
    async all(sql, ...args) { return (await query(toPg(sql), args)).rows; },
    async get(sql, ...args) { return (await query(toPg(sql), args)).rows[0]; },
    async run(sql, ...args) { const r = await query(toPg(sql), args); return { count: r.count, row: r.rows[0] }; },
  };
  return db;
}

module.exports = { connect, databaseUrl };
