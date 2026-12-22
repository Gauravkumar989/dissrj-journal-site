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

**Sending the OTP by SMS** needs an SMS service account (paid per SMS):
- **Fast2SMS** (fast2sms.com): set `SMS_PROVIDER=fast2sms` and `SMS_API_KEY=` your API key.
- **MSG91** (msg91.com): set `SMS_PROVIDER=msg91`, `SMS_API_KEY=` your auth key and `SMS_TEMPLATE_ID=` your OTP template.

Until one is set (`SMS_PROVIDER=console`), no SMS is sent: the OTP is printed in the server log instead. Use that only for testing.
Indian SMS rules (DLT) may require the SMS service to approve your sender name and template first.

## 4. Put it on the internet (hosting)

The site needs a host that **runs Node.js and keeps files on disk** (for the database and the PDFs):
- a VPS (Hostinger VPS, DigitalOcean, AWS Lightsail, …), or
- shared hosting that has a "Node.js app" option (for example Hostinger Business / cPanel "Setup Node.js App"), or
- Render or Railway **with a persistent disk**.

⚠️ **Vercel and Netlify will not work** for this version. They do not keep uploaded files.

On the server:
1. Upload this whole folder, **except** `node_modules` and `data`.
2. Run `npm install`, create `.env` (step 1), then `npm run seed` once.
3. Start it with `npm start`. On a VPS, `pm2 start server.js --name dissrj` keeps it running.
4. Use **https** and set `COOKIE_SECURE=true` in `.env`.

## 5. Backups (important)

Everything lives in the **`data/` folder**:
- `data/dissrj.db`: papers, readers and the download log
- `data/papers/`: the uploaded PDFs

Copy the `data/` folder somewhere safe regularly. If you lose it, the uploaded papers and reader accounts are gone.

## 6. Good to know

- PDFs are stored outside the public folder. Nobody can open them with a direct link; every download checks the login first.
- Passwords are stored encrypted (scrypt), never as plain text.
- After 10 wrong passwords, logins from that address are paused for 15 minutes.
- **Forgot password:** readers are told to contact you on WhatsApp. You set a new password for them in **Editor Panel → Readers → Reset password**.
- Editor members change their own password in **Editor Panel → My password**.
- Journal details (ISSN, editors, email, fees, editorial board) are edited in **Editor Panel → Site & Board**. The `CONFIG` block in `public/index.html` only holds the starting values.

## Files

```
server.js            the server: database, logins, upload, protected downloads
public/index.html    your website (your original page + the new pages)
seed/                Jan–Mar 2026 issue: papers.json (+ PDFs you add in seed/pdfs/); seed.js imports them
tools/               used to build index.html and the seed data (you don't need these to run the site)
.env.example         settings template → copy to .env
data/                created automatically: database + uploaded PDFs (BACK THIS UP)
```

If you edit `tools/app.js` or `tools/build_index.py`, rebuild the page with `python3 tools/build_index.py`.
That rebuild overwrites `public/index.html`, so make page edits in `tools/index.original.html`.
