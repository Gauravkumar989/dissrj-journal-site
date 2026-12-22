/* =========================================================
   DATABASE-CONNECTED PART: papers, reader login, admin panel
   (talks to server.js through /api/…)
   ========================================================= */
let ME = { user:null, admin:false }, API_DOWN = false, ME_READY = false;
async function api(url, opt={}){
  const o = { credentials:"same-origin", ...opt };
  if(o.json){ o.method=o.method||"POST"; o.headers={"Content-Type":"application/json"}; o.body=JSON.stringify(o.json); delete o.json; }
  let r;
  try{ r = await fetch(url,o); }catch(e){ API_DOWN=true; throw new Error("Server is not reachable. Please check your internet connection and try again."); }
  let d={}; try{ d=await r.json(); }catch(e){}
  if(!r.ok) throw Object.assign(new Error(d.error||("Error "+r.status)),{status:r.status});
  return d;
}
const hiOn = () => LANG==="hi";
const tx = (en,hi) => hiOn()&&hi ? hi : en;
const issueLabel = p => [p.volume, p.issue_no?`No. ${p.issue_no}`:""].filter(Boolean).join(", ") + (p.period||p.year ? ` · ${[p.period,p.year].filter(Boolean).join(" ")}` : "");
const issueKey = p => `${p.volume}|${p.issue_no}`;
const fmtSize = b => b>1048576 ? (b/1048576).toFixed(1)+" MB" : Math.max(1,Math.round(b/1024))+" KB";
const dlUrl = (id,view) => `/api/papers/${id}/download${view?"?view=1":""}`;
/* full PDF: fetched in parts and joined in the browser (works on Vercel for any size) */
let PDF_BUSY=false;
async function fetchFile(base, view, logQs=""){
  if(PDF_BUSY) return; PDF_BUSY=true;
  const win = view ? window.open("", "_blank") : null;
  if(win) win.document.write("<p style='font-family:sans-serif;padding:2rem'>Opening the paper…</p>");
  try{
    const info=await api(base+logQs);
    toast(tx("Preparing the file…","फ़ाइल तैयार हो रही है…"));
    const parts=[];
    for(let i=0;i<info.parts;i++){
      const r=await fetch(`${base}/${i}`,{credentials:"same-origin"});
      if(!r.ok) throw new Error(tx("Could not load the PDF. Please try again.","PDF लोड नहीं हो सकी। फिर से प्रयास करें।"));
      parts.push(await r.arrayBuffer());
    }
    const url=URL.createObjectURL(new Blob(parts,{type:/\.pdf$/i.test(info.name)?"application/pdf":"application/octet-stream"}));
    if(win){ win.location.href=url; }
    else { const a=document.createElement("a"); a.href=url; a.download=info.name; document.body.appendChild(a); a.click(); a.remove(); toast(tx("Download started.","डाउनलोड शुरू हो गया।")); }
    setTimeout(()=>URL.revokeObjectURL(url), 120000);
  }catch(err){
    if(win) win.close();
    if(err.status===401 && /\/api\/papers\/(\d+)/.test(base)){ location.hash="login?next=paper/"+base.match(/papers\/(\d+)/)[1]; return; }
    toast(esc(err.message));
  }finally{ PDF_BUSY=false; }
}
const getPdf = (id, view) => fetchFile(`/api/papers/${id}/file`, view, view ? "" : "?log=1");
document.addEventListener("click",e=>{
  const a=e.target.closest("a[data-pdf]"); if(!a) return;
  e.preventDefault(); getPdf(a.dataset.pdf, a.dataset.view==="1");
});

/* ---------- who is logged in ---------- */
function drawEdLink(){ const k = ME.admin ? "adminT" : "edLogin"; $("#edLink").innerHTML = `🔑 <span data-i18n="${k}">${t(k)}</span>`; }
async function refreshMe(){
  try{ const d=await api("/api/auth/me"); ME={user:d.user, admin:d.admin}; }catch(e){ ME={user:null,admin:false}; }
  drawEdLink();
  const a=$("#acctLink");
  if(ME.user){
    a.href="#account";
    a.innerHTML=`<span class="av">${esc(initials(ME.user.name)||"R")}</span><span>${esc(ME.user.name.split(" ")[0])}</span>`;
    $("#sideReader").innerHTML=`<p class="small mb-2">${tx("Logged in as","लॉगिन:")} <b>${esc(ME.user.email)}</b>. ${tx("You can download full papers.","आप पूर्ण शोध पत्र डाउनलोड कर सकते हैं।")}</p><a href="#papers" class="btn btn-brand btn-sm w-100">${tx("Browse papers","शोध पत्र देखें")}</a>`;
  }else{
    a.href="#login"; a.innerHTML=`<span>${t("loginReg")}</span>`;
    $("#sideReader").innerHTML=`<p class="small mb-2">${t("sbReaderP")}</p><div class="d-flex gap-2"><a href="#login" class="btn btn-brand btn-sm flex-fill">${t("login")}</a><a href="#register" class="btn btn-outline-brand btn-sm flex-fill">${t("register")}</a></div>`;
  }
}

/* ---------- one paper row in a list ---------- */
function paperRow(p){
  const can = ME.user || ME.admin;
  const pdf = !p.has_file ? "" : can
    ? `<a class="pdf" href="${dlUrl(p.id)}" data-pdf="${p.id}"><svg width="12" height="12" style="fill:currentColor"><use href="#i-pdf"/></svg>PDF</a>`
    : `<a href="#login?next=paper/${p.id}" class="lock-ico" title="${tx("Login to download","डाउनलोड हेतु लॉगिन करें")}">🔒 PDF</a>`;
  return `<div class="art"><div>
    <h6><a href="#paper/${p.id}">${esc(p.title)}</a></h6>
    <div class="au">${esc(p.authors)}</div>
    <div class="meta"><a href="#paper/${p.id}">${tx("Abstract","सारांश")}</a>${pdf}<span class="text-muted">${esc(issueLabel(p))}</span></div>
  </div><div class="pp">${p.pages?`pp. ${esc(p.pages)}`:""}</div></div>`;
}
const secName = p => p.language==="Hindi" ? "हिंदी शोध पत्र" : ({"Research Paper":"Research Papers","Review Article":"Review Articles","Case Study":"Case Studies","Book Review":"Book Reviews"}[p.paper_type] || p.paper_type || "Papers");
function grouped(list){
  const order=[], g={};
  list.forEach(p=>{ const s=secName(p); if(!g[s]){g[s]=[];order.push(s);} g[s].push(p); });
  return order.map(s=>`<div class="toc-sec">${esc(s)}</div>`+g[s].map(paperRow).join("")).join("");
}

/* ---------- current issue = newest issue in the database ---------- */
async function loadCurrentIssue(){
  try{
    const {issues}=await api("/api/issues");
    if(!issues.length) return;                       // nothing uploaded yet → keep the sample list
    const i=issues[0];
    const {papers}=await api(`/api/papers?volume=${encodeURIComponent(i.volume)}&issue=${encodeURIComponent(i.issue_no)}`);
    $("#toc").innerHTML = grouped(papers) + `<p class="small text-muted mt-3 mb-0">${papers.length} ${tx("papers in this issue","शोध पत्र इस अंक में")}.</p>`;
  }catch(e){ /* server off: sample list stays */ }
}

