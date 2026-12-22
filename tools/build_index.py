"""Builds public/index.html from tools/index.original.html by adding:
papers pages, paper detail (abstract only for visitors), reader login/register,
my account, and the admin panel. Run:  python3 tools/build_index.py
"""
import pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / "tools/index.original.html").read_text(encoding="utf-8")


def rep(old, new, count=1):
    global src
    n = src.count(old)
    if n != count:
        sys.exit(f"expected {count} match(es), found {n}: {old[:80]!r}")
    src = src.replace(old, new)


# ---------------------------------------------------------------- CSS
CSS = r"""
/* ===== papers, reader accounts, admin ===== */
.util .acct{color:#fff;font-weight:600;display:inline-flex;align-items:center;gap:.35rem}
.util .acct:hover{color:var(--gold)}
.util .acct .av{width:22px;height:22px;border-radius:50%;background:var(--gold);color:var(--navy);display:grid;place-items:center;font-size:.7rem;font-weight:900}
.art .meta{display:flex;flex-wrap:wrap;gap:.35rem .8rem;margin-top:.35rem;font-size:.78rem}
.art .meta a{font-weight:600}
.lock-ico{font-size:.72rem;background:#eef4ff;color:var(--navy);border-radius:4px;padding:0 .4rem;font-weight:600}
.tag{display:inline-block;font-size:.72rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;background:#eef4ff;color:var(--navy);border-radius:50px;padding:.18rem .65rem;margin:0 .3rem .3rem 0}
.tag.m{background:#fde7f2;color:var(--magenta)}
.paper-title{font-size:1.45rem;line-height:1.4;margin:.4rem 0 .8rem}
.paper-au{font-weight:700;color:var(--text)} .paper-aff{font-size:.88rem;color:var(--muted);white-space:pre-line}
.abs-h{font-size:.82rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--magenta);margin:1.6rem 0 .5rem}
.abstract{white-space:pre-line;text-align:justify;line-height:1.75}
.kw span{display:inline-block;background:var(--bg);border:1px solid var(--line);border-radius:50px;padding:.15rem .7rem;font-size:.8rem;margin:0 .3rem .35rem 0}
.locked{position:relative;margin-top:1.6rem;border-radius:14px;overflow:hidden;border:1px solid var(--line)}
.locked .ghost{padding:1.4rem;filter:blur(4px);user-select:none;pointer-events:none;color:#8a93ad;line-height:1.8;height:210px;overflow:hidden}
.locked .over{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:1.2rem;background:linear-gradient(180deg,rgba(255,255,255,.55),rgba(255,255,255,.96) 45%)}
.locked .over .big{font-size:2.2rem;line-height:1}
.dl-box{margin-top:1.6rem;border-radius:14px;padding:1.3rem;background:linear-gradient(115deg,#eef4ff,#f4fbff);border:1px solid #cfe2f7}
.cite{font-size:.86rem;background:var(--bg);border-left:4px solid var(--sky);padding:.8rem 1rem;border-radius:6px}
.auth-card{max-width:460px;margin:0 auto}
.auth-card .form-control{padding:.7rem .9rem}
.issue-row{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.8rem 1rem;border:1px solid var(--line);border-radius:10px;margin-bottom:.6rem;background:#fff}
.issue-row:hover{border-color:var(--sky);background:#f7fbff}
.filters{display:flex;flex-wrap:wrap;gap:.5rem}
.filters .form-control,.filters .form-select{max-width:100%}
/* admin page uses the full width */
body.admin-mode .side{display:none}
body.admin-mode #pages{flex:0 0 100%;max-width:100%;width:100%}
.adm-stat{background:#fff;border:1px solid var(--line);border-radius:12px;padding:1rem;text-align:center}
.adm-stat b{display:block;font-family:'Merriweather';font-size:1.5rem;color:var(--navy)}
.adm-stat span{font-size:.78rem;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.adm-tabs .nav-link{color:var(--navy);font-weight:600}
.adm-tabs .nav-link.active{color:var(--magenta)}
.adm-tbl{width:100%;font-size:.85rem;border-collapse:collapse}
.adm-tbl th{background:var(--bg);color:var(--navy);text-align:left;padding:.55rem .6rem;font-size:.76rem;text-transform:uppercase;letter-spacing:.05em;position:sticky;top:0}
.adm-tbl td{padding:.55rem .6rem;border-bottom:1px solid var(--line);vertical-align:top}
.adm-tbl tr:hover td{background:#fafcff}
.adm-scroll{max-height:620px;overflow:auto;border:1px solid var(--line);border-radius:10px}
.adm-form label{font-size:.8rem;font-weight:600;margin-bottom:.2rem}
.pill{font-size:.7rem;font-weight:700;border-radius:50px;padding:.1rem .55rem}
.pill.ok{background:#e6f6ec;color:#167a3b} .pill.no{background:#fde8e8;color:#b42318} .pill.dr{background:#fff3cd;color:#8a6100}
.prog{height:8px;border-radius:8px;background:var(--line);overflow:hidden;display:none}
.prog div{height:100%;width:0;background:linear-gradient(90deg,var(--magenta),var(--sky));transition:width .2s}
.yr-chips{display:flex;flex-wrap:wrap;gap:.5rem}
.yr-chip{border:2px solid var(--navy);border-radius:50px;padding:.35rem 1.05rem;font-weight:700;color:var(--navy);background:#fff;cursor:pointer;line-height:1.2}
.yr-chip small{display:block;font-size:.66rem;font-weight:600;color:var(--muted)}
.yr-chip:hover{border-color:var(--magenta);color:var(--magenta)}
.yr-chip.on{background:var(--navy);color:#fff}.yr-chip.on small{color:#cfd8ff}
.q-card{display:block;border:1px solid var(--line);border-radius:12px;padding:1rem;height:100%;background:#fff;text-decoration:none}
a.q-card:hover{border-color:var(--sky);background:#f7fbff}
.q-card b{color:var(--navy);display:block}.q-card .s{font-size:.8rem;color:var(--muted)}
.q-card.empty{background:var(--bg);border-style:dashed}
.lockbox{border:1px dashed #cfd8ea;border-radius:12px;padding:1.2rem;background:#f8faff}
.brd-row td{padding:.3rem!important}.brd-row input{font-size:.85rem}
.st{display:inline-block;border-radius:50px;padding:.15rem .6rem;font-size:.74rem;font-weight:700;white-space:nowrap}
.st-uploading{background:#eee;color:#666}.st-received{background:#e6f0ff;color:#1d4fb8}.st-under_review{background:#fff4d6;color:#8a5a00}
.st-revision{background:#ffe9d6;color:#a14b00}.st-accepted{background:#e3f7ea;color:#16794a}.st-rejected{background:#fde8e8;color:#b42318}.st-published{background:#efe6ff;color:#5b2bb5}
.sub-row td{vertical-align:top}.sub-note{font-size:.8rem;min-width:180px}
"""
rep("@media(max-width:575px){.chat-hint{display:none}.panel{padding:1.3rem}.banner .inner{padding:1.5rem}}\n</style>",
    "@media(max-width:575px){.chat-hint{display:none}.panel{padding:1.3rem}.banner .inner{padding:1.5rem}}\n" + CSS + "</style>")

