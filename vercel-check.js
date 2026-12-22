/* Runs as the Vercel build step: stops with a clear message if part of the website was not uploaded. */
const fs = require("fs");
const need = ["api/index.js", "server.js", "db.js", "package.json", "public/index.html", "seed/papers.json"];
const missing = need.filter(f => !fs.existsSync(f));
if (missing.length) {
  console.error("\n*** DISSRJ: these files are missing: " + missing.join(", "));
  console.error("*** Upload the whole project with its folders (api, public, seed), or import the GitHub repository dissrj-journal,");
  console.error("*** and keep Settings → Build and Deployment → Root Directory empty.\n");
  process.exit(1);
}
console.log("DISSRJ: all website files found.");