/* ---------- archives: list of issues ---------- */
/* Archives: every year from ARCH_FROM (2015) to now, each with its 4 quarterly issues */
let ARCH_FROM=2015, ARCH_ISSUES=[], ARCH_YEAR=null;
const QUARTERS=[["1","January – March","जनवरी – मार्च"],["2","April – June","अप्रैल – जून"],["3","July – September","जुलाई – सितंबर"],["4","October – December","अक्टूबर – दिसंबर"]];
const volOf = y => `Vol. ${y-2013}`;       // Vol. 13 = 2026
function archYears(){
  const ys=ARCH_ISSUES.map(i=>parseInt(i.year,10)).filter(Boolean);
  const hi=Math.max(new Date().getFullYear(), 2026, ...ys), lo=Math.min(ARCH_FROM, ...ys);
  const out=[]; for(let y=hi;y>=lo;y--) out.push(y); return out;
}
function drawArchive(){
  const years=archYears(), count=y=>ARCH_ISSUES.filter(i=>+i.year===y).reduce((a,i)=>a+i.count,0);
  if(!ARCH_YEAR || !years.includes(ARCH_YEAR)) ARCH_YEAR = years.find(y=>count(y)) || years[0];
  const y=ARCH_YEAR, list=ARCH_ISSUES.filter(i=>+i.year===y);
  const quarters=QUARTERS.map(([n,en,hi])=>{
    const iss=list.find(i=>String(i.issue_no)===n) || list.find(i=>(i.period||"").toLowerCase().startsWith(en.slice(0,3).toLowerCase()));
    return iss ? `<div class="col-6 col-md-3"><a class="q-card" href="#papers?issue=${encodeURIComponent(issueKey(iss))}"><b>${esc(tx(en,hi))}</b><span class="s">${esc(iss.volume||volOf(y))}, No. ${esc(iss.issue_no||n)}</span><div class="mt-2"><span class="tag">${iss.count} ${tx("papers","शोध पत्र")}</span></div></a></div>`
               : `<div class="col-6 col-md-3"><div class="q-card empty"><b>${esc(tx(en,hi))}</b><span class="s">${volOf(y)}, No. ${n}</span><div class="small text-muted mt-2">${tx("Papers not added yet","शोध पत्र अभी नहीं जोड़े गए")}</div></div></div>`;
  }).join("");
  const extra=list.filter(i=>!QUARTERS.some(([n])=>String(i.issue_no)===n)).map(i=>`<a class="issue-row text-decoration-none mt-2" href="#papers?issue=${encodeURIComponent(issueKey(i))}"><b style="color:var(--navy)">${esc(issueLabel(i))}</b><span class="tag">${i.count}</span></a>`).join("");
  $("#issueList").innerHTML = `<div class="yr-chips mb-3">${years.map(v=>`<button type="button" class="yr-chip ${v===y?"on":""}" data-year="${v}">${v}<small>${count(v)?count(v)+" "+tx("papers","शोध पत्र"):volOf(v)}</small></button>`).join("")}</div>
    <h5 class="mb-3">${y} · ${volOf(y)}</h5><div class="row g-3">${quarters}</div>${extra}`;
}
document.addEventListener("click",e=>{ const b=e.target.closest(".yr-chip"); if(b){ ARCH_YEAR=+b.dataset.year; drawArchive(); } });
async function loadIssueList(){
  try{
    const {issues}=await api("/api/issues");
    ARCH_ISSUES=issues; if(ROUTE_QS.get("year")) ARCH_YEAR=+ROUTE_QS.get("year"); drawArchive();
    const sel=$("#issueFilter"), cur=sel.value;
    sel.innerHTML=`<option value="">${t("allIssuesOpt")}</option>`+issues.map(i=>`<option value="${esc(issueKey(i))}">${esc(issueLabel(i))}</option>`).join("");
    sel.value=cur;
  }catch(e){ ARCH_ISSUES=[]; drawArchive(); }
}

/* ---------- all papers + search ---------- */
async function loadPapers(){
  const f=$("#paperSearch"), q=new URLSearchParams();
  if(f.q.value.trim()) q.set("q",f.q.value.trim());
  if(f.issue.value){ const [v,n]=f.issue.value.split("|"); q.set("volume",v); q.set("issue",n); }
  if(f.subject.value) q.set("subject",f.subject.value);
  $("#paperList").innerHTML=`<div class="text-muted small">Loading…</div>`;
  try{
    const {papers}=await api("/api/papers?"+q);
    $("#paperCount").textContent = `${papers.length} ${tx("paper(s) found","शोध पत्र मिले")}`;
    $("#paperList").innerHTML = papers.length ? papers.map(paperRow).join("") : `<div class="text-muted">${tx("No papers found.","कोई शोध पत्र नहीं मिला।")}</div>`;
  }catch(e){ $("#paperCount").textContent=""; $("#paperList").innerHTML=`<div class="alert alert-warning small mb-0">${esc(e.message)}</div>`; }
}
$("#subjFilter").innerHTML=`<option value="">${tx("All subjects","सभी विषय")}</option>`+SUBJECTS.map(s=>`<option>${s}</option>`).join("");
$("#subjOptions").innerHTML=SUBJECTS.map(s=>`<option value="${s}">`).join("");
$("#paperSearch").addEventListener("submit",e=>{e.preventDefault();loadPapers();});
$("#issueFilter").addEventListener("change",loadPapers);
$("#subjFilter").addEventListener("change",loadPapers);