# ---------------------------------------------------------------- top bar: login / account link
rep("""      <span class="d-none d-sm-inline">ISSN: <b class="text-white" data-cfg="issn"></b></span>""",
    """      <a href="#editor" class="acct" id="edLink">🔑 <span data-i18n="edLogin">Editor Login</span></a>
      <a href="#login" class="acct" id="acctLink"><span data-i18n="loginReg">Login / Register</span></a>
      <span class="d-none d-sm-inline">ISSN: <b class="text-white" data-cfg="issn"></b></span>""")

# ---------------------------------------------------------------- menu: "Papers"
rep("""          <li class="nav-item"><a class="nav-link" href="#archives" data-i18n="nArchives">Archives</a></li>""",
    """          <li class="nav-item"><a class="nav-link" href="#archives" data-i18n="nArchives">Archives</a></li>
          <li class="nav-item"><a class="nav-link" href="#papers" data-i18n="nPapers">Papers</a></li>""")

# ---------------------------------------------------------------- current issue note
rep("""<p class="mb-2" data-i18n="issueNote">Published by JDL Publication. Click any paper to request the full text.</p>""",
    """<p class="mb-2" data-i18n="issueNote2">Click any paper to read its abstract. Registered readers can download the full paper as PDF.</p>""")

# ---------------------------------------------------------------- archives: issues from database
rep("""    <div class="row g-3" id="archGrid"></div>
    <p class="small text-muted mt-3 mb-0" data-i18n="archNote">""",
    """    <p data-i18n="archYearsP">Choose a year to see its four quarterly issues. Abstracts are open to everyone.</p>
    <div id="issueList" class="mb-4"></div>
    <h5 class="mb-3" data-i18n="coverArch">Issue covers</h5>
    <div class="row g-3" id="archGrid"></div>
    <p class="small text-muted mt-3 mb-0" data-i18n="archNote">""")

# ---------------------------------------------------------------- sidebar: reader box
rep("""  <div class="blk">
    <div class="blk-h" data-i18n="sbInfo">Journal Information</div>""",
    """  <div class="blk">
    <div class="blk-h" data-i18n="sbReader">Reader Access</div>
    <div class="blk-b" id="sideReader">
      <p class="small mb-2" data-i18n="sbReaderP">Abstracts are free for everyone. Register free with your email to download full papers.</p>
      <div class="d-flex gap-2"><a href="#login" class="btn btn-brand btn-sm flex-fill" data-i18n="login">Login</a><a href="#register" class="btn btn-outline-brand btn-sm flex-fill" data-i18n="register">Register</a></div>
    </div>
  </div>
  <div class="blk">
    <div class="blk-h" data-i18n="sbInfo">Journal Information</div>""")

