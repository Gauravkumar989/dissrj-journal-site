# DISSRJ website: papers, reader login and admin upload

Your website (`public/index.html`) now has a database behind it.

| Who | What they can do |
|---|---|
| **Visitor** (not logged in) | See every paper: title, authors, issue, pages, keywords and **abstract**. Cannot download. |
| **Registered reader** (logs in with email + password) | Everything above, plus **Download PDF** and **Read online**. |
| **Editor** (you, with Editor ID + password) | Upload, edit and delete papers and PDFs; see readers, block or delete readers, reset their passwords; see who downloaded what. |

Readers register for free on the website (`#register`). You can also add a reader yourself in the admin panel.

---

## 1. Start the website on a computer (to try it)

You need **Node.js 18 or newer** (from nodejs.org).

```bash
npm install
```

```bash
cp .env.example .env
```

Open `.env` and set your own `ADMIN_ID` and `ADMIN_PASSWORD`. These are the **Editor ID and password** you log in with.

```bash
npm run seed
```

This loads the **January – March 2026 issue (18 papers)** into the database. You only do this once.
The paper PDFs are not in this public repository (they print the authors' emails). Put them in `seed/pdfs/` before seeding (see `seed/pdfs/README.md`), or upload each PDF later in the admin panel.

```bash
npm start
```

Now open:
- Website: http://localhost:3000
- Editor login: click **🔑 Editor Login** at the top of any page, or go to http://localhost:3000/#editor. Enter your Editor ID and password and the Editor Panel opens.

## 2. Upload a new paper

1. Click **🔑 Editor Login** at the top of the site (or go to `yoursite.com/#editor`) and log in with your Editor ID and password.
2. Click **+ Upload paper**.
3. Fill in the title, authors, institution, **abstract** (visitors can read this), keywords, volume, issue, months, year and pages.
4. Choose the **PDF** and click **Save paper**.

The issue fields stay filled in after saving, so uploading a whole issue is quick.
The newest issue in the database automatically becomes the **Current Issue** page.
Choose **Draft (hidden)** to keep a paper hidden until you are ready.

## 3. Editors, OTP and site details

- **Chief editor:** the first account (`ADMIN_ID` / `ADMIN_PASSWORD` in `.env`). Only the chief editor can change the login ID and password or add and remove **editor members**. These actions need an **OTP sent to the authorized mobile 8950296360** (`OWNER_PHONE` in `.env`): open **Editor Panel → 🔒 Members & Login → Send OTP**, type the OTP, and the settings stay unlocked for 10 minutes.
- **Forgot editor ID or password:** on the Editor Login box, click **Forgot editor ID or password?**, send the OTP, then set a new ID and password.
- **Editor members** log in with their own ID and password. They can upload and edit papers, manage readers and change site details, but cannot add members or change the chief editor's login.
- **Site & Board** tab: change the chief editor, editor, ISSN, impact factor, contact details, fees and the editorial board, with no coding needed. Leave a field empty to hide it.
- **Archives** show every year from 2015 (change it under Site & Board) to the current year, each with its four quarterly issues.
- When uploading, type the **year** and **issue no. (1–4)**, and the volume and months fill in by themselves (Vol. 13 = 2026).

**How the OTP is sent.** Set up at least one of these (both is fine; the OTP then goes to the phone and the email):
- **Email, free with Gmail (quickest).** In your Google Account turn on **2-Step Verification**, then open **Security → App passwords** and create one. Set `SMTP_USER=` your Gmail address and `SMTP_PASS=` the 16-letter app password. The OTP goes to `OWNER_EMAIL` (default: the same Gmail).
- **SMS to 8950296360 (paid per SMS).**
  - **Fast2SMS** (fast2sms.com): `SMS_PROVIDER=fast2sms`, `SMS_API_KEY=` your API key. The OTP route needs Fast2SMS's website verification; until then set `SMS_ROUTE=q` (Quick SMS).
  - **MSG91** (msg91.com): `SMS_PROVIDER=msg91`, `SMS_API_KEY=` your auth key, `SMS_TEMPLATE_ID=` your OTP template.
  - Indian SMS rules (DLT) may require the SMS service to approve your sender name and template first.

On Vercel, put these in **Settings → Environment Variables** and **Redeploy**. If nothing is set up, the site says so instead of sending.
On your own computer with nothing set up, the OTP is printed in the server window (for testing).

## Paper submissions

- Authors click **Submit Paper**. If they are not logged in, they see **Login / Register free**; after login the submission form opens.
- Their name, email, mobile and institution are filled in from their account. They attach a Word or PDF file (up to 10 MB, `SUBMISSION_MAX_MB`) and get a **Paper ID** such as `DISSRJ-2026-0001`.
- The paper is saved in the database. Open **Editor Panel → Submissions** to read the details, download the file, and set the status: Received, Under review, Revision needed, Accepted, Not accepted, Published. You can add a note.
- Authors see the status and your note under **Check Paper Status** and on **My Account**.
- If email is set up, you get an email for each new submission, and authors get a confirmation and an email when the status changes.

## 4. Put it on the internet with Vercel (recommended)

Everything (papers, PDFs, readers, editors, settings) is kept in a **Postgres database**, so the site runs on Vercel.
PDFs are sent in 3 MB parts, so files of any size up to `MAX_UPLOAD_MB` (default 25 MB) work within Vercel's 4.5 MB request limit.

1. **Import the project.** On [vercel.com](https://vercel.com) choose **Add New → Project**, pick this GitHub repository and click **Deploy**. Keep the default settings: `vercel.json` already tells Vercel what to do.
2. **Add the database.** Open the project → **Storage** → **Create Database** → **Neon** (Postgres, free plan available) → connect it to this project. This sets `DATABASE_URL` for you.
3. **Add the settings.** Open **Settings → Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `ADMIN_ID` | your editor ID, e.g. `BhardwajSonu` (optional, see below) |
   | `ADMIN_PASSWORD` | your editor password (optional; used only to create the first editor account; never put it in the code) |
   | `SESSION_SECRET` | any long random text (optional; keeps logins valid across deploys) |
   | `OWNER_PHONE` | `8950296360` |
   | `SMS_PROVIDER` | `fast2sms` or `msg91` (SMS OTP; set this and/or the Gmail settings below) |
   | `SMS_API_KEY` | your SMS service API key |
   | `SMS_TEMPLATE_ID` | MSG91 only |
   | `SMTP_USER` | your Gmail address (for OTP by email and submission emails) |
   | `SMTP_PASS` | that Gmail's 16-letter **app password** (not your normal password) |

4. **Redeploy.** Open **Deployments**, click **⋯** on the latest one, then **Redeploy**. The site is live at `your-project.vercel.app`. Add your own domain in **Settings → Domains**.
5. **Load the January – March 2026 papers** (once). Either upload them one by one in the Editor Panel, or, on your computer:
   - copy the database address from Vercel (**Storage → your database → .env.local** tab, `DATABASE_URL`) into your `.env` file,
   - put the PDFs in `seed/pdfs/`,
   - run `npm install` and then `npm run seed`.

**If the site says "The website is not set up yet":**
- *No database is connected* (or *EROFS: read-only file system*): the Neon database is not linked to this project. Open **Storage**, create or choose the Neon database, click **Connect Project**, tick **Production, Preview and Development**, then **Redeploy**. Settings only reach the site after a redeploy.
- *Build log says "DISSRJ: these files are missing"* (or *"The pattern api/index.js … doesn't match any Serverless Functions"*): part of the project did not reach Vercel. Import the GitHub repository **dissrj-journal** (or upload the whole project with the `api`, `public` and `seed` folders) and keep **Settings → Build and Deployment → Root Directory** empty.
- *No editor account yet*: either add `ADMIN_ID` and `ADMIN_PASSWORD` in **Settings → Environment Variables** and **Redeploy**, or (with `SMTP_USER`/`SMTP_PASS` or SMS set up) open **Editor Login**: it shows **Create the chief editor login**; press **Send OTP**, type the code from the email / SMS, choose the ID (`BhardwajSonu` is filled in) and password.

### Editor ID and password with OTP
- **First time:** if no editor account exists, Editor Login turns into **Create the chief editor login**. Only the person who gets the OTP (email `OWNER_EMAIL`/`SMTP_USER`, or SMS to `OWNER_PHONE`) can create it.
- **Change later:** Editor Panel → **🔒 Members & Login** → **Send OTP** → change ID / password, add or remove members.
- **Forgot:** Editor Login → **Forgot editor ID or password?** → **Send OTP** → set a new ID / password.
- **Locked out?** Change `ADMIN_ID` / `ADMIN_PASSWORD` in Vercel and **Redeploy**: the chief editor login is set to those values. (A change made later with the OTP stays until you change these settings again.)

Good to know about Vercel:
- The free **Hobby** plan is meant for non-commercial sites. If the journal earns money (for example publication fees), Vercel's terms ask for the **Pro** plan.
- Neon's free plan stores 0.5 GB, enough for a few hundred papers of about 1 MB each. Upgrade in Neon when you need more.
- `npm start` is not used on Vercel. Vercel runs `api/index.js`, which loads `server.js`, and serves `public/` directly.

### Other hosts (VPS, Hostinger Node.js app, Render, Railway)

1. Create a Postgres database (Neon, Supabase, or your host's) and put its address in `.env` as `DATABASE_URL`.
2. Run `npm install`, fill in `.env` (step 1), then `npm run seed` once.
3. Start it with `npm start`. On a VPS, `pm2 start server.js --name dissrj` keeps it running.
4. Use **https** and set `COOKIE_SECURE=true` in `.env`.

Without `DATABASE_URL`, the site uses a built-in Postgres (PGlite) that keeps everything in the `data/` folder. That is meant for trying the site on your own computer.

## 5. Backups (important)

Everything is in the database, PDFs included.
- **Neon:** the Neon dashboard keeps restore points (branches / point-in-time restore). You can also download a copy with `pg_dump "<DATABASE_URL>" > backup.sql`.
- **On your own computer:** copy the `data/` folder.

## 6. Good to know

- PDFs are stored in the database, not in a public folder. Nobody can open them with a direct link; every download checks the login first.
- Passwords are stored encrypted (scrypt), never as plain text.
- After 10 wrong passwords, logins from that address are paused for 15 minutes.
- **Forgot password:** readers are told to contact you on WhatsApp. You set a new password for them in **Editor Panel → Readers → Reset password**.
- Editor members change their own password in **Editor Panel → My password**.
- Journal details (ISSN, editors, email, fees, editorial board) are edited in **Editor Panel → Site & Board**. The `CONFIG` block in `public/index.html` only holds the starting values.

## Files

```
server.js            the server: logins, papers, protected downloads, OTP, editors
db.js                database connection: Postgres (DATABASE_URL) or built-in PGlite
api/index.js         Vercel entry (loads server.js)
vercel.json          Vercel settings
public/index.html    your website (your original page + the new pages)
seed/                Jan–Mar 2026 issue: papers.json (+ PDFs you add in seed/pdfs/); seed.js imports them
tools/               used to build index.html and the seed data (you don't need these to run the site)
.env.example         settings template → copy to .env
data/                only without DATABASE_URL: the built-in database (BACK THIS UP)
```

If you edit `tools/app.js` or `tools/build_index.py`, rebuild the page with `python3 tools/build_index.py`.
That rebuild overwrites `public/index.html`, so make page edits in `tools/index.original.html`.