/* ---------- one paper: details + abstract for all, PDF for registered readers ---------- */
const GHOST = "Introduction. The present study examines the background of the problem in detail and reviews the earlier literature on the subject. Research methodology, sources of data, sampling and tools of analysis are described in the following sections, along with the objectives and hypotheses of the study. Results and discussion are presented with tables and figures, followed by the conclusion, suggestions and the list of references. ".repeat(3);
async function showPaper(id){
  const box=$("#paperView");
  box.innerHTML=`<div class="text-muted">Loading…</div>`;
  try{
    const {paper:p, canDownload}=await api(`/api/papers/${encodeURIComponent(id)}`);
    const kws=(p.keywords||"").split(/[,;]/).map(s=>s.trim()).filter(Boolean);
    const year=p.year||"";
    const cite=`${p.authors} (${year}). ${p.title}. <i>Deepak: An International Social Science Research Journal</i>${p.volume?`, ${p.volume.replace(/^vol\.?\s*/i,"")}`:""}${p.issue_no?`(${p.issue_no})`:""}${p.pages?`, ${p.pages}`:""}. ISSN ${CONFIG.issn}.`;
    let access;
    if(!p.has_file) access=`<div class="dl-box small">${tx("The full paper PDF will be available soon.","पूर्ण शोध पत्र PDF जल्द उपलब्ध होगी।")}</div>`;
    else if(canDownload) access=`<div class="dl-box"><div class="fw-bold mb-2" style="color:var(--navy)">📄 ${tx("Full paper","पूर्ण शोध पत्र")}</div>
        <div class="d-flex flex-wrap gap-2"><a class="btn btn-brand" href="${dlUrl(p.id)}" data-pdf="${p.id}">⬇ ${tx("Download PDF","PDF डाउनलोड करें")}</a><a class="btn btn-outline-brand" href="${dlUrl(p.id,1)}" data-pdf="${p.id}" data-view="1">${tx("Read online","ऑनलाइन पढ़ें")}</a></div></div>`;
    else access=`<div class="locked"><div class="ghost" aria-hidden="true">${GHOST}</div><div class="over">
        <div class="big">🔒</div><h5 class="mt-2 mb-1">${tx("Full paper is for registered readers","पूर्ण शोध पत्र केवल पंजीकृत पाठकों के लिए")}</h5>
        <p class="small text-muted mb-3">${tx("Log in with your registered email to download the complete PDF. Registration is free.","पूरी PDF डाउनलोड करने के लिए अपने पंजीकृत ईमेल से लॉगिन करें। पंजीकरण निःशुल्क है।")}</p>
        <div class="d-flex flex-wrap gap-2 justify-content-center"><a class="btn btn-brand px-4" href="#login?next=paper/${p.id}">${t("login")}</a><a class="btn btn-outline-brand px-4" href="#register?next=paper/${p.id}">${t("regFree")}</a></div></div></div>`;
    box.innerHTML=`
      <div class="small"><a href="#papers?issue=${encodeURIComponent(issueKey(p))}">${esc(issueLabel(p))}</a></div>
      <h2 class="panel-title paper-title">${esc(p.title)}</h2>
      <div class="mb-2"><span class="tag">${esc(p.paper_type||"Research Paper")}</span>${p.language?`<span class="tag m">${esc(p.language)}</span>`:""}${p.subject?`<span class="tag">${esc(p.subject)}</span>`:""}</div>
      <div class="paper-au">${esc(p.authors)}</div>
      ${p.affiliation?`<div class="paper-aff">${esc(p.affiliation)}</div>`:""}
      <table class="tbl mt-3">
        <tr><td>${tx("Published in","प्रकाशित")}</td><td>DISSRJ, ${esc(issueLabel(p))}</td></tr>
        ${p.pages?`<tr><td>${tx("Pages","पृष्ठ")}</td><td>${esc(p.pages)}</td></tr>`:""}
        <tr><td>ISSN</td><td>${esc(CONFIG.issn)}</td></tr>
        ${p.doi?`<tr><td>DOI</td><td>${esc(p.doi)}</td></tr>`:""}
        <tr><td>${tx("Views / Downloads","देखा / डाउनलोड")}</td><td>${p.views+1} / ${p.downloads}</td></tr>
      </table>
      <div class="abs-h">${tx("Abstract","सारांश")}</div>
      <div class="abstract">${p.abstract?esc(p.abstract):`<span class="text-muted">${tx("Abstract not added yet.","सारांश अभी नहीं जोड़ा गया।")}</span>`}</div>
      ${kws.length?`<div class="abs-h">${tx("Keywords","मुख्य शब्द")}</div><div class="kw">${kws.map(k=>`<span>${esc(k)}</span>`).join("")}</div>`:""}
      ${access}
      <div class="abs-h">${tx("How to cite","संदर्भ कैसे दें")}</div>
      <div class="cite" id="citeTxt">${esc(cite).replace(/&lt;(\/?)i&gt;/g,"<$1i>")}</div>
      <button class="btn btn-sm btn-outline-brand mt-2" type="button" id="citeCopy">${tx("Copy citation","संदर्भ कॉपी करें")}</button>`;
    document.title = p.title + " · DISSRJ";
    $("#crumbName").textContent = p.title.length>60 ? p.title.slice(0,60)+"…" : p.title;
    $("#citeCopy").onclick=()=>{ navigator.clipboard?.writeText($("#citeTxt").innerText).then(()=>toast(tx("Citation copied.","संदर्भ कॉपी हुआ।"))); };
  }catch(e){
    box.innerHTML=`<div class="alert alert-warning mb-0">${esc(e.message)}</div><a href="#papers" class="btn btn-brand btn-sm mt-3">${t("nPapers")}</a>`;
  }
}

/* ---------- reader login / register / account ---------- */
const nextRoute = () => ROUTE_QS.get("next") || "account";
function busy(btn,on){ if(on){btn.dataset.txt=btn.innerHTML;btn.disabled=true;btn.innerHTML="…";} else {btn.disabled=false;btn.innerHTML=btn.dataset.txt;} }
$("#loginForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target, b=f.querySelector("button"); busy(b,true);
  try{ await api("/api/auth/login",{json:{email:f.email.value,password:f.password.value}}); f.reset(); await refreshMe();
       toast(tx("Welcome back!","स्वागत है!")); location.hash=nextRoute(); }
  catch(err){ toast(esc(err.message)); } finally{ busy(b,false); }
});
$("#regForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target, b=f.querySelector("button"); busy(b,true);
  try{ await api("/api/auth/register",{json:Object.fromEntries(new FormData(f))}); f.reset(); await refreshMe();
       toast(tx("Registration successful. You can now download papers.","पंजीकरण सफल। अब आप शोध पत्र डाउनलोड कर सकते हैं।")); location.hash=nextRoute(); }
  catch(err){ toast(esc(err.message)); } finally{ busy(b,false); }
});
$("#logoutBtn").onclick=async()=>{ try{await api("/api/auth/logout",{method:"POST"});}catch(e){} await refreshMe(); location.hash="home"; };
$("#userPassForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target;
  try{ await api("/api/auth/password",{json:{current:f.current.value,password:f.password.value}}); f.reset(); toast(tx("Password changed.","पासवर्ड बदल गया।")); }
  catch(err){ toast(esc(err.message)); }
});
document.addEventListener("click",e=>{ // keep ?next=… when switching between login and register
  const a=e.target.closest("[data-keepnext]"); if(a && ROUTE_QS.get("next")){ e.preventDefault(); location.hash=a.getAttribute("href").slice(1)+"?next="+encodeURIComponent(ROUTE_QS.get("next")); }
});

/* ---------- admin panel ---------- */
let ADM_PAPERS=[];
let ADM={};
async function openAdmin(){
  try{ const d=await api("/api/admin/me"); ADM={...d.admin, unlockedUntil:Date.now()+d.unlockedUntil}; $$(".phint").forEach(e=>e.textContent=d.phoneHint);
    $("#admName").textContent=(d.admin.name?d.admin.name+" · ":"")+d.admin.username+(d.admin.role==="owner"?" (chief editor)":" (editor)");
    const own=d.admin.role==="owner";
    $("#tabOwnerLi").style.display=own?"":"none"; $("#ownerPassNote").style.display=own?"":"none"; $("#memberPass").style.display=own?"none":"";
    if(own){ drawLock(); loadMembers(); } $("#admLogin").style.display="none"; $("#admPanel").style.display=""; loadAdmin(); }
  catch(e){ $("#admPanel").style.display="none"; $("#admLogin").style.display=""; if(e.status!==401) toast(esc(e.message)); }
}
$("#admLoginForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target, b=f.querySelector("button"); busy(b,true);
  try{ await api("/api/admin/login",{json:{username:f.username.value,password:f.password.value}}); f.reset(); ME.admin=true; drawEdLink(); toast("Welcome, editor."); openAdmin(); }
  catch(err){ toast(esc(err.message)); } finally{ busy(b,false); }
});
$("#admLogout").onclick=async()=>{ try{await api("/api/admin/logout",{method:"POST"});}catch(e){} ME.admin=false; drawEdLink(); openAdmin(); };