# ---------------------------------------------------------------- new pages
PAGES = r"""
<!-- ============ ALL PAPERS ============ -->
<div class="page" id="p-papers" data-title="nPapers">
  <div class="panel">
    <h2 class="panel-title" data-i18n="nPapers">Papers</h2><div class="rule"></div>
    <form class="filters mb-3" id="paperSearch">
      <input class="form-control flex-grow-1" style="min-width:200px;width:auto" name="q" data-ph="phSearch" placeholder="Search title, author, keyword…">
      <select class="form-select" style="width:auto" name="issue" id="issueFilter"><option value="" data-i18n="allIssuesOpt">All issues</option></select>
      <select class="form-select" style="width:auto" name="subject" id="subjFilter"></select>
      <button class="btn btn-brand px-4" type="submit" data-i18n="search">Search</button>
    </form>
    <div class="small text-muted mb-2" id="paperCount"></div>
    <div id="paperList"></div>
  </div>
</div>

<!-- ============ ONE PAPER (abstract for all, PDF for registered readers) ============ -->
<div class="page" id="p-paper" data-title="paperT">
  <div class="panel" id="paperView"><div class="text-muted">Loading…</div></div>
</div>

<!-- ============ READER LOGIN ============ -->
<div class="page" id="p-login" data-title="login">
  <div class="panel auth-card">
    <h2 class="panel-title" data-i18n="readerLogin">Reader Login</h2><div class="rule"></div>
    <p class="small text-muted" data-i18n="loginP">Log in with your registered email to download full papers.</p>
    <form id="loginForm" class="row g-3">
      <div class="col-12"><label class="form-label small fw-semibold" data-i18n="lEmail2">Email</label><input class="form-control" type="email" name="email" autocomplete="email" required></div>
      <div class="col-12"><label class="form-label small fw-semibold" data-i18n="lPass">Password</label><input class="form-control" type="password" name="password" autocomplete="current-password" required></div>
      <div class="col-12"><button class="btn btn-brand w-100 py-2" type="submit" data-i18n="login">Login</button></div>
    </form>
    <p class="small mt-3 mb-1"><span data-i18n="noAcct">New reader?</span> <a href="#register" data-keepnext data-i18n="regFree">Register free</a></p>
    <p class="small text-muted mb-0"><span data-i18n="forgot">Forgot password?</span> <a data-wa target="_blank" rel="noopener" data-i18n="askEditor">Ask the editor on WhatsApp</a></p>
  </div>
</div>

<!-- ============ READER REGISTER ============ -->
<div class="page" id="p-register" data-title="register">
  <div class="panel auth-card">
    <h2 class="panel-title" data-i18n="readerReg">Reader Registration</h2><div class="rule"></div>
    <p class="small text-muted" data-i18n="regP">Free registration. Once registered, you can download the full PDF of every published paper.</p>
    <form id="regForm" class="row g-3">
      <div class="col-12"><label class="form-label small fw-semibold" data-i18n="lFull">Full name *</label><input class="form-control" name="name" autocomplete="name" required></div>
      <div class="col-12"><label class="form-label small fw-semibold" data-i18n="lEmail">Email *</label><input class="form-control" type="email" name="email" autocomplete="email" required></div>
      <div class="col-md-6"><label class="form-label small fw-semibold" data-i18n="lMobile2">Mobile</label><input class="form-control" name="phone" inputmode="tel"></div>
      <div class="col-md-6"><label class="form-label small fw-semibold" data-i18n="lInst2">Institution</label><input class="form-control" name="institution"></div>
      <div class="col-12"><label class="form-label small fw-semibold" data-i18n="lPassNew">Password (min. 6 characters) *</label><input class="form-control" type="password" name="password" minlength="6" autocomplete="new-password" required></div>
      <div class="col-12"><button class="btn btn-brand w-100 py-2" type="submit" data-i18n="register">Register</button></div>
    </form>
    <p class="small mt-3 mb-0"><span data-i18n="haveAcct">Already registered?</span> <a href="#login" data-keepnext data-i18n="login">Login</a></p>
  </div>
</div>

<!-- ============ MY ACCOUNT ============ -->
<div class="page" id="p-account" data-title="myAcct">
  <div class="panel auth-card">
    <h2 class="panel-title" data-i18n="myAcct">My Account</h2><div class="rule"></div>
    <div id="acctInfo" class="mb-3"></div>
    <div id="acctSubs" class="mb-3"></div>
    <a href="#submit" class="btn btn-gold w-100 mb-2" data-i18n="submitBtn">Submit Paper</a>
    <a href="#papers" class="btn btn-brand w-100 mb-2" data-i18n="browsePapers">Browse papers</a>
    <button class="btn btn-outline-brand w-100 mb-4" id="logoutBtn" type="button" data-i18n="logout">Logout</button>
    <h6 data-i18n="chPass">Change password</h6>
    <form id="userPassForm" class="row g-2">
      <div class="col-12"><input class="form-control" type="password" name="current" data-ph="phCur" placeholder="Current password" autocomplete="current-password" required></div>
      <div class="col-12"><input class="form-control" type="password" name="password" data-ph="phNew" placeholder="New password" minlength="6" autocomplete="new-password" required></div>
      <div class="col-12"><button class="btn btn-sky w-100" type="submit" data-i18n="save">Save</button></div>
    </form>
  </div>
</div>

<!-- ============ ADMIN ============ -->
<div class="page" id="p-admin" data-title="adminT">
  <div class="panel auth-card" id="admLogin">
    <h2 class="panel-title" data-i18n="edLogin">Editor Login</h2><div class="rule"></div>
    <p class="small text-muted" data-i18n="edLoginP">For the editor only. Enter your editor ID and password to upload and manage papers.</p>
    <form id="admLoginForm" class="row g-3">
      <div class="col-12"><label class="form-label small fw-semibold" data-i18n="edId">Editor ID</label><input class="form-control" name="username" autocomplete="username" required></div>
      <div class="col-12"><label class="form-label small fw-semibold" data-i18n="lPass">Password</label><input class="form-control" type="password" name="password" autocomplete="current-password" required></div>
      <div class="col-12"><button class="btn btn-brand w-100 py-2" type="submit" data-i18n="login">Login</button></div>
    </form>
    <div class="alert alert-info small mt-2" id="admSetupNote" style="display:none"><b>First time set-up.</b> Create the chief editor's ID and password below. Only the person who receives the OTP can do this.</div>
    <details class="mt-3" id="admForgot"><summary class="small fw-semibold" style="color:var(--sky);cursor:pointer" data-i18n="edForgot">Forgot editor ID or password?</summary>
      <p class="small text-muted mt-2 mb-2"><span data-i18n="edForgotP">The chief editor can set a new ID and password with an OTP sent to the registered mobile</span> <b class="phint"></b>.</p>
      <button class="btn btn-sky btn-sm mb-2" type="button" id="resetOtpBtn" data-i18n="sendOtp">Send OTP</button>
      <form id="admResetForm" class="row g-2">
        <div class="col-12"><input class="form-control" name="otp" inputmode="numeric" maxlength="6" placeholder="6-digit OTP" required></div>
        <div class="col-12"><input class="form-control" name="username" placeholder="New editor ID (leave empty to keep it)" autocomplete="username"></div>
        <div class="col-12"><input class="form-control" type="password" name="password" placeholder="New password (min. 8)" minlength="8" autocomplete="new-password" required></div>
        <div class="col-12"><button class="btn btn-brand w-100" type="submit" data-i18n="edReset">Set new login</button></div>
      </form>
    </details>
  </div>

  <div id="admPanel" style="display:none">
    <div class="panel">
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div><h2 class="panel-title mb-0" data-i18n="adminT">Editor Panel</h2><div class="small text-muted">Logged in as <b id="admName"></b></div></div>
        <button class="btn btn-outline-brand btn-sm" id="admLogout" type="button">Logout</button>
      </div>
      <div class="row g-3 mt-2" id="admStats"></div>
      <ul class="nav nav-tabs adm-tabs mt-4" role="tablist">
        <li class="nav-item"><button class="nav-link active" data-bs-toggle="tab" data-bs-target="#tabPapers" type="button">Papers</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tabForm" type="button" id="tabFormBtn">+ Upload paper</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tabSubs" type="button">Submissions <span class="badge bg-danger" id="subBadge" style="display:none"></span></button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tabUsers" type="button">Readers</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tabDl" type="button">Downloads</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tabCovers" type="button">Covers</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tabSite" type="button">Site &amp; Board</button></li>
        <li class="nav-item" id="tabOwnerLi" style="display:none"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tabOwner" type="button">🔒 Members &amp; Login</button></li>
        <li class="nav-item"><button class="nav-link" data-bs-toggle="tab" data-bs-target="#tabSet" type="button" id="tabSetBtn">My password</button></li>
      </ul>
      <div class="tab-content pt-3">
        <!-- papers list -->
        <div class="tab-pane fade show active" id="tabPapers">
          <input class="form-control mb-2" id="admPaperFilter" placeholder="Filter papers…">
          <div class="adm-scroll"><table class="adm-tbl"><thead><tr><th>#</th><th>Title / Authors</th><th>Issue</th><th>Pages</th><th>PDF</th><th>Views / DL</th><th></th></tr></thead><tbody id="admPapers"></tbody></table></div>
        </div>
        <!-- upload / edit -->
        <div class="tab-pane fade" id="tabForm">
          <h5 id="admFormTitle">Upload new paper</h5>
          <form id="paperForm" class="row g-2 adm-form">
            <input type="hidden" name="id">
            <div class="col-12"><label>Paper title *</label><input class="form-control" name="title" required></div>
            <div class="col-md-6"><label>Author(s) * <span class="text-muted fw-normal">— separate with commas</span></label><input class="form-control" name="authors" required></div>
            <div class="col-md-6"><label>Designation / Department / Institution</label><textarea class="form-control" name="affiliation" rows="1"></textarea></div>
            <div class="col-12"><label>Abstract <span class="text-muted fw-normal">— visitors can read this without logging in</span></label><textarea class="form-control" name="abstract" rows="7"></textarea></div>
            <div class="col-md-8"><label>Keywords <span class="text-muted fw-normal">— separate with commas</span></label><input class="form-control" name="keywords"></div>
            <div class="col-md-4"><label>Subject</label><input class="form-control" name="subject" list="subjOptions"><datalist id="subjOptions"></datalist></div>
            <div class="col-6 col-md-3"><label>Volume</label><input class="form-control" name="volume" placeholder="Vol. 13"></div>
            <div class="col-6 col-md-2"><label>Issue no.</label><input class="form-control" name="issue_no" placeholder="1"></div>
            <div class="col-6 col-md-3"><label>Months</label><input class="form-control" name="period" placeholder="January – March"></div>
            <div class="col-6 col-md-2"><label>Year</label><input class="form-control" name="year" placeholder="2026"></div>
            <div class="col-6 col-md-2"><label>Pages</label><input class="form-control" name="pages" placeholder="1–5"></div>
            <div class="col-6 col-md-3"><label>Language</label><select class="form-select" name="language"><option>English</option><option>Hindi</option></select></div>
            <div class="col-6 col-md-3"><label>Paper type</label><select class="form-select" name="paper_type"><option>Research Paper</option><option>Review Article</option><option>Case Study</option><option>Book Review</option></select></div>
            <div class="col-6 col-md-2"><label>Order in issue</label><input class="form-control" type="number" name="sort_order" value="0"></div>
            <div class="col-6 col-md-2"><label>Status</label><select class="form-select" name="status"><option value="published">Published</option><option value="draft">Draft (hidden)</option></select></div>
            <div class="col-md-2"><label>DOI (optional)</label><input class="form-control" name="doi"></div>
            <div class="col-12"><label>Full paper PDF <span class="text-muted fw-normal" id="pdfNote">— only registered readers can download it</span></label><input class="form-control" type="file" name="pdf" accept="application/pdf,.pdf"></div>
            <div class="col-12"><div class="prog" id="upProg"><div></div></div></div>
            <div class="col-12 d-flex gap-2"><button class="btn btn-brand px-4" type="submit" id="paperSave">Save paper</button><button class="btn btn-outline-secondary" type="button" id="paperReset">Clear form</button></div>
          </form>
        </div>
        <!-- readers -->
        <div class="tab-pane fade" id="tabUsers">
          <details class="mb-3"><summary class="fw-semibold" style="color:var(--navy);cursor:pointer">+ Add a reader yourself</summary>
            <form id="addUserForm" class="row g-2 mt-1 adm-form">
              <div class="col-md-3"><input class="form-control" name="name" placeholder="Name *" required></div>
              <div class="col-md-3"><input class="form-control" type="email" name="email" placeholder="Email *" required></div>
              <div class="col-md-2"><input class="form-control" name="password" placeholder="Password *" minlength="6" required></div>
              <div class="col-md-2"><input class="form-control" name="institution" placeholder="Institution"></div>
              <div class="col-md-2"><button class="btn btn-brand w-100" type="submit">Add</button></div>
            </form>
          </details>
          <div class="adm-scroll"><table class="adm-tbl"><thead><tr><th>Name / Email</th><th>Institution / Mobile</th><th>Registered</th><th>Last login</th><th>DL</th><th>Status</th><th></th></tr></thead><tbody id="admUsers"></tbody></table></div>
        </div>
        <!-- downloads -->
        <div class="tab-pane fade" id="tabDl">
          <div class="adm-scroll"><table class="adm-tbl"><thead><tr><th>Time (UTC)</th><th>Reader</th><th>Paper</th><th>IP</th></tr></thead><tbody id="admDl"></tbody></table></div>
        </div>
        <!-- paper submissions from authors -->
        <div class="tab-pane fade" id="tabSubs">
          <div class="d-flex flex-wrap gap-2 align-items-center mb-2">
            <select class="form-select form-select-sm" id="subFilter" style="max-width:200px"><option value="">All submissions</option><option value="received">New (received)</option><option value="under_review">Under review</option><option value="revision">Revision needed</option><option value="accepted">Accepted</option><option value="rejected">Rejected</option><option value="published">Published</option><option value="uploading">Upload not finished</option></select>
            <span class="small text-muted">Change the status and click Save: the author sees it under “Check Paper Status” (and gets an email, if email is set up).</span>
          </div>
          <div class="adm-scroll"><table class="adm-tbl"><thead><tr><th>Paper ID / date</th><th>Paper</th><th>Author</th><th>File</th><th>Status &amp; note to author</th><th></th></tr></thead><tbody id="admSubs"></tbody></table></div>
        </div>
        <!-- cover images -->
        <div class="tab-pane fade" id="tabCovers">
          <p class="small text-muted">Upload the cover of each issue. The cover marked <b>Current</b> is shown on the home page, the Current Issue page and the side column. All covers appear on Cover Pages and Archives.</p>
          <form id="coverForm" class="row g-2 adm-form mb-3 align-items-end">
            <div class="col-md-4"><label>Cover image (JPG / PNG) *</label><input class="form-control" type="file" name="img" accept="image/jpeg,image/png,image/webp" required></div>
            <div class="col-md-4"><label>Caption</label><input class="form-control" name="label" placeholder="October – December 2026 · Vol. 13, No. 4"></div>
            <div class="col-md-2"><div class="form-check mb-2"><input class="form-check-input" type="checkbox" name="current" id="covCur" checked><label class="form-check-label" for="covCur">Current cover</label></div></div>
            <div class="col-md-2"><button class="btn btn-brand w-100" type="submit" id="coverSave">Upload cover</button></div>
          </form>
          <div class="row g-3" id="admCovers"></div>
        </div>
        <!-- site details & editorial board -->
        <div class="tab-pane fade" id="tabSite">
          <p class="small text-muted">These details appear all over the website. Leave a field empty to hide it (for example, no Editor).</p>
          <form id="siteForm" class="row g-2 adm-form">
            <div class="col-md-4"><label>Chief Editor</label><input class="form-control" name="chiefEditor"></div>
            <div class="col-md-4"><label>Editor <span class="text-muted fw-normal">(empty = hidden)</span></label><input class="form-control" name="editor"></div>
            <div class="col-md-4"><label>Publisher</label><input class="form-control" name="publisher"></div>
            <div class="col-md-3"><label>ISSN</label><input class="form-control" name="issn"></div>
            <div class="col-md-3"><label>Impact factor</label><input class="form-control" name="impact"></div>
            <div class="col-md-3"><label>UGC Sr. No.</label><input class="form-control" name="ugc"></div>
            <div class="col-md-3"><label>Archives start year</label><input class="form-control" type="number" name="archiveFrom" min="1990" max="2100"></div>
            <div class="col-md-3"><label>Current volume</label><input class="form-control" name="volume" placeholder="Vol. 13, No. 1"></div>
            <div class="col-md-3"><label>Current issue months</label><input class="form-control" name="currentIssue" placeholder="January – March 2026"></div>
            <div class="col-md-3"><label>Email</label><input class="form-control" name="email"></div>
            <div class="col-md-3"><label>Phone (shown)</label><input class="form-control" name="phone"></div>
            <div class="col-md-3"><label>WhatsApp number <span class="text-muted fw-normal">(91…)</span></label><input class="form-control" name="whatsapp"></div>
            <div class="col-md-9"><label>Office address</label><input class="form-control" name="address"></div>
            <div class="col-md-4"><label>Fee – Indian authors</label><input class="form-control" name="feeIndia"></div>
            <div class="col-md-4"><label>Fee – foreign authors</label><input class="form-control" name="feeForeign"></div>
            <div class="col-md-4"><label>Fee – hard copy</label><input class="form-control" name="feeHard"></div>
            <div class="col-12 mt-3"><h6 class="mb-1">Editorial board</h6><p class="small text-muted mb-2">Shown on the Editorial Board page. “Top” puts the person in the highlighted top row.</p>
              <div class="adm-scroll" style="max-height:420px"><table class="adm-tbl"><thead><tr><th>Role</th><th>Name</th><th>Designation / Institution</th><th>Top</th><th></th></tr></thead><tbody id="brdRows"></tbody></table></div>
              <button class="btn btn-outline-brand btn-sm mt-2" type="button" id="brdAdd">+ Add person</button></div>
            <div class="col-12 mt-2"><button class="btn btn-brand px-4" type="submit">Save site details</button></div>
          </form>
        </div>
        <!-- chief editor only: members & login, protected by OTP -->
        <div class="tab-pane fade" id="tabOwner">
          <div id="ownLocked" class="lockbox">
            <h6>🔒 Protected settings</h6>
            <p class="small mb-2">To change the login ID or password, or to add or remove editor members, verify with the OTP sent to the authorized mobile <b class="phint"></b>.</p>
            <button class="btn btn-sky btn-sm" type="button" id="ownOtpBtn">Send OTP</button>
            <form id="ownOtpForm" class="d-flex gap-2 mt-2" style="max-width:360px">
              <input class="form-control" name="otp" inputmode="numeric" maxlength="6" placeholder="6-digit OTP" required>
              <button class="btn btn-brand" type="submit">Verify</button>
            </form>
          </div>
          <div id="ownOpen" style="display:none">
            <div class="alert alert-success small py-2">✔ Verified. Unlocked for <b id="ownTimer">10:00</b> minutes.</div>
            <h6>My login (chief editor)</h6>
            <form id="ownAccForm" class="row g-2 adm-form mb-4" style="max-width:560px">
              <div class="col-md-6"><input class="form-control" name="username" placeholder="New editor ID (optional)" autocomplete="username"></div>
              <div class="col-md-6"><input class="form-control" type="password" name="password" placeholder="New password (optional, min. 8)" minlength="8" autocomplete="new-password"></div>
              <div class="col-12"><button class="btn btn-brand" type="submit">Save my login</button></div>
            </form>
            <h6>Editor members</h6>
            <p class="small text-muted mb-2">Members log in with their own ID and password. They can upload and edit papers, manage readers and change site details, but cannot add members or change your login.</p>
            <form id="memAddForm" class="row g-2 adm-form mb-2">
              <div class="col-md-4"><input class="form-control" name="name" placeholder="Member name *" required></div>
              <div class="col-md-3"><input class="form-control" name="username" placeholder="Editor ID *" required></div>
              <div class="col-md-3"><input class="form-control" name="password" placeholder="Password (min. 8) *" minlength="8" required></div>
              <div class="col-md-2"><button class="btn btn-brand w-100" type="submit">Add member</button></div>
            </form>
          </div>
          <div class="adm-scroll mt-2"><table class="adm-tbl"><thead><tr><th>Name</th><th>Editor ID</th><th>Role</th><th>Added</th><th></th></tr></thead><tbody id="memRows"></tbody></table></div>
        </div>
        <!-- own password (members) -->
        <div class="tab-pane fade" id="tabSet">
          <div id="ownerPassNote" class="small text-muted" style="display:none">As chief editor, change your ID and password in <b>🔒 Members &amp; Login</b> (OTP to the registered mobile).</div>
          <div id="memberPass">
          <h6>Change editor password</h6>
          <form id="admPassForm" class="row g-2 adm-form" style="max-width:420px">
            <div class="col-12"><input class="form-control" type="password" name="current" placeholder="Current password" autocomplete="current-password" required></div>
            <div class="col-12"><input class="form-control" type="password" name="password" placeholder="New password (min. 8)" minlength="8" autocomplete="new-password" required></div>
            <div class="col-12"><button class="btn btn-brand" type="submit">Change password</button></div>
          </form>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>

</div><!-- /pages -->"""
rep("\n</div><!-- /pages -->", PAGES)

