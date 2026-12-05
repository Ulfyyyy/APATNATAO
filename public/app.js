/* Gym details. Set cap to the number of people the floor holds. */
const GYM={name:"APATNATAO",hours:"Open daily, 6 AM to 8 PM",cap:40,contact:"the APATNATAO front desk"};

(document.querySelectorAll?document.querySelectorAll("link[data-font]"):[]).forEach(l=>{l.media="all"});
let PG=document.body.dataset.page;
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const pad=n=>String(n).padStart(2,"0");
const ymd=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const addDays=(d,n)=>{const x=new Date(d);x.setDate(x.getDate()+n);return x};
const tm=i=>new Date(i).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"});
const dt=i=>new Date(i).toLocaleDateString([],{month:"short",day:"numeric"});
const dur=(a,b)=>Math.max(1,Math.round((new Date(b)-new Date(a))/60000));
const fmt=m=>m<60?m+" min":Math.floor(m/60)+"h "+(m%60)+"m";
const hr=h=>(h%12||12)+(h<12?" AM":" PM");
const sameDay=i=>ymd(new Date(i))===ymd(new Date());
const stOf=u=>u.status==="suspended"?"Suspended":!u.expires?"No membership":u.expires<ymd(new Date())?"Expired":"Active";

const TZ=(()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC"}catch(e){return "UTC"}})();
const rnd=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>"ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x%32]).join("");
const codeFrom=raw=>{const s=String(raw||"").trim();let c=s;try{c=new URL(s).searchParams.get("c")||""}catch(e){}return c.toUpperCase().replace(/[^A-Z0-9]/g,"")};
const gymUrl=c=>location.origin+location.pathname.replace(/[^/]*$/,"")+"scan.html?c="+c;
const fmtCode=c=>c.length>8?c.slice(0,5)+"-"+c.slice(5):c.slice(0,4)+"-"+c.slice(4);
/* Gym: the one module the screens talk to. Interface: refresh, signUp, logIn, logOut, register, scan, manage,
   plus the read-only me, floor, overview, mine. It calls the API in /api and keeps the last answer in a cache. */
const Gym=(()=>{
  const H0=6,H1=20,CAP=GYM.cap,STALE=14*36e5;
  let S={me:null,inside:0,users:[],visits:[],hours:[],log:[],setup:false,gym:null};
  let mode=null,fail="";
  const LK="gymlog:demo";
  const okForm=f=>{
    const name=(f.name||"").trim(),email=(f.email||"").trim().toLowerCase(),mobile=(f.mobile||"").trim();
    if(!name)return "Enter the full name.";
    if(!/^\S+@\S+\.\S+$/.test(email))return "Enter a valid email address.";
    if(!/^\+?[\d\s-]{10,15}$/.test(mobile))return "Enter a valid mobile number with 10 to 15 digits.";
    return null;
  };
  /* Second adapter for the same API contract. Keeps everything in this browser. Used only when no server exists,
     for example when the file is opened directly. Passwords are stored as typed, so this is for demos only. */
  const local=(path,b)=>{
    b=b||{};
    let D;try{D=JSON.parse(localStorage.getItem(LK))}catch(e){}
    if(!D||!D.users)D={n:2,sess:0,visits:[],users:[{id:1,name:"Front Desk",email:"staff@apatnatao.com",mobile:"",pass:"staff123",role:"staff",plan:null,expires:null,suspended:false}]};
    D.log=D.log||[];D.lg=D.lg||1;D.gym=D.gym||rnd(10);
    const save=()=>{try{localStorage.setItem(LK,JSON.stringify(D))}catch(e){}};
    const code=u=>(u.role==="staff"?"ST-":"GM-")+String(u.id).padStart(3,"0");
    const pub=u=>({id:code(u),name:u.name,email:u.email,mobile:u.mobile,role:u.role,plan:u.plan,expires:u.expires,status:u.suspended?"suspended":"active",deleted:!!u.deleted});
    const idOf=c=>{const m=/^GM-(\d+)$/.exec(c||"");return m?+m[1]:null};
    const me=D.users.find(u=>u.id===D.sess&&!u.deleted),today=ymd(new Date()),cut=Date.now()-STALE;
    const live=v=>v.ok&&!v.out&&new Date(v.in)>cut;
    const inside=D.visits.filter(live).length;
    const hrs=()=>{const c=Array(H1-H0).fill(0);D.visits.forEach(v=>{if(!v.ok)return;const h=new Date(v.in).getHours();if(h>=H0&&h<H1)c[h-H0]++});return c};
    const norm=s=>String(s||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
    if(path==="auth"){
      if(b.action==="logout"){D.sess=0;save();return {ok:1}}
      const email=(b.email||"").trim().toLowerCase();
      if(b.action==="signup"){
        const e=okForm(b)||((b.pass||"").length<8?"Use a password with at least 8 characters.":null)||(b.agree===true?null:"Please tick the box to accept the privacy policy.");
        if(e)return {err:e};
        if(D.users.some(u=>u.email===email))return {err:"That email already has an account. Log in instead."};
        const u={id:D.n++,name:b.name.trim(),email,mobile:b.mobile.trim(),pass:b.pass,role:"member",plan:null,expires:null,suspended:false};
        D.users.push(u);D.sess=u.id;save();return {ok:1};
      }
      if(b.action==="reset"){
        if((b.pass||"").length<8)return {err:"Use a password with at least 8 characters."};
        const nope={err:"That code is not valid or has expired. Ask the front desk for a new one."};
        const w=D.users.find(x=>x.email===email&&!x.deleted&&x.reset&&x.reset.exp>Date.now()&&x.reset.tries<5);
        if(!w)return nope;
        if(w.reset.h!==norm(b.code)){w.reset.tries++;save();return nope}
        w.pass=b.pass;w.reset=null;if(D.sess===w.id)D.sess=0;save();return {ok:1};
      }
      const u=D.users.find(x=>x.email===email&&x.pass===(b.pass||"")&&!x.deleted);
      if(!u)return {err:"Email or password is incorrect."};
      D.sess=u.id;save();return {ok:1};
    }
    if(path==="data"){
      if(!me)return {me:null,inside,setup:false,users:[],visits:[],hours:[],log:[]};
      const row=v=>{const u=D.users.find(x=>x.id===v.uid);return {m:u?code(u):"unknown",name:u?u.name:"Unknown ID",in:v.in,out:v.out,ok:v.ok}};
      const all=[...D.visits].reverse(),base={me:pub(me),inside,hours:hrs()};
      return me.role==="staff"
        ?{...base,gym:{code:D.gym},users:D.users.filter(u=>u.role==="member").map(pub),visits:all.map(row),log:[...D.log].reverse().map(e=>({id:e.id,m:e.m,by:e.by,summary:e.summary,note:e.note,before:e.before,after:e.after,undone:e.undone,at:e.at}))}
        :{...base,users:[],visits:all.filter(v=>v.uid===me.id&&v.ok).map(row),log:[]};
    }
    if(!me)return {err:"Please log in again."};
    const staff=me.role==="staff";
    const toggle=m=>{
      const now=new Date().toISOString(),open=D.visits.find(v=>v.uid===m.id&&live(v));
      if(open){open.out=now;save();return {k:"out",name:m.name,mins:Math.max(1,Math.round((new Date(now)-new Date(open.in))/6e4))}}
      const why=m.suspended?"suspended":!m.expires?"none":m.expires<today?"expired":null;
      D.visits.push({uid:m.id,in:now,out:null,ok:!why});save();
      return why?{k:"no",why,name:m.name}:{k:"ok",name:m.name};
    };
    if(b.op==="gymscan"){
      if(staff)return {err:"Staff use the Front desk page to scan members."};
      if(norm(b.code)!==norm(D.gym))return {err:"That is not the gym code. Scan the QR code at the gym."};
      return toggle(me);
    }
    if(!staff)return {err:"Staff only."};
    if(b.op==="scan"){
      const m=D.users.find(u=>u.id===idOf(String(b.id||"").toUpperCase())&&u.role==="member"&&!u.deleted);
      if(!m){D.visits.push({tried:"unknown",in:new Date().toISOString(),out:null,ok:false});save();return {k:"no",why:"unknown"}}
      return toggle(m);
    }
    if(b.op==="gymcode"){D.gym=rnd(10);save();return {ok:1,code:D.gym}}
    if(b.op==="manage"){
      const snap=u=>({plan:u.plan,expires:u.expires,suspended:u.suspended,deleted:!!u.deleted});
      const put=(u,s)=>{u.plan=s.plan;u.expires=s.expires;u.suspended=s.suspended;u.deleted=s.deleted};
      const rec=(u,sum,note,bf,af)=>D.log.push({id:D.lg++,m:code(u),uid:u.id,by:me.name,summary:sum,note,before:bf,after:af,undone:false,at:new Date().toISOString()});
      const add=(s,k)=>{const d=new Date(s+"T00:00:00");d.setDate(d.getDate()+k);return ymd(d)};
      if(b.act==="undo"){
        const e=D.log.find(x=>x.id===+b.logId),u=e&&D.users.find(x=>x.id===e.uid),last=e&&D.log.filter(x=>x.uid===e.uid).pop();
        if(!e||e.undone||last.id!==e.id)return {err:"Only the latest change to a member can be undone."};
        const cur=snap(u);put(u,e.before);e.undone=true;rec(u,"Undid: "+e.summary,"",cur,{...e.before});save();
        return {ok:1,summary:"Undid: "+e.summary};
      }
      const u=D.users.find(x=>x.id===idOf(String(b.id||"").toUpperCase())&&x.role==="member");
      if(!u)return {err:"Member not found."};
      if(b.act==="resetcode"){
        if(u.deleted)return {err:"Restore this member first."};
        const c=rnd(8);u.reset={h:c,exp:Date.now()+36e5,tries:0};
        rec(u,"Issued a password reset code","",snap(u),snap(u));save();
        return {ok:1,summary:"Reset code issued",code:c};
      }
      const before=snap(u),after={...before},day=/^\d{4}-\d{2}-\d{2}$/.test(b.today||"")?b.today:today,note=String(b.note||"").trim().slice(0,200);
      let sum;
      if(b.act==="adjust"){
        if(before.deleted)return {err:"Restore this member first."};
        const days=Math.trunc(Number(b.days));
        if(!days||Math.abs(days)>3650)return {err:"Enter a number of days from 1 to 3650. Use a minus sign to remove days."};
        if(days<0&&!before.expires)return {err:"This member has no membership to reduce."};
        after.expires=days>0?add(before.expires&&before.expires>day?before.expires:day,days):add(before.expires,days);
        after.plan=["Monthly","Annual"].includes(b.plan)?b.plan:(before.plan||"Custom");
        sum=(days>0?"Added ":"Removed ")+Math.abs(days)+" day"+(Math.abs(days)===1?"":"s");
      }else if(b.act==="toggle"){
        if(before.deleted)return {err:"Restore this member first."};
        after.suspended=!before.suspended;sum=after.suspended?"Suspended account":"Restored account";
      }else if(b.act==="remove"){
        if(before.deleted)return {err:"Already removed."};
        after.deleted=true;sum="Removed member";
      }else if(b.act==="restore"){
        if(!before.deleted)return {err:"This member is not removed."};
        after.deleted=false;sum="Restored removed member";
      }else return {err:"Unknown action."};
      put(u,after);
      if(b.act==="remove"){if(D.sess===u.id)D.sess=0;D.visits.forEach(v=>{if(v.uid===u.id&&live(v))v.out=new Date().toISOString()})}
      rec(u,sum,note,before,after);save();
      return {ok:1,summary:sum,expires:after.expires};
    }
    if(b.op==="register"){
      const e=okForm(b);if(e)return {err:e};
      const email=b.email.trim().toLowerCase();
      if(D.users.some(u=>u.email===email))return {err:"That email already has an account."};
      const c=rnd(8);
      D.users.push({id:D.n++,name:b.name.trim(),email,mobile:b.mobile.trim(),pass:rnd(16),role:"member",plan:null,expires:null,suspended:false,reset:{h:c,exp:Date.now()+864e5,tries:0}});
      save();return {ok:1,code:c};
    }
    return {err:"Unknown request."};
  };
  /* Picks the adapter on the first call. A JSON answer from /api means the server exists, even if it reports an error.
     No JSON (a 404 page, or no network) means no server, so the browser adapter takes over. */
  const call=async(path,body)=>{
    if(mode!=="local"){
      try{
        const r=await fetch("/api/"+path+(body?"":"?tz="+encodeURIComponent(TZ)),body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
        const j=await r.json().catch(()=>null);
        if(j){mode="remote";return j}
      }catch(e){}
      // Demo mode is only for opening the files on your own computer. On a real web address, never switch to it.
      const own=location.protocol==="file:"||/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
      if(mode==="remote"||!own)return {err:"Cannot reach the server. Check the connection and try again."};
      mode="local";
    }
    return local(path,body);
  };
  const refresh=async()=>{const d=await call("data");fail=d&&d.err?d.err:"";if(d&&!d.err)S=d};
  const act=async b=>{const r=await call("act",b);await refresh();return r};
  const live=v=>v.ok&&!v.out&&Date.now()-new Date(v.in)<STALE;
  const hours=()=>S.hours&&S.hours.length===H1-H0?S.hours:Array(H1-H0).fill(0);
  const avg=a=>a.length?Math.round(a.reduce((t,v)=>t+dur(v.in,v.out),0)/a.length):0;
  const line=r=>{
    if(r.err)return {k:"no",t:r.err};
    const n=r.name;
    if(r.k==="ok")return {k:"ok",t:"Welcome, "+n+". Checked in at "+tm(new Date())+"."};
    if(r.k==="out")return {k:"out",t:"Goodbye, "+n+". Visit logged: "+fmt(r.mins)+"."};
    return {k:"no",t:({unknown:"Unknown member ID. Entry denied.",suspended:"Account suspended. Entry denied for "+n+". See the front desk.",none:"No active membership for "+n+". See the front desk.",expired:"Membership expired for "+n+". See the front desk."})[r.why]};
  };
  return {
    refresh,
    mode:()=>mode,
    problem:()=>fail,
    sig:()=>S.inside+"|"+(S.visits||[]).length+"|"+(S.visits||[]).filter(v=>v.out).length+"|"+(S.log||[]).length,
    me:()=>S.me,
    async signUp(f){const r=await call("auth",{action:"signup",...f,agree:f.agree===true||f.agree==="on"});await refresh();return r},
    async logIn(email,pass){const r=await call("auth",{action:"login",email,pass});await refresh();return r},
    async logOut(){await call("auth",{action:"logout"});await refresh()},
    resetPassword:f=>call("auth",{action:"reset",...f}),
    setup:()=>S.setup,
    gymInfo:()=>S.gym||{code:""},
    async gymScan(raw){const c=codeFrom(raw);if(!c)return {k:"no",t:"That does not look like the gym QR code."};return line(await act({op:"gymscan",code:c}))},
    rotateCode:()=>act({op:"gymcode"}),
    register:f=>act({op:"register",...f}),
    async scan(raw){const id=(raw||"").trim();if(!id)return null;return line(await act({op:"scan",id}))},
    manage:(id,a,extra)=>act({op:"manage",id,act:a,today:ymd(new Date()),...(extra||{})}),
    floor(){return {n:S.inside,cap:CAP,pct:Math.min(100,Math.round(S.inside/CAP*100))}},
    overview(){
      const vs=S.visits||[],ok=vs.filter(v=>v.ok),td=vs.filter(v=>sameDay(v.in)),done=ok.filter(v=>v.out&&sameDay(v.in));
      return {inside:vs.filter(live),today:td.filter(v=>v.ok).length,denied:td.filter(v=>!v.ok).length,avg:avg(done),hours:hours(),H0,recent:vs.slice(0,12),members:S.users||[],log:S.log||[]};
    },
    mine(id){
      const v=(S.visits||[]).filter(x=>x.m===id&&x.ok),hc=hours();
      return {total:v.length,last30:v.filter(x=>new Date(x.in)>Date.now()-30*864e5).length,avg:avg(v.filter(x=>x.out)),inside:v.some(live),visits:v.slice(0,15),quiet:hc.indexOf(Math.min(...hc))+H0};
    }
  };
})();

/* Screens */
let tab=PG==="signup"?"signup":PG==="forgot"?"forgot":"login",page=({member:"overview",staff:"overview"})[PG]||PG,err="",note=null,reg=null,q="",fe={},vals={},mfilter="all",openId=null,openKind=null,mmsg=null,confirmId=null,codeBox=null;
const lvl=p=>p<40?["Quiet","var(--ok)"]:p<75?["Moderate","var(--warn)"]:["Busy","var(--bad)"];
const tag=s=>`<span class="tag ${s==="Active"?"a":"e"}">${s}</span>`;
const IC={overview:'<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',members:'<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-7 7-7s7 3 7 7M17 4a4 4 0 010 8M22 21c0-3-2-5-4-6"/>',reports:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',visits:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',qr:'<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v3M14 20h3M20 20h1"/>'};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
const daysLeft=u=>{
  if(!u.expires||stOf(u)!=="Active")return "";
  const left=Math.max(0,Math.ceil((new Date(u.expires+"T00:00:00")-new Date())/864e5)),span=u.plan==="Annual"?365:30;
  return `<div class="days"><i style="width:0" data-w="${Math.min(100,Math.round(left/span*100))}"></i></div><small>${left} day${left===1?"":"s"} left</small>`;
};
const stat=(l,v)=>`<div><b${typeof v==="number"?` data-count="${v}" data-k="s-${l}"`:""}>${v}</b><small>${l}</small></div>`;
const noteHtml=()=>note?`<div class="msg ${note.k}" role="status">${esc(note.t)}</div>`:"";

let prevPct=0,lastView="",shownNote=null,seenRows=null;
const seen={};
function ring(){
  const f=Gym.floor(),l=lvl(f.pct);
  return `<div class="ring" role="img" aria-label="${f.n} of ${f.cap} people on the floor, ${l[0]}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="trk" cx="60" cy="60" r="52" pathLength="100"/><circle class="arc" cx="60" cy="60" r="52" pathLength="100" data-to="${f.pct}" style="stroke:${l[1]};stroke-dasharray:${prevPct} 100"/></svg>
  <div class="rt"><b data-count="${f.n}" data-k="floor">${f.n}</b><span><i class="live"></i>of ${f.cap} on the floor</span><em style="color:${l[1]}">${l[0]}</em></div></div>`;
}
const field=(l,n,type,auto)=>`<label>${l}<span class="ctl"><input name="${n}" type="${type}" autocomplete="${auto}" value="${n==="pass"?"":esc(vals[n]||"")}"${fe[n]?` aria-invalid="true" aria-describedby="e-${n}"`:""}>${n==="pass"?'<button type="button" class="peek" data-act="peek">Show</button>':""}</span>${fe[n]?`<span class="ferr" id="e-${n}">${fe[n]}</span>`:""}</label>`;
const fieldErrs=(f,signup)=>{
  const e={};
  if(signup&&!(f.name||"").trim())e.name="Enter your full name.";
  if(!/^\S+@\S+\.\S+$/.test((f.email||"").trim()))e.email="Enter a valid email address, for example name@example.com.";
  if(signup&&!/^\+?[\d\s-]{10,15}$/.test((f.mobile||"").trim()))e.mobile="Enter a mobile number with 10 to 15 digits.";
  if(!f.pass)e.pass=signup?"Choose a password with at least 8 characters.":"Enter your password.";
  else if(signup&&f.pass.length<8)e.pass="Use at least 8 characters.";
  if(signup&&!f.agree)e.agree="Please tick the box to accept the privacy policy.";
  return e;
};
function authScreen(){
  const li=tab==="login",fg=tab==="forgot",su=tab==="signup";
  const form=fg?`<form id="forgotForm" novalidate>
  ${field("Email","email","email","email")}
  ${field("Reset code from the front desk","code","text","one-time-code")}
  ${field("New password","pass","password","new-password")}
  <button class="btn lg" style="width:100%">Set new password</button><p class="err" role="alert">${esc(err||Gym.problem())}</p></form>
  <p class="mut">Ask the front desk for a reset code. They check who you are first. The code works once and expires in 60 minutes.</p><p><a href="index.html">Back to log in</a></p>`
  :`<form id="${li?"loginForm":"signupForm"}" novalidate>
  ${su?field("Full name","name","text","name"):""}
  ${field("Email","email","email","email")}
  ${su?field("Mobile number","mobile","tel","tel"):""}
  ${field("Password","pass","password",li?"current-password":"new-password")}
  ${li?'<a class="forgot" href="forgot.html">Forgot password?</a>':`<label class="check"><input type="checkbox" name="agree"${vals.agree?" checked":""}${fe.agree?' aria-invalid="true"':""}><span>I have read and accept the <a href="privacy.html" target="_blank" rel="noopener">privacy policy</a>.</span></label>${fe.agree?`<span class="ferr">${fe.agree}</span>`:""}`}
  <button class="btn lg" style="width:100%">${li?"Log in":"Create my account"}</button><p class="err" role="alert">${esc(err||Gym.problem())}</p></form>`;
  return `<div class="authwrap"><section class="hero"><div class="brand">${esc(GYM.name)}</div><h1><span>Walk in.</span><span>We log it.</span></h1>
  <p>Scan the QR code at the door and your visit records itself. See how busy the floor is before you leave home.</p>${ring()}<small style="color:#9fb0b4">${esc(GYM.hours)}</small></section>
  <section class="fside">
  ${fg?'<h2 class="forgot-h">Forgot password</h2>':'<div class="tabs"><a href="index.html" class="'+(li?"on":"")+'">Log in</a><a href="signup.html" class="'+(li?"":"on")+'">Create account</a></div>'}
  ${noteHtml()}${Gym.setup()?'<p class="err">Setup needed: add STAFF_EMAIL and STAFF_PASSWORD in Vercel, then redeploy.</p>':""}
  ${form}
  ${Gym.mode()==="local"?'<p class="mut">Demo mode: no server found, so accounts are saved only in this browser. Staff: staff@apatnatao.com, password staff123.</p>':""}
  <p class="legal"><a href="privacy.html">Privacy policy</a></p></section></div>`;
}
const codeBoxHtml=()=>codeBox?`<div class="msg ok" role="status"><b class="big">${esc(codeBox.title)}</b><br><span class="gcode">${fmtCode(codeBox.code)}</span><br><small>${esc(codeBox.hint)}</small><br><button class="btn alt sm" data-act="closecode">Done, I have noted it</button></div>`:"";
function scanPage(){
  return `<h1>Gym check-in</h1>${note?`<div class="msg ${note.k}" role="status">${esc(note.t)}</div>`:'<p class="mut">Checking you in...</p>'}<p><a class="btn" href="member.html">Go to my dashboard</a></p>`;
}
function qrPage(){
  const g=Gym.gymInfo();
  return `<h1>Gym QR code</h1><p class="mut noprint">Print this and put it where members walk in. Members scan it with their phone to check in, and again to check out.</p>
  <div class="poster"><div class="poster-qr">${QR.svg(gymUrl(g.code),{label:"Gym check-in QR code"})}</div><div><h2>${esc(GYM.name)}</h2><p>Scan to check in or out</p><p class="gcode">${fmtCode(g.code)}</p><small>No camera? Type this code in the app.</small></div></div>
  <div class="row noprint"><button class="btn" data-act="print">Print poster</button><button class="btn alt danger" data-act="rotate">${confirmId==="rotate"?"Click again to make a new code":"Make a new code"}</button></div>
  <p class="mut noprint">A new code makes every printed poster stop working. Do this if a photo of the QR code spreads outside the gym.</p>`;
}
function privacyView(){
  const li=(...x)=>"<ul>"+x.map(t=>"<li>"+t+"</li>").join("")+"</ul>";
  return `<main class="doc"><p><a href="${Gym.me()?home(Gym.me()):"index.html"}">Back</a></p><h1>Privacy policy</h1>
  <p class="mut">${esc(GYM.name)} GymLog. Last updated November 28, 2026.</p>
  <p>This page explains what the ${esc(GYM.name)} gym app collects, why, and what you can ask us to do with it.</p>
  <h2>What we collect</h2>${li("Your name, email address and mobile number.","Your password, saved only as a one-way hash. We cannot read it.","The date and time you check in and out.","Your membership plan and end date, and a record of changes staff make to it.","The time you accepted this policy.","One login cookie so the app knows who you are.")}
  <h2>What we do not collect</h2>${li("No payment card details.","No location.","No photos or camera images.","No advertising or tracking cookies.")}
  <h2>Why we collect it</h2>${li("To run your account and membership.","To record attendance and control who can enter.","To show how busy the gym is, using anonymous counts.","To fix staff mistakes, using the change history.")}
  <h2>Who can see it</h2>${li("You can see your own details and visits.","Gym staff can see members' names, contact details, membership and visits.","Our hosting provider (Vercel) and database provider (Neon) store and process the data for us.","We do not sell your data or share it with advertisers.")}
  <h2>Camera</h2><p>When you tap a scan button, the camera runs on your device only to read a QR code. Nothing from the camera is saved or sent anywhere.</p>
  <h2>Cookies</h2><p>One essential cookie, named gl, keeps you logged in for up to 30 days and is removed when you log out. We use no tracking cookies.</p>
  <h2>How long we keep it</h2>${li("Visit records and change history: 12 months, then deleted.","Login sessions: 30 days.","Removed accounts: name, email and mobile number are erased after 30 days.","Password reset codes: 60 minutes. Setup codes for new members: 24 hours.")}
  <h2>Your choices</h2><p>Ask ${esc(GYM.contact)} to show you your data, correct it, or remove your account. Removing your account stops your login right away, and your personal details are erased within 30 days.</p>
  <h2>Security</h2>${li("Connections use HTTPS.","Passwords and one-time codes are stored hashed.","Login attempts are limited to slow down guessing.","Only staff can see the member list.")}
  <h2>Changes</h2><p>We update this page when something changes. The date at the top shows the latest version.</p>
  <h2>Contact</h2><p>Questions about your data: ask ${esc(GYM.contact)}.</p></main>`;
}
function memberPage(u){
  const m=Gym.mine(u.id);
  if(page==="scan")return scanPage();
  if(page==="visits")return `<h1>My visits</h1><p class="mut">Your last ${m.visits.length} visits.</p><div class="blk wrap"><table><thead><tr><th>Date</th><th>In</th><th>Out</th><th>Length</th></tr></thead><tbody>${
    m.visits.map(v=>`<tr><td>${dt(v.in)}</td><td>${tm(v.in)}</td><td>${v.out?tm(v.out):"Inside"}</td><td>${v.out?fmt(dur(v.in,v.out)):"-"}</td></tr>`).join("")||'<tr><td colspan="4" class="mut">No visits yet. Scan the gym QR code to log your first one.</td></tr>'}</tbody></table></div>`;
  const can=stOf(u)==="Active"||m.inside;
  return `<h1>Hello, ${esc(u.name.split(" ")[0])}</h1><p class="mut">${u.expires?`${u.plan} plan, ${tag(stOf(u))} until ${u.expires}`:`${tag(stOf(u))} Pay at the front desk to start your membership.`}</p>
  ${daysLeft(u)}
  <div class="pass"><div class="qrsm">${QR.svg(u.id,{label:"Your member QR code"})}</div><div><b>${u.id}</b><span>Show this QR code to the scanner at the front desk.<br>${esc(u.mobile)}</span></div></div>
  <div class="two"><div>${ring()}<p class="mut">Usually quietest around ${hr(m.quiet)}.</p></div>
  <div><h2>${m.inside?"You are checked in":"Ready when you are"}</h2><button class="btn lg" data-act="camscan"${can?"":" disabled"}>${m.inside?"Scan the gym QR to check out":"Scan the gym QR to check in"}</button>${can?"":'<p class="mut">Check-in unlocks when staff activate your membership at the front desk.</p>'}
  <form id="codeForm" class="codebox"><label>No camera? Type the code printed under the gym QR<input name="code" autocomplete="off" maxlength="40"${can?"":" disabled"}></label><button class="btn alt sm"${can?"":" disabled"}>Submit code</button></form>${noteHtml()}</div></div>
  <div class="stats">${stat("Total visits",m.total)+stat("Last 30 days",m.last30)+stat("Average visit",m.avg?fmt(m.avg):"-")}</div>`;
}
const parseDays=s=>{const t=String(s).trim().replace(/[\u2212\u2013]/g,"-");return /^[+-]?\d{1,4}$/.test(t)?parseInt(t,10):NaN};
const leftText=u=>{
  if(!u.expires)return "";
  const d=Math.ceil((new Date(u.expires+"T00:00:00")-new Date())/864e5);
  return d>=0?d+" day"+(d===1?"":"s")+" left":"expired "+(-d)+" day"+(d===-1?"":"s")+" ago";
};
const latestLog=l=>{const r={};l.forEach(e=>{if(!(e.m in r))r[e.m]=e.id});return r};
function logRow(e,latest,names){
  const a=e.after,b=e.before,ch=[];
  if(a.expires!==b.expires)ch.push("Expires "+(b.expires||"none")+" to "+(a.expires||"none"));
  if(a.plan!==b.plan)ch.push("Plan "+(b.plan||"none")+" to "+(a.plan||"none"));
  if(a.suspended!==b.suspended)ch.push(a.suspended?"Suspended":"No longer suspended");
  if(a.deleted!==b.deleted)ch.push(a.deleted?"Removed from the list":"Back on the list");
  return `<tr${e.undone?' class="undone"':""}><td>${dt(e.at)}, ${tm(e.at)}</td>${names?`<td>${esc(names[e.m]||e.m)}<br><small>${esc(e.m)}</small></td>`:""}<td><b class="sum">${esc(e.summary)}</b>${e.note?`<br><small>${esc(e.note)}</small>`:""}<br><small>${esc(ch.join(". "))}</small></td><td><small>${esc(e.by)}</small></td><td>${e.undone?"<small>Undone</small>":latest[e.m]===e.id?`<button class="btn alt sm" data-act="undo" data-log="${e.id}">Undo</button>`:""}</td></tr>`;
}
function memberPanel(u,o){
  if(openId!==u.id)return "";
  const latest=latestLog(o.log);
  if(openKind==="history"){
    const rows=o.log.filter(e=>e.m===u.id);
    return `<tr class="panel-row"><td colspan="6"><div class="subpanel"><h3>History for ${esc(u.name)}</h3><div class="wrap"><table><thead><tr><th>When</th><th>Change</th><th>By</th><th></th></tr></thead><tbody>${rows.map(e=>logRow(e,latest)).join("")||'<tr><td colspan="4" class="mut">No changes recorded yet.</td></tr>'}</tbody></table></div><button class="btn alt sm" data-act="close">Close</button></div></td></tr>`;
  }
  return `<tr class="panel-row"><td colspan="6"><form id="adjForm" class="subpanel" data-m="${u.id}"><h3>Change membership time for ${esc(u.name)}</h3>
  <p class="mut">Now: ${u.expires?`expires ${u.expires}, ${leftText(u)}`:"no membership"}. Every change is kept in the history and can be undone.</p>
  <div class="row"><button type="button" class="btn alt sm" data-act="quick" data-days="30" data-plan="Monthly">Add 30 days</button><button type="button" class="btn alt sm" data-act="quick" data-days="365" data-plan="Annual">Add 1 year</button><button type="button" class="btn alt sm" data-act="quick" data-days="-30">Remove 30 days</button></div>
  <div class="row" style="margin-top:12px"><label>Days (+ adds, - removes)<input id="adjDays" name="days" type="text" inputmode="numeric" autocomplete="off" placeholder="+10 or -5" data-exp="${u.expires||""}"></label><label>Reason (optional)<input name="note" maxlength="200" placeholder="For example: paid at the desk"></label><button class="btn" style="margin-bottom:12px">Apply</button></div>
  <p class="mut" id="adjPreview" aria-live="polite"></p><button type="button" class="btn alt sm" data-act="close">Cancel</button></form></td></tr>`;
}
const memberRows=()=>{
  const o=Gym.overview(),qq=q.toLowerCase();
  return o.members.filter(u=>(mfilter==="removed"?u.deleted:!u.deleted)&&(mfilter!=="needs"||!u.expires)&&(u.name+u.id+u.email+u.mobile).toLowerCase().includes(qq)).map(u=>`<tr${u.deleted?' class="gone"':""}><td>${u.id}</td><td>${esc(u.name)}<br><small>${esc(u.email)}<br>${esc(u.mobile)}</small></td><td>${u.plan||"None"}</td><td class="nw">${u.expires||"-"}<br><small>${leftText(u)}</small></td><td>${u.deleted?'<span class="tag e">Removed</span>':tag(stOf(u))}</td><td class="acts">${u.deleted?`<button class="btn alt sm" data-m="${u.id}" data-act="restore">Restore member</button>`:`<form class="rowadj" data-m="${u.id}"><input name="days" inputmode="numeric" autocomplete="off" placeholder="+10 or -5" aria-label="Days to add or remove for ${esc(u.name)}"><button class="btn sm">Apply</button></form><button class="btn alt sm" data-m="${u.id}" data-act="open-adjust">Add a reason</button><button class="btn alt sm" data-m="${u.id}" data-act="resetcode">Reset password</button><button class="btn alt sm" data-m="${u.id}" data-act="toggle">${u.status==="suspended"?"Restore":"Suspend"}</button><button class="btn alt sm danger" data-m="${u.id}" data-act="remove">${confirmId===u.id?"Click again to remove":"Remove"}</button>`}<button class="btn alt sm" data-m="${u.id}" data-act="open-history">History</button></td></tr>${memberPanel(u,o)}`).join("")||`<tr><td colspan="6" class="mut">${mfilter==="removed"?"No removed members.":"No members match."}</td></tr>`;
};
function membersPage(o){
  const live=o.members.filter(u=>!u.deleted),c={all:live.length,needs:live.filter(u=>!u.expires).length,removed:o.members.length-live.length};
  const names={};o.members.forEach(u=>{names[u.id]=u.name});
  const latest=latestLog(o.log);
  return `<h1>Members</h1><p class="mut">Register walk-ins, change membership time, suspend, or remove accounts. Every change is saved in the history and can be undone.</p>
  ${codeBoxHtml()}
  <form id="addForm" class="blk"><h2>Register a member</h2><div class="row"><label>Full name<input name="name"></label><label>Email<input name="email" type="email"></label><label>Mobile number<input name="mobile" type="tel"></label><button class="btn" style="margin-bottom:12px">Register member</button></div>
  ${reg?`<div class="msg ${reg.k}" role="status">${esc(reg.t)}</div>`:'<p class="mut">The member gets a one-time setup code and chooses their own password.</p>'}</form>
  <div class="blk"><h2>Members</h2><div class="row" style="margin-bottom:10px"><input id="search" placeholder="Search by name, ID, email, or mobile" aria-label="Search members" value="${esc(q)}" style="max-width:360px"><div class="seg" role="group" aria-label="Filter members">${[["all","All ("+c.all+")"],["needs","Needs membership ("+c.needs+")"],["removed","Removed ("+c.removed+")"]].map(f=>`<button data-act="filter" data-f="${f[0]}" class="${mfilter===f[0]?"on":""}">${f[1]}</button>`).join("")}</div></div>
  <div class="wrap"><table><thead><tr><th>ID</th><th>Member</th><th>Plan</th><th>Expires</th><th>Status</th><th>Actions</th></tr></thead><tbody id="mrows">${memberRows()}</tbody></table></div></div>
  <div class="blk"><h2>Recent changes</h2><p class="mut">Newest first. Undo works on the latest change to each member.</p><div class="wrap"><table><thead><tr><th>When</th><th>Member</th><th>Change</th><th>By</th><th></th></tr></thead><tbody>${o.log.slice(0,15).map(e=>logRow(e,latest,names)).join("")||'<tr><td colspan="5" class="mut">No changes yet.</td></tr>'}</tbody></table></div></div>`;
}
function staffPage(){
  const o=Gym.overview(),mx=Math.max(1,...o.hours);
  if(page==="qr")return qrPage();
  if(page==="members")return membersPage(o);
  if(page==="reports")return `<h1>Reports</h1><p class="mut">Attendance across all recorded days.</p>
  <div class="blk"><h2>Visits by hour of day</h2><div class="bars">${o.hours.map((c,i)=>`<div title="${hr(o.H0+i)}: ${c} visits" style="height:${c/mx*100}%"></div>`).join("")}</div>
  <div class="axis">${o.hours.map((c,i)=>`<span>${(o.H0+i)%12||12}</span>`).join("")}</div><p class="mut">Taller bars are peak hours.</p></div>
  <div class="blk"><h2>Recent activity</h2><div class="wrap"><table><thead><tr><th>Time</th><th>Member</th><th>Result</th></tr></thead><tbody>${
  o.recent.map(v=>`<tr data-r="${esc("r"+v.m+v.in)}"><td>${dt(v.in)}, ${tm(v.in)}</td><td>${esc(v.name)}</td><td>${v.ok?(v.out?"Out after "+fmt(dur(v.in,v.out)):"Inside"):'<span class="tag e">Denied</span>'}</td></tr>`).join("")}</tbody></table></div></div>`;
  return `<h1>Front desk</h1><p class="mut">${esc(GYM.hours)}</p>
  <div class="stats">${stat("Inside now",o.inside.length)+stat("Visits today",o.today)+stat("Average visit today",o.avg?fmt(o.avg):"-")+stat("Denied today",o.denied)+stat("Awaiting membership",o.members.filter(u=>!u.expires&&!u.deleted).length)}</div>
  <div class="two"><div>${ring()}</div><form id="scanForm"><h2>Scan a member</h2><p class="mut">Point a QR scanner at the member's pass, or use the camera.</p><div class="row"><label style="margin:0">Member ID<input name="member" data-autofocus placeholder="Scan or type, for example GM-002" autocomplete="off"></label><button class="btn">Check in or out</button><button type="button" class="btn alt" data-act="camstaff">Use camera</button></div>${noteHtml()}</form></div>
  <div class="blk"><h2>Inside now</h2><div class="wrap"><table><thead><tr><th>Member</th><th>ID</th><th>Checked in</th></tr></thead><tbody>${
  o.inside.map(v=>`<tr data-r="${esc("i"+v.m+v.in)}"><td>${esc(v.name)}</td><td>${esc(v.m)}</td><td>${tm(v.in)}</td></tr>`).join("")||'<tr><td colspan="3" class="mut">Nobody is inside right now. Scan a member ID to check someone in.</td></tr>'}</tbody></table></div></div>`;
}
function shell(u){
  const st=u.role==="staff",nav=st?[["overview","Front desk","staff.html"],["members","Members","members.html"],["qr","Gym QR","qr.html"],["reports","Reports","reports.html"]]:[["overview","Today","member.html"],["visits","My visits","visits.html"]];
  if(!nav.some(n=>n[0]===page)&&page!=="scan")page="overview";
  return `<aside class="side"><div class="brand">${esc(GYM.name)}</div>
  <nav class="nav" aria-label="Main">${nav.map(n=>`<a href="${n[2]}" class="${n[0]===page?"on":""}"${n[0]===page?' aria-current="page"':""}>${icon(n[0])}${n[1]}</a>`).join("")}</nav>
  <div class="foot"><div><b style="font-size:1.2rem">${esc(u.name)}</b><br><small>${st?"Staff":"Member "+u.id}</small></div><a class="sidelink" href="privacy.html">Privacy policy</a><button class="btn alt" data-act="logout">Log out</button></div></aside>
  <main>${Gym.mode()==="local"?'<p class="mut">Demo mode: data stays in this browser.</p>':""}${st?staffPage():memberPage(u)}</main>`;
}
function motion(view){
  const root=$("#root"),first=view!==lastView,calm=matchMedia("(prefers-reduced-motion: reduce)").matches;
  lastView=view;
  document.body.classList.toggle("enter",first);
  if(first){
    const host=root.querySelector("main")||root.querySelector(".fside");
    [...(host?host.children:[])].forEach((el,i)=>{el.classList.add("rise");el.style.setProperty("--i",i)});
    root.querySelectorAll(".bars div").forEach((el,i)=>el.style.setProperty("--i",i));
  }
  root.querySelectorAll("[data-count]").forEach(el=>{
    const to=+el.dataset.count,k=el.dataset.k,from=first?0:(k in seen?seen[k]:0);
    seen[k]=to;
    if(from===to||calm)return;
    const t0=performance.now();
    const step=t=>{const p=Math.min(1,(t-t0)/700);el.textContent=Math.round(from+(to-from)*(1-Math.pow(1-p,3)));if(p<1)requestAnimationFrame(step)};
    el.textContent=from;requestAnimationFrame(step);
  });
  const arc=root.querySelector(".arc");
  if(arc){const to=+arc.dataset.to;prevPct=to;requestAnimationFrame(()=>requestAnimationFrame(()=>{arc.style.strokeDasharray=to+" 100"}))}
  root.querySelectorAll("[data-w]").forEach(el=>requestAnimationFrame(()=>requestAnimationFrame(()=>{el.style.width=el.dataset.w+"%"})));
  const m=root.querySelector(".msg");
  if(m&&note&&note!==shownNote){
    m.classList.add("pop");shownNote=note;
    const r=root.querySelector(".ring");if(r&&note.k!=="no")r.classList.add("pulse");
  }
  if(!note)shownNote=null;
  const rows=[...root.querySelectorAll("tr[data-r]")],keys=new Set(rows.map(r=>r.dataset.r));
  if(seenRows&&!first)rows.forEach(r=>{if(!seenRows.has(r.dataset.r))r.classList.add("fresh")});
  seenRows=keys;
}
function app(){
  if(PG==="privacy"){document.body.className="plain";$("#root").innerHTML=privacyView();motion("privacy");return}
  const rt=$("#root");if(rt.removeAttribute)rt.removeAttribute("aria-busy");
  const u=Gym.me(),view=u?u.role+page:"auth"+tab;
  if(view!==lastView)prevPct=0;
  document.body.className=u?"app":"auth";
  $("#root").innerHTML=u?shell(u):authScreen();
  motion(view);
  const af=document.querySelector("[data-autofocus]");if(af&&af.focus)af.focus();
}

const reduced=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
function go(url){
  if(reduced())return navigate(url);
  document.body.classList.add("leaving");
  setTimeout(()=>navigate(url),130);
}
let toastT;
function toast(t,k,undoId){
  let el=$("#toast");
  if(!el){el=document.createElement("div");el.id="toast";el.setAttribute("role","status");document.body.appendChild(el)}
  el.className="toast "+k;
  el.innerHTML=esc(t)+(undoId?` <button class="btn alt sm" data-act="undo" data-log="${undoId}">Undo</button>`:"");
  clearTimeout(toastT);toastT=setTimeout(()=>{el.className="toast gone"},9000);
}
/* Camera scanner. Uses the browser's built-in BarcodeDetector. Where it is missing, people use their phone's camera app or type the code. */
async function openScanner(onText){
  if(!("BarcodeDetector" in window)||!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)
    return toast("This browser cannot scan inside the page. Open your phone camera and point it at the QR code, or type the code instead.","no");
  let stream;
  try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"},audio:false})}
  catch(e){return toast("The camera is blocked. Allow camera access for this site, or type the code instead.","no")}
  const wrap=document.createElement("div");
  wrap.className="scanner";
  wrap.innerHTML='<div class="scanbox"><video playsinline muted></video><p>Point the camera at the QR code.</p><button class="btn alt">Cancel</button></div>';
  document.body.appendChild(wrap);
  const v=wrap.querySelector("video");v.srcObject=stream;
  try{await v.play()}catch(e){}
  const det=new BarcodeDetector({formats:["qr_code"]});
  let on=true;
  const stop=()=>{on=false;stream.getTracks().forEach(t=>t.stop());wrap.remove()};
  wrap.querySelector("button").onclick=stop;
  const tick=async()=>{
    if(!on)return;
    try{const r=await det.detect(v);if(r.length&&on){const t=r[0].rawValue;stop();return onText(t)}}catch(e){}
    setTimeout(tick,200);
  };
  tick();
}
async function doManage(id,a,extra){
  const r=await Gym.manage(id,a,extra);
  if(r.err){toast(r.err,"no");return app()}
  if(a==="adjust"||a==="remove")openId=null;
  app();
  toast(r.summary+(r.expires?". Expires "+r.expires+".":"."),"ok",a==="undo"?null:latestLog(Gym.overview().log)[id]);
}
document.addEventListener("click",async e=>{
  const lk=e.target.closest("a[href]");
  if(lk&&!lk.target&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&/^([a-z]+\.html(\?.*)?|#[a-z]+)$/.test(lk.getAttribute("href"))){
    e.preventDefault();
    if(!lk.classList.contains("on"))go(lk.getAttribute("href"));
    return;
  }
  const t=e.target.closest("button");if(!t)return;
  const d=t.dataset;
  if(d.act!=="remove"&&d.act!=="rotate")confirmId=null;
  if(d.act==="peek"){const i=t.closest("label").querySelector("input");i.type=i.type==="password"?"text":"password";t.textContent=i.type==="password"?"Show":"Hide";return}
  if(d.act==="filter"){mfilter=d.f;openId=null;return app()}
  if(d.act==="open-adjust"||d.act==="open-history"){openId=d.m;openKind=d.act==="open-adjust"?"adjust":"history";return app()}
  if(d.act==="close"){openId=null;return app()}
  if(d.act==="quick")return doManage(t.closest("form").dataset.m,"adjust",{days:+d.days,plan:d.plan,note:"Quick change"});
  if(d.act==="undo")return doManage(null,"undo",{logId:+d.log});
  if(d.act==="toggle"||d.act==="restore")return doManage(d.m,d.act);
  if(d.act==="remove"){if(confirmId!==d.m){confirmId=d.m;return app()}confirmId=null;return doManage(d.m,"remove")}
  if(d.act==="camscan")return openScanner(async raw=>{note=await Gym.gymScan(raw);app()});
  if(d.act==="camstaff")return openScanner(async raw=>{note=await Gym.scan(raw);app()});
  if(d.act==="print")return window.print();
  if(d.act==="rotate"){
    if(confirmId!=="rotate"){confirmId="rotate";return app()}
    confirmId=null;
    const r=await Gym.rotateCode();
    if(r.err)toast(r.err,"no");else toast("New gym code made. Print the new poster.","ok");
    return app();
  }
  if(d.act==="resetcode"){
    const r=await Gym.manage(d.m,"resetcode");
    if(r.err){toast(r.err,"no");return app()}
    const mem=Gym.overview().members.find(u=>u.id===d.m)||{name:d.m};
    codeBox={title:"Reset code for "+mem.name,code:r.code,hint:"Give this code to the member after you check who they are. It works once and expires in 60 minutes."};
    return app();
  }
  if(d.act==="closecode"){codeBox=null;return app()}
  if(d.act==="logout"){await Gym.logOut();return go("index.html")}
  if(d.act==="self"){note=await Gym.scan(Gym.me().id);return app()}
});
document.addEventListener("submit",async e=>{
  e.preventDefault();
  const form=e.target,f=Object.fromEntries(new FormData(form)),id=form.getAttribute("id")||"",btn=form.querySelector(".btn");
  if(id==="scanForm"){note=await Gym.scan(f.member);return app()}
  if(id==="addForm"){
    const r=await Gym.register(f);
    if(r.err)reg={k:"no",t:r.err};
    else{reg=null;codeBox={title:"Setup code for "+f.name.trim(),code:r.code,hint:"Give this code to the member. They open Forgot password on the log in page, enter their email and this code, and choose a password. It works once and expires in 24 hours."}}
    return app();
  }
  if(id==="codeForm"){note=await Gym.gymScan(f.code);return app()}
  if(id==="forgotForm"){
    fe={};vals={email:f.email,code:f.code};err="";
    if(!/^\S+@\S+\.\S+$/.test((f.email||"").trim()))fe.email="Enter your email address.";
    if(!codeFrom(f.code))fe.code="Enter the code from the front desk.";
    if(!f.pass||f.pass.length<8)fe.pass="Use at least 8 characters.";
    if(Object.keys(fe).length)return app();
    btn.disabled=true;btn.textContent="Please wait...";
    const r=await Gym.resetPassword({email:f.email,code:f.code,pass:f.pass});
    if(r.err){err=r.err;return app()}
    try{sessionStorage.setItem("gl:note",JSON.stringify({k:"ok",t:"Password changed. Log in with your new password."}))}catch(e){}
    return go("index.html");
  }
  if(form.classList.contains("rowadj")||id==="adjForm"){
    const days=parseDays(f.days);
    if(!days)return toast("Type a whole number of days, like +10 or -5.","no");
    return doManage(form.dataset.m,"adjust",{days,note:f.note||"Typed number"});
  }
  const signup=id==="signupForm";
  fe=fieldErrs(f,signup);vals={name:f.name,email:f.email,mobile:f.mobile,agree:!!f.agree};err="";
  if(Object.keys(fe).length)return app();
  btn.disabled=true;btn.textContent="Please wait...";
  const r=signup?await Gym.signUp(f):await Gym.logIn(f.email,f.pass);
  if(r.err){err=r.err;return app()}
  if(signup){try{sessionStorage.setItem("gl:note",JSON.stringify({k:"ok",t:"Account created. Staff will activate your membership at the front desk, then you can check in here."}))}catch(e){}}
  const nx=new URLSearchParams(location.search).get("next"),me=Gym.me();
  go(me.role==="member"&&/^scan\.html\?c=[A-Za-z0-9-]{4,24}$/.test(nx||"")?nx:home(me));
});
document.addEventListener("pointerdown",e=>{
  const el=e.target.closest(".btn,.seg button,.nav a");
  if(!el||el.disabled||reduced())return;
  const r=el.getBoundingClientRect(),d=Math.max(r.width,r.height)*2,s=document.createElement("span");
  s.className="ripple";
  s.style.cssText="width:"+d+"px;height:"+d+"px;left:"+(e.clientX-r.left-d/2)+"px;top:"+(e.clientY-r.top-d/2)+"px";
  el.appendChild(s);setTimeout(()=>s.remove(),650);
});
document.addEventListener("input",e=>{
  if(e.target.id==="search"){q=e.target.value;$("#mrows").innerHTML=memberRows()}
  if(e.target.id==="adjDays"){
    const v=parseDays(e.target.value),exp=e.target.dataset.exp,today=ymd(new Date()),at=s=>new Date(s+"T00:00:00"),p=$("#adjPreview");
    p.textContent=!v?"":v>0?"New expiry: "+ymd(addDays(at(exp&&exp>today?exp:today),v)):exp?"New expiry: "+ymd(addDays(at(exp),v)):"This member has no membership to reduce.";
  }
});
const PAGES={"":"login",index:"login",signup:"signup",forgot:"forgot",member:"member",visits:"visits",scan:"scan",staff:"staff",members:"members",qr:"qr",reports:"reports",privacy:"privacy"};
const TITLES={login:"Log in",signup:"Create account",forgot:"Forgot password",member:"Today",visits:"My visits",scan:"Gym check-in",staff:"Front desk",members:"Members",qr:"Gym QR",reports:"Reports",privacy:"Privacy policy"};
const pgOf=url=>PAGES[String(url).split("?")[0].replace(/^#/,"").split("/").pop().replace(/\.html$/,"")];
const curUrl=()=>location.pathname.split("/").pop()+location.search;
const home=u=>u.role==="staff"?"staff.html":"member.html";
const NEEDS={login:null,signup:null,forgot:null,member:"member",visits:"member",scan:"member",staff:"staff",members:"staff",qr:"staff",reports:"staff"};
function setPG(pg){PG=pg;page=({member:"overview",staff:"overview"})[pg]||pg;tab=pg==="signup"?"signup":pg==="forgot"?"forgot":"login"}
// Where this visitor should be instead of the page they asked for, or null if they may stay.
function target(url){
  const u=Gym.me(),need=NEEDS[PG];
  if(PG==="privacy")return null;
  if(!u&&need)return "index.html"+(PG==="scan"?"?next="+encodeURIComponent("scan.html"+(String(url).includes("?")?String(url).slice(String(url).indexOf("?")):"")):"");
  if(u&&(!need||u.role!==need))return home(u);
  return null;
}
// Switches pages inside the app. The data is already in memory, so the new page shows at once and fresh data loads in the background.
async function navigate(url,push=true,bg=true){
  if(!pgOf(url)){location.href=url;return}
  document.body.classList.remove("leaving");
  openId=null;openKind=null;confirmId=null;codeBox=null;reg=null;mmsg=null;note=null;q="";mfilter="all";fe={};vals={};err="";
  let u=url;
  for(let i=0;i<3;i++){setPG(pgOf(u));const t=target(u);if(!t)break;u=t;push=false}
  history[push?"pushState":"replaceState"](null,"",u);
  document.title=TITLES[PG]+": "+GYM.name+" GymLog";
  try{const n=sessionStorage.getItem("gl:note");if(n){note=JSON.parse(n);sessionStorage.removeItem("gl:note")}}catch(e){}
  if(PG==="scan"){
    const c=codeFrom(new URLSearchParams(u.split("?")[1]||"").get("c"));
    note=c?await Gym.gymScan(c):{k:"no",t:"This link has no gym code. Scan the QR code at the gym."};
    try{history.replaceState(null,"","scan.html")}catch(e){}
  }
  app();
  if(typeof scrollTo==="function")scrollTo(0,0);
  if(!bg)return;
  const s0=Gym.sig();
  Gym.refresh().then(()=>{
    const t=target(curUrl());
    if(t&&pgOf(t)!==PG)return navigate(t,false);
    const a=document.activeElement;
    if(Gym.sig()!==s0&&!(a&&/INPUT|SELECT|TEXTAREA/.test(a.tagName)))app();
  });
}
addEventListener("popstate",()=>navigate(curUrl(),false));
Gym.refresh().then(()=>navigate(curUrl(),false,false));
setInterval(async()=>{
  if(document.hidden)return;
  const a=document.activeElement,typing=a&&/INPUT|SELECT|TEXTAREA/.test(a.tagName),before=Gym.sig();
  await Gym.refresh();
  if(!Gym.me()&&NEEDS[PG])return navigate("index.html",false);
  if(Gym.sig()!==before&&!typing)app();
},20000);