function loadAdmin(){ admStats(); admPapers(); admUsers(); admDownloads(); fillSiteForm(); admSubs(); drawAdmCovers(); }
async function admStats(){
  try{ const s=await api("/api/admin/stats");
    $("#admStats").innerHTML=[["Papers",s.papers],["New submissions",s.new_submissions],["Registered readers",s.users],["Downloads",s.downloads],["Abstract views",s.views]]
      .map(([k,v])=>`<div class="col-6 col-md"><div class="adm-stat"><b>${v}</b><span>${k}</span></div></div>`).join("");
  }catch(e){}
}
async function admPapers(){
  try{ ADM_PAPERS=(await api("/api/admin/papers")).papers; drawAdmPapers(); }catch(e){ toast(esc(e.message)); }
}
function drawAdmPapers(){
  const q=$("#admPaperFilter").value.toLowerCase();
  const list=ADM_PAPERS.filter(p=>!q || (p.title+" "+p.authors+" "+p.volume+" "+p.period+" "+p.year).toLowerCase().includes(q));
  $("#admPapers").innerHTML = list.length ? list.map(p=>`<tr>
    <td>${p.id}</td>
    <td><a href="#paper/${p.id}" target="_blank"><b>${esc(p.title)}</b></a><div class="text-muted">${esc(p.authors)}</div>${p.status==="draft"?'<span class="pill dr">draft</span>':""}${p.abstract?"":' <span class="pill no">no abstract</span>'}</td>
    <td class="text-nowrap">${esc([p.volume,p.issue_no?"No. "+p.issue_no:""].filter(Boolean).join(", "))}<div class="text-muted">${esc([p.period,p.year].filter(Boolean).join(" "))}</div></td>
    <td class="text-nowrap">${esc(p.pages)}</td>
    <td>${p.has_file?`<a href="${dlUrl(p.id,1)}" data-pdf="${p.id}" data-view="1" class="pill ok">PDF ${fmtSize(p.file_size)}</a>`:'<span class="pill no">none</span>'}</td>
    <td>${p.views} / ${p.downloads}</td>
    <td class="text-nowrap"><button class="btn btn-sm btn-sky" data-edit="${p.id}">Edit</button> <button class="btn btn-sm btn-outline-danger" data-del="${p.id}">Delete</button></td>
  </tr>`).join("") : `<tr><td colspan="7" class="text-muted p-3">No papers yet. Use “+ Upload paper”.</td></tr>`;
}
$("#admPaperFilter").addEventListener("input",drawAdmPapers);
$("#admPapers").addEventListener("click",async e=>{
  const ed=e.target.closest("[data-edit]"), del=e.target.closest("[data-del]");
  if(ed){ const p=ADM_PAPERS.find(x=>x.id==ed.dataset.edit); fillPaperForm(p); }
  if(del){ const p=ADM_PAPERS.find(x=>x.id==del.dataset.del);
    if(!confirm(`Delete this paper and its PDF?\n\n${p.title}`)) return;
    try{ await api(`/api/admin/papers/${p.id}`,{method:"DELETE"}); toast("Paper deleted."); admPapers(); admStats(); }catch(err){ toast(esc(err.message)); } }
});
const PF=$("#paperForm");
function showFormTab(){ bootstrap.Tab.getOrCreateInstance($("#tabFormBtn")).show(); }
function fillPaperForm(p){
  PF.reset();
  ["id","title","authors","affiliation","abstract","keywords","subject","volume","issue_no","period","year","pages","language","paper_type","sort_order","status","doi"].forEach(k=>{ if(PF[k]) PF[k].value=p[k]??""; });
  $("#admFormTitle").textContent=`Edit paper #${p.id}`;
  $("#paperSave").textContent="Save changes";
  $("#pdfNote").textContent = p.has_file ? `— current: ${p.original_name||"PDF"} (${fmtSize(p.file_size)}). Choose a file only to replace it.` : "— no PDF yet";
  showFormTab(); window.scrollTo({top:PF.getBoundingClientRect().top+scrollY-120});
}
function resetPaperForm(){
  const keep={}; ["volume","issue_no","period","year","language","paper_type"].forEach(k=>keep[k]=PF[k].value); // handy when uploading a whole issue
  PF.reset(); PF.id.value=""; Object.entries(keep).forEach(([k,v])=>PF[k].value=v);
  $("#admFormTitle").textContent="Upload new paper"; $("#paperSave").textContent="Save paper";
  $("#pdfNote").textContent="— only registered readers can download it";
}
$("#paperReset").onclick=resetPaperForm;
$("#tabFormBtn").addEventListener("click",()=>{ if(PF.id.value && !confirm("Stop editing and start a new paper?")) return; if(PF.id.value) resetPaperForm(); });
/* save: paper details as JSON, then the PDF in 3 MB parts (works on Vercel, which allows 4.5 MB per request) */
const PART = 3*1024*1024;
function sendPart(url, blob, onprog){
  return new Promise((ok,fail)=>{
    const x=new XMLHttpRequest(); x.open("PUT",url); x.setRequestHeader("Content-Type","application/octet-stream");
    x.upload.onprogress=ev=>{ if(ev.lengthComputable) onprog(ev.loaded); };
    x.onload=()=>{ let d={}; try{d=JSON.parse(x.responseText);}catch(e){} x.status<300 ? ok(d) : fail(new Error(d.error||("Upload failed ("+x.status+")"))); };
    x.onerror=()=>fail(new Error("Upload failed. Check your internet connection."));
    x.send(blob);
  });
}
PF.addEventListener("submit",async e=>{
  e.preventDefault();
  if(!PF.title.value.trim()||!PF.authors.value.trim()){ toast("Title and author(s) are required."); return; }
  const fd=new FormData(PF), editId=fd.get("id"), file=PF.pdf.files[0];
  fd.delete("id"); fd.delete("pdf");
  if(file && !/\.pdf$/i.test(file.name)){ toast("Only PDF files can be uploaded."); return; }
  const bar=$("#upProg"), btn=$("#paperSave"), fill=bar.firstElementChild;
  bar.style.display="block"; fill.style.width="0"; btn.disabled=true;
  let id=editId;
  try{
    const json=Object.fromEntries(fd);
    if(id) await api(`/api/admin/papers/${id}`,{method:"PUT",json}); else id=(await api("/api/admin/papers",{json})).id;
    if(file){
      const upload=[...crypto.getRandomValues(new Uint8Array(12))].map(b=>b.toString(16).padStart(2,"0")).join("");
      const total=Math.max(1,Math.ceil(file.size/PART));
      for(let i=0;i<total;i++){
        await sendPart(`/api/admin/papers/${id}/pdf?upload=${upload}&part=${i}&total=${total}&name=${encodeURIComponent(file.name)}`,
          file.slice(i*PART,(i+1)*PART), n=>fill.style.width=((i*PART+n)/file.size*100)+"%");
      }
    }
    fill.style.width="100%";
    toast(editId?"Paper updated.":"Paper uploaded and published. You can upload the next one."); resetPaperForm();
    if(editId) bootstrap.Tab.getOrCreateInstance(document.querySelector('[data-bs-target="#tabPapers"]')).show();
  }catch(err){
    toast(esc(err.message) + (!editId && id ? " The details were saved; open the paper with Edit to add the PDF again." : ""));
  }
  btn.disabled=false; bar.style.display="none";
  admPapers(); admStats(); loadCurrentIssue(); loadIssueList();
});