# footer: small admin link
rep("""      <span>© <span id="yr"></span> Dissrjournal · DISSRJ · <span data-cfg="publisher"></span></span>""",
    """      <span>© <span id="yr"></span> Dissrjournal · DISSRJ · <span data-cfg="publisher"></span> · <a href="#editor">Editor Login</a></span>""")

# ---------------------------------------------------------------- Hindi strings for the new parts
rep("""const EN = {};""", """Object.assign(HI, {
  loginReg:"लॉगिन / पंजीकरण", nPapers:"शोध पत्र", issueNote2:"सारांश पढ़ने के लिए किसी भी शोध पत्र पर क्लिक करें। पंजीकृत पाठक पूर्ण शोध पत्र PDF में डाउनलोड कर सकते हैं।",
  coverArch:"अंकों के कवर", sbReader:"पाठक प्रवेश", sbReaderP:"सारांश सभी के लिए निःशुल्क हैं। पूर्ण शोध पत्र डाउनलोड करने के लिए अपने ईमेल से निःशुल्क पंजीकरण करें।",
  login:"लॉगिन", register:"पंजीकरण", logout:"लॉगआउट", search:"खोजें", allIssuesOpt:"सभी अंक", paperT:"शोध पत्र",
  readerLogin:"पाठक लॉगिन", loginP:"पूर्ण शोध पत्र डाउनलोड करने के लिए अपने पंजीकृत ईमेल से लॉगिन करें।", lEmail2:"ईमेल", lPass:"पासवर्ड",
  noAcct:"नए पाठक?", regFree:"निःशुल्क पंजीकरण करें", forgot:"पासवर्ड भूल गए?", askEditor:"व्हाट्सएप पर संपादक से पूछें",
  readerReg:"पाठक पंजीकरण", regP:"पंजीकरण निःशुल्क है। पंजीकरण के बाद आप हर प्रकाशित शोध पत्र की पूर्ण PDF डाउनलोड कर सकते हैं।",
  lFull:"पूरा नाम *", lMobile2:"मोबाइल", lInst2:"संस्थान", lPassNew:"पासवर्ड (कम से कम 6 अक्षर) *", haveAcct:"पहले से पंजीकृत?",
  myAcct:"मेरा खाता", browsePapers:"शोध पत्र देखें", chPass:"पासवर्ड बदलें", save:"सहेजें", adminT:"संपादक पैनल",
  edForgot:"संपादक ID या पासवर्ड भूल गए?", edForgotP:"मुख्य संपादक पंजीकृत मोबाइल पर भेजे गए OTP से नया ID और पासवर्ड सेट कर सकते हैं", sendOtp:"OTP भेजें", edReset:"नया लॉगिन सेट करें",
  archYearsP:"किसी वर्ष को चुनें और उसके चारों त्रैमासिक अंक देखें। सारांश सभी के लिए खुले हैं।",
  subGateT:"शोध पत्र भेजने के लिए कृपया लॉगिन करें", subGateP:"अपने पंजीकृत ईमेल से लॉगिन करें या एक मिनट में निःशुल्क पंजीकरण करें। लॉगिन के बाद यहीं सबमिशन फ़ॉर्म खुलेगा और आपको शोध पत्र ID मिलेगी।",
  submitP3:"लॉगिन करें, फ़ॉर्म भरें और अपना शोध पत्र संलग्न करें। यह सीधे संपादकीय टीम तक पहुँचता है और आपको स्थिति जानने के लिए शोध पत्र ID मिलती है।",
  thanksP2:"धन्यवाद! आपका शोध पत्र संपादकीय टीम तक पहुँच गया है। प्रारंभिक समीक्षा के बाद हम आपसे संपर्क करेंगे।",
  statusP2:"या अपना शोध पत्र ID या शीर्षक व्हाट्सएप पर भेजें, हम स्थिति बताएँगे।",
  edLogin:"संपादक लॉगिन", edId:"संपादक ID", edLoginP:"केवल संपादक के लिए। शोध पत्र अपलोड एवं प्रबंधित करने के लिए अपना संपादक ID और पासवर्ड दर्ज करें।",
  phSearch:"शीर्षक, लेखक, मुख्य शब्द खोजें…", phCur:"वर्तमान पासवर्ड", phNew:"नया पासवर्ड"
});
const EN = {};""")

