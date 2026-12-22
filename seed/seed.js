/* One-time import of Vol. 13, No. 1 (January – March 2026) into the database.
   Run:  npm run seed      (papers already in the database are skipped)
   For the online (Vercel) database, put its DATABASE_URL in .env first. */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ready, getDb, CHUNK } = require("../server");

(async () => {
  await ready; const db = getDb();
  const papers = JSON.parse(fs.readFileSync(path.join(__dirname, "papers.json"), "utf8"));
  const cols = ["title", "authors", "affiliation", "abstract", "keywords", "subject", "language", "paper_type",
    "volume", "issue_no", "period", "year", "pages", "sort_order"];
  let added = 0, missing = 0;
  for (const p of papers) {
    if (await db.get("SELECT 1 AS x FROM papers WHERE title=? AND volume=? AND issue_no=?", p.title, p.volume, p.issue_no)) {
      console.log("  – already there:", p.title.slice(0, 60)); continue;
    }
    const { row } = await db.run(`INSERT INTO papers(${cols.join(",")}) VALUES(${cols.map(() => "?").join(",")}) RETURNING id`, ...cols.map(c => p[c] ?? ""));
    const src = path.join(__dirname, "pdfs", p.file || "");
    if (p.file && fs.existsSync(src)) {
      const buf = fs.readFileSync(src), upload = crypto.randomBytes(12).toString("hex");
      for (let i = 0, part = 0; i < buf.length; i += CHUNK, part++)
        await db.run("INSERT INTO pdf_parts(paper_id,upload,part,data,created) VALUES(?,?,?,?,?)", row.id, upload, part, buf.subarray(i, i + CHUNK), Date.now());
      await db.run("UPDATE papers SET file_upload=?, file_size=?, original_name=? WHERE id=?", upload, buf.length, p.file, row.id);
      console.log("  ✔", p.title.slice(0, 70));
    } else { missing++; console.log("  ✔ (no PDF yet)", p.title.slice(0, 70)); }
    added++;
  }
  console.log(`\n  ${added} paper(s) added.`);
  if (missing) console.log(`  ${missing} paper(s) have no PDF yet: put the PDFs in seed/pdfs/ before seeding, or upload them in the Editor Panel (Edit).`);
  process.exit(0);
})().catch(e => { console.error("  ✖", e.message); process.exit(1); });