async function admUsers(){
  try{ const {users}=await api("/api/admin/users");
    $("#admUsers").innerHTML = users.length ? users.map(u=>`<tr>
      <td><b>${esc(u.name)}</b><div class="text-muted">${esc(u.email)}</div></td>
      <td>${esc(u.institution||"")}<div class="text-muted">${esc(u.phone||"")}</div></td>
      <td class="text-nowrap">${esc((u.created_at||"").slice(0,10))}</td>
      <td class="text-nowrap">${esc((u.last_login||"—").slice(0,16))}</td>
      <td>${u.downloads}</td>
      <td>${u.status==="active"?'<span class="pill ok">active</span>':'<span class="pill no">blocked</span>'}</td>
      <td class="text-nowrap"><button class="btn btn-sm btn-outline-secondary" data-ublock="${u.id}" data-st="${u.status==="active"?"blocked":"active"}">${u.status==="active"?"Block":"Unblock"}</button>
        <button class="btn btn-sm btn-outline-secondary" data-upass="${u.id}">Reset password</button>
        <button class="btn btn-sm btn-outline-danger" data-udel="${u.id}" data-email="${esc(u.email)}">Delete</button></td></tr>`).join("")
      : `<tr><td colspan="7" class="text-muted p-3">No readers registered yet.</td></tr>`;
  }catch(e){}
}
$("#admUsers").addEventListener("click",async e=>{
  const b=e.target.closest("button"); if(!b) return;
  try{
    if(b.dataset.ublock) await api(`/api/admin/users/${b.dataset.ublock}`,{method:"PATCH",json:{status:b.dataset.st}});
    else if(b.dataset.upass){ const pw=prompt("New password for this reader (min. 6 characters):"); if(!pw) return; await api(`/api/admin/users/${b.dataset.upass}`,{method:"PATCH",json:{password:pw}}); toast("Password changed. Tell the reader the new password."); }
    else if(b.dataset.udel){ if(!confirm(`Delete reader ${b.dataset.email}?`)) return; await api(`/api/admin/users/${b.dataset.udel}`,{method:"DELETE"}); }
    admUsers(); admStats();
  }catch(err){ toast(esc(err.message)); }
});
$("#addUserForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target;
  try{ await api("/api/admin/users",{json:Object.fromEntries(new FormData(f))}); f.reset(); toast("Reader added."); admUsers(); admStats(); }
  catch(err){ toast(esc(err.message)); }
});
async function admDownloads(){
  try{ const {downloads}=await api("/api/admin/downloads");
    $("#admDl").innerHTML = downloads.length ? downloads.map(d=>`<tr><td class="text-nowrap">${esc(d.at)}</td><td>${esc(d.who||"")}</td><td>${d.paper_id?`<a href="#paper/${d.paper_id}" target="_blank">${esc(d.title||"")}</a>`:"(deleted paper)"}</td><td>${esc(d.ip||"")}</td></tr>`).join("")
      : `<tr><td colspan="4" class="text-muted p-3">No downloads yet.</td></tr>`;
  }catch(e){}
}
$("#admPassForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target;
  try{ await api("/api/admin/password",{json:{current:f.current.value,password:f.password.value}}); f.reset(); toast("Editor password changed."); }
  catch(err){ toast(esc(err.message)); }
});

/* ---------- site details & editorial board (saved in the database) ---------- */
let SITE={};
function drawBoard(){
  $("#boardGrid").innerHTML = BOARD.filter(b=>b.name).map(b=>`<div class="col-md-6"><div class="ed-row ${b.lead?'ed-lead':''}"><div class="ed-av">${esc(initials(b.name))}</div><div><div class="r">${esc(b.role)}</div><h6>${fmt(b.name)}</h6><p>${fmt(b.aff||"")}</p></div></div></div>`).join("");
}
function applyConfig(){
  fillCfg();
  $$("[data-wa]").forEach(a=>a.href=WA());
  $$("[data-email-link]").forEach(a=>{ a.href = isMobile ? MAILTO() : GMAIL("Query – DISSRJ","Dear Editor,\n\n"); a.title="Send email to "+CONFIG.email; });
  drawBoard();
}
async function loadSettings(){
  try{
    SITE=await api("/api/settings");
    if(SITE.config) Object.assign(CONFIG, SITE.config);
    if(Array.isArray(SITE.board) && SITE.board.length){ BOARD.length=0; SITE.board.forEach(b=>BOARD.push(b)); }
    if(SITE.archiveFrom) ARCH_FROM=+SITE.archiveFrom;
    applyConfig(); if(curRoute==="archives") drawArchive();
  }catch(e){}
}
const SITE_KEYS=["chiefEditor","editor","publisher","issn","impact","ugc","volume","currentIssue","email","phone","whatsapp","address","feeIndia","feeForeign","feeHard"];
const brdRow = b => `<tr class="brd-row"><td><input class="form-control" data-k="role" value="${esc(b.role||"")}"></td><td><input class="form-control" data-k="name" value="${esc(b.name||"")}"></td><td><input class="form-control" data-k="aff" value="${esc(b.aff||"")}"></td><td class="text-center"><input type="checkbox" class="form-check-input" data-k="lead" ${b.lead?"checked":""}></td><td><button type="button" class="btn btn-sm btn-outline-danger" data-brdel>✕</button></td></tr>`;
function fillSiteForm(){
  const f=$("#siteForm"); SITE_KEYS.forEach(k=>f[k].value=CONFIG[k]??""); f.archiveFrom.value=ARCH_FROM;
  $("#brdRows").innerHTML=BOARD.map(brdRow).join("");
}
$("#brdAdd").onclick=()=>{ $("#brdRows").insertAdjacentHTML("beforeend",brdRow({role:"Review Board"})); $("#brdRows tr:last-child [data-k=name]").focus(); };
$("#brdRows").addEventListener("click",e=>{ if(e.target.closest("[data-brdel]")) e.target.closest("tr").remove(); });
$("#siteForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target, config={}; SITE_KEYS.forEach(k=>config[k]=f[k].value.trim());
  const board=[...$$("#brdRows tr")].map(tr=>({role:tr.querySelector("[data-k=role]").value.trim(),name:tr.querySelector("[data-k=name]").value.trim(),aff:tr.querySelector("[data-k=aff]").value.trim(),lead:tr.querySelector("[data-k=lead]").checked})).filter(b=>b.name);
  try{ await api("/api/admin/settings",{method:"PUT",json:{config,board,archiveFrom:f.archiveFrom.value}}); toast("Site details saved. Visitors see them now."); await loadSettings(); fillSiteForm(); }
  catch(err){ toast(esc(err.message)); }
});