# ---------------------------------------------------------------- current issue TOC: keep old list as fallback
rep("""$("#toc").innerHTML = TOC.map(""", """const renderStaticToc = () => $("#toc").innerHTML = TOC.map(""")
rep("""  <div class="pp">pp. ${p.pp}</div></div>`).join("")).join("");""",
    """  <div class="pp">pp. ${p.pp}</div></div>`).join("")).join("");
renderStaticToc();""")

# ---------------------------------------------------------------- router: routes with a value (#paper/12, #login?next=…)
rep('''const ROUTES = ["home","about","editorial-board","indexing","ethics","current-issue","archives","guidelines","charges","submit","paper-status","covers","contact","thank-you"];''',
    '''const ROUTES = ["home","about","editorial-board","indexing","ethics","current-issue","archives","guidelines","charges","submit","paper-status","covers","contact","thank-you","papers","paper","login","register","account","admin"];''')
rep('''"publication-ethics":"ethics","thanks":"thank-you","submitted":"thank-you"};''',
    '''"publication-ethics":"ethics","thanks":"thank-you","submitted":"thank-you","articles":"papers","signin":"login","signup":"register","editor":"admin","editor-login":"admin","editor-panel":"admin"};''')
rep('''let curRoute="home";''', '''let curRoute="home", ROUTE_ARG="", ROUTE_QS=new URLSearchParams();
/* "#paper/12?x=1" -> {r:"paper", arg:"12", qs} */
function parseLoc(s){ s=(s||"").replace(/^[#\\/]+/,""); const [p,q]=s.split("?"); const parts=p.split("/"); return {r:norm(parts[0]), arg:decodeURIComponent(parts.slice(1).join("/")), qs:new URLSearchParams(q||"")}; }''')
rep('''  if(scroll) window.scrollTo({top:0,behavior:"auto"});
  const c=$("#nav");''', '''  if(scroll) window.scrollTo({top:0,behavior:"auto"});
  document.body.classList.toggle("admin-mode", route==="admin");
  if(window.onRoute) onRoute(route);
  const c=$("#nav");''')
rep('''function route(){
  const fromHash = location.hash ? norm(location.hash) : null;
  const fromPath = norm(decodeURIComponent(location.pathname));''', '''function route(){
  const h = location.hash ? parseLoc(location.hash) : null, pth = parseLoc(decodeURIComponent(location.pathname));
  const use = (h && h.r) ? h : (pth.r ? pth : null);
  if(use){ ROUTE_ARG=use.arg; ROUTE_QS=use.qs; }
  const fromHash = h ? h.r : null;
  const fromPath = pth.r;''')
rep('''addEventListener("hashchange",()=>show(norm(location.hash)||"home"));''',
    '''addEventListener("hashchange",()=>{ const h=parseLoc(location.hash); ROUTE_ARG=h.arg; ROUTE_QS=h.qs; show(h.r||"home"); });''')

# ---------------------------------------------------------------- the database-connected part of the page
APP_JS = (ROOT / "tools/app.js").read_text(encoding="utf-8")
rep('''/* ---------- start ---------- */''', APP_JS + '''\n/* ---------- start ---------- */''')

(ROOT / "public/index.html").write_text(src, encoding="utf-8")
print("public/index.html written,", len(src) // 1024, "KB")
