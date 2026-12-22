/* One-time import of Vol. 13 No. 1 (January – March 2026) into the database.
   Run:  npm run seed      (papers already in the database are skipped) */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { db, PAPER_DIR } = require("../server");

const papers = JSON.parse(fs.readFileSync(path.join(__dirname, "papers.json"), "utf8"));
const exists = db.prepare("SELECT 1 FROM papers WHERE title=? AND volume=? AND issue_no=?");
const cols = ["title", "authors", "affiliation", "abstract", "keywords", "subject", "language", "paper_type",
  "volume", "issue_no", "period", "year", "pages", "sort_order", "file_name", "original_name", "file_size"];
const insert = db.prepare(`INSERT INTO papers(${cols.join(",")}) VALUES(${cols.map(c => "@" + c).join(",")})`);

let added = 0, missing = 0;
for (const p of papers) {
  if (exists.get(p.title, p.volume, p.issue_no)) { console.log("  – already there:", p.title.slice(0, 60)); continue; }
  const src = path.join(__dirname, "pdfs", p.file);
  let file = { file_name: null, original_name: null, file_size: 0 };
  if (fs.existsSync(src)) {
    const name = `${Date.now()}-${crypto.randomBytes(6).toString("hex")}.pdf`;
    fs.copyFileSync(src, path.join(PAPER_DIR, name));
    file = { file_name: name, original_name: p.file, file_size: fs.statSync(src).size };
  } else missing++;
  insert.run({ ...p, ...file });
  added++; console.log(file.file_name ? "  ✔" : "  ✔ (no PDF yet)", p.title.slice(0, 70));
}
console.log(`\n  ${added} paper(s) added.`);
if (missing) console.log(`  ${missing} paper(s) have no PDF yet: put the PDFs in seed/pdfs/ before seeding, or upload them in the admin panel (Edit).`);