/* ---------- OTP: chief editor's protected settings ---------- */
let LOCK_T=null;
function drawLock(){
  const left=(ADM.unlockedUntil||0)-Date.now(), open=left>0;
  $("#ownLocked").style.display=open?"none":""; $("#ownOpen").style.display=open?"":"none";
  clearInterval(LOCK_T);
  if(open) LOCK_T=setInterval(()=>{ const l=ADM.unlockedUntil-Date.now(); if(l<=0){ drawLock(); return; } $("#ownTimer").textContent=`${Math.floor(l/60000)}:${String(Math.floor(l/1000)%60).padStart(2,"0")}`; },1000);
}
async function sendOtp(url,btn){
  btn.disabled=true;
  try{ const d=await api(url,{method:"POST",json:{}}); toast(`OTP sent to ${esc(d.to)}. It is valid for 5 minutes.`); let n=60; const txt=btn.textContent; btn.textContent=`Resend in ${n}s`; const iv=setInterval(()=>{ n--; btn.textContent=`Resend in ${n}s`; if(n<=0){ clearInterval(iv); btn.disabled=false; btn.textContent=txt; } },1000); }
  catch(err){ btn.disabled=false; toast(esc(err.message)); }
}
$("#ownOtpBtn").onclick=e=>sendOtp("/api/admin/otp",e.currentTarget);
$("#resetOtpBtn").onclick=e=>sendOtp("/api/admin/reset/otp",e.currentTarget);
$("#ownOtpForm").addEventListener("submit",async e=>{
  e.preventDefault();
  try{ const d=await api("/api/admin/otp/verify",{json:{otp:e.target.otp.value}}); e.target.reset(); ADM.unlockedUntil=Date.now()+d.unlockedUntil; drawLock(); loadMembers(); toast("Verified."); }
  catch(err){ toast(esc(err.message)); }
});
function lockedErr(err){ if(/verify with the OTP/.test(err.message)){ ADM.unlockedUntil=0; drawLock(); } toast(esc(err.message)); }
$("#ownAccForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target;
  if(!f.username.value.trim() && !f.password.value){ toast("Enter a new editor ID or a new password."); return; }
  try{ await api("/api/admin/account",{json:{username:f.username.value.trim(),password:f.password.value}}); f.reset(); toast("Your login details are changed. Use them next time you log in."); openAdmin(); }
  catch(err){ lockedErr(err); }
});
async function loadMembers(){
  try{ const {members}=await api("/api/admin/members"); const open=(ADM.unlockedUntil||0)>Date.now();
    $("#memRows").innerHTML=members.map(m=>`<tr><td><b>${esc(m.name||"—")}</b></td><td>${esc(m.username)}</td><td>${m.role==="owner"?'<span class="pill ok">chief editor</span>':'<span class="pill dr">editor</span>'}</td><td class="text-nowrap">${esc((m.created_at||"").slice(0,10))}</td>
      <td class="text-nowrap">${m.role==="owner"||!open?"":`<button class="btn btn-sm btn-outline-secondary" data-mpass="${m.id}">Reset password</button> <button class="btn btn-sm btn-outline-danger" data-mdel="${m.id}" data-n="${esc(m.username)}">Remove</button>`}</td></tr>`).join("");
  }catch(e){}
}
$("#memAddForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target;
  try{ await api("/api/admin/members",{json:Object.fromEntries(new FormData(f))}); f.reset(); toast("Member added. Give them their editor ID and password."); loadMembers(); }
  catch(err){ lockedErr(err); }
});
$("#memRows").addEventListener("click",async e=>{
  const b=e.target.closest("button"); if(!b) return;
  try{
    if(b.dataset.mpass){ const pw=prompt("New password for this member (min. 8 characters):"); if(!pw) return; await api(`/api/admin/members/${b.dataset.mpass}/password`,{json:{password:pw}}); toast("Member's password changed."); }
    if(b.dataset.mdel){ if(!confirm(`Remove editor member ${b.dataset.n}? They will not be able to log in.`)) return; await api(`/api/admin/members/${b.dataset.mdel}/remove`,{json:{}}); toast("Member removed."); loadMembers(); }
  }catch(err){ lockedErr(err); }
});
/* forgot ID/password on the login box */
$("#admResetForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target;
  try{ const u=f.username.value.trim(); const d=await api("/api/admin/reset",{json:{otp:f.otp.value,username:u,password:f.password.value}}); f.reset(); $("#admForgot").open=false;
    if(d.created){ setupMode(false); $("#admLoginForm").username.value=u; toast("Chief editor login created. Log in with it now."); }
    else toast("New login saved. Log in with it now."); }
  catch(err){ toast(esc(err.message)); }
});
/* first time (no editor account yet): the login box becomes "create the chief editor login" with an OTP */
function setupMode(on){
  const F=$("#admForgot"), sm=F.querySelector("summary"), p=F.querySelector("p span"), u=$("#admResetForm").username, b=$("#admResetForm button");
  $("#admLoginForm").style.display=on?"none":""; $("#admSetupNote").style.display=on?"":"none";
  [sm,p,b].forEach(x=>x.removeAttribute("data-i18n"));
  sm.textContent=on?"Create the chief editor login":"Forgot editor ID or password?";
  p.textContent=on?"No editor account exists yet. Press Send OTP; the code goes to":"The chief editor can set a new ID and password with an OTP sent to";
  u.placeholder=on?"Choose your editor ID":"New editor ID (leave empty to keep it)"; u.required=on; u.value=on?"BhardwajSonu":"";
  b.textContent=on?"Create login":"Set new login"; if(on) F.open=true;
}
api("/api/admin/phone-hint").then(d=>{ $$(".phint").forEach(e=>e.textContent=d.phoneHint); if(d.setup) setupMode(true); }).catch(()=>{});

/* upload form: year + issue no. fill in the volume and months */
function autoIssue(){
  const y=parseInt(PF.year.value,10), q=QUARTERS.find(([n])=>n===PF.issue_no.value.trim());
  if(y>2013 && y<2100) PF.volume.value=volOf(y);
  if(q) PF.period.value=q[1];
}
PF.year.addEventListener("change",autoIssue); PF.issue_no.addEventListener("change",autoIssue);

/* ---------- paper submissions (authors log in first) ---------- */
const ST_LABEL = {uploading:["Upload not finished","अपलोड अधूरा"], received:["Received","प्राप्त"], under_review:["Under review","समीक्षा में"],
  revision:["Revision needed","संशोधन आवश्यक"], accepted:["Accepted","स्वीकृत"], rejected:["Not accepted","अस्वीकृत"], published:["Published","प्रकाशित"]};
const stPill = st => `<span class="st st-${esc(st)}">${esc(tx(...(ST_LABEL[st]||[st])))}</span>`;
const SF=$("#subForm");
function drawSubmit(){
  const ok=!!ME.user; $("#subGate").style.display=ok?"none":""; SF.style.display=ok?"":"none";
  if(ok){ [["name",ME.user.name],["email",ME.user.email],["mobile",ME.user.phone],["institution",ME.user.institution]].forEach(([k,v])=>{ if(SF[k] && !SF[k].value) SF[k].value=v||""; }); }
}
SF.addEventListener("input",e=>e.target.classList.remove("is-invalid"));
SF.addEventListener("submit",async e=>{
  e.preventDefault();
  const f=$("#fFile").files[0], need=[...SF.querySelectorAll("[required]")];
  let bad=need.find(el=>el.type==="checkbox"?!el.checked:el.type==="file"?!el.files.length:!el.value.trim());
  if(!bad && !/\S+@\S+\.\S+/.test(SF.email.value)) bad=SF.email;
  if(!bad && !/^[0-9+\s-]{10,15}$/.test(SF.mobile.value.trim())) bad=SF.mobile;
  if(bad){ bad.classList.add("is-invalid"); bad.focus(); toast(tx("Please fill in all required (*) fields correctly.","कृपया सभी आवश्यक (*) जानकारी सही भरें।")); return; }
  if(f.size>10*1024*1024){ toast(tx("File must be smaller than 10 MB.","फ़ाइल 10 MB से छोटी होनी चाहिए।")); return; }
  if(!/\.(docx?|pdf)$/i.test(f.name)){ toast(tx("Please upload a Word or PDF file only.","केवल Word या PDF फ़ाइल अपलोड करें।")); return; }
  const btn=$("#subBtn"), bar=$("#subProg"), fill=bar.firstElementChild; btn.disabled=true; bar.style.display="block"; fill.style.width="0";
  const old=btn.innerHTML; btn.innerHTML=tx("Uploading… please wait","भेजा जा रहा है…");
  try{
    const json=Object.fromEntries([...new FormData(SF)].filter(([k])=>k!=="attachment" && k!=="Declaration"));
    const {id,code}=await api("/api/submissions",{json});
    const upload=[...crypto.getRandomValues(new Uint8Array(12))].map(b=>b.toString(16).padStart(2,"0")).join("");
    const total=Math.max(1,Math.ceil(f.size/PART));
    for(let i=0;i<total;i++) await sendPart(`/api/submissions/${id}/file?upload=${upload}&part=${i}&total=${total}&name=${encodeURIComponent(f.name)}`,
      f.slice(i*PART,(i+1)*PART), n=>fill.style.width=((i*PART+n)/f.size*100)+"%");
    SF.reset(); drawSubmit();
    $("#subCode").innerHTML=`<div class="d-inline-block px-4 py-3 rounded-3" style="background:#f5faff;border:1px solid var(--line)">${tx("Your Paper ID","आपकी शोध पत्र ID")}: <b style="font-size:1.3rem;color:var(--navy)">${esc(code)}</b><div class="small text-muted">${tx("Keep it for your records.","इसे संभाल कर रखें।")}</div></div>`;
    location.hash="thank-you";
  }catch(err){
    if(err.status===401){ location.hash="login?next=submit"; return; }
    toast(esc(err.message));
  }finally{ btn.disabled=false; btn.innerHTML=old; bar.style.display="none"; }
});
async function loadMySubs(box, withTitle){
  if(!ME.user){ box.innerHTML = withTitle ? `<div class="small p-3 rounded-3 mb-2" style="background:#f8faff;border:1px dashed #cfd8ea">${tx("Submitted your paper on this website? ","इस वेबसाइट पर शोध पत्र भेजा है? ")}<a href="#login?next=paper-status">${t("login")}</a> ${tx("to see its status here.","करें और यहाँ उसकी स्थिति देखें।")}</div>` : ""; return; }
  try{
    const {submissions}=await api("/api/submissions/mine");
    box.innerHTML = submissions.length ? `<h6 class="mb-2">${tx("My submitted papers","मेरे भेजे गए शोध पत्र")}</h6><div class="adm-scroll"><table class="adm-tbl"><thead><tr><th>${tx("Paper ID","ID")}</th><th>${tx("Title","शीर्षक")}</th><th>${tx("Status","स्थिति")}</th></tr></thead><tbody>`+
      submissions.map(x=>`<tr class="sub-row"><td class="text-nowrap"><b>${esc(x.code||"")}</b><div class="text-muted small">${esc((x.created_at||"").slice(0,10))}</div></td><td>${esc(x.title)}</td><td>${stPill(x.status)}${x.note?`<div class="small mt-1">${esc(x.note)}</div>`:""}</td></tr>`).join("")+`</tbody></table></div>`
      : (withTitle ? `<div class="small text-muted">${tx("You have not submitted a paper on this website yet.","आपने अभी तक इस वेबसाइट पर कोई शोध पत्र नहीं भेजा है।")} <a href="#submit">${t("submitBtn")}</a></div>` : "");
  }catch(e){ box.innerHTML=""; }
}

/* editor: submissions tab */
let ADM_SUBS=[];
async function admSubs(){
  try{ ADM_SUBS=(await api("/api/admin/submissions")).submissions; drawAdmSubs(); }catch(e){}
}
function drawAdmSubs(){
  const fl=$("#subFilter").value, list=ADM_SUBS.filter(x=>!fl||x.status===fl);
  const nw=ADM_SUBS.filter(x=>x.status==="received").length; $("#subBadge").textContent=nw; $("#subBadge").style.display=nw?"":"none";
  $("#admSubs").innerHTML = list.length ? list.map(x=>`<tr class="sub-row">
    <td class="text-nowrap"><b>${esc(x.code||"")}</b><div class="text-muted">${esc((x.created_at||"").slice(0,16))}</div></td>
    <td style="min-width:220px"><b>${esc(x.title)}</b><div class="text-muted">${esc([x.paper_type,x.subject,x.language].filter(Boolean).join(" · "))}</div>${x.abstract?`<details><summary class="small">Abstract</summary><div class="small">${esc(x.abstract)}</div></details>`:""}</td>
    <td style="min-width:180px"><b>${esc(x.name)}</b>${x.coauthors?`<div class="small">+ ${esc(x.coauthors)}</div>`:""}<div class="small">${esc(x.designation||"")}</div><div class="small">${esc(x.institution||"")}</div>
      <div class="small"><a href="mailto:${esc(x.email)}">${esc(x.email)}</a></div><div class="small"><a href="https://wa.me/${esc(String(x.mobile||"").replace(/\D/g,"").replace(/^(\d{10})$/,"91$1"))}" target="_blank" rel="noopener">${esc(x.mobile||"")}</a></div></td>
    <td class="text-nowrap">${x.file_name?`<a href="#" class="pill ok" data-subfile="${x.id}">⬇ ${esc((x.file_name.match(/\.\w+$/)||[""])[0].toUpperCase().slice(1))} ${fmtSize(x.file_size)}</a>`:'<span class="pill no">none</span>'}</td>
    <td><select class="form-select form-select-sm mb-1" data-subst="${x.id}">${Object.keys(ST_LABEL).filter(k=>k!=="uploading"||x.status==="uploading").map(k=>`<option value="${k}" ${k===x.status?"selected":""}>${ST_LABEL[k][0]}</option>`).join("")}</select>
      <textarea class="form-control form-control-sm sub-note" rows="2" data-subnote="${x.id}" placeholder="Note to the author (optional)">${esc(x.note||"")}</textarea></td>
    <td class="text-nowrap"><button class="btn btn-sm btn-brand" data-subsave="${x.id}">Save</button> <button class="btn btn-sm btn-outline-danger" data-subdel="${x.id}" data-code="${esc(x.code||"")}">Delete</button></td>
  </tr>`).join("") : `<tr><td colspan="6" class="text-muted p-3">No submissions yet. Authors submit from the “Submit Paper” page after logging in.</td></tr>`;
}
$("#subFilter").addEventListener("change",drawAdmSubs);
$("#admSubs").addEventListener("click",async e=>{
  const b=e.target.closest("[data-subsave],[data-subdel],[data-subfile]"); if(!b) return; e.preventDefault();
  try{
    if(b.dataset.subsave){ const id=b.dataset.subsave; await api(`/api/admin/submissions/${id}`,{method:"PATCH",json:{status:$(`[data-subst="${id}"]`).value,note:$(`[data-subnote="${id}"]`).value}}); toast("Status saved. The author can see it now."); admSubs(); admStats(); }
    if(b.dataset.subdel){ if(!confirm(`Delete submission ${b.dataset.code} and its file? This cannot be undone.`)) return; await api(`/api/admin/submissions/${b.dataset.subdel}`,{method:"DELETE"}); toast("Submission deleted."); admSubs(); }
    if(b.dataset.subfile) await fetchFile(`/api/admin/submissions/${b.dataset.subfile}/file`, false);
  }catch(err){ toast(esc(err.message)); }
});

/* ---------- cover images uploaded in the Editor Panel ---------- */
let COVERS=[];
const covSrc = c => `/api/covers/${c.id}.img`;
async function loadCovers(){
  try{ COVERS=(await api("/api/covers")).covers; }catch(e){ COVERS=[]; }
  $$(".dbc").forEach(el=>el.parentNode.removeChild(el));   // take earlier uploaded-cover tiles off the page before drawing again
  const cur=COVERS.find(c=>c.is_current);
  if(cur) $$("[data-front]").forEach(img=>{ img.src=covSrc(cur); img.dataset.zoom="dbcov-"+cur.id; });
  const grid=$("#coverGrid"), arch=$("#archGrid");
  COVERS.slice().reverse().forEach(c=>{
    grid.insertAdjacentHTML("afterbegin",`<div class="col-md-6 dbc"><figure class="cov-fig" data-zoom="dbcov-${c.id}"><img id="dbcov-${c.id}" src="${covSrc(c)}" alt="DISSRJ cover ${esc(c.label)}" loading="lazy"><figcaption>${esc(c.label||"DISSRJ")} <span>${t("enlarge")}</span></figcaption></figure></div>`);
    if(arch) arch.insertAdjacentHTML("afterbegin",`<div class="col-6 col-md-3 dbc"><div class="arch" data-zoom="dbcov-${c.id}"><img src="${covSrc(c)}" alt="${esc(c.label)} cover" loading="lazy"><div class="cap"><b>${esc(c.label||"DISSRJ")}</b></div></div></div>`);
  });
}
function drawAdmCovers(){
  $("#admCovers").innerHTML = COVERS.length ? COVERS.map(c=>`<div class="col-6 col-md-3"><div class="adm-stat p-2 text-start">
    <img src="${covSrc(c)}" class="w-100 rounded mb-2" style="aspect-ratio:3/4;object-fit:cover" alt="">
    ${c.is_current?'<span class="pill ok">Current</span>':`<button class="btn btn-sm btn-sky mb-1" data-covcur="${c.id}">Make current</button>`}
    <input class="form-control form-control-sm my-1" data-covlabel="${c.id}" value="${esc(c.label||"")}" placeholder="Caption">
    <button class="btn btn-sm btn-outline-secondary" data-covsave="${c.id}">Save caption</button> <button class="btn btn-sm btn-outline-danger" data-covdel="${c.id}">Delete</button>
  </div></div>`).join("") : `<div class="col-12 text-muted small">No uploaded covers yet. The built-in covers are shown until you upload one.</div>`;
}
/* shrink big photos in the browser before upload (max 1600 px wide) */
function shrinkImage(file){
  return new Promise(ok=>{
    const img=new Image(), url=URL.createObjectURL(file);
    img.onload=()=>{ const sc=Math.min(1,1600/img.naturalWidth), c=document.createElement("canvas");
      c.width=Math.round(img.naturalWidth*sc); c.height=Math.round(img.naturalHeight*sc);
      c.getContext("2d").drawImage(img,0,0,c.width,c.height); URL.revokeObjectURL(url);
      c.toBlob(b=>ok(b && (b.size<file.size || file.size>2.5*1024*1024) ? b : file),"image/jpeg",0.9); };
    img.onerror=()=>{ URL.revokeObjectURL(url); ok(file); };
    img.src=url;
  });
}
$("#coverForm").addEventListener("submit",async e=>{
  e.preventDefault(); const f=e.target, file=f.img.files[0], btn=$("#coverSave"); if(!file) return;
  btn.disabled=true;
  try{
    const blob=await shrinkImage(file);
    const r=await fetch(`/api/admin/covers?label=${encodeURIComponent(f.label.value.trim())}&current=${f.current.checked?1:0}`,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/octet-stream"},body:blob});
    const d=await r.json().catch(()=>({})); if(!r.ok) throw new Error(d.error||("Upload failed ("+r.status+")"));
    f.reset(); f.current.checked=true; toast("Cover uploaded."); await loadCovers(); drawAdmCovers();
  }catch(err){ toast(esc(err.message)); } finally{ btn.disabled=false; }
});
$("#admCovers").addEventListener("click",async e=>{
  const b=e.target.closest("[data-covcur],[data-covsave],[data-covdel]"); if(!b) return;
  try{
    if(b.dataset.covcur){ await api(`/api/admin/covers/${b.dataset.covcur}/current`,{json:{}}); toast("Current cover changed."); }
    if(b.dataset.covsave){ await api(`/api/admin/covers/${b.dataset.covsave}`,{method:"PATCH",json:{label:$(`[data-covlabel="${b.dataset.covsave}"]`).value}}); toast("Caption saved."); }
    if(b.dataset.covdel){ if(!confirm("Delete this cover?")) return; await api(`/api/admin/covers/${b.dataset.covdel}`,{method:"DELETE"}); toast("Cover deleted."); }
    await loadCovers(); drawAdmCovers();
  }catch(err){ toast(esc(err.message)); }
});

/* ---------- called by the router on every page change ---------- */
function onRoute(r){
  if(r==="paper") showPaper(ROUTE_ARG);
  if(r==="papers"){ const i=ROUTE_QS.get("issue"); loadIssueList().then(()=>{ if(i!==null) $("#issueFilter").value=i; loadPapers(); }); }
  if(r==="archives") loadIssueList();
  if(r==="admin") openAdmin();
  if(!ME_READY && ["account","login","register","submit","paper-status"].includes(r)) return;   // wait until we know who is logged in
  if(r==="submit") drawSubmit();
  if(r==="paper-status") loadMySubs($("#mySubs"), true);
  if(r==="account"){
    if(!ME.user){ location.hash="login?next=account"; return; }
    loadMySubs($("#acctSubs"), false);
    $("#acctInfo").innerHTML=`<table class="tbl"><tr><td>${tx("Name","नाम")}</td><td>${esc(ME.user.name)}</td></tr><tr><td>Email</td><td>${esc(ME.user.email)}</td></tr>${ME.user.institution?`<tr><td>${tx("Institution","संस्थान")}</td><td>${esc(ME.user.institution)}</td></tr>`:""}</table>`;
  }
  if((r==="login"||r==="register") && ME.user && !ROUTE_QS.get("next")) location.hash="account";
}
loadSettings(); loadCovers();
refreshMe().then(()=>{ ME_READY=true; loadCurrentIssue(); if(["paper","papers","account","login","register","submit","paper-status"].includes(curRoute)) onRoute(curRoute); });
