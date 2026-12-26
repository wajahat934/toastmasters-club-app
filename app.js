'use strict';
/* ============================================================
   Toastmasters Club App — multi-user version
   Admins: full dashboard (schedule, agenda, members, DCP, settings)
   Members: book open slots for themselves + own profile/goals
   Backend: Supabase (config.js). With placeholder config -> DEMO MODE.
   ============================================================ */

const DEMO = !window.CLUB_CONFIG || window.CLUB_CONFIG.SUPABASE_URL.includes('YOUR-');
/* ---- session diary -------------------------------------------------------
   A member reporting "it logged me out" has no way to say what happened, and
   nothing in the app signs anyone out on its own. This records the auth events
   and the decisions route() makes, so the next report can be read rather than
   guessed at. Kept in localStorage, last 40 entries, no personal data. */
/* "Failed to fetch" is what fetch throws when the request never reached the
   server at all — blocked DNS, no data, a captive portal, or a device clock so
   far off that the TLS certificate looks invalid. None of that is a wrong
   password, and none of it is worth showing a member verbatim. */
function friendlyAuthError(err){
  const raw=String((err&&err.message)||err||'');
  if(/failed to fetch|networkerror|load failed|network request failed/i.test(raw))
    return "Couldn't reach the server. Your password is probably fine — this is the connection. "+
           "Try mobile data instead of Wi-Fi (or the other way round), then tap Check connection below.";
  return raw;
}
/* Probes the server and reports in plain words. The clock check matters: a
   phone whose date is wrong fails every HTTPS request with exactly this error,
   and nobody ever suspects it. */
async function checkConnection(into){
  const say=t=>{ if(into){ into.style.color=''; into.textContent=t; } };
  if(!navigator.onLine){ say('Your phone says it is offline. Turn on Wi-Fi or mobile data and try again.'); return; }
  say('Checking…');
  const base=(window.CLUB_CONFIG||{}).SUPABASE_URL||'';
  try{
    const started=Date.now();
    const res=await fetch(base+'/auth/v1/health',{headers:{apikey:(window.CLUB_CONFIG||{}).SUPABASE_ANON_KEY||''}});
    const took=Date.now()-started;
    const hdr=res.headers.get('date');
    let skew=null;
    if(hdr){ const server=new Date(hdr).getTime(); if(!isNaN(server))skew=Math.abs(server-Date.now())/60000; }
    authLog('probe:ok',{status:res.status,ms:took,skewMin:skew==null?null:Math.round(skew)});
    if(skew!=null&&skew>5){
      say("Reached the server, but this phone's clock is "+Math.round(skew)+
          " minutes out. That alone breaks secure connections. Set date and time to automatic, then sign in again.");
      return;
    }
    say('Connection to the server is fine ('+took+' ms). If sign-in still fails, it is the email or password.');
  }catch(e){
    authLog('probe:failed',{msg:String(e&&e.message||e)});
    say('Could not reach the server at all. Most often this is the mobile network blocking it — '+
        'try the other network, or a different browser. If it works elsewhere, tell an officer.');
  }
}
function authLog(ev,extra){
  try{
    const log=JSON.parse(localStorage.getItem('authLog')||'[]');
    log.push({t:new Date().toISOString(),ev,...(extra||{})});
    localStorage.setItem('authLog',JSON.stringify(log.slice(-40)));
  }catch(e){}
}
function authLogRead(){
  try{ return JSON.parse(localStorage.getItem('authLog')||'[]'); }catch(e){ return []; }
}
/* is there a Supabase session sitting in storage, whatever getSession says? */
function hasStoredSession(){
  try{
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i);
      if(/^sb-.*-auth-token$/.test(k)&&/refresh_token/.test(localStorage.getItem(k)||''))return true;
    }
  }catch(e){}
  return false;
}

/* ---------- small helpers ---------- */
const PATHS=['Presentation Mastery','Dynamic Leadership','Leadership Development','Effective Coaching','Engaging Humor','Innovative Planning','Motivational Strategies','Persuasive Influence','Strategic Relationships','Team Collaboration','Visionary Communication'];
const WEEKDAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function uid(){ return Date.now().toString(36)+Math.random().toString(36).slice(2,7); }
function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function dstr(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function todayStr(){ return dstr(new Date()); }
/* The BOOKING day turns over at 8 pm, not midnight: the meeting is long over
   by then, and members wanted to book the newly opened week the same evening
   instead of waiting until 12 am. Only the booking lists use it (upcoming /
   past meetings, meeting generation) — voting, birthdays and the release
   cutoff still go by the calendar date. */
const ROLLOVER_HOUR=20;
function bookingDayStr(){ const d=new Date(); if(d.getHours()>=ROLLOVER_HOUR)d.setDate(d.getDate()+1); return dstr(d); }
function parseD(s){ const p=s.split('-').map(Number); return new Date(p[0],p[1]-1,p[2]); }
function fmtDate(s){ try{ return parseD(s).toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',year:'numeric'});}catch(e){return s;} }
function clubYearOf(s){ const p=s.split('-').map(Number); return p[1]>=7?p[0]:p[0]-1; }
function currentClubYear(){ return clubYearOf(todayStr()); }
function inClubYear(dateS,yr){ return clubYearOf(dateS)===yr; }
function toast(msg){ const t=document.getElementById('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),2500); }
/* The app's own confirm/prompt. The browser's confirm() heads every box with
   "wajahat934.github.io says", which puzzled members — and no page can turn
   that off. Promise-based: `if(!await appConfirm(msg))return;`. First
   paragraph of msg (split on blank lines) is the bold question. Esc or a tap
   outside = cancel; Enter = OK. Used on every member-facing question; the
   officer-only flows still use the browser box. */
function appDialog({msg,ok='OK',cancel='Cancel',input=null}){
  return new Promise(res=>{
    const prev=document.activeElement;
    const ov=document.createElement('div'); ov.className='appdlg';
    const paras=String(msg).split(/\n\s*\n/).map((t,i)=>`<p${i?'':' class="lead"'}>${esc(t).replace(/\n/g,'<br>')}</p>`).join('');
    ov.innerHTML=`<div class="appdlg-box" role="dialog" aria-modal="true">${paras}
      ${input!==null?`<input type="text" class="appdlg-in" value="${esc(input)}">`:''}
      <div class="appdlg-btns">${cancel?`<button class="btn ghost" data-a="0">${esc(cancel)}</button>`:''}<button class="btn" data-a="1">${esc(ok)}</button></div></div>`;
    const inp=ov.querySelector('.appdlg-in');
    const no=input!==null?null:false;
    const done=v=>{ ov.remove(); document.removeEventListener('keydown',key,true); try{ if(prev&&prev.focus)prev.focus(); }catch(e){} res(v); };
    const yes=()=>done(input!==null?inp.value:true);
    const key=e=>{
      if(e.key==='Escape'){ e.preventDefault(); done(no); }
      else if(e.key==='Enter'){ e.preventDefault(); yes(); }
    };
    ov.addEventListener('click',e=>{
      const b=e.target.closest('[data-a]');
      if(b)b.dataset.a==='1'?yes():done(no);
      else if(e.target===ov)done(no);
    });
    document.addEventListener('keydown',key,true);
    document.body.appendChild(ov);
    const f=inp||ov.querySelector('[data-a="1"]'); f.focus(); if(inp)inp.select();
  });
}
/* A friend's Table Topics practice tool (random topic, timer lights,
   feedback on fillers / pace / structure). Linked, never embedded: it opens
   in its own tab, so nothing of it loads with the app — members' phones stay
   as light as ever. */
const PRACTICE_TOOL_URL='https://riseaboveandbelieve.netlify.app';
function practiceToolHtml(){
  return `<div class="card" style="margin-top:14px">
    <h3 style="margin:0 0 4px">🎤 Practise Table Topics</h3>
    <p class="small muted" style="margin:0 0 10px">Draw a random topic, speak to the timing lights, and get feedback on fillers, pace and structure. Your recordings stay on your phone.</p>
    <a class="btn linkbtn" href="${PRACTICE_TOOL_URL}" target="_blank" rel="noopener">Open the practice tool ↗</a>
    <p class="small muted" style="margin:6px 0 0">Opens in a new tab. The first time, it downloads about 77 MB — use Wi-Fi.</p>
  </div>`;
}
function appConfirm(msg,ok,cancel){ return appDialog({msg,ok,cancel}); }
function appPrompt(msg,def){ return appDialog({msg,input:def==null?'':String(def)}); }
function rtcRoleSet(){
  return [
    {id:'saa',name:'Sergeant at Arms (SAA)',count:1},
    {id:'po',name:'Presiding Officer',count:1},
    {id:'tmod',name:'Toastmaster of the Day',count:1},
    {id:'ttm',name:'Table Topics Master',count:1},
    {id:'spk',name:'Speaker',count:3},
    {id:'ge',name:'General Evaluator',count:1},
    {id:'tte',name:'Table Topics Evaluator',count:1},
    {id:'eval',name:'Evaluator',count:3},
    {id:'timer',name:'Timer',count:1},
    {id:'vc',name:'Vote Counter',count:1},
    {id:'gram',name:'Grammarian',count:1},
    {id:'al',name:'Active Listener',count:1},
    {id:'ah',name:'Ah-Counter',count:1},
    {id:'jm',name:'Joke Master',count:1}
  ];
}
function defaultSettings(){ return {clubName:'Rawalpindi Toastmasters Club',meetingDay:6,cadence:'weekly',roles:rtcRoleSet(),agendaAssets:{}}; }

/* ============================================================
   DATA LAYER — two implementations of the same api surface
   ============================================================ */
let api=null, sb=null;
/* why the last token refresh failed, so route() can log it and tell a stale
   login apart from a dropped connection */
let lastRefreshError=null, lastRefreshStatus=null;
/* A rejected refresh token never becomes valid again — the browser is holding
   a login that the server has already retired. A dead connection is the
   opposite: the token is fine and will work once the network comes back. */
function refreshRejected(){
  if(!lastRefreshError)return false;
  if(/failed to fetch|networkerror|load failed|network request failed/i.test(lastRefreshError))return false;
  return /refresh|token|jwt|session|not found|expired|revoked/i.test(lastRefreshError)||lastRefreshStatus===400||lastRefreshStatus===401;
}

const SupabaseApi={
  async init(){
    /* vendor/supabase-*.js is loaded beside app.js (index.html); the CDN is
       only the fallback for a load where that file did not arrive */
    const {createClient}=window.supabase&&window.supabase.createClient?window.supabase
      :await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/+esm');
    sb=createClient(window.CLUB_CONFIG.SUPABASE_URL,window.CLUB_CONFIG.SUPABASE_ANON_KEY);
    /* re-route only on sign-out or the first sign-in; routine token
       refreshes must NOT re-enter the app (it would reset the current tab) */
    sb.auth.onAuthStateChange((ev,_s)=>{
      authLog('auth:'+ev,{online:navigator.onLine});
      if(ev==='PASSWORD_RECOVERY')recoveryMode=true;   /* belt-and-braces: the hash sniff already caught it */
      if(ev==='SIGNED_OUT'||ev==='PASSWORD_RECOVERY'||!entered)route();
    });
  },
  async session(){ return (await sb.auth.getSession()).data.session; },
  async refresh(){
    /* refreshSession reports failure two ways: an {error} for a rejected token
       and a throw for a dead connection. Both used to be flattened to null, so
       the session diary said "refresh-failed" and nothing else — which is the
       one question worth answering when a member says the app logged them out. */
    try{
      const {data,error}=await sb.auth.refreshSession();
      lastRefreshError=error?(error.message||String(error)):null;
      lastRefreshStatus=error&&error.status||null;
      return data.session||null;
    }
    catch(e){ lastRefreshError=String(e&&e.message||e); lastRefreshStatus=null; return null; }
  },
  async signUp(email,pass,name,birthday){
    const {data,error}=await sb.auth.signUp({email,password:pass});
    if(error)throw error;
    if(data.session){
      const {error:e2}=await sb.from('profiles').insert({auth_id:data.session.user.id,email,name,birthday:birthday||null});
      if(e2&&e2.code!=='23505')throw e2;
    } else {
      localStorage.setItem('pendingName',name);
      if(birthday)localStorage.setItem('pendingBday',birthday);
      throw {message:'Check your email to confirm the account, then sign in.'};
    }
  },
  async resetPassword(email){
    /* redirectTo must be listed under Auth -> URL Configuration in Supabase,
       otherwise the emailed link silently bounces to the Site URL instead */
    const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:APP_URL});
    if(error)throw error;
  },
  async updatePassword(pass){
    const {error}=await sb.auth.updateUser({password:pass});
    if(error)throw error;
  },
  async signIn(email,pass){
    const {error}=await sb.auth.signInWithPassword({email,password:pass});
    if(error)throw error;
  },
  async signOut(){ await sb.auth.signOut(); },
  async myProfile(){
    const s=await this.session(); if(!s)return null;
    const {data,error}=await sb.from('profiles').select('*').eq('auth_id',s.user.id).maybeSingle();
    if(error)throw error;
    if(!data){
      const name=localStorage.getItem('pendingName')||prompt('Your full name (for agendas):')||s.user.email;
      const birthday=localStorage.getItem('pendingBday')||null;
      const {data:row,error:e2}=await sb.from('profiles').insert({auth_id:s.user.id,email:s.user.email,name,birthday}).select().single();
      if(e2)throw e2;
      localStorage.removeItem('pendingName'); localStorage.removeItem('pendingBday');
      return row;
    }
    return data;
  },
  async loadSettings(){
    const {data,error}=await sb.from('settings').select('*').eq('id',1).maybeSingle();
    if(error)throw error; return data;
  },
  /* The first paint needs only the core: who, when, what's booked, what's
     being voted on. The heavy rest — every saved agenda above all — arrives
     right behind it. Both fetches run in parallel; the split is about when
     each half can be APPLIED, not total transfer time. */
  /* `lite` = a member's phone. It skips what only officers see (DCP, saved
     agendas, birthday-change log), takes only its own goals, and only the
     last 60 days of polls (the winners board and congratulations look back
     a week) — less to download on meeting-day wifi. */
  async loadCore(lite){
    const q=async(t,optional,f)=>{ let r=sb.from(t).select('*'); if(f)r=f(r); const {data,error}=await r; if(error){ if(optional)return []; throw error; } return data; };
    const since=new Date(Date.now()-60*864e5).toISOString();
    const [settingsRows,profiles,meetings,assignments,polls,votes,announcements]=await Promise.all(
      [q('settings'),q('profiles'),q('meetings'),q('assignments'),
       q('polls',true,lite?r=>r.gte('created_at',since):null),q('votes',true),q('announcements',true)]);
    return {settingsRows,profiles,meetings,assignments,polls,votes,announcements};
  },
  async loadRest(lite,myId){
    const q=async(t,optional,f)=>{ let r=sb.from(t).select('*'); if(f)r=f(r); const {data,error}=await r; if(error){ if(optional)return []; throw error; } return data; };
    const none=async()=>[];
    /* backups: null (not []) when the table is missing, so the feature stays
       hidden until migration 2026-10-11-backup-speakers.sql is run. RLS
       hands a member only their own rows, officers all of them. */
    const backupsQ=async()=>{ const {data,error}=await sb.from('speaker_backups').select('*'); return error?null:data; };
    /* contest sign-ups: null while migration 2026-11-30-contest-signups.sql
       has not run, which keeps contest mode switched off */
    const signupsQ=async()=>{ const {data,error}=await sb.from('contest_signups').select('*'); return error?null:data; };
    const [awards,goals,dcpRows,agendaRows,birthdayChanges,suggestions,backups,signups]=await Promise.all(
      [q('awards'),q('goals',false,lite&&myId?r=>r.eq('profile_id',myId):null),
       lite?none():q('dcp'),lite?none():q('agendas'),lite?none():q('birthday_changes',true),q('suggestions',true),backupsQ(),signupsQ()]);
    return {awards,goals,dcpRows,agendaRows,birthdayChanges,suggestions,backups,signups};
  },
  /* 🌱 private speaking path: RLS returns only paths you are part of */
  async pathLoad(){ const {data,error}=await sb.from('speaking_paths').select('*,speaking_path_log(ref)'); return error?null:data.map(p=>({...p,log:(p.speaking_path_log||[]).map(l=>l.ref)})); },
  async pathStart(profile_id,coach_id,started){ const {error}=await sb.from('speaking_paths').insert({profile_id,coach_id,started}); if(error)throw error; },
  async pathStop(pid){ const {error}=await sb.from('speaking_paths').delete().eq('profile_id',pid); if(error)throw error; },
  async pathAdd(profile_id,ref){ const {error}=await sb.from('speaking_path_log').insert({profile_id,ref}); if(error&&error.code!=='23505')throw error; },
  async pathDel(pid,refs){ const {error}=await sb.from('speaking_path_log').delete().eq('profile_id',pid).in('ref',refs); if(error)throw error; },
  async addBackup(meeting_id,profile_id){ const {error}=await sb.from('speaker_backups').insert({meeting_id,profile_id}); if(error)throw error; },
  async addSignup(meeting_id,profile_id,contest){ const {error}=await sb.from('contest_signups').insert({meeting_id,profile_id,contest}); if(error)throw error; },
  async delSignup(meeting_id,profile_id,contest){ const {error}=await sb.from('contest_signups').delete().eq('meeting_id',meeting_id).eq('profile_id',profile_id).eq('contest',contest); if(error)throw error; },
  async delBackup(meeting_id,profile_id){ const {error}=await sb.from('speaker_backups').delete().eq('meeting_id',meeting_id).eq('profile_id',profile_id); if(error)throw error; },
  /* the voting catch-up: just the last 3 days' polls and their votes —
     a few KB, versus the whole club's data for a full reload */
  async loadVoting(){
    const since=new Date(Date.now()-3*864e5).toISOString();
    const {data:polls,error}=await sb.from('polls').select('*').gte('created_at',since);
    if(error)throw error;
    const ids=(polls||[]).map(p=>p.id);
    let votes=[];
    if(ids.length){ const r=await sb.from('votes').select('*').in('poll_id',ids); if(r.error)throw r.error; votes=r.data||[]; }
    return {polls:polls||[],votes,pollIds:ids};
  },
  /* officer change log — written by database triggers, readable by full
     admins only; null = the table is not there yet (migration not run) */
  async loadActivity(){
    const {data,error}=await sb.from('activity_log').select('*').order('at',{ascending:false}).limit(300);
    return error?null:(data||[]);
  },
  async addSuggestion(f){ const {data,error}=await sb.from('suggestions').insert(f).select().single(); if(error)throw error; return data; },
  async updSuggestion(id,f){ const {error}=await sb.from('suggestions').update(f).eq('id',id); if(error)throw error; },
  async delSuggestion(id){ const {error}=await sb.from('suggestions').delete().eq('id',id); if(error)throw error; },
  async markBcSeen(id){ const {error}=await sb.from('birthday_changes').update({seen:true}).eq('id',id); if(error)throw error; },
  async addAnnouncement(text){ const {data,error}=await sb.from('announcements').insert({text}).select().single(); if(error)throw error; return data; },
  async delAnnouncement(id){ const {error}=await sb.from('announcements').delete().eq('id',id); if(error)throw error; },
  async createPoll(f){ const {data,error}=await sb.from('polls').insert(f).select().single(); if(error)throw error; return data; },
  async updatePoll(id,f){ const {error}=await sb.from('polls').update(f).eq('id',id); if(error)throw error; },
  async deletePoll(id){ const {error}=await sb.from('polls').delete().eq('id',id); if(error)throw error; },
  async castVote(poll_id,voter,candidate_key){
    const {error}=await sb.from('votes').upsert({poll_id,voter,candidate_key},{onConflict:'poll_id,voter'});
    if(error)throw error;
  },
  async delVote(poll_id,voter){
    const {error}=await sb.from('votes').delete().eq('poll_id',poll_id).eq('voter',voter);
    if(error)throw error;
  },
  async saveSettings(data){ const {error}=await sb.from('settings').upsert({id:1,data}); if(error)throw error; },
  async insertMeeting(m){ const {data,error}=await sb.from('meetings').insert(m).select().single(); if(error)throw error; return data; },
  async updateMeeting(id,fields){ const {error}=await sb.from('meetings').update(fields).eq('id',id); if(error)throw error; },
  async book(meeting_id,slot_key,profile_id,duration_min){
    const row={meeting_id,slot_key,profile_id};
    /* only sent when the long-speech flow is active, which itself requires the
       duration_min column to exist — so pre-migration inserts stay untouched */
    if(duration_min!=null)row.duration_min=duration_min;
    const {error}=await sb.from('assignments').insert(row);
    if(error)throw error;
  },
  async adminAssign(meeting_id,slot_key,profile_id,booked_at){
    const row={meeting_id,slot_key,profile_id,status:'booked',actual_role:null};
    /* carried across when a booking is moved forward: a member who is bumped
       must keep their original place in the queue, not go to the back of it */
    if(booked_at)row.booked_at=booked_at;
    const {error}=await sb.from('assignments').upsert(row);
    if(error)throw error;
  },
  async unbook(meeting_id,slot_key){
    const {error}=await sb.from('assignments').delete().eq('meeting_id',meeting_id).eq('slot_key',slot_key);
    if(error)throw error;
  },
  async setAsg(meeting_id,slot_key,fields){
    const {error}=await sb.from('assignments').update(fields).eq('meeting_id',meeting_id).eq('slot_key',slot_key);
    if(error)throw error;
  },
  async insertProfile(fields){ const {data,error}=await sb.from('profiles').insert(fields).select().single(); if(error)throw error; return data; },
  async reassignData(fromId,intoId){
    for(const t of ['assignments','awards','goals']){
      const {error}=await sb.from(t).update({profile_id:intoId}).eq('profile_id',fromId);
      if(error)throw error;
    }
  },
  async updateProfile(id,fields){ const {error}=await sb.from('profiles').update(fields).eq('id',id); if(error)throw error; },
  async deleteProfile(id){ const {error}=await sb.from('profiles').delete().eq('id',id); if(error)throw error; },
  async addAward(fields){ const {data,error}=await sb.from('awards').insert(fields).select().single(); if(error)throw error; return data; },
  async delAward(id){ const {error}=await sb.from('awards').delete().eq('id',id); if(error)throw error; },
  async addGoal(fields){ const {data,error}=await sb.from('goals').insert(fields).select().single(); if(error)throw error; return data; },
  async updGoal(id,fields){ const {error}=await sb.from('goals').update(fields).eq('id',id); if(error)throw error; },
  async delGoal(id){ const {error}=await sb.from('goals').delete().eq('id',id); if(error)throw error; },
  async saveDcp(year,data){ const {error}=await sb.from('dcp').upsert({year,data}); if(error)throw error; },
  async saveAgenda(meeting_id,data){ const {error}=await sb.from('agendas').upsert({meeting_id,data}); if(error)throw error; },
  /* agenda images: own table (migration 2026-10-02-voting.sql), admin-only,
     so the settings row every phone downloads no longer carries them */
  async loadAssets(){ const {data,error}=await sb.from('agenda_assets').select('key,data'); if(error)throw error; const o={}; for(const r of data||[])o[r.key]=r.data; return o; },
  async saveAsset(key,data){ const {error}=await sb.from('agenda_assets').upsert({key,data,updated_at:new Date().toISOString()}); if(error)throw error; },
  async loadAgenda(meeting_id){ const {data,error}=await sb.from('agendas').select('data').eq('meeting_id',meeting_id).maybeSingle(); if(error)throw error; return data?data.data:null; },
  async savePushSub(row){ const {error}=await sb.from('push_subscriptions').upsert(row); if(error)throw error; },
  async deletePushSub(endpoint){ const {error}=await sb.from('push_subscriptions').delete().eq('endpoint',endpoint); if(error)throw error; },
  /* fire-and-forget by design: a notification send must NEVER sit inside the
     tap path — the poll opens / the announcement posts whether or not the
     ping goes out */
  notifyPush(type,data){
    (async()=>{
      try{
        const s=await this.session(); if(!s)return;
        await fetch(window.CLUB_CONFIG.SUPABASE_URL+'/functions/v1/notify',{
          method:'POST',
          headers:{'content-type':'application/json',
                   'Authorization':'Bearer '+s.access_token,
                   'apikey':window.CLUB_CONFIG.SUPABASE_ANON_KEY},
          body:JSON.stringify({type,data})
        });
      }catch(e){ /* alerts are best-effort */ }
    })();
  },
  /* opts.votes / opts.agendas: only the screens that can READ those rows
     listen for them. Realtime checks every subscriber's row-level security
     for every change, so with 50 phones subscribed to votes each vote cost
     50 permission checks on the server — for events members are not even
     allowed to receive (secret ballot). That is what choked voting night.
     Called again when the answer changes (a member becomes Vote Counter):
     the old channel is dropped first. */
  subscribe(onChange,onStatus,opts){
    opts=opts||{};
    let joined=false;
    if(this._ch){ try{ sb.removeChannel(this._ch); }catch(e){} }
    let ch=sb.channel('live')
      .on('postgres_changes',{event:'*',schema:'public',table:'assignments'},p=>onChange('assignments',p))
      .on('postgres_changes',{event:'*',schema:'public',table:'meetings'},p=>onChange('meetings',p))
      .on('postgres_changes',{event:'*',schema:'public',table:'polls'},p=>onChange('polls',p))
      .on('postgres_changes',{event:'*',schema:'public',table:'announcements'},p=>onChange('announcements',p))
      .on('postgres_changes',{event:'*',schema:'public',table:'birthday_changes'},p=>onChange('birthday_changes',p))
      /* settings/agendas only deliver once the publication carries them:
         alter publication supabase_realtime add table settings, agendas; */
      .on('postgres_changes',{event:'*',schema:'public',table:'settings'},p=>onChange('settings',p));
    if(opts.votes)ch=ch.on('postgres_changes',{event:'*',schema:'public',table:'votes'},p=>onChange('votes',p));
    if(opts.agendas)ch=ch.on('postgres_changes',{event:'*',schema:'public',table:'agendas'},p=>onChange('agendas',p));
    this._ch=ch;
    ch.subscribe(status=>{
        /* the first SUBSCRIBED is the normal join (we just loaded everything);
           a later one means the connection dropped and came back, and events
           were missed in between — the caller must catch up with a reload */
        if(status==='SUBSCRIBED'){ if(joined&&onStatus)onStatus('rejoined'); joined=true; }
        else if(onStatus&&(status==='CHANNEL_ERROR'||status==='TIMED_OUT'))onStatus('dropped');
      });
  }
};

/* ---------- demo backend: in-memory sample data ---------- */
const DemoApi=(function(){
  let auth=null;
  /* demo realtime: writes emit the same postgres_changes-shaped events the
     live backend broadcasts, so the delta-update path runs (and can be
     rehearsed, with demoLag) against the fake backend too */
  let onEvt=null;
  /* Two sandbox windows on the SAME computer share their fake backend over a
     BroadcastChannel: every emitted event is also posted to the other windows,
     which apply it to their own in-memory tables and hand it to the app's
     normal realtime path. Open the sandbox twice — admin in one, member in the
     other — and voting, booking and settings behave like the live app. Only
     the emitting tables sync; profiles/awards/goals stay per-window. */
  const TAB_TOKEN=Math.random().toString(36).slice(2);
  let bch=null; try{ bch=new BroadcastChannel('rtc-sandbox'); }catch(e){}
  const emit=(table,eventType,n,o)=>{
    const payload={eventType,new:n?{...n}:{},old:o?{...o}:{}};
    if(onEvt)setTimeout(()=>onEvt(table,payload),0);
    if(bch)try{ bch.postMessage({from:TAB_TOKEN,table,payload}); }catch(e){}
  };
  /* deterministic profile ids, so rows broadcast between windows agree on who
     is who (uid() would differ per window and break every reference) */
  let pSeq=0;
  const P=(n,extra)=>({id:'dp'+(pSeq++),auth_id:null,email:'',name:n,home_club:null,role:'member',approved:true,active:true,path:'',birthday:null,joined:null,base_level:0,projects_done:0,...extra});
  const mdOf=n=>{const d=new Date();d.setDate(d.getDate()+n);return dstr(d).slice(5);};
  /* the roster mirrors the real club (names + rough Pathways standing as of
     Aug 2026) so training videos look like the app members actually see; the
     two "(you)" identities are the sandbox logins */
  const profiles=[
    P('Demo Admin (you)',{auth_id:'demo-admin',role:'admin',email:'admin@demo',path:'Presentation Mastery',base_level:2,projects_done:1}),
    P('Demo Member (you)',{auth_id:'demo-member',email:'member@demo',path:'Dynamic Leadership',base_level:0,projects_done:3,birthday:mdOf(0)}),
    P('Adeel Ahmed',{path:'Dynamic Leadership',base_level:0,projects_done:1}),
    P('Almas Hosain Ali',{path:'Dynamic Leadership',base_level:1,projects_done:2}),
    P('Amir Mahmood',{path:'Presentation Mastery',base_level:1}),
    P('Ejaz ul Haq',{paths:[{name:'Presentation Mastery',baseLevel:5,projectsDone:0,done:true},
                            {name:'Dynamic Leadership',baseLevel:0,projectsDone:3,done:false}]}),
    P('Erum Burhan'),
    P('Haadiyah Haque'),
    P('Laiba Abaidullah',{path:'Presentation Mastery',base_level:0,projects_done:3}),
    P('Madiha Imtiaz',{path:'Presentation Mastery',base_level:0,projects_done:2}),
    P('Muhammad Ahsan Waheed',{path:'Presentation Mastery',base_level:0,projects_done:5}),
    P('Muhammad Bilal Khan',{path:'Dynamic Leadership',base_level:0,projects_done:1}),
    P('Muhammad Hammad',{path:'Presentation Mastery',base_level:3,projects_done:2}),
    P('Muhammad Noor ud din',{path:'Innovative Planning',base_level:2}),
    P('Osama Majeed',{path:'Presentation Mastery',base_level:0,projects_done:1}),
    P('Salman',{path:'Presentation Mastery',base_level:2,projects_done:1}),
    P('Shahnawaz Ali',{path:'Dynamic Leadership',base_level:1,projects_done:5}),
    P('Shaique Ahmed Rizwan',{path:'Presentation Mastery',base_level:2,projects_done:1}),
    P('Sundas Sarfraz',{path:'Presentation Mastery',base_level:4,projects_done:1}),
    P('Syed Zameer',{path:'Presentation Mastery',base_level:3}),
    P('Taifoor Ahmad',{path:'Dynamic Leadership',base_level:1,projects_done:2}),
    P('Tamseela',{path:'Presentation Mastery',base_level:0,projects_done:2}),
    P('Umer Rasheed',{path:'Presentation Mastery',base_level:0,projects_done:2}),
    P('Fazal Akbar',{home_club:'ICMAP'}),
    P('Mesum Haider',{home_club:'Contour'}),
    P('Muhammad Bilal Rana',{home_club:'ITC'}),
    P('Pending Signup',{auth_id:'demo-x',email:'new@demo',approved:false}),
    P('Demo Officer (you)',{auth_id:'demo-officer',role:'officer',email:'officer@demo',path:'Dynamic Leadership',base_level:1,projects_done:2})
  ];
  const day=n=>{const d=new Date();d.setDate(d.getDate()+n);return dstr(d);};
  const meetings=[
    {id:'mtPast',date:day(-4),theme:'Practice makes progress',cancelled:false,reviewed:false},
    {id:'mt1',date:day(3),theme:'Turning Fear into Fuel',cancelled:false,reviewed:false},
    {id:'mt2',date:day(10),theme:'',cancelled:false,reviewed:false},
    {id:'mt3',date:day(17),theme:'',cancelled:false,reviewed:false}
  ];
  const assignments=[
    {meeting_id:'mtPast',slot_key:'tmod|0',profile_id:profiles[0].id,status:'booked',actual_role:null},
    {meeting_id:'mtPast',slot_key:'spk|0',profile_id:profiles[2].id,status:'booked',actual_role:null},
    {meeting_id:'mtPast',slot_key:'timer|0',profile_id:profiles[3].id,status:'absent',actual_role:null},
    {meeting_id:'mt1',slot_key:'tmod|0',profile_id:profiles[4].id,status:'booked',actual_role:null},
    {meeting_id:'mt1',slot_key:'spk|0',profile_id:profiles[2].id,status:'booked',actual_role:null},
    {meeting_id:'mt1',slot_key:'ge|0',profile_id:profiles[5].id,status:'booked',actual_role:null}
  ];
  const awards=[{id:uid(),profile_id:profiles[4].id,level:'1',path:'Presentation Mastery',date:day(-22)}];
  const goals=[{id:uid(),profile_id:profiles[1].id,text:'Give my Ice Breaker before September',done:false}];
  const polls=[{id:'pollPast',meeting_id:'mtPast',category:'Best Speaker',status:'closed',
    candidates:[{key:profiles[1].id,name:profiles[1].name,profileId:profiles[1].id},{key:profiles[0].id,name:profiles[0].name,profileId:profiles[0].id}],
    adjust:{},winner_key:profiles[1].id,announced:true}];
  const votes=[];
  const announcements=[{id:'annDemo',text:'🧪 Welcome to the training sandbox — everything here is sample data. Play any role freely!',created_at:new Date().toISOString()}];
  const birthdayChanges=[];
  const suggestions=[{id:'sug1',profile_id:profiles[1].id,text:'Can we start meetings 10 minutes earlier?',hide_name:false,status:'new',admin_note:null,created_at:new Date().toISOString()}];
  const dcpRows=[],agendaRows=[],demoAssets={},demoBackups=[],demoSignups=[],demoPaths=[];
  let settingsRows=[{id:1,data:defaultSettings()}];
  /* events arriving from another sandbox window: patch our own tables first
     (so tallies and later loads agree), then hand the event to the app */
  const BC_PK={votes:r=>r.poll_id+'|'+r.voter,polls:r=>r.id,assignments:r=>r.meeting_id+'|'+r.slot_key,meetings:r=>r.id,announcements:r=>r.id,agendas:r=>r.meeting_id};
  const BC_ARR={votes,polls,assignments,meetings,announcements,agendas:agendaRows};
  if(bch)bch.onmessage=ev=>{
    const m=ev.data; if(!m||m.from===TAB_TOKEN)return;
    const {table,payload}=m;
    if(table==='settings'){ if(payload.new&&payload.new.data)settingsRows=[{id:1,data:payload.new.data}]; }
    else{
      const arr=BC_ARR[table],pk=BC_PK[table];
      if(arr&&pk){
        if(payload.eventType==='DELETE'){
          if(payload.old&&Object.keys(payload.old).length){ const key=pk(payload.old); const i=arr.findIndex(r=>pk(r)===key); if(i>=0)arr.splice(i,1); }
        }else if(payload.new&&Object.keys(payload.new).length){
          const key=pk(payload.new); const i=arr.findIndex(r=>pk(r)===key);
          if(i>=0)arr[i]={...arr[i],...payload.new}; else arr.push({...payload.new});
        }
      }
    }
    if(onEvt)onEvt(table,payload);
  };
  const demoLog=[];
  const T={profiles,meetings,assignments,awards,goals};
  const API={
    demo:true,
    async init(){},
    async session(){ return auth?{user:{id:auth}}:null; },
    async refresh(){ return auth?{user:{id:auth}}:null; },
    demoEnter(kind){ auth=kind==='admin'?'demo-admin':kind==='officer'?'demo-officer':'demo-member'; route(); },
    async signUp(email,pass,name){ profiles.push(P(name,{auth_id:'demo-'+uid(),email,approved:false})); throw {message:'Demo: account created as pending — sign in as admin to see the approval flow.'}; },
    async signIn(email){ if(email==='admin@demo')auth='demo-admin'; else if(email==='officer@demo')auth='demo-officer'; else if(email==='member@demo')auth='demo-member'; else throw {message:'Demo mode: use the buttons above, or admin@demo / officer@demo / member@demo.'}; },
    async resetPassword(email){ throw {message:'Demo: a reset link would be emailed to '+email+'.'}; },
    async updatePassword(){ /* demo: nothing to store */ },
    async signOut(){ auth=null; },
    async myProfile(){ return profiles.find(p=>p.auth_id===auth)||null; },
    /* return copies of rows AND of the arrays — the app mutates its own state
       locally, and sharing references would both double rows up and hide
       real changes from this fake backend (the server sees separate rows) */
    async loadCore(){
      const cp=a=>a.map(o=>({...o}));
      return {settingsRows:cp(settingsRows),profiles:cp(profiles),meetings:cp(meetings),assignments:cp(assignments),
        polls:cp(polls),votes:cp(votes),announcements:cp(announcements)};
    },
    async loadVoting(){
      const cp=a=>a.map(o=>({...o}));
      return {polls:cp(polls),votes:cp(votes),pollIds:polls.map(p=>p.id)};
    },
    async loadActivity(){ return demoLog.slice().reverse().slice(0,300); },
    async loadRest(){
      const cp=a=>a.map(o=>({...o}));
      return {awards:cp(awards),goals:cp(goals),dcpRows:cp(dcpRows),agendaRows:cp(agendaRows),
        birthdayChanges:cp(birthdayChanges),suggestions:cp(suggestions),backups:cp(demoBackups),signups:cp(demoSignups)};
    },
    async pathLoad(){ const my=(profiles.find(p=>p.auth_id===auth)||{}).id; return demoPaths.filter(p=>p.profile_id===my||p.coach_id===my).map(p=>({...p,log:[...p.log]})); },
    async pathStart(profile_id,coach_id,started){ if(demoPaths.some(p=>p.profile_id===profile_id))throw {code:'23505',message:'duplicate key'}; demoPaths.push({profile_id,coach_id,started,log:[]}); },
    async pathStop(pid){ const i=demoPaths.findIndex(p=>p.profile_id===pid); if(i>=0)demoPaths.splice(i,1); },
    async pathAdd(pid,ref){ const p=demoPaths.find(p=>p.profile_id===pid); if(p&&!p.log.includes(ref))p.log.push(ref); },
    async pathDel(pid,refs){ const p=demoPaths.find(p=>p.profile_id===pid); if(p)p.log=p.log.filter(r=>!refs.includes(r)); },
    async addBackup(mid,pid){ if(!demoBackups.some(b=>b.meeting_id===mid&&b.profile_id===pid))demoBackups.push({meeting_id:mid,profile_id:pid,created_at:new Date().toISOString()}); },
    async addSignup(mid,pid,contest){ if(!demoSignups.some(b=>b.meeting_id===mid&&b.profile_id===pid&&b.contest===contest))demoSignups.push({meeting_id:mid,profile_id:pid,contest,created_at:new Date().toISOString()}); },
    async delSignup(mid,pid,contest){ const i=demoSignups.findIndex(b=>b.meeting_id===mid&&b.profile_id===pid&&b.contest===contest); if(i>=0)demoSignups.splice(i,1); },
    async delBackup(mid,pid){ const i=demoBackups.findIndex(b=>b.meeting_id===mid&&b.profile_id===pid); if(i>=0)demoBackups.splice(i,1); },
    async addSuggestion(f){ const row={id:uid(),status:'new',admin_note:null,created_at:new Date().toISOString(),...f}; suggestions.push(row); return row; },
    async updSuggestion(id,f){ Object.assign(suggestions.find(s=>s.id===id)||{},f); },
    async delSuggestion(id){ const i=suggestions.findIndex(s=>s.id===id); if(i>=0)suggestions.splice(i,1); },
    async markBcSeen(id){ const r=birthdayChanges.find(b=>b.id===id); if(r)r.seen=true; },
    async addAnnouncement(text){ const row={id:uid(),text,created_at:new Date().toISOString()}; announcements.push(row); emit('announcements','INSERT',row); return row; },
    async delAnnouncement(id){ const i=announcements.findIndex(a=>a.id===id); if(i>=0)announcements.splice(i,1); emit('announcements','DELETE',null,{id}); },
    async createPoll(f){ const row={id:uid(),status:'open',candidates:[],adjust:{},paper_voters:[],winner_key:null,announced:false,...f}; polls.push(row); emit('polls','INSERT',row); return row; },
    async updatePoll(id,f){ const p=polls.find(p=>p.id===id); Object.assign(p||{},f); if(p)emit('polls','UPDATE',p); },
    async deletePoll(id){ const i=polls.findIndex(p=>p.id===id); if(i>=0)polls.splice(i,1); emit('polls','DELETE',null,{id}); },
    async castVote(poll_id,voter,candidate_key){
      const ex=votes.find(v=>v.poll_id===poll_id&&v.voter===voter);
      if(ex)ex.candidate_key=candidate_key; else votes.push({poll_id,voter,candidate_key});
      emit('votes',ex?'UPDATE':'INSERT',{poll_id,voter,candidate_key});
    },
    async delVote(poll_id,voter){
      const i=votes.findIndex(v=>v.poll_id===poll_id&&v.voter===voter);
      if(i>=0)votes.splice(i,1);
      emit('votes','DELETE',null,{poll_id,voter});
    },
    async saveSettings(data){ settingsRows=[{id:1,data}]; emit('settings','UPDATE',{id:1,data}); },
    async loadSettings(){ return settingsRows[0]?{...settingsRows[0]}:null; },
    async insertMeeting(m){ const row={id:uid(),theme:'',cancelled:false,reviewed:false,...m}; meetings.push(row); emit('meetings','INSERT',row); return row; },
    async updateMeeting(id,f){ const m=meetings.find(m=>m.id===id); Object.assign(m||{},f); if(m)emit('meetings','UPDATE',m); },
    async book(mid,key,pid,dur){
      if(assignments.some(a=>a.meeting_id===mid&&a.slot_key===key))throw {message:'duplicate key value'};
      const row={meeting_id:mid,slot_key:key,profile_id:pid,status:'booked',actual_role:null,duration_min:dur||null};
      assignments.push(row); emit('assignments','INSERT',row);
    },
    async adminAssign(mid,key,pid,booked_at){
      const at=booked_at||new Date().toISOString();
      const ex=assignments.find(a=>a.meeting_id===mid&&a.slot_key===key);
      if(ex){ex.profile_id=pid;ex.status='booked';ex.actual_role=null;ex.booked_at=at;emit('assignments','UPDATE',ex);}
      else{ const row={meeting_id:mid,slot_key:key,profile_id:pid,status:'booked',actual_role:null,booked_at:at}; assignments.push(row); emit('assignments','INSERT',row); }
    },
    async unbook(mid,key){ const i=assignments.findIndex(a=>a.meeting_id===mid&&a.slot_key===key); if(i>=0)assignments.splice(i,1); emit('assignments','DELETE',null,{meeting_id:mid,slot_key:key}); },
    async setAsg(mid,key,f){ const a=assignments.find(a=>a.meeting_id===mid&&a.slot_key===key); Object.assign(a||{},f); if(a)emit('assignments','UPDATE',a); },
    async insertProfile(f){ const row=P(f.name,f); profiles.push(row); return row; },
    async reassignData(fromId,intoId){
      for(const arr of [assignments,awards,goals])
        for(const r of arr)if(r.profile_id===fromId)r.profile_id=intoId;
    },
    async updateProfile(id,f){
      const p=profiles.find(p=>p.id===id);
      if(p&&f.birthday!==undefined&&f.birthday!==p.birthday)
        birthdayChanges.push({id:uid(),profile_id:id,old_value:p.birthday,new_value:f.birthday,
          by_admin:auth==='demo-admin'&&id!==(profiles.find(x=>x.auth_id===auth)||{}).id,
          changed_at:new Date().toISOString(),seen:false});
      Object.assign(p||{},f);
    },
    async deleteProfile(id){ const i=profiles.findIndex(p=>p.id===id); if(i>=0)profiles.splice(i,1); },
    async addAward(f){ const row={id:uid(),...f}; awards.push(row); return row; },
    async delAward(id){ const i=awards.findIndex(a=>a.id===id); if(i>=0)awards.splice(i,1); },
    async addGoal(f){ const row={id:uid(),done:false,...f}; goals.push(row); return row; },
    async updGoal(id,f){ Object.assign(goals.find(g=>g.id===id)||{},f); },
    async delGoal(id){ const i=goals.findIndex(g=>g.id===id); if(i>=0)goals.splice(i,1); },
    async saveDcp(year,data){ const ex=dcpRows.find(r=>r.year===year); if(ex)ex.data=data; else dcpRows.push({year,data}); },
    async saveAgenda(mid,data){ const ex=agendaRows.find(r=>r.meeting_id===mid); if(ex)ex.data=data; else agendaRows.push({meeting_id:mid,data}); emit('agendas','UPDATE',{meeting_id:mid,data}); },
    async loadAssets(){ return {...demoAssets}; },
    async saveAsset(key,data){ demoAssets[key]=data; },
    async loadAgenda(mid){ const r=agendaRows.find(r=>r.meeting_id===mid); return r?JSON.parse(JSON.stringify(r.data)):null; },
    subscribe(onChange){ onEvt=onChange; },
    async savePushSub(){}, async deletePushSub(){}, notifyPush(){},
    _tables:T
  };
  /* the real officer log is written by database triggers; the sandbox fakes
     the same rows for the commonest officer writes so the log view can be
     rehearsed (sign in as officer, change things, then sign in as admin) */
  const logAs=(tbl,op,info,ref)=>{
    const me=profiles.find(p=>p.auth_id===auth);
    if(!me||me.role!=='officer')return;
    demoLog.push({id:demoLog.length+1,at:new Date().toISOString(),actor:me.id,actor_name:me.name,tbl,op,ref:ref||null,info});
  };
  const dateOf=mid=>(meetings.find(m=>m.id===mid)||{}).date;
  const nameOf=pid=>(profiles.find(p=>p.id===pid)||{}).name;
  const wrap=(k,fn)=>{ const orig=API[k]; API[k]=async function(...a){ const before=fn.pre?fn.pre(...a):null; const r=await orig.apply(this,a); try{ fn(before,...a); }catch(e){} return r; }; };
  const asgPre=(mid,key)=>{ const x=assignments.find(r=>r.meeting_id===mid&&r.slot_key===key); return x?{...x}:null; };
  const f1=(b,mid,key,pid)=>logAs('assignments',b?'UPDATE':'INSERT',{date:dateOf(mid),slot:key,who:nameOf(pid),was:b?nameOf(b.profile_id):undefined,changed:b?['profile_id']:undefined},mid); f1.pre=asgPre;
  const f2=(b,mid,key,pid)=>logAs('assignments',b?'UPDATE':'INSERT',{date:dateOf(mid),slot:key,who:nameOf(pid),was:b?nameOf(b.profile_id):undefined,changed:b?['profile_id']:undefined},mid); f2.pre=asgPre;
  const f3=(b,mid,key)=>{ if(b)logAs('assignments','DELETE',{date:dateOf(mid),slot:key,was:nameOf(b.profile_id)},mid); }; f3.pre=asgPre;
  const f4=(b,mid,key,f)=>logAs('assignments','UPDATE',{date:dateOf(mid),slot:key,who:nameOf((b||{}).profile_id),status:f.status,oldStatus:(b||{}).status,changed:Object.keys(f)},mid); f4.pre=asgPre;
  wrap('book',f1); wrap('adminAssign',f2); wrap('unbook',f3); wrap('setAsg',f4);
  wrap('updateMeeting',(b,id,f)=>logAs('meetings','UPDATE',{date:dateOf(id),changed:Object.keys(f),cancelled:f.cancelled},id));
  wrap('createPoll',(b,f)=>logAs('polls','INSERT',{date:dateOf(f.meeting_id),category:f.category,status:'open'}));
  wrap('addAnnouncement',(b,text)=>logAs('announcements','INSERT',{text:String(text).slice(0,140)}));
  wrap('saveAgenda',(b,mid)=>logAs('agendas','UPDATE',{date:dateOf(mid),changed:['data']},mid));
  wrap('updateProfile',(b,id,f)=>logAs('profiles','UPDATE',{name:nameOf(id),changed:Object.keys(f)},id));
  return API;
})();

/* ============================================================
   COMPAT STATE — same shape the single-user tracker used, so all
   read/render logic carries over. Mutations patch it AND call api.
   ============================================================ */
let S={profiles:[],meetings:[],assignments:[],awards:[],goals:[],polls:[],votes:[],announcements:[],birthdayChanges:[],suggestions:[],settings:defaultSettings(),dcp:{},agendas:{},backups:[],backupsOn:false};
let state=null, me=null, isAdmin=false, isFull=false, realFull=false, viewAsOfficer=false;
/* isAdmin = officer OR full admin (runs meetings). isFull = full admin (the VPE):
   settings, mass moves and members admin are for full admins only. The database
   enforces the same split once migrations/2026-11-24-officer-level.sql has run. */
function toggleOfficerView(){
  if(!realFull)return;
  viewAsOfficer=!viewAsOfficer; viewAsMember=false; isFull=realFull&&!viewAsOfficer; saveView();
  if(!tabsFor().some(([id])=>id===tab))tab='schedule';
  render(); window.scrollTo(0,0);
  if(viewAsOfficer)toast('Officer view — this is what officers see. Changes you make here still count as yours.');
}
function fullOnly(){ if(isFull)return true; toast('Only the full admin (VPE) can do this'); return false; }

function rebuild(){
  SPECIAL_ROLES={};
  for(const m of S.meetings)for(const sp of specialsOf(m))SPECIAL_ROLES[sp.id]=sp;
  const awardsBy={},goalsBy={};
  for(const a of S.awards)(awardsBy[a.profile_id]=awardsBy[a.profile_id]||[]).push(a);
  for(const g of S.goals)(goalsBy[g.profile_id]=goalsBy[g.profile_id]||[]).push(g);
  const asgBy={};
  for(const a of S.assignments)
    (asgBy[a.meeting_id]=asgBy[a.meeting_id]||{})[a.slot_key]={memberId:a.profile_id,status:a.status==='booked'?undefined:a.status,actualRole:a.actual_role||undefined,durationMin:a.duration_min||undefined};
  state={
    settings:S.settings,
    members:S.profiles.map(p=>({id:p.id,name:p.name,external:!!p.home_club,homeClub:p.home_club||'',path:p.path||'',baseLevel:p.base_level||0,projectsDone:p.projects_done||0,
      /* multiple pathways; legacy single-path profiles are folded in on read */
      paths:(p.paths&&p.paths.length)?p.paths:(p.path?[{name:p.path,baseLevel:p.base_level||0,projectsDone:p.projects_done||0,done:false}]:[]),
      awards:(awardsBy[p.id]||[]).map(a=>({id:a.id,level:a.level,path:a.path||'',date:a.date})).sort((a,b)=>a.date<b.date?-1:1),
      goals:(goalsBy[p.id]||[]).map(g=>({id:g.id,text:g.text,done:g.done})),
      archived:!p.active,role:p.role,approved:p.approved,hasAccount:!!p.auth_id,email:p.email||'',birthday:p.birthday||'',joined:p.joined||''}))
      .sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'})),
    meetings:S.meetings.map(m=>({id:m.id,date:m.date,theme:contestTheme(m)||m.theme||'',cancelled:m.cancelled,reviewed:m.reviewed,config:m.config||{},wod:noWod(m)?{}:(m.wod||{}),assignments:asgBy[m.id]||{}}))
      .sort((a,b)=>a.date<b.date?-1:1),
    dcp:S.dcp, agendas:S.agendas
  };
}
/* a row this device just inserted may ALREADY be here: the realtime echo of
   the insert can arrive before the insert's own reply. Pushing it again shows
   it twice — and deleting the "duplicate" deletes the real row. */
function addOnce(arr,row){ if(row&&!arr.some(r=>r.id===row.id))arr.push(row); }
function sync(p){ Promise.resolve(p).catch(e=>{ console.error(e); toast('Sync failed: '+(e.message||e)); }); }

/* ---------- shared read logic (ported unchanged) ---------- */
function slotList(){
  const out=[];
  for(const r of state.settings.roles)
    for(let i=0;i<(r.count||1);i++)
      out.push({key:r.id+'|'+i,role:r,label:(r.count>1?r.name+' '+(i+1):r.name)});
  return out;
}
/* per-meeting overrides (admin-set): {speakers: N, tt: false} */
function speakersFor(m){
  if(contestRolesOn(m))return 0;   /* a contest has contestants, not booked speakers */
  if(showcaseOf(m))return showcaseOf(m).speeches;
  const def=(state.settings.roles.find(r=>r.id==='spk')||{count:3}).count||3;
  return (m&&m.config&&m.config.speakers!=null)?m.config.speakers:def;
}
function ttOn(m){ return contestRolesOn(m)||!!showcaseOf(m)||!(m&&m.config&&m.config.tt===false); }
/* educational session is a meeting property, so the agenda GENERATES its
   block and a refill can never lose it — a hand-added block lived only in
   one saved sheet and vanished on "Fill from bookings" */
function eduOn(m){ return !!(m&&m.config&&m.config.edu); }
/* format swap: prepared speeches run before Table Topics */
/* Speeches first is the club's default from the 17 Oct 2026 meeting on (the
   owner's call). A meeting's own tick still wins either way; older meetings
   keep the order they were run in, so their saved agendas don't reshuffle. */
const SPEECH_FIRST_FROM='2026-10-12';
function speechFirstOn(m){
  if(!m)return false;
  const v=m.config&&m.config.speechFirst;
  return v===undefined?m.date>=SPEECH_FIRST_FROM:!!v;
}
/* Attendance.
   Meetings before ATTEND_OPTIN_FROM: opt-out — everyone present unless listed
   in config.absent.
   From ATTEND_OPTIN_FROM (owner's call, Nov 2026): a member counts as PRESENT
   only if the meeting shows it — a role they did, an app vote, or being a vote
   candidate (Table Topics speakers) — or an officer ticked them (config.present).
   Everyone else is absent by default. An officer can still mark someone with
   only an app vote absent (config.absent).
   Members' phones cannot see other people's votes (secret ballot), so the
   result is FROZEN into config.absent when the meeting is marked reviewed
   (config.attendSnap) — points only use reviewed meetings, so every phone
   then agrees. After the freeze, ticks edit config.absent directly. */
const ATTEND_OPTIN_FROM='2026-11-25';
function absentList(m){ return (m&&m.config&&m.config.absent)||[]; }
function presentList(m){ return (m&&m.config&&m.config.present)||[]; }
function attendOptIn(m){ return !!(m&&m.date>=ATTEND_OPTIN_FROM&&!(m.config&&m.config.attendSnap)); }
function autoPresent(m,pid){ const ev=attendanceEvidence(m,pid); return !!(ev.roles.length||ev.voted||ev.nominated.length); }
function isAbsent(m,pid){
  if(!attendOptIn(m))return absentList(m).includes(pid);
  if(absentList(m).includes(pid))return true;
  if(presentList(m).includes(pid))return false;
  return !autoPresent(m,pid);
}
function attendRoster(m){
  return state.members.filter(x=>!x.archived&&!x.external&&x.approved!==false&&(!x.joined||x.joined<=m.date));
}
function absentIds(m){ return attendOptIn(m)?attendRoster(m).filter(x=>isAbsent(m,x.id)).map(x=>x.id):absentList(m); }
const EDU_ROLE={id:'edu',name:'Educational Session Speaker'};
/* ---- extra people for a role in ONE meeting ----
   Oct 2026 joint meeting: two Sergeants at Arms and three presidents. Stored
   per meeting in config.extra {roleId:n}, so it adds real bookable slots
   ("Sergeant at Arms 2") — "Fill from bookings" keeps the names, unlike
   hand-typed agenda text. Speakers/evaluators keep their own − / ＋. */
function extraFor(m,rid){ return Math.max(0,Number((((m||{}).config||{}).extra||{})[rid])||0); }
/* ---- special roles for ONE meeting ----
   Nov 2026: the club opened Active Listener and Joke Master for a single
   meeting. A role added in Settings exists for every meeting; this one lives
   in that meeting's config.special [{id,name,pts}], so nothing has to be
   "closed" afterwards. It is a real bookable slot, carries its own points
   (0 allowed), counts as a role for the 6-meeting bonus, and shows in the
   agenda's Supporting Roles box. SPECIAL_ROLES (rebuilt in rebuild) lets
   roleNameById and the points find it from a slot key alone. */
/* ---- contest roles (v176, owner Dec 2026) ----
   A contest meeting with config.contest.roles swaps the normal role slots for
   these. Fixed ids, so a booking keeps its name after the meeting goes back to
   normal. `only` = the slot exists only while that contest is ticked. Points
   come from GAME_ROLES by name. Older contest meetings (no flag) keep the slots
   they were run with. */
const CONTEST_ROLES=[
  {id:'cchair',name:'Contest Chair',count:1},
  {id:'cjudge',name:'Chief Judge',count:1},
  {id:'judge',name:'Judge',count:3},
  {id:'ccount',name:'Ballot Counter',count:2},
  {id:'ctest',name:'Test Speaker',count:1,only:'Evaluation'}
];
function contestRolesOn(m){ const c=contestOf(m); return !!(c&&c.roles); }
/* normal roles a contest still needs */
function contestKeeps(r){ return r.standing||['saa','po','timer','tech','cam'].includes(gameRoleKey(r.name)); }
function rolesOf(m){
  if(!contestRolesOn(m))return state.settings.roles;
  const c=contestOf(m);
  return [...CONTEST_ROLES.filter(r=>!r.only||c.names.includes(r.only)),...state.settings.roles.filter(contestKeeps)];
}
/* slots a role has before any ＋: contests are timed by two people */
function roleBase(m,r){ const n=r.count||1; return contestRolesOn(m)&&gameRoleKey(r.name)==='timer'?Math.max(2,n):n; }
let SPECIAL_ROLES={};
function specialsOf(m){ const l=((m||{}).config||{}).special; return Array.isArray(l)?l:[]; }
function specialBtn(m){ return `<button class="btn ghost small" onclick="specialAdd('${m.id}')" title="A role for this meeting only, with its own points">＋ Special role</button>`; }
function specialCtl(m,s){
  const sp=SPECIAL_ROLES[ridOf(s.key)]; if(!sp)return '';
  return ` <span class="pill other" title="${sp.bonus?'Bonus on top of their best role — this meeting only':'Special role — this meeting only'}">${sp.bonus?'+':''}${fmtPts(Number(sp.pts)||0)} pts${sp.bonus?' on top':''}</span> <button class="btn ghost small" style="padding:0 6px" title="Remove this special role" onclick="specialDel('${m.id}','${sp.id}')">✕</button>`;
}
async function specialAdd(mid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const name=await appPrompt(`Name of the special role\n\nFor ${fmtDate(m.date)} only. For example: Active Listener.`);
  if(!name||!name.trim())return;
  /* a role the rules sheet knows starts at its points */
  const R=gameRules(), known=R.pts[gameRoleKey(name.trim())];
  const ans=await appPrompt(`Points for ${name.trim()}\n\nFor this role at this meeting. Use 0 for no points.`,known>0?known:2);
  if(ans==null)return;
  const pts=Math.max(0,Number(ans)||0);
  /* a contest placing (1st/2nd/3rd) is a bonus ON TOP of the person's best
     role, like a vote win — not a role that competes for "highest only" */
  const bonus=pts>0&&await appConfirm(`How should ${name.trim()} count?\n\n"On top" adds ${pts} to the person's best role that night, like a vote win (use it for contest placings). "Normal role" counts it as a role — only their highest role scores.`,'On top','Normal role');
  m.config={...(m.config||{}),special:[...specialsOf(m),{id:'x'+uid(),name:name.trim(),pts,...(bonus?{bonus:true}:{})}]};
  saveMeetingConfig(m);
  toast(name.trim()+' added to '+fmtDate(m.date));
}
async function specialDel(mid,rid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const sp=specialsOf(m).find(x=>x.id===rid); if(!sp)return;
  const key=rid+'|0', a=(m.assignments||{})[key], mem=a&&a.memberId&&memberById(a.memberId);
  if(!await appConfirm(`Remove ${sp.name} from this meeting?${mem?`\n\n${mem.name} is booked in it and loses this role and its points.`:''}`,'Remove'))return;
  if(a&&a.memberId)unbookLocal(mid,key);
  m.config={...(m.config||{}),special:specialsOf(m).filter(x=>x.id!==rid)};
  saveMeetingConfig(m);
}
function extraCtl(m,s){
  const rid=ridOf(s.key);
  if(rid==='spk'||rid==='eval'||rid==='edu')return '';
  const r=rolesOf(m).find(x=>x.id===rid); if(!r)return '';
  const base=roleBase(m,r), total=base+extraFor(m,rid), idx=Number(s.key.split('|')[1]);
  if(idx!==total-1)return '';   /* controls on the role's last slot only */
  return ` <button class="btn ghost small" style="padding:0 6px" title="Add one more ${esc(r.name)} for this meeting" onclick="roleExtra('${m.id}','${rid}',1)">＋</button>`
    +(idx>=base?` <button class="btn ghost small" style="padding:0 6px" title="Remove this extra ${esc(r.name)} slot" onclick="roleExtra('${m.id}','${rid}',-1)">−</button>`:'');
}
async function roleExtra(mid,rid,d){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const r=rolesOf(m).find(x=>x.id===rid); if(!r)return;
  const n=extraFor(m,rid)+d; if(n<0||n>5)return;
  if(d<0){
    const key=rid+'|'+(roleBase(m,r)+n);
    const a=(m.assignments||{})[key];
    if(a&&a.memberId){
      const mem=memberById(a.memberId);
      if(!await appConfirm(`Remove the extra ${r.name} slot?\n\n${mem?mem.name:'Someone'} is booked in it and will be released.`,'Remove'))return;
      unbookLocal(mid,key);
    }
    const bl=((m.config||{}).blockedSlots||[]).filter(k=>k!==key);
    m.config={...(m.config||{}),blockedSlots:bl};
  }else if(slotBlocked(m,rid+'|0')){
    /* a locked meeting stays locked: the new slot is reserved like its first */
    const key=rid+'|'+(roleBase(m,r)+n-1);
    m.config={...(m.config||{}),blockedSlots:[...new Set([...((m.config||{}).blockedSlots||[]),key])]};
  }
  m.config={...(m.config||{}),extra:{...((m.config||{}).extra||{}),[rid]:n}};
  saveMeetingConfig(m);
}
function slotListFor(m){
  const out=[];
  for(const r of rolesOf(m)){
    if(m&&(!ttOn(m)||showcaseOf(m))&&(r.id==='ttm'||r.id==='tte'))continue;
    const sc=showcaseOf(m);
    /* a showcase runs without these (owner, Dec 2026); one somebody already
       holds stays until it is released, so nobody loses a role silently */
    if(sc&&SHOWCASE_SKIP.includes(gameRoleKey(r.name))&&!Object.entries(m.assignments||{}).some(([k,a])=>k.split('|')[0]===r.id&&a&&a.memberId))continue;
    let count=roleBase(m,r);
    if(m&&(r.id==='spk'||r.id==='eval'))count=speakersFor(m);
    /* per-meeting extra people for a role (joint meeting: two SAAs, three
       presidents) — officers add them with ＋ on the meeting card */
    else if(m)count+=extraFor(m,r.id);
    /* a showcase has several evaluators for each speech: eval|0-3 belong to
       speech 1, eval|4-7 to speech 2 */
    if(sc&&r.id==='eval'){
      for(let i=0;i<sc.speeches*sc.evals;i++)out.push({key:'eval|'+i,role:r,label:`Speech ${Math.floor(i/sc.evals)+1} · Evaluator ${i%sc.evals+1}`});
      continue;
    }
    for(let i=0;i<count;i++)out.push({key:r.id+'|'+i,role:r,label:(count>1?r.name+' '+(i+1):r.name)});
  }
  /* a 🎓-flagged meeting carries a bookable slot for its guest/session
     speaker, so the name lives in bookings like every other role instead of
     as hand-typed agenda text that can be lost */
  if(m&&eduOn(m))out.push({key:'edu|0',role:EDU_ROLE,label:EDU_ROLE.name});
  if(m)for(const sp of specialsOf(m))out.push({key:sp.id+'|0',role:{id:sp.id,name:sp.name,count:1},label:sp.name});
  return out;
}
/* A removed role's bookings stay in the database, so past meetings still
   need its NAME — the history matrix, the review cards and the points
   (gameRoleKey matches by name; "(removed role)" scored 0, which is how
   Active Listener and Joke Master lost their points on 2026-10-10).
   roleDel records the name in settings.retiredRoles; the club's original
   set covers roles removed before that existed. */
function roleNameById(id){
  if(id==='edu')return EDU_ROLE.name;
  const cr=CONTEST_ROLES.find(r=>r.id===id); if(cr)return cr.name;
  const r=state.settings.roles.find(r=>r.id===id); if(r)return r.name;
  if(SPECIAL_ROLES[id])return SPECIAL_ROLES[id].name;
  const old=(state.settings.retiredRoles||{})[id]||(rtcRoleSet().find(x=>x.id===id)||{}).name;
  return old||'(removed role)';
}
function memberById(id){ return state.members.find(m=>m.id===id); }
const UNTRACKED_ROLES=['saa','po'];   // standing roles — booked and on agendas, but not counted as history
function meetingOutcomes(m){
  const out=[];
  for(const [key,a] of Object.entries(m.assignments||{})){
    if(!a||!a.memberId||!memberById(a.memberId))continue;
    const rid=key.split('|')[0];
    const baseRole=roleNameById(rid);
    const st=a.status||'done';
    out.push({memberId:a.memberId,rid,roleName:(st==='other'&&a.actualRole)?a.actualRole:baseRole,status:st});
  }
  return out;
}
function pastMeetings(){ const t=bookingDayStr(); return state.meetings.filter(m=>!m.cancelled&&m.date<t).sort((a,b)=>a.date<b.date?1:-1); }
/* Members only ever plan three meetings ahead — more is noise on a phone.
   Officers need a longer runway to shuffle speakers between meetings. */
const ADMIN_HORIZON=8;
/* members normally see 3 meetings ahead. Special case (owner, Nov 2026): 4
   ahead until the 5 Dec meeting is over (5, 12, 19, 26 Dec), so all three
   contest dates show early; from the 5 Dec 8 pm rollover it is 3 again
   (12/19/26, then 19/26/2 Jan after 12 Dec — the normal rolling window). */
const WIDE_HORIZON_UNTIL='2026-12-05';
function memberHorizon(){ return bookingDayStr()<=WIDE_HORIZON_UNTIL?4:3; }
function upcomingMeetings(n){
  const t=bookingDayStr();
  return state.meetings.filter(m=>!m.cancelled&&m.date>=t)
    .sort((a,b)=>a.date<b.date?-1:1).slice(0,n||memberHorizon());
}
/* the VPE can hide a meeting from members (config.hiddenFromMembers) — e.g.
   one whose format is not settled yet. Members then see the next
   memberHorizon() VISIBLE meetings, so a later one moves up into view. */
function hiddenFromMembers(m){ return !!(m&&m.config&&m.config.hiddenFromMembers); }
function memberMeetings(n){
  const t=bookingDayStr();
  return state.meetings.filter(m=>!m.cancelled&&m.date>=t&&!hiddenFromMembers(m))
    .sort((a,b)=>a.date<b.date?-1:1).slice(0,n||memberHorizon());
}
function toggleHidden(mid){
  if(!fullOnly())return;
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const cfg={...(m.config||{})};
  if(cfg.hiddenFromMembers)delete cfg.hiddenFromMembers; else cfg.hiddenFromMembers=true;
  m.config=cfg; saveMeetingConfig(m);
  toast(cfg.hiddenFromMembers?'Hidden from members — they cannot see or book this meeting':'Members can see this meeting again');
}
function roleHistory(){
  const h={},abs={};
  for(const m of pastMeetings()){
    const counted=new Set();
    /* the attendance register is the wider record — someone can miss a meeting
       without ever having been booked for a role */
    for(const pid of absentIds(m)){ abs[pid]=(abs[pid]||0)+1; counted.add(pid); }
    for(const o of meetingOutcomes(m)){
      if(UNTRACKED_ROLES.includes(o.rid))continue;
      if(o.status==='absent'){
        if(!counted.has(o.memberId)){ abs[o.memberId]=(abs[o.memberId]||0)+1; counted.add(o.memberId); }
        continue;
      }
      (h[o.memberId]=h[o.memberId]||{})[o.roleName]=(h[o.memberId][o.roleName]||0)+1;
    }
  }
  return {h,abs};
}
function speechesThisYear(){
  const yr=currentClubYear(),out={};
  for(const m of pastMeetings()){
    if(!inClubYear(m.date,yr))continue;
    for(const o of meetingOutcomes(m))
      if(o.status!=='absent'&&/^speaker/i.test(o.roleName))out[o.memberId]=(out[o.memberId]||0)+1;
  }
  return out;
}
/* A member may work several pathways at once (and finish some). Levels are
   tracked per path; awards carry the path they belong to. */
function memPaths(mem){ return mem.paths||[]; }
function pathLevel(mem,pe){
  const idx=memPaths(mem).indexOf(pe);
  let lv=pe.baseLevel||0;
  for(const a of (mem.awards||[])){
    /* awards recorded before multi-path support carry no path: count them on the first one */
    if(a.path?a.path!==pe.name:idx!==0)continue;
    const l=a.level==='DTM'?5:Number(a.level);
    if(l>lv)lv=l;
  }
  return lv;
}
function activePaths(mem){ return memPaths(mem).filter(p=>!p.done); }
/* "most junior speaks first": rank on the highest level they've reached on any
   active path, then on projects done within that path. No pathway at all = most
   junior of the lot, which is what a brand-new member is. */
function seniority(mem){
  if(!mem)return {level:99,projects:99};
  const ps=activePaths(mem);
  if(!ps.length)return {level:0,projects:0};
  let best=ps[0],lv=pathLevel(mem,ps[0]);
  for(const p of ps){ const l=pathLevel(mem,p); if(l>lv){lv=l;best=p;} }
  return {level:lv,projects:best.projectsDone||0};
}
function juniorFirst(a,b){
  const x=seniority(a),y=seniority(b);
  return x.level!==y.level?x.level-y.level:x.projects-y.projects;
}
/* ---- DTM title (Nov 2026) ----
   A member is a DTM when a "DTM" level completion is recorded for them
   (Members → Level completions → DTM) or their own name already says DTM
   (e.g. "Erum Rizvi, DTM"). The agenda and WhatsApp messages then call them
   "DTM <name>" instead of "TM <name>", and My Profile shows the badge.
   plainName() strips any TM/DTM the member typed into their own name, so
   the title is never doubled ("TM Erum Rizvi, DTM"). */
const DTM_RE=/(^|[\s,(])DTM\b/i;
function plainName(mem){
  return String((mem&&mem.name)||'').trim()
    .replace(/^(D?TM)\.?\s+/i,'').replace(/(?:,\s*|\s+)\(?D?TM\)?\.?$/i,'').trim();
}
function isDTM(mem){
  if(!mem)return false;
  if((mem.awards||[]).some(a=>String(a.level).toUpperCase()==='DTM'))return true;
  return DTM_RE.test(String(mem.name||''));
}
function tmTitle(mem){ return isDTM(mem)?'DTM':'TM'; }
function titledName(mem){ return tmTitle(mem)+' '+plainName(mem); }
function titledFirst(mem){ return tmTitle(mem)+' '+plainName(mem).split(/\s+/)[0]; }
function currentLevel(mem){   /* highest level reached across all paths */
  let lv=mem.baseLevel||0;
  for(const pe of memPaths(mem))lv=Math.max(lv,pathLevel(mem,pe));
  for(const a of (mem.awards||[])){ const l=a.level==='DTM'?5:Number(a.level); if(l>lv)lv=l; }
  return lv;
}
function dcpYear(yr){
  if(!state.dcp[yr])state.dcp[yr]={newMembers:0,officersR1:0,officersR2:0,dues:false,officerList:false,base:'',current:'',csp:false};
  return state.dcp[yr];
}
function eduCounts(yr){
  const c={1:0,2:0,3:0,45:0};
  for(const mem of state.members){
    if(mem.external)continue;
    for(const a of (mem.awards||[])){
      if(!a.date||!inClubYear(a.date,yr))continue;
      const l=a.level==='DTM'?5:Number(a.level);
      if(l===1)c[1]++;else if(l===2)c[2]++;else if(l===3)c[3]++;else if(l>=4)c[45]++;
    }
  }
  return c;
}
/* who is behind each education goal: the same awards eduCounts counts, in
   date order. Goals 2/3 and 5/6 share one pool — the first completions fill
   the first goal, later ones the "more" goal, exactly like the counts above. */
function eduAwards(yr){
  const c={1:[],2:[],3:[],45:[]};
  for(const mem of state.members){
    if(mem.external)continue;
    for(const a of (mem.awards||[])){
      if(!a.date||!inClubYear(a.date,yr))continue;
      const l=a.level==='DTM'?5:Number(a.level);
      const row={name:mem.name,level:a.level,path:a.path||'',date:a.date};
      if(l===1)c[1].push(row);else if(l===2)c[2].push(row);else if(l===3)c[3].push(row);else if(l>=4)c[45].push(row);
    }
  }
  for(const k in c)c[k].sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.name.localeCompare(b.name));
  return c;
}
function goalWho(n,yr){
  const e=eduAwards(yr);
  return {1:e[1],2:e[2].slice(0,2),3:e[2].slice(2),4:e[3],5:e[45].slice(0,1),6:e[45].slice(1)}[n]||null;
}
let dcpWhoOpen=new Set();
function dcpWhoToggle(n,open){ if(open)dcpWhoOpen.add(n); else dcpWhoOpen.delete(n); }
function dcpGoals(yr){
  const e=eduCounts(yr),d=dcpYear(yr);
  return [
    {n:1,t:'Four members complete Level 1',cur:e[1],tgt:4},
    {n:2,t:'Two members complete Level 2',cur:Math.min(e[2],2),tgt:2},
    {n:3,t:'Two more members complete Level 2',cur:Math.max(0,e[2]-2),tgt:2},
    {n:4,t:'Two members complete Level 3',cur:e[3],tgt:2},
    {n:5,t:'One member completes Level 4, 5 or DTM',cur:Math.min(e[45],1),tgt:1},
    {n:6,t:'One more member completes Level 4, 5 or DTM',cur:Math.max(0,e[45]-1),tgt:1},
    {n:7,t:'Four new members',cur:Math.min(d.newMembers,4),tgt:4},
    {n:8,t:'Four more new members',cur:Math.max(0,d.newMembers-4),tgt:4},
    {n:9,t:'Four officers trained in both rounds',cur:Math.min(d.officersR1,d.officersR2),tgt:4},
    {n:10,t:'Dues on time + officer list submitted',cur:(d.dues?1:0)+(d.officerList?1:0),tgt:2}
  ].map(g=>({...g,met:g.cur>=g.tgt}));
}
/* Each ACTIVE path is its own candidacy — someone on their second path can
   earn Level 1 again (which counts for the DCP) while finishing Level 4 on
   the first, so a member can legitimately appear under two goals. */
function candidatesByGoal(){
  const sp=speechesThisYear();
  const pool=state.members.filter(m=>!m.external&&!m.archived);
  const buckets={1:[],2:[],3:[],45:[]};
  for(const m of pool){
    for(const pe of activePaths(m)){
      const cl=pathLevel(m,pe);
      const info={m,pe,cl,score:(pe.projectsDone||0)*2+(sp[m.id]||0),speeches:sp[m.id]||0};
      if(cl===0)buckets[1].push(info);
      else if(cl===1)buckets[2].push(info);
      else if(cl===2)buckets[3].push(info);
      else if(cl>=3&&cl<5)buckets[45].push(info);
    }
  }
  for(const k in buckets)buckets[k].sort((a,b)=>b.score-a.score);
  return buckets;
}

/* ---------- meetings auto-generation (admin writes; all read) ---------- */
async function ensureMeetings(){
  if(!isAdmin)return;
  /* Walk the club's regular meeting days from now and make sure the next
     ADMIN_HORIZON exist. It used to append only AFTER the last future
     meeting — fine until meetings far ahead exist (the DCP plan pre-books
     into April), after which every week in between would never be made.
     A week that already has a meeting within 3 days (moved to another
     day) counts as covered, so no duplicate gets created beside it. */
  const t=bookingDayStr();
  const step=state.settings.cadence==='biweekly'?14:7;
  const d=parseD(t);
  d.setDate(d.getDate()+(state.settings.meetingDay-d.getDay()+7)%7);
  if(step===14){   /* keep the fortnight in step with the meetings already held */
    const anchor=S.meetings.map(m=>m.date).filter(x=>x<t).sort().pop();
    if(anchor&&Math.round((d-parseD(anchor))/864e5)%14)d.setDate(d.getDate()+7);
  }
  const near=ds=>S.meetings.find(m=>Math.abs((parseD(m.date)-parseD(ds))/864e5)<=3);
  let have=0,guard=0;
  while(have<ADMIN_HORIZON&&guard++<60){
    const ds=dstr(d), ex=near(ds);
    if(ex){ if(!ex.cancelled)have++; }
    else{
      try{ const row=await api.insertMeeting({date:ds}); addOnce(S.meetings,row); have++; }
      catch(e){ console.error(e); break; }
    }
    d.setDate(d.getDate()+step);
  }
  rebuild();
}

/* ============================================================
   RENDERING
   ============================================================ */
let tab='schedule';
let viewAsMember=false;
/* "am I acting as an admin right now?" — false while previewing as a member */
function actingAdmin(){ return isAdmin&&!viewAsMember; }
/* The view an officer picks stays on that device until they change it (owner,
   Dec 2026). settings.memberFirst {profileId:true}, set by the full admin on
   the member card, opens the app in member view for someone who finds the
   officer screens hard: for them "back to officer" lasts for that day only,
   so a phone that reloads mid-meeting does not throw them out of it. */
const viewKey=()=>'viewPick:'+(me?me.profileId:'');
function memberFirst(id){ return !!(((state&&state.settings)||{}).memberFirst||{})[id]; }
/* saved as "view:date": member | asofficer (a full admin's preview) | officer
   (their normal screens). viewPicks covers a phone that blocks storage. */
const viewPicks={};
function saveView(){
  const v=(viewAsMember?'member':viewAsOfficer?'asofficer':'officer')+':'+todayStr();
  viewPicks[viewKey()]=v; try{ localStorage.setItem(viewKey(),v); }catch(e){}
}
/* Runs on every entry, not only the first, so a second start cannot drop it. */
function applySavedView(){
  let pick=viewPicks[viewKey()]||''; if(!pick)try{ pick=localStorage.getItem(viewKey())||''; }catch(e){}
  let [v,day]=pick.split(':');
  if(isAdmin&&me&&memberFirst(me.profileId)&&day!==todayStr())v='member';
  viewAsMember=isAdmin&&v==='member';
  viewAsOfficer=realFull&&v==='asofficer';
  isFull=realFull&&!viewAsOfficer;
}
function toggleMemberView(){
  viewAsOfficer=false; isFull=realFull;
  viewAsMember=!viewAsMember; saveView();
  setTab(viewAsMember?'book':'schedule');
}
function setMemberFirst(id,on){
  if(!fullOnly())return;
  const mem=memberById(id); if(!mem)return;
  state.settings.memberFirst={...(state.settings.memberFirst||{}),[id]:on?true:null}; S.settings=state.settings;
  saveSettingsFields(['memberFirst'],{memberFirst:[id]},ok=>{
    if(ok){ toast(on?`${mem.name}'s app now opens in member view`:`${mem.name}'s app opens as normal again`); return; }
    state.settings.memberFirst={...(state.settings.memberFirst||{}),[id]:on?null:true}; S.settings=state.settings; render();
    toast('Not saved. Check your internet and try again.');
  });
  render();
}
function tabsFor(){
  if(isAdmin&&!viewAsMember)
    return [['schedule','Roles & Meetings'],...(isFull?[['agenda','Agenda']]:[]),['voting','Voting'],['members','Members'],['points','🏆 Points'],...(isFull?[['dcp','DCP Goals']]:[]),...pathTab(),['me','My Profile'],...(isFull?[['settings','Settings'],['practice','🧪 Practice']]:[])];   /* officers: fewer tabs, on purpose (owner, Dec 2026) */
  const t=[['book','Book a Role'],['points','🏆 Points'],['me','My Profile']];
  t.splice(1,0,...pathTab());
  if(state&&vcMeetings().length){ t.push(['voting','Vote Counter']); t.push(['practice','🧪 Practice']); }
  return t;
}
/* A live update (someone votes, a candidate is added) rebuilds the whole tab,
   which throws away the sideways scroll on the vote table. Carry it over. */
function grabScroll(){
  const m={};
  document.querySelectorAll('#main .tblwrap[data-scroll]').forEach(el=>{
    if(el.scrollLeft)m[el.dataset.scroll]=el.scrollLeft;
  });
  return m;
}
function putScroll(m){
  document.querySelectorAll('#main .tblwrap[data-scroll]').forEach(el=>{
    const v=m[el.dataset.scroll]; if(v)el.scrollLeft=v;
  });
}
/* Rebuilding #main while a native <select> picker is open snaps it shut, so a
   vote landing mid-scroll would close the Vote Counter's candidate list under
   the officer's thumb. Hold the redraw until they're done with it. */
let liveTimer=null;
function pickerOpen(){
  const ae=document.activeElement;
  return !!(ae&&ae.tagName==='SELECT'&&ae.closest('#main'));
}
/* A background redraw also waits while someone is typing, or has a finger on
   the page: replacing a button between press and release swallows the tap. */
let touchFrom=0, touchTo=0;
document.addEventListener('pointerdown',()=>{ touchFrom=Date.now(); touchTo=0; },true);
for(const ev of ['pointerup','pointercancel'])document.addEventListener(ev,()=>{ touchFrom=0; touchTo=Date.now(); },true);
function isDraft(el){
  if(el.tagName==='TEXTAREA')return el.value!==el.defaultValue;
  if(el.type==='checkbox')return el.checked!==el.defaultChecked;
  return el.tagName==='INPUT'&&!/^(radio|button|submit|file)$/.test(el.type)&&el.value!==el.defaultValue;
}
function holdRedraw(){
  const ae=document.activeElement, now=Date.now();
  return pickerOpen()||!!(ae&&ae.closest('#main')&&(ae.isContentEditable||(ae.type!=='checkbox'&&isDraft(ae))))
    ||(touchFrom&&now-touchFrom<8000)||now-touchTo<350;
}
/* Polled rather than hung off blur/focusout: dismissing a native picker without
   choosing doesn't reliably fire either one, and a redraw that never arrives is
   worse than one that arrives a moment late. */
function renderLive(){
  if(!holdRedraw()){ redrawKeepingDrafts(); return; }
  clearInterval(liveTimer);
  liveTimer=setInterval(()=>{ if(!holdRedraw())redrawKeepingDrafts(); },300);
}
/* half-written text and ticked boxes come back after a background redraw */
function redrawKeepingDrafts(){
  const was=[...document.querySelectorAll('#main input[id],#main textarea[id]')].filter(isDraft)
    .map(el=>({id:el.id,box:el.type==='checkbox',v:el.type==='checkbox'?el.checked:el.value,d:el.type==='checkbox'?el.defaultChecked:el.defaultValue}));
  render();
  for(const w of was){
    const el=document.getElementById(w.id); if(!el||!el.closest('#main'))continue;
    if(w.box){ if(el.checked===w.d)el.checked=w.v; } else if(el.value===w.d)el.value=w.v;
  }
}
/* role buttons whose answer is still on its way: "'meeting','slot'" -> label */
const pendingTaps=new Map();
function markPendingTaps(main){
  if(!pendingTaps.size)return;
  for(const b of main.querySelectorAll('button[onclick^="myBook("],button[onclick^="myUnbook("]'))
    for(const [id,label] of pendingTaps)if(b.getAttribute('onclick').includes('('+id)){ b.disabled=true; b.textContent=label; }
}
/* Officers can look at the saved copy but not change things from it: their
   saves write whole records, so an old copy could undo a newer change. */
function waitingForFresh(){ return !!me&&actingAdmin()&&!coreFresh; }
document.addEventListener('click',e=>{
  const m=document.getElementById('main'); if(!m||!m.inert)return;
  const r=m.getBoundingClientRect();
  if(e.clientY>r.top&&e.clientY<r.bottom)toast('One moment — getting the latest club data. Then tap again.');
},true);
function render(){
  clearInterval(liveTimer);
  const keepScroll=grabScroll();
  document.getElementById('hClub').textContent=state.settings.clubName||'Toastmasters Club';
  document.getElementById('uName').textContent=(me?me.name:'')+(isAdmin?(viewAsMember?' (member view)':viewAsOfficer?' (officer view)':(isFull?' (admin)':' (officer)')):'');
  const va=document.getElementById('viewAs');
  if(va){ va.style.display=isAdmin&&!viewAsOfficer?'':'none'; va.textContent=viewAsMember?(realFull?'← Admin':'← Officer'):'👁 Member'; va.title=viewAsMember?'Back to your normal screens':'See the app as a member does'; }
  /* full admins can preview exactly what an officer sees; their own writes
     still go out as a full admin (the server neither blocks nor logs them) */
  let vo=document.getElementById('viewOff');
  if(!vo&&va){ vo=document.createElement('button'); vo.id='viewOff'; va.after(vo); vo.addEventListener('click',toggleOfficerView); }
  if(vo){ vo.style.display=realFull&&!viewAsMember?'':'none'; vo.textContent=viewAsOfficer?'← Admin':'👁 Officer'; vo.title=viewAsOfficer?'Back to your normal screens':'See the app as an officer does'; }
  const TABS=tabsFor();
  if(!TABS.some(([id])=>id===tab))tab=TABS[0][0];
  document.getElementById('tabs').innerHTML=TABS.map(([id,label])=>
    (id==='practice'?'<span class="tabbreak"></span>':'')+
    `<button class="${tab===id?'on':''}${id==='practice'?' practice':''}" onclick="setTab('${id}')">${label}</button>`).join('');
  const main=document.getElementById('main');
  main.inert=waitingForFresh();
  if(tab==='schedule')main.innerHTML=noticesHtml()+winnersBoardHtml()+myContestsHtml()+annManagerHtml()+viewSchedule();
  else if(tab==='agenda'){
    /* the saved agendas are the LAST data to arrive (heaviest, and never in
       the instant-open snapshot). Mounting before they land regenerated the
       sheet from defaults — meeting number fell back to 351 and one edit
       saved that empty sheet over the club's real one. Hold the tab instead. */
    if(!agendasLoaded){ main.innerHTML='<div class="empty">📄 Loading the saved agendas…</div>'; return; }
    /* the agenda's built-in badge and banner images (assets.js, ~170 KB) are
       fetched only here — members never open the agenda, and they used to
       download it again after every update */
    if(!window.AG_BADGE){ main.innerHTML='<div class="empty">📄 Loading the agenda…</div>'; loadAgImages().then(()=>{ if(tab==='agenda')render(); }); return; }
    AgendaApp.mount(main); return;
  }
  else if(tab==='voting')main.innerHTML=viewVoting();
  else if(tab==='members')main.innerHTML=viewMembers();
  else if(tab==='dcp')main.innerHTML=viewDCP();
  else if(tab==='settings')main.innerHTML=viewSettings();
  else if(tab==='book')main.innerHTML=openVoteCardsHtml()+congratsHtml()+noticesHtml()+winnersBoardHtml()+forecastMini()+viewBook()+practiceToolHtml();   /* an open ballot comes first — nothing to scroll past */
  else if(tab==='me')main.innerHTML=congratsHtml()+noticesHtml()+viewMe()+practiceToolHtml();
  else if(tab==='practice')main.innerHTML=viewPractice();
  else if(tab==='points')main.innerHTML=viewPoints();
  else if(tab==='path')main.innerHTML=pathUI?pathUI.view():'<div class="empty">🌱 Loading…</div>';
  putScroll(keepScroll); markPendingTaps(main);
}
function setTab(t){ tab=t; try{localStorage.setItem('lastTab',t);}catch(e){} render(); window.scrollTo(0,0); if(t==='settings'||t==='agenda')refreshSettings(); if(t==='path')pathCheck().then(()=>{ if(tab==='path'&&pathUI)pathUI.greet(); }); }
/* Settings is saved as ONE whole row, so a save from a stale tab silently
   undoes every settings change made elsewhere since that tab last loaded —
   that is how the Camera Master role vanished club-wide. Opening the Settings
   tab therefore always fetches the server's copy first, and any edit marks
   this device dirty so a slower fetch (or live update) can't clobber it. */
let settingsDirty=false;
async function refreshSettings(){
  settingsDirty=false;
  const gen=settingsWriteGen;
  try{
    const row=await api.loadSettings();
    /* a save that started or landed while this fetch was in flight makes the
       fetched row OLDER than local state — applying it wiped a just-saved
       roles change once. Discard and let the save's own echo win. */
    if(gen!==settingsWriteGen)return;
    if(row&&row.data&&row.data.roles&&!settingsDirty
       &&JSON.stringify(row.data)!==JSON.stringify(S.settings)){
      S.settings=row.data; rebuild();
      /* the agenda header lives in settings, so the sheet gets the fresh copy
         too — unless the officer is already typing in it */
      const editing=document.activeElement&&document.activeElement.isContentEditable;
      if((tab==='settings'||tab==='agenda')&&!editing)render();
    }
  }catch(e){ authLog('settings-refresh-failed',{err:String(e&&e.message||e)}); }
}

/* ================= NOTICES: birthdays + announcements ================= */
const BDAY_NOTICE_DAYS=7;
const CAKE_RULE_FROM='2026-09';   /* the club switched to one cake a month in Oct 2026; September was included so its birthdays get a cake too */
function cakeDone(ym){
  const name=parseD(ym+'-01').toLocaleDateString(undefined,{month:'long'});
  if(!confirm('Mark the '+name+' birthday cake as done? The reminder disappears for all officers.'))return;
  state.settings.cakeDone={...(state.settings.cakeDone||{}),[ym]:{by:me&&me.name,at:new Date().toISOString()}};
  S.settings=state.settings;
  saveSettingsFields(['cakeDone'],{cakeDone:[ym]});
  render(); toast('🍰 '+name+' cake marked done');
}
function fmtMD(v){ return v?`${MD_MONTHS[Number(v.slice(0,2))-1]} ${Number(v.slice(3))}`:'not set'; }
function fmtWhen(ts){
  try{
    const d=new Date(ts),mins=Math.round((Date.now()-d)/60000);
    if(mins<60)return mins<=1?'just now':mins+' min ago';
    if(mins<1440)return Math.round(mins/60)+'h ago';
    return d.toLocaleDateString(undefined,{day:'numeric',month:'short'});
  }catch(e){ return ''; }
}
function bcSeen(id){
  const r=S.birthdayChanges.find(b=>b.id===id); if(r)r.seen=true;
  sync(api.markBcSeen(id));
  render();
}
function noticesHtml(){
  let html='';
  /* birthday edits by members — admins are told, so nobody can quietly
     move their date to line up with the next meeting's cake */
  if(isAdmin&&!viewAsMember){
    for(const c of S.birthdayChanges.filter(c=>!c.seen&&!c.by_admin).sort((a,b)=>a.changed_at<b.changed_at?1:-1)){
      const mem=memberById(c.profile_id);
      html+=`<div class="banner" style="border-color:var(--maroon)">
        <strong>🎂 Birthday changed:</strong> ${esc(mem?mem.name:'A member')} set their birthday
        from <b>${fmtMD(c.old_value)}</b> to <b>${fmtMD(c.new_value)}</b>
        <span class="muted small">· ${fmtWhen(c.changed_at)}</span>
        <button class="btn ghost small" style="float:right" onclick="bcSeen('${c.id}')">✓ noted</button>
      </div>`;
    }
  }
  /* announcements — admin-posted, shown to everyone until removed */
  for(const a of [...S.announcements].sort((x,y)=>x.created_at<y.created_at?1:-1))
    html+=`<div class="banner" style="background:var(--gold-soft);border-color:var(--gold)">
      <strong>📣</strong> ${esc(a.text)}
      ${isAdmin&&!viewAsMember?` <button class="btn ghost small" style="float:right" onclick="annDel('${a.id}')">✕ remove</button>`:''}
    </div>`;
  /* birthdays today */
  const todayMD=todayStr().slice(5);
  const bd=state.members.filter(x=>!x.archived&&x.birthday);
  for(const x of bd.filter(x=>x.birthday===todayMD)){
    if(x.id===me.profileId)
      html+=`<div class="banner" style="background:var(--gold-soft);border-color:var(--gold)"><strong>🎂 Happy Birthday, ${esc(x.name)}!</strong> The whole club wishes you a fantastic year ahead. 🥳</div>`;
    else
      html+=`<div class="banner"><strong>🎂 It's ${esc(x.name)}'s birthday today!</strong> Send them your wishes. 🥳</div>`;
  }
  /* MONTHLY CAKE (the club's rule since Oct 2026): one cake at the end of each
     month for everyone born that month. The banner lists the month's
     birthdays and STAYS — an officer removes it with "✓ Cake done" once the
     cake is sorted (settings.cakeDone {'YYYY-MM': {by, at}}). A month left
     unticked keeps showing after it ends, so a missed cake is never silently
     forgotten; months before the rule started are ignored. */
  if(isAdmin&&!viewAsMember){
    const t=todayStr();
    const done=(state.settings&&state.settings.cakeDone)||{};
    const cur=t.slice(0,7);
    const months=[];
    for(let i=2;i>=0;i--){
      const d=parseD(cur+'-01'); d.setMonth(d.getMonth()-i);
      const ym=dstr(d).slice(0,7);
      if(ym>=CAKE_RULE_FROM&&!done[ym])months.push(ym);
    }
    for(const ym of months){
      const mm=ym.slice(5,7);
      const born=bd.filter(x=>x.birthday.slice(0,2)===mm).sort((a,b)=>a.birthday<b.birthday?-1:1);
      if(!born.length)continue;
      const last=state.meetings.filter(m=>!m.cancelled&&m.date.slice(0,7)===ym).sort((a,b)=>a.date<b.date?1:-1)[0];
      const monthName=parseD(ym+'-01').toLocaleDateString(undefined,{month:'long'});
      const overdue=ym<cur;
      html+=`<div class="banner" style="background:var(--surface);border-color:var(--gold)"><strong>🍰 ${esc(monthName)} birthday cake${overdue?' — still to do':''}:</strong>
        ${born.map(x=>`<b>${esc(x.name)}</b> (${MD_MONTHS[Number(x.birthday.slice(0,2))-1]} ${Number(x.birthday.slice(3))})`).join(', ')}
        ${last?`— cake at the last meeting of the month, ${fmtDate(last.date)}.`:''}
        <button class="btn small" style="margin-left:8px" onclick="cakeDone('${ym}')">✓ Cake done</button></div>`;
    }
    /* every birthday in the next 7 days, counted from the birthday itself —
       not tied to meeting dates, so none is announced late */
    const today=parseD(t), soon=[];
    for(const x of bd){
      if(x.birthday===todayMD)continue;   /* today has its own banner */
      for(const y of [today.getFullYear(),today.getFullYear()+1]){
        const d=parseD(y+'-'+x.birthday), n=Math.round((d-today)/86400000);
        if(n>0&&n<=BDAY_NOTICE_DAYS){ soon.push({x,n}); break; }
      }
    }
    if(soon.length){
      soon.sort((a,b)=>a.n-b.n);
      html+=`<div class="banner"><strong>🎂 Birthdays this coming week:</strong>
        ${soon.map(({x,n})=>`<b>${esc(x.name)}</b> (${MD_MONTHS[Number(x.birthday.slice(0,2))-1]} ${Number(x.birthday.slice(3))} — ${n===1?'tomorrow':'in '+n+' days'})`).join(', ')}</div>`;
    }
  }
  return html;
}
function annManagerHtml(){
  return `<div class="card sub no-print">
    <div class="row">
      <input type="text" id="annText" class="grow" placeholder="📣 Post an announcement to all members (e.g. TM Ali became Area Director! 🎊)" style="min-width:260px">
      <button class="btn small" onclick="annAdd()">Post</button>
    </div>
    <p class="small muted" style="margin:6px 0 0">Announcements banner at the top of every member's app until you remove them (✕ on the banner).</p>
  </div>`;
}
async function annAdd(){
  const inp=document.getElementById('annText'); const text=inp.value.trim();
  if(!text){toast('Write the announcement first');return;}
  try{
    const row=await api.addAnnouncement(text); addOnce(S.announcements,row); render(); toast('Posted 📣');
    api.notifyPush('announcement',{text});   /* best-effort ping, never awaited */
  }
  catch(e){ toast('Could not post: '+(e.message||e)); }
}
function annDel(id){
  S.announcements=S.announcements.filter(a=>a.id!==id);
  sync(api.delAnnouncement(id));
  render();
}

/* ================= VOTING (Vote Counter tool + winners) ================= */
function isVCFor(m){ return ((m.assignments||{})['vc|0']||{}).memberId===me.profileId; }
function vcMeetings(){
  const lo=new Date(); lo.setDate(lo.getDate()-2);
  const hi=new Date(); hi.setDate(hi.getDate()+14);
  const loS=dstr(lo),hiS=dstr(hi);
  /* actingAdmin(), not isAdmin — while previewing as a member the tab must
     appear only if you actually hold the Vote Counter role */
  return state.meetings.filter(m=>!m.cancelled&&m.date>=loS&&m.date<=hiS&&(actingAdmin()||isVCFor(m)));
}
function pollsFor(mid){ return S.polls.filter(p=>p.meeting_id===mid); }
/* app votes exclude members currently marked as paper voters — their stored
   vote is set aside, and counts again if they're unmarked */
function appVotes(p){
  const t={}; for(const c of (p.candidates||[]))t[c.key]=0;
  const paper=new Set(p.paper_voters||[]);
  for(const v of S.votes)if(v.poll_id===p.id&&!paper.has(v.voter)&&t[v.candidate_key]!=null)t[v.candidate_key]++;
  return t;
}
function pollTally(p){
  const app=appVotes(p); const t={};
  for(const c of (p.candidates||[]))t[c.key]=Number((p.adjust||{})[c.key]||0)+app[c.key];
  return t;
}
function myVoteKey(p){ const v=S.votes.find(v=>v.poll_id===p.id&&v.voter===me.profileId); return v?v.candidate_key:null; }
function winnerName(p){ const c=(p.candidates||[]).find(c=>c.key===p.winner_key); return c?c.name:'—'; }
/* Winners stay hidden from members until the Vote Counter presses 📣 Announce
   winners — or automatically from 8:00 pm on the meeting day (WINNERS_AUTO_HOUR,
   device time; dateRollCheck redraws at 8 pm). Officers always see them.
   Stored as polls.announced (migrations/2026-11-24-announce-winners.sql); while
   that column is missing every winner shows at once, as before. NOTE: this
   hides the winner on screen only — polls rows (winner_key) stay readable. */
const WINNERS_AUTO_HOUR=20;
function annColumn(){ return S.polls.length>0&&S.polls.every(p=>'announced' in p); }
function winnersAnnounced(mid){ return S.polls.some(p=>p.meeting_id===mid&&p.announced); }
function winnersAutoOut(m){
  if(!m)return true;
  const now=new Date(), at=parseD(m.date); at.setHours(WINNERS_AUTO_HOUR,0,0,0);
  return now>=at;
}
function winnersShown(mid){
  if(actingAdmin()||!annColumn())return true;
  return winnersAnnounced(mid)||winnersAutoOut(state.meetings.find(m=>m.id===mid));
}
function latestWinners(){
  const byM={};
  for(const p of S.polls)if(p.status==='closed'&&p.winner_key&&winnersShown(p.meeting_id))(byM[p.meeting_id]=byM[p.meeting_id]||[]).push(p);
  const withPolls=state.meetings.filter(m=>byM[m.id]&&!m.cancelled);
  /* most recent past/today meeting with winners; else (votes closed early /
     testing ahead of the date) the nearest upcoming one that has winners */
  const past=withPolls.filter(m=>m.date<=todayStr()).sort((a,b)=>a.date<b.date?1:-1);
  if(past.length)return {meeting:past[0],polls:byM[past[0].id]};
  const fut=withPolls.filter(m=>m.date>todayStr()).sort((a,b)=>a.date<b.date?-1:1);
  return fut.length?{meeting:fut[0],polls:byM[fut[0].id]}:null;
}
/* contest placings are the "on top" special roles, named like "Table Topics –
   1st place" (owner, Dec 2026) → [{contest, places:[{n,name}]}] */
function contestPlacings(m){
  const by={};
  for(const sp of specialsOf(m)){
    const a=(m.assignments||{})[sp.id+'|0'], mem=a&&a.memberId&&a.status!=='absent'&&memberById(a.memberId);
    const hit=/\b(1st|2nd|3rd|first|second|third)\b/i.exec(sp.name||''); if(!sp.bonus||!mem||!hit)continue;
    const n={1:1,2:2,3:3,f:1,s:2,t:3}[hit[1][0].toLowerCase()];
    const short=sp.name.replace(hit[0],' ').replace(/\b(place|position|contest|winner)\b/gi,' ').replace(/[–—:()-]/g,' ').replace(/\s+/g,' ').trim();
    /* "Humorous" → the meeting's own name for it, "Humorous Speech" */
    const full=((((m.config||{}).contest||{}).names)||[]).find(x=>short&&x.toLowerCase().startsWith(short.toLowerCase()))||short;
    const title=full?full+' Contest':'Contest';
    (by[title]=by[title]||[]).push({n,name:mem.name});
  }
  return Object.entries(by).map(([contest,places])=>({contest,places:places.sort((a,b)=>a.n-b.n)}));
}
/* the newest past contest whose placings may be shown (same 8 pm rule as votes) */
function latestContest(){
  const m=state.meetings.filter(m=>!m.cancelled&&m.date<=todayStr()&&(actingAdmin()||winnersAutoOut(m))&&contestPlacings(m).length)
    .sort((a,b)=>a.date<b.date?1:-1)[0];
  return m?{meeting:m,list:contestPlacings(m)}:null;
}
function winnersBoardHtml(){
  let lw=latestWinners(); const ct=latestContest();
  /* whichever is newer; both when they are the same meeting */
  if(ct&&(!lw||lw.meeting.date<=ct.meeting.date||lw.meeting.date>todayStr())){
    const votes=lw&&lw.meeting.id===ct.meeting.id?lw.polls:[];
    return `<div class="card" style="border-color:var(--gold)">
      <h3 style="margin:0 0 6px">🏆 Contest results — ${fmtDate(ct.meeting.date)}</h3>
      ${ct.list.map(c=>`<div style="margin-top:8px"><div class="small muted">${esc(c.contest)}</div>
        ${c.places.map(p=>`<span class="chip gold">${['🥇 1st','🥈 2nd','🥉 3rd'][p.n-1]}: <b>${esc(p.name)}</b></span>`).join(' ')}</div>`).join('')}
      ${votes.length?`<div style="margin-top:8px">${votes.map(p=>`<span class="chip gold">${esc(p.category)}: <b>${esc(winnerName(p))}</b></span>`).join(' ')}</div>`:''}
    </div>`;
  }
  if(!lw)return '';
  return `<div class="card" style="border-color:var(--gold)">
    <h3 style="margin:0 0 6px">🏆 Winners — ${fmtDate(lw.meeting.date)}</h3>
    ${lw.polls.map(p=>`<span class="chip gold">${esc(p.category)}: <b>${esc(winnerName(p))}</b></span>`).join(' ')}
  </div>`;
}
function congratsHtml(){
  const today=parseD(todayStr()); let html='';
  for(const p of S.polls){
    if(p.status!=='closed'||!p.winner_key||!winnersShown(p.meeting_id))continue;
    const c=(p.candidates||[]).find(c=>c.key===p.winner_key);
    if(!c||c.profileId!==me.profileId)continue;
    const m=state.meetings.find(m=>m.id===p.meeting_id); if(!m)continue;
    const days=(today-parseD(m.date))/86400000;
    if(days>=-7&&days<=5)   /* also covers votes closed before the meeting date */
      html+=`<div class="banner" style="background:var(--gold-soft);border-color:var(--gold)">
        <strong>🎉 Congratulations!</strong> You were <b>${esc(p.category)}</b> at the ${fmtDate(m.date)} meeting. Keep it up! 👏
      </div>`;
  }
  return html;
}
const STANDARD_CATS=['Best Table Topics','Best Speaker','Best Evaluator','Best Facilitator','Best of Big 3'];
let vcSelMeeting=null, tieState={};
/* VC may open voting only on the meeting day, from 5:00 AM (admins any time) */
/* sandbox only: lets the recorder show the meeting-day gate, then step past it */
let demoVoteBypass=false;
function demoOpenVoting(){ demoVoteBypass=true; toast('🧪 Sandbox: voting gate bypassed'); render(); }
function canOpenVoting(m){
  if(DEMO&&demoVoteBypass)return true;
  if(actingAdmin())return true;
  return m.date===todayStr()&&new Date().getHours()>=5;
}
function prefillCandidates(m,cat,lookup=memberById){
  const list=[];
  const add=pid=>{ const mem=lookup(pid); if(mem&&!list.some(c=>c.key===pid))list.push({key:pid,name:mem.name,profileId:pid}); };
  const addSlots=re=>{ for(const [k,a] of Object.entries(m.assignments))if(re.test(k)&&a.memberId)add(a.memberId); };
  if(/big ?3/i.test(cat)) addSlots(/^(tmod|ttm|ge)\|/);
  else if(/facilitator/i.test(cat)){
    addSlots(/^(timer|vc|gram|al|ah|jm)\|/);
    /* roles added later in Settings (e.g. Camera Master) have uid slot keys —
       any booked role outside the core set counts as a facilitator candidate */
    const CORE=['saa','po','tmod','ttm','ge','tte','spk','eval','timer','vc','gram','al','ah','jm','edu'];
    for(const [k,a] of Object.entries(m.assignments))
      if(a&&a.memberId&&!CORE.includes(k.split('|')[0]))add(a.memberId);
  }
  else{
    if(/speaker/i.test(cat)&&!/table/i.test(cat)) addSlots(/^spk\|/);
    if(/evaluator/i.test(cat)) addSlots(/^(eval|tte)\|/);
  }
  return list;
}
function viewVoting(){
  const ms=vcMeetings();
  if(!ms.length)return `<h2>Voting</h2><div class="empty">No meeting in range where you're the Vote Counter.</div>`;
  if(!vcSelMeeting||!ms.some(m=>m.id===vcSelMeeting))vcSelMeeting=(ms.find(m=>m.date===todayStr())||ms[0]).id;
  const m=ms.find(x=>x.id===vcSelMeeting);
  const polls=pollsFor(m.id);
  let html=`<h2>🗳 Vote Counter</h2>
  <div class="row" style="margin-bottom:10px">
    <label class="small muted">Meeting</label>
    <select style="width:auto" onchange="vcPick(this.value)">
      ${ms.map(x=>`<option value="${x.id}" ${x.id===vcSelMeeting?'selected':''}>${fmtDate(x.date)}</option>`).join('')}
    </select>
  </div>
  <p class="small muted">Open a category, members vote from their phones, and the count is live. “Paper” adds the manual votes from the room — the app and paper ballots combine. Closing picks the winner (you break any tie). Members see the winners only when you press <b>📣 Announce winners</b> — or automatically at 8:00 pm.</p>`;
  /* officers only ever saw the tally, never a ballot — their own vote lives on
     the member Book tab, which admins do not have */
  html+=openVoteCardsHtml();
  html+=announceCardHtml(polls,winnersAnnounced(m.id),annColumn(),`announceWinners('${m.id}')`);
  for(const p of polls)html+=vcPollCard(p);
  const open=new Set(polls.map(p=>p.category));
  const starters=STANDARD_CATS.filter(c=>!open.has(c));
  if(canOpenVoting(m)){
    html+=`<div class="card sub"><div class="row">
      ${starters.map(c=>`<button class="btn small" onclick="startPoll('${m.id}','${esc(c)}')">＋ ${esc(c)} vote</button>`).join('')}
      <input type="text" id="customCat" placeholder="Custom category" style="max-width:180px">
      <button class="btn ghost small" onclick="startPoll('${m.id}',document.getElementById('customCat').value.trim())">＋ Start</button>
    </div>${isAdmin&&!viewAsMember&&m.date!==todayStr()?'<p class="small muted" style="margin:6px 0 0">Admins can open voting any time; the Vote Counter can only open it on the meeting day, from 5:00 am.</p>':''}</div>`;
  }else{
    html+=`<div class="card sub"><span class="muted">🕔 Voting can be opened on the meeting day (${fmtDate(m.date)}), starting 5:00 am. Come back then!</span>${DEMO?`
      <div class="row" style="margin-top:8px"><button class="btn small" onclick="demoOpenVoting()">🧪 Sandbox: open voting anyway</button>
      <span class="small muted">— this button only exists in the sandbox; the gate above is what members really see.</span></div>`:''}</div>`;
  }
  return html;
}
/* Long roster names overflow the Vote Counter's table on a phone. This shortens
   them for DISPLAY ONLY — the stored candidate name, the winner record and the
   pick-a-candidate dropdowns all keep the full spelling, so nobody has to guess
   who "M. Ahsan W." is when they're looking for someone in the list.
   Muhammad Ahsan Waheed -> M. Ahsan Waheed -> M. Ahsan W. */
const VC_NAME_MAX=18;
function vcShortName(name){
  const full=String(name||'').trim();
  if(full.length<=VC_NAME_MAX)return full;
  const parts=full.split(/\s+/);
  if(parts.length<2)return full;
  const ini=w=>/^[A-Za-z]/.test(w)?w[0].toUpperCase()+'.':w;   /* leaves "$undas" alone */
  const out=[...parts], join=()=>out.join(' ');
  out[0]=ini(out[0]);
  if(join().length<=VC_NAME_MAX)return join();
  out[out.length-1]=ini(out[out.length-1]);
  if(join().length<=VC_NAME_MAX)return join();
  for(let i=1;i<out.length-1;i++){       /* four-part names: initial the middles too */
    out[i]=ini(out[i]);
    if(join().length<=VC_NAME_MAX)break;
  }
  return join();
}
function vcPollCard(p){
  const app=appVotes(p),total=pollTally(p);
  const tie=tieState[p.id];
  return `<div class="card" ${p.status==='closed'?'style="border-color:var(--good)"':''}>
    <div class="row"><h3 class="grow" style="margin:0">${esc(p.category)}
      ${p.status==='closed'?`<span class="pill done">closed</span> <span class="chip gold" title="${esc(winnerName(p))}">🏆 ${esc(vcShortName(winnerName(p)))}</span>`:'<span class="pill other">voting open</span>'}</h3>
      ${p.status==='open'?`<button class="btn small" onclick="closePoll('${p.id}')">Close voting</button>`
        :`<button class="btn ghost small" onclick="reopenPoll('${p.id}')">Reopen</button>`}
      <button class="btn danger small" onclick="deletePoll('${p.id}')">✕</button>
    </div>
    <div class="tblwrap" data-scroll="poll-${p.id}"><table class="vctbl"><thead><tr><th>Name</th><th class="num">App</th><th class="num">Paper</th><th class="num">Total</th></tr></thead><tbody>
      ${(p.candidates||[]).map(c=>`<tr>
        <td title="${esc(c.name)}">${esc(vcShortName(c.name))} ${p.winner_key===c.key?'🏆':''}
          ${!c.profileId?`<button class="del no-print" style="background:#4a6572" title="Fix this name" onclick="renameCandidate('${p.id}','${c.key}')">✎</button>`:''}
          ${p.status==='open'?`<button class="del no-print" title="Remove this candidate" onclick="removeCandidate('${p.id}','${c.key}')">✕</button>`:''}</td>
        <td class="num" data-app="${p.id}:${c.key}">${app[c.key]}</td>
        <td class="num"><span class="pp">
          <button class="btn ghost" onclick="adjustPoll('${p.id}','${c.key}',-1)" aria-label="One paper vote less">−</button>
          <span>${Number((p.adjust||{})[c.key]||0)}</span>
          <button class="btn ghost" onclick="adjustPoll('${p.id}','${c.key}',1)" aria-label="One paper vote more">＋</button></span>
        </td>
        <td class="num tot"><b data-total="${p.id}:${c.key}">${total[c.key]}</b></td>
      </tr>`).join('')}
    </tbody></table></div>
    ${tie?`<div class="warnline">⚖ It's a tie — pick the winner:
      ${tie.map(k=>{const c=p.candidates.find(c=>c.key===k);return `<button class="btn small" title="${esc(c?c.name:k)}" onclick="finalizePoll('${p.id}','${k}')">${esc(vcShortName(c?c.name:k))}</button>`;}).join(' ')}
    </div>`:''}
    ${p.status==='open'?`<div class="row small" style="margin-top:8px">
      <select style="width:auto" onchange="if(this.value){addCandidate('${p.id}',this.value);}">
        <option value="">＋ Add candidate…</option>
        <option value="__custom">✍ Guest — type their name…</option>
        <optgroup label="Members">
        ${state.members.filter(x=>!x.archived&&!(p.candidates||[]).some(c=>c.profileId===x.id)).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}
        </optgroup>
      </select>
      ${/* no "＋ Mark member" picker: new Vote Counters mistook it for adding a
           candidate. Anyone already marked still shows, so they can be unmarked. */
        (p.paper_voters||[]).length?`<span class="muted" style="margin-left:10px">🧾 Voted on paper:</span>
      ${(p.paper_voters||[]).map(pid=>{const mm=memberById(pid);return `<span class="chip bad" title="${esc(mm?mm.name:'?')}">${esc(vcShortName(mm?mm.name:'?'))} <a style="cursor:pointer" onclick="paperVoter('${p.id}','${pid}',false)">✕</a></span>`;}).join('')}`:''}</div>`:''}
  </div>`;
}
function vcPick(v){ vcSelMeeting=v; render(); }
async function startPoll(mid,cat){
  if(!cat){toast('Give the category a name');return;}
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  if(!canOpenVoting(m)){toast('Voting opens on the meeting day at 5:00 am');return;}
  /* the starter buttons already hide a used category, but the custom box can
     still retype one — two polls for the same award would split the vote */
  if(pollsFor(mid).some(p=>p.category.trim().toLowerCase()===cat.trim().toLowerCase())){
    toast('There is already a “'+cat+'” vote for this meeting'); return;
  }
  /* TWO polls for one award happened on a slow night, two ways:
     (1) a second tap while the first insert was still on its way passed the
         check above (the first poll was not on screen yet) and made a real
         second poll, splitting the vote — hence the in-flight guard;
     (2) the realtime echo of the insert landed BEFORE the insert's own reply,
         and the reply was pushed on top — the same poll twice on screen, and
         deleting the "extra" one deleted the real poll with its votes —
         hence the add-only-if-missing. A unique index (migration
         2026-10-02-voting.sql) stops a second device doing (1) too. */
  const flightKey=mid+'|'+cat.trim().toLowerCase();
  if(pollsStarting.has(flightKey)){ toast('Opening “'+cat+'” — one moment…'); return; }
  pollsStarting.add(flightKey); toast('Opening “'+cat+'”…');
  try{
    const row=await api.createPoll({meeting_id:mid,category:cat,candidates:prefillCandidates(m,cat),adjust:{}});
    addOnce(S.polls,row);
    render();
    api.notifyPush('poll',{category:cat});   /* best-effort ping, never awaited */
  }catch(e){
    const msg=String(e&&(e.message||e.code)||e);
    if(/duplicate|unique|23505/i.test(msg)){ toast('“'+cat+'” is already open — showing it'); reload().then(()=>render()).catch(()=>{}); }
    else toast('Could not start: '+msg);
  }
  finally{ pollsStarting.delete(flightKey); }
}
const pollsStarting=new Set();
async function addCandidate(pollId,v){
  const p=S.polls.find(p=>p.id===pollId); if(!p)return;
  let cand;
  if(v==='__custom'){
    const name=await appPrompt("Guest's name\n\nType it as it should appear on the vote."); if(!name||!name.trim()){render();return;}
    cand={key:'c'+uid(),name:name.trim(),profileId:null};
  }else{
    const mem=memberById(v); if(!mem)return;
    cand={key:v,name:mem.name,profileId:v};
  }
  p.candidates=[...(p.candidates||[]),cand];
  sync(api.updatePoll(pollId,{candidates:p.candidates}));
  render();
}
function adjustPoll(pollId,key,d){
  const p=S.polls.find(p=>p.id===pollId); if(!p)return;
  p.adjust={...(p.adjust||{}),[key]:Number((p.adjust||{})[key]||0)+d};
  sync(api.updatePoll(pollId,{adjust:p.adjust}));
  render();
}
function closePoll(pollId){
  const p=S.polls.find(p=>p.id===pollId); if(!p)return;
  const t=pollTally(p);
  const max=Math.max(...Object.values(t));
  const top=Object.keys(t).filter(k=>t[k]===max);
  if(top.length===1)finalizePoll(pollId,top[0]);
  else{ tieState[pollId]=top; render(); }
}
/* shared by the real Vote Counter and the Practice mirror (PARITY) */
function announceCardHtml(polls,announced,hasCol,onclick){
  const closed=polls.filter(p=>p.status==='closed'&&p.winner_key);
  if(!closed.length||!hasCol)return '';
  if(announced)return `<div class="card sub" style="border-color:var(--good)">✅ <b>Winners announced</b> — every member can see them now.</div>`;
  const open=polls.filter(p=>p.status==='open').length;
  return `<div class="card" style="border-color:var(--gold)">
    <button class="btn" style="width:100%;min-height:48px;font-size:1.05rem" onclick="${onclick}">📣 Announce winners (${closed.length})</button>
    <p class="small muted" style="margin:6px 0 0">Members can't see the winners yet.${open?` ${open} vote${open===1?' is':'s are'} still open — close ${open===1?'it':'them'} first if they should be included.`:''} If nobody presses this, the app announces them at 8:00 pm.</p>
  </div>`;
}
let announcing=new Set();
async function announceWinners(mid){
  if(announcing.has(mid))return;
  const polls=pollsFor(mid);
  const closed=polls.filter(p=>p.status==='closed'&&p.winner_key);
  if(!closed.length)return;
  if(!await appConfirm(`Announce the winners to every member now?\n\n${closed.map(p=>p.category+': '+winnerName(p)).join('\n')}`,'📣 Announce'))return;
  announcing.add(mid);
  for(const p of polls){ if(!p.announced){ p.announced=true; sync(api.updatePoll(p.id,{announced:true})); } }
  announcing.delete(mid);
  render(); toast('📣 Winners announced');
}
function finalizePoll(pollId,key){
  const p=S.polls.find(p=>p.id===pollId); if(!p)return;
  p.status='closed'; p.winner_key=key;
  delete tieState[pollId];
  sync(api.updatePoll(pollId,{status:'closed',winner_key:key}));
  render(); toast('🏆 '+winnerName(p)+' wins '+p.category);
}
function reopenPoll(pollId){
  const p=S.polls.find(p=>p.id===pollId); if(!p)return;
  p.status='open'; p.winner_key=null;
  sync(api.updatePoll(pollId,{status:'open',winner_key:null}));
  render();
}
async function deletePoll(pollId){
  const p=S.polls.find(p=>p.id===pollId); if(!p)return;
  if(!await appConfirm('Delete the '+p.category+' vote?\n\nAll its votes are deleted too. This cannot be undone.','Delete'))return;
  S.polls=S.polls.filter(x=>x.id!==pollId);
  S.votes=S.votes.filter(v=>v.poll_id!==pollId);
  sync(api.deletePoll(pollId));
  render();
}
/* A typed-in (guest) name can be corrected in place. Votes are counted by the
   candidate's key, never the name, so app and paper votes stay put; works on
   a closed vote too, so the Winners board shows the fixed spelling. Member
   candidates have no ✎ — their name comes from the roster. */
async function renameCandidate(pollId,key){
  const p=S.polls.find(p=>p.id===pollId); if(!p)return;
  const c=(p.candidates||[]).find(c=>c.key===key); if(!c||c.profileId)return;
  const name=await appPrompt('Correct the name\n\nVotes already cast stay with this person.',c.name);
  if(name==null||!name.trim()||name.trim()===c.name)return;
  p.candidates=p.candidates.map(x=>x.key===key?{...x,name:name.trim()}:x);
  sync(api.updatePoll(pollId,{candidates:p.candidates}));
  render(); toast('Name corrected');
}
async function removeCandidate(pollId,key){
  const p=S.polls.find(p=>p.id===pollId); if(!p)return;
  const c=(p.candidates||[]).find(c=>c.key===key); if(!c)return;
  /* votes for a removed candidate are simply no longer counted — appVotes only
     tallies keys still on the list — so there is nothing to delete server-side */
  const cast=appVotes(p)[key]||0, paper=Number((p.adjust||{})[key]||0);
  const held=cast+paper;
  if(held&&!await appConfirm(`${c.name} already has ${held} vote${held>1?'s':''}.\n\nRemove them anyway? Those votes are discarded.`,'Remove'))return;
  p.candidates=p.candidates.filter(x=>x.key!==key);
  if(p.adjust)delete p.adjust[key];
  sync(api.updatePoll(pollId,{candidates:p.candidates,adjust:p.adjust||{}}));
  render();
}
async function paperVoter(pollId,pid,add){
  const p=S.polls.find(p=>p.id===pollId); if(!p)return;
  const list=new Set(p.paper_voters||[]);
  const hadVote=S.votes.some(v=>v.poll_id===pollId&&v.voter===pid);
  if(add){
    list.add(pid);
    if(hadVote)toast('Their app vote is set aside — count their paper ballot. Unmarking brings the app vote back.');
  } else {
    list.delete(pid);
    if(hadVote)toast('Unmarked — their app vote counts again.');
  }
  p.paper_voters=[...list];
  sync(api.updatePoll(pollId,{paper_voters:p.paper_voters}));
  render();
}
/* Voting is optimistic: the tap lands on screen immediately and the server
   write is queued behind it. Waiting on the network here caused real harm on
   a slow night — the tap looked dead, the member tapped again, and a stale
   full reload racing the write made the vote appear and then vanish. The
   screen is now the truth for YOUR OWN vote until the queue confirms it;
   overlayPendingVotes() re-asserts it over anything a reload brings in. */
const pendingVotes=new Map();   /* poll_id -> {key, tries} */
let voteFlushing=false, voteRetryTimer=null;
/* unsent votes are also kept on the device, so closing the app on bad internet
   does not lose them; they go out the next time this person opens it */
const PV_KEY='pendingVotes.v1';
function keepPendingVotes(){
  try{
    if(pendingVotes.size&&me)localStorage.setItem(PV_KEY,JSON.stringify({pid:me.profileId,t:Date.now(),v:[...pendingVotes].map(([id,p])=>[id,p.key])}));
    else localStorage.removeItem(PV_KEY);
  }catch(e){}
}
function restorePendingVotes(){
  try{
    const o=JSON.parse(localStorage.getItem(PV_KEY)||'null');
    if(!o||!me||o.pid!==me.profileId||Date.now()-o.t>12*36e5)return;
    for(const [id,key] of o.v)if(!pendingVotes.has(id))pendingVotes.set(id,{key,tries:0});
    overlayPendingVotes();
  }catch(e){}
}
function castMyVote(pollId,key){
  const p=S.polls.find(p=>p.id===pollId); if(!p||p.status!=='open')return;
  if((p.paper_voters||[]).includes(me.profileId)){toast('You voted on paper for this one — thanks!');return;}
  const ex=S.votes.find(v=>v.poll_id===pollId&&v.voter===me.profileId);
  if(ex)ex.candidate_key=key; else S.votes.push({poll_id:pollId,voter:me.profileId,candidate_key:key});
  pendingVotes.set(pollId,{key,tries:0}); keepPendingVotes();
  render(); toast('Vote recorded ✓');
  flushVotes();
}
async function flushVotes(){
  if(voteFlushing)return;
  voteFlushing=true; clearTimeout(voteRetryTimer);
  try{
    while(pendingVotes.size){
      const [pollId,pv]=pendingVotes.entries().next().value;
      try{
        await api.castVote(pollId,me.profileId,pv.key);
        /* drop only if the member hasn't tapped a different candidate since */
        const cur=pendingVotes.get(pollId);
        if(cur&&cur.key===pv.key){ pendingVotes.delete(pollId); keepPendingVotes(); }
      }catch(e){
        const msg=String(e&&e.message||e);
        /* a definitive refusal (voting closed, no permission) is not a network
           problem — retrying it forever would be lying to the member */
        if(/row-level security|permission|42501|403/i.test(msg)){
          pendingVotes.delete(pollId); keepPendingVotes();
          authLog('vote-rejected',{err:msg});
          S.votes=S.votes.filter(v=>!(v.poll_id===pollId&&v.voter===me.profileId));
          render(); toast('That vote could not be counted — voting may already be closed.');
          continue;
        }
        pv.tries++;
        authLog('vote-retry',{tries:pv.tries,err:msg});
        if(pv.tries===3)toast('Connection is slow — your vote is kept on this screen and will be sent as soon as the connection allows.');
        voteRetryTimer=setTimeout(flushVotes,Math.min(15000,1000*2**Math.min(4,pv.tries)));
        return;
      }
    }
  }finally{ voteFlushing=false; }
}
/* The vote catch-up. When the Vote Counter says "vote now", the whole room
   unlocks its phones at once; every phone's live connection has been asleep
   and rejoins, and each used to re-download ALL the club's data at the same
   moment — on one weak wifi. Now a waking phone fetches only the recent
   polls and their votes (a few KB) right away, which is all the ballot
   needs; the full refresh follows later, spread out (see onLiveStatus). */
let voteRefreshing=null;
function quickVoteRefresh(){
  if(voteRefreshing)return voteRefreshing;
  voteRefreshing=(async()=>{
    try{
      /* a tap made while this was downloading is newer than the download */
      let v=null;
      for(let i=0;i<3&&!v;i++){
        if(!await writesSettled(8000))return;
        const mark=writeMark(), got=await api.loadVoting();
        if(mark===writeMark())v=got;
      }
      if(!v)return;
      const ids=new Set(v.pollIds);
      S.polls=[...S.polls.filter(p=>!ids.has(p.id)),...v.polls];
      S.votes=[...S.votes.filter(x=>!ids.has(x.poll_id)),...v.votes];
      overlayPendingVotes(); rebuild();
      if(['book','schedule','voting'].includes(tab))renderLive();
    }catch(e){ authLog('vote-refresh-failed',{err:String(e&&e.message||e)}); }
  })().finally(()=>{ voteRefreshing=null; });
  return voteRefreshing;
}
/* After any reload replaces S.votes wholesale, put my not-yet-confirmed votes
   back on top — a snapshot read before the write committed must not undo a
   tap the member already saw acknowledged. */
function overlayPendingVotes(){
  if(!me)return;
  for(const [pollId,pv] of pendingVotes){
    const ex=S.votes.find(v=>v.poll_id===pollId&&v.voter===me.profileId);
    if(ex)ex.candidate_key=pv.key; else S.votes.push({poll_id:pollId,voter:me.profileId,candidate_key:pv.key});
  }
}
/* Record a winner directly on a (past) meeting — stored as a closed poll so
   the winners board, congratulations and records all use one mechanism. */
async function setWinner(mid,cat,sel){
  const v=sel.value;
  const existing=pollsFor(mid).find(p=>p.category===cat);
  let key=v,name=null,profileId=null;
  if(v==='__custom'){
    const n=prompt('Winner name:'); if(!n){render();return;}
    key='c'+uid(); name=n.trim();
  }else if(v){
    const mem=memberById(v); if(!mem)return;
    name=mem.name; profileId=v;
  }
  try{
    if(!v){
      if(existing){ S.polls=S.polls.filter(p=>p!==existing); sync(api.deletePoll(existing.id)); }
    }else if(existing){
      const cands=[...(existing.candidates||[])];
      if(!cands.some(c=>c.key===key))cands.push({key,name,profileId});
      existing.candidates=cands; existing.status='closed'; existing.winner_key=key;
      sync(api.updatePoll(existing.id,{candidates:cands,status:'closed',winner_key:key}));
    }else{
      const row=await api.createPoll({meeting_id:mid,category:cat,status:'closed',candidates:[{key,name,profileId}],adjust:{},winner_key:key});
      addOnce(S.polls,row);
    }
    render();
  }catch(e){ toast('Could not save winner: '+(e.message||e)); }
}
function openVoteCardsHtml(){
  let html='';
  for(const p of S.polls.filter(p=>p.status==='open')){
    const m=state.meetings.find(m=>m.id===p.meeting_id); if(!m||m.cancelled)continue;
    const mine=myVoteKey(p);
    const onPaper=(p.paper_voters||[]).includes(me.profileId);
    /* big, full-width buttons: one tap on a phone, no aiming */
    html+=`<div class="card ballot" style="border-color:var(--accent)">
      <h3 style="margin:0 0 6px">🗳 Vote: ${esc(p.category)} <span class="muted small">· ${fmtDate(m.date)}</span></h3>
      <div class="ballotgrid">
        ${(p.candidates||[]).map(c=>`<button class="btn ballotbtn ${mine===c.key?'good':'ghost'}" ${onPaper?'disabled':''} onclick="castMyVote('${p.id}','${c.key}')">${mine===c.key?'✓ ':''}${esc(c.name)}</button>`).join('')}
      </div>
      <div class="small muted" style="margin-top:6px">${onPaper?'🧾 You voted on paper for this one — thanks!':(mine?'You can change your vote until voting closes.':'Tap to vote — secret ballot.')}</div>
    </div>`;
  }
  return html;
}

/* ================= POINTS (gamification) =================
   The club's "RTC Gamification Rules" (Oct 2026, owned by the VP-Membership):
   - each meeting a member earns the points of their HIGHEST role only (roles
     don't stack); attending with no role = 1; a Table Topics speaker = 3
     (taken from that meeting's Best Table Topics candidates — club's choice);
   - every vote won adds a flat bonus (3), on top;
   - +10 at every 6th meeting with a role (6th, 12th, 18th…; was one-time until Nov 2026);
   - newcomer multiplier on ROLE points only: max(1, 2 − months_in_RTC/6),
     months from the joining date officers enter (no date = 1.0x);
   - a meeting's points count once an officer marks it reviewed (that is
     when outcomes and the attendance register have been checked);
   - Toastmaster of the Month = top monthly total; an officer confirms it,
     which also writes it into the Wall of Fame (settings.gameWinners).
   Every number lives in settings.gameRules and is editable in the tab.
   Roles are matched by NAME, so custom roles (Camera Master's id is random)
   still score; anything unmatched scores the "other role" value. */
const GAME_ROLES=[
  {k:'tmod',label:'Toastmaster of the Day',re:/toastmaster of the day|^tmod\b/i,pts:5},
  {k:'tte',label:'Table Topics Evaluator',re:/table topics? evaluator/i,pts:4},
  {k:'ttm',label:'Table Topics Master',re:/table topics? master/i,pts:4},
  {k:'ge',label:'General Evaluator',re:/general evaluator/i,pts:5},
  {k:'keynote',label:'Keynote Speech',re:/keynote/i,pts:8},
  {k:'edu',label:'Educational Session',re:/educational/i,pts:8},
  {k:'spk',label:'Prepared Speaker / Moderator',re:/^(prepared )?speaker|moderator/i,pts:5},
  {k:'eval',label:'Speech / Project Evaluator',re:/evaluator/i,pts:4},
  {k:'timer',label:'Timer',re:/^timer/i,pts:3},
  {k:'tech',label:'Tech Host',re:/tech host/i,pts:3},
  {k:'gram',label:'Grammarian & Word Master',re:/grammarian|word ?master/i,pts:3},
  {k:'ah',label:'Ah Counter',re:/ah[- ]?counter/i,pts:3},
  {k:'al',label:'Active Listener',re:/active listener/i,pts:2},
  {k:'jm',label:'Joke Master',re:/joke/i,pts:2},
  {k:'vc',label:'Vote Counter',re:/vote counter/i,pts:2},
  {k:'panel',label:'Panelist',re:/panel/i,pts:3},
  /* contest meetings (owner, Dec 2026) */
  {k:'cchair',label:'Contest Chair',re:/contest chair/i,pts:5},
  {k:'cjudge',label:'Chief Judge',re:/chief judge/i,pts:5},
  {k:'judge',label:'Contest Judge',re:/judge/i,pts:3},
  {k:'ccount',label:'Ballot Counter',re:/ballot counter/i,pts:2},
  {k:'ctest',label:'Test Speaker (Evaluation Contest)',re:/test speaker/i,pts:5},
  /* the club's call: roles not on the rules sheet carry NO points (still
     recognised by name so they don't fall into "other"); a member who only
     held one of these still gets the attendance point */
  {k:'saa',label:'Sergeant at Arms',re:/sergeant|\bsaa\b/i,pts:0,hidden:true},
  {k:'po',label:'Presiding Officer',re:/presiding/i,pts:0,hidden:true},
  {k:'cam',label:'Camera Master',re:/camera/i,pts:0,hidden:true},
  {k:'other',label:'Any other role',re:null,pts:0,hidden:true}
];
const GAME_DEFAULTS={start:'2026-10-01',ttSpeaker:3,attend:1,award:3,streakN:6,streakBonus:10,multMax:2,multMonths:6};
function gameRules(){
  const r=(state.settings&&state.settings.gameRules)||{};
  const pts={}; for(const g of GAME_ROLES)pts[g.k]=(r.pts&&r.pts[g.k]!=null)?Number(r.pts[g.k]):g.pts;
  return {...GAME_DEFAULTS,...r,pts};
}
const CONTEST_SAA_PTS=2;
/* a contestant earns what the matching role earns at a normal meeting */
function contestantPts(name,R){ return name==='Table Topics'?R.ttSpeaker:name==='Evaluation'?R.pts.eval:R.pts.spk; }
function gameRoleKey(name){
  for(const g of GAME_ROLES)if(g.re&&g.re.test(String(name||'').trim()))return g.k;
  return 'other';
}
function monthsBetween(fromS,toS){
  const a=parseD(fromS),b=parseD(toS);
  let n=(b.getFullYear()-a.getFullYear())*12+(b.getMonth()-a.getMonth());
  if(b.getDate()<a.getDate())n--;
  return Math.max(0,n);
}
function gameMultiplier(mem,dateS,R){
  if(!mem||!mem.joined)return 1;
  return Math.max(1,R.multMax-monthsBetween(mem.joined,dateS)/R.multMonths);
}
/* one pass over every reviewed meeting since the program started:
   {byMember:{id:{total,months:{ym:pts},log:[...]}}, pending:n} */
/* fc = {pid, to:'YYYY-MM'} also counts what is not final yet — meetings waiting
   for review and those still to come, up to the end of that month — for the
   "expected" bar. Only pid's own numbers may be read from such a run: it assumes
   they attend everything and hold every role they booked. Those log entries
   carry soon:'review' or soon:'next'. */
function gameScores(fc){
  const R=gameRules(), out={}, streak={};
  const rnd=x=>Math.round(x*100)/100;
  const add=(id,ym,pts,entry)=>{
    const o=out[id]=out[id]||{total:0,months:{},log:[]};
    o.total=rnd(o.total+pts); o.months[ym]=rnd((o.months[ym]||0)+pts); o.log.push(entry);
  };
  const eligible=x=>x&&!x.external&&x.approved!==false;   /* RTC members only: no guests, no unapproved signups */
  let pending=0;
  const today=bookingDayStr();
  const meetings=(fc?state.meetings.filter(m=>!m.cancelled&&m.date.slice(0,7)<=fc.to&&(m.date<today||!hiddenFromMembers(m))):pastMeetings())
    .filter(m=>m.date>=R.start).sort((a,b)=>a.date<b.date?-1:1);
  for(const m of meetings){
    let soon=null;
    if(!m.reviewed||m.date>=today){ if(!fc){ pending++; continue; } soon=m.date>=today?'next':'review'; }
    const gone=id=>soon?absentList(m).includes(id):isAbsent(m,id);
    const logged={}; if(soon)for(const id in out)logged[id]=out[id].log.length;
    const ym=m.date.slice(0,7), best={}, bonuses=[], extraContests={};
    /* a no-points role neither scores nor blocks the attendance point */
    const take=(id,k,label,pts)=>{ if(!(pts>0))return; if(!best[id]||pts>best[id].pts)best[id]={k,label,pts}; };
    /* booked roles that were actually done */
    for(const [key,a] of Object.entries(m.assignments||{})){
      if(!a||!a.memberId||a.status==='absent')continue;
      const mem=memberById(a.memberId); if(!eligible(mem))continue;
      const name=a.status==='other'&&a.actualRole?a.actualRole:roleNameById(key.split('|')[0]);
      /* a one-meeting special role carries its own points */
      const sp=a.status==='other'?null:SPECIAL_ROLES[key.split('|')[0]];
      if(sp&&sp.bonus){ if(Number(sp.pts)>0)bonuses.push({id:mem.id,label:name,pts:Number(sp.pts)}); continue; }
      if(sp){
        /* contestant roles: the best one competes as a role; every further
           contest that night adds on top (owner, Dec 2026) */
        if(/contestant/i.test(name)&&Number(sp.pts)>0)(extraContests[mem.id]=extraContests[mem.id]||[]).push({label:name,pts:Number(sp.pts)});
        take(mem.id,'special',name,Number(sp.pts)||0); continue;
      }
      const k=gameRoleKey(name);
      /* SAA scores only at contest meetings (owner, Dec 2026) — it is
         auto-booked every week, so it stays 0 on ordinary nights */
      if(k==='saa'&&contestOf(m)){ take(mem.id,'saa',name,CONTEST_SAA_PTS); continue; }
      take(mem.id,k,name,R.pts[k]);
    }
    /* Table Topics speakers = the candidates on that night's TT vote */
    for(const p of pollsFor(m.id))if(/table ?topics?/i.test(p.category))
      for(const c of (p.candidates||[])){
        const mem=c.profileId&&memberById(c.profileId);
        if(eligible(mem)&&!gone(mem.id))take(mem.id,'ttspk','Table Topics speaker',R.ttSpeaker);
      }
    /* contest sign-ups, until an officer records the contestants as roles */
    if(soon&&contestOf(m)&&!specialsOf(m).some(x=>/contestant/i.test(x.name)))
      for(const x of S.signups||[]){
        if(x.meeting_id!==m.id||x.profile_id!==fc.pid||!contestOf(m).names.includes(x.contest)||gone(fc.pid)||!eligible(memberById(fc.pid)))continue;
        const label=x.contest+' Contestant', pts=contestantPts(x.contest,R);
        (extraContests[fc.pid]=extraContests[fc.pid]||[]).push({label,pts});
        take(fc.pid,'special',label,pts);
      }
    /* present with no role at all — the register is opt-out, which is why
       points wait for the officer's review */
    for(const mem of state.members)
      if(eligible(mem)&&!mem.archived&&!best[mem.id]&&!gone(mem.id)&&(!mem.joined||mem.joined<=m.date))
        take(mem.id,'attend','Attended',R.attend);
    for(const [id,b] of Object.entries(best)){
      const mem=memberById(id);
      const isRole=b.k!=='attend';
      const mult=isRole?gameMultiplier(mem,m.date,R):1;
      add(id,ym,rnd(b.pts*mult),{date:m.date,what:b.label,base:b.pts,mult,pts:rnd(b.pts*mult)});
      if(isRole){
        streak[id]=(streak[id]||0)+1;
        /* every Nth role meeting, not just the first time (club's call, Nov 2026):
           +10 at the 6th, 12th, 18th… — keeps rewarding regular members */
        if(R.streakN>0&&streak[id]%R.streakN===0)add(id,ym,R.streakBonus,{date:m.date,what:`${R.streakN}-meeting bonus (${streak[id]} meetings with a role)`,base:R.streakBonus,mult:1,pts:R.streakBonus});
      }
    }
    /* vote winners: flat bonus per award, on top of the role */
    for(const p of pollsFor(m.id)){
      if(p.status!=='closed'||!p.winner_key)continue;
      const c=(p.candidates||[]).find(c=>c.key===p.winner_key);
      const mem=c&&c.profileId&&memberById(c.profileId);
      if(eligible(mem))add(mem.id,ym,R.award,{date:m.date,what:'🏆 '+p.category,base:R.award,mult:1,pts:R.award});
    }
    /* bonus special roles (contest placings): flat, on top, no multiplier,
       not a role for the streak */
    for(const b of bonuses)add(b.id,ym,b.pts,{date:m.date,what:'🏅 '+b.label,base:b.pts,mult:1,pts:b.pts});
    /* second (third…) contest of the night: the highest contestant role already
       competed for "highest role"; the rest add on top, newcomer multiplier kept */
    for(const [id,list] of Object.entries(extraContests)){
      if(list.length<2)continue;
      const mem=memberById(id), mult=gameMultiplier(mem,m.date,R);
      for(const c of list.sort((a,b)=>b.pts-a.pts).slice(1))
        add(id,ym,rnd(c.pts*mult),{date:m.date,what:c.label+' (another contest)',base:c.pts,mult,pts:rnd(c.pts*mult)});
    }
    if(soon)for(const id in out)for(const e of out[id].log.slice(logged[id]||0))e.soon=soon;
  }
  return {byMember:out,pending};
}
function gameMonthRanking(sc,ym){
  return state.members.filter(x=>!x.external&&!x.archived&&x.approved!==false)
    .map(x=>({mem:x,pts:((sc.byMember[x.id]||{}).months||{})[ym]||0}))
    .filter(r=>r.pts>0).sort((a,b)=>b.pts-a.pts||a.mem.name.localeCompare(b.mem.name));
}
let gameMonth=null, gameEditing=false;
const fmtPts=x=>Number.isInteger(x)?String(x):Number(x).toFixed(1);
function ordN(n){ const t=n%100; return n+((t>10&&t<14)?'th':({1:'st',2:'nd',3:'rd'}[n%10]||'th')); }
function ymLabel(ym){ return parseD(ym+'-01').toLocaleDateString(undefined,{month:'long',year:'numeric'}); }
/* ---- expected points (v178, owner Dec 2026) ----
   Two bars for the signed-in member only: points now, and points if they hold
   every role they booked and attend every meeting of the month. Never shown
   for other members — the ranking stays on points already earned. */
function myForecast(ym,sc){
  const pid=me.profileId, mem=memberById(pid);
  if(!mem||mem.external||mem.archived||mem.approved===false)return null;
  sc=sc||gameScores();
  const fc=gameScores({pid,to:ym}).byMember[pid]||{months:{},log:[]};
  const now=((sc.byMember[pid]||{}).months||{})[ym]||0;
  const top=gameMonthRanking(sc,ym)[0];
  return {ym,now,exp:Math.max(now,fc.months[ym]||0),log:fc.log.filter(e=>e.date.slice(0,7)===ym),lead:top?top.pts:0};
}
/* the next open role this member could really book, and what it adds */
function forecastTip(){
  const pid=me.profileId, mem=memberById(pid), R=gameRules();
  for(const m of memberMeetings()){
    if(m.date<R.start||absentList(m).includes(pid)||showcaseNoBook(m,pid))continue;
    if(Object.values(m.assignments||{}).some(a=>a&&a.memberId===pid&&a.status!=='absent'))continue;
    const mult=gameMultiplier(mem,m.date,R), ct=contestOf(m);
    let best=null;
    if(ct&&S.signupsOn){
      if(!contestOpen(m)||ct.names.some(n=>signedUp(m.id,pid,n)))continue;
      for(const n of ct.names)if(contestEligible(mem,n)){ const p=contestantPts(n,R); if(!best||p>best.p)best={p,text:`Enter the ${n} Contest`}; }
    }else for(const s of slotListFor(m)){
      const a=(m.assignments||{})[s.key], rid=ridOf(s.key);
      if((a&&a.memberId)||slotBlocked(m,s.key)||slotReserved(m,s.key)||sameMeetingConflict(pid,rid,m)||gapConflict(pid,rid,m.date,m.id))continue;
      if(rid==='spk'&&consecutiveSpeech(m.id,pid))continue;
      const sp=SPECIAL_ROLES[rid]; if(sp&&sp.bonus)continue;
      const p=sp?Number(sp.pts)||0:R.pts[gameRoleKey(s.role.name)];
      if(!best||p>best.p)best={p,text:`Book ${s.role.name}`};
    }
    if(best&&best.p*mult>R.attend)return `${best.text} on ${fmtDay(m.date)}: <b>${fmtPts(Math.round(best.p*mult*100)/100)}</b> points instead of ${fmtPts(R.attend)}.`;
  }
  return '';
}
const fmtDay=d=>parseD(d).toLocaleDateString(undefined,{day:'numeric',month:'short'});
function forecastBars(f){
  const max=Math.max(f.exp,f.lead,1), w=x=>Math.min(100,Math.round(x/max*100));
  const row=(cls,label,v)=>`<div class="ptrow"><span>${label}</span><div class="ptbar ${cls}" role="img" aria-label="${label}: ${fmtPts(v)} points"><div style="width:${w(v)}%"></div></div><b>${fmtPts(v)}</b></div>`;
  return row('now','Current',f.now)+row('exp','Expected',f.exp);
}
function forecastTable(f){
  const st={review:'Waiting for review',next:'Expected'};
  const what=e=>e.what==='Attended'&&e.soon?(e.soon==='next'?'Attending, no role yet':'Attended, if you were there'):e.what;
  return `<div class="tblwrap"><table><thead><tr><th>Date</th><th>Why</th><th class="num">Points</th><th class="ptst">Status</th></tr></thead><tbody>
    ${f.log.map(e=>`<tr${e.soon?' class="ptsoon"':''}><td style="white-space:nowrap">${esc(fmtDay(e.date))}</td>
      <td>${esc(what(e))}${e.mult>1?` <span class="muted small">(${fmtPts(e.base)} × ${e.mult.toFixed(2)})</span>`:''}<div class="ptstm small muted">${e.soon?st[e.soon]:'✓ Earned'}</div></td>
      <td class="num">${fmtPts(e.pts)}</td><td class="small ptst">${e.soon?st[e.soon]:'✓ Earned'}</td></tr>`).join('')}
    <tr><td></td><td><b>Expected total</b></td><td class="num"><b>${fmtPts(f.exp)}</b></td><td class="ptst"></td></tr></tbody></table></div>`;
}
let ptNextOpen=false;
function ptNextToggle(open){ ptNextOpen=open; }
/* full card for the Points tab: this month open, next month folded */
function forecastHtml(sc){
  const cur=todayStr().slice(0,7), f=myForecast(cur,sc); if(!f)return '';
  const d=parseD(cur+'-01'); d.setMonth(d.getMonth()+1);
  const n=myForecast(dstr(d).slice(0,7),sc), tip=forecastTip(), R=gameRules();
  const boost=gameMultiplier(memberById(me.profileId),todayStr(),R);
  return `<div class="card ptcard"><h3 style="margin:0 0 6px">My points — ${esc(ymLabel(cur))}</h3>
    ${forecastBars(f)}
    <p class="small muted" style="margin:6px 0">Expected = you attend every meeting this month and do the roles you booked.${f.lead>f.exp?` The full bar is the top score so far: ${fmtPts(f.lead)}.`:''}${boost>1?` Newcomer boost right now: ×${boost.toFixed(2)} on role points.`:''}</p>
    ${tip?`<p class="small pttip">💡 ${tip}</p>`:''}
    ${f.log.length?forecastTable(f):'<p class="small muted">No meetings counted this month yet.</p>'}
    <p class="small muted" style="margin:6px 0 0">Not counted: each new vote you win adds +${fmtPts(R.award)}. Only you can see your expected points.</p>
    ${n&&n.log.length?`<details style="margin-top:8px" ${ptNextOpen?'open':''} ontoggle="ptNextToggle(this.open)"><summary style="cursor:pointer"><b>${esc(ymLabel(n.ym))}</b> — expected so far: <b>${fmtPts(n.exp)}</b></summary>${forecastTable(n)}</details>`:''}
  </div>`;
}
/* small version on the booking page, for the month of the next meeting */
function forecastMini(){
  const m=memberMeetings()[0]; if(!m)return '';
  const f=myForecast(m.date.slice(0,7)); if(!f||!f.log.length)return '';
  const tip=forecastTip();
  return `<div class="card ptcard"><div class="row"><b class="grow">🏆 My points — ${esc(ymLabel(f.ym))}</b><button class="btn ghost small" onclick="setTab('points')">See why</button></div>
    ${forecastBars(f)}${tip?`<p class="small pttip" style="margin-bottom:0">💡 ${tip}</p>`:''}</div>`;
}
function viewPoints(){
  const R=gameRules(), sc=gameScores();
  const cur=todayStr().slice(0,7);
  const months=[]; { const d=parseD(R.start.slice(0,7)+'-01'); while(dstr(d).slice(0,7)<=cur){ months.unshift(dstr(d).slice(0,7)); d.setMonth(d.getMonth()+1); } }
  if(!months.length)months.push(cur);
  if(!gameMonth||!months.includes(gameMonth))gameMonth=months[0];
  const ym=gameMonth, rank=gameMonthRanking(sc,ym);
  const winners=(state.settings&&state.settings.gameWinners)||{};
  const admin=actingAdmin();
  const mine=sc.byMember[me.profileId];
  const myMem=memberById(me.profileId);
  let html=`<h2>🏆 Points</h2>
  ${ym===cur?forecastHtml(sc):''}
  <div class="card"><div class="row">
    <label class="small">Month <select style="width:auto" onchange="gamePickMonth(this.value)">
      ${months.map(m=>`<option value="${m}" ${m===ym?'selected':''}>${esc(ymLabel(m))}</option>`).join('')}</select></label>
    ${admin&&sc.pending?`<span class="pill absent" title="Points count once a meeting is marked reviewed on Roles &amp; Meetings">${sc.pending} meeting${sc.pending>1?'s':''} waiting for review</span>`:''}
  </div>`;
  /* Toastmaster of the Month: confirmed winner, or (finished month) the leader for an officer to confirm */
  const won=winners[ym];
  if(won)html+=`<div class="banner" style="background:var(--gold-soft);border-color:var(--gold);margin-top:10px">🏅 <b>Toastmaster of the Month — ${esc(ymLabel(ym))}: ${esc(won.name)}</b> (${fmtPts(won.pts)} pts)
    ${admin?` <button class="btn ghost small" onclick="gameUnconfirm('${ym}')">Undo</button>`:''}</div>`;
  else if(admin&&ym<cur&&rank.length){
    const top=rank.filter(r=>r.pts===rank[0].pts);
    html+=`<div class="banner" style="margin-top:10px">🏅 <b>${esc(ymLabel(ym))} is over.</b> ${top.length>1?'Tie at the top — pick the Toastmaster of the Month:':'Confirm the Toastmaster of the Month:'}
      ${top.map(r=>`<button class="btn small" onclick="gameConfirm('${ym}','${r.mem.id}')">${esc(r.mem.name)} · ${fmtPts(r.pts)}</button>`).join(' ')}</div>`;
  }
  /* tap a name to open that member's breakdown right under their row —
     the ranking is public, so the "why" behind each number is too */
  const logOf=id=>((sc.byMember[id]||{}).log||[]).filter(e=>e.date.slice(0,7)===ym);
  html+=`<div class="tblwrap" style="margin-top:10px"><table><thead><tr><th>#</th><th>Member <span class="muted small" style="text-transform:none;letter-spacing:0">— tap a name for the breakdown</span></th><th class="num">Points</th></tr></thead><tbody>
    ${rank.length?rank.map(r=>{
      const pos=rank.findIndex(x=>x.pts===r.pts)+1;
      const boost=gameMultiplier(r.mem,todayStr(),R);
      const open=gameOpenId===r.mem.id;
      return `<tr style="cursor:pointer;${r.mem.id===me.profileId?'background:var(--accent-soft)':''}" onclick="gameToggleMember('${r.mem.id}')"><td>${pos}</td>
        <td>${open?'▾':'▸'} ${pos===1?'🥇 ':pos===2?'🥈 ':pos===3?'🥉 ':''}${esc(r.mem.name)}${boost>1?` <span class="pill" title="Newcomer boost on role points">×${boost.toFixed(2)}</span>`:''}</td>
        <td class="num"><b>${fmtPts(r.pts)}</b></td></tr>
        ${open?`<tr><td></td><td colspan="2">${gameLogHtml(logOf(r.mem.id))}</td></tr>`:''}`;}).join('')
      :`<tr><td colspan="3" class="muted">No points yet for ${esc(ymLabel(ym))}. Points appear once a meeting is marked reviewed.</td></tr>`}
    </tbody></table></div></div>`;
  /* my own breakdown — the "why" behind the number */
  if(myMem&&!myMem.external&&ym!==cur){   /* this month has the bars card on top */
    const log=logOf(myMem.id);
    const boost=gameMultiplier(myMem,todayStr(),R);
    html+=`<div class="card"><h3 style="margin:0 0 6px">My points — ${esc(ymLabel(ym))}: ${fmtPts((mine&&mine.months[ym])||0)}</h3>
      ${boost>1?`<p class="small muted">Newcomer boost right now: ×${boost.toFixed(2)} on role points.</p>`:''}
      ${log.length?gameLogHtml(log):'<p class="small muted">Nothing yet this month — book a role!</p>'}</div>`;
  }
  /* Wall of Fame */
  const wall=Object.entries(winners).sort((a,b)=>a[0]<b[0]?1:-1);
  html+=`<div class="card" style="border-color:var(--gold)"><h3 style="margin:0 0 6px">🏛 Wall of Fame</h3>
    ${wall.length?wall.map(([m,w])=>`<div>🏅 <b>${esc(ymLabel(m))}</b> — ${esc(w.name)} <span class="muted small">(${fmtPts(w.pts)} pts)</span></div>`).join('')
      :'<p class="small muted">The first Toastmaster of the Month will appear here.</p>'}</div>`;
  /* how points work — the live numbers, editable by officers */
  html+=`<details class="card" ${gameEditing?'open':''}><summary style="cursor:pointer"><b>How points work</b></summary>
    <ul class="small" style="margin:8px 0">
      <li>Each meeting you earn the points of your <b>highest</b> role only — roles don't add up.</li>
      <li>Table Topics speaker: <b>${fmtPts(R.ttSpeaker)}</b>. Attending with no role: <b>${fmtPts(R.attend)}</b>.</li>
      <li>Winning any vote (Best Speaker, Best Evaluator…): <b>+${fmtPts(R.award)}</b> each.</li>
      <li>Contest meetings: contest roles score as listed below; a placing (1st/2nd/3rd) is added <b>on top</b>, and so is each further contest you enter that day. Sergeant at Arms scores <b>${fmtPts(CONTEST_SAA_PTS)}</b> at contest meetings only.</li>
      <li>Every ${R.streakN} meetings with a role (the ${ordN(R.streakN)}, ${ordN(R.streakN*2)}, ${ordN(R.streakN*3)}…): <b>+${fmtPts(R.streakBonus)}</b>.</li>
      <li>Newcomers get up to <b>×${fmtPts(R.multMax)}</b> on role points, fading to ×1 after ${R.multMonths} months in the club.</li>
      <li>Points count once officers mark the meeting reviewed. Highest total in a month = <b>Toastmaster of the Month</b>.</li>
    </ul>
    <div class="tblwrap"><table><thead><tr><th>Role</th><th class="num">Points</th></tr></thead><tbody>
      ${GAME_ROLES.filter(g=>!g.hidden).map(g=>`<tr><td>${esc(g.label)}</td>
        <td class="num">${admin&&gameEditing?`<input type="number" min="0" step="0.5" style="width:70px" value="${R.pts[g.k]}" onchange="gameSet('pts.${g.k}',this.value)">`:fmtPts(R.pts[g.k])}</td></tr>`).join('')}
      ${admin&&gameEditing?[['ttSpeaker','Table Topics speaker'],['attend','Attendance, no role'],['award','Bonus per vote won'],['streakN','Meetings for the streak bonus'],['streakBonus','Streak bonus'],['multMax','Newcomer multiplier at month 0'],['multMonths','Months until the boost ends']]
        .map(([k,l])=>`<tr><td>${l}</td><td class="num"><input type="number" min="0" step="0.5" style="width:70px" value="${R[k]}" onchange="gameSet('${k}',this.value)"></td></tr>`).join('')
        +`<tr><td>Points count from</td><td class="num"><input type="date" style="width:auto" value="${R.start}" onchange="gameSet('start',this.value)"></td></tr>`:''}
    </tbody></table></div>
    ${admin&&isFull?`<button class="btn ghost small" style="margin-top:8px" onclick="gameToggleEdit()">${gameEditing?'Done':'✎ Edit the numbers'}</button>`:''}
  </details>`;
  if(admin&&!S.profiles.some(p=>'joined' in p))
    html+=`<p class="small muted">⚠ Joining dates aren't set up yet — run <code>migrations/2026-10-03-gamification.sql</code>. Until then nobody gets the newcomer boost.</p>`;
  return html;
}
function gameLogHtml(log){
  if(!log.length)return '<p class="small muted">No points this month.</p>';
  return `<div class="tblwrap"><table><thead><tr><th>Meeting</th><th>For</th><th class="num">Points</th></tr></thead><tbody>
    ${log.map(e=>`<tr><td>${fmtDate(e.date)}</td><td>${esc(e.what)}${e.mult>1?` <span class="muted small">(${fmtPts(e.base)} × ${e.mult.toFixed(2)})</span>`:''}</td><td class="num">${fmtPts(e.pts)}</td></tr>`).join('')}
  </tbody></table></div>`;
}
/* app.js is a module: inline handlers can't assign its variables directly */
let gameOpenId=null;
function gameToggleMember(id){ gameOpenId=gameOpenId===id?null:id; render(); }
function gamePickMonth(v){ gameMonth=v; render(); }
function gameToggleEdit(){ gameEditing=!gameEditing; render(); }
function gameSet(path,v){
  const r={...((state.settings.gameRules)||{})};
  if(path.startsWith('pts.')){ r.pts={...(r.pts||{}),[path.slice(4)]:Math.max(0,Number(v)||0)}; }
  else r[path]=path==='start'?(v||GAME_DEFAULTS.start):Math.max(0,Number(v)||0);
  state.settings.gameRules=r; S.settings=state.settings;
  saveSettingsFields(['gameRules']); render();
}
function gameConfirm(ym,id){
  const mem=memberById(id); if(!mem)return;
  const pts=((gameScores().byMember[id]||{}).months||{})[ym]||0;
  if(!confirm(mem.name+' is Toastmaster of the Month for '+ymLabel(ym)+'?\n\nThis goes on the Wall of Fame for everyone.'))return;
  state.settings.gameWinners={...(state.settings.gameWinners||{}),[ym]:{id,name:mem.name,pts,at:new Date().toISOString()}};
  S.settings=state.settings;
  saveSettingsFields(['gameWinners'],{gameWinners:[ym]}); render(); toast('🏅 '+mem.name+' — Toastmaster of the Month');
}
function gameUnconfirm(ym){
  if(!confirm('Remove the '+ymLabel(ym)+' winner from the Wall of Fame?'))return;
  const w={...(state.settings.gameWinners||{})}; delete w[ym];
  state.settings.gameWinners=w; S.settings=state.settings;
  saveSettingsFields(['gameWinners']); render();
}

/* ================= PRACTICE: Vote Counter rehearsal =================
   A sandbox so the Vote Counter can rehearse a live count before standing up
   in front of the club. Deliberately a parallel implementation rather than a
   flag threaded through the real one: it holds its own polls, its own made-up
   roster and its own votes, and calls no api.* method at all, so there is no
   code path by which a rehearsal can touch club data. Nothing here is saved
   or shared — a refresh wipes it. */
const PRACTICE_NAMES=['John Carter','David Mills','Sarah Bennett','Emily Hayes','Michael Doyle',
  'Olivia Grant','James Whitfield','Sophia Reynolds','Daniel Foster','Grace Sullivan',
  'Christopher Anderson','Ruth Bell'];
let pMembers=null,pPolls=[],pVotes=[],pTie={},pTrickle=null,pAnnounced=false;
/* the trainee's own ballot on the "what members see" card — not in the roster,
   so the trickle of random votes never overwrites their choice */
const P_ME='pme';
function pRoster(){
  if(!pMembers)pMembers=PRACTICE_NAMES.map((n,i)=>({id:'pm'+i,name:n}));
  return pMembers;
}
function pMemberById(id){
  if(id===P_ME)return {id:P_ME,name:'You (practice)'};
  return pRoster().find(m=>m.id===id)||null;
}
/* a made-up meeting with booked roles, so standard categories prefill their
   candidates from bookings through the SAME prefillCandidates as the live app */
function pMeeting(){
  const r=pRoster(),a={},set=(k,i)=>a[k]={memberId:r[i].id};
  set('tmod|0',0);set('ttm|0',1);set('ge|0',2);
  set('spk|0',3);set('spk|1',4);set('spk|2',5);
  set('eval|0',6);set('eval|1',7);set('eval|2',8);
  set('tte|0',9);set('timer|0',10);set('gram|0',11);
  set('al|0',0);set('ah|0',1);set('jm|0',2);set('vc|0',3);
  return {assignments:a};
}
function pAppVotes(p){
  const t={}; for(const c of p.candidates)t[c.key]=0;
  const paper=new Set(p.paper_voters||[]);
  for(const v of pVotes)if(v.poll_id===p.id&&!paper.has(v.voter)&&t[v.key]!=null)t[v.key]++;
  return t;
}
function pTally(p){
  const app=pAppVotes(p),t={};
  for(const c of p.candidates)t[c.key]=Number((p.adjust||{})[c.key]||0)+app[c.key];
  return t;
}
function pStart(cat){
  cat=(cat||'').trim(); if(!cat){toast('Give the category a name');return;}
  if(pPolls.some(p=>p.category.trim().toLowerCase()===cat.toLowerCase())){
    toast('There is already a “'+cat+'” vote in this practice run'); return;
  }
  /* candidates come from the practice meeting's bookings, same rules as the
     live app; a custom category starts empty and the VC adds names, as live */
  pPolls.push({id:'pp'+uid(),category:cat,status:'open',winner_key:null,adjust:{},paper_voters:[],
    candidates:prefillCandidates(pMeeting(),cat,pMemberById)});
  render();
}
async function pAdd(pollId,v){
  const p=pPolls.find(x=>x.id===pollId); if(!p)return;
  if(v==='__custom'){
    const name=await appPrompt("Guest's name\n\nType it as it should appear on the vote."); if(!name||!name.trim()){render();return;}
    p.candidates.push({key:'pc'+uid(),name:name.trim()});
  } else {
    const m=pMemberById(v); if(!m||p.candidates.some(c=>c.key===m.id)){render();return;}
    p.candidates.push({key:m.id,name:m.name});
  }
  render();
}
async function pRename(pollId,key){   /* practice mirror of renameCandidate */
  const p=pPolls.find(x=>x.id===pollId); if(!p)return;
  const c=p.candidates.find(x=>x.key===key); if(!c)return;
  const name=await appPrompt('Correct the name\n\nVotes already cast stay with this person.',c.name);
  if(name==null||!name.trim())return;
  c.name=name.trim(); render();
}
async function pRemove(pollId,key){
  const p=pPolls.find(x=>x.id===pollId); if(!p)return;
  const c=p.candidates.find(x=>x.key===key); if(!c)return;
  const held=(pAppVotes(p)[key]||0)+Number((p.adjust||{})[key]||0);
  if(held&&!await appConfirm(`${c.name} already has ${held} vote${held>1?'s':''}.\n\nRemove them anyway? Those votes are discarded.`,'Remove'))return;
  p.candidates=p.candidates.filter(x=>x.key!==key);
  if(p.adjust)delete p.adjust[key];
  render();
}
function pAdjust(pollId,key,d){
  const p=pPolls.find(x=>x.id===pollId); if(!p)return;
  p.adjust=p.adjust||{};
  p.adjust[key]=Math.max(0,Number(p.adjust[key]||0)+d);
  render();
}
function pPaper(pollId,pid,add){
  const p=pPolls.find(x=>x.id===pollId); if(!p)return;
  const list=new Set(p.paper_voters||[]);
  add?list.add(pid):list.delete(pid);
  p.paper_voters=[...list];
  render();
}
/* one made-up member votes for a random candidate; re-voting replaces their
   earlier choice, exactly like the real thing */
function pCastOne(pollId){
  const p=pPolls.find(x=>x.id===pollId);
  if(!p||p.status!=='open'||!p.candidates.length)return false;
  const voter=pRoster()[Math.floor(Math.random()*pRoster().length)];
  const cand=p.candidates[Math.floor(Math.random()*p.candidates.length)];
  const ex=pVotes.find(v=>v.poll_id===p.id&&v.voter===voter.id);
  if(ex)ex.key=cand.key; else pVotes.push({poll_id:p.id,voter:voter.id,key:cand.key});
  return true;
}
function pVote(pollId){ if(pCastOne(pollId))render(); }
/* the trainee's own vote, cast from the "what members see" card — mirrors
   castMyVote: change until close, blocked while marked as a paper voter */
function pMyVote(p){ const v=pVotes.find(v=>v.poll_id===p.id&&v.voter===P_ME); return v?v.key:null; }
function pCastMine(pollId,key){
  const p=pPolls.find(x=>x.id===pollId); if(!p||p.status!=='open')return;
  if((p.paper_voters||[]).includes(P_ME)){toast('You voted on paper for this one — thanks!');return;}
  const ex=pVotes.find(v=>v.poll_id===p.id&&v.voter===P_ME);
  if(ex)ex.key=key; else pVotes.push({poll_id:p.id,voter:P_ME,key:key});
  render(); toast('Vote recorded ✓');
}
function pBallotCard(p){
  const mine=pMyVote(p), onPaper=(p.paper_voters||[]).includes(P_ME);
  return `<div class="card" style="border-color:var(--accent)">
    <h3 style="margin:0 0 6px">📱 What members see — 🗳 Vote: ${esc(p.category)}</h3>
    <div class="row">
      ${p.candidates.map(c=>`<button class="btn ${mine===c.key?'good':'ghost'} small" ${onPaper?'disabled':''} onclick="pCastMine('${p.id}','${c.key}')">${mine===c.key?'✓ ':''}${esc(c.name)}</button>`).join('')||'<span class="muted small">No candidates yet — add some on the count card below.</span>'}
    </div>
    <div class="small muted" style="margin-top:6px">${onPaper?'🧾 You voted on paper for this one — thanks!':(mine?'You can change your vote until voting closes.':'Tap to vote — secret ballot.')} This card is the ballot every member gets on their phone; your tap lands in the count below as one app vote.</div>
  </div>`;
}
function pTrickleToggle(pollId){
  if(pTrickle){ clearInterval(pTrickle); pTrickle=null; render(); return; }
  pTrickle=setInterval(()=>{
    const p=pPolls.find(x=>x.id===pollId);
    if(!p||p.status!=='open'){ clearInterval(pTrickle); pTrickle=null; render(); return; }
    pCastOne(pollId); renderLive();     /* same deferred-redraw path as a real vote */
  },1400);
  render();
}
function pClose(pollId){
  const p=pPolls.find(x=>x.id===pollId); if(!p)return;
  const t=pTally(p);
  const best=Math.max(0,...Object.values(t));
  const top=Object.keys(t).filter(k=>t[k]===best);
  if(!best){ toast('No votes yet — cast a few first'); return; }
  if(top.length>1){ pTie[p.id]=top; toast('Tie — pick the winner'); render(); return; }
  delete pTie[p.id]; p.status='closed'; p.winner_key=top[0]; render();
}
function pFinalize(pollId,key){
  const p=pPolls.find(x=>x.id===pollId); if(!p)return;
  delete pTie[p.id]; p.status='closed'; p.winner_key=key; render();
}
function pReopen(pollId){
  const p=pPolls.find(x=>x.id===pollId); if(!p)return;
  p.status='open'; p.winner_key=null; render();
}
function pDelete(pollId){
  pPolls=pPolls.filter(x=>x.id!==pollId);
  pVotes=pVotes.filter(v=>v.poll_id!==pollId);
  render();
}
async function pReset(){
  if(pPolls.length&&!await appConfirm('Clear the whole practice run and start fresh?','Clear'))return;
  if(pTrickle){ clearInterval(pTrickle); pTrickle=null; }
  pPolls=[]; pVotes=[]; pTie={}; pAnnounced=false; render();
}
async function pAnnounce(){
  const closed=pPolls.filter(p=>p.status==='closed'&&p.winner_key);
  const nm=p=>(p.candidates.find(c=>c.key===p.winner_key)||{}).name||'—';
  if(!await appConfirm(`Announce the winners to every member now?\n\n${closed.map(p=>p.category+': '+nm(p)).join('\n')}`,'📣 Announce'))return;
  pAnnounced=true; render(); toast('📣 Practice: members would now see the winners');
}
function pPollCard(p){
  const app=pAppVotes(p),total=pTally(p),tie=pTie[p.id];
  const wname=(p.candidates.find(c=>c.key===p.winner_key)||{}).name||'—';
  return `<div class="card" ${p.status==='closed'?'style="border-color:var(--good)"':''}>
    <div class="row"><h3 class="grow" style="margin:0">${esc(p.category)}
      ${p.status==='closed'?`<span class="pill done">closed</span> <span class="chip gold" title="${esc(wname)}">🏆 ${esc(vcShortName(wname))}</span>`:'<span class="pill other">voting open</span>'}</h3>
      ${p.status==='open'?`<button class="btn small" onclick="pClose('${p.id}')">Close voting</button>`
        :`<button class="btn ghost small" onclick="pReopen('${p.id}')">Reopen</button>`}
      <button class="btn danger small" onclick="pDelete('${p.id}')">✕</button>
    </div>
    <div class="tblwrap" data-scroll="prac-${p.id}"><table class="vctbl"><thead><tr><th>Name</th><th class="num">App</th><th class="num">Paper</th><th class="num">Total</th></tr></thead><tbody>
      ${p.candidates.map(c=>`<tr>
        <td title="${esc(c.name)}">${esc(vcShortName(c.name))} ${p.winner_key===c.key?'🏆':''}
          ${String(c.key).startsWith('pc')?`<button class="del no-print" style="background:#4a6572" title="Fix this name" onclick="pRename('${p.id}','${c.key}')">✎</button>`:''}
          ${p.status==='open'?`<button class="del no-print" title="Remove this candidate" onclick="pRemove('${p.id}','${c.key}')">✕</button>`:''}</td>
        <td class="num">${app[c.key]}</td>
        <td class="num"><span class="pp">
          <button class="btn ghost" onclick="pAdjust('${p.id}','${c.key}',-1)" aria-label="One paper vote less">−</button>
          <span>${Number((p.adjust||{})[c.key]||0)}</span>
          <button class="btn ghost" onclick="pAdjust('${p.id}','${c.key}',1)" aria-label="One paper vote more">＋</button></span>
        </td>
        <td class="num tot"><b>${total[c.key]}</b></td>
      </tr>`).join('')}
    </tbody></table></div>
    ${tie?`<div class="warnline">⚖ It's a tie — pick the winner:
      ${tie.map(k=>{const c=p.candidates.find(c=>c.key===k);return `<button class="btn small" title="${esc(c?c.name:k)}" onclick="pFinalize('${p.id}','${k}')">${esc(vcShortName(c?c.name:k))}</button>`;}).join(' ')}
    </div>`:''}
    ${p.status==='open'?`<div class="row small" style="margin-top:8px">
      <button class="btn ghost small" onclick="pVote('${p.id}')">🗳 Cast a vote</button>
      <button class="btn ${pTrickle?'good':'ghost'} small" onclick="pTrickleToggle('${p.id}')">${pTrickle?'⏸ Stop live votes':'▶ Votes rolling in'}</button>
      <select style="width:auto" onchange="if(this.value){pAdd('${p.id}',this.value);}">
        <option value="">＋ Add candidate…</option>
        <option value="__custom">✍ Guest — type their name…</option>
        <optgroup label="Members">
        ${pRoster().filter(m=>!p.candidates.some(c=>c.key===m.id)).map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('')}
        </optgroup>
      </select>
      ${/* no "＋ Mark member" picker: new Vote Counters mistook it for adding a
           candidate. Anyone already marked still shows, so they can be unmarked. */
        (p.paper_voters||[]).length?`<span class="muted" style="margin-left:10px">🧾 Voted on paper:</span>
      ${(p.paper_voters||[]).map(pid=>{const mm=pMemberById(pid);return `<span class="chip bad" title="${esc(mm?mm.name:'?')}">${esc(vcShortName(mm?mm.name:'?'))} <a style="cursor:pointer" onclick="pPaper('${p.id}','${pid}',false)">✕</a></span>`;}).join('')}`:''}</div>`:''}
  </div>`;
}
function viewPractice(){
  const open=new Set(pPolls.map(p=>p.category));
  const starters=STANDARD_CATS.filter(c=>!open.has(c));
  const nm=i=>pRoster()[i].name;
  return `<h2>🧪 Practice — Vote Counter</h2>
  <div class="banner practice-banner">
    <strong>Practice mode.</strong> Made-up names, made-up votes. Nothing here is saved, nothing
    is shared with the club, and no real vote is affected. Rehearse as often as you like —
    a refresh clears it.
  </div>
  <p class="small muted">This screen works exactly like the real Vote Counter tab. Start a category
  below and its candidates fill in from the practice meeting's bookings — the same way the live app
  fills them from the night's bookings. The <b>📱 What members see</b> card is the ballot members get
  on their phones; try it yourself. <b>Votes rolling in</b> trickles votes in the way phones do on the
  night. Close the voting to get the winner — keep the totals level before closing and you'll
  rehearse the tie-break too.</p>
  <div class="card sub">
    <b>Practice meeting bookings</b> <span class="muted small">— where the candidates come from</span>
    <div class="small" style="margin-top:6px">
      🎤 Speakers: ${nm(3)}, ${nm(4)}, ${nm(5)}<br>
      🧐 Evaluators: ${nm(6)}, ${nm(7)}, ${nm(8)} · Table Topics Evaluator: ${nm(9)}<br>
      🎩 Big 3: TMOD ${nm(0)} · Table Topics Master ${nm(1)} · General Evaluator ${nm(2)}<br>
      🛠 Facilitators: Timer ${nm(10)} · Grammarian ${nm(11)} · Vote Counter ${nm(3)} · Active Listener ${nm(0)} · Ah-Counter ${nm(1)} · Joke Master ${nm(2)}
    </div>
  </div>
  ${pPolls.filter(p=>p.status==='open').map(pBallotCard).join('')}
  ${announceCardHtml(pPolls,pAnnounced,true,'pAnnounce()')}
  ${pPolls.map(pPollCard).join('')||'<div class="empty">No practice votes yet — start a category below.</div>'}
  <div class="card sub"><div class="row">
      ${starters.map(c=>`<button class="btn small" onclick="pStart('${c}')">＋ ${c} vote</button>`).join('')}
      <input type="text" id="pCat" placeholder="Custom category" style="max-width:180px">
      <button class="btn ghost small" onclick="pStart(document.getElementById('pCat').value)">＋ Start</button>
      <span class="grow"></span>
      <button class="btn ghost small" onclick="pReset()">↺ Clear practice run</button>
    </div>
    <p class="small muted" style="margin:6px 0 0">⏰ On the real night the Vote Counter can open voting
    only on the meeting day, from 5:00 am (officers can open it any time). A custom category starts
    with no candidates — add them yourself, exactly as in the live app.</p>
  </div>`;
}

/* ================= MEMBER: booking ================= */
function viewBook(){
  const up=memberMeetings();
  let html=`<h2>Book a role — next ${up.length} meeting${up.length===1?'':'s'}</h2>
  <p class="small muted">Tap an open slot to take it. You can release your own bookings any time before the meeting. Slots update live as others book.</p>`;
  if(!up.length)html+=`<div class="empty">No upcoming meetings scheduled yet — check back soon.</div>`;
  for(const m of up){
    const slots=slotListFor(m);
    const mineCount=Object.values(m.assignments||{}).filter(a=>a&&a.memberId===me.profileId).length;
    const isTmod=!contestOf(m)&&((m.assignments||{})['tmod|0']||{}).memberId===me.profileId;
    const isGram=!contestOf(m)&&((m.assignments||{})['gram|0']||{}).memberId===me.profileId;
    html+=`<div class="card">
      <div class="row"><h3 style="margin:0" class="grow">${fmtDate(m.date)} ${m.theme?`<span class="muted small">· ${esc(m.theme)}</span>`:''}
        ${ttOn(m)?'':' <span class="chip gold">Speakathon</span>'}
        ${(m.wod||{}).word?` <span class="chip">📖 WOD: ${esc(m.wod.word)}</span>`:''}</h3>
      ${mineCount?`<span class="chip good">you have ${mineCount} role${mineCount>1?'s':''}</span>`:''}</div>
      ${isTmod?`<div class="row small" style="margin-top:6px;padding:6px 10px;background:var(--gold-soft);border-radius:8px">
        <label><b>🎨 You're the TMOD</b> — set the theme:</label>
        <input type="text" style="max-width:260px" class="grow" placeholder="Meeting theme" value="${esc(m.theme)}" onchange="setTheme('${m.id}',this.value)">
      </div>`:''}
      ${isGram&&!noWod(m)?`<div class="row small wodrow" style="margin-top:6px;padding:6px 10px;background:var(--gold-soft);border-radius:8px">
        <label><b>📖 You're the Grammarian</b> — Word of the Day:</label>
        <input type="text" class="wod-word" placeholder="word" value="${esc((m.wod||{}).word||'')}" onchange="setWod('${m.id}','word',this.value)">
        <input type="text" class="grow wod-def" placeholder="meaning" value="${esc((m.wod||{}).def||'')}" onchange="setWod('${m.id}','def',this.value)">
        <input type="text" class="grow wod-sent" placeholder="example sentence" value="${esc((m.wod||{}).sent||'')}" onchange="setWod('${m.id}','sent',this.value)">
      </div>`:''}
      ${showcaseOf(m)&&S.signupsOn?showcaseMemberHtml(m):''}
      ${contestOf(m)&&S.signupsOn?contestMemberHtml(m):`<div class="bookgrid">
      ${slots.map(s=>{
        const a=(m.assignments||{})[s.key];
        /* the draw fills these; an empty one is not a role to book */
        if(showcaseSlot(m,s.key)&&!(a&&a.memberId))return '';
        const durChip=(a&&(a.durationMin||0)>=LONG_MIN)?` <span class="chip gold" title="long-format speech">⏱ ${a.durationMin} min</span>`:'';
        if(a&&a.memberId===me.profileId)
          return `<div class="bookslot mine"><div><div class="rname">${esc(s.label)}</div><div class="holder">You${durChip}</div></div>
            ${releaseClosed(m)
              ?`<span class="muted small" title="Releases close ${releaseCutoffDays()} days before the meeting. If you really can't make it, ask an officer.">🔒 yours now</span>`
              :`<button class="btn ghost small" onclick="myUnbook('${m.id}','${s.key}',this)">Release</button>`}</div>`;
        if(a&&a.memberId){
          const holder=memberById(a.memberId);
          return `<div class="bookslot"><div><div class="rname">${esc(s.label)}</div><div class="holder">${esc(holder?holder.name:'…')}${durChip}</div></div></div>`;
        }
        if(slotBlocked(m,s.key))
          return `<div class="bookslot"><div><div class="rname">${esc(s.label)}</div><div class="holder muted">🚫 reserved — the officers will assign this role</div></div></div>`;
        if(slotReserved(m,s.key))
          return `<div class="bookslot"><div><div class="rname">${esc(s.label)}</div><div class="holder muted">⏱ reserved — long-format speech this week</div></div></div>`;
        const one=showcaseNoBook(m,me.profileId);
        if(one)
          return `<div class="bookslot"><div><div class="rname">${esc(s.label)}</div><div class="holder muted">${esc(one)}</div></div></div>`;
        /* open to others, but not to this member: already holding this role
           family in this meeting, or inside their fair-use gap — say so
           instead of offering a Book button that would only refuse */
        const grole=s.key.split('|')[0];
        const smc=sameMeetingConflict(me.profileId,grole,m);
        if(smc)
          return `<div class="bookslot"><div><div class="rname">${esc(s.label)}</div><div class="holder muted" title="One turn of a role per meeting — an officer can double you up if needed.">⏳ you're already ${esc(roleNameById(ridOf(smc)))} this meeting</div></div></div>`;
        const gclash=gapConflict(me.profileId,grole,m.date,m.id);
        if(gclash)
          return `<div class="bookslot"><div><div class="rname">${esc(s.label)}</div><div class="holder muted" title="${esc(gapMessage(grole,gclash,m.date))}">⏳ ${roleGapWeeks(grole)}-week gap — yours: ${esc(fmtDate(gclash.date))}</div></div></div>`;
        return `<div class="bookslot open"><div><div class="rname">${esc(s.label)}</div><div class="holder muted">open</div></div>
          <button class="btn small" onclick="myBook('${m.id}','${s.key}',this)">Book</button></div>`;
      }).join('')}
      </div>${showcaseOf(m)?'':backupMemberHtml(m)}`}</div>`;
  }
  return html;
}
/* ---- contest meetings (Dec 2026) ----
   The VPE turns a meeting into a contest meeting on its officer card:
   config.contest = {names:['Table Topics','Evaluation'], deadline:ISO}.
   Members then see a sign-up card INSTEAD of the role grid and enter the
   contests they want, until the deadline (the database enforces it too —
   migration 2026-11-30-contest-signups.sql). Other contest roles are assigned
   by the officers from the normal meeting card. Every member can see who has
   entered (owner's call; migration 2026-11-30-contest-signups-public.sql —
   before it runs, a member's phone only receives their own rows). */
const CONTEST_TYPES=['Table Topics','Evaluation','Humorous Speech','International Speech','Tall Tales','Video Speech'];
/* club rule (Nov 2026): the PREPARED speech contest (International Speech)
   is only for members who have COMPLETED Level 2 (any path) — currentLevel()
   counts recorded level completions and each pathway's starting level. Every
   other contest (Table Topics, Evaluation, Humorous, Tall Tales, Video) is
   open to everyone (owner). Checked in the app only, not by the database. */
const CONTEST_PREPARED=['International Speech'];
const CONTEST_MIN_LEVEL=2;
function contestEligible(mem,name){ return !CONTEST_PREPARED.includes(name)||currentLevel(mem||{})>=CONTEST_MIN_LEVEL; }
function contestOf(m){ const c=m&&m.config&&m.config.contest; return c&&Array.isArray(c.names)&&c.names.length?c:null; }
/* on a contest day the contests ARE the theme, and there is no Word of the Day
   (owner, Dec 2026). Worked out in rebuild(), so every screen and message
   follows; whatever was typed before stays stored and returns if the meeting
   goes back to normal. */
function contestTheme(m){
  const c=contestOf(m); if(!c)return '';
  const n=c.names, l=n.length;
  return (l>1?n.slice(0,-1).join(', ')+' & '+n[l-1]:n[0])+' Contest'+(l>1?'s':'');
}
function contestOpen(m){ const c=contestOf(m); return !!(c&&c.deadline&&new Date(c.deadline)>new Date()); }
function fmtDeadline(iso){
  try{ const d=new Date(iso); return d.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'})+', '+d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}); }catch(e){ return iso; }
}
function localInputValue(iso){
  const d=new Date(iso), z=n=>String(n).padStart(2,'0');
  return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}
function defaultContestDeadline(m){ const d=parseD(m.date); d.setDate(d.getDate()-3); d.setHours(21,0,0,0); return d.toISOString(); }
const signedUp=(mid,pid,c)=>S.signups.some(x=>x.meeting_id===mid&&x.profile_id===pid&&x.contest===c);
function contestMemberHtml(m){
  const c=contestOf(m), open=contestOpen(m);
  const myRoles=Object.entries(m.assignments||{}).filter(([,a])=>a&&a.memberId===me.profileId).map(([k])=>roleNameById(ridOf(k)));
  return `<div class="contestbox" style="margin-top:8px;padding:12px;border:1px solid var(--gold);border-radius:10px;background:var(--gold-soft)">
    <div><b>🏆 Contest meeting</b> — ${c.names.map(n=>esc(n)+' Contest').join(' · ')}</div>
    <div class="small" style="margin:4px 0 10px">${open
      ?`Want to compete? Sign up below by <b>${esc(fmtDeadline(c.deadline))}</b>.`
      :`Sign-ups closed ${esc(fmtDeadline(c.deadline))}. The officers will share the line-up.`}</div>
    ${c.names.map(n=>{
      const on=signedUp(m.id,me.profileId,n);
      const meM=memberById(me.profileId);
      if(open&&!on&&!contestEligible(meM,n))return `<div class="small" style="margin-top:8px;padding:8px 10px;border:1px dashed var(--line);border-radius:8px;background:var(--surface)">
        🔒 <b>${esc(n)} Contest</b> — open to members who have completed Level ${CONTEST_MIN_LEVEL}. You have completed Level ${currentLevel(meM||{})}. If that is out of date, ask the VPE to update your record.</div>`;
      if(!open)return on?`<div class="small">✓ You entered the <b>${esc(n)} Contest</b>.</div>`:'';
      return on
        ?`<div class="row" style="margin-top:6px"><span class="grow">✓ <b>You're entered</b> in the ${esc(n)} Contest</span>
           <button class="btn ghost small" onclick="contestLeave('${m.id}','${esc(n)}')">Withdraw</button></div>`
        :`<button class="btn backupbtn" style="margin-top:6px" onclick="contestJoin('${m.id}','${esc(n)}')">✋ Enter the ${esc(n)} Contest</button>`;
    }).join('')}
    <div class="small" style="margin-top:12px;border-top:1px solid var(--gold);padding-top:8px"><b>Entered so far</b> <span class="muted">· ${contestPeople(m)} participant${contestPeople(m)===1?'':'s'} · most junior first</span>
      <div class="contestlists" style="display:flex;flex-wrap:wrap;gap:6px 24px;margin-top:6px">
      ${c.names.map(n=>{
        const list=contestEntrants(m.id,n).map(e=>e.mem);
        /* one numbered vertical list per contest (owner: neater than a comma line) */
        return `<div style="min-width:180px;flex:1 1 180px"><b>${esc(n)} Contest</b> <span class="muted">(${list.length})</span>
          ${list.length?`<ol style="margin:4px 0 0;padding-left:22px">${list.map(x=>`<li style="padding:1px 0">${x.id===me.profileId?'<b>You</b>':esc(titledName(x))}</li>`).join('')}</ol>`:'<div class="muted">nobody yet</div>'}</div>`;
      }).join('')}
      </div>
    </div>
    ${myRoles.length?`<div class="small" style="margin-top:10px">Your role${myRoles.length>1?'s':''} at this meeting: <b>${myRoles.map(esc).join(', ')}</b></div>`:''}
  </div>`;
}
/* officers and admins have no Book tab, so they get the same member card at
   the top of Roles & Meetings to enter a contest themselves (owner, Dec 2026) */
function myContestsHtml(){
  if(!S.signupsOn||!me)return '';
  const sc=memberMeetings().filter(m=>showcaseOf(m)).map(m=>`<div class="card"><h3 style="margin:0">🎭 Join the showcase yourself — ${fmtDate(m.date)}</h3>
    <div class="small muted">Same card members see. The draw is on the meeting card below.</div>
    ${showcaseMemberHtml(m)}</div>`).join('');
  const ms=memberMeetings().filter(m=>contestOf(m));
  return sc+ms.map(m=>`<div class="card"><h3 style="margin:0">🏆 Enter a contest yourself — ${fmtDate(m.date)}</h3>
    <div class="small muted">Same card members see. The full sign-up list is on the meeting card below.</div>
    ${contestMemberHtml(m)}</div>`).join('');
}
let contestBusy=new Set();
function contestJoin(mid,name){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  if(!contestOpen(m)){ toast('Sign-ups for this contest have closed'); render(); return; }
  if(!contestEligible(memberById(me.profileId),name)){ toast(`The ${name} Contest needs Level ${CONTEST_MIN_LEVEL} completed`); render(); return; }
  const k=mid+'|'+name; if(contestBusy.has(k)||signedUp(mid,me.profileId,name))return;
  contestBusy.add(k);
  S.signups.push({meeting_id:mid,profile_id:me.profileId,contest:name,created_at:new Date().toISOString()});
  sync(api.addSignup(mid,me.profileId,name).finally(()=>contestBusy.delete(k)));
  render(); toast(`You're entered in the ${name} Contest ✓`);
}
async function contestAdd(mid,name,pid){
  if(!isAdmin)return;
  const mem=memberById(pid); if(!mem){ render(); return; }
  if(signedUp(mid,pid,name)){ render(); return; }
  if(!contestEligible(mem,name)&&!await appConfirm(`${mem.name} has not completed Level ${CONTEST_MIN_LEVEL} on record.\n\nAdd them to the ${name} Contest anyway?`,'Add anyway')){ render(); return; }
  S.signups.push({meeting_id:mid,profile_id:pid,contest:name,created_at:new Date().toISOString()});
  sync(api.addSignup(mid,pid,name));
  render(); toast(`${mem.name} added to the ${name} Contest`);
}
async function contestRemove(mid,name,pid){
  if(!isAdmin)return;
  const mem=memberById(pid);
  if(!await appConfirm(`Take ${mem?mem.name:'this member'} off the ${name} Contest?`,'Remove'))return;
  S.signups=S.signups.filter(x=>!(x.meeting_id===mid&&x.profile_id===pid&&x.contest===name));
  sync(api.delSignup(mid,pid,name));
  render(); toast('Removed');
}
function contestLeave(mid,name){
  S.signups=S.signups.filter(x=>!(x.meeting_id===mid&&x.profile_id===me.profileId&&x.contest===name));
  sync(api.delSignup(mid,me.profileId,name));
  render(); toast('Withdrawn from the '+name+' Contest');
}
/* ---- showcase meetings (v180, owner Dec 2026) ----
   A practice day before the contests: a few speeches, several evaluators for
   each one. Any member may opt in to Speeches OR Evaluations, never both, and
   when sign-ups close an officer runs a lucky draw for the places. Other roles
   are booked as usual; there is no Table Topics.
     config.showcase = {speeches:2, evals:4, draw:{at, speech:[ids], eval:[ids]}}
     config.contest  = {names:[], deadline}
   The opt-ins live in contest_signups under two reserved names. The database
   only accepts a member's own row before config.contest.deadline, so the
   deadline is kept there; the empty names list keeps contestOf() null. The
   whole drawn order is stored, so the people after the last place are a
   waiting list and a dropped-out place goes to the next in line. */
const SHOWCASE={speech:'Showcase Speech',eval:'Showcase Evaluation',timer:'Showcase Timer',saa:'Showcase SAA'};
/* v181: one Timer and one SAA are drawn too. One person, one role: someone in
   the draw can't book another role, someone with a role can't join the draw. */
const SCK=Object.keys(SHOWCASE);
const SHOWCASE_SKIP=['ge','vc','gram','ah'];   /* roles a showcase does not have */
const SCN={speech:{icon:'🎤',title:'Speeches',one:'speeches'},eval:{icon:'📝',title:'Evaluations',one:'evaluations'},
  timer:{icon:'⏱',title:'Timer',one:'Timer'},saa:{icon:'🚪',title:'Sergeant at Arms (SAA)',one:'SAA'}};
function showcaseOf(m){
  const s=m&&m.config&&m.config.showcase; if(!s)return null;
  return {...s,speeches:Math.max(1,Number(s.speeches)||2),evals:Math.max(1,Number(s.evals)||4)};
}
/* contests and showcases have no Word of the Day */
function noWod(m){ return !!contestOf(m)||!!showcaseOf(m); }
function showcaseSlot(m,key){ return /^(spk\||eval\||timer\|0$|saa\|0$)/.test(key)&&!!showcaseOf(m); }
function showcaseDeadline(m){ return (((m||{}).config||{}).contest||{}).deadline||null; }
function showcaseOpen(m){ const s=showcaseOf(m), d=showcaseDeadline(m); return !!(s&&!s.draw&&d&&new Date(d)>new Date()); }
function showcaseIn(m,kind){
  return S.signups.filter(x=>x.meeting_id===m.id&&x.contest===SHOWCASE[kind]).map(x=>memberById(x.profile_id))
    .filter(x=>x&&!x.archived).sort((a,b)=>a.name.localeCompare(b.name));
}
function showcasePlaces(m,kind){ const s=showcaseOf(m); return kind==='speech'?s.speeches:kind==='eval'?s.speeches*s.evals:1; }
function showcaseSeats(m){
  const s=showcaseOf(m), out={speech:[],eval:[],timer:['timer|0'],saa:['saa|0']};
  for(let i=0;i<s.speeches;i++)out.speech.push('spk|'+i);
  /* evaluators are dealt out one speech at a time, so a short list still
     gives every speech about the same number */
  for(let j=0;j<s.evals;j++)for(let i=0;i<s.speeches;i++)out.eval.push('eval|'+(i*s.evals+j));
  return out;
}
/* anyone with any role in this meeting: one role each, so they are out of line */
function showcaseSeated(m){
  return new Set(slotListFor(m).map(x=>((m.assignments||{})[x.key]||{}).memberId).filter(Boolean));
}
/* who sits in the drawn slots of one kind, drawn or placed by an officer */
function showcasePlaced(m,kind){
  return showcaseSeats(m)[kind].slice().sort((a,b)=>a.split('|')[1]-b.split('|')[1]).map(k=>memberById(((m.assignments||{})[k]||{}).memberId)).filter(Boolean);
}
function showcasePick(m,pid){ return SCK.find(k=>signedUp(m.id,pid,SHOWCASE[k])); }
function showcaseHeld(m,pid){ const x=slotListFor(m).find(x=>((m.assignments||{})[x.key]||{}).memberId===pid); return x?x.label:null; }
/* why this member can't book another role on the showcase, or null */
function showcaseNoBook(m,pid){
  if(!showcaseOf(m)||!S.signupsOn)return null;
  const held=showcaseHeld(m,pid); if(held)return `one role each — you are ${held}`;
  const k=showcasePick(m,pid);
  return k&&!showcaseOf(m).draw?`one role each — you're in the draw for ${SCN[k].one}`:null;
}
/* drawn but without a place, in drawn order, and still opted in */
function showcaseWaiting(m,kind){
  const s=showcaseOf(m); if(!s||!s.draw)return [];
  /* draw.had = everyone who ever got a place: giving it up means leaving the
     line, or the next fill would hand the place straight back to them */
  const seated=showcaseSeated(m), had=s.draw.had||[], inIt=new Set(showcaseIn(m,kind).map(x=>x.id));
  return (s.draw[kind]||[]).filter(id=>inIt.has(id)&&!seated.has(id)&&!had.includes(id));
}
function shuffled(list){
  const a=[...list], big=0x100000000;
  for(let i=a.length-1;i>0;i--){
    /* throw away the uneven tail so every order is equally likely */
    const n=i+1, lim=big-big%n, buf=new Uint32Array(1);
    do crypto.getRandomValues(buf); while(buf[0]>=lim);
    const j=buf[0]%n; [a[i],a[j]]=[a[j],a[i]];
  }
  return a;
}
function showcaseMemberHtml(m){
  const s=showcaseOf(m), open=showcaseOpen(m), d=showcaseDeadline(m);
  const mine=showcasePick(m,me.profileId), held=showcaseHeld(m,me.profileId);
  const seated=!!held;
  const wait=mine?showcaseWaiting(m,mine).indexOf(me.profileId):-1;
  const opt=(k,sub)=>{
    const placed=showcasePlaced(m,k), full=placed.length>=showcasePlaces(m,k);
    const list=showcaseIn(m,k).filter(x=>!placed.some(p=>p.id===x.id)), on=mine===k;
    const names=l=>l.map(x=>x.id===me.profileId?'<b>You</b>':esc(titledName(x))).join(', ');
    return `<div style="flex:1 1 230px;min-width:0;padding:10px 12px;border:${on?2:1}px solid var(--${on?'gold':'line'});border-radius:10px;background:var(--surface)">
      <div><b>${SCN[k].icon} ${SCN[k].title}</b></div>
      <div class="small muted">${sub}</div>
      ${open?(on
        ?`<div class="row" style="margin-top:8px"><b class="grow">✓ You're in the draw</b><button class="btn ghost small" onclick="showcaseLeave('${m.id}')">Withdraw</button></div>`
        :held?'':full?`<div class="small" style="margin-top:8px"><b>All places are taken</b></div>`:`<button class="btn small" style="margin-top:8px" onclick="showcaseJoin('${m.id}','${k}')">${mine?'Switch to ':'Choose '}${SCN[k].one}</button>`):''}
      ${placed.length?`<div class="small" style="margin-top:8px">✅ <b>${placed.length===1?'Has a place':'Have a place'}:</b> ${names(placed)}</div>`:''}
      ${list.length||!placed.length?`<div class="small" style="margin-top:8px"><b>${list.length}</b> ${s.draw?'waiting':'in the draw'}${list.length?': '+names(list):''}</div>`:''}
    </div>`;
  };
  return `<div class="contestbox" style="margin:8px 0;padding:12px;border:1px solid var(--gold);border-radius:10px;background:var(--gold-soft)">
    <div><b>🎭 Showcase meeting</b> — practice for the contests</div>
    <div class="small" style="margin:4px 0 10px">${open
      ?`Choose <b>one role</b> by <b>${esc(fmtDeadline(d))}</b>. If more people choose a role than there are places, a lucky draw decides.`
      :s.draw?'The lucky draw is done.':'Sign-ups are closed. The lucky draw comes next.'}</div>
    ${s.draw&&seated?`<div style="margin-bottom:10px"><b>🎉 You have a place</b> — see your role below.</div>`
      :s.draw&&wait>=0?`<div style="margin-bottom:10px"><b>You're number ${wait+1} on the waiting list</b> for ${SCN[mine].one}. If someone drops out, the next in line gets the place.</div>`:''}
    ${open&&held?`<div style="margin-bottom:10px"><b>You are already ${esc(held)}.</b> One role each, so release it first if you want to choose here.</div>`:''}
    <div style="display:flex;flex-wrap:wrap;gap:10px">
      ${opt('speech',`${s.speeches} place${s.speeches===1?'':'s'}`)}
      ${opt('eval',`${s.speeches*s.evals} places · ${s.evals} for each speech`)}
      ${opt('timer','1 place')}
      ${opt('saa','1 place')}
    </div>
  </div>`;
}
let showcaseBusy=false;
async function showcaseJoin(mid,kind){
  const m=state.meetings.find(x=>x.id===mid); if(!m||showcaseBusy)return;
  if(!showcaseOpen(m)){ toast('Sign-ups for the showcase have closed'); render(); return; }
  if(showcasePlaced(m,kind).length>=showcasePlaces(m,kind)){ toast('All places for this are taken — please choose another role'); render(); return; }
  const held=showcaseHeld(m,me.profileId);
  if(held){ toast(`One role each — you are already ${held}. Release it first.`); return; }
  await showcasePut(m,me.profileId,kind);
  toast(`You're in the draw for ${SCN[kind].one} ✓`);
}
/* one choice each: the old one is taken off before the new one goes on */
async function showcasePut(m,pid,kind){
  const had=SCK.filter(k=>k!==kind&&signedUp(m.id,pid,SHOWCASE[k])), has=signedUp(m.id,pid,SHOWCASE[kind]);
  S.signups=S.signups.filter(x=>!(x.meeting_id===m.id&&x.profile_id===pid&&had.some(k=>x.contest===SHOWCASE[k])));
  if(!has)S.signups.push({meeting_id:m.id,profile_id:pid,contest:SHOWCASE[kind],created_at:new Date().toISOString()});
  showcaseBusy=true; render();
  const job=(async()=>{ for(const k of had)await api.delSignup(m.id,pid,SHOWCASE[k]); if(!has)await api.addSignup(m.id,pid,SHOWCASE[kind]); })().finally(()=>{ showcaseBusy=false; });
  sync(job); try{ await job; }catch(e){}
}
function showcaseLeave(mid){
  const m=state.meetings.find(x=>x.id===mid); if(!m||showcaseBusy)return;
  if(!showcaseOpen(m)){ toast('Sign-ups have closed — ask an officer'); render(); return; }
  for(const k of SCK)if(signedUp(mid,me.profileId,SHOWCASE[k]))showcaseOff(mid,me.profileId,k);
  render(); toast('Withdrawn from the showcase draw');
}
function showcaseOff(mid,pid,kind){
  S.signups=S.signups.filter(x=>!(x.meeting_id===mid&&x.profile_id===pid&&x.contest===SHOWCASE[kind]));
  sync(api.delSignup(mid,pid,SHOWCASE[kind]));
}
/* officer side */
async function showcaseStart(mid){
  if(!fullOnly())return;
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const held=Object.entries(m.assignments||{}).filter(([k,a])=>/^(spk|eval|ttm|tte|timer)\|/.test(k)&&a&&a.memberId).map(([,a])=>(memberById(a.memberId)||{}).name).filter(Boolean);
  if(held.length&&!await appConfirm(`Make this a showcase anyway?\n\nThese members are already booked as speakers, evaluators, Timer or for Table Topics: ${held.join(', ')}. The draw only fills empty places. To keep their turn, press Cancel and use ⏭ Shift bookings first.`,'Make showcase'))return;
  /* the standing SAA fills every empty week by itself; reserving the slot
     keeps it open for the draw (phones on an older version respect it too) */
  m.config={...(m.config||{}),contest:{names:[],deadline:defaultContestDeadline(m)},showcase:{speeches:2,evals:4},
    blockedSlots:[...new Set([...((m.config||{}).blockedSlots||[]),'saa|0'])]};
  if(!m.theme||/Contests?$/.test(m.theme))setTheme(mid,'Showcase Meeting');
  saveMeetingConfig(m);
  if(((m.assignments||{})['saa|0']||{}).memberId)showcaseFreeSaa(mid);
}
/* takes the standing SAA off this one meeting so the draw can fill it */
function showcaseFreeSaa(mid){
  if(!fullOnly())return;
  S.assignments=S.assignments.filter(a=>!(a.meeting_id===mid&&a.slot_key==='saa|0'));
  sync(api.unbook(mid,'saa|0')); rebuild(); render();
}
function showcaseSet(mid,k,v){
  if(!fullOnly())return;
  const m=state.meetings.find(x=>x.id===mid), s=showcaseOf(m); if(!s)return;
  const cfg={...(m.config||{})};
  if(k==='deadline'){ if(!v)return; cfg.contest={names:[],deadline:new Date(v).toISOString()}; }
  if(k==='speeches'||k==='evals')cfg.showcase={...cfg.showcase,[k]:Math.min(k==='evals'?6:5,Math.max(1,Number(v)||1))};
  m.config=cfg; saveMeetingConfig(m);
}
async function showcaseStop(mid){
  if(!fullOnly())return;
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  if(!await appConfirm('Turn this back into a normal meeting?\n\nMembers will book speakers and evaluators the normal way again. Names already drawn keep their slots.','Back to normal'))return;
  const cfg={...(m.config||{})}; delete cfg.contest; delete cfg.showcase;
  cfg.blockedSlots=(cfg.blockedSlots||[]).filter(k=>k!=='saa|0'); m.config=cfg;
  saveMeetingConfig(m); autoFillStanding(); render();
}
async function showcaseAdd(mid,kind,pid){
  if(!isAdmin||showcaseBusy)return;
  const m=state.meetings.find(x=>x.id===mid), mem=memberById(pid); if(!m||!mem)return;
  await showcasePut(m,pid,kind);
  toast(`${mem.name} added to ${SCN[kind].one}`);
}
async function showcaseRemove(mid,kind,pid){
  if(!isAdmin)return;
  const mem=memberById(pid);
  if(!await appConfirm(`Take ${mem?mem.name:'this member'} out of the draw for ${SCN[kind].one}?`,'Remove'))return;
  showcaseOff(mid,pid,kind); render(); toast('Removed');
}
/* First run: closes sign-ups, draws an order for each list and seats people
   from the top. Later runs only fill empty places, from the same order. */
async function showcaseDraw(mid){
  if(!fullOnly())return;
  let m=state.meetings.find(x=>x.id===mid), s=showcaseOf(m); if(!s)return;
  const first=!s.draw, lines=SCK.map(k=>`${SCN[k].title}: ${showcaseIn(m,k).length} in the draw for ${showcasePlaces(m,k)} place${showcasePlaces(m,k)===1?'':'s'}.`).join('\n');
  if(first&&!await appConfirm(`Run the lucky draw now?\n\n${lines}\n\n${showcaseOpen(m)?'This closes the sign-ups. ':''}Everyone can see the result.`,'🎲 Draw'))return;
  m=state.meetings.find(x=>x.id===mid); s=showcaseOf(m);
  const draw={at:(s.draw||{}).at||new Date().toISOString(),had:[...((s.draw||{}).had||[])]}, seats=showcaseSeats(m), placed=[];
  for(const k of SCK){
    const ids=showcaseIn(m,k).map(x=>x.id), old=((s.draw||{})[k]||[]);
    /* someone an officer added after the draw joins at the end */
    draw[k]=[...old,...shuffled(ids.filter(id=>!old.includes(id)))];
  }
  const cfg={...(m.config||{}),showcase:{...m.config.showcase,draw}};
  if(showcaseOpen(m))cfg.contest={names:[],deadline:new Date().toISOString()};
  m.config=cfg; saveMeetingConfig(m);
  for(const k of SCK)for(const key of seats[k]){
    m=state.meetings.find(x=>x.id===mid);
    if(((m.assignments||{})[key]||{}).memberId)continue;
    const next=showcaseWaiting(m,k)[0]; if(!next)break;
    bookLocal(mid,key,next); draw.had.push(next); placed.push(`${SCN[k].icon} ${slotListFor(m).find(x=>x.key===key).label}: ${(memberById(next)||{}).name}`);
  }
  m=state.meetings.find(x=>x.id===mid);
  m.config={...(m.config||{}),showcase:{...m.config.showcase,draw}}; saveMeetingConfig(m);
  await appDialog({msg:(placed.length?(first?'The draw is done':'Empty places filled')+'\n\n'+placed.join('\n'):'No one to place\n\nThere is no empty place, or nobody is waiting.'),cancel:null});
}
function showcaseText(m){
  const s=showcaseOf(m); if(!s)return '';
  const nm=id=>titledName(memberById(id)), at=k=>((m.assignments||{})[k]||{}).memberId;
  let out=`🎭 *Showcase Meeting — ${fmtDate(m.date)}*`;
  if(!s.draw){
    out+=`\n\nChoose one in the app:\n🎤 *Speeches* — ${s.speeches} places\n📝 *Evaluations* — ${s.speeches*s.evals} places (${s.evals} for each speech)\n⏱ *Timer* — 1 place\n🚪 *SAA* — 1 place`
      +`\n\nOne role per person. If more people choose a role than there are places, we will do a lucky draw.`;
    return out+(showcaseOpen(m)?`\n\nChoose by *${fmtDeadline(showcaseDeadline(m))}* 👇\n${APP_URL}`:'\n\nSign-ups are closed. The draw comes next.');
  }
  out+='\n\n🎲 *Lucky draw results*';
  for(let i=0;i<s.speeches;i++){
    out+=`\n\n*Speech ${i+1}:* ${at('spk|'+i)?nm(at('spk|'+i)):'open'}\nEvaluators:`;
    for(let j=0;j<s.evals;j++){ const w=at('eval|'+(i*s.evals+j)); out+=`\n${j+1}. ${w?nm(w):'open'}`; }
  }
  out+=`\n\n⏱ *Timer:* ${at('timer|0')?nm(at('timer|0')):'open'}\n🚪 *SAA:* ${at('saa|0')?nm(at('saa|0')):'open'}`;
  for(const k of SCK){ const w=showcaseWaiting(m,k); if(w.length)out+=`\n\n*Waiting list, ${SCN[k].one}:* ${w.map(nm).join(', ')}`; }
  return out;
}
function showcaseCopy(mid){ const m=state.meetings.find(x=>x.id===mid); if(m)copyText(showcaseText(m),'Showcase message copied — paste it in WhatsApp'); }
function showcaseAdminHtml(m){
  const s=showcaseOf(m); if(!s||!S.signupsOn)return '';
  const open=showcaseOpen(m), seated=showcaseSeated(m), seats=showcaseSeats(m);
  /* places that can really be filled: empty ones with someone in line for them */
  const fill=!s.draw?0:SCK.reduce((n,k)=>n+Math.min(
    seats[k].filter(key=>!((m.assignments||{})[key]||{}).memberId).length,
    showcaseWaiting(m,k).length+showcaseIn(m,k).filter(x=>!seated.has(x.id)&&!(s.draw[k]||[]).includes(x.id)).length),0);
  return `<div class="card sub" style="margin-top:8px;border-color:var(--gold)">
    <div class="row"><b class="grow">🎭 Showcase — members choose, a lucky draw decides</b>
      <button class="btn ghost small" onclick="showcaseCopy('${m.id}')">📋 Copy ${s.draw?'results':'invitation'}</button>
      ${isFull?`<button class="btn ghost small" onclick="showcaseStop('${m.id}')">Back to normal roles</button>`:''}</div>
    ${isFull?`<div class="row small" style="margin-top:8px;flex-wrap:wrap">
      <label class="muted">Speeches</label><input type="number" min="1" max="5" style="width:64px" value="${s.speeches}" onchange="showcaseSet('${m.id}','speeches',this.value)">
      <label class="muted">Evaluators for each speech</label><input type="number" min="1" max="6" style="width:64px" value="${s.evals}" onchange="showcaseSet('${m.id}','evals',this.value)">
      ${s.draw?'':`<label class="muted">Choose by</label><input type="datetime-local" style="width:auto" value="${localInputValue(showcaseDeadline(m)||defaultContestDeadline(m))}" onchange="showcaseSet('${m.id}','deadline',this.value)">`}
      ${s.draw?'<span class="pill done">draw done</span>':open?'<span class="pill done">open</span>':'<span class="pill absent">closed</span>'}
    </div>`:''}
    <div style="display:flex;flex-wrap:wrap;gap:10px 28px;margin-top:10px">
    ${SCK.map(k=>{
      const list=showcaseIn(m,k), inIt=new Set(SCK.flatMap(q=>showcaseIn(m,q)).map(x=>x.id)), wait=showcaseWaiting(m,k);
      const pool=state.members.filter(x=>!x.archived&&!x.external&&x.approved!==false&&!inIt.has(x.id)&&!seated.has(x.id)).sort((a,b)=>a.name.localeCompare(b.name));
      return `<div style="flex:1 1 260px;min-width:0"><b class="small">${SCN[k].icon} ${SCN[k].title}</b> <span class="muted small">(${list.length} for ${showcasePlaces(m,k)} place${showcasePlaces(m,k)===1?'':'s'})</span>
        ${showcasePlaced(m,k).filter(x=>!list.some(l=>l.id===x.id)).map(x=>`<div class="small" style="padding:2px 0">${esc(titledName(x))} <span class="pill done">place</span></div>`).join('')}
        ${list.length?list.map(x=>`<div class="small row" style="padding:2px 0;gap:6px"><span class="grow">${esc(titledName(x))}${seated.has(x.id)?' <span class="pill done">place</span>':wait.includes(x.id)?` <span class="muted">· waiting ${wait.indexOf(x.id)+1}</span>`:''}</span>
          <button class="btn ghost small" style="padding:0 8px" title="Take ${esc(x.name)} out of the draw" onclick="showcaseRemove('${m.id}','${k}','${x.id}')">✕</button></div>`).join(''):showcasePlaced(m,k).length?'':'<div class="small muted">nobody yet</div>'}
        <select class="small" style="width:auto;max-width:100%;margin-top:4px" onchange="if(this.value){showcaseAdd('${m.id}','${k}',this.value);}">
          <option value="">＋ Add a member…</option>${pool.map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>`;
    }).join('')}</div>
    ${isFull?(s.draw
      ?(fill?`<button class="btn small" style="margin-top:12px" onclick="showcaseDraw('${m.id}')">Fill ${fill} empty place${fill===1?'':'s'} from the waiting list</button>`:'')
      :`<button class="btn" style="margin-top:12px" onclick="showcaseDraw('${m.id}')">🎲 Run the lucky draw</button>`):''}
  </div>`;
}
/* officer side */
function contestBtn(m){
  if(!isFull||!S.signupsOn)return '';
  return contestOf(m)||showcaseOf(m)?'':`<button class="btn ghost small" onclick="showcaseStart('${m.id}')" title="Members choose a speech, an evaluation, Timer or SAA, and a lucky draw picks who gets the places">🎭 Make showcase meeting</button> <button class="btn ghost small" onclick="contestStart('${m.id}')" title="Members sign up for contests instead of booking roles">🏆 Make contest meeting</button>`;
}
function contestStart(mid){
  if(!fullOnly())return;
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  m.config={...(m.config||{}),contest:{names:['Table Topics'],deadline:defaultContestDeadline(m),roles:true}};
  saveMeetingConfig(m);
}
function contestSet(mid,k,v){
  if(!fullOnly())return;
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const c={...(contestOf(m)||{names:[],deadline:defaultContestDeadline(m)})};
  if(k==='toggle'){ const s=new Set(c.names); s.has(v)?s.delete(v):s.add(v); c.names=CONTEST_TYPES.filter(t=>s.has(t)).concat([...s].filter(t=>!CONTEST_TYPES.includes(t))); }
  if(k==='deadline'){ if(!v)return; c.deadline=new Date(v).toISOString(); }
  if(k==='roles')c.roles=!!v;
  if(k==='closeNow')c.deadline=new Date().toISOString();
  if(!c.names.length){ toast('Keep at least one contest — or press "Back to normal roles"'); render(); return; }
  m.config={...(m.config||{}),contest:c};
  saveMeetingConfig(m);
}
async function contestStop(mid){
  if(!fullOnly())return;
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  if(!await appConfirm('Turn this back into a normal meeting?\n\nMembers will see the normal roles again. Sign-ups made so far are kept.','Back to normal roles'))return;
  const cfg={...(m.config||{})}; delete cfg.contest; m.config=cfg;
  saveMeetingConfig(m);
}
/* entrants of one contest, MOST JUNIOR FIRST (same rule as the agenda's
   junior-first speakers: Pathways level, then projects in that level);
   sign-up time breaks ties. Rows whose member was deleted are dropped. */
function contestEntrants(mid,name){
  return S.signups.filter(x=>x.meeting_id===mid&&x.contest===name)
    .map(x=>({row:x,mem:memberById(x.profile_id)})).filter(e=>e.mem)
    .sort((a,b)=>juniorFirst(a.mem,b.mem)||(a.row.created_at<b.row.created_at?-1:1));
}
function contestPeople(m){ const c=contestOf(m); if(!c)return 0; return new Set(S.signups.filter(x=>x.meeting_id===m.id&&c.names.includes(x.contest)).map(x=>x.profile_id)).size; }
function levelTag(mem){ const s=seniority(mem); return s.level>=5?'L5':`L${s.level}${s.projects?' · '+s.projects+' proj':''}`; }
function contestListText(m){
  const c=contestOf(m); if(!c)return '';
  const lines=[`🏆 *Contest sign-ups — ${fmtDate(m.date)}*`,`${contestPeople(m)} participant${contestPeople(m)===1?'':'s'} in all`];
  for(const n of c.names){
    const list=contestEntrants(m.id,n).map(e=>titledName(e.mem));
    lines.push(`\n*${n} Contest* (${list.length})`+(list.length?'\n'+list.map((x,i)=>`${i+1}. ${x}`).join('\n'):'\n— nobody yet'));
  }
  return lines.join('\n');
}
function contestCopy(mid){ const m=state.meetings.find(x=>x.id===mid); if(m)copyText(contestListText(m),'Sign-up list copied — paste it in WhatsApp'); }
function contestAdminHtml(m){
  const c=contestOf(m); if(!c||!S.signupsOn)return '';
  const open=contestOpen(m);
  return `<div class="card sub" style="margin-top:8px;border-color:var(--gold)">
    <div class="row"><b class="grow">🏆 Contest meeting — members sign up instead of booking roles</b>
      <button class="btn ghost small" onclick="contestCopy('${m.id}')">📋 Copy sign-ups</button>
      ${isFull?`<button class="btn ghost small" onclick="contestSet('${m.id}','roles',${!contestRolesOn(m)})" title="${contestRolesOn(m)?'Show the normal role slots on this meeting again':'Swap the normal role slots for Contest Chair, Chief Judge, Judges, Timers and Ballot Counters'}">${contestRolesOn(m)?'Use normal role slots':'🎭 Use contest roles'}</button>`:''}
      ${isFull?`<button class="btn ghost small" onclick="contestStop('${m.id}')">Back to normal roles</button>`:''}</div>
    ${isFull?`<div class="row small" style="margin-top:8px;flex-wrap:wrap">
      ${CONTEST_TYPES.concat(c.names.filter(n=>!CONTEST_TYPES.includes(n))).map(t=>`<label style="display:flex;gap:4px;align-items:center;margin-right:10px">
        <input type="checkbox" ${c.names.includes(t)?'checked':''} onchange="contestSet('${m.id}','toggle','${esc(t)}')"> ${esc(t)}${CONTEST_PREPARED.includes(t)?` <span class="muted">(Level ${CONTEST_MIN_LEVEL}+)</span>`:''}</label>`).join('')}
    </div>
    <div class="row small" style="margin-top:8px">
      <label class="muted">Sign-up deadline</label>
      <input type="datetime-local" style="width:auto" value="${localInputValue(c.deadline)}" onchange="contestSet('${m.id}','deadline',this.value)">
      ${open?`<span class="pill done">open</span><button class="btn ghost small" onclick="contestSet('${m.id}','closeNow')">Close now</button>`:'<span class="pill absent">closed</span> <span class="muted">set a later time to reopen</span>'}
    </div>`:`<div class="small" style="margin-top:6px">${c.names.map(n=>esc(n)+' Contest').join(' · ')} — deadline ${esc(fmtDeadline(c.deadline))} ${open?'<span class="pill done">open</span>':'<span class="pill absent">closed</span>'}</div>`}
    <div class="row small" style="margin-top:10px;padding:6px 10px;background:var(--surface2);border-radius:8px">
      <b>👥 ${contestPeople(m)} participant${contestPeople(m)===1?'':'s'}</b>
      <span class="muted">· ${c.names.map(n=>esc(n)+' '+contestEntrants(m.id,n).length).join(' · ')}</span>
      <span class="muted grow" style="text-align:right">most junior first</span>
    </div>
    ${c.names.map(n=>{
      const list=contestEntrants(m.id,n);
      const inIt=new Set(list.map(e=>e.mem.id));
      const pool=state.members.filter(x=>!x.archived&&!x.external&&x.approved!==false&&!inIt.has(x.id)).sort((a,b)=>a.name.localeCompare(b.name));
      return `<div style="margin-top:10px"><b class="small">${esc(n)} Contest</b> <span class="muted small">(${list.length})</span>
        ${list.length?list.map((e,i)=>`<div class="small row" style="padding:2px 0;gap:6px">
          <span class="grow">${i+1}. ${esc(titledName(e.mem))} <span class="muted">· ${esc(levelTag(e.mem))}</span>${!contestEligible(e.mem,n)?` <span class="pill absent" title="Has not completed Level ${CONTEST_MIN_LEVEL} on record">below Level ${CONTEST_MIN_LEVEL}</span>`:''}</span>
          <button class="btn ghost small" style="padding:0 8px" title="Take ${esc(e.mem.name)} off this contest" onclick="contestRemove('${m.id}','${esc(n)}','${e.mem.id}')">✕</button></div>`).join(''):'<div class="small muted">nobody yet</div>'}
        <select class="small" style="width:auto;margin-top:4px" onchange="if(this.value){contestAdd('${m.id}','${esc(n)}',this.value);}">
          <option value="">＋ Add a member to the ${esc(n)} Contest…</option>
          ${pool.map(x=>`<option value="${x.id}">${esc(x.name)}${contestEligible(x,n)?'':' (below Level '+CONTEST_MIN_LEVEL+')'}</option>`).join('')}
        </select></div>`;
    }).join('')}
    <div class="small muted" style="margin-top:8px">Assign the other contest roles (Chief Judge, Timers, Counters…) from the role slots above. Members can't book them on this meeting.</div>
  </div>`;
}

/* ---- anonymous backup speakers ----
   A member can stand by to speak if a speaker drops out. Kept in its own
   table (speaker_backups) whose database rules show a member only their own
   row and officers all of them — so nobody knows who else is on standby, and
   standing by is no easy way out of a real slot. First in = first in line.
   Not on the agenda, the open-roles message, the grid or the points; not
   counted for the 3-week gap (being made a speaker goes through assign(),
   which asks then). */
const isBackup=(mid,pid)=>S.backups.some(b=>b.meeting_id===mid&&b.profile_id===pid);
function backupMemberHtml(m){
  if(!S.backupsOn||!speakersFor(m)||speaksAt(m,me.profileId))return '';
  return isBackup(m.id,me.profileId)
    ?`<div class="row small" style="margin-top:8px;padding:6px 10px;background:var(--good-soft);border-radius:8px">
        <span class="grow">✓ <b>You're a backup speaker</b> for this meeting. Only the officers can see this.</span>
        <button class="btn ghost small" onclick="backupLeave('${m.id}')">Withdraw</button></div>`
    :`<div style="margin-top:10px"><button class="btn ghost backupbtn" onclick="backupJoin('${m.id}')">🙋 Be a backup speaker</button>
        <div class="small muted" style="margin-top:4px">Speak only if someone drops out. Private — only the officers see it.</div></div>`;
}
async function backupJoin(mid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  if(!await appConfirm(`Be a backup speaker for ${fmtDate(m.date)}?\n\nIf a speaker drops out, the officers may ask you to speak — have a speech ready. Only the officers can see that you are a backup.`,'Yes, count me in','Not now'))return;
  if(isBackup(mid,me.profileId))return;   /* a double tap must not add a second row */
  S.backups.push({meeting_id:mid,profile_id:me.profileId,created_at:new Date().toISOString()});
  sync(api.addBackup(mid,me.profileId));
  render(); toast("You're booked as a backup speaker ✓");
}
function backupLeave(mid){
  S.backups=S.backups.filter(b=>!(b.meeting_id===mid&&b.profile_id===me.profileId));
  sync(api.delBackup(mid,me.profileId));
  render(); toast('Withdrawn as backup speaker');
}
function backupAdminHtml(m){
  if(!S.backupsOn)return '';
  const list=S.backups.filter(b=>b.meeting_id===m.id&&!speaksAt(m,b.profile_id))
    .sort((a,b)=>a.created_at<b.created_at?-1:1);
  if(!list.length)return `<div class="small muted" style="margin-top:6px">🙋 No backup speakers yet <span title="Members can volunteer from their booking screen; only officers see the list">(officers only)</span></div>`;
  return `<div class="card sub" style="margin-top:8px"><b class="small">🙋 Backup speakers — officers only, first in line first</b>
    ${list.map((b,i)=>{const mem=memberById(b.profile_id);return `<div class="row small" style="margin-top:4px">
      <span class="grow">${i+1}. ${esc(mem?mem.name:'(member)')} <span class="muted">· ${fmtDate(dstr(new Date(b.created_at)))}</span></span>
      <button class="btn small" onclick="backupPromote('${m.id}','${b.profile_id}')">Make speaker</button>
      <button class="btn ghost small" onclick="backupRemove('${m.id}','${b.profile_id}')" title="Take off the backup list">✕</button></div>`;}).join('')}
  </div>`;
}
async function backupPromote(mid,pid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const empty=slotListFor(m).filter(s=>s.key.startsWith('spk|')&&!((m.assignments||{})[s.key]||{}).memberId);
  const key=(empty.find(s=>slotBlocked(m,s.key))||empty[0]||{}).key;
  if(!key){ toast('No open speaker slot — release one (or add a speaker) first'); return; }
  await assign(mid,key,{value:pid});
  if(speaksAt(state.meetings.find(x=>x.id===mid),pid)){
    S.backups=S.backups.filter(b=>!(b.meeting_id===mid&&b.profile_id===pid));
    sync(api.delBackup(mid,pid)); render();
    const mem=memberById(pid); toast((mem?mem.name:'Backup')+' is now a speaker — let them know');
  }
}
function backupRemove(mid,pid){
  const mem=memberById(pid);
  if(!confirm(`Take ${mem?mem.name:'this member'} off the backup list?`))return;
  S.backups=S.backups.filter(b=>!(b.meeting_id===mid&&b.profile_id===pid));
  sync(api.delBackup(mid,pid)); render();
}
/* Fair-use gaps: at most one booking of a role per member in a set number of
   weeks. The club's call of Sep 2026: speeches 3 weeks, Table Topics Master 6 —
   both changeable in Settings as enthusiasm allows (0 = no limit). A member
   self-booking is blocked with the reason; an officer assigning gets a confirm
   and can override. A held booking counts even if the member ends up absent —
   see the note inside gapConflict. */
/* Every role belongs to a gap GROUP. The named groups get their own dial in
   Settings; every unlisted role (Timer, Grammarian, Camera Master, whatever
   the club adds next) shares the single 'tag' dial. SAA and the Presiding
   Officer are standing appointments that auto-fill weekly — no gap ever.
   Speaker evaluators and the TT Evaluator count as one 'evaluator turn'. */
const GAP_GROUPS={spk:'spk',ttm:'ttm',eval:'eval',tte:'eval',tmod:'tmod',ge:'ge'};
const GAP_EXEMPT=['saa','po'];
function gapGroupOf(role){ return GAP_EXEMPT.includes(role)?null:(GAP_GROUPS[role]||'tag'); }
const ROLE_GAP_DEFAULTS={spk:3,ttm:6,eval:0,tmod:0,ge:0,tag:0};
const ROLE_GAP_NAMES={spk:'speech',ttm:'Table Topics Master turn',eval:'evaluator turn',tmod:'TMOD turn',ge:'General Evaluator turn'};
function roleGapWeeks(role){
  const grp=gapGroupOf(role); if(!grp)return 0;
  const g=state.settings.roleGaps||{};
  return Math.max(0,Number(grp in g?g[grp]:ROLE_GAP_DEFAULTS[grp])||0);
}
function gapConflict(pid,role,date,exceptMid){
  const weeks=roleGapWeeks(role); if(!weeks)return null;
  const grp=gapGroupOf(role);
  /* the shared tag dial sets ONE number, but Timer doesn't block Grammarian —
     within the tag group only the same role conflicts with itself */
  const sameSet=r=>grp==='tag'?r===role:gapGroupOf(r)===grp;
  const win=weeks*7*864e5, want=+new Date(date);
  for(const m of state.meetings){
    if(m.cancelled||m.id===exceptMid)continue;
    if(Math.abs(+new Date(m.date)-want)>=win)continue;
    for(const [k,a] of Object.entries(m.assignments||{}))
      /* an 'absent' booking still counts: the turn was spent the moment the
         slot was held past the release cutoff, speech given or not — the
         club's call of Sep 2026. Officers can unbook someone entirely to
         hand the turn back. */
      if(sameSet(k.split('|')[0])&&a&&a.memberId===pid)return m;
  }
  return null;
}
/* One member, one turn of a role family per MEETING — always on, no dial.
   The weekly gap rule skips the meeting being booked (so a booking can be
   moved between its slots), which left this hole: nothing stopped one person
   taking Evaluator 1 AND Evaluator 2 on the same night. Members are blocked;
   officers get a confirm — a small club sometimes doubles up on purpose. */
function sameMeetingConflict(pid,role,m){
  const grp=gapGroupOf(role); if(!grp)return null;
  const sameSet=r=>grp==='tag'?r===role:gapGroupOf(r)===grp;
  for(const [k,a] of Object.entries((m&&m.assignments)||{}))
    if(sameSet(k.split('|')[0])&&a&&a.memberId===pid&&a.status!=='absent')return k;
  return null;
}
/* Members may release a booking only until the cutoff (default 3 days before
   the meeting — Wednesday for a Saturday club); after that the slot is theirs
   to fill and an officer has to release them. 0 = release any time. */
function releaseCutoffDays(){ const v=state.settings.releaseCutoffDays; return v==null?3:Math.max(0,Number(v)||0); }
function releaseClosed(m){
  const days=releaseCutoffDays(); if(!days)return false;
  return Date.now()>=+parseD(m.date)-days*864e5;
}
function gapMessage(role,clash,date){
  const weeks=roleGapWeeks(role), what=ROLE_GAP_NAMES[gapGroupOf(role)]||'turn at this role';
  const from=dstr(new Date(+new Date(clash.date)+weeks*7*864e5));
  return +new Date(clash.date)<=+new Date(date)
    ?`You have a ${what} on ${fmtDate(clash.date)} — the club spaces these ${weeks} weeks apart, so your next one can be from ${fmtDate(from)}. An officer can make an exception.`
    :`You already have a ${what} booked for ${fmtDate(clash.date)}, within ${weeks} weeks of this meeting. Release that one first, or ask an officer.`;
}
/* Fair-use rule: no speeches in back-to-back meetings. Enforced only on member
   self-booking — admins can still place anyone from the schedule tab (contest
   prep, schedule fixes). Returns the clashing meeting, or null if clear. */
function consecutiveSpeech(mid,pid){
  const ms=state.meetings.filter(x=>!x.cancelled).sort((a,b)=>a.date<b.date?-1:1);
  const i=ms.findIndex(x=>x.id===mid); if(i<0)return null;
  const speaks=m=>m&&Object.entries(m.assignments||{}).some(([k,a])=>k.startsWith('spk|')&&a&&a.memberId===pid);
  return [ms[i-1],ms[i+1]].find(speaks)||null;
}
/* ---- long-format speeches (13+ min advanced projects) take a double slot ----
   Active only once `alter table assignments add column duration_min int;` has
   been run (auto-detected off the loaded rows; demo mode always on). A meeting
   hosting one long speech keeps its last SPEAKER slot free (evaluators stay normal since v91) so the
   agenda still fits 2 hours. Admin assignment ignores all of this. */
const LONG_MIN=13;
function durTracked(){ return DEMO||('duration_min' in ((S.assignments&&S.assignments[0])||{})); }
function bookedCount(m,pre){ return Object.entries(m.assignments||{}).filter(([k,a])=>k.startsWith(pre)&&a&&a.memberId).length; }
function longSpeechIn(m){
  for(const [k,a] of Object.entries(m.assignments||{}))
    if(k.startsWith('spk|')&&a&&a.memberId&&(a.durationMin||0)>=LONG_MIN)return a;
  return null;
}
function openSpkKey(m){
  const s=slotListFor(m).find(s=>s.key.startsWith('spk|')&&!((m.assignments||{})[s.key]||{}).memberId&&!slotBlocked(m,s.key));
  return s?s.key:null;
}
/* Officer-reserved slots (special meetings): members can't book one — the
   officers hand it to someone of their choice from the schedule. Kept in
   meetings.config.blockedSlots, so no migration and it syncs like any other
   meeting change. Blocking only matters while the slot is empty. */
function slotBlocked(m,key){ return showcaseSlot(m,key)||((((m||{}).config||{}).blockedSlots)||[]).includes(key); }
function toggleSlotBlock(mid,key){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const list=new Set((m.config||{}).blockedSlots||[]);
  if(list.has(key))list.delete(key); else list.add(key);
  m.config={...(m.config||{}),blockedSlots:[...list]};
  saveMeetingConfig(m);
}
function longRoomIn(m){ return !longSpeechIn(m)&&bookedCount(m,'spk|')<=speakersFor(m)-2&&!!openSpkKey(m); }
/* one open SPEAKER slot stays blocked for members once the long speech's
   double time is claimed. Evaluator slots stay normal — the club decided
   (Sep 2026) an extra evaluation costs only 2-3 minutes and every evaluator
   turn is practice, so it is not worth holding one back. */
function slotReserved(m,slotKey){
  if(!longSpeechIn(m))return false;
  return slotKey.startsWith('spk|')&&bookedCount(m,'spk|')>=speakersFor(m)-1;
}
async function myBook(mid,key,btn){
  let dur=null;
  {
    const mT=state.meetings.find(x=>x.id===mid);
    if(mT&&slotBlocked(mT,key)){ toast('This role is reserved for this meeting — the officers will assign it.'); return; }
    if(mT&&hiddenFromMembers(mT)&&!actingAdmin()){ toast('This meeting is not open for booking yet.'); render(); return; }
    if(mT&&contestOf(mT)&&S.signupsOn){ toast('This is a contest meeting — the officers assign the roles.'); render(); return; }
    const one=mT?showcaseNoBook(mT,me.profileId):null;
    if(one){ toast(one[0].toUpperCase()+one.slice(1)+'.'); return; }
    const smc=mT?sameMeetingConflict(me.profileId,key.split('|')[0],mT):null;
    if(smc){ toast(`You're already ${roleNameById(ridOf(smc))} in this meeting — one turn of a role per meeting. An officer can double you up if the club needs it.`); return; }
    const gclash=mT?gapConflict(me.profileId,key.split('|')[0],mT.date,mid):null;
    if(gclash){ toast(gapMessage(key.split('|')[0],gclash,mT.date)); return; }
  }
  if(key.startsWith('spk|')){
    const clash=consecutiveSpeech(mid,me.profileId);
    if(clash){ toast(`You're speaking on ${fmtDate(clash.date)} — back-to-back speeches are off so more members get a turn. Pick a later meeting 🙏`); return; }
    const mem=memberById(me.profileId);
    if(durTracked()&&mem&&currentLevel(mem)>=3
       &&await appConfirm('Is this a long speech?\n\nLonger than the standard 5–7 minutes — for example a 10 or 15-minute project.','Yes, it\'s long','No, standard')){
      const v=parseInt(await appPrompt('How many minutes will it be?\n\nFor example 15.','15'),10);
      if(v&&v>=8&&v<=40)dur=v;
      else toast('Length not recognised — booking as a standard speech');
    }
    const m=state.meetings.find(x=>x.id===mid);
    if(m&&(dur||0)>=LONG_MIN&&!longRoomIn(m)){
      /* the visible window plus one: a long speech may jump to the 4th meeting
         even though members only see 3 ahead */
      const alt=memberMeetings(memberHorizon()+1)
        .find(x=>x.id!==mid&&longRoomIn(x)&&!consecutiveSpeech(x.id,me.profileId));
      if(alt&&await appConfirm(`Book it for ${fmtDate(alt.date)} instead?\n\nA ${dur}-minute speech needs a double slot, and ${fmtDate(m.date)} has no room for one.`,'Book '+fmtDate(alt.date))){
        mid=alt.id; key=openSpkKey(alt);
      }else{ toast('No room for a long-format speech in the coming meetings — ask an officer to fit you in.'); return; }
    }else if(m&&(dur||0)<LONG_MIN&&slotReserved(m,key)){
      toast(`${fmtDate(m.date)} hosts a long-format speech, so one slot stays free for the extra time — please pick another meeting.`);
      return;
    }
  }
  /* the tap must never feel dead: the button acknowledges it immediately,
     the server stays the referee for who actually got the slot */
  if(btn){ btn.disabled=true; btn.textContent='Booking…'; }
  const tapId=`'${mid}','${key}'`; pendingTaps.set(tapId,'Booking…');
  try{
    await api.book(mid,key,me.profileId,dur); pendingTaps.delete(tapId);
    /* stamped locally too, so give-way order is right straight away rather than
       only after the next full load (the DB default is authoritative) */
    S.assignments.push({meeting_id:mid,slot_key:key,profile_id:me.profileId,status:'booked',actual_role:null,booked_at:new Date().toISOString(),duration_min:dur});
    rebuild();render();toast((dur||0)>=LONG_MIN?`Booked ✓ — ${dur} min long-format`:'Booked ✓');
  }catch(e){
    pendingTaps.delete(tapId);
    if(String(e.message||'').includes('duplicate')){ toast('Someone just took that slot'); await reload(); }
    else toast('Could not book: '+(e.message||e));
    render();
  }
}
async function myUnbook(mid,key,btn){
  const mR=state.meetings.find(x=>x.id===mid);
  if(mR&&releaseClosed(mR)){
    toast(`Releases for ${fmtDate(mR.date)} closed ${releaseCutoffDays()} day${releaseCutoffDays()>1?'s':''} before the meeting — the role is yours now. If you really can't make it, ask an officer.`);
    return;
  }
  if(btn){ btn.disabled=true; btn.textContent='Releasing…'; }
  const tapId=`'${mid}','${key}'`; pendingTaps.set(tapId,'Releasing…');
  try{
    await api.unbook(mid,key); pendingTaps.delete(tapId);
    S.assignments=S.assignments.filter(a=>!(a.meeting_id===mid&&a.slot_key===key));
    rebuild();render();toast('Released');
  }catch(e){ pendingTaps.delete(tapId); toast('Could not release: '+(e.message||e)); render(); }
}

/* ================= 🤝 MENTORS (Dec 2026) =================
   settings.mentors = {menteeId: mentorId}: one mentor per member, so repeats
   cannot happen, and two people may mentor each other. null = removed. Each
   change saves only its own entry (saveSettingsFields `sub`). Members see
   their own two lines on My Profile; officers edit on Members → 🤝 Mentors. */
function mentorOf(id){
  const v=memberById(((state.settings||{}).mentors||{})[id]);
  return v&&!v.archived&&v.id!==id?v:null;
}
function menteesOf(id){
  return state.members.filter(m=>!m.archived&&(mentorOf(m.id)||{}).id===id).sort((a,b)=>a.name.localeCompare(b.name));
}
function myMentorHtml(id){
  const mentor=mentorOf(id), mentees=menteesOf(id);
  if(!mentor&&!mentees.length)return '';
  return `<div class="sect">
    ${mentor?`<div><b>My mentor:</b> ${esc(mentor.name)}</div>`:''}
    ${mentees.length?`<div><b>My mentee${mentees.length>1?'s':''}:</b> ${mentees.map(m=>esc(m.name)).join(', ')}</div>`:''}
  </div>`;
}
/* always start from the server's list, so two officers never work on old pairs */
async function mentorsOpen(){ memView='mentors'; render(); await refreshSettings(); if(tab==='members'&&memView==='mentors')render(); }
function mentorRow(mem){
  const cur=(mentorOf(mem.id)||{}).id||'';
  const all=state.members.filter(m=>!m.archived&&m.id!==mem.id&&(m.approved||!m.hasAccount)).sort((a,b)=>a.name.localeCompare(b.name));
  const opts=l=>l.map(m=>`<option value="${m.id}" ${m.id===cur?'selected':''}>${esc(m.name)}</option>`).join('');
  const guests=all.filter(m=>m.external);
  return `<div class="mentrow"><span>${esc(mem.name)}</span>
    <select aria-label="Mentor for ${esc(mem.name)}" onchange="mentorSet('${mem.id}',this.value)">
      <option value="">${cur?'No mentor':'Choose a mentor…'}</option>
      ${opts(all.filter(m=>!m.external))}${guests.length?`<optgroup label="From other clubs">${opts(guests)}</optgroup>`:''}
    </select></div>`;
}
function mentorsHtml(){
  const mems=state.members.filter(m=>!m.archived&&!m.external&&(m.approved||!m.hasAccount)).sort((a,b)=>a.name.localeCompare(b.name));
  const none=mems.filter(m=>!mentorOf(m.id));
  const mentors=state.members.map(m=>({m,l:menteesOf(m.id)})).filter(x=>x.l.length).sort((a,b)=>a.m.name.localeCompare(b.m.name));
  return `<p class="small muted" style="margin:0 0 10px">Pick a mentor next to a member's name. It saves by itself, and both see it on My Profile.</p>
    ${none.length?`<div class="card" style="border-color:var(--gold)"><h3 style="margin:0 0 6px">No mentor yet (${none.length})</h3>${none.map(mentorRow).join('')}</div>`:''}
    ${mentors.map(x=>`<div class="card"><h3 style="margin:0 0 6px">${esc(x.m.name)} <span class="muted small">mentors ${x.l.length}</span></h3>${x.l.map(mentorRow).join('')}</div>`).join('')}`;
}
async function mentorSet(id,to){
  const mem=memberById(id), old=mentorOf(id), nu=to?memberById(to):null;
  if(!mem||!actingAdmin()||(to&&(!nu||to===id))){ render(); return; }
  if(old&&!await appConfirm(nu?`Change ${mem.name}'s mentor from ${old.name} to ${nu.name}?`:`Remove ${old.name} as ${mem.name}'s mentor?`,nu?'Change':'Remove')){ render(); return; }
  mentorSave({[id]:nu?nu.id:null},nu?`${nu.name} now mentors ${mem.name}`:`${mem.name} has no mentor now`);
}
function mentorSave(patch,msg){
  const before=state.settings.mentors||{}, ids=Object.keys(patch);
  state.settings.mentors={...before,...patch}; S.settings=state.settings;
  saveSettingsFields(['mentors'],{mentors:ids},ok=>{
    if(ok){ if(msg)toast(msg); return; }
    /* not saved: put the old pair back on screen, never show a pair that is not real */
    const back={...(state.settings.mentors||{})}; for(const k of ids)back[k]=before[k]||null;
    state.settings.mentors=back; S.settings=state.settings; render();
    toast('Not saved. Check your internet and try again, or ask the full admin.');
  });
  render();
}
/* a duplicate entry was merged away: its pairs move to the entry that stays */
function mentorMerge(fromId,intoId){
  const map=state.settings.mentors||{}, patch={};
  for(const [k,v] of Object.entries(map))if(v===fromId&&k!==fromId)patch[k]=k===intoId?null:intoId;
  if(map[fromId]){ patch[fromId]=null; if(!map[intoId]&&map[fromId]!==intoId)patch[intoId]=map[fromId]; }
  if(Object.keys(patch).length)mentorSave(patch);
}

/* ================= 🌱 private speaking path =================
   The page itself is path.js, imported only for people who have a path. This
   part finds out whether there is one: at once if this device had one last
   time, otherwise well after the app has opened, so nobody waits for it.
   Not in the device snapshot, on purpose. */
let pathUI=null, pathKind='', pathOn=false, pathP=null, pathWho=null;   /* pathKind: o = my own, c = I help someone */
const pathKey=()=>'path:'+(me?me.profileId:'');
function pathTab(){ return pathKind.includes('o')?[['path','🌱 My Path']]:pathKind.includes('c')&&actingAdmin()?[['path','🌱 Path']]:[]; }
function pathBoot(){
  if(pathWho===me.profileId)return;
  pathWho=me.profileId; pathUI=null; pathKind=''; pathOn=false; pathP=null;
  try{ pathKind=localStorage.getItem(pathKey())||''; }catch(e){}
  if(pathKind)pathCheck(); else setTimeout(pathCheck,4000);
}
function pathCheck(){
  if(!me)return Promise.resolve();
  if(pathP)return pathP;
  const who=me.profileId;
  const p=pathP=(async()=>{
    try{
      const app=document.querySelector('script[src*="app.js"]');
      const file=()=>import((app?app.src:'./app.js').replace('app.js','path.js'));
      const early=pathKind&&!pathUI?file().catch(()=>null):null;   /* page and data side by side */
      const rows=await api.pathLoad();
      if(!me||me.profileId!==who||!rows)return;
      pathOn=true;
      const kind=(rows.some(x=>x.profile_id===who)?'o':'')+(rows.some(x=>x.coach_id===who)?'c':''), was=pathKind;
      if(kind&&!pathUI){
        const mod=(await early)||await file();
        if(!me||me.profileId!==who)return;
        pathUI=mod.default({api,esc,toast,fmtDate,tool:PRACTICE_TOOL_URL,today:todayStr,me:()=>me,member:memberById,
          meetings:()=>state.meetings,roleName:roleNameById,roleKey:gameRoleKey,helping:actingAdmin,
          bookTab:()=>actingAdmin()?'schedule':'book',confirm:appConfirm,render:()=>{ if(tab==='path')render(); },changed:()=>{ pathP=null; return pathCheck(); }});
      }
      if(pathUI&&!pathUI.busy())pathUI.set(rows);
      pathKind=kind;
      try{ kind?localStorage.setItem(pathKey(),kind):localStorage.removeItem(pathKey()); }catch(e){}
      if((entered||painted)&&state&&(tab==='path'||kind!==was))renderLive();
    }catch(e){ /* offline: try again when the tab is opened */ }
  })().finally(()=>{ if(pathP===p)pathP=null; });
  return p;
}
async function pathStart(pid){
  const mem=memberById(pid); if(!mem||!fullOnly())return;
  if(!await appConfirm(`Start a speaking path for ${mem.name}?\n\nThey get a "My Path" page with steps, points and badges. Only the two of you can see it.`,'Start'))return;
  try{ await api.pathStart(pid,me.profileId,todayStr()); pathP=null; await pathCheck(); setTab('path'); toast('Path started'); }
  catch(e){ toast(e.code==='23505'?`${mem.name} already has a path.`:'Could not start: '+(e.message||e)); }
}

/* ================= MEMBER: own profile ================= */
function lvlChipsFor(cl){
  return `<span class="lvl">${[1,2,3,4,5].map(l=>`<span class="${l<=cl?'done':''}">${l}</span>`).join('')}</span>`;
}
function lvlChips(mem){ return lvlChipsFor(currentLevel(mem)); }
function pathSummary(mem){
  const ps=memPaths(mem);
  if(!ps.length)return '<span class="muted small">no path set</span>';
  return ps.map(pe=>`<span class="chip ${pe.done?'good':''}">${esc(pe.name)} ${pe.done?'🎓':'L'+pathLevel(mem,pe)}</span>`).join('');
}
/* Pathways editor — used on the admin member card and on My Profile */
function pathsBlock(mem){
  const ps=memPaths(mem);
  const rows=ps.map((pe,i)=>{
    const lv=pathLevel(mem,pe);
    return `<div class="row small" style="padding:5px 0;border-bottom:1px dashed var(--line)">
      <b class="grow" style="min-width:150px">${esc(pe.name)}</b>
      ${pe.done?'<span class="pill done">completed 🎓</span>':lvlChipsFor(lv)}
      ${pe.done?'':`
        <label class="muted">start level</label>
        <input type="number" min="0" max="5" value="${pe.baseLevel||0}" onchange="pathField('${mem.id}',${i},'baseLevel',Number(this.value))">
        <label class="muted">projects in L${Math.min(lv+1,5)}</label>
        <input type="number" min="0" max="9" value="${pe.projectsDone||0}" onchange="pathField('${mem.id}',${i},'projectsDone',Number(this.value))">`}
      <button class="btn ghost small" onclick="pathToggleDone('${mem.id}',${i})">${pe.done?'reopen':'mark completed 🎓'}</button>
      <button class="btn ghost small" onclick="pathDel('${mem.id}',${i})">✕</button>
    </div>`;
  }).join('')||'<div class="muted small">no pathway yet</div>';
  const avail=PATHS.filter(p=>!ps.some(x=>x.name===p));
  return `<div class="sect"><h3>Pathways <span class="muted small">(a member can work more than one)</span></h3>
    ${rows}
    ${avail.length?`<div class="row" style="margin-top:8px">
      <select id="np-${mem.id}" style="width:auto">${avail.map(p=>`<option>${p}</option>`).join('')}</select>
      <button class="btn small" onclick="pathAdd('${mem.id}')">＋ Add pathway</button>
    </div>`:''}
  </div>`;
}
function pathsUpdate(memId,fn){
  const mem=memberById(memId); if(!mem)return;
  const paths=JSON.parse(JSON.stringify(memPaths(mem)));
  fn(paths);
  const p=S.profiles.find(p=>p.id===memId); if(p)p.paths=paths;
  sync(api.updateProfile(memId,{paths}));
  rebuild(); render(); keepOpen(memId);
}
function pathAdd(memId){
  const sel=document.getElementById('np-'+memId); if(!sel||!sel.value)return;
  pathsUpdate(memId,ps=>ps.push({name:sel.value,baseLevel:0,projectsDone:0,done:false}));
  toast('Pathway added');
}
function pathDel(memId,i){
  const mem=memberById(memId); const pe=memPaths(mem)[i]; if(!pe)return;
  if(!confirm('Remove "'+pe.name+'" from '+mem.name+'? Recorded level completions stay in their history.'))return;
  pathsUpdate(memId,ps=>ps.splice(i,1));
}
function pathField(memId,i,k,v){ pathsUpdate(memId,ps=>{ if(ps[i])ps[i][k]=v; }); }
function pathToggleDone(memId,i){
  pathsUpdate(memId,ps=>{ if(ps[i])ps[i].done=!ps[i].done; });
  toast('Pathway status updated');
}
/* The offline cache keeps every ?v=NN ever fetched. Keep the two newest
   versions — the current one plus one older, which is the blank-screen safety
   net the service worker falls back to when a connection drops mid-update —
   and drop the rest. Best-effort, long after entry, never in a tap path. */
async function pruneSwCache(){
  try{
    if(!('caches' in window))return;
    const c=await caches.open('rtc-runtime-v1');
    const keys=await c.keys();
    const vers=[...new Set(keys.map(r=>(r.url.match(/[?&]v=(\d+)/)||[])[1]).filter(Boolean).map(Number))]
      .sort((a,b)=>b-a);
    const keep=new Set(vers.slice(0,2));
    for(const r of keys){
      const m=r.url.match(/[?&]v=(\d+)/);
      if(m&&!keep.has(Number(m[1])))await c.delete(r);
    }
  }catch(e){}
}
/* ---- meeting alerts (web push) ----
   Subscribing happens here, on an explicit tap; the pings themselves are sent
   by the 'notify' Edge Function when voting opens or an announcement posts.
   Everything is per-device: turning alerts on on a phone says nothing about
   the same member's laptop. */
const VAPID_PUBLIC='BEITKyGJbqazhs08cMsHeqFTTIsxgmfGbqDIFh2ZQShq0kGsN_IgGk7br7AwqQcu0iEa8xjRX6gkePOUvoASdEo';
let pushState='off';
function pushSupported(){ return !DEMO&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window; }
function b64ToU8(s){
  const pad='='.repeat((4-s.length%4)%4);
  const raw=atob((s+pad).replace(/-/g,'+').replace(/_/g,'/'));
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
async function pushInit(){
  if(!pushSupported())return;
  try{
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.getSubscription();
    pushState=sub?'on':'off';
  }catch(e){}
}
async function pushEnable(){
  if(!pushSupported()){ toast('This browser does not support alerts'); return; }
  try{
    const perm=await Notification.requestPermission();
    if(perm!=='granted'){ toast('Alerts stay off — permission was not given'); return; }
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToU8(VAPID_PUBLIC)});
    const j=sub.toJSON();
    await api.savePushSub({endpoint:sub.endpoint,profile_id:me.profileId,keys:{p256dh:j.keys.p256dh,auth:j.keys.auth}});
    pushState='on'; render(); toast('🔔 Meeting alerts are on for this device');
  }catch(e){ toast('Could not turn alerts on: '+(e.message||e)); }
}
async function pushDisable(){
  try{
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.getSubscription();
    if(sub){ try{ await api.deletePushSub(sub.endpoint); }catch(e){} await sub.unsubscribe(); }
    pushState='off'; render(); toast('Alerts are off for this device');
  }catch(e){ toast('Could not turn alerts off: '+(e.message||e)); }
}
function pushCardHtml(){
  if(DEMO)return `<div class="card sub"><b>🔔 Meeting alerts</b> <span class="muted small">— not available in the sandbox.</span></div>`;
  if(!pushSupported())return '';
  return `<div class="card sub"><div class="row">
    <span class="grow"><b>🔔 Meeting alerts</b><br>
      <span class="small muted">A ping when voting opens and when the club posts an announcement. Applies to this device only.</span></span>
    ${pushState==='on'
      ?`<button class="btn ghost small" onclick="pushDisable()">🔕 Turn off</button>`
      :`<button class="btn small" onclick="pushEnable()">Turn on</button>`}
  </div></div>`;
}
function viewMe(){
  const mem=memberById(me.profileId);
  if(!mem)return `<div class="empty">Profile not found.</div>`;
  const {h,abs}=roleHistory();
  const hist=h[mem.id]||{};
  const roleChips=Object.entries(hist).sort((a,b)=>b[1]-a[1]).map(([r,c])=>`<span class="chip">${esc(r)} ×${c}</span>`).join('')||`<span class="muted small">no roles completed yet</span>`;
  const myBookings=[];
  for(const m of upcomingMeetings())
    for(const [key,a] of Object.entries(m.assignments||{}))
      if(a&&a.memberId===mem.id)myBookings.push(`${fmtDate(m.date)} — ${roleNameById(key.split('|')[0])}`);
  return `<h2>My profile</h2>
  ${pushCardHtml()}
  <div class="card">
    <div class="row"><span class="mname">${esc(mem.name)}</span> ${isDTM(mem)?'<span class="pill dtm" title="Distinguished Toastmaster — the agenda calls you DTM">🎖 DTM</span>':''} ${pathSummary(mem)}</div>
    ${isDTM(mem)?`<p class="small muted" style="margin:6px 0 0">🎖 Distinguished Toastmaster — agendas and club messages call you <b>${esc(titledName(mem))}</b>.</p>`:''}
    <div class="row" style="margin-top:10px">
      <div><label class="small muted">My name (as it appears on agendas)</label><br>
        <input type="text" value="${esc(mem.name)}" style="max-width:240px" onchange="meSet('name',this.value)"></div>
      <div><label class="small muted">🎂 Birthday (optional — the club will wish you)</label><br>
        ${bdaySelects(mem.id,mem.birthday)}</div>
    </div>
    ${myMentorHtml(mem.id)}
    ${pathsBlock(mem)}
    <div class="sect"><h3>Level completions</h3>
      ${(mem.awards||[]).map(a=>`<span class="chip gold">${a.path?esc(a.path)+' · ':''}Level ${esc(a.level)} · ${fmtDate(a.date)}</span>`).join('')||'<span class="muted small">none recorded yet — completions are recorded by the officers</span>'}
    </div>
    <div class="sect"><h3>My goals</h3>
      ${(mem.goals||[]).map(g=>`<div class="row small" style="padding:2px 0">
        <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" ${g.done?'checked':''} onchange="meGoalToggle('${g.id}',this.checked)">
        <span style="${g.done?'text-decoration:line-through;color:var(--muted)':''}">${esc(g.text)}</span></label>
        <button class="btn ghost small" onclick="meGoalDel('${g.id}')">✕</button></div>`).join('')||'<div class="muted small">no goals yet</div>'}
      <div class="row" style="margin-top:6px">
        <input type="text" id="meGoal" placeholder="e.g. Finish Level 1 by December" class="grow" style="max-width:340px">
        <button class="btn small" onclick="meGoalAdd()">Add goal</button>
      </div>
    </div>
    <div class="sect"><h3>My upcoming bookings</h3>
      ${myBookings.map(b=>`<div class="small">${b}</div>`).join('')||'<div class="muted small">nothing booked — grab a slot on the Book a Role tab!</div>'}
    </div>
    <div class="sect"><h3>💡 Suggestions for the club</h3>
      <p class="small muted">Anything that would make club life better — an idea, a gripe, a request. Officers read every one and you'll see what happened to it here.</p>
      <textarea id="sugText" rows="2" placeholder="e.g. Could we start Table Topics a bit earlier?" style="width:100%;max-width:520px"></textarea>
      <div class="row" style="margin-top:6px">
        <label class="small"><input type="checkbox" id="sugAnon"> Hide my name in the officers' list</label>
        <button class="btn small" onclick="sugAdd()">Send to officers</button>
      </div>
      ${mySuggestionsHtml(mem.id)}
    </div>
    <div class="sect"><details><summary class="small muted" style="cursor:pointer">🩺 Session activity — open this if the app signed you out</summary>
      <p class="small muted" style="margin:6px 0">Nothing here is shared automatically. If you were signed out unexpectedly,
        copy this and send it to an officer — it says whether you were signed out or just lost connection.</p>
      <pre class="small" style="max-height:180px;overflow:auto;background:var(--surface2);padding:8px;border-radius:6px;white-space:pre-wrap">${esc(authLogText())||'nothing recorded yet'}</pre>
      <button class="btn ghost small" onclick="copyText(authLogText(),'Session activity copied')">Copy</button>
    </div>
    <div class="sect"><h3>🔑 Password</h3>
      <div class="row">
        <div class="pwwrap" style="max-width:240px;flex:1">
          <input type="password" id="meNewPw" autocomplete="new-password" minlength="6" placeholder="New password (min 6)">
          <button type="button" class="pweye" id="meNewPwEye" aria-label="Show password" aria-pressed="false" title="Show password">👁</button>
        </div>
        <button class="btn small" onclick="meChangePw()">Change password</button>
      </div>
    </div>
    <div class="sect"><h3>Roles I've completed</h3>${roleChips}
      ${abs[mem.id]?`<div class="small muted" style="margin-top:4px">absences: ${abs[mem.id]}</div>`:''}</div>
  </div>`;
}
async function meChangePw(){
  const inp=document.getElementById('meNewPw'); if(!inp)return;
  const pw=inp.value;
  if(pw.length<6){ toast('Please use at least 6 characters'); return; }
  try{ await api.updatePassword(pw); inp.value=''; toast('Password changed'); }
  catch(e){ toast('Could not change it: '+(e.message||e)); }
}
function meSet(k,v){
  const mem=memberById(me.profileId); if(!mem)return;
  if(k==='name'){ v=String(v).trim(); if(!v){toast('Name cannot be empty');render();return;} }
  mem[k]=v;
  const p=S.profiles.find(p=>p.id===me.profileId);
  const col={path:'path',projectsDone:'projects_done',birthday:'birthday',name:'name'}[k];
  if(p&&col)p[col]=v;
  sync(api.updateProfile(me.profileId,{[col]:v}));
  if(k==='name'){ me.name=v; toast('Name updated'); }
  render();
}
/* birthday month/day selects, shared by My Profile and admin member cards */
const MD_MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function bdaySelects(pid,val){
  const [mm,dd]=(val||'').split('-');
  return `<select id="bm-${pid}" style="width:auto" onchange="bdaySet('${pid}')"><option value="">— month —</option>
      ${MD_MONTHS.map((n,i)=>{const v=String(i+1).padStart(2,'0');return `<option value="${v}" ${mm===v?'selected':''}>${n}</option>`;}).join('')}</select>
    <select id="bd-${pid}" style="width:auto" onchange="bdaySet('${pid}')"><option value="">— day —</option>
      ${Array.from({length:31},(_,i)=>{const v=String(i+1).padStart(2,'0');return `<option value="${v}" ${dd===v?'selected':''}>${i+1}</option>`;}).join('')}</select>`;
}
function bdaySet(pid){
  const m=document.getElementById('bm-'+pid).value,d=document.getElementById('bd-'+pid).value;
  if((m&&!d)||(!m&&d))return;   /* half-chosen: wait for the other select — saving now would re-render and wipe it */
  const v=(m&&d)?m+'-'+d:null;
  if(pid===me.profileId)meSet('birthday',v);
  else setMem(pid,'birthday',v);
  toast(v?'Birthday saved 🎂':'Birthday cleared');
}
async function meGoalAdd(){
  const inp=document.getElementById('meGoal'); const text=inp.value.trim(); if(!text)return;
  try{ const row=await api.addGoal({profile_id:me.profileId,text}); S.goals.push(row); rebuild();render(); }
  catch(e){ toast('Could not save goal'); }
}
function meGoalToggle(id,done){ const g=S.goals.find(g=>g.id===id); if(g)g.done=done; sync(api.updGoal(id,{done})); rebuild();render(); }
function meGoalDel(id){ S.goals=S.goals.filter(g=>g.id!==id); sync(api.delGoal(id)); rebuild();render(); }

/* Standing roles: SAA and Presiding Officer stay the same unless changed.
   The latest booked value propagates into EMPTY slots of upcoming meetings. */
function autoFillStanding(){
  if(!isAdmin)return;
  const t=todayStr();
  const ms=state.meetings.filter(m=>!m.cancelled).sort((a,b)=>a.date<b.date?-1:1);
  let changed=false;
  /* SAA and PO are standing by nature; any other role the club marks
     📌 standing in Settings (e.g. Camera Master) propagates the same way:
     whoever held it last fills every empty upcoming slot until changed */
  const standing=['saa','po',
    ...state.settings.roles.filter(r=>r.standing&&r.id!=='saa'&&r.id!=='po').map(r=>r.id)];
  for(const rid of standing){
    if(!state.settings.roles.some(r=>r.id===rid))continue;
    const key=rid+'|0';
    let src=null;
    /* whoever the draw made SAA for a showcase is SAA that day only */
    for(const m of ms)if(m.assignments[key]&&m.assignments[key].memberId&&!showcaseSlot(m,key))src=m;
    if(!src)continue;
    const pid=src.assignments[key].memberId;
    if(!memberById(pid)||memberById(pid).archived)continue;
    for(const m of ms){
      if(m.date<t)continue;
      if(m.assignments[key]&&m.assignments[key].memberId)continue;
      if(slotBlocked(m,key))continue;   /* an officer-reserved slot (a locked joint meeting) stays empty */
      S.assignments.push({meeting_id:m.id,slot_key:key,profile_id:pid,status:'booked',actual_role:null});
      sync(api.adminAssign(m.id,key,pid));
      changed=true;
    }
  }
  if(changed)rebuild();
}
/* ================= ADMIN: schedule ================= */
function memberOptions(sel){
  const mem=state.members.filter(m=>!m.archived&&!m.external);
  const ext=state.members.filter(m=>!m.archived&&m.external);
  let o=`<option value="">— open —</option>`;
  o+=mem.map(m=>`<option value="${m.id}" ${m.id===sel?'selected':''}>${esc(m.name)}</option>`).join('');
  if(ext.length)o+=`<optgroup label="External guests">`+ext.map(m=>`<option value="${m.id}" ${m.id===sel?'selected':''}>${esc(m.name)} (${esc(m.homeClub||'guest')})</option>`).join('')+`</optgroup>`;
  o+=`<option value="__addguest">＋ Add external guest…</option>`;
  return o;
}
function viewSchedule(){
  const up=upcomingMeetings(ADMIN_HORIZON);
  let html=`<h2>Next ${up.length} meeting${up.length===1?'':'s'} — book roles</h2>
  <p class="small muted" style="margin:-6px 0 10px">Members see the next ${memberHorizon()} of these; you see further ahead so bookings can be moved between meetings.</p>
  ${lastMove?`<div class="warnline">⏩ Moved <b>${esc(lastMove.label)}</b> forward.
    <button class="btn ghost small" onclick="undoMove()">↩ Undo</button></div>`:''}
  ${shiftPanelHtml()}`;
  for(const m of up)html+=meetingBookingCard(m);
  const needReview=pastMeetings().filter(m=>!m.reviewed);
  html+=`<h2>Past meetings — confirm what happened</h2>
  <div class="row small" style="margin-bottom:8px">
    <span class="muted">Backfill history:</span>
    <input type="date" id="pastDate" style="width:auto" max="${todayStr()}">
    <button class="btn ghost small" onclick="addPastMeeting()">＋ Add past meeting</button>
  </div>
  <p class="small muted">Booked roles count as <b>completed automatically</b> once the meeting date passes. Use “Edit / add role players” to fill or correct any past meeting, mark absences, then mark it reviewed.</p>`;
  if(!needReview.length)html+=`<div class="empty">Nothing waiting for review.</div>`;
  for(const m of needReview.slice(0,12))html+=meetingReviewCard(m);
  const reviewed=pastMeetings().filter(m=>m.reviewed);
  if(reviewed.length){
    html+=`<details class="card sub"><summary class="small" style="cursor:pointer">Reviewed meetings (${reviewed.length})</summary>`;
    for(const m of reviewed.slice(0,10))html+=meetingReviewCard(m,true);
    html+=`</details>`;
  }
  return html;
}
function meetingBookingCard(m){
  const slots=slotListFor(m);
  /* Only slots this meeting actually has. Dropping the speaker count or turning
     Table Topics off hides a slot but can leave its booking behind, and counting
     those made one booking look like two. */
  const live=new Set(slots.map(s=>s.key));
  const counts={};
  for(const [key,a] of Object.entries(m.assignments||{})){
    if(!a||!a.memberId||!live.has(key))continue;
    if(UNTRACKED_ROLES.includes(key.split('|')[0]))continue;  /* SAA/PO alongside another role is normal */
    counts[a.memberId]=(counts[a.memberId]||0)+1;
  }
  const dupes=Object.entries(counts).filter(([,c])=>c>1).map(([id])=>memberById(id)?.name).filter(Boolean);
  const filled=Object.entries(m.assignments||{}).filter(([k,a])=>a&&a.memberId&&live.has(k)).length;
  /* surfaced rather than silently ignored: they come back if the slot returns */
  const orphans=Object.entries(m.assignments||{})
    .filter(([k,a])=>a&&a.memberId&&!live.has(k))
    .map(([k,a])=>({key:k,name:(memberById(a.memberId)||{}).name||'?'}));
  const nSpk=speakersFor(m);
  return `<div class="card">
    <div class="row">
      <div class="grow"><h3 style="margin:0">${fmtDate(m.date)}</h3>
        <span class="small muted">${filled}/${slots.length} roles filled${ttOn(m)?'':' · <b>Speakathon (no Table Topics)</b>'}</span>${hiddenFromMembers(m)?' <span class="pill absent" title="Members cannot see or book this meeting">🙈 hidden from members</span>':''}</div>
      <input type="text" style="max-width:220px" placeholder="Meeting theme (optional)" ${contestOf(m)?'readonly title="On a contest day the theme is the contests"':''} value="${esc(m.theme)}" onchange="setTheme('${m.id}',this.value)">
      <button class="btn ghost small" onclick="copyOpenRoles('${m.id}')" title="Copy a WhatsApp message listing this meeting's open roles">📋 Open roles</button>
      <button class="btn ghost small" onclick="copyRolePlayers('${m.id}')" title="Copy a WhatsApp message listing who has which role, with speakers asked to send their evaluation forms">📣 Role list</button>
      <button class="btn ghost small" onclick="cancelMeeting('${m.id}')">Cancel meeting</button>
      ${isFull?`<button class="btn ghost small" onclick="shiftOpen('${m.id}')" title="This meeting becomes a special one: move its bookings forward to later meetings">⏭ Shift bookings…</button>`:''}
      ${specialBtn(m)}
      ${contestBtn(m)}
      ${isFull?`<button class="btn ghost small" onclick="toggleHidden('${m.id}')" title="${hiddenFromMembers(m)?'Members cannot see this meeting — show it again':'Hide this meeting from members until you are ready'}">${hiddenFromMembers(m)?'👁 Show to members':'🙈 Hide from members'}</button>`:''}
    </div>
    <div class="row small" style="${contestRolesOn(m)||showcaseOf(m)?'display:none;':''}margin-top:8px;padding:6px 10px;background:var(--surface2);border:1px solid var(--line);border-radius:8px">
      <span class="muted">This meeting:</span>
      <span>🎤 Speakers <button class="btn ghost small" onclick="spkDelta('${m.id}',-1)" ${nSpk<=0?'disabled':''}>−</button>
        <b>&nbsp;${nSpk}&nbsp;</b><button class="btn ghost small" onclick="spkDelta('${m.id}',1)" ${nSpk>=8?'disabled':''}>＋</button>
        <span class="muted">(evaluator slots follow)</span></span>
      <label style="display:flex;gap:6px;align-items:center;margin-left:14px">
        <input type="checkbox" ${ttOn(m)?'checked':''} onchange="setMeetingTT('${m.id}',this.checked)"> 🗣 Table Topics
      </label>
      <label style="display:flex;gap:6px;align-items:center;margin-left:14px"
             title="Run the Prepared Speech Session before Table Topics on the agenda">
        <input type="checkbox" ${speechFirstOn(m)?'checked':''} onchange="setMeetingOrder('${m.id}',this.checked)"> 🔁 Speeches first
      </label>
      <label style="display:flex;gap:6px;align-items:center;margin-left:14px"
             title="The agenda generates the Educational Session block for this meeting — it survives Fill from bookings">
        <input type="checkbox" ${eduOn(m)?'checked':''} onchange="setMeetingEdu('${m.id}',this.checked)"> 🎓 Educational session
      </label>
    </div>
    <div class="row small wodrow" style="${noWod(m)?'display:none;':''}margin-top:6px">
      <label class="muted">📖 Word of the Day</label>
      <input type="text" class="wod-word" placeholder="word" value="${esc((m.wod||{}).word||'')}" onchange="setWod('${m.id}','word',this.value)">
      <input type="text" class="grow wod-def" placeholder="meaning" value="${esc((m.wod||{}).def||'')}" onchange="setWod('${m.id}','def',this.value)">
      <input type="text" class="grow wod-sent" placeholder="example sentence" value="${esc((m.wod||{}).sent||'')}" onchange="setWod('${m.id}','sent',this.value)">
      <span class="muted">(the meeting's Grammarian can also set this; TMOD can set the theme)</span>
    </div>
    <div class="grid-roles">
      ${slots.map(s=>{
        const a=(m.assignments||{})[s.key];
        const rid=ridOf(s.key);
        const canDefer=deferrable(rid)&&a&&a.memberId;
        /* surface the queue: whoever gives way first for this role, and when
           each booking was made (blank until booked_at exists in the table) */
        const group=canDefer?bookingsByGiveWay(m,rid):[];
        const isNext=group.length>1&&group[0].key===s.key;
        const at=canDefer?bookedAt(m.id,s.key):null;
        const when=at?`booked ${new Date(at).toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}`
                     :'booking time not recorded yet';
        const drawn=showcaseSlot(m,s.key), blocked=!drawn&&slotBlocked(m,s.key);
        return `<div class="slot"><label>${esc(s.label)}${extraCtl(m,s)}${specialCtl(m,s)}${(a&&(a.durationMin||0)>=LONG_MIN)?` <span class="pill other" title="long-format speech — one speaker slot fewer this meeting">⏱ ${a.durationMin}m</span>`:''}${blocked?` <span class="pill absent" title="Members cannot book this slot — you assign it from the dropdown">🚫 reserved</span>`:''}${isNext?` <span class="pill other" title="Booked last of the ${esc(roleNameById(rid))}s — gives way first">gives way</span>`:''}${canDefer&&isFull?`
            <button class="btn ghost small" style="float:right;padding:0 6px"
              title="Move to a later meeting — ${esc(when)}" onclick="deferBooking('${m.id}','${s.key}')">⏩</button>`:''}${!(a&&a.memberId)&&!drawn?`
            <button class="btn ghost small" style="float:right;padding:0 6px"
              title="${blocked?'Unreserve — members can book it again':'Reserve for a special meeting — members cannot book it; you assign it from the dropdown'}"
              onclick="toggleSlotBlock('${m.id}','${s.key}')">${blocked?'🔓':'🚫'}</button>`:''}</label>
          <select ${canDefer?`title="${esc(when)}"`:''} onchange="assign('${m.id}','${s.key}',this)">${memberOptions(a&&a.memberId)}</select></div>`;
      }).join('')}
    </div>
    ${dupes.length?`<div class="warnline">⚠ Double-booked in this meeting: ${dupes.map(esc).join(', ')}</div>`:''}
    ${orphans.length?`<div class="warnline">📎 Booked on ${orphans.length} slot${orphans.length>1?'s':''} this meeting no longer has:
      ${orphans.map(o=>esc(o.name)+' ('+esc(roleNameById(ridOf(o.key)))+')').join(', ')}
      <button class="btn ghost small" onclick="releaseOrphans('${m.id}')">Release</button></div>`:''}
    ${contestAdminHtml(m)}
    ${showcaseAdminHtml(m)}
    ${nSpk&&!showcaseOf(m)?backupAdminHtml(m):''}
  </div>`;
}
/* Attendance is opt-out: everyone is present until someone says otherwise, so
   an unreviewed meeting never quietly records the whole club as missing. */
function attendanceHtml(m){
  const optIn=attendOptIn(m), newRule=m.date>=ATTEND_OPTIN_FROM;
  const roster=(newRule?attendRoster(m):state.members.filter(x=>!x.archived&&!x.external))
    .sort((a,b)=>a.name.localeCompare(b.name));
  const away=newRule?roster.filter(x=>isAbsent(m,x.id)).map(x=>x.id):absentList(m);
  return `<details class="card sub" style="margin-top:8px" ${away.length&&(!newRule||!m.reviewed)?'open':''}>
    <summary class="small" style="cursor:pointer"><b>🙋 Attendance</b>
      ${newRule?`<span class="pill done">${roster.length-away.length} present</span> <span class="pill absent">${away.length} absent</span>`
        :away.length?`<span class="pill absent">${away.length} absent</span>`
                   :'<span class="muted">everyone marked present</span>'}</summary>
    <p class="small muted" style="margin:6px 0">${newRule
      ?`Members with a role or an app vote are ticked automatically. Everyone else is absent — tick anyone who was there.${optIn?'':' (Saved when the meeting was reviewed.)'}`
      :"Untick anyone who wasn't there. Everybody counts as present unless you untick them."}</p>
    <div class="grid-roles">
      ${roster.map(x=>`<label class="small" style="display:flex;gap:6px;align-items:center">
        <input type="checkbox" ${isAbsent(m,x.id)?'':'checked'} onchange="setPresent('${m.id}','${x.id}',this.checked)">
        <span style="${isAbsent(m,x.id)?'color:var(--muted);text-decoration:line-through':''}">${esc(x.name)}</span>${optIn&&!isAbsent(m,x.id)&&!presentList(m).includes(x.id)?' <span class="muted" title="role, app vote or vote candidate">· auto</span>':''}
      </label>`).join('')}
    </div>
    ${away.length&&!newRule?`<div class="row" style="margin-top:6px"><button class="btn ghost small" onclick="markAllPresent('${m.id}')">Everyone was here</button></div>`:''}
  </details>`;
}
function meetingReviewCard(m,compact){
  const rows=Object.entries(m.assignments||{}).filter(([,a])=>a&&a.memberId&&memberById(a.memberId));
  return `<div class="card ${compact?'sub':''}">
    <div class="row"><div class="grow"><h3 style="margin:0">${fmtDate(m.date)} ${m.theme?`<span class="muted small">· ${esc(m.theme)}</span>`:''}</h3></div>
      ${m.reviewed?`<span class="pill done">Reviewed</span><button class="btn ghost small" onclick="setReviewed('${m.id}',false)">Reopen</button>`
                  :`<button class="btn small" onclick="setReviewed('${m.id}',true)">Mark reviewed ✓</button>`}
    </div>
    <div class="tblwrap"><table><thead><tr><th>Role</th><th>Member</th><th>Outcome</th></tr></thead><tbody>
    ${rows.map(([key,a])=>{
      const mem=memberById(a.memberId);
      const role=roleNameById(key.split('|')[0]);
      const st=a.status||'done';
      /* a delivered speech is a Pathways project — but only the officer knows
         which pathway it belongs to when the member is working more than one */
      const isSpeech=/^spk\|/.test(key)&&st==='done';
      const credited=((m.config||{}).credited||{})[key]||'';
      const paths=activePaths(mem);
      return `<tr><td>${esc(role)}</td>
        <td>${esc(mem.name)} ${mem.external?`<span class="pill guest">guest</span>`:''}</td>
        <td><select onchange="setOutcome('${m.id}','${key}',this.value)" style="width:auto">
          <option value="done" ${st==='done'?'selected':''}>Completed ✓</option>
          <option value="absent" ${st==='absent'?'selected':''}>Absent</option>
          <option value="other" ${st==='other'?'selected':''}>Did another role…</option>
        </select>
        ${st==='other'?`<input type="text" style="width:150px" placeholder="actual role" value="${esc(a.actualRole||'')}" onchange="setActualRole('${m.id}','${key}',this.value)">`:''}
        ${isSpeech?(paths.length?`<select style="width:auto;margin-left:6px" title="Count this speech as a project on one of their pathways"
            onchange="creditSpeech('${m.id}','${key}',this.value)">
            <option value="">🎓 credit project…</option>
            ${paths.map(pe=>`<option value="${esc(pe.name)}" ${credited===pe.name?'selected':''}>${esc(pe.name)}</option>`).join('')}
          </select>${credited?'<span class="pill done">counted</span>':''}`
          :'<span class="muted small" style="margin-left:6px">no active pathway</span>'):''}
        </td></tr>`;
    }).join('')}
    </tbody></table></div>
    ${attendanceHtml(m)}
    <div class="row small" style="margin-top:8px;padding:6px 10px;background:var(--gold-soft);border-radius:8px">
      <span><b>🏆 Winners</b></span>
      ${STANDARD_CATS.map(cat=>{
        const p=pollsFor(m.id).find(p=>p.category===cat);
        const cur=p&&p.status==='closed'?p.winner_key:null;
        return `<label class="muted">${esc(cat.replace(/^Best (of )?/,''))}</label>
        <select style="width:auto" onchange="setWinner('${m.id}','${esc(cat)}',this)">
          <option value="">—</option>
          <option value="__custom">✍ Guest — type their name…</option>
          ${cur&&!memberById(cur)?`<option value="${cur}" selected>${esc(winnerName(p))}</option>`:''}
          <optgroup label="Members">
          ${state.members.filter(x=>!x.archived).map(x=>`<option value="${x.id}" ${cur===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}
          </optgroup>
        </select>`;
      }).join('')}
    </div>
    <details ${pastEditOpen.has(m.id)?'open':''} ontoggle="pastEditToggle('${m.id}',this.open)" style="margin-top:8px">
      <summary class="small" style="cursor:pointer;color:var(--accent)">✎ Edit / add role players</summary>
      <div class="row small" style="margin-top:8px">
        <input type="text" style="max-width:220px" placeholder="Meeting theme" ${contestOf(m)?'readonly title="On a contest day the theme is the contests"':''} value="${esc(m.theme)}" onchange="setTheme('${m.id}',this.value)">
        <span>🎤 Speakers <button class="btn ghost small" onclick="spkDelta('${m.id}',-1)" ${speakersFor(m)<=0?'disabled':''}>−</button>
          <b>&nbsp;${speakersFor(m)}&nbsp;</b><button class="btn ghost small" onclick="spkDelta('${m.id}',1)" ${speakersFor(m)>=8?'disabled':''}>＋</button></span>
        <label style="display:flex;gap:6px;align-items:center">
          <input type="checkbox" ${ttOn(m)?'checked':''} onchange="setMeetingTT('${m.id}',this.checked)"> 🗣 Table Topics
        </label>
      </div>
      <div class="grid-roles">
        ${slotListFor(m).map(s=>{
          const a=(m.assignments||{})[s.key];
          return `<div class="slot"><label>${esc(s.label)}${specialCtl(m,s)}</label>
            <select onchange="assign('${m.id}','${s.key}',this)">${memberOptions(a&&a.memberId)}</select></div>`;
        }).join('')}
        ${/* bookings on roles since removed (Nov 2026: Active Listener, Joke Master
             were swapped at the last minute after the role was closed). They
             still earn points, so they must stay correctable here. */
          Object.entries(m.assignments||{}).filter(([k,a])=>a&&a.memberId&&!slotListFor(m).some(s=>s.key===k)).map(([k,a])=>
          `<div class="slot"><label>${esc(roleNameById(ridOf(k)))} <span class="pill other" title="This role has since been removed; the booking still counts">removed role</span></label>
            <select onchange="assign('${m.id}','${k}',this)">${memberOptions(a.memberId)}</select></div>`).join('')}
      </div>
      <div style="margin-top:6px">${specialBtn(m)}</div>
    </details>
  </div>`;
}
function setTheme(id,v){
  const m=state.meetings.find(x=>x.id===id); if(!m)return;
  m.theme=v.trim();
  const row=S.meetings.find(x=>x.id===id); if(row)row.theme=m.theme;
  sync(api.updateMeeting(id,{theme:m.theme}));
}
function setWod(id,k,v){
  const m=state.meetings.find(x=>x.id===id); if(!m)return;
  m.wod={...(m.wod||{}),[k]:v.trim()};
  const row=S.meetings.find(x=>x.id===id); if(row)row.wod=m.wod;
  sync(api.updateMeeting(id,{wod:m.wod}));
}
async function addPastMeeting(){
  const inp=document.getElementById('pastDate');
  const d=inp&&inp.value;
  if(!d){toast('Pick a date first');return;}
  if(d>=todayStr()){toast('Future dates appear automatically in the booking list');return;}
  if(state.meetings.some(m=>m.date===d)){toast('A meeting on that date already exists');return;}
  try{
    const row=await api.insertMeeting({date:d});
    addOnce(S.meetings,row); rebuild(); render();
    toast('Past meeting added — open “Edit / add role players” below to fill it');
  }catch(e){ toast('Could not add: '+(e.message||e)); }
}
const pastEditOpen=new Set();
function pastEditToggle(id,open){ if(open)pastEditOpen.add(id); else pastEditOpen.delete(id); }
async function cancelMeeting(id){
  const m=state.meetings.find(x=>x.id===id); if(!m)return;
  if(Object.values(m.assignments||{}).some(a=>a&&a.memberId)&&!confirm('This meeting has bookings. Cancel it anyway?'))return;
  /* offer to carry the speeches over before the meeting disappears from view —
     done first, while this meeting is still in the upcoming list */
  const bookings=allDeferrable(m);
  let carried=0;
  if(bookings.length&&confirm(`Move ${bookings.length} booked role${bookings.length>1?'s':''} forward to the next meetings?\n\nWhoever booked earliest keeps the earliest slot. SAA and Presiding Officer stay put.`))
    carried=deferAllBookings(id);
  const row=S.meetings.find(x=>x.id===id); if(row)row.cancelled=true;
  sync(api.updateMeeting(id,{cancelled:true}));
  await ensureMeetings(); autoFillStanding(); render();
  toast(carried?`Meeting cancelled — ${carried} speech${carried>1?'es':''} moved forward`
               :'Meeting cancelled — next date added');
}
/* ---------- moving speeches to a later meeting ----------
   A cancelled meeting or a dropped speech has to go somewhere, and the club's
   rule is first-come-first-served: whoever booked LAST gives way. assignments
   carries no timestamp yet, so booked_at is used when the column exists and
   slot order stands in for it otherwise (slots fill top-down, so the highest
   numbered speaker is the best available guess at "booked last"). Run
     alter table assignments add column booked_at timestamptz not null default now();
   to make it exact from that point on. */
function bookedAt(mid,key){
  const row=S.assignments.find(a=>a.meeting_id===mid&&a.slot_key===key);
  return row&&row.booked_at?row.booked_at:null;
}
/* SAA and the Presiding Officer are standing appointments, not slots members
   pick — everything else can be moved to a later meeting. */
const ridOf=key=>key.split('|')[0];
function deferrable(rid){ return !UNTRACKED_ROLES.includes(rid); }
/* bookings for one role on a meeting, the one who gives way first at the front */
function bookingsByGiveWay(m,rid){
  const out=[];
  for(const s of slotListFor(m)){
    if(ridOf(s.key)!==rid)continue;
    const a=(m.assignments||{})[s.key];
    if(a&&a.memberId)out.push({key:s.key,memberId:a.memberId,at:bookedAt(m.id,s.key),idx:Number(s.key.split('|')[1])});
  }
  return out.sort((x,y)=>{
    if(x.at&&y.at&&x.at!==y.at)return x.at<y.at?1:-1;   /* later booking gives way first */
    return y.idx-x.idx;                                  /* tie / no timestamps: highest slot first */
  });
}
function freeSlotFor(m,rid){
  for(const s of slotListFor(m)){
    if(ridOf(s.key)!==rid)continue;
    if(slotBlocked(m,s.key))continue;   /* officer-reserved: a cascade must not fill it */
    const a=(m.assignments||{})[s.key];
    if(!a||!a.memberId)return s.key;
  }
  return null;
}
function slotCountFor(m,rid){ return slotListFor(m).filter(s=>ridOf(s.key)===rid).length; }
function slotTaken(m,key){ const a=(m.assignments||{})[key]; return !!(a&&a.memberId); }
/* every deferrable booking on a meeting, grouped give-way-first within its role */
function allDeferrable(m){
  const rids=[...new Set(slotListFor(m).map(s=>ridOf(s.key)))].filter(deferrable);
  return rids.flatMap(rid=>bookingsByGiveWay(m,rid).map(b=>({...b,rid})));
}
function laterMeetingIds(m){
  return state.meetings.filter(x=>!x.cancelled&&x.date>m.date)
    .sort((a,b)=>a.date<b.date?-1:1).map(x=>x.id);
}
/* Place one member into the next meeting that has room, pushing that meeting's
   own give-way speaker along if it is full. Returns the meeting landed on. */
function holdsRole(m,rid,memberId){
  return bookingsByGiveWay(m,rid).some(s=>s.memberId===memberId);
}
/* Works on meeting IDs and re-resolves after every write: bookLocal/unbookLocal
   mutate S, and the derived `state` only catches up on rebuild(). Holding object
   references across a placement meant the next speaker read a stale slot map and
   overwrote the one just placed. */
function pushInto(chainIds,rid,memberId,at,hops,preferKey){
  if(!chainIds.length||hops>ADMIN_HORIZON)return null;
  const target=state.meetings.find(x=>x.id===chainIds[0]);
  const next=()=>pushInto(chainIds.slice(1),rid,memberId,at,hops+1,preferKey);
  if(!target)return next();
  /* never stack someone twice on the same role — carry them to the next instead */
  if(holdsRole(target,rid,memberId))return next();
  /* A meeting with no slot for this role at all is skipped, not treated as a
     dead end. An Urdu night with zero prepared speeches used to strand a
     speaker who could have sat on the meeting after it. */
  if(!slotCountFor(target,rid))return next();
  /* preferKey keeps a speech evaluator opposite their own speaker */
  let slot=(preferKey&&!slotTaken(target,preferKey)&&slotCountFor(target,rid)>Number(preferKey.split('|')[1]))
    ?preferKey:freeSlotFor(target,rid);
  if(!slot){
    const give=bookingsByGiveWay(target,rid)[0];
    if(!give)return null;
    if(!pushInto(chainIds.slice(1),rid,give.memberId,give.at,hops+1))return null;
    unbookLocal(target.id,give.key);
    slot=give.key;
  }
  bookLocal(target.id,slot,memberId,at);
  return {m:state.meetings.find(x=>x.id===chainIds[0]),key:slot};
}
function bookLocal(mid,key,memberId,at){
  const had=S.assignments.find(a=>a.meeting_id===mid&&a.slot_key===key);
  if(had){ had.profile_id=memberId; had.status='booked'; had.actual_role=null; if(at)had.booked_at=at; }
  else S.assignments.push({meeting_id:mid,slot_key:key,profile_id:memberId,status:'booked',actual_role:null,booked_at:at||undefined});
  sync(api.adminAssign(mid,key,memberId,at));
  rebuild();
}
function unbookLocal(mid,key){
  S.assignments=S.assignments.filter(a=>!(a.meeting_id===mid&&a.slot_key===key));
  sync(api.unbook(mid,key));
  rebuild();
}
/* A cascade can touch several meetings at once, so undo restores the whole
   booking table rather than trying to retrace the individual hops. */
let lastMove=null;
const asgKey=a=>a.meeting_id+'|'+a.slot_key;
/* ---- Shift bookings forward (a meeting turns special) ----
   Oct 2026: the 31 Oct meeting became a joint meeting. Its bookings move to
   the next meeting the officer ticks, that meeting's move to the next ticked
   one, and so on — special days (Urdu, education, contests) are simply left
   unticked, so they keep their own bookings. The LAST ticked meeting keeps
   its own bookings and takes the incoming ones into free slots.
   Worked from the end backwards, so every meeting has emptied before it
   receives. A booking keeps its slot when free, else takes any free slot of
   the same role; if none, it STAYS where it was and is reported — nothing
   is ever deleted. booked_at (give-way order) and a long speech's minutes
   travel with it; the theme follows the TMOD and the Word of the Day the
   Grammarian; DCP plan rows on those dates move too. One ↩ Undo restores
   the bookings. */
let shiftStart=null, shiftPick=new Set(), shiftLock=true;
function shiftOpen(mid){ if(!fullOnly())return; shiftStart=mid; shiftPick=new Set(); shiftLock=true; render(); window.scrollTo(0,0); }
function shiftClose(){ shiftStart=null; render(); }
function shiftToggle(mid,on){ if(on)shiftPick.add(mid); else shiftPick.delete(mid); render(); }
function shiftLockToggle(on){ shiftLock=on; }
function shiftChain(){
  const start=state.meetings.find(m=>m.id===shiftStart); if(!start)return [];
  return [start,...state.meetings.filter(m=>!m.cancelled&&m.date>start.date&&shiftPick.has(m.id)).sort((a,b)=>a.date<b.date?-1:1)];
}
function shiftPanelHtml(){
  const start=state.meetings.find(m=>m.id===shiftStart); if(!start)return '';
  const later=S.meetings.filter(m=>!m.cancelled&&m.date>start.date).sort((a,b)=>a.date<b.date?-1:1).slice(0,12)
    .map(x=>state.meetings.find(m=>m.id===x.id)).filter(Boolean);
  const n=m=>Object.values(m.assignments||{}).filter(a=>a&&a.memberId).length;
  const chain=shiftChain();
  return `<div class="card" style="border-color:var(--gold)">
    <div class="row"><h3 class="grow" style="margin:0">⏭ Shift bookings forward from ${fmtDate(start.date)}</h3>
      <button class="btn ghost small" onclick="shiftClose()">Close</button></div>
    <p class="small muted">Tick the meetings that should take bookings, in order. Leave special meetings (Urdu, education, contests) unticked — they keep their own bookings. The last ticked meeting keeps its bookings and takes the incoming ones into free slots.</p>
    <div style="display:grid;gap:4px;margin:8px 0">
      ${later.map(m=>`<label class="small" style="display:flex;gap:8px;align-items:center">
        <input type="checkbox" ${shiftPick.has(m.id)?'checked':''} onchange="shiftToggle('${m.id}',this.checked)">
        <b>${fmtDate(m.date)}</b> <span class="muted">· ${n(m)} booked${m.theme?' · '+esc(m.theme):''}${ttOn(m)?'':' · Speakathon'}</span></label>`).join('')}
    </div>
    <div class="small" style="margin:6px 0"><b>Bookings move:</b> ${chain.length>1?chain.map(m=>fmtDate(m.date).replace(/, \d{4}$/,'')).join(' → '):'<span class="muted">tick at least one meeting</span>'}</div>
    <label class="small" style="display:flex;gap:8px;align-items:center"><input type="checkbox" ${shiftLock?'checked':''} onchange="shiftLockToggle(this.checked)">
      Then lock every slot on ${fmtDate(start.date)} (🚫 reserved — open roles one by one later)</label>
    <button class="btn" style="margin-top:10px" ${chain.length>1?'':'disabled'} onclick="shiftRun()">Shift ${n(start)} booking${n(start)===1?'':'s'} forward…</button>
  </div>`;
}
async function shiftRun(){
  if(!fullOnly())return;
  const chain=shiftChain(); if(chain.length<2)return;
  const total=chain.slice(0,-1).reduce((s,m)=>s+Object.values(m.assignments||{}).filter(a=>a&&a.memberId).length,0);
  if(!await appConfirm(`Shift ${total} booking${total===1?'':'s'} forward?\n\n${chain.map(m=>fmtDate(m.date)).join(' → ')}\n\nNothing is deleted: a booking with no free slot stays where it is and is listed. You can undo the bookings afterwards.`,'Shift bookings'))return;
  snapshotBookings('the bookings from '+fmtDate(chain[0].date));
  const moved=[],stayed=[],warn=[];
  const yr=currentClubYear(), dateMap={};
  for(let k=chain.length-2;k>=0;k--){
    const src=chain[k], dst=chain[k+1];
    dateMap[src.date]=dst.date;
    const rows=S.assignments.filter(a=>a.meeting_id===src.id&&a.profile_id).map(a=>({...a}));
    for(const r of rows){
      const d=state.meetings.find(x=>x.id===dst.id);
      const free=slotListFor(d).filter(s=>!((d.assignments||{})[s.key]||{}).memberId);
      const to=(free.find(s=>s.key===r.slot_key)||free.find(s=>ridOf(s.key)===ridOf(r.slot_key))||{}).key;
      const mem=memberById(r.profile_id);
      if(!to){ stayed.push(`${mem?mem.name:'?'} — ${roleNameById(ridOf(r.slot_key))} stays on ${fmtDate(src.date)} (no free slot on ${fmtDate(dst.date)})`); continue; }
      unbookLocal(src.id,r.slot_key);
      bookLocal(dst.id,to,r.profile_id,r.booked_at);
      if(r.duration_min){ const nr=S.assignments.find(a=>a.meeting_id===dst.id&&a.slot_key===to); if(nr)nr.duration_min=r.duration_min; sync(api.setAsg(dst.id,to,{duration_min:r.duration_min})); rebuild(); }
      /* the theme belongs to the TMOD, the Word of the Day to the Grammarian */
      if(ridOf(r.slot_key)==='tmod'){ const sr=S.meetings.find(x=>x.id===src.id),dr=S.meetings.find(x=>x.id===dst.id);
        if(sr&&dr){ dr.theme=sr.theme||''; sr.theme=''; sync(api.updateMeeting(dst.id,{theme:dr.theme})); sync(api.updateMeeting(src.id,{theme:''})); } }
      if(ridOf(r.slot_key)==='gram'){ const sr=S.meetings.find(x=>x.id===src.id),dr=S.meetings.find(x=>x.id===dst.id);
        if(sr&&dr){ dr.wod=sr.wod||{}; sr.wod={}; sync(api.updateMeeting(dst.id,{wod:dr.wod})); sync(api.updateMeeting(src.id,{wod:{}})); } }
      if(/^spk\|/.test(to)){ const g=gapConflict(r.profile_id,'spk',dst.date,dst.id); if(g)warn.push(`${mem?mem.name:'?'} now speaks ${fmtDate(dst.date)} and ${fmtDate(g.date)} — inside the 3-week gap`); }
      moved.push(r);
    }
    rebuild();
  }
  /* the DCP plan follows its speakers */
  const plan=dcpPlan(yr);
  if(plan.some(p=>dateMap[p.date]))dcpPlanSave(yr,plan.map(p=>dateMap[p.date]?{...p,date:dateMap[p.date]}:{...p}));
  if(shiftLock){
    const st=state.meetings.find(x=>x.id===chain[0].id);
    const keys=slotListFor(st).filter(s=>!((st.assignments||{})[s.key]||{}).memberId).map(s=>s.key);
    st.config={...(st.config||{}),blockedSlots:keys}; await saveMeetingConfig(st);
  }
  shiftStart=null; rebuild(); render();
  const msg=[`Moved ${moved.length} booking${moved.length===1?'':'s'} forward.${shiftLock?' '+fmtDate(chain[0].date)+' is locked.':''}`];
  if(stayed.length)msg.push('Stayed where they were:\n• '+stayed.join('\n• '));
  if(warn.length)msg.push('Check:\n• '+warn.join('\n• '));
  await appDialog({msg:msg.join('\n\n'),cancel:null});
}
function snapshotBookings(label){
  /* the cancelled flags come too: undoing a cancel-and-carry that only put the
     bookings back would restore them onto a meeting still marked cancelled,
     where nobody can see them */
  lastMove={label,rows:S.assignments.map(a=>({...a})),
            cancelled:S.meetings.map(m=>({id:m.id,cancelled:!!m.cancelled}))};
}
function applySnapshot(snap){
  if(!snap)return;
  for(const c of snap.cancelled||[]){
    const row=S.meetings.find(m=>m.id===c.id);
    if(row&&!!row.cancelled!==c.cancelled){
      row.cancelled=c.cancelled;
      sync(api.updateMeeting(c.id,{cancelled:c.cancelled}));
    }
  }
  rebuild();
  const want=new Map(snap.rows.map(a=>[asgKey(a),a]));
  const have=new Map(S.assignments.map(a=>[asgKey(a),a]));
  for(const [k,a] of have)if(!want.has(k))unbookLocal(a.meeting_id,a.slot_key);
  for(const [k,a] of want){
    const cur=have.get(k);
    if(!cur||cur.profile_id!==a.profile_id)bookLocal(a.meeting_id,a.slot_key,a.profile_id,a.booked_at);
  }
}
function undoMove(){
  if(!lastMove){ toast('Nothing to undo'); return; }
  applySnapshot(lastMove);
  const label=lastMove.label; lastMove=null;
  render(); toast(`Undone — ${label} put back`);
}
/* Move one booking to a later meeting. Returns where it landed, or null when
   there was nowhere to put it — in which case nothing has changed, because the
   source slot is given straight back. Never renders or toasts, so callers can
   move a speaker and their evaluator as one action. */
function moveForward(mid,key,preferKey){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return null;
  const a=(m.assignments||{})[key]; if(!a||!a.memberId)return null;
  const rid=ridOf(key);
  if(!deferrable(rid))return null;
  const memberId=a.memberId, at=bookedAt(mid,key);
  const chain=laterMeetingIds(m);
  if(!chain.length)return null;
  /* free the source slot first, or a full-meeting cascade can bounce them
     straight back into the seat they are leaving */
  unbookLocal(mid,key);
  const landed=pushInto(chain,rid,memberId,at,0,preferKey);
  if(!landed){ bookLocal(mid,key,memberId,at); return null; }
  return landed;
}
/* A speech evaluator belongs to their speaker, so when the speaker moves the
   evaluator goes too, into the matching slot on the same meeting. Returns the
   evaluator's name if one travelled. */
function moveEvaluatorWith(mid,spkKey,landed){
  if(ridOf(spkKey)!=='spk'||!landed)return null;
  if(showcaseOf(state.meetings.find(x=>x.id===mid)))return null;   /* several evaluators per speech */
  const evKey='eval|'+spkKey.split('|')[1];
  const src=state.meetings.find(x=>x.id===mid); if(!src)return null;
  const ea=(src.assignments||{})[evKey];
  if(!ea||!ea.memberId)return null;
  const who=memberById(ea.memberId);
  const want='eval|'+landed.key.split('|')[1];
  /* the evaluator moves to their speaker's meeting, or as near to it as there
     is room for — never nowhere, which is what used to happen */
  return moveForward(mid,evKey,want)?(who?who.name:'their evaluator'):null;
}
function deferBooking(mid,key){
  if(!fullOnly())return;
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const a=(m.assignments||{})[key]; if(!a||!a.memberId)return;
  const rid=ridOf(key);
  if(!deferrable(rid)){ toast('Standing roles stay put'); return; }
  const who=memberById(a.memberId);
  if(!laterMeetingIds(m).length){ toast('No later meeting to move them to'); return; }
  snapshotBookings(`${who?who.name:'that booking'}`);
  const landed=moveForward(mid,key);
  if(!landed){ render(); toast(`Every later meeting's ${roleNameById(rid)} is taken — free one first`); return; }
  const ev=moveEvaluatorWith(mid,key,landed);
  render();
  toast(`${who?who.name:'Booking'}${ev?` and ${ev}`:''} moved to ${fmtDate(landed.m.date)}`);
}
/* every member-picked booking on a meeting moves on, give-way order preserved */
function deferAllBookings(mid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return 0;
  snapshotBookings(`${fmtDate(m.date)}'s bookings`);
  const list=allDeferrable(m).reverse();   /* earliest booker placed first, keeps their priority */
  let moved=0;
  for(const s of list){
    const src=state.meetings.find(x=>x.id===mid);
    const chain=laterMeetingIds(src);
    unbookLocal(mid,s.key);
    if(pushInto(chain,s.rid,s.memberId,s.at,0))moved++;
    else bookLocal(mid,s.key,s.memberId,s.at);   /* nowhere to go — leave them put */
  }
  render();
  return moved;
}
async function assign(mid,key,sel){
  let v=sel.value;
  if(v==='__addguest'){
    const name=prompt('Guest name:'); if(!name){render();return;}
    const club=prompt('Their home club (optional):')||'';
    try{
      const row=await api.insertProfile({name:name.trim(),home_club:club.trim()||'other club',approved:true,active:true,role:'member'});
      S.profiles.push(row); v=row.id;
    }catch(e){ toast('Could not add guest'); render(); return; }
  }
  /* fair-use rules: the officer may override, but knowingly */
  if(v){
    const mT=state.meetings.find(x=>x.id===mid);
    const grole=key.split('|')[0];
    const smc=mT?sameMeetingConflict(v,grole,mT):null;
    if(smc&&smc!==key){
      const mem=memberById(v);
      if(!confirm(`${mem?mem.name:'This member'} is already ${roleNameById(ridOf(smc))} in this meeting.\n\nGive them a second turn of the same role anyway?`)){ render(); return; }
    }
    const gclash=mT?gapConflict(v,grole,mT.date,mid):null;
    if(gclash){
      const mem=memberById(v);
      if(!confirm(`${mem?mem.name:'This member'} has a ${ROLE_GAP_NAMES[gapGroupOf(grole)]||'turn at this role'} on ${fmtDate(gclash.date)} — inside the club's ${roleGapWeeks(grole)}-week gap for this role.\n\nAssign anyway?`)){ render(); return; }
    }
  }
  const had=S.assignments.find(a=>a.meeting_id===mid&&a.slot_key===key);
  if(!v){
    if(had){ S.assignments=S.assignments.filter(a=>a!==had); sync(api.unbook(mid,key)); }
  }else{
    if(had){ had.profile_id=v; had.status='booked'; had.actual_role=null; }
    else S.assignments.push({meeting_id:mid,slot_key:key,profile_id:v,status:'booked',actual_role:null,booked_at:new Date().toISOString()});
    sync(api.adminAssign(mid,key,v));
  }
  rebuild();
  const ridStanding=key.split('|')[0];
  if(v&&(ridStanding==='saa'||ridStanding==='po'||(state.settings.roles.find(r=>r.id===ridStanding)||{}).standing))autoFillStanding();
  render();
}
function setOutcome(mid,key,st){
  const a=S.assignments.find(a=>a.meeting_id===mid&&a.slot_key===key); if(!a)return;
  a.status=st; if(st!=='other')a.actual_role=null;
  sync(api.setAsg(mid,key,{status:st,actual_role:st==='other'?a.actual_role:null}));
  rebuild(); render();
}
function setActualRole(mid,key,v){
  const a=S.assignments.find(a=>a.meeting_id===mid&&a.slot_key===key); if(!a)return;
  a.actual_role=v.trim();
  sync(api.setAsg(mid,key,{actual_role:a.actual_role}));
  rebuild();
}
async function saveMeetingConfig(m){
  const row=S.meetings.find(x=>x.id===m.id); if(row)row.config=m.config;
  sync(api.updateMeeting(m.id,{config:m.config}));
  rebuild(); render();
}
async function unbookSlots(m,keys){
  for(const key of keys){
    S.assignments=S.assignments.filter(a=>!(a.meeting_id===m.id&&a.slot_key===key));
    sync(api.unbook(m.id,key));
  }
}
/* bookings left on slots a meeting no longer has — they reappear if the slot
   comes back, so they are cleared deliberately rather than automatically */
function releaseOrphans(mid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const live=new Set(slotListFor(m).map(s=>s.key));
  const gone=Object.keys(m.assignments||{}).filter(k=>!live.has(k)&&m.assignments[k]&&m.assignments[k].memberId);
  if(!gone.length)return;
  for(const k of gone)unbookLocal(mid,k);
  rebuild(); render();
  toast(`Released ${gone.length} leftover booking${gone.length>1?'s':''}`);
}
/* Taking a speaker slot away when one is OPEN should cost nobody their turn:
   the empty slot goes and every pair below it moves up one — speaker AND
   evaluator together, so Evaluator N stays opposite Speaker N. An evaluator
   who sat opposite the empty speaker slot is reseated in whichever evaluator
   slot is left free. Returns false when every speaker slot is full (someone
   must give way), 'abort' when the officer backs out, else the new
   blocked-slot list for the meeting's config. */
function compactSpeakerSlot(mid,cur){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return false;
  const held=k=>{ const a=(m.assignments||{})[k]; return !!(a&&a.memberId); };
  let i=-1;
  for(let j=0;j<cur;j++)if(!held('spk|'+j)&&!held('eval|'+j)){ i=j; break; }
  if(i<0)for(let j=0;j<cur;j++)if(!held('spk|'+j)){ i=j; break; }
  if(i<0)return false;
  const rowOf=k=>S.assignments.find(a=>a.meeting_id===mid&&a.slot_key===k);
  snapshotBookings('the speaker slots');
  let orphan=rowOf('eval|'+i)?{...rowOf('eval|'+i)}:null;
  if(orphan){
    let seated=0;
    for(let j=0;j<cur;j++)if(j!==i&&held('eval|'+j))seated++;
    if(seated>=cur-1){
      const nm=(memberById(orphan.profile_id)||{}).name||'Their evaluator';
      if(!confirm(`Speaker ${i+1} is open, so that slot goes — but its evaluator ${nm} has no seat left.\n\nOK = move ${nm} forward to the next meeting.\nCancel = leave the slot count alone.`)){ lastMove=null; return 'abort'; }
      if(!moveForward(mid,'eval|'+i)){
        applySnapshot(lastMove); lastMove=null; render();
        toast('No later meeting has a free Evaluator slot — slot count left alone');
        return 'abort';
      }
      orphan=null;
    }else unbookLocal(mid,'eval|'+i);
  }
  /* move one booking to a free slot, carrying its booking time (give-way
     order) and a long-format speech's length */
  const shift=(from,to)=>{
    const r=rowOf(from); if(!r)return;
    const pid=r.profile_id, at=r.booked_at, dur=r.duration_min;
    unbookLocal(mid,from); bookLocal(mid,to,pid,at);
    if(dur){ const nr=rowOf(to); if(nr)nr.duration_min=dur; sync(api.setAsg(mid,to,{duration_min:dur})); }
  };
  for(let j=i+1;j<cur;j++){ shift('spk|'+j,'spk|'+(j-1)); shift('eval|'+j,'eval|'+(j-1)); }
  if(orphan){
    for(let j=0;j<cur-1;j++)
      if(!rowOf('eval|'+j)){ bookLocal(mid,'eval|'+j,orphan.profile_id,orphan.booked_at); break; }
  }
  rebuild();
  /* officer-reserved slots are keyed by position: follow the move */
  const blocked=[];
  for(const k of ((m.config||{}).blockedSlots)||[]){
    const [rid,n]=k.split('|'); const x=Number(n);
    if(rid!=='spk'&&rid!=='eval'){ blocked.push(k); continue; }
    if(x<i)blocked.push(k); else if(x>i)blocked.push(rid+'|'+(x-1));
  }
  toast(i<cur-1?`Open Speaker ${i+1} slot removed — speakers ${i+2}–${cur} moved up one`:`Open Speaker ${i+1} slot removed`);
  return {blocked};
}
async function spkDelta(mid,d){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  /* 0 is allowed: an Urdu night, an educational session or a Table-Topics-only
     meeting has no prepared speeches at all */
  if(showcaseOf(m)){ toast('Change the places in the showcase box'); return; }
  const cur=speakersFor(m), next=Math.min(8,Math.max(0,cur+d));
  if(next===cur)return;
  if(d<0&&!isFull){
    /* officers: never move anyone — only drop an empty last pair */
    const held=k=>{ const a=(m.assignments||{})[k]; return !!(a&&a.memberId); };
    const ks=['spk|'+(cur-1),'eval|'+(cur-1)];
    if(ks.some(held)){ toast('The last speaker or evaluator slot is booked. Only the full admin (VPE) can move people.'); return; }
    m.config={...(m.config||{}),speakers:next,blockedSlots:((m.config||{}).blockedSlots||[]).filter(k=>!ks.includes(k))};
    saveMeetingConfig(m);
    return;
  }
  if(d<0){
    const c=compactSpeakerSlot(mid,cur);
    if(c==='abort'){ render(); return; }
    if(c){
      m.config={...(m.config||{}),speakers:next,blockedSlots:c.blocked};
      saveMeetingConfig(m);
      return;
    }
    /* the speaker who gives way is the last to have booked, not whoever happens
       to sit in the slot being removed — so move them out of the way first */
    const give=bookingsByGiveWay(m,'spk')[0];
    const lastSpk=`spk|${cur-1}`;
    if(give&&give.key!==lastSpk&&m.assignments[lastSpk]&&m.assignments[lastSpk].memberId){
      const occupant=m.assignments[lastSpk].memberId;
      unbookLocal(mid,give.key);
      unbookLocal(mid,lastSpk);
      bookLocal(mid,give.key,occupant);
      rebuild();
    }
    const spkKey=`spk|${cur-1}`, evKey=`eval|${cur-1}`;
    const dropped=[spkKey,evKey].filter(k=>m.assignments[k]&&m.assignments[k].memberId);
    if(dropped.length){
      const names=dropped.map(k=>memberById(m.assignments[k].memberId)?.name).filter(Boolean).join(', ');
      const move=confirm(`${names} gives way.\n\nOK = move them forward to the next meeting.\nCancel = leave the slot count alone.`);
      if(!move)return;
      /* Both the speaker and their evaluator are moved forward. The evaluator
         used to be deleted here while the dialog promised they would be moved,
         so the club lost a booking every time the speaker count came down.
         Either both find a seat or the meeting is put back as it was — a half
         done move leaves a speaker with no evaluator and nobody notices. */
      const hasSpk=!!(m.assignments[spkKey]&&m.assignments[spkKey].memberId);
      const hasEv=!!(m.assignments[evKey]&&m.assignments[evKey].memberId);
      snapshotBookings(names);
      const bail=rid=>{ applySnapshot(lastMove); lastMove=null; render();
        toast(`No later meeting has a free ${roleNameById(rid)} — slot count left alone`); };
      let landed=null;
      if(hasSpk){ landed=moveForward(mid,spkKey); if(!landed){ bail('spk'); return; } }
      if(hasEv){
        const want=landed?'eval|'+landed.key.split('|')[1]:null;
        if(!moveForward(mid,evKey,want)){ bail('eval'); return; }
      }
    }
  }
  m.config={...(m.config||{}),speakers:next};
  saveMeetingConfig(m);
}
async function setMeetingTT(mid,on){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  if(!on){
    const booked=Object.keys(m.assignments).filter(k=>/^(ttm|tte)\|/.test(k)&&m.assignments[k].memberId);
    if(booked.length){
      const names=booked.map(k=>memberById(m.assignments[k].memberId)?.name).filter(Boolean).join(', ');
      if(!confirm(`Turning Table Topics off removes the booking${booked.length>1?'s':''} of: ${names}. Continue?`)){ render(); return; }
      await unbookSlots(m,booked);
    }
  }
  m.config={...(m.config||{}),tt:on};
  saveMeetingConfig(m);
}
function setMeetingEdu(mid,on,quiet){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  m.config={...(m.config||{}),edu:!!on};
  if(!quiet){ saveMeetingConfig(m); return; }
  const row=S.meetings.find(x=>x.id===mid); if(row)row.config=m.config;
  sync(api.updateMeeting(mid,{config:m.config}));
}
/* quiet: called from the agenda's own toolbar, where a full render() would
   remount the sheet from its last saved state and undo the tick that got us here */
function setMeetingOrder(mid,speechFirst,quiet){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  m.config={...(m.config||{}),speechFirst:!!speechFirst};
  if(!quiet){ saveMeetingConfig(m); return; }
  const row=S.meetings.find(x=>x.id===mid); if(row)row.config=m.config;
  sync(api.updateMeeting(mid,{config:m.config}));
}
/* What the meeting's own records say about whether someone was in the room. */
function attendanceEvidence(m,pid){
  const roles=[];
  for(const [key,a] of Object.entries(m.assignments||{})){
    if(!a||a.memberId!==pid||a.status==='absent')continue;
    roles.push(a.status==='other'&&a.actualRole?a.actualRole:roleNameById(ridOf(key)));
  }
  const polls=pollsFor(m.id);
  const nominated=polls.filter(p=>(p.candidates||[]).some(c=>c.profileId===pid||c.key===pid)).map(p=>p.category);
  const voted=polls.some(p=>S.votes.some(v=>v.poll_id===p.id&&v.voter===pid));
  return {roles,nominated,voted};
}
function setPresent(mid,pid,present){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  if(!present){
    const who=(memberById(pid)||{}).name||'They';
    const ev=attendanceEvidence(m,pid);
    /* a completed role is hard proof they were here — refuse outright, and point
       at the fix, because the role outcome is the record that should change */
    if(ev.roles.length){
      toast(`${who} did ${ev.roles.join(' and ')} at this meeting. Set that role to Absent above if they missed it.`);
      render(); return;
    }
    /* softer traces: nominated in a vote, or voted from their phone */
    const soft=[];
    if(ev.nominated.length)soft.push(`was nominated for ${ev.nominated.join(', ')}`);
    if(ev.voted)soft.push('voted from the app');
    if(soft.length&&!confirm(`${who} ${soft.join(' and ')} at this meeting — that usually means they were there.\n\nMark them absent anyway?`)){ render(); return; }
  }
  const list=new Set(absentList(m));
  if(attendOptIn(m)){
    const pres=new Set(presentList(m));
    if(present){ pres.add(pid); list.delete(pid); }
    else{ pres.delete(pid); if(autoPresent(m,pid))list.add(pid); }
    m.config={...(m.config||{}),absent:[...list],present:[...pres]};
  }else{
    present?list.delete(pid):list.add(pid);
    m.config={...(m.config||{}),absent:[...list]};
  }
  saveMeetingConfig(m);
  rebuild(); render();
}
function markAllPresent(mid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  m.config={...(m.config||{}),absent:[]};
  saveMeetingConfig(m);
  rebuild(); render();
}
/* Credit a delivered speech to one of the speaker's pathways. Stored per slot
   on the meeting so re-crediting can undo the previous one — a member working
   two pathways at once can't be guessed at, so the officer says which. */
function creditSpeech(mid,slotKey,pathName){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const a=(m.assignments||{})[slotKey]; if(!a||!a.memberId)return;
  const credited={...((m.config||{}).credited||{})};
  const prev=credited[slotKey]||'';
  if(prev===pathName){ render(); return; }
  pathsUpdate(a.memberId,ps=>{
    const bump=(name,d)=>{
      const pe=ps.find(p=>p.name===name);
      if(pe)pe.projectsDone=Math.max(0,(pe.projectsDone||0)+d);
    };
    if(prev)bump(prev,-1);
    if(pathName)bump(pathName,1);
  });
  if(pathName)credited[slotKey]=pathName; else delete credited[slotKey];
  m.config={...(m.config||{}),credited};
  saveMeetingConfig(m);
  rebuild(); render();
}
/* A delivered speech is a Pathways project, and the credit dropdown was easy to
   walk straight past — a meeting could be marked reviewed with three speeches
   uncounted and nobody would know until an award was missed. Marking a meeting
   reviewed now asks about every completed speech with no project against it.
   The dropdown stays for corrections and for crediting after the fact. */
async function creditPending(mid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const credited=(m.config||{}).credited||{};
  const todo=Object.entries(m.assignments||{})
    .filter(([k,a])=>/^spk\|/.test(k)&&a&&a.memberId&&(a.status||'done')==='done'&&!credited[k])
    .map(([k,a])=>({k,memberId:a.memberId}));
  const NL=String.fromCharCode(10);
  for(const item of todo){
    const mem=memberById(item.memberId);
    /* guests have no pathway, and neither does a brand-new member */
    if(!mem||mem.external)continue;
    const paths=activePaths(mem);
    if(!paths.length)continue;
    let pick=null;
    if(paths.length===1){
      if(confirm(`Count ${mem.name}'s speech as a project on ${paths[0].name}?`+NL+NL+
                 `OK = credit it.`+NL+`Cancel = leave it uncounted.`))pick=paths[0].name;
    }else{
      const list=paths.map((p,i)=>`${i+1}. ${p.name}`).join(NL);
      const ans=prompt(`Which pathway does ${mem.name}'s speech count towards?`+NL+NL+list+NL+NL+
                       `Type a number, or leave it blank to skip.`,'1');
      const n=Number(ans);
      if(n>=1&&n<=paths.length)pick=paths[n-1].name;
    }
    if(pick)creditSpeech(mid,item.k,pick);
  }
}
async function setReviewed(id,v){
  if(v)await creditPending(id);
  const row=S.meetings.find(x=>x.id===id); if(row)row.reviewed=v;
  const m=state.meetings.find(x=>x.id===id);
  if(v&&m&&attendOptIn(m)){
    /* freeze the register so members' phones (which can't see others' votes)
       count the same attendance — see absentList() */
    const cfg={...(m.config||{}),absent:absentIds(m),attendSnap:true};
    if(row)row.config=cfg; m.config=cfg;
    sync(api.updateMeeting(id,{reviewed:v,config:cfg}));
  }else sync(api.updateMeeting(id,{reviewed:v}));
  rebuild(); render();
}

/* ================= SUGGESTIONS ================= */
const SUG_PILL={new:'other',planned:'other',done:'done',declined:'absent'};
const SUG_LABEL={new:'new',planned:'planned 👍',done:'done ✓',declined:'not now'};
function mySuggestionsHtml(pid){
  const mine=S.suggestions.filter(s=>s.profile_id===pid).sort((a,b)=>a.created_at<b.created_at?1:-1);
  if(!mine.length)return '';
  return `<div style="margin-top:10px">${mine.map(s=>`<div class="small" style="padding:4px 0;border-bottom:1px dashed var(--line)">
    <span class="pill ${SUG_PILL[s.status]}">${SUG_LABEL[s.status]}</span>
    ${esc(s.text)}
    ${s.admin_note?`<div class="muted" style="margin-top:2px">↳ ${esc(s.admin_note)}</div>`:''}
  </div>`).join('')}</div>`;
}
async function sugAdd(){
  const t=document.getElementById('sugText'); const text=t.value.trim();
  if(!text){toast('Write your suggestion first');return;}
  try{
    const row=await api.addSuggestion({profile_id:me.profileId,text,hide_name:document.getElementById('sugAnon').checked});
    S.suggestions.push(row); render(); toast('Sent to the officers — thank you! 💡');
  }catch(e){ toast('Could not send: '+(e.message||e)); }
}
function sugAdminHtml(){
  const list=[...S.suggestions].sort((a,b)=>a.created_at<b.created_at?1:-1);
  const fresh=list.filter(s=>s.status==='new').length;
  if(!list.length)return `<div class="card"><h3>💡 Suggestions</h3><div class="empty">Nothing yet — ask for ideas at the next meeting; members send them from their profile.</div></div>`;
  return `<div class="card"><h3>💡 Suggestions <span class="muted small">(${list.length}${fresh?`, ${fresh} new`:''})</span></h3>
    ${list.map(s=>{
      const who=s.hide_name?'<i>name hidden</i>':esc((memberById(s.profile_id)||{}).name||'former member');
      return `<div style="padding:8px 0;border-bottom:1px dashed var(--line)">
        <div><b>${esc(s.text)}</b></div>
        <div class="small muted">${who} · ${fmtWhen(s.created_at)}</div>
        <div class="row small" style="margin-top:6px">
          <select style="width:auto" onchange="sugStatus('${s.id}',this.value)">
            ${Object.keys(SUG_LABEL).map(k=>`<option value="${k}" ${s.status===k?'selected':''}>${SUG_LABEL[k]}</option>`).join('')}
          </select>
          <input type="text" class="grow" style="max-width:320px" id="sugr-${s.id}" placeholder="private reply — only this member sees it" value="${esc(s.admin_note||'')}" onchange="sugNote('${s.id}',this.value)">
          <button class="btn small" onclick="sugSend('${s.id}')" title="Only the member who sent this can see your reply, on My Profile">Send reply</button>
          <button class="btn ghost small" onclick="sugAnnounce('${s.id}')" title="Post this to everyone as a 'you said → we did' announcement">📣 Post to whole club</button>
          <button class="btn danger small" onclick="sugDel('${s.id}')">✕</button>
        </div>
      </div>`;
    }).join('')}
    <p class="small muted" style="margin-top:8px">“Hide my name” hides it from this list; as an officer you can still identify a suggestion if you must — so don't promise members full anonymity.</p>
  </div>`;
}
function sugStatus(id,v){ const s=S.suggestions.find(s=>s.id===id); if(s)s.status=v; sync(api.updSuggestion(id,{status:v})); render(); }
/* leaving the box saves too, so typed text is never lost; the button is what
   people look for, and both say who can see the reply (owner, Dec 2026) */
async function sugNote(id,v){
  const s=S.suggestions.find(s=>s.id===id); if(!s)return;
  const was=s.admin_note||'', now=v.trim(); if(was===now)return;
  s.admin_note=now;
  try{ await api.updSuggestion(id,{admin_note:now}); toast(now?'Reply sent ✓ Only this member can see it':'Reply removed'); }
  catch(e){ if(s.admin_note===now)s.admin_note=was; toast('Not sent. Check your internet and press Send reply again.'); }
}
function sugSend(id){
  const box=document.getElementById('sugr-'+id), s=S.suggestions.find(s=>s.id===id); if(!box||!s)return;
  const v=box.value.trim();
  if(!v&&!s.admin_note){ toast('Write your reply first'); box.focus(); return; }
  /* tapping the button already left the box, so it is usually on its way */
  if(v===(s.admin_note||''))toast('Reply sent ✓ Only this member can see it'); else sugNote(id,v);
}
async function sugAnnounce(id){
  const s=S.suggestions.find(s=>s.id===id); if(!s)return;
  const text=`💡 You said: “${s.text}” → ${s.admin_note||'Done!'}`;
  if(!await appConfirm(`Post this to the whole club?\n\n${text}`,'Post to everyone'))return;
  try{
    const row=await api.addAnnouncement(text); addOnce(S.announcements,row);
    if(s.status!=='done'){ s.status='done'; sync(api.updSuggestion(id,{status:'done'})); }
    render(); toast('Posted to the whole club 📣');
  }catch(e){ toast('Could not post: '+(e.message||e)); }
}
function sugDel(id){
  if(!confirm('Delete this suggestion?'))return;
  S.suggestions=S.suggestions.filter(s=>s.id!==id);
  sync(api.delSuggestion(id)); render();
}

/* ================= SIGNUP DRIVE ================= */
function copyText(t,msg){
  const done=()=>toast(msg||'Copied ✓');
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(done,()=>fallback());
  else fallback();
  function fallback(){
    const ta=document.createElement('textarea'); ta.value=t; ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); done(); }catch(e){ prompt('Copy this message:',t); }
    ta.remove();
  }
}
const APP_URL='https://wajahat934.github.io/toastmasters-club-app/';
function signupDriveHtml(){
  const mems=state.members.filter(m=>!m.external&&!m.archived);
  const withLogin=mems.filter(m=>m.hasAccount);
  const without=mems.filter(m=>!m.hasAccount);
  const pct=mems.length?Math.round(withLogin.length/mems.length*100):0;
  const invite=`🎤 *Rawalpindi Toastmasters — club app*\n\nBook your roles, see the agenda, track your Pathways progress and DCP goals, all in one place.\n\n👉 ${APP_URL}\n\nTap the link, choose *Create an account*, and an officer will approve you. On your phone use *Add to Home Screen* so it opens like an app.\n\nStuck? Message me and I'll set it up for you in 30 seconds.`;
  return `<div class="card">
    <h3>Signup drive <span class="muted small">(${withLogin.length} of ${mems.length} members — ${pct}%)</span></h3>
    <div class="bar ${pct>=80?'met':''}"><div style="width:${pct}%"></div></div>
    <div class="row" style="margin-top:10px">
      <button class="btn small" onclick="copyInvite()">📋 Copy WhatsApp invite</button>
      <span class="small muted">Paste it in the group, or send it to one person at a time — personal messages convert far better.</span>
    </div>
    <textarea id="inviteText" rows="7" style="width:100%;margin-top:8px;font-size:.85rem">${esc(invite)}</textarea>
    <h3 style="margin-top:14px">Not signed up yet (${without.length})</h3>
    ${without.length?without.map(m=>`<div class="row small" style="padding:4px 0;border-bottom:1px dashed var(--line)">
        <span class="grow">${esc(m.name)}</span>
        <button class="btn ghost small" onclick="copyNudge('${esc(m.name).replace(/'/g,'')}')">📋 personal nudge</button>
      </div>`).join('')
      :'<div class="empty">Everyone on the roster has an account 🎉</div>'}
    <p class="small muted" style="margin-top:8px">Tip: split this list between 3–4 members who already signed up — peer-to-peer beats a group broadcast.</p>
  </div>`;
}
function copyInvite(){ copyText(document.getElementById('inviteText').value,'Invite copied — paste it in WhatsApp'); }
function copyNudge(name){
  const first=String(name).split(' ')[0];
  copyText(`Hi ${first}! 👋 We've moved role booking to the club app — your past roles and Pathways progress are already in there waiting for you.\n\n👉 ${APP_URL}\n\nTap *Create an account* (takes 30 seconds) and I'll approve you right away. Want me to do it with you before the next meeting?`,'Personal nudge copied');
}
function openRolesMessage(mid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return '';
  const asg=m.assignments||{};
  /* reserved slots (double time for a long-format speech) are not offered */
  const open=slotListFor(m).filter(s=>{const a=asg[s.key]; return !(a&&a.memberId)&&!slotReserved(m,s.key)&&!slotBlocked(m,s.key);});
  const firstName=k=>{const a=asg[k]; const p=a&&a.memberId&&memberById(a.memberId); return p?titledFirst(p):null;};
  const wod=(m.wod||{}).word||'';
  const head=`🎤 *RTC Meeting — ${fmtDate(m.date)}*`+(m.theme?`\nTheme: *${m.theme}*`:'')
    +(wod?`\nWord of the Day: *${wod}*`:'')
    +(ttOn(m)?'':'\n⭐ Speakathon meeting')
    +(longSpeechIn(m)?'\n⏱ Long-format speech this week — one speech slot fewer':'');
  /* nudge the booked role owners for whatever is still unset */
  const tmod=firstName('tmod|0'), gram=firstName('gram|0');
  const asks=[];
  if(!m.theme&&tmod)asks.push(`🎯 Our TMOD ${tmod} is requested to pick the theme of the meeting in the app.`);
  if(!wod&&gram&&!noWod(m))asks.push(`📖 Our Grammarian ${gram} is requested to choose the Word of the Day in the app.`);
  const nudges=asks.length?`\n\n`+asks.join('\n'):'';
  /* the booked list doubles as a reminder to everyone who already has a role */
  const filled=slotListFor(m).filter(s=>{const a=asg[s.key];return a&&a.memberId&&memberById(a.memberId);})
    .map(s=>{const a=asg[s.key];return `• ${s.label}: ${titledName(memberById(a.memberId))}${(a.durationMin||0)>=LONG_MIN?` (⏱ ${a.durationMin} min)`:''}`;});
  const booked=filled.length?`\n\n*Already booked — your reminder:*\n`+filled.join('\n'):'';
  const ct=contestOf(m);
  if(ct&&S.signupsOn)return head+`\n\n🏆 *Contest meeting:* ${ct.names.map(n=>n+' Contest').join(' · ')}`
    +(contestOpen(m)?`\nWant to compete? Sign up in the app by *${fmtDeadline(ct.deadline)}* 👇\n${APP_URL}`:'\nSign-ups are closed — the line-up follows.');
  if(showcaseOf(m)&&S.signupsOn&&!showcaseOf(m).draw)return showcaseText(m)+(open.length?`\n\n*Other roles still open:*\n`+open.map(s=>`• ${s.label}`).join('\n'):'')+booked+nudges;
  if(!open.length)return head+`\n\nEvery role is booked — see you there! 🎉`+booked+nudges;
  return head+`\n\nThese roles are still open:\n`+open.map(s=>`• ${s.label}`).join('\n')+booked+nudges
    +`\n\nFirst come, first served — book yours in the app or via the link attached 👇\n${APP_URL}`;
}
function copyOpenRoles(mid){ copyText(openRolesMessage(mid),'Open-roles message copied — paste it in WhatsApp'); }
/* who-has-which-role roster + each speaker asked to send project details and
   evaluation form to their evaluator (Speaker N pairs with Evaluator N) */
function rolePlayersMessage(mid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return '';
  const asg=m.assignments||{};
  const memAt=k=>{const a=asg[k]; return a&&a.memberId&&memberById(a.memberId)||null;};
  const nameAt=k=>{const p=memAt(k); return p?titledName(p):null;};
  const wod=(m.wod||{}).word||'';
  let out=`🎤 *RTC Meeting — ${fmtDate(m.date)}*`+(m.theme?`\nTheme: *${m.theme}*`:'')
    +(wod?`\nWord of the Day: *${wod}*`:'')+(ttOn(m)?'':'\n⭐ Speakathon meeting');
  const filled=[],stillOpen=[];
  for(const s of slotListFor(m)){
    const n=nameAt(s.key);
    if(n){
      const a=asg[s.key];
      filled.push(`• ${s.label}: ${n}${(a.durationMin||0)>=LONG_MIN?` (⏱ ${a.durationMin} min)`:''}`);
    }else if(!slotReserved(m,s.key)&&!slotBlocked(m,s.key))stillOpen.push(s.label);
  }
  if(filled.length)out+=`\n\n*Role players:*\n`+filled.join('\n');
  const asks=[];
  const sc=showcaseOf(m);
  for(let i=0;i<speakersFor(m);i++){
    const sm=memAt('spk|'+i), spk=sm&&titledFirst(sm);
    const ev=sc?Array.from({length:sc.evals},(_,j)=>nameAt('eval|'+(i*sc.evals+j))).filter(Boolean).join(', '):nameAt('eval|'+i);
    if(spk)asks.push(ev?`• ${spk} → please share your project details and evaluation form with ${ev}`
                       :`• ${spk} → your evaluator slot is still open; share your project details once it's booked`);
  }
  if(asks.length)out+=`\n\n*Speakers, before the meeting:*\n`+asks.join('\n');
  if(stillOpen.length)out+=`\n\nStill open: ${stillOpen.join(', ')} — book in the app 👇\n${APP_URL}`;
  return out;
}
function copyRolePlayers(mid){ copyText(rolePlayersMessage(mid),'Role list copied — paste it in WhatsApp'); }

/* ================= ADMIN: members & accounts ================= */
let memView='roster';
function viewMembers(){
  if(!isFull&&['matrix','signup','urdu'].includes(memView))memView='roster';   /* hidden for officers */
  const {h,abs}=roleHistory();
  const pending=state.members.filter(m=>m.hasAccount&&!m.approved&&!m.archived);
  let html=`<h2>Members</h2>`;
  if(pending.length){
    html+=`<div class="card" style="border-color:var(--gold)"><h3>Waiting for approval</h3>
      ${pending.map(m=>{
        const match=state.members.find(x=>!x.hasAccount&&!x.external&&!x.archived&&x.id!==m.id&&x.name.trim().toLowerCase()===m.name.trim().toLowerCase());
        return `<div class="row" style="padding:4px 0">
        <span class="grow"><b>${esc(m.name)}</b> <span class="muted small">${esc(m.email)}</span></span>
        ${!isFull?'<span class="muted small">the full admin (VPE) approves sign-ups</span>':`${match?`<button class="btn good small" onclick="approveMerge('${m.id}','${match.id}')" title="Link this login to the existing roster entry so their booking history carries over">Approve &amp; merge with roster</button>`:''}
        <select onchange="if(this.value){mergeProfiles('${m.id}',this.value);}" style="width:auto" title="Link this login to a roster entry even if the names differ">
          <option value="">Merge into roster entry…</option>
          ${state.members.filter(x=>!x.hasAccount&&!x.archived&&x.id!==m.id).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}
        </select>
        <button class="btn ${match?'ghost':'good'} small" onclick="approveMember('${m.id}',true)">Approve as new</button>
        <button class="btn danger small" onclick="delMember('${m.id}')">Reject</button>`}
      </div>`;}).join('')}</div>`;
  }
  html+=`<div class="card sub"><div class="row">
    <input type="text" id="nmName" class="grow" placeholder="Full name" style="min-width:180px">
    <label class="small"><input type="checkbox" id="nmExt" onchange="document.getElementById('nmClub').style.display=this.checked?'':'none'"> External guest</label>
    <input type="text" id="nmClub" placeholder="Home club" style="display:none;max-width:160px">
    <button class="btn" onclick="addMember()">Add (no account)</button>
  </div>
  <p class="small muted" style="margin:6px 0 0">Members with accounts sign themselves up on the login page; you approve them above. Add people here only for roster-without-login (or guests).</p></div>
  <div class="row" style="margin-bottom:12px">
    <button class="btn ${memView==='roster'?'':'ghost'} small" onclick="memView='roster';render()">Roster</button>
    <button class="btn ${memView==='mentors'?'':'ghost'} small" onclick="mentorsOpen()">🤝 Mentors</button>
    ${isFull?`<button class="btn ${memView==='matrix'?'':'ghost'} small" onclick="memView='matrix';render()">Role history matrix</button>`:''}
    ${isFull?`<button class="btn ${memView==='signup'?'':'ghost'} small" onclick="memView='signup';render()">Signup drive</button>`:''}
    <button class="btn ${memView==='sug'?'':'ghost'} small" onclick="memView='sug';render()">💡 Suggestions${S.suggestions.filter(s=>s.status==='new').length?' ('+S.suggestions.filter(s=>s.status==='new').length+')':''}</button>
    ${isFull?`<button class="btn ${memView==='urdu'?'':'ghost'} small" onclick="memView='urdu';render()">اردو نام</button>`:''}
  </div>`;
  if(memView==='mentors')return html+mentorsHtml();
  if(memView==='matrix')return html+roleMatrix(h,abs);
  if(memView==='signup')return html+signupDriveHtml();
  if(memView==='sug')return html+sugAdminHtml();
  if(memView==='urdu')return html+urduNamesHtml();
  const active=state.members.filter(m=>!m.archived&&(m.approved||!m.hasAccount));
  html+=notSeenLatelyHtml(active);
  if(!active.length)html+=`<div class="empty">No members yet.</div>`;
  /* RTC members first; people from other clubs (home_club set) fold away
     under their own heading, grouped by club, so the roster reads as the
     club's own list */
  const own=active.filter(m=>!m.external), guests=active.filter(m=>m.external);
  html+=`<h3 style="margin:14px 0 8px">RTC members <span class="muted small">(${own.length})</span></h3>`;
  for(const mem of own)html+=memberCard(mem,h[mem.id]||{},abs[mem.id]||0);
  if(guests.length){
    const clubs={};
    for(const g of guests){ const c=(g.homeClub||'other club').trim(); const k=c.toLowerCase(); (clubs[k]=clubs[k]||{name:c,list:[]}).list.push(g); }
    const order=Object.keys(clubs).sort((a,b)=>(a==='other club')-(b==='other club')||a.localeCompare(b));
    html+=`<details class="card sub" style="margin-top:14px" ${guestsOpen?'open':''} ontoggle="guestsToggle(this.open)">
      <summary style="cursor:pointer"><b>Guests from other clubs</b> <span class="muted small">(${guests.length})</span></summary>
      ${order.map(k=>`<h4 style="margin:12px 0 6px">${esc(clubs[k].name)} <span class="muted small">(${clubs[k].list.length})</span></h4>
        ${clubs[k].list.map(mem=>memberCard(mem,h[mem.id]||{},abs[mem.id]||0)).join('')}`).join('')}
    </details>`;
  }
  const archived=state.members.filter(m=>m.archived);
  if(archived.length){
    html+=`<details class="card sub"><summary class="small" style="cursor:pointer">Deactivated (${archived.length})</summary>`+
      archived.map(m=>`<div class="row" style="padding:6px 0"><span class="grow">${esc(m.name)}</span><button class="btn ghost small" onclick="toggleArchive('${m.id}')">Reactivate</button></div>`).join('')+`</details>`;
  }
  return html;
}
/* Retention radar, admins only (this whole tab is admin-only): who has not
   held a role in a while. The cheapest retention tool a club has is the TMOD
   calling exactly these people before booking closes. External guests and
   absent-marked bookings do not count as being seen. */
let guestsOpen=false;
function guestsToggle(o){ guestsOpen=o; }
const NOT_SEEN_WEEKS=6;
function notSeenLatelyHtml(active){
  const t=todayStr();
  const last={};
  for(const m of state.meetings){
    if(m.cancelled||m.date>=t)continue;
    for(const [k,a] of Object.entries(m.assignments||{})){
      if(!a||!a.memberId||a.status==='absent')continue;
      if(!last[a.memberId]||m.date>last[a.memberId])last[a.memberId]=m.date;
    }
  }
  const rows=active.filter(m=>!m.external)
    .map(m=>{
      const d=last[m.id];
      const weeks=d?Math.floor((+parseD(t)-+parseD(d))/(7*864e5)):null;
      return {m,d,weeks};
    })
    .filter(r=>r.weeks===null||r.weeks>=NOT_SEEN_WEEKS)
    .sort((a,b)=>(b.weeks===null?999:b.weeks)-(a.weeks===null?999:a.weeks));
  if(!rows.length)return '';
  return `<div class="card" style="border-color:var(--gold)">
    <h3 style="margin:0 0 4px">🌱 Not seen in a role for ${NOT_SEEN_WEEKS}+ weeks</h3>
    <p class="small muted" style="margin:0 0 6px">A personal invite from the TMOD works better than any broadcast — this list is only visible to officers.</p>
    <div class="row" style="flex-wrap:wrap;gap:6px">
      ${rows.map(r=>`<span class="chip ${r.weeks===null?'bad':''}" title="${r.d?('last role: '+esc(fmtDate(r.d))):'no role on record'}">${esc(r.m.name)} — ${r.weeks===null?'never':r.weeks+' wks'}</span>`).join('')}
    </div>
  </div>`;
}
function memberCard(mem,hist,absCount){
  const roleChips=Object.entries(hist).sort((a,b)=>b[1]-a[1]).map(([r,c])=>`<span class="chip">${esc(r)} ×${c}</span>`).join('')||`<span class="muted small">no roles yet</span>`;
  const cl=currentLevel(mem);
  return `<details class="mem" id="mem-${mem.id}">
    <summary>
      <span class="mname">${esc(mem.name)}</span>
      ${isDTM(mem)?'<span class="pill dtm" title="Distinguished Toastmaster">🎖 DTM</span>':''}
      ${mem.role==='admin'?'<span class="pill admin">admin</span>':mem.role==='officer'?'<span class="pill admin">officer</span>':''}
      ${mem.hasAccount?'':'<span class="pill guest">no login</span>'}
      ${mem.external?`<span class="pill guest">guest · ${esc(mem.homeClub||'other club')}</span>`:pathSummary(mem)}
      ${absCount?`<span class="chip bad small">absent ×${absCount}</span>`:''}
    </summary>
    <div class="body">
      <div class="row" style="margin-bottom:${mem.external?'0':'10px'}">
        <div><label class="small muted">Name</label><br>
          <input type="text" value="${esc(mem.name)}" style="max-width:220px" onchange="setMem('${mem.id}','name',this.value)"></div>
        ${mem.external?`<div><label class="small muted">Home club</label><br>
          <input type="text" value="${esc(mem.homeClub)}" style="max-width:180px" onchange="setMem('${mem.id}','homeClub',this.value)"></div>`
        :`<div><label class="small muted">🎂 Birthday${(()=>{const n=S.birthdayChanges.filter(c=>c.profile_id===mem.id&&!c.by_admin).length;return n?` <span class="chip bad small">changed ${n}×</span>`:'';})()}</label><br>${bdaySelects(mem.id,mem.birthday)}</div>
          ${S.profiles.some(p=>'joined' in p)?`<div><label class="small muted" title="Sets the newcomer points boost — fades to none after 6 months">🗓 Joined RTC</label><br>
            <input type="month" style="width:auto" value="${esc((mem.joined||'').slice(0,7))}" onchange="setMem('${mem.id}','joined',this.value?this.value+'-01':null)"></div>`:''}`}
      </div>
      ${mem.external?'':`
      ${pathsBlock(mem)}
      <div class="sect">
        <h3>Level completions <span class="muted small">(dated — these feed the DCP)</span></h3>
        ${(mem.awards||[]).map(a=>`<div class="row small" style="padding:2px 0">
          <span class="chip gold">Level ${esc(a.level)}${a.path?' · '+esc(a.path):''}</span><span class="muted">${fmtDate(a.date)}</span>
          <button class="btn ghost small" onclick="delAward('${mem.id}','${a.id}')">✕</button></div>`).join('')||'<div class="muted small">none recorded</div>'}
        <div class="row" style="margin-top:6px">
          <select id="aw-p-${mem.id}" style="width:auto">
            ${memPaths(mem).map(pe=>`<option ${pe.done?'':'selected'}>${esc(pe.name)}</option>`).join('')||'<option value="">(no pathway set)</option>'}
          </select>
          <select id="aw-l-${mem.id}" style="width:auto">${['1','2','3','4','5','DTM'].map(l=>`<option ${String(cl+1)===l?'selected':''}>${l}</option>`).join('')}</select>
          <input type="date" id="aw-d-${mem.id}" value="${todayStr()}" style="width:auto">
          <button class="btn small" onclick="addAward('${mem.id}')">Record completion</button>
        </div>
      </div>
      <div class="sect">
        <h3>Personal goals</h3>
        ${(mem.goals||[]).map(g=>`<div class="row small" style="padding:2px 0">
          <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" ${g.done?'checked':''} onchange="admGoalToggle('${g.id}',this.checked,'${mem.id}')">
          <span style="${g.done?'text-decoration:line-through;color:var(--muted)':''}">${esc(g.text)}</span></label>
          <button class="btn ghost small" onclick="admGoalDel('${g.id}','${mem.id}')">✕</button></div>`).join('')||'<div class="muted small">no goals set</div>'}
        <div class="row" style="margin-top:6px">
          <input type="text" id="goal-${mem.id}" placeholder="e.g. Finish Level 2 by December" class="grow" style="max-width:340px">
          <button class="btn small" onclick="admGoalAdd('${mem.id}')">Add goal</button>
        </div>
      </div>`}
      ${isFull&&pathOn&&mem.hasAccount&&!mem.external&&mem.id!==me.profileId?`<div class="sect row small"><span class="grow">🌱 Private speaking path to the Ice Breaker</span><button class="btn small" onclick="pathStart('${mem.id}')">Start a path</button></div>`:''}
      <div class="sect"><h3>Roles completed</h3>${roleChips}</div>
      <div class="sect row">
        ${!isFull?'':`<select onchange="if(this.value){mergeProfiles('${mem.id}',this.value);}" style="width:auto" title="${mem.external?'This guest joined RTC (or signed up separately)? Merge their guest history into their RTC entry':'Combine this entry with another — bookings, history and awards merge'}">
          <option value="">${mem.external?'Merge this guest into RTC member…':'Merge into…'}</option>
          ${/* a guest entry may merge INTO an RTC member (the member keeps their
               login, name, pathways and birthday; the guest's history moves over);
               a member entry still never merges into a guest */
            state.members.filter(x=>x.id!==mem.id&&(mem.external||!x.external)&&!x.archived&&!(x.hasAccount&&mem.hasAccount)).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('')}
        </select>`}
        ${isFull&&mem.hasAccount?`<label class="small muted">Rights
          <select style="width:auto" onchange="setRole('${mem.id}',this.value)" title="Officer = runs meetings (bookings, agenda, voting). Full admin = also settings, mass moves, members admin.">
            ${[['member','Member'],['officer','Officer'],['admin','Full admin']].map(([v,t])=>`<option value="${v}" ${(mem.role||'member')===v?'selected':''}>${t}</option>`).join('')}
          </select></label>`:''}
        ${isFull&&mem.hasAccount&&['officer','admin'].includes(mem.role)?`<label class="small" style="display:flex;gap:6px;align-items:center" title="For someone who finds the officer screens hard. They can still switch to the officer view when they need it.">
          <input type="checkbox" ${memberFirst(mem.id)?'checked':''} onchange="setMemberFirst('${mem.id}',this.checked)"> Open the app in member view</label>`:''}
        ${isFull?`<button class="btn ghost small" onclick="toggleArchive('${mem.id}')">${mem.archived?'Reactivate':'Deactivate'}</button>
        <button class="btn danger small" onclick="delMember('${mem.id}')">Delete permanently</button>`:''}
      </div>
    </div>
  </details>`;
}
function roleMatrix(h,abs){
  const roles=state.settings.roles.filter(r=>!UNTRACKED_ROLES.includes(r.id)).map(r=>r.name);
  const extras=new Set();
  for(const per of Object.values(h))for(const r of Object.keys(per))if(!roles.includes(r))extras.add(r);
  const cols=[...roles,...extras];
  const mems=state.members.filter(m=>!m.archived);
  return `<div class="card"><div class="tblwrap"><table>
    <thead><tr><th>Member</th>${cols.map(c=>`<th class="num">${esc(c)}</th>`).join('')}<th class="num">Absences</th></tr></thead>
    <tbody>${mems.map(m=>{
      const per=h[m.id]||{};
      return `<tr><td>${esc(m.name)}${m.external?' <span class="pill guest">guest</span>':''}</td>
        ${cols.map(c=>`<td class="num">${per[c]||'·'}</td>`).join('')}
        <td class="num">${abs[m.id]||'·'}</td></tr>`;
    }).join('')}</tbody></table></div>
    <p class="small muted">Counts come from past meetings (auto-completed unless marked absent / another role).</p></div>`;
}
async function addMember(){
  const name=document.getElementById('nmName').value.trim(); if(!name){toast('Enter a name first');return;}
  const ext=document.getElementById('nmExt').checked;
  try{
    const row=await api.insertProfile({name,home_club:ext?(document.getElementById('nmClub').value.trim()||'other club'):null,approved:true,active:true,role:'member'});
    S.profiles.push(row); rebuild(); render(); toast(name+' added');
  }catch(e){ toast('Could not add: '+(e.message||e)); }
}
function setMem(id,k,v){
  const mem=memberById(id); if(!mem)return;
  if(k==='name'){ v=String(v).trim(); if(!v){toast('Name cannot be empty');render();return;} }
  mem[k]=v;
  const p=S.profiles.find(p=>p.id===id);
  const col={path:'path',baseLevel:'base_level',projectsDone:'projects_done',name:'name',homeClub:'home_club',birthday:'birthday',joined:'joined'}[k];
  if(p&&col)p[col]=v;
  sync(api.updateProfile(id,{[col]:v}));
  if(k!=='path'){render();keepOpen(id);}
}
async function addAward(id){
  const level=document.getElementById('aw-l-'+id).value;
  const date=document.getElementById('aw-d-'+id).value||todayStr();
  const pathName=(document.getElementById('aw-p-'+id)||{}).value||'';
  const mem=memberById(id);
  try{
    const row=await api.addAward({profile_id:id,level,path:pathName||mem.path||'',date});
    S.awards.push(row);
    /* a completed level resets the project counter on THAT pathway
       (falling back to the only pathway when none was picked) */
    const paths=JSON.parse(JSON.stringify(memPaths(mem)));
    const pe=paths.find(x=>x.name===pathName)||(paths.length===1?paths[0]:null);
    if(pe)pe.projectsDone=0;
    const p=S.profiles.find(p=>p.id===id); if(p)p.paths=paths;
    sync(api.updateProfile(id,{paths}));
    rebuild();render();keepOpen(id);toast('Level '+level+' recorded 🎉');
  }catch(e){ toast('Could not record: '+(e.message||e)); }
}
function delAward(memId,awardId){
  S.awards=S.awards.filter(a=>a.id!==awardId);
  sync(api.delAward(awardId));
  rebuild();render();keepOpen(memId);
}
async function admGoalAdd(memId){
  const inp=document.getElementById('goal-'+memId); const text=inp.value.trim(); if(!text)return;
  try{ const row=await api.addGoal({profile_id:memId,text}); S.goals.push(row); rebuild();render();keepOpen(memId); }
  catch(e){ toast('Could not save goal'); }
}
function admGoalToggle(id,done,memId){ const g=S.goals.find(g=>g.id===id); if(g)g.done=done; sync(api.updGoal(id,{done})); rebuild();render();keepOpen(memId); }
function admGoalDel(id,memId){ S.goals=S.goals.filter(g=>g.id!==id); sync(api.delGoal(id)); rebuild();render();keepOpen(memId); }
/* Merge one profile into another: bookings, history, awards and goals move
   to the surviving entry; the login (if any) carries over; the duplicate goes. */
async function mergeProfiles(fromId,intoId){
  if(!fullOnly())return;
  const from=S.profiles.find(p=>p.id===fromId), into=S.profiles.find(p=>p.id===intoId);
  if(!from||!into||fromId===intoId)return;
  if(from.auth_id&&into.auth_id){ toast('Both entries have logins — merge is for combining a login with a roster entry. Deactivate one instead.'); render(); return; }
  /* whoever brings the login brings their own name — that's the spelling the
     member chose for themselves, so it must survive the merge */
  const keepName=from.auth_id?from.name:into.name;
  if(!confirm(`Merge “${from.name}” into “${into.name}”?\n\nAll bookings, role history, awards and goals combine into one record, kept under the name “${keepName}”.`)){ render(); return; }
  try{
    await api.reassignData(fromId,intoId);
    await api.deleteProfile(fromId);
    const patch={approved:true,active:true,name:keepName};
    if(from.auth_id){ patch.auth_id=from.auth_id; patch.email=from.email; }
    await api.updateProfile(intoId,patch);
    for(const a of S.assignments)if(a.profile_id===fromId)a.profile_id=intoId;
    for(const a of S.awards)if(a.profile_id===fromId)a.profile_id=intoId;
    for(const g2 of S.goals)if(g2.profile_id===fromId)g2.profile_id=intoId;
    S.profiles=S.profiles.filter(p=>p.id!==fromId);
    Object.assign(into,patch);
    rebuild(); mentorMerge(fromId,intoId); render(); toast('Merged ✓');
  }catch(e){ toast('Merge failed: '+(e.message||e)); }
}
async function approveMerge(pendId,rosterId){
  if(!fullOnly())return;
  const pend=S.profiles.find(p=>p.id===pendId); if(!pend)return;
  try{
    /* the signed-up member's own spelling of their name wins */
    const patch={auth_id:pend.auth_id,email:pend.email,name:pend.name,approved:true,active:true};
    await api.deleteProfile(pendId);                      // free the unique auth_id first
    await api.updateProfile(rosterId,patch);
    S.profiles=S.profiles.filter(p=>p.id!==pendId);
    const r=S.profiles.find(p=>p.id===rosterId);
    if(r)Object.assign(r,patch);
    rebuild();render();toast('Merged & approved ✓');
  }catch(e){ toast('Merge failed: '+(e.message||e)); }
}
function approveMember(id,ok){
  if(!fullOnly())return;
  const p=S.profiles.find(p=>p.id===id); if(p)p.approved=ok;
  /* approving a new sign-up stamps their join month (newcomer boost starts
     now) unless one is set; officers can still change it on the member card.
     Guests and merges into older roster entries are left alone. */
  const patch={approved:ok};
  const stamp=ok&&p&&('joined' in p)&&!p.joined&&!p.home_club;
  if(stamp){ patch.joined=todayStr().slice(0,7)+'-01'; p.joined=patch.joined; }
  sync(api.updateProfile(id,patch));
  rebuild();render();toast(ok?(stamp?`Approved ✓ — joined ${ymLabel(patch.joined.slice(0,7))} (change it on their card)`:'Approved ✓'):'Updated');
}
function setRole(id,role){
  if(!fullOnly())return;
  if(id===me.profileId&&role!=='admin'&&!confirm('Remove YOUR OWN full admin rights?')){ render(); return; }
  const p=S.profiles.find(p=>p.id===id); if(p)p.role=role;
  sync(api.updateProfile(id,{role}));
  rebuild();render();toast(role==='admin'?'Now a full admin':role==='officer'?'Now an officer':'Now a member');
}
function toggleArchive(id){
  if(!fullOnly())return;
  const p=S.profiles.find(p=>p.id===id); if(!p)return;
  p.active=!p.active;
  sync(api.updateProfile(id,{active:p.active}));
  rebuild();render();
}
function delMember(id){
  if(!fullOnly())return;
  const m=memberById(id); if(!m)return;
  if(!confirm('Delete '+m.name+' permanently? Their role history and bookings disappear too. Deactivating is usually better.'))return;
  S.profiles=S.profiles.filter(p=>p.id!==id);
  S.assignments=S.assignments.filter(a=>a.profile_id!==id);
  S.awards=S.awards.filter(a=>a.profile_id!==id);
  S.goals=S.goals.filter(g=>g.profile_id!==id);
  sync(api.deleteProfile(id));
  rebuild();render();
}
function keepOpen(id){ const el=document.getElementById('mem-'+id); if(el)el.open=true; }

/* ================= ADMIN: DCP ================= */
let dcpSelYear=null;
function viewDCP(){
  const yrs=new Set([currentClubYear()]);
  for(const m of state.members)for(const a of (m.awards||[]))if(a.date)yrs.add(clubYearOf(a.date));
  for(const y of Object.keys(state.dcp))yrs.add(Number(y));
  const years=[...yrs].sort((a,b)=>b-a);
  const yr=dcpSelYear??currentClubYear();
  const d=dcpYear(yr);
  const goals=dcpGoals(yr);
  const met=goals.filter(g=>g.met).length;
  const cur=d.current===''?null:Number(d.current);
  const net=(d.base!==''&&d.current!=='')?Number(d.current)-Number(d.base):null;
  const stdMem=(cur!=null&&cur>=20)||(net!=null&&net>=3);
  const tiers=[
    {name:'Distinguished',need:5,memOk:stdMem,memLabel:'20 members or +3 net'},
    {name:'Select Distinguished',need:7,memOk:stdMem,memLabel:'20 members or +3 net'},
    {name:'President’s Distinguished',need:9,memOk:stdMem,memLabel:'20 members or +3 net'},
    {name:'Smedley Distinguished',need:10,memOk:cur!=null&&cur>=25,memLabel:'25 members'}
  ];
  let html=`<h2>Distinguished Club Program</h2>
  <div class="row" style="margin-bottom:10px">
    <label class="small muted">Club year</label>
    <select style="width:auto" onchange="dcpSelYear=Number(this.value);render()">
      ${years.map(y=>`<option value="${y}" ${y===yr?'selected':''}>${y}–${String(y+1).slice(2)}</option>`).join('')}
    </select>
    <button class="btn small no-print" style="margin-left:auto" onclick="printDcp()" title="Goals, standing and every member's pathway progress — on paper or as a PDF">🖨 Print</button>
  </div>
  <p class="print-only small">Printed ${fmtDate(todayStr())} · Club year ${yr}–${String(yr+1).slice(2)}</p>
  <div class="banner">
    <div class="row">
      <strong>${met}/10 goals met</strong>
      <span class="small muted">base (Jul 1) <input type="number" value="${esc(d.base)}" onchange="setDcp(${yr},'base',this.value)">
        now <input type="number" value="${esc(d.current)}" onchange="setDcp(${yr},'current',this.value)">
        ${net!=null?`· net ${net>=0?'+':''}${net}`:''}</span>
      <label class="small" style="display:flex;gap:6px;align-items:center;margin-left:10px">
        <input type="checkbox" ${d.csp?'checked':''} onchange="setDcp(${yr},'csp',this.checked)"> Club Success Plan submitted
      </label>
    </div>
    <div class="tblwrap" style="margin-top:8px"><table>
      <thead><tr><th>Status</th><th>Goals</th><th>Membership</th><th>Standing</th></tr></thead><tbody>
      ${tiers.map(t=>{
        const goalsOk=met>=t.need;
        const achieved=goalsOk&&t.memOk&&d.csp;
        const needs=[];
        if(!goalsOk)needs.push(`${t.need-met} more goal${t.need-met>1?'s':''}`);
        if(!t.memOk)needs.push(t.name.startsWith('Smedley')&&cur!=null?`${25-cur} more members`:'membership');
        if(!d.csp)needs.push('Club Success Plan');
        return `<tr><td><b>${t.name}</b></td>
          <td class="num">${Math.min(met,t.need)}/${t.need}</td>
          <td>${t.memOk?'✓':'✗'} <span class="muted small">${t.memLabel}</span></td>
          <td>${achieved?'<span class="pill done">Achieved 🏆</span>':`<span class="muted small">needs ${needs.join(' + ')}</span>`}</td></tr>`;
      }).join('')}
      </tbody></table></div>
  </div>
  <div class="goalgrid">
    ${goals.map(g=>`<div class="goal ${g.met?'met':''}">
      <div class="gnum">Goal ${g.n} ${g.met?'· <b style="color:var(--good)">met ✓</b>':''}</div>
      <div class="gtitle">${g.t}</div>
      <div class="small muted">${g.cur} / ${g.tgt}</div>
      <div class="bar ${g.met?'met':''}"><div style="width:${Math.min(100,g.cur/g.tgt*100)}%"></div></div>
      ${goalControls(g.n,yr,d)}
    </div>`).join('')}
  </div>`;
  const b=candidatesByGoal();
  const sections=[
    {title:'Goal 1 — Level 1 completions',list:b[1],unmet:!goals[0].met},
    {title:'Goals 2 & 3 — Level 2 completions',list:b[2],unmet:!goals[1].met||!goals[2].met},
    {title:'Goal 4 — Level 3 completions',list:b[3],unmet:!goals[3].met},
    {title:'Goals 5 & 6 — Level 4 / 5 / DTM',list:b[45],unmet:!goals[4].met||!goals[5].met}
  ];
  html+=`<h2>Who is most likely to get us there</h2>
  <p class="small muted">One entry per active pathway — a member on a second path can earn Level 1 again while finishing Level 4 on the first, and both count. Ranked by momentum: projects finished in that path's current level (×2) plus speeches this club year.</p>`;
  let any=false;
  for(const s of sections){
    if(!s.list.length)continue; any=true;
    html+=`<div class="card"><h3>${s.title} <span class="muted small">(${s.list.length})</span> ${s.unmet?'':'<span class="pill done">goal met</span>'}</h3>
      <div class="cand" style="border-bottom:1px solid var(--line)"><span class="score muted small" style="font-family:var(--sans);font-weight:600">momentum</span><span class="grow muted small">member — pathway and progress</span></div>
      ${s.list.map(c=>`<div class="cand">
        <span class="score" title="Momentum ${c.score} = ${c.pe.projectsDone||0} project${(c.pe.projectsDone||0)===1?'':'s'} ×2 + ${c.speeches} speech${c.speeches===1?'':'es'} this club year">${c.score}</span>
        <span class="grow"><b>${esc(c.m.name)}</b> <span class="muted small">— ${esc(c.pe.name)}: Level ${c.cl} done, ${c.pe.projectsDone||0} project${(c.pe.projectsDone||0)===1?'':'s'} into Level ${Math.min(c.cl+1,5)}, ${c.speeches} speech${c.speeches===1?'':'es'} this year</span></span>
        <button class="btn ghost small" onclick="setTab('members');setTimeout(()=>{keepOpen('${c.m.id}');document.getElementById('mem-${c.m.id}')?.scrollIntoView()},50)">open</button>
      </div>`).join('')}</div>`;
  }
  if(!any)html+=`<div class="empty">Add members with paths and levels to see predictions.</div>`;
  html+=dcpPlanHtml(yr)+memberProgressHtml(yr);
  /* nobody should be invisible here: members without a pathway can't be
     ranked, so list them so an officer can ask what path they're on */
  const noPath=state.members.filter(m=>!m.external&&!m.archived&&!activePaths(m).length);
  if(noPath.length)
    html+=`<div class="card" style="border-color:var(--maroon)">
      <h3>No active pathway set <span class="muted small">(${noPath.length})</span></h3>
      <p class="small muted">These members can't be counted towards any education goal until their pathway is recorded — ask them which path they're on, then set it on their card.</p>
      ${noPath.map(m=>`<div class="cand"><span class="grow"><b>${esc(m.name)}</b>${memPaths(m).length?' <span class="muted small">— all pathways marked completed</span>':''}</span>
        <button class="btn ghost small" onclick="setTab('members');setTimeout(()=>{keepOpen('${m.id}');document.getElementById('mem-${m.id}')?.scrollIntoView()},50)">open</button></div>`).join('')}
    </div>`;
  return html;
}
/* ---- DCP speech plan (officers only) ----
   Rotation of the DCP candidates fitted to the club's yearly meetings plan
   (RTC_Revised_Meetings_Education_Plan_2026-27, revised with the VPE on
   2026-10-08): no Pathways speeches at education sessions, Urdu and joint
   meetings, the January contests or the Murree trip; speakathons take
   several candidates; online Ramadan meetings count; 3-week gap kept. The
   6-week January break is why Nov-Dec routine meetings carry two. Stored in
   the year's dcp row — that table is admin-only by RLS and members' phones
   never load it, so this adds nothing to the member app. Until an officer
   edits it, the agreed plan below is shown. Status is read live from the
   bookings: booked / spoke / missed. */
const DCP_PLAN_DEFAULT={2026:[
  ['2026-10-17','Laiba Abaidullah','L1 · 1/2 (already booked)',''],
  ['2026-10-31','Taifoor Ahmad','L2 · 1/1 · Speakathon 3','Level 2 ✓'],
  ['2026-10-31','Sundas Sarfraz','L5 · 1/2 · Speakathon 3',''],
  ['2026-10-31','Shahnawaz Ali','L1 · 1/2 · Speakathon 3',''],
  ['2026-11-07','Laiba Abaidullah','L1 · 2/2','Level 1 ✓ — Goal 1'],
  ['2026-11-07','Muhammad Wajahat','L3 · 1/2',''],
  ['2026-11-28','Shaique Ahmed Rizwan','L3 · 1/3',''],
  ['2026-11-28','Amir Mahmood','L2 · 1/3',''],
  ['2026-12-05','Sundas Sarfraz','L5 · 2/2','Level 5 ✓ — Goal 6'],
  ['2026-12-05','Shahnawaz Ali','L1 · 2/2','Level 1 ✓'],
  ['2026-12-26','Laiba Abaidullah','L2 · 1/3 · Speakathon 4',''],
  ['2026-12-26','Muhammad Wajahat','L3 · 2/2 · Speakathon 4','Level 3 ✓'],
  ['2026-12-26','Shaique Ahmed Rizwan','L3 · 2/3 · Speakathon 4',''],
  ['2027-01-02','','Jan 2–30: contests + Murree trip — no Pathways speeches',''],
  ['2027-02-06','Shaique Ahmed Rizwan','L3 · 3/3','Level 3 ✓ — Goal 4'],
  ['2027-02-06','Amir Mahmood','L2 · 2/3',''],
  ['2027-02-13','Laiba Abaidullah','L2 · 2/3 · online',''],
  ['2027-02-20','Shahnawaz Ali','L2 · 1/3 (backup) · online',''],
  ['2027-02-27','Amir Mahmood','L2 · 3/3 · online','Level 2 ✓'],
  ['2027-03-06','Laiba Abaidullah','L2 · 3/3 · online','Level 2 ✓ — Goals 2 & 3'],
  ['2027-03-13','Shahnawaz Ali','L2 · 2/3 (backup)',''],
  ['2027-03-20','','Speakathon 5 — buffer for anyone who missed a turn',''],
  ['2027-04-10','Shahnawaz Ali','L2 · 3/3 (backup)','Level 2 ✓ (backup for Goal 3)'],
  ['2027-04-17','','buffer — last routine meeting before April ends','']
].map(([date,name,step,result])=>({date,name,step,result}))};
/* officers who edited an older version of the plan can go back to the
   recommended one (it is only a default until someone saves) */
function dcpPlanReset(yr){
  if(!confirm('Replace this plan with the recommended one? Your edits to the plan are lost.'))return;
  delete dcpYear(yr).plan; S.dcp=state.dcp;
  sync(api.saveDcp(yr,state.dcp[yr])); render();
}
let dcpPlanEdit=false;
function dcpPlan(yr){ const d=dcpYear(yr); return Array.isArray(d.plan)?d.plan:(DCP_PLAN_DEFAULT[yr]||[]); }
function dcpPlanStatus(row){
  if(!row.name)return '';
  const mem=state.members.find(m=>m.name.trim().toLowerCase()===row.name.trim().toLowerCase());
  if(!mem)return '<span class="pill absent">name not found</span>';
  const m=planMeeting(row.date);
  if(!m)return '<span class="muted small">not scheduled yet</span>';
  if(m.cancelled)return '<span class="pill absent">meeting cancelled — move</span>';
  const a=Object.entries(m.assignments||{}).find(([k,x])=>/^spk\|/.test(k)&&x&&x.memberId===mem.id);
  const past=m.date<bookingDayStr();
  if(a)return a[1].status==='absent'?'<span class="pill absent">missed</span>'
    :(past?'<span class="pill done">spoke ✓</span>':'<span class="pill done">booked ✓</span>');
  if(past)return '<span class="pill absent">didn\'t speak</span>';
  return `<span class="pill other">not booked yet</span> <button class="btn small" onclick="dcpPlanBook('${m.id}','${mem.id}')" title="Book as a speaker on this meeting">Book</button>`;
}
/* one tap from the plan: an officer-reserved (🚫) empty speaker slot first —
   that is what the reservation was for — else the first open one. Goes
   through assign(), so the 3-week gap and same-meeting checks still ask. */
function dcpPlanBook(mid,pid){
  const m=state.meetings.find(x=>x.id===mid); if(!m)return;
  const empty=slotListFor(m).filter(s=>s.key.startsWith('spk|')&&!((m.assignments||{})[s.key]||{}).memberId);
  const key=(empty.find(s=>slotBlocked(m,s.key))||empty[0]||{}).key;
  if(!key){ toast('No free speaker slot on '+fmtDate(m.date)+' — free or add one on Roles & Meetings first'); return; }
  assign(mid,key,{value:pid});
  const mem=memberById(pid); toast('Booked '+(mem?mem.name:'')+' to speak on '+fmtDate(m.date));
}
/* Book every remaining row of the plan in one go (the VPE agreed the dates
   with the speakers). Meetings beyond the 8-week horizon don't exist yet, so
   they are created on the plan's date (or the meeting already within 3 days
   of it is used). Bookings are written like an officer's assignment, with
   no per-row confirm: the plan itself keeps the 3-week gap, and anything
   that could not be booked — or clashes with another booking of the same
   member — is listed at the end instead. */
/* the plan's meeting for a date: that date, or the meeting within 3 days of
   it when the club moved that week's meeting — one rule for status, the
   already-booked check and Book the whole plan */
function planMeeting(ds){
  return state.meetings.find(x=>x.date===ds)
    ||state.meetings.find(x=>Math.abs((parseD(x.date)-parseD(ds))/864e5)<=3);
}
const speaksAt=(m,pid)=>Object.entries((m&&m.assignments)||{}).some(([k,a])=>/^spk\|/.test(k)&&a&&a.memberId===pid);
async function dcpPlanBookAll(yr){
  if(!fullOnly())return;
  const from=bookingDayStr();
  const rows=dcpPlan(yr).filter(r=>r.name&&r.date>=from);
  const byName=n=>state.members.find(m=>m.name.trim().toLowerCase()===n.trim().toLowerCase());
  const todo=rows.filter(r=>{ const mem=byName(r.name); return !(mem&&speaksAt(planMeeting(r.date),mem.id)); });
  if(!todo.length){ toast('Everything in the plan is already booked ✓'); return; }
  if(!confirm(`Book ${todo.length} speech${todo.length>1?'es':''} from the plan?\n\nMeetings that don't exist yet (up to ${fmtDate(todo[todo.length-1].date)}) will be created. Members see a booking once its meeting is within their 3-week view.`))return;
  toast('Booking the plan…');
  const done=[],skipped=[],warn=[];
  for(const r of todo){
    const mem=byName(r.name); if(!mem){ skipped.push(`${r.name} (${fmtDate(r.date)}): name not found`); continue; }
    let m=S.meetings.find(x=>x.date===r.date)
      ||S.meetings.find(x=>Math.abs((parseD(x.date)-parseD(r.date))/864e5)<=3);
    if(!m){
      try{ m=await api.insertMeeting({date:r.date}); addOnce(S.meetings,m); rebuild(); }
      catch(e){ skipped.push(`${r.name} (${fmtDate(r.date)}): could not create the meeting`); continue; }
    }
    if(m.cancelled){ skipped.push(`${r.name} (${fmtDate(r.date)}): meeting cancelled`); continue; }
    const sm=state.meetings.find(x=>x.id===m.id);
    if(speaksAt(sm,mem.id))continue;   /* already speaking there — never twice */
    const empty=slotListFor(sm).filter(s=>s.key.startsWith('spk|')&&!((sm.assignments||{})[s.key]||{}).memberId);
    const key=(empty.find(s=>slotBlocked(sm,s.key))||empty[0]||{}).key;
    if(!key){ skipped.push(`${r.name} (${fmtDate(r.date)}): no free speaker slot`); continue; }
    const g=gapConflict(mem.id,'spk',sm.date,sm.id);
    if(g)warn.push(`${mem.name} also speaks on ${fmtDate(g.date)} — inside the 3-week gap`);
    S.assignments.push({meeting_id:sm.id,slot_key:key,profile_id:mem.id,status:'booked',actual_role:null,booked_at:new Date().toISOString()});
    sync(api.adminAssign(sm.id,key,mem.id));
    rebuild(); done.push(r);
  }
  render();
  const msg=[`Booked ${done.length} of ${todo.length}.`];
  if(skipped.length)msg.push('\nNot booked:\n• '+skipped.join('\n• '));
  if(warn.length)msg.push('\nCheck:\n• '+warn.join('\n• '));
  if(skipped.length||warn.length)alert(msg.join('\n')); else toast('✓ '+msg[0]);
}
/* print the plan on its own page: same light print styles as the DCP
   printout, everything else on the tab hidden */
function printDcpPlan(){
  const html=document.documentElement, t=document.title;
  html.classList.add('dcpprint','planprint');
  document.title='RTC_DCP_speech_plan_'+todayStr();
  const done=()=>{ html.classList.remove('dcpprint','planprint'); document.title=t; window.removeEventListener('afterprint',done); };
  window.addEventListener('afterprint',done);
  window.print();
}
function dcpPlanHtml(yr){
  const rows=dcpPlan(yr);
  if(!rows.length&&!dcpPlanEdit)return `<div class="card"><h3 style="margin:0">📅 DCP speech plan</h3>
    <p class="small muted">No plan for this club year. <button class="btn ghost small" onclick="dcpPlanToggle()">✎ Make one</button></p></div>`;
  const opts=sel=>`<option value="">— free slot —</option>`+state.members.filter(m=>!m.archived&&!m.external)
    .map(m=>`<option ${m.name===sel?'selected':''}>${esc(m.name)}</option>`).join('');
  return `<div class="card" id="dcpPlanCard"><div class="row"><h3 style="margin:0" class="grow">📅 DCP speech plan <span class="muted small">— officers only · one reserved speaker slot per meeting</span></h3>
      ${isFull?`<button class="btn small no-print" onclick="dcpPlanBookAll(${yr})" title="Book every remaining speech in this plan, creating future meetings as needed">📌 Book the whole plan</button>`:''}
      <button class="btn ghost small no-print" onclick="printDcpPlan()" title="Print just this plan">🖨 Print plan</button>
      <button class="btn ghost small no-print" onclick="dcpPlanToggle()">${dcpPlanEdit?'Done':'✎ Edit'}</button></div>
    <p class="print-only small">Rawalpindi Toastmasters Club · printed ${fmtDate(todayStr())}</p>
    <div class="tblwrap" style="margin-top:8px"><table><thead><tr><th>Meeting</th><th>Candidate</th><th>Speech</th><th>Result</th><th>Status</th>${dcpPlanEdit?'<th></th>':''}</tr></thead><tbody>
    ${rows.map((r,i)=>dcpPlanEdit?`<tr>
        <td><input type="date" style="width:auto" value="${esc(r.date)}" onchange="dcpPlanSet(${yr},${i},'date',this.value)"></td>
        <td><select style="width:auto" onchange="dcpPlanSet(${yr},${i},'name',this.value)">${opts(r.name)}</select></td>
        <td><input type="text" style="width:150px" value="${esc(r.step)}" onchange="dcpPlanSet(${yr},${i},'step',this.value)"></td>
        <td><input type="text" style="width:170px" value="${esc(r.result)}" onchange="dcpPlanSet(${yr},${i},'result',this.value)"></td>
        <td>${dcpPlanStatus(r)}</td>
        <td><button class="del" onclick="dcpPlanDel(${yr},${i})" title="Remove this row">✕</button></td></tr>`
      :`<tr ${r.date<bookingDayStr()?'style="opacity:.7"':''}><td>${fmtDate(r.date)}</td><td>${r.name?`<b>${esc(r.name)}</b>`:'<span class="muted">—</span>'}</td>
        <td>${esc(r.step)}</td><td>${r.result?`<b>${esc(r.result)}</b>`:''}</td><td>${dcpPlanStatus(r)}</td></tr>`).join('')}
    </tbody></table></div>
    ${dcpPlanEdit?`<button class="btn ghost small" style="margin-top:6px" onclick="dcpPlanAdd(${yr})">＋ Add a meeting</button>
      ${DCP_PLAN_DEFAULT[yr]?`<button class="btn ghost small" style="margin-top:6px" onclick="dcpPlanReset(${yr})">↺ Use the recommended plan</button>`:''}`:''}
    <p class="small muted" style="margin:6px 0 0">Book each candidate from Roles &amp; Meetings (officers see 8 meetings ahead), or reserve the slot with 🚫 until then. Keep 3 weeks between a member's speeches.</p>
    <div class="row no-print" style="margin-top:10px"><label class="small"><b>One speaker's plan:</b>
      <select style="width:auto" onchange="dcpPersonPick(this.value)"><option value="">— pick a speaker —</option>
        ${[...new Set(rows.filter(r=>r.name).map(r=>r.name))].map(n=>`<option ${n===dcpPerson?'selected':''}>${esc(n)}</option>`).join('')}
      </select></label></div>
  </div>
  ${dcpPerson?dcpPersonHtml(yr,dcpPerson):''}`;
}
/* ---- one speaker's own plan, to print or send ----
   Member-facing wording: the officers' goal numbers are left out, the step
   code "L1 · 2/2 · Speakathon 3" becomes "Level 1 — speech 2 of 2
   (Speakathon 3)", and a finishing speech says which level it completes. */
let dcpPerson='';
function dcpPersonPick(n){ dcpPerson=n; render(); }
function dcpPersonRows(yr,name){
  return dcpPlan(yr).filter(r=>r.name===name).map(r=>{
    const m=/L(\d)\s*·\s*(\d+)\/(\d+)(.*)$/.exec(r.step||'');
    const extra=m?m[4].replace(/[()]/g,'').replace(/^\s*·\s*/,'').replace(/\s*·\s*/g,', ').trim():'';
    const what=m?`Level ${m[1]} — speech ${m[2]} of ${m[3]}${extra?` (${extra})`:''}`:(r.step||'');
    const lv=/Level (\d)/.exec(r.result||'');
    return {date:r.date,what,done:m&&m[2]===m[3]&&lv?`completes Level ${lv[1]} 🎉`:''};
  });
}
function dcpPersonMessage(yr,name){
  const first=name.split(/\s+/)[0];
  const rows=dcpPersonRows(yr,name).filter(r=>r.date>=todayStr());
  return `Hi TM ${first}! 🎯 Here is your speech plan for this club year:\n\n`
    +rows.map(r=>`• ${fmtDate(r.date)} — ${r.what}${r.done?' — '+r.done:''}`).join('\n')
    +`\n\nPlease prepare each project in Base Camp beforehand. If you can't make a date, let me know by the Wednesday before so the slot can go to someone else. You've got this! 💪`;
}
function dcpPersonHtml(yr,name){
  const rows=dcpPersonRows(yr,name);
  return `<div class="card" id="dcpPersonCard">
    <div class="row"><h3 style="margin:0" class="grow">🎤 ${esc(name)} — speech plan</h3>
      <button class="btn ghost small no-print" onclick="dcpPersonCopy(${yr})">📋 Copy as message</button>
      <button class="btn ghost small no-print" onclick="printDcpPerson()">🖨 Print</button></div>
    <p class="small">Rawalpindi Toastmasters Club · club year ${yr}–${String(yr+1).slice(2)}</p>
    <div class="tblwrap"><table><thead><tr><th>Meeting</th><th>Speech</th><th></th></tr></thead><tbody>
      ${rows.map(r=>`<tr ${r.date<todayStr()?'style="opacity:.6"':''}><td><b>${fmtDate(r.date)}</b></td><td>${esc(r.what)}</td><td>${r.done?`<b>${esc(r.done)}</b>`:''}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="small" style="margin:8px 0 0">Prepare each project in Base Camp beforehand. If you can't make a date, tell the VPE by the Wednesday before, so the slot can go to someone else.</p>
  </div>`;
}
function dcpPersonCopy(yr){
  const txt=dcpPersonMessage(yr,dcpPerson);
  const ok=()=>toast('Copied — paste it into WhatsApp');
  if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(txt).then(ok,()=>prompt('Copy this message:',txt));
  else prompt('Copy this message:',txt);
}
function printDcpPerson(){
  const html=document.documentElement, t=document.title;
  html.classList.add('dcpprint','personprint');
  document.title='RTC_speech_plan_'+dcpPerson.replace(/\s+/g,'_');
  const done=()=>{ html.classList.remove('dcpprint','personprint'); document.title=t; window.removeEventListener('afterprint',done); };
  window.addEventListener('afterprint',done);
  window.print();
}
function dcpPlanSave(yr,rows){
  rows.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
  dcpYear(yr).plan=rows; S.dcp=state.dcp;
  sync(api.saveDcp(yr,state.dcp[yr])); render();
}
function dcpPlanSet(yr,i,k,v){ const rows=dcpPlan(yr).map(r=>({...r})); if(!rows[i])return; rows[i][k]=v; dcpPlanSave(yr,rows); }
function dcpPlanDel(yr,i){ const rows=dcpPlan(yr).map(r=>({...r})); rows.splice(i,1); dcpPlanSave(yr,rows); }
function dcpPlanAdd(yr){
  const rows=dcpPlan(yr).map(r=>({...r}));
  const last=rows.length?parseD(rows[rows.length-1].date):parseD(todayStr());
  last.setDate(last.getDate()+7);
  rows.push({date:dstr(last),name:'',step:'',result:''}); dcpPlanSave(yr,rows);
}
function dcpPlanToggle(){ dcpPlanEdit=!dcpPlanEdit; render(); }
/* every member's pathway standing in one table — the "members progress"
   half of the DCP printout (the likely-contributor lists above only show
   people close to a goal) */
function memberProgressHtml(yr){
  const mems=state.members.filter(m=>!m.archived&&!m.external&&m.approved!==false)
    .sort((a,b)=>a.name.localeCompare(b.name));
  const rows=[];
  for(const m of mems){
    const paths=memPaths(m);
    const yrAwards=(m.awards||[]).filter(a=>a.date&&clubYearOf(a.date)===yr)
      .map(a=>(a.level==='DTM'?'DTM':'L'+a.level)+(a.path?' '+a.path:'')).join(', ');
    if(!paths.length){ rows.push(`<tr><td><b>${esc(m.name)}</b></td><td class="muted">no pathway yet</td><td></td><td></td><td>${esc(yrAwards)}</td></tr>`); continue; }
    paths.forEach((pe,i)=>{
      const lv=pathLevel(m,pe);
      rows.push(`<tr><td>${i?'':`<b>${esc(m.name)}</b>`}</td><td>${esc(pe.name)}${pe.done?' 🎓':''}</td>
        <td class="num">${pe.done?'done':'L'+lv}</td>
        <td class="num">${pe.done||lv>=5?'—':(pe.projectsDone||0)+' into L'+(lv+1)}</td>
        <td>${i?'':esc(yrAwards)}</td></tr>`);
    });
  }
  return `<div class="card dcp-progress"><h3 style="margin:0 0 6px">Member progress <span class="muted small">(${mems.length} members)</span></h3>
    <div class="tblwrap"><table><thead><tr><th>Member</th><th>Pathway</th><th class="num">Level done</th><th class="num">Projects</th><th>Levels this club year</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table></div></div>`;
}
/* print the DCP tab on its own: light colours, no inputs or buttons, cards
   kept whole across page breaks (the .dcpprint rules in styles.css) */
function printDcp(){
  const html=document.documentElement, t=document.title;
  html.classList.add('dcpprint');
  document.title='RTC_DCP_'+todayStr();
  const done=()=>{ html.classList.remove('dcpprint'); document.title=t; window.removeEventListener('afterprint',done); };
  window.addEventListener('afterprint',done);
  window.print();
}
function goalControls(n,yr,d){
  if(n===7||n===8)return `<div class="row small" style="margin-top:6px"><label class="muted">New members this year</label><input type="number" min="0" value="${d.newMembers}" onchange="setDcp(${yr},'newMembers',Number(this.value))"></div>`;
  if(n===9)return `<div class="row small" style="margin-top:6px"><label class="muted">Round 1</label><input type="number" min="0" value="${d.officersR1}" onchange="setDcp(${yr},'officersR1',Number(this.value))">
    <label class="muted">Round 2</label><input type="number" min="0" value="${d.officersR2}" onchange="setDcp(${yr},'officersR2',Number(this.value))"></div>`;
  if(n===10)return `<div class="row small" style="margin-top:6px">
    <label><input type="checkbox" ${d.dues?'checked':''} onchange="setDcp(${yr},'dues',this.checked)"> dues on time</label>
    <label><input type="checkbox" ${d.officerList?'checked':''} onchange="setDcp(${yr},'officerList',this.checked)"> officer list</label></div>`;
  const who=goalWho(n,yr)||[];
  if(!who.length)return `<div class="small muted" style="margin-top:6px">auto-counted from dated level completions · nobody yet</div>`;
  return `<details class="small" style="margin-top:6px" ${dcpWhoOpen.has(n)?'open':''} ontoggle="dcpWhoToggle(${n},this.open)">
    <summary style="cursor:pointer;color:var(--accent)">👥 Who counted (${who.length})</summary>
    ${who.map(w=>`<div style="padding:3px 0;border-bottom:1px solid var(--line)"><b>${esc(w.name)}</b> — ${w.level==='DTM'?'DTM':'Level '+esc(w.level)}${w.path?' · '+esc(w.path):''} <span class="muted">· ${esc(fmtDate(w.date))}</span></div>`).join('')}
    <div class="muted" style="margin-top:4px">from dated level completions (Members → Level completions)</div>
  </details>`;
}
function setDcp(yr,k,v){
  dcpYear(yr)[k]=v;
  S.dcp=state.dcp;
  sync(api.saveDcp(yr,state.dcp[yr]));
  render();
}

/* ================= FULL ADMIN: officer change log =================
   Rows come from database triggers (migrations/2026-11-24-officer-level.sql):
   every write an OFFICER makes, one line each (agenda typing and paper-vote
   taps are folded to one line per 10 minutes). Fetched only when a full admin
   opens Settings — nobody else downloads it. */
let actLog=undefined, actLoading=false, actWho='', actOpen=false;
async function actFetch(){
  if(actLoading)return; actLoading=true;
  try{ actLog=await api.loadActivity(); }catch(e){ actLog=null; }
  actLoading=false;
  if(tab==='settings')render();
}
function actToggle(open){ if(open===actOpen)return; actOpen=open; if(open&&actLog===undefined)actFetch(); render(); }
function actPick(v){ actWho=v; render(); }
function actSlot(k){
  if(!k)return 'a role';
  const [rid,n]=String(k).split('|'), i=Number(n)||0;
  return roleNameById(rid)+((i>0||rid==='spk'||rid==='eval')?' '+(i+1):'');
}
const ACT_FIELDS={cancelled:'cancelled / restored',reviewed:'review',theme:'theme',wod:'word of the day',config:'set-up (speakers, reserved slots, Table Topics…)',date:'date',
  candidates:'candidates',adjust:'paper votes',paper_voters:'paper voters',winner_key:'winner',announced:'announced the winners',status:'status',
  name:'name',birthday:'birthday',paths:'pathways',joined:'joining date',home_club:'home club',email:'email',duration_min:'speech length',booked_at:'booking time'};
function actText(r){
  const i=r.info||{}, on=i.date?` · ${esc(fmtDate(i.date))}`:'';
  const ch=(i.changed||[]).map(k=>ACT_FIELDS[k]||k).filter((v,j,a)=>a.indexOf(v)===j).join(', ');
  const nm=x=>`<b>${esc(x||'someone')}</b>`;
  switch(r.tbl){
    case 'assignments':
      if(r.op==='INSERT')return `booked ${nm(i.who)} as ${esc(actSlot(i.slot))}${on}`;
      if(r.op==='DELETE')return `removed ${nm(i.was)} from ${esc(actSlot(i.slot))}${on}`;
      if(i.was&&i.who&&i.was!==i.who)return `swapped ${esc(actSlot(i.slot))}: ${nm(i.was)} → ${nm(i.who)}${on}`;
      if(i.status&&i.status!==i.oldStatus)return `marked ${nm(i.who)} <i>${esc(i.status)}</i> in ${esc(actSlot(i.slot))}${on}`;
      return `changed ${nm(i.who)}'s ${esc(actSlot(i.slot))} booking (${esc(ch)})${on}`;
    case 'meetings':
      if(r.op==='INSERT')return `created the meeting${on}`;
      if(r.op==='DELETE')return `<b>deleted</b> the meeting${on}`;
      if((i.changed||[]).includes('cancelled'))return `${i.cancelled?'<b>cancelled</b>':'restored'} the meeting${on}`;
      return `changed the meeting: ${esc(ch)}${on}`;
    case 'polls':
      if(r.op==='INSERT')return `opened voting: ${esc(i.category||'')}${on}`;
      if(r.op==='DELETE')return `<b>deleted</b> the poll ${esc(i.category||'')}${on}`;
      if((i.changed||[]).includes('status'))return `${i.status==='closed'?'closed':'reopened'} voting: ${esc(i.category||'')}${on}`;
      return `changed ${esc(ch)} in ${esc(i.category||'a poll')}${on}`;
    case 'votes': return `<b>deleted a vote</b> in ${esc(i.category||'a poll')}`;
    case 'profiles':
      if(r.op==='INSERT')return `added ${nm(i.name)} to the roster`;
      if(r.op==='DELETE')return `<b>deleted</b> ${nm(i.name)}`;
      return `edited ${nm(i.name)} (${esc(ch)})`;
    case 'announcements': return r.op==='DELETE'?'removed an announcement':`posted: “${esc(i.text||'')}”`;
    case 'awards': return `${r.op==='DELETE'?'removed':'recorded'} Level ${esc(i.level||'')}${i.path?' '+esc(i.path):''} for ${nm(i.name)}`;
    case 'dcp': return `edited the DCP sheet ${esc(i.year||'')}`;
    case 'agendas': return `${r.op==='INSERT'?'started':'edited'} the agenda${on}`;
    case 'settings': return `changed ${esc((i.keys||[]).join(', '))}`;
  }
  return `${esc(r.op)} ${esc(r.tbl)}`;
}
function activityCardHtml(){
  const officers=state.members.filter(m=>m.role==='officer');
  let body;
  if(!actOpen)body='';
  else if(actLog===undefined)body='<p class="small muted">Loading…</p>';
  else if(actLog===null)body=`<p class="small muted">The log is not switched on yet. Run <code>migrations/2026-11-24-officer-level.sql</code> in Supabase → SQL Editor once.</p>`;
  else{
    const rows=actLog.filter(r=>!actWho||r.actor===actWho);
    let lastDay='';
    body=rows.length?rows.map(r=>{
      const d=new Date(r.at), day=d.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'});
      const head=day!==lastDay?`<h4 style="margin:12px 0 4px">${esc(day)}</h4>`:''; lastDay=day;
      return `${head}<div class="small" style="padding:3px 0;border-bottom:1px solid var(--line)">
        <span class="muted">${esc(d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'}))}</span>
        &nbsp;<b>${esc(r.actor_name||'(removed)')}</b> ${actText(r)}</div>`;
    }).join(''):'<p class="small muted">No officer changes yet.</p>';
    body=`<div class="row" style="margin:8px 0">
        <select style="width:auto" onchange="actPick(this.value)">
          <option value="">All officers</option>
          ${officers.map(o=>`<option value="${o.id}" ${actWho===o.id?'selected':''}>${esc(o.name)}</option>`).join('')}
        </select>
        <button class="btn ghost small" onclick="actFetch()">↻ Refresh</button>
        <span class="small muted">latest 300 changes · kept 6 months</span>
      </div>${body}`;
  }
  return `<details class="card" ${actOpen?'open':''} ontoggle="actToggle(this.open)">
    <summary style="cursor:pointer"><b>🕵 Officer activity</b> <span class="muted small">— every change an officer makes. Only full admins see this.</span></summary>
    ${officers.length?'':'<p class="small muted">No officers yet. Members → open a person → Rights → Officer.</p>'}
    ${body}</details>`;
}

/* ================= ADMIN: settings ================= */
function viewSettings(){
  const s=state.settings;
  return `<h2>Club settings</h2>
  ${activityCardHtml()}
  <div class="card">
    <div class="row">
      <div class="grow"><label class="small muted">Club name</label><br>
        <input type="text" value="${esc(s.clubName)}" onchange="s_set('clubName',this.value)"></div>
      <div><label class="small muted">Meeting day</label><br>
        <select style="width:auto" onchange="s_set('meetingDay',Number(this.value))">
          ${WEEKDAYS.map((w,i)=>`<option value="${i}" ${s.meetingDay===i?'selected':''}>${w}</option>`).join('')}
        </select></div>
      <div><label class="small muted">Cadence</label><br>
        <select style="width:auto" onchange="s_set('cadence',this.value)">
          <option value="weekly" ${s.cadence==='weekly'?'selected':''}>Weekly</option>
          <option value="biweekly" ${s.cadence==='biweekly'?'selected':''}>Every 2 weeks</option>
        </select></div>
    </div>
  </div>
  <h2>Meeting roles</h2>
  <div class="card">
    ${s.roles.map(r=>`<div class="row" style="padding:3px 0">
      <input type="text" value="${esc(r.name)}" style="max-width:260px" onchange="roleEdit('${r.id}','name',this.value)">
      <label class="small muted">slots</label>
      <input type="number" min="1" max="6" value="${r.count||1}" onchange="roleEdit('${r.id}','count',Math.max(1,Number(this.value)))">
      <label class="small muted" title="A standing role keeps its last holder: whoever did it last is filled into every empty upcoming meeting automatically, until someone changes it. SAA and the Presiding Officer already work this way.">
        <input type="checkbox" ${(r.standing||r.id==='saa'||r.id==='po')?'checked':''} ${(r.id==='saa'||r.id==='po')?'disabled':''} onchange="roleEdit('${r.id}','standing',this.checked)"> 📌 standing</label>
      <label class="small muted" title="The slot stays OPEN for anyone to book. While nobody has, the agenda shows this member; a booking always wins.">agenda default
        <select style="width:auto" onchange="roleEdit('${r.id}','defaultId',this.value)">
          <option value="">—</option>
          ${state.members.filter(mm=>!mm.archived&&!mm.external).map(mm=>`<option value="${mm.id}" ${r.defaultId===mm.id?'selected':''}>${esc(mm.name)}</option>`).join('')}
        </select></label>
      <button class="btn ghost small" onclick="roleDel('${r.id}')">✕</button>
    </div>`).join('')}
    <div class="row" style="margin-top:8px">
      <input type="text" id="newRole" placeholder="New role name" style="max-width:260px">
      <button class="btn small" onclick="roleAdd()">Add role</button>
    </div>
    <p class="small muted">Changing roles applies to all meetings and to what members can book.</p>
  </div>
  <h2>Fair-use booking gaps</h2>
  <div class="card">
    <p class="small muted">At most one booking of a role per member in the given number of weeks
    (counted both ways from the meeting date). Members are blocked with the reason; officers
    assigning from the schedule get a confirm and can override. 0 = no limit. SAA and the
    Presiding Officer are standing appointments and never limited. Under "all other roles" the
    number is shared but each role only limits itself — a Timer turn doesn't block a Grammarian
    turn. A booking held past the release deadline counts toward the gap even if the member is
    absent on the day; an officer unbooking them hands the turn back.</p>
    <div class="row">
      <label>Members can release a booking until</label>
      <input type="number" min="0" max="14" style="width:70px" value="${releaseCutoffDays()}" onchange="s_set('releaseCutoffDays',Math.max(0,Number(this.value)||0))">
      <label class="small muted">days before the meeting (3 = Wednesday for a Saturday club; 0 = any time)</label>
    </div>
    <hr style="border:none;border-top:1px solid var(--line,#8884);margin:8px 0">
    ${[['spk','Speeches'],['ttm','Table Topics Master'],['eval','Evaluators (incl. TT Evaluator)'],
       ['tmod','Toastmaster of the Day'],['ge','General Evaluator'],
       ['tag','All other roles (Timer, Grammarian, Camera Master…)']].map(([k,label])=>`
    <div class="row">
      <label>${label} — one per</label>
      <input type="number" min="0" max="26" style="width:70px" value="${roleGapWeeks(k)}" onchange="setRoleGap('${k}',this.value)">
      <label class="small muted">weeks</label>
    </div>`).join('')}
  </div>
  <h2>Getting members on board</h2>
  <div class="card">
    <div class="row">
      <a class="btn" href="guide.html" target="_blank" style="text-decoration:none">🖨 Member guide (printable, with QR)</a>
      <button class="btn ghost" onclick="setTab('members');memView='signup';render()">Signup drive tracker</button>
    </div>
    <p class="small muted" style="margin:8px 0 0">Print the guide for the table at your signup session — the QR code goes straight to this app.</p>
  </div>
  <h2>Backup</h2>
  <div class="card">
    <button class="btn" onclick="exportData()">Download data snapshot (JSON)</button>
    <p class="small muted">The database is the source of truth (Supabase also keeps daily backups on paid tiers); this snapshot is an extra safety copy.</p>
  </div>`;
}
const URDU_NAME_PARTS={
  muhammad:'محمد',mohammad:'محمد',mohammed:'محمد',md:'محمد',
  ahmed:'احمد',ahmad:'احمد',ali:'علی',khan:'خان',syed:'سید',shah:'شاہ',
  hassan:'حسن',hasan:'حسن',hussain:'حسین',hosain:'حسین',husain:'حسین',
  bilal:'بلال',usman:'عثمان',umer:'عمر',umar:'عمر',
  fatima:'فاطمہ',ayesha:'عائشہ',aisha:'عائشہ',zainab:'زینب',
  danish:'دانش',salman:'سلمان',imtiaz:'امتیاز',madiha:'مدیحہ',
  osama:'اسامہ',majeed:'مجید',zameer:'ضمیر',sundas:'سندس',sarfraz:'سرفراز',
  wajahat:'وجاہت',ejaz:'اعجاز',ul:'ال',haq:'حق',almas:'الماس',
  laiba:'لائبہ',abaidullah:'عبیداللہ',ubaidullah:'عبیداللہ',
  adeel:'عدیل',amir:'عامر',aamir:'عامر',mehmood:'محمود',mahmood:'محمود',
  fazal:'فضل',akbar:'اکبر',mesum:'میثم',haider:'حیدر',
  noor:'نور',din:'دین',ud:'ال',uddin:'الدین',taifoor:'طیفور',tamseela:'تمثیلہ',
  rashed:'راشد',rashid:'راشد',shahnawaz:'شاہنواز',shaique:'شائق',
  rizwan:'رضوان',ahsan:'احسن',waheed:'وحید',hammad:'حماد',
  sheikh:'شیخ',malik:'ملک',mirza:'مرزا',raja:'راجہ',chaudhry:'چوہدری',
  abdul:'عبدال',rehman:'رحمان',rahman:'رحمان',aslam:'اسلم',akram:'اکرم',
  javed:'جاوید',nadeem:'ندیم',asif:'آصف',tariq:'طارق',kamran:'کامران',
  saad:'سعد',zeeshan:'ذیشان',arslan:'ارسلان',iqbal:'اقبال',anwar:'انور',
  sana:'ثنا',hira:'حرا',maryam:'مریم',amna:'آمنہ',sadia:'سعدیہ',nida:'ندا',
  /* members and guests who joined after the first list (Nov 2026) */
  aatif:'عاطف',atif:'عاطف',naeem:'نعیم',areesha:'اریشہ',farheen:'فرحین',erum:'ارم',
  burhan:'برہان',haadiyah:'ہادیہ',hadiya:'ہادیہ',haque:'حق',imran:'عمران',hamid:'حامد',
  kanwar:'کنور',waleed:'ولید',saqib:'ثاقب',riaz:'ریاض',rasheed:'رشید',afzal:'افضل',
  azeemullah:'عظیم اللہ',rizvi:'رضوی',abiola:'ابیولا',noman:'نعمان',nauman:'نعمان',
  abid:'عابد',irfan:'عرفان',abrar:'ابرار',wani:'وانی',zubair:'زبیر',faisal:'فیصل',
  rana:'رانا',arsalan:'ارسلان',
  dtm:'ڈی ٹی ایم'
};
function suggestUrduName(name){
  const parts=String(name||'').trim().split(/\s+/).filter(Boolean);
  if(!parts.length)return '';
  const mapped=parts.map(p=>URDU_NAME_PARTS[p.toLowerCase().replace(/[^a-z]/g,'')]||null);
  if(mapped.every(x=>x===null))return '';
  /* "ul / ud / al" join the next word in Urdu: Ejaz ul Haq → اعجاز الحق,
     Noor ud din → نور الدین (not "اعجاز ال حق") */
  const out=[];
  for(let i=0;i<parts.length;i++){
    const w=parts[i].toLowerCase().replace(/[^a-z]/g,'');
    if((w==='ul'||w==='ud'||w==='al')&&i+1<parts.length){
      const nx=mapped[i+1]||parts[i+1];
      out.push('ال'+nx); i++; continue;
    }
    out.push(mapped[i]||parts[i]);
  }
  return out.join(' ');
}
/* The club's name and its Club No. / District / Area / Division line belong to
   the club, not to one meeting's agenda. They used to ride along in the
   per-agenda text list, so an edit only stuck to the sheet it was made on and
   any other agenda still carried the defaults. */
function agHeader(){ return state.settings.agendaHeader||{}; }
function setAgHeader(k,v){
  const h={...agHeader()}; v=String(v||'').trim();
  if(v)h[k]=v; else delete h[k];
  state.settings.agendaHeader=h; S.settings=state.settings;
  saveSettingsFields(['agendaHeader']);
}
function authLogText(){
  /* Everything except the timestamp and the online flag used to be dropped on
     the floor, so a member could send in a diary saying "refresh-failed" and
     nothing else. The reason is the whole value of the diary: "Invalid Refresh
     Token" and "Failed to fetch" need completely different answers. */
  const skip={t:1,ev:1,online:1};
  return authLogRead().map(e=>{
    const t=new Date(e.t);
    const when=isNaN(t)?e.t:t.toLocaleString(undefined,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
    const extra=e.online===undefined?'':(e.online?' (online)':' (OFFLINE)');
    const rest=Object.keys(e).filter(k=>!skip[k]&&e[k]!==null&&e[k]!==undefined)
      .map(k=>k+'='+e[k]).join(' ');
    return when+'  '+e.ev+extra+(rest?'  '+rest:'');
  }).join(String.fromCharCode(10));
}
function urduNames(){ return state.settings.urduNames||{}; }
function urduNameOf(id){ return (urduNames()[id]||'').trim(); }
function setUrduName(id,v){
  const map={...urduNames()};
  v=String(v||'').trim();
  if(v)map[id]=v; else delete map[id];
  state.settings.urduNames=map; S.settings=state.settings;
  saveSettingsFields(['urduNames']);
}
function suggestUrduNames(){
  const map={...urduNames()};
  const added=[];
  /* guests too: presidents and guest role players appear on Urdu agendas */
  for(const m of state.members){
    if(m.archived||map[m.id])continue;
    const g=suggestUrduName(m.name);
    if(g){ map[m.id]=g; added.push(m.id); }
  }
  const n=added.length;
  state.settings.urduNames=map; S.settings=state.settings;
  /* only the new entries are written, merged into the server's list */
  if(n)saveSettingsFields(['urduNames'],{urduNames:added});
  render();
  toast(n?`${n} name${n>1?'s':''} filled in — please check each one`:'Nothing new matched the dictionary');
}
function urduNamesHtml(){
  const mems=state.members.filter(m=>!m.archived).sort((a,b)=>a.name.localeCompare(b.name));
  const done=mems.filter(m=>urduNameOf(m.id)).length;
  return `<div class="card">
    <h3>اردو نام — Urdu names <span class="muted small">(${done} of ${mems.length} set)</span></h3>
    <p class="small muted">Used on the agenda when it is switched to Urdu; anyone left blank keeps their Latin name.
      <b>Suggest</b> fills in the ones the dictionary recognises — read every one, transliteration is guesswork and a
      name spelt wrong in print is worse than an English one. Parts it doesn't know stay in Latin so you can spot them.</p>
    <div class="row" style="margin:8px 0">
      <button class="btn small" onclick="suggestUrduNames()">✨ Suggest the ones I haven't set</button>
    </div>
    <div class="tblwrap"><table><thead><tr><th style="width:45%">Name</th><th>اردو نام</th></tr></thead><tbody>
    ${mems.map(m=>{
      const cur=urduNameOf(m.id), hint=suggestUrduName(m.name);
      const latinLeft=cur&&/[A-Za-z]/.test(cur);
      return `<tr>
        <td>${esc(m.name)} ${m.external?'<span class="pill guest">guest</span>':''}
          ${latinLeft?'<span class="pill absent" title="Part of this is still Latin - the dictionary did not know it">check</span>':''}</td>
        <td><input type="text" dir="rtl" style="width:100%;font-size:1.05rem"
             value="${esc(cur)}" placeholder="${esc(hint||'—')}"
             onchange="setUrduName('${m.id}',this.value)"></td>
      </tr>`;}).join('')}
    </tbody></table></div>
  </div>`;
}
/* Every settings edit saves ONLY its own field(s), merged onto the server's
   CURRENT copy, fetched at save time. A device holding stale settings can no
   longer revert fields it did not touch — whole-blob overwrites are how the
   Camera Master role, the agenda header (district/division/time) and the
   banner images kept getting wound back. Saves queue one behind another so
   they cannot interleave, and each save captures its values at call time so
   a quick second edit is not lost under the first.
   settingsDirty guards local edits against being clobbered by a slower fetch
   or live update; it clears when the last outstanding save has landed. */
let settingsSaving=0,sfQueue=Promise.resolve(),settingsWriteGen=0;
/* `sub` narrows a map-valued field to the entries this edit touched:
   {agendaAssets:['excom']} saves the banner alone, merged into the server's
   map — saving the whole map let a device holding an old banner put it back
   when someone replaced the badge. `done(ok)` reports the outcome. */
function saveSettingsFields(keys,sub,done){
  settingsDirty=true; settingsSaving++; settingsWriteGen++;
  const vals={}; for(const k of keys)vals[k]=agCloneSettingsVal(state.settings[k]);
  sfQueue=sfQueue.then(async()=>{
    let ok=false;
    try{
      let base=null,fetched=false;
      try{
        const row=await api.loadSettings(); fetched=true;
        base=(row&&row.data&&row.data.roles)?row.data:null;
      }catch(e){}
      if(!fetched){ toast('Could not save — no connection. The change stays on this screen; try again once online.'); return; }
      const put={...vals};
      if(base&&sub)for(const k in sub){
        const mine={}; for(const s of sub[k])mine[s]=(vals[k]||{})[s];
        put[k]={...(base[k]||{}),...mine};
      }
      /* no row yet = first-ever save; otherwise merge onto the server's copy */
      await api.saveSettings(base?{...base,...put}:{...state.settings,...put});
      ok=true;
    }catch(e){ console.error(e); toast('Sync failed: '+(e.message||e)); }
    finally{ settingsWriteGen++; if(--settingsSaving===0)settingsDirty=false; if(done)try{done(ok);}catch(e){} }
  });
}
/* Agenda images live inside the settings row, which every phone downloads on
   every load — a raw phone photo or a print-size PNG can run to several MB
   and makes the save slow or fail on weak internet. Anything over ~1 MB is
   redrawn at most 2400 px wide (≈290 dpi across A4, still crisp in print).
   Photos (the ExCom banner) become JPEG; the badge stays PNG for its
   transparency. Small images pass through untouched. */
function shrinkImage(dataUrl,photo){
  return new Promise(res=>{
    if(dataUrl.length<1.4e6)return res(dataUrl);
    const im=new Image();
    im.onload=()=>{
      try{
        const sc=Math.min(1,2400/im.naturalWidth);
        const c=document.createElement('canvas');
        c.width=Math.round(im.naturalWidth*sc); c.height=Math.round(im.naturalHeight*sc);
        const cx=c.getContext('2d');
        if(photo){ cx.fillStyle='#fff'; cx.fillRect(0,0,c.width,c.height); }
        cx.drawImage(im,0,0,c.width,c.height);
        const out=photo?c.toDataURL('image/jpeg',0.9):c.toDataURL('image/png');
        res(out.length<dataUrl.length?out:dataUrl);
      }catch(e){ res(dataUrl); }
    };
    im.onerror=()=>res(dataUrl);
    im.src=dataUrl;
  });
}
function agCloneSettingsVal(v){ return (v&&typeof v==='object')?(Array.isArray(v)?[...v]:{...v}):v; }
function s_set(k,v){ state.settings[k]=typeof v==='string'?v.trim():v; S.settings=state.settings; saveSettingsFields([k]); render(); }
function setRoleGap(role,v){ s_set('roleGaps',{...(state.settings.roleGaps||{}),[role]:Math.max(0,Number(v)||0)}); }
/* Role edits are read-modify-write against the SERVER'S current roles list,
   matched by role id — never by list position, never from this device's
   memory. A screen holding yesterday's list can therefore no longer erase a
   role someone added since (the Camera Master kept vanishing exactly that
   way: any roles edit from a stale device wrote the old array back). */
async function mutateRoles(fn){
  let fresh=null;
  try{
    const row=await api.loadSettings();
    if(row&&row.data&&row.data.roles)fresh=row.data.roles.map(r=>({...r}));
  }catch(e){}
  if(!fresh){ toast('Could not save — no connection. Try again once online.'); render(); return; }
  if(fn(fresh)===false){ render(); return; }
  state.settings.roles=fresh; S.settings=state.settings;
  saveSettingsFields(['roles']); render();
}
function roleEdit(id,k,v){
  mutateRoles(roles=>{
    const r=roles.find(x=>x.id===id); if(!r)return false;
    r[k]=typeof v==='string'?v.trim():v;
  });
}
function roleDel(id){
  const r=state.settings.roles.find(x=>x.id===id); if(!r)return;
  if(!confirm('Remove the role "'+r.name+'" from all meetings?\n\nPast meetings keep it — history and points still count it.'))return;
  /* remember the name for past bookings (see roleNameById) */
  state.settings.retiredRoles={...(state.settings.retiredRoles||{}),[id]:r.name}; S.settings=state.settings;
  saveSettingsFields(['retiredRoles'],{retiredRoles:[id]});
  mutateRoles(roles=>{
    const i=roles.findIndex(x=>x.id===id); if(i<0)return false;
    roles.splice(i,1);
  });
}
function roleAdd(){
  const v=document.getElementById('newRole').value.trim(); if(!v)return;
  mutateRoles(roles=>{ roles.push({id:uid(),name:v,count:1}); });
}
function exportData(){
  const data=JSON.stringify(S,null,2);
  const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  const a=document.createElement('a'); a.href=url;
  a.download=(state.settings.clubName||'club').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-snapshot-'+todayStr()+'.json';
  a.click(); setTimeout(()=>URL.revokeObjectURL(url),4000);
}

/* ============================================================
   AGENDA BUILDER (admin) — ported from the artifact version;
   per-meeting agendas persist in the `agendas` table.
   ============================================================ */
const AG_PRESETS={
  std:{label:'',dur:7,lights:['5','6','7'],name:'Standard 5–7'},
  ice:{label:'(Ice Breaker)',dur:6,lights:['4','5','6'],name:'Ice Breaker 4–6'},
  custom:{label:'',dur:null,lights:null,name:'Custom…'}
};
/* ---- Urdu agenda ----------------------------------------------------------
   The club runs the occasional Urdu meeting. Every phrase the sheet generates
   carries a key, so switching language is a lookup rather than a text match —
   anything the officer has typed themselves has no key and is left alone.
   Machine-written Urdu: the sheet stays click-to-edit precisely so wording can
   be corrected in place. */
const AG_UR={
  /* sessions */
  s_opening:'افتتاحی نشست', s_tt:'فی البدیہہ تقاریر کی نشست',
  s_speech:'تیار شدہ تقاریر کی نشست', s_eval:'تجزیاتی نشست',
  s_awards:'انعامات و اختتام', s_edu:'تعلیمی نشست',
  /* activity rows */
  r_call:'اجلاس کا آغاز — ناظمِ انتظامات',
  r_welcome:'خیرمقدمی کلمات — صدرِ اجلاس',
  r_poAddr:'صدارتی خطاب',
  excom_bar:'راولپنڈی ٹوسٹ ماسٹرز کلب — ایگزیکٹو کمیٹی 2026-27',
  joint_banner:'<div class="jt">مشترکہ اجلاس</div><div class="jc">راولپنڈی ٹوسٹ ماسٹرز کلب &nbsp;•&nbsp; آئی کیپ ٹوسٹ ماسٹرز کلب &nbsp;•&nbsp; آئی کیپ ایگزیکٹو ٹوسٹ ماسٹرز کلب</div>',
  r_tmod:'میزبانِ اجلاس',
  r_ttm:'فی البدیہہ تقاریر کے میزبان',
  r_tt:'فی البدیہہ تقاریر <span class="role-note">(فی مقرر ۱–۲ منٹ)</span>',
  r_timer:'وقت نگار کی رپورٹ و ووٹنگ',
  r_intro:'تعارف و مقصد',
  r_teamIntro:'ٹیم کا تعارف — مجموعی تجزیہ کار',
  r_tteval:'فی البدیہہ تقاریر کے تجزیہ کار',
  r_reports:'رپورٹس کی طلبی',
  r_ge:'مجموعی تجزیہ کار',
  r_tmodGe:'میزبانِ اجلاس کی جانب سے مجموعی تجزیہ کار کی دعوت',
  r_feedback:'مہمانوں کی رائے و انعامات',
  r_certs:'اسناد کی تقسیم', r_closing:'اختتامی خطاب و اظہارِ تشکر',
  r_photo:'گروپ تصویر 📸',
  r_eduIntro:'مہمان مقرر کا تعارف', r_eduTalk:'تعلیمی نشست <span class="role-note">(موضوع)</span>',
  r_eduQa:'سوال و جواب و اظہارِ تشکر',
  /* people placeholders */
  p_blank:'____________', p_guests:'غیر کردار دار اراکین و مہمان',
  p_timerVc:'وقت نگار و ووٹ شمار کنندہ', p_rolePlayers:'کردار دار اراکین',
  p_everyone:'تمام شرکاء', p_tmod:'میزبانِ اجلاس', p_guestSpk:'مہمان مقرر — ____________',
  p_guestTmod:'مہمان مقرر و میزبانِ اجلاس',
  /* generated labels */
  l_speaker:'تیار شدہ مقرر', l_evaluator:'تقریر کے تجزیہ کار',
  l_break:'☕ باہمی ملاقات و ریفریشمنٹ', l_min:'منٹ', l_end:'اجلاس کا اختتام',
  /* the changeover note under the table: the printed times leave room for
     people to walk to and from the lectern, which does not show in the Min
     column and made the sheet look as if it did not add up */
  l_bufNote:'ان اوقات میں منتقلی کا وقفہ شامل ہے',
  l_bufSpk:'ہر تقریر کے بعد {n} منٹ',
  l_bufEval:'ہر تجزیے کے بعد {n} منٹ',
  l_bufOpen:'افتتاحی نشست کے ہر جز کے بعد {n} منٹ',
  l_bufTotal:'مجموعی طور پر {n} منٹ',
  l_bufSep:'، ', l_bufEnd:'۔',
  /* sheet furniture */
  h_activity:'سرگرمی', h_role:'کردار', h_from:'سے', h_to:'تک', h_min:'منٹ',
  h_timer:'وقت', h_lights:'سبز · زرد · سرخ',
  h_theme:'اجلاس کا موضوع', h_wod:'لفظِ روز', h_meaning:'مطلب', h_eg:'مثلاً',
  h_support:'معاون کردار', h_planner:'آئندہ اجلاس کی منصوبہ بندی', h_mission:'کلب کا مشن',
  h_meeting:'اجلاس', h_inperson:'بالمشافہ', h_speakathon:'تقریری میلہ',
  sup_timer:'وقت نگار', sup_vc:'ووٹ شمار کنندہ', sup_gram:'ماہرِ قواعد',
  sup_al:'متوجہ سامع', sup_ah:'’آہ‘ شمار کنندہ', sup_jm:'لطیفہ گو', sup_cam:'کیمرہ ماسٹر',
  fp_tmod:'میزبانِ اجلاس', fp_ttm:'فی البدیہہ تقاریر کے میزبان',
  fp_spk:'مقررین', fp_ge:'مجموعی تجزیہ کار',
  h_club:'راولپنڈی ٹوسٹ ماسٹرز کلب',
  wod_blank:'’’____‘‘', wod_def:'<b>مطلب:</b> ____ &nbsp;·&nbsp; <i>مثلاً ’’____۔‘‘</i>',
  s_joke:'لطیفہ گو', r_joke:'لطیفہ گو',
  s_anthem:'قومی ترانہ', s_naghma:'ملی نغمہ', s_quiz:'یومِ آزادی کوئز',
  r_anthem:'قومی ترانہ', r_naghma:'ملی نغمہ',
  r_quizmaster:'کوئز ماسٹر کا تعارف', r_quiz:'کوئز',
  mission:'ہم ایک معاون اور مثبت ماحول فراہم کرتے ہیں جس میں اراکین اپنی ابلاغی اور قائدانہ صلاحیتیں نکھارتے ہیں، جس سے اعتمادِ نفس اور ذاتی نشوونما میں اضافہ ہوتا ہے۔',
  motto:'’’بہتر سننے، بہتر سوچنے، بہتر بولنے کے لیے — ہم کر کے سیکھتے ہیں۔‘‘'
};
/* Wordings that have been replaced. A sheet saved with one of these is
   recognised and brought up to date on the next language switch — otherwise it
   matches neither language's current default and sticks. */
const AG_UR_RETIRED={
  p_blank:'طے ہونا باقی',
  s_tt:'موضوعاتی تقاریر کی نشست',
  r_ttm:'موضوعاتی تقاریر کے میزبان',
  r_tt:'موضوعاتی تقاریر <span class="role-note">(فی مقرر ۱–۲ منٹ)</span>',
  r_tteval:'موضوعاتی تقاریر کے تجزیہ کار',
  fp_ttm:'موضوعاتی تقاریر کے میزبان'
};
let agUrdu=false;
function agT(key,en){ return (agUrdu&&AG_UR[key])?AG_UR[key]:en; }
/* Recognise a phrase in either language, so an agenda saved before the keys
   existed can still be translated. Tags, entities and spacing are stripped
   because the stored markup varies. */
function agNorm(t){
  return String(t==null?'':t).replace(/<[^>]*>/g,'')
    .replace(/&amp;/g,'&').replace(/&nbsp;/g,' ')
    .replace(/[‘’“”]/g,"'").replace(/[–—]/g,'-')
    .replace(/\s+/g,' ').trim().toLowerCase();
}
const AG_SESSION_KEY={opening:'s_opening',tt:'s_tt',speech:'s_speech',eval:'s_eval',awards:'s_awards'};
let AG_BY_TEXT=null;
function agKeyOf(text){
  const n=agNorm(text); if(!n)return null;
  if(!AG_BY_TEXT){
    AG_BY_TEXT={};
    for(const src of [AG_EN,AG_UR,AG_UR_RETIRED])
      for(const k of Object.keys(src)){ const nn=agNorm(src[k]); if(nn&&!AG_BY_TEXT[nn])AG_BY_TEXT[nn]=k; }
  }
  return AG_BY_TEXT[n]||null;
}
function agDefaultBlocks(){
  const P=agT('p_blank','TBD');
  return [
    {type:'session',id:'opening',k:'s_opening',title:agT('s_opening','Opening Session'),rows:[
      {k:'r_call',act:agT('r_call','Call to Order by SAA'),fill:'saa',who:P,dur:2},
      {k:'r_welcome',act:agT('r_welcome','Welcome Note by Presiding Officer'),fill:'po',who:P,dur:5},
      {k:'r_tmod',act:agT('r_tmod','Toastmaster of the Day (TMOD)'),fill:'tmod',who:P,dur:3}
    ]},
    {type:'session',id:'tt',k:'s_tt',title:agT('s_tt','Table Topics Session'),rows:[
      {k:'r_ttm',act:agT('r_ttm','Table Topics Master'),fill:'ttm',who:P,dur:2},
      {k:'r_tt',act:agT('r_tt','Table Topics <span class="role-note">(speakers: 1 – 2 min each)</span>'),who:agT('p_guests','Non-Role Players &amp; Guests'),dur:25,autoMode:'manual',lights:['1','1.5','2']},
      /* the TMOD runs the report and vote at the end of Table Topics, as at the
         end of the speeches (owner, Oct 2026 — older sheets healed in loadMeeting) */
      {k:'r_timer',act:agT('r_timer','Timer’s Report &amp; Voting'),fill:'tmod',who:P,dur:2}
    ]},
    {type:'break',dur:15},
    {type:'session',id:'speech',k:'s_speech',title:agT('s_speech','Prepared Speech Session'),rows:[
      {k:'r_intro',act:agT('r_intro','Introduction &amp; Purpose'),fill:'tmod',who:P,dur:1,introRow:true},
      {kind:'speaker',fill:'spk',who:P,preset:'std',dur:7},
      {kind:'speaker',fill:'spk',who:P,preset:'std',dur:7},
      {kind:'speaker',fill:'spk',who:P,preset:'std',dur:7},
      {k:'r_timer',act:agT('r_timer','Timer’s Report &amp; Voting'),fill:'tmod',who:P,dur:2}
    ]},
    {type:'session',id:'eval',k:'s_eval',title:agT('s_eval','Evaluation Session'),rows:[
      {k:'r_teamIntro',act:agT('r_teamIntro','Team Introduction by GE'),fill:'ge',who:P,dur:1},
      {kind:'tteval',k:'r_tteval',fill:'tte',act:agT('r_tteval','Table Topics Evaluator'),who:P,dur:5},
      {kind:'evaluator',fill:'eval',who:P,dur:3},
      {kind:'evaluator',fill:'eval',who:P,dur:3},
      {kind:'evaluator',fill:'eval',who:P,dur:3},
      {k:'r_timer',act:agT('r_timer','Timer’s Report &amp; Voting'),who:agT('p_timerVc','Timer &amp; Vote Counter'),dur:2},
      {k:'r_reports',act:agT('r_reports','Call for Reports'),who:agT('p_rolePlayers','Role Players'),dur:5},
      {k:'r_ge',act:agT('r_ge','General Evaluator'),fill:'ge',who:P,dur:5}
    ]},
    {type:'session',id:'awards',k:'s_awards',title:agT('s_awards','Awards &amp; Closing'),rows:[
      {k:'r_feedback',act:agT('r_feedback','Feedback from Guests &amp; Awards'),fill:'po',who:P,dur:5},
      {k:'r_photo',act:agT('r_photo','Group Picture 📸'),who:agT('p_everyone','Everyone'),dur:1,autoMode:'manual',lights:['','','']}
    ]}
  ];
}
/* English source strings, so a language switch can rewrite only the phrases the
   sheet generated and leave anything hand-typed untouched. */
const AG_EN={};
(function(){
  const was=agUrdu; agUrdu=false;
  for(const b of agDefaultBlocks()){
    if(b.k)AG_EN[b.k]=b.title;
    for(const r of (b.rows||[]))if(r.k&&AG_EN[r.k]==null)AG_EN[r.k]=r.act;
  }
  Object.assign(AG_EN,{
    p_blank:'TBD',p_guests:'Non-Role Players &amp; Guests',
    p_timerVc:'Timer &amp; Vote Counter',p_rolePlayers:'Role Players',p_everyone:'Everyone',
    p_tmod:'TMOD',p_guestSpk:'Guest Speaker — ____________',p_guestTmod:'Guest Speaker &amp; TMOD',
    r_tmodGe:'TMOD invites the General Evaluator',
    r_poAddr:'Presidential Address',excom_bar:'Rawalpindi Toastmasters Club — ExCom 2026-27',
    joint_banner:'<div class="jt">Joint Meeting</div><div class="jc">Rawalpindi Toastmasters Club &nbsp;•&nbsp; ICAP Toastmasters Club &nbsp;•&nbsp; ICAP Executive Toastmasters Club</div>',r_certs:'Certificate Distribution',r_closing:'Closing Address &amp; Vote of Thanks',
    s_edu:'Educational Session',r_eduIntro:'Introduction of Guest Speaker',
    r_eduTalk:'Educational Session <span class="role-note">(topic)</span>',
    r_eduQa:'Q&amp;A &amp; Vote of Thanks',
    l_speaker:'Prepared Speaker',l_evaluator:'Speech Evaluator',
    l_break:'☕ Networking &amp; Refreshments',l_min:'min',l_end:'End of meeting',
    l_bufNote:'Changeover time is built into these timings',
    l_bufSpk:'{n} min after each speech',l_bufEval:'{n} min after each evaluation',
    l_bufOpen:'{n} min after each opening item',l_bufTotal:'{n} min in total',
    l_bufSep:', ',l_bufEnd:'.',
    h_activity:'Activity',h_role:'Role Player',h_from:'From',h_to:'To',h_min:'Min',
    h_timer:'Timer',h_lights:'G · Y · R',h_theme:'Theme of the Meeting',h_wod:'Word of the Day',
    h_meaning:'Meaning',h_eg:'e.g.',h_support:'Supporting Roles',h_planner:'Forward Planner',
    h_mission:'Club Mission',h_meeting:'Meeting',h_inperson:'In-Person',h_speakathon:'SPEAKATHON',
    sup_timer:'Timer',sup_vc:'Vote Counter',sup_gram:'Grammarian',sup_al:'Active Listener',
    sup_ah:'Ah Counter',sup_jm:'Joke Master',sup_cam:'Camera Master',
    fp_tmod:'TMOD',fp_ttm:'TT Master',fp_spk:'Speakers',fp_ge:'General Evaluator',
    h_club:'Rawalpindi Toastmasters Club',
    wod_blank:'“____”', wod_def:'<b>Meaning:</b> ____ &nbsp;·&nbsp; <i>e.g. “____.”</i>',
    s_joke:'Joke Master',r_joke:'Joke Master',
    s_anthem:'National Anthem',s_naghma:'Milli Naghma',s_quiz:'Independence Day Quiz',
    r_anthem:'National Anthem',r_naghma:'Milli Naghma',
    r_quizmaster:'Quiz Master',r_quiz:'Quiz',
    mission:'We provide a supportive and positive learning experience in which members are empowered to develop communication and leadership skills, resulting in greater self-confidence and personal growth.',
    motto:'“For better listening, for better thinking, for better speaking — we learn by doing.”'
  });
  agUrdu=was;
})();
const AgendaApp=(function(){
  let blocks=[],showTT=true,showSpeech=true,swapOrder=false,juniorFirstOn=true,sheetTheme='',mid=null,container=null,saveTimer=null;
  const g=id=>document.getElementById(id);
  const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
  /* an Urdu agenda uses the member's Urdu name when one has been set */
  function tmName(mem){
    if(agUrdu)return urduNameOf(mem.id)||plainName(mem);
    return titledName(mem);
  }
  function bookedNames(meeting,re){
    const out=[];
    for(const s of slotListFor(meeting)){
      if(!re.test(s.role.name.trim()))continue;
      const a=(meeting.assignments||{})[s.key];
      out.push(a&&a.memberId&&memberById(a.memberId)?tmName(memberById(a.memberId)):null);
    }
    return out;
  }
  const one=(m,re)=>bookedNames(m,re).find(Boolean)||null;
  /* A role can carry an AGENDA DEFAULT (Settings → Meeting roles): the slot
     stays open for anyone to book, but while nobody has, the sheet shows the
     club's regular volunteer instead of TBD. A booking always wins. */
  function defaultHolder(re){
    const r=state.settings.roles.find(x=>re.test(x.name)&&x.defaultId);
    const mem=r&&memberById(r.defaultId);
    return (mem&&!mem.archived)?tmName(mem):null;
  }
  const oneD=(m,re)=>one(m,re)||defaultHolder(re);
  /* Speakers, optionally reordered most junior first, with each speech
     evaluator travelling alongside their own speaker — evaluator 2 stays
     opposite speaker 2 wherever the reorder puts them. Speaker and evaluator
     slots always exist in equal numbers (slotListFor gives both
     speakersFor(m)), so pairing them by position is safe. Only filled speaker
     slots are sorted — empty ones stay at the end so the blanks don't shuffle
     about, and an evaluator whose speaker is unbooked goes with them. */
  function speechOrder(m){
    const spk=[],ev=[],dur=[];
    for(const s of slotListFor(m)){
      const nm=s.role.name.trim();
      const a=(m.assignments||{})[s.key];
      const who=(a&&a.memberId&&memberById(a.memberId))||null;
      if(/^speaker$/i.test(nm)){ spk.push(who); dur.push(who&&a.durationMin||null); }
      else if(/^(speech )?evaluator$/i.test(nm))ev.push(who);
    }
    const pairs=spk.map((sp,i)=>({sp,dur:dur[i],ev:i<ev.length?ev[i]:null}));
    const filled=pairs.filter(p=>p.sp),blanks=pairs.filter(p=>!p.sp);
    if(juniorFirstOn)filled.sort((a,b)=>juniorFirst(a.sp,b.sp));
    const ordered=[...filled,...blanks];
    const nameOf=x=>x?tmName(x):null;
    /* any evaluator slot past the last speaker slot keeps its own place */
    return {spk:ordered.map(p=>nameOf(p.sp)),spkDur:ordered.map(p=>p.dur),
            ev:[...ordered.map(p=>nameOf(p.ev)),...ev.slice(spk.length).map(nameOf)]};
  }
  function roleMap(m){
    const speech=speechOrder(m);
    const joined=re=>bookedNames(m,re).filter(Boolean).join(' &amp; ')||null;
    return {
      /* several SAAs share the one agenda line; extra Presiding Officers get
         a Presidential Address line each (placePoRows) */
      saa:bookedNames(m,/sergeant|saa/i).filter(Boolean).join(' &amp; ')||oneD(m,/sergeant|saa/i),
      po:oneD(m,/presiding|president/i),poAll:bookedNames(m,/presiding|president/i).filter(Boolean),
      poJoined:bookedNames(m,/presiding|president/i).filter(Boolean).join(' &amp; ')||null,
      tmod:oneD(m,/toastmaster of the day|^tmod$/i),ttm:oneD(m,/table topics master/i),
      ge:oneD(m,/general evaluator/i),tte:oneD(m,/table topics evaluator/i),
      spk:speech.spk,spkDur:speech.spkDur,eval:speech.ev,
      timer:(contestRolesOn(m)&&bookedNames(m,/^timer$/i).filter(Boolean).join(' & '))||oneD(m,/^timer$/i),
      cchair:one(m,/^contest chair$/i)||oneD(m,/toastmaster of the day|^tmod$/i),
      cjudge:one(m,/^chief judge/i),ccount:joined(/^ballot counter/i),ctest:one(m,/^test speaker/i),
      vc:oneD(m,/vote counter/i),gram:oneD(m,/grammarian/i),
      al:oneD(m,/active listener/i),ah:oneD(m,/ah[- ]?counter/i),jm:oneD(m,/joke/i),
      cam:oneD(m,/camera/i),edu:oneD(m,/educational session speaker/i)
    };
  }
  function nextMeetingAfter(dateS){
    return state.meetings.filter(x=>!x.cancelled&&x.date>dateS).sort((a,b)=>a.date<b.date?-1:1)[0]||null;
  }
  /* The club numbers its own meetings: a 🤝 joint meeting is not one of
     them, so its sheet never counts. And only sheets of EARLIER meetings
     count — a sheet already made for a later meeting used to push this one's
     number past it. */
  function nextNo(m){
    let mx=350;
    const before=m?m.date:'9999';
    for(const k in (state.agendas||{})){
      const ag=state.agendas[k]||{}, i=ag.inputs||{};
      if(i.joint||i.theme==='joint')continue;
      const mt=state.meetings.find(x=>x.id===k);
      if(mt&&mt.date>=before)continue;
      const n=Number(i.no); if(n>mx)mx=n;
    }
    return mx+1;
  }
  function meetingOptions(){
    const t=todayStr();
    const up=state.meetings.filter(m=>!m.cancelled&&m.date>=t).sort((a,b)=>a.date<b.date?-1:1);
    const past=state.meetings.filter(m=>!m.cancelled&&m.date<t).sort((a,b)=>a.date<b.date?1:-1).slice(0,8);
    return [...up,...past].map(m=>{
      const booked=Object.values(m.assignments||{}).filter(a=>a&&a.memberId).length;
      return `<option value="${m.id}" ${m.id===mid?'selected':''}>${fmtDate(m.date)} — ${booked} booked${m.date<t?' (past)':''}${state.agendas&&state.agendas[m.id]?' ●':''}</option>`;
    }).join('');
  }
  function shell(){
    return `<div id="agWrap">
    <h2>Meeting agenda</h2>
    <div class="card agctrl no-print">
      <div class="row">
        <label>Meeting <select id="agMeeting" style="width:auto">${meetingOptions()}</select></label>
        <button class="btn small" id="agFill" title="Overwrite all role players from this meeting's bookings">↺ Fill from bookings</button>
        <span class="grow"></span>
        <button class="btn" id="agPrint">⬇ Download PDF</button>
      </div>
      <div class="row" style="margin-top:8px">
        <label>📅 Date <input type="date" id="agDate"></label>
        <label>⏰ Start <input type="time" id="agStart" value="16:30"></label>
        <label>No. <input type="number" id="agNo" value="351"></label>
        <!-- Table Topics, Speeches and the Educational session are meeting
             SETTINGS, controlled from the Roles & Meetings card; the agenda
             mirrors them. Their controls stay in the DOM (a dozen readers use
             the ids) but are hidden from the toolbar. -->
        <label style="display:none">🗣 Table Topics <input type="checkbox" id="agTT" checked></label>
        <label style="display:none">🎤 Speeches <input type="checkbox" id="agSp" checked></label>
        <label title="Run the Prepared Speech Session before Table Topics">🔁 Speeches first <input type="checkbox" id="agSwap"></label>
        <label title="Order the speakers most junior first, by Pathways level then projects done">🎓 Junior first <input type="checkbox" id="agJr" checked></label>
        <label title="Render this agenda in Urdu, right to left">اردو Urdu <input type="checkbox" id="agUr"></label>
        <!-- the joint layout is now chosen from the 🎨 template list; the box stays (hidden) as its saved state -->
        <label style="display:none">🤝 Joint meeting <input type="checkbox" id="agJoint"></label>
        <label style="display:none">🎯 Contest practice <input type="checkbox" id="agPrac"></label>
        <label title="Transition minutes after each prepared speech">🚶 Speech buffer <input type="number" id="agBuf" value="1" min="0" step="0.5"></label>
        <label title="Transition minutes after each evaluation">🚶 Eval buffer <input type="number" id="agBufE" value="1" min="0" step="0.5"></label>
        <label title="Transition minutes after each item in the Opening Session">🚶 Opening buffer <input type="number" id="agBufO" value="0" min="0" step="0.5"></label>
        <!-- retired like agTT/agSp/agEdu: speaker count is a meeting setting,
             and applyBookings resizes sheet rows to match it anyway -->
        <button class="btn ghost small" id="agAdd" style="display:none">＋ Speaker</button>
        <button class="btn ghost small" id="agEdu" style="display:none">🎓 Educational session</button>
        <button class="btn ghost small" id="agAddSession" title="A blank session you can name and fill — quiz, national anthem, anything">＋ Session</button>
        <button class="btn ghost small" id="agJoke" title="A one-minute Joke Master slot — move it anywhere with the arrows">😄 Joke Master</button>
        <label title="Template for this agenda">🎨 <select id="agTheme2" style="width:auto">
          <option value="">Standard</option>
          <option value="pk">🇵🇰 Independence Day</option>
          <option value="joint">🤝 Joint Meeting</option>
          <option value="practice">🎯 Contest practice</option>
          <option value="contest">🏆 Contest</option>
          <option value="showcase">🎭 Showcase</option>
        </select></label>
        <button class="btn ghost small" id="agPkKit" style="display:none" title="Add the National Anthem, Milli Naghma and a Quiz in the usual places">🇵🇰 Independence Day layout</button>
        <button class="btn ghost small" id="agTplSave" title="Every NEW meeting's agenda will start from this sheet's timings, line order and start time">⭐ Save as standard layout</button>
        <button class="btn ghost small" id="agTplUse" title="Replace this meeting's layout with the standard one, then refill the names from bookings">⭐ Use standard layout</button>
      </div>
      <p class="small muted" style="margin:8px 0 0">Role players fill automatically from the meeting's bookings. Click any text on the sheet to edit — changes save per meeting for all admins. The PDF auto-scales to one A4 page.</p>
    </div>
    <div class="agstage"><aside id="agCheck" class="agcheck no-print"></aside>
    <div id="agSheet">
      <div class="masthead">
        <div class="badge"><img class="agswap" data-asset="badge" src="${window.AG_BADGE}" alt="Toastmasters International"></div>
        <div>
          <h1 contenteditable="true" data-k="h_club">Rawalpindi Toastmasters Club</h1>
          <div class="sub" contenteditable="true" data-sub="1">Club No. 07247940 &nbsp;•&nbsp; District 122 &nbsp;•&nbsp; Area A9 &nbsp;•&nbsp; Division B</div>
          <div class="jointhead" contenteditable="true" data-k="joint_banner"><div class="jt">Joint Meeting</div><div class="jc">Rawalpindi Toastmasters Club &nbsp;•&nbsp; ICAP Toastmasters Club &nbsp;•&nbsp; ICAP Executive Toastmasters Club</div></div>
        </div>
        <div class="meet-chips">
          <span class="mchip spk" id="agChipSpk">🎤 <span data-k="h_speakathon">SPEAKATHON</span></span>
          <span class="mchip nojoint"><span data-k="h_meeting">Meeting</span> <b id="agChipNo">No. 351</b></span>
          <span class="mchip" id="agChipDate"></span><br>
          <span class="mchip" id="agChipTime"></span>
          <span class="mchip" contenteditable="true" data-k="h_inperson">In-Person</span>
        </div>
      </div>
      <div class="themebar">
        <div class="theme">
          <div class="kicker" data-k="h_theme">Theme of the Meeting</div>
          <div class="big" id="agTheme" contenteditable="true">—</div>
        </div>
        <div class="wod">
          <div class="kicker" data-k="h_wod">Word of the Day</div>
          <div class="big" id="agWodWord" contenteditable="true" data-k="wod_blank">“____”</div>
          <div class="def" id="agWodDef" contenteditable="true" data-k="wod_def"><b>Meaning:</b> ____ &nbsp;·&nbsp; <i>e.g. “____.”</i></div>
        </div>
      </div>
      <table>
        <thead><tr>
          <th style="width:34%" data-k="h_activity">Activity</th><th style="width:28%" data-k="h_role">Role Player</th>
          <th class="c" style="width:8%" data-k="h_from">From</th><th class="c" style="width:8%" data-k="h_to">To</th>
          <th class="c" style="width:6%" data-k="h_min">Min</th><th class="c" style="width:16%"><span data-k="h_timer">Timer</span> &nbsp;<span style="font-weight:400" data-k="h_lights">G · Y · R</span></th>
        </tr></thead>
        <tbody id="agBody"></tbody>
      </table>
      <div class="bufnote" id="agBufNote"></div>
      <div class="bottom">
        <div class="panel bluehead" style="flex:1.15">
          <h3 data-k="h_support">Supporting Roles</h3>
          <div class="pbody roles2">
            <div><b data-k="sup_timer">Timer</b><br><span contenteditable="true" data-sup="timer">TBD</span></div>
            <div><b data-k="sup_vc">Vote Counter</b><br><span contenteditable="true" data-sup="vc">TBD</span></div>
            <div><b data-k="sup_gram">Grammarian</b><br><span contenteditable="true" data-sup="gram">TBD</span></div>
            <div><b data-k="sup_al">Active Listener</b><br><span contenteditable="true" data-sup="al">TBD</span></div>
            <div><b data-k="sup_ah">Ah Counter</b><br><span contenteditable="true" data-sup="ah">TBD</span></div>
            <div><b data-k="sup_jm">Joke Master</b><br><span contenteditable="true" data-sup="jm">TBD</span></div>
            <div><b data-k="sup_cam">Camera Master</b><br><span contenteditable="true" data-sup="cam">TBD</span></div>
          </div>
        </div>
        <div class="panel nojoint">
          <h3><span data-k="h_planner">Forward Planner</span> — <span id="agFpDate"></span></h3>
          <div class="pbody fp"><ul style="list-style:none;margin:0;padding:0">
            <li><b><span data-k="fp_tmod">TMOD</span>:</b> <span contenteditable="true" data-fp="tmod">—</span></li>
            <li><b><span data-k="fp_ttm">TT Master</span>:</b> <span contenteditable="true" data-fp="ttm">—</span></li>
            <li><b><span data-k="fp_spk">Speakers</span>:</b> <span contenteditable="true" data-fp="spk">—</span></li>
            <li class="fpcon" style="display:none"><b>🏆 Contests:</b> <span id="agFpCon"></span></li>
            <li><b><span data-k="fp_ge">General Evaluator</span>:</b> <span contenteditable="true" data-fp="ge">—</span></li>
          </ul></div>
        </div>
        <div class="panel bluehead nojoint">
          <h3 data-k="h_mission">Club Mission</h3>
          <div class="pbody mission" contenteditable="true" data-k="mission">
            We provide a supportive and positive learning experience in which members are
            empowered to develop communication and leadership skills, resulting in greater
            self-confidence and personal growth.
          </div>
        </div>
      </div>
      <div class="excom" id="agExcomSec">
        <h3><span contenteditable="true" data-k="excom_bar">Rawalpindi Toastmasters Club — ExCom 2026-27</span><button
          class="del no-print" id="agHideBar" title="Hide this bar (keeps the photo)">✕ bar</button><button
          class="del no-print" id="agHideSec" title="Hide the whole ExCom banner">✕ banner</button></h3>
        <div class="restore no-print" id="agExcomRestore">ExCom bar/banner hidden (won’t print) — click to restore</div>
        <img class="agswap" data-asset="excom" src="${window.AG_EXCOM}" alt="ExCom officers">
      </div>
      <div class="foot"><span class="motto" contenteditable="true" data-k="motto">“For better listening, for better thinking, for better speaking — we learn by doing.”</span></div>
    </div></div></div>`;
  }
  /* round to a whole minute FIRST: with 0.5-min changeovers a time of 4:59.5
     printed as "4:60" when the minutes were rounded after splitting */
  function fmtT(mins){ const t=Math.round(mins), h24=Math.floor(t/60), mm=String(t%60).padStart(2,'0'); return `${((h24+11)%12)+1}:${mm}`; }
  /* Urdu sheets say the time of day in words (صبح / سہ پہر / شام / رات), the
     month in Urdu, and نمبر for the meeting number — they printed AM/PM,
     "November" and "No." before */
  function ampm(mins){
    const h=Math.floor(Math.round(mins)/60)%24;   /* same rounding as fmtT */
    if(!agUrdu)return h>=12?'PM':'AM';
    return h<12?'صبح':h<16?'سہ پہر':h<19?'شام':'رات';
  }
  const UR_MONTHS=['جنوری','فروری','مارچ','اپریل','مئی','جون','جولائی','اگست','ستمبر','اکتوبر','نومبر','دسمبر'];
  function chipNo(n){ return (agUrdu?'نمبر ':'No. ')+n; }
  function startMins(){ const [h,m]=(g('agStart').value||'16:30').split(':').map(Number); return h*60+m; }
  function halfRound(v){ return Math.round(v*2)/2; }
  function autoStep(t){ return t<=2?0.5:Math.max(1,Math.round(t/4)); }
  function autoLights(t){ if(!t)return['','','']; const s=autoStep(t),gr=halfRound(t-2*s),y=halfRound(t-s); return [gr>0?String(gr):'',y>0?String(y):'',String(halfRound(t))]; }
  function speechLights(t){ if(!t)return['','','']; if(t<=2)return autoLights(t); return [String(halfRound(t-2)),String(halfRound(t-1)),String(halfRound(t))]; }
  function lightsFor(row){
    if(row.autoMode==='manual')return row.lights||['','',''];
    if(row.kind==='speaker')return row.preset==='custom'?autoLights(row.dur):speechLights(row.dur);
    return autoLights(row.dur);
  }
  function applyLights(row){
    if(!row._ltEls)return;
    row.lights=lightsFor(row);
    row.lights.forEach((v,i)=>{ const s=row._ltEls[i]; s.className=v===''?'lt empty':`lt ${['g','y','r'][i]}`; s.innerText=v===''?'–':v; });
  }
  function visibleRows(b){ return b.rows.filter(r=>{ if(r.kind==='tteval'&&!showTT)return false; if(r.kind==='evaluator'&&!showSpeech)return false; return true; }); }
  /* A speech session with no speakers left is just its timer's report, which
     reads as a stray two-minute session on the sheet — drop the whole block. */
  function blockHidden(b){
    if(b.hide)return true;   /* the 🏆 contest sheet's empty speech/evaluation sessions */
    if(b.id==='tt')return !showTT;
    if(b.id==='speech')return !showSpeech||!b.rows.some(r=>r.kind==='speaker');
    return false;
  }
  function orderedBlocks(){
    let arr=blocks;
    const brk0=blocks.find(b=>b.type==='break');
    if(!showTT&&showSpeech&&!(brk0&&brk0.moved)){   /* Speakathon: the break follows the speeches */
      arr=blocks.filter(b=>b.type!=='break');
      if(brk0)arr.splice(arr.findIndex(b=>b.id==='speech')+1,0,brk0);
      return arr;
    }
    if(swapOrder&&showTT&&showSpeech){
      /* swap the two session blocks in place, leaving the break where it sits */
      arr=[...blocks];
      const i=arr.findIndex(b=>b.id==='tt'),j=arr.findIndex(b=>b.id==='speech');
      if(i>=0&&j>=0){ const t=arr[i]; arr[i]=arr[j]; arr[j]=t; }
    }
    return arr;
  }
  /* The TMOD introduces the session they hand over to. Run speeches first and
     they are still on stage from the Opening, but they have to come back for
     Table Topics — so the introduction travels with the later session. Moved on
     the real blocks rather than a render-time copy, because agRender hangs
     _minsEl on the block objects and updateTimes looks them up again. */
  function isIntroRow(r){
    return r.introRow===true||(r.fill==='tmod'&&/introduction/i.test(String(r.act||'').replace(/<[^>]*>/g,'')));
  }
  function placeIntroRow(){
    const sp=blocks.find(b=>b.id==='speech'),tt=blocks.find(b=>b.id==='tt');
    if(!sp||!tt)return;
    const from=swapOrder?sp:tt,to=swapOrder?tt:sp;
    const i=from.rows.findIndex(isIntroRow);
    if(i<0)return;                       /* already sitting where it belongs */
    to.rows.unshift(from.rows.splice(i,1)[0]);
  }
  /* A Speakathon has no Table Topics Master to hand the floor back, so the
     TMOD calls the General Evaluator to the stage: one row at the head of the
     Evaluation Session, present only while Table Topics is off. Tagged so it
     is removed again (and never duplicated) when the format changes. */
  /* a meeting with extra Presiding Officers (joint meeting: each club's
     president) gets one "Presidential Address" line per extra president,
     right under the Welcome Note. Rebuilt on every fill from the bookings —
     names come from the booked slots, a line's own minutes are kept. */
  /* 🤝 Joint meeting (Oct 2026, with the two ICAP clubs): a per-sheet tick.
     The sheet gets class "joint": the editable joint banner replaces the club
     name / number line, and the meeting number, Forward Planner and Club
     Mission are hidden (CSS .nojoint — hidden, not removed, because the
     mission text is saved by position). With rows=true (the tick changed),
     the closing swaps "Feedback from Guests & Awards" for Certificate
     Distribution (all presidents, from the bookings) + Closing Address & Vote
     of Thanks; unticking puts the feedback line back. */
  function applyJoint(rows){
    /* the template list and the saved state agree: a sheet saved with the old
       tick box (v131) shows "🤝 Joint Meeting" in the list */
    const th=g('agTheme2');
    if(th){
      if(th.value==='joint')g('agJoint').checked=true;
      else if(g('agJoint').checked&&!th.value){ th.value='joint'; sheetTheme='joint'; }
    }
    const on=g('agJoint').checked;
    const sheet=g('agSheet'); if(sheet)sheet.classList.toggle('joint',on);
    if(!rows)return;
    const aw=blocks.find(b=>b.id==='awards'||b.k==='s_awards'); if(!aw||!aw.rows)return;
    const m=state.meetings.find(x=>x.id===mid), map=m?roleMap(m):{};
    const P=agT('p_blank','TBD');
    if(on){
      if(aw.rows.some(r=>r.k==='r_certs'))return;
      const i=aw.rows.findIndex(r=>r.k==='r_feedback');
      aw.rows.splice(i<0?0:i,i<0?0:1,
        {k:'r_certs',act:agT('r_certs','Certificate Distribution'),fill:'poJoined',who:map.poJoined||P,dur:5},
        {k:'r_closing',act:agT('r_closing','Closing Address &amp; Vote of Thanks'),who:'TM Fazal',dur:5});
    }else{
      const i=aw.rows.findIndex(r=>r.k==='r_certs'||r.k==='r_closing'); if(i<0)return;
      aw.rows=aw.rows.filter(r=>r.k!=='r_certs'&&r.k!=='r_closing');
      if(!aw.rows.some(r=>r.k==='r_feedback'))
        aw.rows.splice(i,0,{k:'r_feedback',act:agT('r_feedback','Feedback from Guests &amp; Awards'),fill:'po',who:map.po||P,dur:5});
    }
  }
  function placePoRows(m){
    const names=bookedNames(m,/presiding|president/i).slice(1);
    let host=null,at=-1;
    const durs=[];
    for(const b of blocks)if(b.rows){
      for(const r of b.rows)if(r.k==='r_poAddr')durs.push(r.dur);
      b.rows=b.rows.filter(r=>r.k!=='r_poAddr');
      const i=b.rows.findIndex(r=>r.k==='r_welcome'); if(i>=0){ host=b; at=i; }
    }
    if(!host)return;
    host.rows.splice(at+1,0,...names.map((n,i)=>({k:'r_poAddr',act:agT('r_poAddr','Presidential Address'),
      who:n||agT('p_blank','TBD'),dur:durs[i]!=null?durs[i]:3})));
  }
  /* "TMOD invites the General Evaluator" heads the Evaluation Session when
     the TMOD must hand over afresh: at a Speakathon, and (Oct 2026) whenever
     the break sits right before the evaluations — the room comes back from
     networking and the TMOD takes it into the GE's session. */
  function placeSpeakathonTmodRow(){
    const ev=blocks.find(b=>b.id==='eval'); if(!ev)return;
    const i=ev.rows.findIndex(r=>r.k==='r_tmodGe');
    const seen=orderedBlocks().filter(b=>b.type==='break'||!blockHidden(b));
    const at=seen.indexOf(ev), afterBreak=at>0&&seen[at-1].type==='break';
    if(showTT&&!afterBreak){ if(i>=0)ev.rows.splice(i,1); return; }
    if(i>=0)return;
    const mt=state.meetings.find(x=>x.id===mid);
    const who=(mt?roleMap(mt).tmod:null)||agT('p_blank','TBD');
    ev.rows.unshift({k:'r_tmodGe',act:agT('r_tmodGe','TMOD invites the General Evaluator'),fill:'tmod',who,dur:1});
  }
  /* Evaluations run in the order the sessions did: Table Topics first normally,
     so its evaluator leads — but with speeches first the speech evaluators go
     ahead of it. Kept before the wrap-up rows (timer's report, reports, GE). */
  function placeTTEvalRow(){
    const ev=blocks.find(b=>b.id==='eval'); if(!ev)return;
    const i=ev.rows.findIndex(r=>r.kind==='tteval'); if(i<0)return;
    const [row]=ev.rows.splice(i,1);
    const first=ev.rows.findIndex(r=>r.kind==='evaluator');
    const last=ev.rows.map(r=>r.kind).lastIndexOf('evaluator');
    let at;
    if(swapOrder)at=last>=0?last+1:1;          /* after the speech evaluators */
    else at=first>=0?first:1;                  /* ahead of them */
    ev.rows.splice(Math.max(0,Math.min(at,ev.rows.length)),0,row);
  }
  /* Rewrites only the phrases the sheet generated — anything hand-typed either
     has no key or no longer matches the other language's wording, so it stays. */
  function applyLanguage(){
    const sheet=g('agSheet'); if(!sheet)return;
    sheet.setAttribute('dir',agUrdu?'rtl':'ltr');
    sheet.classList.toggle('urdu',agUrdu);
    const other=agUrdu?AG_EN:AG_UR, mine=agUrdu?AG_UR:AG_EN;
    const eq=(a,b)=>agNorm(a)===agNorm(b)&&agNorm(a)!=='';
    const stale=(cur,k)=>AG_UR_RETIRED[k]!=null&&eq(cur,AG_UR_RETIRED[k]);
    const swap=(cur,k)=>(mine[k]==null||!(cur==null||cur===''||eq(cur,other[k])||stale(cur,k)))?cur:mine[k];
    for(const b of blocks){
      /* agendas saved before the keys existed carry none, so fall back to the
         block id and then to recognising the wording itself */
      const bk=b.k||AG_SESSION_KEY[b.id]||agKeyOf(b.title);
      if(bk&&mine[bk]!=null){ b.k=bk; b.title=swap(b.title,bk); }
      for(const r of (b.rows||[])){
        const rk=r.k||agKeyOf(r.act);
        if(rk&&mine[rk]!=null){ r.k=rk; r.act=swap(r.act,rk); }
        const wk=agKeyOf(r.who);
        if(wk&&wk.startsWith('p_')&&mine[wk]!=null)r.who=mine[wk];
      }
    }
    /* the sub-line carries the club's real numbers, so only its labels are
       swapped — a whole-string swap would either bake in the wrong district or
       skip the line entirely once it had been edited */
    const SUB=[['Club No.','کلب نمبر'],['District','ڈسٹرکٹ'],['Area','ایریا'],['Division','ڈویژن']];
    sheet.querySelectorAll('[data-sub]').forEach(el=>{
      let t=el.innerHTML;
      for(const [en,ur] of SUB)t=agUrdu?t.split(en).join(ur):t.split(ur).join(en);
      el.innerHTML=t;
    });
    sheet.querySelectorAll('[data-k]').forEach(el=>{
      const k=el.dataset.k; if(mine[k]==null)return;
      const cur=el.innerHTML.trim();
      if(cur===''||eq(cur,other[k])||stale(cur,k))el.innerHTML=mine[k];
    });
    /* the number chip and the dates are written by code, not keyed text */
    if(g('agChipNo')&&g('agNo'))g('agChipNo').innerText=chipNo(g('agNo').value);
    updateDates();
    /* Booked names were written in whichever language was active when the
       bookings were filled, so re-render them — but only strings that still
       match a member exactly, leaving anything hand-typed alone. */
    const byForm=new Map();
    for(const m of state.members){
      /* every spelling a saved sheet may carry: the old "TM <name as typed>",
         the titled form, and the bare names */
      byForm.set(agNorm(titledName(m)),m);
      byForm.set(agNorm('TM '+m.name.trim()),m);
      byForm.set(agNorm('TM '+plainName(m)),m);
      byForm.set(agNorm(m.name.trim()),m);
      byForm.set(agNorm(plainName(m)),m);
      const u=urduNameOf(m.id);
      /* both forms indexed: sheets written before the honorific was dropped
         still carry "ٹی ایم <name>" and have to be recognised */
      if(u){ byForm.set(agNorm(u),m); byForm.set(agNorm('ٹی ایم '+u),m); }
    }
    const reName=v=>{
      const m=byForm.get(agNorm(v)); if(!m)return v;
      const u=urduNameOf(m.id);
      if(agUrdu)return u||plainName(m);
      return titledName(m);
    };
    for(const b of blocks)for(const r of (b.rows||[]))if(r.who)r.who=reName(r.who);
    /* Names typed straight onto the sheet cannot be tied back to a member, so
       reName never touches them and they kept the honorific. On an Urdu sheet
       the prefix goes wherever it appears, member or not. */
    const dropTM=v=>agUrdu?String(v).replace(/(^|>|\s)\s*ٹی\s*ایم\s+/g,'$1'):v;
    /* the unbooked placeholder is not a member, so reName cannot reach it */
    const blank=v=>{
      const t=String(v).trim();
      if(agUrdu&&t===AG_EN.p_blank)return AG_UR.p_blank;
      if(!agUrdu&&t===AG_UR.p_blank)return AG_EN.p_blank;
      return v;
    };
    sheet.querySelectorAll('[data-sup],[data-fp]').forEach(el=>{
      const parts=el.innerHTML.split(/(&nbsp;|,\s*)/);
      el.innerHTML=parts.map(x=>/^(&nbsp;|,\s*)$/.test(x)?x:dropTM(blank(reName(x)))).join('');
    });
    for(const b of blocks)for(const r of (b.rows||[]))if(r.who)r.who=dropTM(blank(r.who));
  }
  /* Moves a session past its neighbour, the break included — the break is a
     real position in the running order, so stepping across it is meaningful. */
  function moveBlock(block,dir){
    const i=blocks.indexOf(block), j=i+dir;
    if(i<0||j<0||j>=blocks.length)return;
    /* Speakathons otherwise shunt the break back behind the speeches on the
       next render, undoing the move a moment after it was made. */
    if(block.type==='break')block.moved=true;
    blocks.splice(j,0,blocks.splice(i,1)[0]);
    placeSpeakathonTmodRow();   /* break now before / no longer before the evaluations */
    agRender();
  }
  function applyTheme(){
    const sheet=g('agSheet'); if(!sheet)return;
    sheet.classList.remove('theme-pk','theme-joint','theme-practice','theme-contest');
    if(sheetTheme)sheet.classList.add('theme-'+sheetTheme);
  }
  /* Drops the three Independence Day items into sensible places: the anthem
     opens the meeting, the milli naghma follows the opening, and the quiz sits
     where Table Topics would warm the room up. All of it is editable after. */
  function addPkKit(){
    if(blocks.some(b=>b._pk)){ toast('Those sessions are already on this agenda'); return; }
    if(!confirm('Add National Anthem, Milli Naghma and Quiz sessions to this agenda?'))return;
    const P=agT('p_blank','TBD');
    const EV=agT('p_everyone','Everyone');
    /* keyed like the standard rows, so these follow the Urdu switch too */
    const anthem={type:'session',removable:true,_pk:1,k:'s_anthem',title:agT('s_anthem','National Anthem'),rows:[
      {k:'r_anthem',act:agT('r_anthem','National Anthem'),who:EV,dur:2}]};
    const naghma={type:'session',removable:true,_pk:1,k:'s_naghma',title:agT('s_naghma','Milli Naghma'),rows:[
      {k:'r_naghma',act:agT('r_naghma','Milli Naghma'),who:P,dur:5}]};
    const quiz={type:'session',removable:true,_pk:1,k:'s_quiz',title:agT('s_quiz','Independence Day Quiz'),rows:[
      {k:'r_quizmaster',act:agT('r_quizmaster','Quiz Master'),who:P,dur:2},
      {k:'r_quiz',act:agT('r_quiz','Quiz'),who:EV,dur:12}]};
    const at=id=>{const i=blocks.findIndex(b=>b.id===id);return i<0?blocks.length:i;};
    blocks.splice(at('opening'),0,anthem);                 /* before everything */
    blocks.splice(at('opening')+1,0,naghma);               /* straight after the opening */
    blocks.splice(at('tt'),0,quiz);                        /* where the room warms up */
    sheetTheme='pk'; g('agTheme2').value='pk'; applyTheme();
    agRender();
    toast('Added — rename or move any of them with the ↑ ↓ buttons');
  }
  /* The Independence Day rows first shipped with their timer chips forced
     blank. Sheets saved in that window keep the blanks, which read as missing
     rather than deliberate, so restore them to automatic on load. Only those
     rows — Group Picture's blanks are long-standing and intended. */
  /* Straight text replacement of retired wordings, run on every load in either
     language. The keyed path in applyLanguage already handles this, but it
     depends on a row resolving to a key; this does not depend on anything. */
  function healRetiredWording(){
    const pairs=Object.keys(AG_UR_RETIRED).map(k=>[AG_UR_RETIRED[k],AG_UR[k]])
      .filter(([o,n])=>o&&n&&o!==n);
    /* unbooked slots used to read "TM ____" in both languages; they now say TBD */
    pairs.push(['TM ____________',AG_EN.p_blank],['ٹی ایم ____________',AG_UR.p_blank]);
    const fix=t=>{
      if(!t)return t;
      let out=String(t);
      for(const [o,n] of pairs)out=out.split(o).join(n);
      return out;
    };
    for(const b of blocks){
      if(b.title)b.title=fix(b.title);
      for(const r of (b.rows||[])){ if(r.act)r.act=fix(r.act); if(r.who)r.who=fix(r.who); }
    }
    const sheet=g('agSheet');
    if(sheet)sheet.querySelectorAll('[data-fp],[data-sup],[data-k]').forEach(el=>{
      const f=fix(el.innerHTML); if(f!==el.innerHTML)el.innerHTML=f;
    });
  }
  /* Educational sessions added before this carry the literal word TMOD. Give
     them the fill so they follow the booking, and swap the placeholder for the
     booked name. */
  function healEduTmod(){
    const lit=[AG_EN.p_tmod,AG_UR.p_tmod,'TMOD'];
    for(const b of blocks)for(const r of (b.rows||[])){
      if(r.k!=='r_eduIntro')continue;
      if(!r.fill)r.fill='tmod';
      if(lit.includes(String(r.who||'').trim()))r.who=eduTmod();
    }
  }
  const KIT_LIGHT_KEYS=['r_anthem','r_naghma','r_quiz'];
  function healKitLights(){
    for(const b of blocks)for(const r of (b.rows||[])){
      const isKit=KIT_LIGHT_KEYS.includes(r.k)||(b._pk&&r.act);
      if(!isKit)continue;
      if(r.autoMode==='manual'&&(r.lights||[]).every(x=>!String(x||'').trim())){
        delete r.autoMode; delete r.lights;
      }
    }
  }
  /* the booked Toastmaster of the Day, so the educational rows carry a name
     rather than the literal word TMOD */
  function eduTmod(){
    const m=state.meetings.find(x=>x.id===mid);
    return (m?roleMap(m).tmod:null)||agT('p_tmod','TMOD');
  }
  function applyHeader(){
    const h=agHeader(), sheet=g('agSheet'); if(!sheet)return;
    const club=sheet.querySelector('.masthead h1'), sub=sheet.querySelector('.masthead .sub');
    if(club&&h.club)club.innerHTML=h.club;
    if(sub&&h.sub)sub.innerHTML=h.sub;
  }
  function speechBlock(){ return blocks.find(b=>b.id==='speech'); }
  function evalBlock(){ return blocks.find(b=>b.id==='eval'); }
  function speakerCount(){ return speechBlock().rows.filter(r=>r.kind==='speaker').length; }
  function syncEvaluators(){
    const rows=evalBlock().rows;
    let diff=speakerCount()-rows.filter(r=>r.kind==='evaluator').length;
    /* a changed speaker count renumbers: a pinned order would point at
       speakers that no longer exist */
    if(diff)for(const r of rows)if(r.kind==='evaluator')delete r.n;
    while(diff>0){
      const lastIdx=rows.map(r=>r.kind).lastIndexOf('evaluator');
      const insertAt=lastIdx>=0?lastIdx+1:rows.findIndex(r=>r.kind==='tteval')+1;
      rows.splice(insertAt,0,{kind:'evaluator',fill:'eval',who:'TBD',dur:3});
      diff--;
    }
    while(diff<0){ rows.splice(rows.map(r=>r.kind).lastIndexOf('evaluator'),1); diff++; }
    /* adding the first evaluator inserts relative to the TT evaluator, so
       re-settle it afterwards rather than leaving it stranded mid-list */
    placeTTEvalRow();
  }
  function makeEditable(el,fn){ el.contentEditable='true'; el.addEventListener('input',fn); }
  function agRender(){
    const body=g('agBody'); if(!body)return;
    /* 🎯 practice sheets have no tag roles except one Timer: the other
       Supporting Roles boxes and the Word of the Day are hidden (not removed —
       their text is saved by position) */
    { const mt=state.meetings.find(x=>x.id===mid), ct=!!contestOf(mt), sh=g('agSheet'); if(sh)sh.classList.toggle('nowod',noWod(mt));
      /* follow the contests, but keep a theme someone typed on the sheet */
      const th=g('agTheme'), old=((S.meetings.find(x=>x.id===mid)||{}).theme||'').trim(); if(ct&&th&&(th.innerText.trim()===old||/^[\s—–_-]*$|Contests?\s*$/.test(th.innerText))&&th.innerText!==mt.theme)th.innerText=mt.theme; }
    { const sh=g('agSheet'), pc=g('agPrac'); if(sh&&pc)sh.classList.toggle('practice',pc.checked); }
    body.innerHTML='';
    orderedBlocks().forEach(block=>{
      if(block.type==='break'){
        const tr=document.createElement('tr'); tr.className='break';
        /* words + its times, printed; the minutes stay editable on screen
           only. When it is the last thing on the sheet (refreshments after
           the closing), its end time IS the meeting's end — say so. */
        const shown=orderedBlocks().filter(b=>b.type==='break'||!blockHidden(b));
        const isLast=shown[shown.length-1]===block;
        tr.innerHTML=`<td colspan="6"><span class="blabel">${block.label||agT('l_break','☕ Networking &amp; Refreshments')}</span> (<span class="bfrom"></span> – <span class="bto"></span>)${isLast?` · <span>${agT('l_end','End of meeting')}</span>`:''}<span class="no-print bmins"> · <span class="bdur">${block.dur}</span> ${agT('l_min','min')}</span></td>`;
        /* the wording is this meeting's own (click to edit); cleared = the
           standard words, which still follow the Urdu switch */
        const lblEl=tr.querySelector('.blabel');
        makeEditable(lblEl,()=>{ block.label=lblEl.innerText.trim()?lblEl.innerHTML:undefined; });
        block._fromEl=tr.querySelector('.bfrom'); block._toEl=tr.querySelector('.bto');
        const durEl=tr.querySelector('.bdur');
        makeEditable(durEl,()=>{ block.dur=parseFloat(durEl.innerText)||0; updateTimes(); });
        const td=tr.querySelector('td');
        const brkBtn=(txt,title,fn)=>{
          const b=document.createElement('button');
          b.className='del no-print'; b.style.background='#6b5b13';
          b.textContent=txt; b.title=title;
          b.addEventListener('click',fn); td.appendChild(b);
        };
        brkBtn('↑','Move the break earlier',()=>moveBlock(block,-1));
        brkBtn('↓','Move the break later',()=>moveBlock(block,1));
        brkBtn('✕','Remove the break',()=>{ blocks.splice(blocks.indexOf(block),1); agRender(); });
        body.appendChild(tr); return;
      }
      if(blockHidden(block))return;
      const head=document.createElement('tr'); head.className='session';
      const headTd=document.createElement('td'); headTd.colSpan=6;
      const titleSpan=document.createElement('span'); titleSpan.innerHTML=block.title;
      if(block.removable){
        makeEditable(titleSpan,()=>{ block.title=titleSpan.innerHTML; });
        const del=document.createElement('button');
        del.className='del no-print'; del.textContent='✕'; del.title='Remove this session';
        del.addEventListener('click',()=>{
          blocks.splice(blocks.indexOf(block),1);
          /* removing the educational session also clears the meeting's 🎓
             flag (quietly), or the block would just regenerate on next load */
          if(block.k==='s_edu')setMeetingEdu(mid,false,true);
          agRender();
        });
        headTd.appendChild(titleSpan);
        /* added sessions can be slotted anywhere in the running order */
        const mk=(txt,title,fn)=>{
          const b=document.createElement('button');
          b.className='del no-print'; b.style.background='#4a6572';
          b.textContent=txt; b.title=title;
          b.addEventListener('click',fn); headTd.appendChild(b);
        };
        mk('↑','Move this session earlier',()=>moveBlock(block,-1));
        mk('↓','Move this session later',()=>moveBlock(block,1));
        mk('＋','Add a line to this session',()=>{
          block.rows.push({act:'New item',who:agT('p_blank','TBD'),dur:2});
          agRender();
        });
        headTd.appendChild(del);
      } else headTd.appendChild(titleSpan);
      block._minsEl=document.createElement('span'); block._minsEl.className='mins';
      headTd.appendChild(block._minsEl); head.appendChild(headTd); body.appendChild(head);
      let spkN=0,evalN=0;
      visibleRows(block).forEach(row=>{
        const tr=document.createElement('tr');
        const actTd=document.createElement('td');
        if(row.kind==='speaker'){
          spkN++;
          const lbl=document.createElement('span');
          lbl.title='Click to rename (clear it to go back to "Prepared Speaker N")';
          lbl.innerHTML=row.label||`${agT('l_speaker','Prepared Speaker')} ${spkN}`;
          /* blank it out and the row falls back to the auto-numbered label */
          makeEditable(lbl,()=>{ row.label=lbl.innerText.trim()?lbl.innerHTML:undefined; });
          actTd.appendChild(lbl);
          const note=AG_PRESETS[row.preset].label;
          if(note){
            const n=document.createElement('span'); n.className='role-note';
            n.textContent=' '+note; actTd.appendChild(n);
          }
          const sel=document.createElement('select'); sel.className='preset no-print';
          for(const k in AG_PRESETS){
            const o=document.createElement('option'); o.value=k; o.textContent=AG_PRESETS[k].name;
            if(k===row.preset)o.selected=true; sel.appendChild(o);
          }
          sel.addEventListener('change',()=>{
            row.preset=sel.value;
            const p=AG_PRESETS[sel.value];
            if(p.dur!=null)row.dur=p.dur;
            row.autoMode=undefined; agRender();
          });
          actTd.appendChild(sel); row._sel=sel;
          const del=document.createElement('button');
          del.className='del no-print'; del.textContent='✕'; del.title='Remove this speaker';
          del.addEventListener('click',()=>{
            const rows=speechBlock().rows; rows.splice(rows.indexOf(row),1);
            syncEvaluators(); agRender();
          });
          actTd.appendChild(del);
        } else if(row.kind==='evaluator'){
          evalN++;
          /* `n` pins a moved evaluator's booked name to the row; the label
             always numbers by position on the sheet (the club's wish) */
          const lbl=document.createElement('span');
          lbl.innerHTML=`${agT('l_evaluator','Speech Evaluator')} ${evalN}`;
          actTd.appendChild(lbl);
          const evBtn=(txt,title,fn)=>{
            const b=document.createElement('button');
            b.className='del no-print'; b.style.background='#4a6572';
            b.textContent=txt; b.title=title;
            b.addEventListener('click',fn); actTd.appendChild(b);
          };
          /* stays inside the Evaluation Session — the evaluator count is kept
             in step with the speakers there */
          const evShift=dir=>{
            const rows=block.rows,i=rows.indexOf(row),j=i+dir;
            if(i<0||j<0||j>=rows.length)return;
            if(!rows.some(r=>r.kind==='evaluator'&&r.n!=null)){
              let k=0; for(const r of rows)if(r.kind==='evaluator')r.n=k++;
            }
            rows.splice(j,0,rows.splice(i,1)[0]); agRender();
          };
          evBtn('↑','Move this evaluator up',()=>evShift(-1));
          evBtn('↓','Move this evaluator down',()=>evShift(1));
        } else {
          const lbl=document.createElement('span');
          lbl.innerHTML=row.act;
          makeEditable(lbl,()=>{ row.act=lbl.innerHTML; });
          actTd.appendChild(lbl);
          /* Arrows rather than drag-and-drop: most of this gets done on a phone
             the morning of the meeting, where dragging a table row is fiddly and
             fights the page scroll. Moves within the session; evaluator rows are
             left alone because they follow the speaker count. */
          const rowBtn=(txt,title,fn)=>{
            const b=document.createElement('button');
            b.className='del no-print'; b.style.background='#4a6572';
            b.textContent=txt; b.title=title;
            b.addEventListener('click',fn); actTd.appendChild(b);
          };
          const shift=dir=>{
            const rows=block.rows, i=rows.indexOf(row), j=i+dir;
            if(i<0)return;
            if(j>=0&&j<rows.length){ rows.splice(j,0,rows.splice(i,1)[0]); agRender(); return; }
            /* at the edge of its session, step into the next one that can hold
               rows — the break has none, and a hidden session would swallow it */
            let k=blocks.indexOf(block)+dir;
            while(k>=0&&k<blocks.length&&(!blocks[k].rows||blockHidden(blocks[k])))k+=dir;
            if(k<0||k>=blocks.length)return;
            rows.splice(i,1);
            if(dir<0)blocks[k].rows.push(row); else blocks[k].rows.unshift(row);
            agRender();
          };
          rowBtn('↑','Move this line up',()=>shift(-1));
          rowBtn('↓','Move this line down',()=>shift(1));
          const rd=document.createElement('button');
          rd.className='del no-print'; rd.textContent='✕'; rd.title='Remove this line';
          rd.addEventListener('click',()=>{
            block.rows.splice(block.rows.indexOf(row),1); agRender();
          });
          actTd.appendChild(rd);
        }
        tr.appendChild(actTd);
        const whoTd=document.createElement('td');
        whoTd.innerHTML=`<span class="who">${row.who}</span>`;
        const whoSpan=whoTd.querySelector('.who');
        makeEditable(whoSpan,()=>{ row.who=whoSpan.innerHTML; });
        tr.appendChild(whoTd);
        const fromTd=document.createElement('td'); fromTd.className='c time';
        const toTd=document.createElement('td'); toTd.className='c time';
        row._fromEl=fromTd; row._toEl=toTd;
        tr.appendChild(fromTd); tr.appendChild(toTd);
        const durTd=document.createElement('td'); durTd.className='c dur';
        durTd.innerText=row.dur;
        makeEditable(durTd,()=>{
          row.dur=parseFloat(durTd.innerText)||0;
          if(row.kind==='speaker'&&AG_PRESETS[row.preset].dur!=null&&row.dur!==AG_PRESETS[row.preset].dur){
            row.preset='custom'; if(row._sel)row._sel.value='custom';
          }
          applyLights(row); updateTimes();
        });
        tr.appendChild(durTd);
        const ltTd=document.createElement('td');
        const box=document.createElement('div'); box.className='lights';
        row._ltEls=[];
        ['g','y','r'].forEach((cls,i)=>{
          const s=document.createElement('span');
          makeEditable(s,()=>{
            const t=s.innerText.trim();
            row.autoMode='manual';
            row.lights=row.lights||['','',''];
            row.lights[i]=(t==='–'||t==='-')?'':t;
          });
          row._ltEls.push(s); box.appendChild(s);
        });
        ltTd.appendChild(box); tr.appendChild(ltTd);
        applyLights(row); body.appendChild(tr);
      });
    });
    updateTimes(); renderChecklist(); queueAgSave();
  }
  function updateTimes(){
    if(!g('agBody'))return;
    let cur=startMins(), changeover=0; const start=cur;
    const bufS=parseFloat(g('agBuf').value)||0,bufE=parseFloat(g('agBufE').value)||0,
          bufO=parseFloat(g('agBufO').value)||0;
    /* the block matters for the opening — its rows carry no kind of their own */
    const extra=(r,block)=>{
      if(r.kind==='speaker'||r.fill==='scSpk')return bufS;
      if(r.kind==='evaluator'||r.kind==='tteval'||r.fill==='scEval')return bufE;   /* sc… = showcase lines */
      return block&&block.id==='opening'?bufO:0;
    };
    orderedBlocks().forEach(block=>{
      if(block.type==='break'){
        if(block._fromEl)block._fromEl.innerText=fmtT(cur);
        cur+=block.dur;
        if(block._toEl)block._toEl.innerText=fmtT(cur);
        return;
      }
      if(blockHidden(block))return;
      const rows=visibleRows(block);
      const total=rows.reduce((s,r)=>s+(r.dur||0)+extra(r,block),0);
      if(block._minsEl)block._minsEl.innerText=`${total} ${agT('l_min','min')}`;
      rows.forEach(row=>{
        if(row._fromEl)row._fromEl.innerText=fmtT(cur);
        cur+=(row.dur||0);
        if(row._toEl)row._toEl.innerText=fmtT(cur);
        const gap=extra(row,block);
        cur+=gap; changeover+=gap;
      });
    });
    g('agChipTime').innerText=`${fmtT(start)} – ${fmtT(cur)} ${ampm(cur)}`;
    /* Say out loud that the gaps are there. Without this the To of one row and
       the From of the next differ by a minute nobody can account for, and the
       Min column adds up to less than the meeting actually runs. */
    const note=g('agBufNote');
    if(note){
      /* the number sits before the phrase in English and after it in Urdu, so
         each language carries its own template rather than a glued-up sentence */
      const put=(key,en,n)=>agT(key,en).replace('{n}',n);
      const bits=[];
      if(bufS)bits.push(put('l_bufSpk','{n} min after each speech',bufS));
      if(bufE)bits.push(put('l_bufEval','{n} min after each evaluation',bufE));
      if(bufO)bits.push(put('l_bufOpen','{n} min after each opening item',bufO));
      const total=put('l_bufTotal','{n} min in total',Math.round(changeover*10)/10);
      note.innerText=bits.length
        ? `⏱ ${agT('l_bufNote','Changeover time is built into these timings')}: `
          +bits.join(agT('l_bufSep',', '))+` — ${total}`+agT('l_bufEnd','.')
        : '';
      note.style.display=bits.length?'':'none';
    }
  }
  function agFmtDate(d){ return `${String(d.getDate()).padStart(2,'0')} ${(agUrdu?UR_MONTHS:MONTHS)[d.getMonth()]} ${d.getFullYear()}`; }
  function updateDates(){
    const v=g('agDate').value; if(!v)return;
    const [y,m,d]=v.split('-').map(Number);
    g('agChipDate').innerText=agFmtDate(new Date(y,m-1,d));
    /* the planner header names the REAL next meeting when one exists —
       cadence and cancellations make "+7 days" a guess — and flags a
       Speakathon so the room knows the format at a glance */
    const nm=nextMeetingAfter(g('agDate').value);
    if(nm){
      const [y2,m2,d2]=nm.date.split('-').map(Number);
      g('agFpDate').innerHTML=agFmtDate(new Date(y2,m2-1,d2))
        +(ttOn(nm)?'':' · ⭐ '+agT('h_speakathon','SPEAKATHON'));
    }else{
      g('agFpDate').innerText=agFmtDate(new Date(y,m-1,d+7));
    }
  }
  function insertEduBlock(){
    if(blocks.some(b=>b.k==='s_edu'))return;
    const mt=state.meetings.find(x=>x.id===mid);
    const eduWho=(mt?roleMap(mt).edu:null)||agT('p_guestSpk','Guest Speaker — ____________');
    const idx=blocks.findIndex(b=>b.type==='break');
    blocks.splice(idx+1,0,{type:'session',k:'s_edu',title:agT('s_edu','Educational Session'),removable:true,rows:[
      {k:'r_eduIntro',act:agT('r_eduIntro','Introduction of Guest Speaker'),fill:'tmod',who:eduTmod(),dur:2},
      /* fill:'edu' — the name comes from the meeting's Educational Session
         Speaker booking, so it survives reloads like every other role player;
         'eduQa' is the composite line: booked speaker &amp; the TMOD */
      {k:'r_eduTalk',act:agT('r_eduTalk','Educational Session <span class="role-note">(topic)</span>'),fill:'edu',who:eduWho,dur:20},
      {k:'r_eduQa',act:agT('r_eduQa','Q&amp;A &amp; Vote of Thanks'),fill:'eduQa',who:((mt?roleMap(mt).edu:null)||agT('p_guestSpk2','Guest Speaker'))+' &amp; '+eduTmod(),dur:5}
    ]});
  }
  /* a meeting flagged 🎓 on Roles & Meetings always carries its block — a
     saved sheet from before the flag, or a refill, can no longer lose it */
  function ensureEduBlock(){
    const m=state.meetings.find(x=>x.id===mid);
    if(m&&eduOn(m))insertEduBlock();
  }
  function applyBookings(){
    const m=state.meetings.find(x=>x.id===mid); if(!m)return;
    ensureEduBlock();
    /* mirror the meeting's Table Topics and running-order settings onto the agenda */
    g('agTT').checked=ttOn(m); showTT=ttOn(m);
    g('agSwap').checked=speechFirstOn(m); swapOrder=speechFirstOn(m);
    juniorFirstOn=g('agJr').checked;
    placeSpeakathonTmodRow();
    placePoRows(m);
    g('agChipSpk').style.display=(!showTT&&g('agSp').checked)?'inline-block':'none';
    const map=roleMap(m);
    syncContestBlocks(m);
    /* respect a meeting configured with no prepared speeches */
    /* the showcase sheet has its own speech and evaluation lines */
    const spkSlots=g('agTheme2').value==='showcase'?0:Math.max(0,speakersFor(m));
    const rows=speechBlock().rows;
    let cur=rows.filter(r=>r.kind==='speaker').length;
    while(cur<spkSlots){ rows.splice(rows.length-1,0,{kind:'speaker',fill:'spk',who:'TBD',preset:'std',dur:7}); cur++; }
    while(cur>spkSlots){ rows.splice(rows.map(r=>r.kind).lastIndexOf('speaker'),1); cur--; }
    syncEvaluators();
    let si=0,ei=0;
    /* "Fill from bookings" overwrites: a slot that is open (booking released)
       goes back to TBD instead of keeping the last name (owner, Dec 2026).
       The edu talk row and the composite Q&A line keep hand-typed guests. */
    const BLANK=agT('p_blank','TBD');
    for(const b of blocks){ if(b.type==='break')continue;
      for(const r of b.rows){
        if(r.fill==='spk'){
          r.who=map.spk[si]||BLANK;
          /* a long-format booking (⏱ 15m) carries its length onto the sheet —
             it used to fill the name only and print a standard 5–7 slot.
             autoDur marks a length the booking set, so a later standard
             booking in that row goes back to 5–7; a hand-set custom stays. */
          const bd=(map.spkDur||[])[si];
          if(bd){ r.preset='custom'; r.dur=bd; r.autoDur=bd; r.autoMode=undefined; }
          else if(r.autoDur){ r.preset='std'; r.dur=AG_PRESETS.std.dur; delete r.autoDur; r.autoMode=undefined; }
          si++;
        }
        else if(r.fill==='eval'){ const n=r.n!=null?r.n:ei; r.who=map.eval[n]||BLANK; ei++; }
        /* composite Q&A line: only rewritten once a session speaker is booked,
           so a hand-typed guest name is never clobbered by a blank */
        else if(r.fill==='eduQa'){ if(map.edu)r.who=map.edu+' &amp; '+eduTmod(); }
        else if(r.fill==='edu'){ if(map.edu)r.who=map.edu; }
        else if(r.fill==='centrants'){
          const n=contestEntrants(m.id,b.ct).length, d=contestRunMins(m,b.ct);
          r.who=n?`${n} contestant${n===1?'':'s'}`:'Contestants';
          /* minutes follow the entrants until someone types their own */
          if(r.dur===r.autoDur)r.dur=d;
          r.autoDur=d;
        }
        else if(r.fill==='scSaa'){ const w=clubSaa(m); r.who=w?tmName(w):(map.saa||BLANK); }
        else if(r.fill==='scSpk'||r.fill==='scEval'){
          const a=(m.assignments||{})[(r.fill==='scSpk'?'spk|':'eval|')+r.n], w=a&&a.memberId&&memberById(a.memberId);
          r.who=w?tmName(w):BLANK;
        }
        else if(r.fill&&r.fill in map)r.who=map[r.fill]||BLANK;
      }
    }
    document.querySelectorAll('#agSheet [data-sup]').forEach(el=>{ el.innerText=map[el.dataset.sup]||BLANK; });
    placeSupRoles(m);
    if(m.theme)g('agTheme').innerText=m.theme;
    if(m.wod&&m.wod.word)g('agWodWord').innerText='“'+m.wod.word.replace(/^[\s"“”']+|[\s"“”']+$/g,'')+'”';
    if(m.wod&&(m.wod.def||m.wod.sent)){
      const parts=[];
      if(m.wod.def)parts.push('<b>'+agT('h_meaning','Meaning')+':</b> '+esc(m.wod.def));
      if(m.wod.sent)parts.push('<i>'+agT('h_eg','e.g.')+' “'+esc(m.wod.sent.replace(/^[\s"“”']+|[\s"“”'.]+$/g,''))+'.”</i>');
      g('agWodDef').innerHTML=parts.join(' &nbsp;·&nbsp; ');
    }
    const nm=nextMeetingAfter(m.date);
    if(nm){
      const fmap=roleMap(nm);
      const fp={tmod:fmap.tmod||'—',ttm:fmap.ttm||'—',ge:fmap.ge||'—',
        spk:fmap.spk.filter(Boolean).map((n,i)=>`${i+1}) ${n}`).join(' &nbsp; ')||'—'};
      document.querySelectorAll('#agSheet [data-fp]').forEach(el=>{
        el.innerHTML=fp[el.dataset.fp];
      });
    }
    placePlanner(m);
  }
  /* which planner lines show. Runs on every open too, not only on a fill: the
     contest line is not saved with the sheet, so a reload used to lose it */
  function placePlanner(m){
    const nm=m&&nextMeetingAfter(m.date);
    if(nm){
      document.querySelectorAll('#agSheet [data-fp]').forEach(el=>{
        /* the planner mirrors the NEXT meeting's format: a Speakathon has no
           TT Master line at all, a zero-speech night has no Speakers line */
        const li=el.closest('li');
        if(li){
          if(el.dataset.fp==='ttm')li.style.display=ttOn(nm)?'':'none';
          if(el.dataset.fp==='spk')li.style.display=speakersFor(nm)>0?'':'none';
        }
      });
      /* a contest meeting next: list its contests (with entrants so far)
         instead of the usual lines — no TMOD, TT Master, Speakers or GE at a
         contest (owner, Dec 2026) */
      const ct=(typeof contestOf==='function'&&S.signupsOn)?contestOf(nm):null;
      const con=document.querySelector('#agSheet .fpcon');
      if(con){
        con.style.display=ct?'':'none';
        if(ct){
          g('agFpCon').textContent=ct.names.map(n=>`${n} (${contestEntrants(nm.id,n).length})`).join(' · ');
          document.querySelectorAll('#agSheet [data-fp]').forEach(el=>{ const li=el.closest('li'); if(li)li.style.display='none'; });
        }else document.querySelectorAll('#agSheet [data-fp="tmod"],#agSheet [data-fp="ge"]').forEach(el=>{ const li=el.closest('li'); if(li)li.style.display=''; });
      }
    }
  }
  /* The Supporting Roles panel is fixed markup, so a role the club removed
     (Active Listener and Joke Master, Oct 2026) kept showing as "TBD".
     A box now shows only while the club has that role — or the meeting
     actually booked someone in it (an older meeting's sheet). Boxes are
     HIDDEN, never removed: their text is saved by position (staticEditables),
     and dropping one shifts every saved agenda by one place. The 😄 toolbar
     button follows the Joke Master role the same way. */
  const SUP_RE={timer:/^timer$/i,vc:/vote counter/i,gram:/grammarian/i,al:/active listener/i,
                ah:/ah[- ]?counter/i,jm:/joke/i,cam:/camera/i};
  function placeSupRoles(m){
    const map=m?roleMap(m):{};
    const has=k=>SUP_RE[k]&&!(showcaseOf(m)&&SHOWCASE_SKIP.includes(k))&&state.settings.roles.some(r=>SUP_RE[k].test(String(r.name).trim()));
    document.querySelectorAll('#agSheet [data-sup]').forEach(el=>{
      const k=el.dataset.sup;
      el.parentElement.style.display=(!SUP_RE[k]||has(k)||map[k])?'':'none';
    });
    const jb=g('agJoke'); if(jb)jb.style.display=has('jm')?'':'none';
    /* this meeting's special roles join the box — plain text built fresh from
       the booking, so they never enter the positional staticEditables */
    const box=document.querySelector('#agSheet .roles2');
    if(box){
      box.querySelectorAll('.sup-special').forEach(e=>e.remove());
      for(const sp of specialsOf(m)){
        const a=(m&&m.assignments||{})[sp.id+'|0'], who=a&&a.memberId&&memberById(a.memberId);
        const d=document.createElement('div'); d.className='sup-special';
        d.innerHTML=`<b>${esc(sp.name)}</b><br><span>${who?esc(tmName(who)):agT('p_blank','TBD')}</span>`;
        box.appendChild(d);
      }
      if(m&&showcaseOf(m)){
        const a=(m.assignments||{})['saa|0'], who=a&&a.memberId&&memberById(a.memberId);
        const d=document.createElement('div'); d.className='sup-special';
        d.innerHTML=`<b>SAA</b><br><span>${who?esc(tmName(who)):agT('p_blank','TBD')}</span>`;
        box.appendChild(d);
      }
      /* contest officials. Judges are left off on purpose: contestants should
         not learn from the printed sheet who is scoring them */
      if(contestRolesOn(m))for(const [k,n] of [['cchair','Contest Chair'],['cjudge','Chief Judge'],['ccount','Ballot Counters'],['ctest','Test Speaker']]){
        if(k==='ctest'&&!contestOf(m).names.includes('Evaluation'))continue;
        const d=document.createElement('div'); d.className='sup-special';
        d.innerHTML=`<b>${n}</b><br><span>${map[k]||agT('p_blank','TBD')}</span>`;
        box.appendChild(d);
      }
    }
  }
  function staticEditables(){
    /* saved as a POSITIONAL array — inserting a new editable mid-order shifts
       every older agenda's restore by one (the Camera Master field did exactly
       that: missions showed the ExCom line). So fields added after the format
       shipped are excluded here and persisted under their own keys instead.
       Any future editable must do the same, never join this list. */
    return [...document.querySelectorAll('#agSheet [contenteditable]')]
      .filter(el=>!el.closest('#agBody')&&el.dataset.sup!=='cam'&&!el.closest('.jointhead'));
  }
  function collectAgState(){
    return {
      blocks:blocks.map(b=>b.type==='break'?{type:'break',dur:b.dur,moved:b.moved,label:b.label}
        :{type:b.type,id:b.id,k:b.k,_pk:b._pk,hide:b.hide,ct:b.ct,title:b.title,removable:b.removable,
          rows:b.rows.map(r=>({kind:r.kind,n:r.n,k:r.k,fill:r.fill,act:r.act,label:r.label,introRow:r.introRow,who:r.who,dur:r.dur,preset:r.preset,autoDur:r.autoDur,autoMode:r.autoMode,lights:[...(r.lights||['','',''])]}))}),
      inputs:{date:g('agDate').value,start:g('agStart').value,no:g('agNo').value,
              buf:g('agBuf').value,bufE:g('agBufE').value,bufO:g('agBufO').value,
              tt:g('agTT').checked,sp:g('agSp').checked,
              swap:g('agSwap').checked,jr:g('agJr').checked,urdu:g('agUr').checked,theme:g('agTheme2').value,
              joint:g('agJoint').checked,practice:g('agPrac').checked},
      texts:staticEditables().map(el=>el.innerHTML),
      camText:(document.querySelector('#agSheet [data-sup="cam"]')||{innerHTML:null}).innerHTML,
      jointText:(document.querySelector('#agSheet .jointhead')||{innerHTML:null}).innerHTML,
      excom:[g('agExcomSec').classList.contains('nobar'),g('agExcomSec').classList.contains('nosec')],
      checks:{...agChecks}
    };
  }
  function applyAgState(st){
    if(!st)return;
    try{
      /* Agendas saved while v79-80 shipped carry an extra cam entry that
         shifted the whole static-text array, and that save also lost the
         mission (the forward-planner autofill had pushed everything one place
         along before saving). Drop the stray entry and blank the mission slot
         so the template default — the real club mission — shows instead.
         Pre-v81 saves are recognised by the missing camText key. */
      if(st.camText===undefined&&Array.isArray(st.texts)&&st.texts.length===staticEditables().length+1){
        st.texts.splice(6,1);
        st.texts[10]=null;
      }
      if(st.blocks&&st.blocks.length)blocks=st.blocks;
      const i=st.inputs||{};
      if(i.date)g('agDate').value=i.date;
      if(i.start)g('agStart').value=i.start;
      if(i.no!=null){ g('agNo').value=i.no; g('agChipNo').innerText=chipNo(i.no); }
      if(i.buf!=null)g('agBuf').value=i.buf;
      if(i.bufE!=null)g('agBufE').value=i.bufE;
      if(i.bufO!=null)g('agBufO').value=i.bufO;
      if(i.tt!=null)g('agTT').checked=i.tt;
      if(i.sp!=null)g('agSp').checked=i.sp;
      if(i.swap!=null)g('agSwap').checked=i.swap;
      if(i.jr!=null)g('agJr').checked=i.jr;
      if(i.urdu!=null){ g('agUr').checked=i.urdu; agUrdu=!!i.urdu; }
      g('agJoint').checked=!!i.joint;
      g('agPrac').checked=!!i.practice;
      if(i.practice&&!i.theme)i.theme='practice';
      if(i.theme!=null){ g('agTheme2').value=i.theme; sheetTheme=i.theme||''; }
      const els=staticEditables();
      (st.texts||[]).forEach((h,idx)=>{ if(els[idx]!=null&&h!=null)els[idx].innerHTML=h; });
      if(st.camText!=null){ const c=document.querySelector('#agSheet [data-sup="cam"]'); if(c)c.innerHTML=st.camText; }
      if(st.jointText!=null){ const j=document.querySelector('#agSheet .jointhead'); if(j)j.innerHTML=st.jointText; }
      /* safety net: a mission box holding a member name or the ExCom line is
         shift damage, never a real mission — put the club mission back */
      const mis=document.querySelector('#agSheet [data-k="mission"]');
      if(mis){
        const mt=mis.innerText.trim();
        if(mt===''||/^(TM|DTM)\s+\S/.test(mt)||/ExCom/i.test(mt))
          mis.innerHTML=agT('mission','We provide a supportive and positive learning experience in which members are empowered to develop communication and leadership skills, resulting in greater self-confidence and personal growth.');
      }
      agChecks=(st.checks&&typeof st.checks==='object')?{...st.checks}:{};
      if(st.excom){
        g('agExcomSec').classList.toggle('nobar',!!st.excom[0]);
        g('agExcomSec').classList.toggle('nosec',!!st.excom[1]);
      }
    }catch(e){ console.warn('Could not restore agenda state:',e); }
  }
  /* A sheet is saved WHOLE, so a second device holding an older copy on
     screen (an admin's phone left on this tab, or anyone switching meetings
     in the dropdown) used to write that old copy back over a newer one — the
     club set 3:30 and kept finding 4:30 again. Every save now writes only
     what THIS screen changed since it loaded: `agBase` is the sheet as it
     was loaded, and any part still equal to it is taken from the server's
     current copy (fetched at save time) instead of from this screen. */
  let agBase=null,agSaving=0,agQueue=Promise.resolve(),agChecks={},agCheckEdit=false;
  const agClone=o=>o==null?o:JSON.parse(JSON.stringify(o));
  const agSame=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function mergeAg(base,local,server){
    if(!server||!base)return local;
    const pick=(l,b,s)=>agSame(l,b)&&s!==undefined?agClone(s):l;
    const out={...local};
    out.blocks=pick(local.blocks,base.blocks,server.blocks);
    out.inputs={...(local.inputs||{})};
    const bi=base.inputs||{},si=server.inputs||{};
    for(const k in out.inputs)out.inputs[k]=pick(out.inputs[k],bi[k],si[k]);
    const lt=local.texts||[],bt=base.texts||[],st=server.texts||[];
    out.texts=(lt.length===bt.length&&lt.length===st.length)?lt.map((h,i)=>pick(h,bt[i],st[i])):lt;
    out.camText=pick(local.camText,base.camText,server.camText);
    out.jointText=pick(local.jointText,base.jointText,server.jointText);
    out.excom=pick(local.excom,base.excom,server.excom);
    out.checks=pick(local.checks,base.checks,server.checks);
    return out;
  }
  /* the sheet's state is captured NOW (the caller may be about to remount or
     switch meeting); the server read and the write run behind, one at a time */
  function saveAgNow(){
    clearTimeout(saveTimer); saveTimer=null;
    if(!mid||!g('agBody'))return;
    if(!agendasLoaded)return;   /* never save a sheet built without the saved truth */
    const m=mid,local=collectAgState(),base=agBase;
    agBase=agClone(local);
    state.agendas[m]=local; S.agendas=state.agendas;
    agSaving++;
    agQueue=agQueue.then(async()=>{
      let differs=false;
      try{
        let server=null;
        try{ server=await api.loadAgenda(m); }
        catch(e){ server=null; }   /* offline: the save still goes, as before */
        const data=mergeAg(base,local,server);
        await api.saveAgenda(m,data);
        S.agendas[m]=data; state.agendas=S.agendas;
        differs=!agSame(data,local);
      }catch(e){ console.error(e); toast('Agenda not saved: '+(e.message||e)); }
      finally{ agSaving--; }
      /* someone else's newer values won — show them, unless the officer is
         mid-edit (their next save still keeps the newer values, because
         untouched parts always defer to the server) */
      if(differs&&m===mid)refreshFromSaved();
    });
  }
  function queueAgSave(){
    clearTimeout(saveTimer);
    saveTimer=setTimeout(saveAgNow,500);
  }
  function agBusy(){
    const a=document.activeElement;
    return !!(a&&container&&container.contains(a)&&(a.isContentEditable||/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)));
  }
  /* ---- pre-issue checklist ----
     Ticked before the agenda goes out. The LIST is club-wide (settings,
     editable by any admin); the TICKS belong to each meeting's sheet, so
     every week starts unticked and the other admins see what is done.
     The TBD line counts open names on the sheet for you. */
  const AG_CHECK_DEFAULT=[
    'Meeting number and date are right',
    'Start time is right',
    'Theme and Word of the Day are filled in',
    'Pressed “Fill from bookings” — every name is right',
    'No role still says TBD',
    'Each speaker’s minutes match their project',
    'Evaluators line up with their speakers',
    'The meeting ends on time (check the last row)',
    'Next meeting’s planner box is right',
    'ExCom banner is the current one',
    'Download PDF fits on one page'
  ].map((t,i)=>({id:'d'+i,text:t}));
  function checkItems(){
    const l=state.settings&&state.settings.agendaChecklist;
    return Array.isArray(l)?l:AG_CHECK_DEFAULT;
  }
  function tbdCount(){
    let n=0;
    for(const b of blocks)if(b.rows&&!blockHidden(b))for(const r of visibleRows(b))
      if(/^\s*(TBD|—|-)?\s*$/i.test(String(r.who||'').replace(/<[^>]*>/g,'')))n++;
    return n;
  }
  function saveCheckItems(list){
    state.settings.agendaChecklist=list; S.settings=state.settings;
    saveSettingsFields(['agendaChecklist']); renderChecklist();
  }
  function renderChecklist(){
    const box=g('agCheck'); if(!box)return;
    const items=checkItems(), done=items.filter(it=>agChecks[it.id]).length;
    const tbd=tbdCount();
    const wasOpen=box.querySelector('details');
    const open=wasOpen?wasOpen.open:window.innerWidth>=1440;
    box.innerHTML=`<details ${open?'open':''}><summary><b>✅ Before issuing</b>
        <span class="small ${done===items.length?'okc':'muted'}">${done}/${items.length}</span></summary>
      <ul>${items.map(it=>`<li><label><input type="checkbox" data-ck="${esc(it.id)}" ${agChecks[it.id]?'checked':''}>
        <span>${esc(it.text)}${/TBD/.test(it.text)&&tbd?` <span class="pill absent">${tbd} left</span>`:''}</span></label>
        ${agCheckEdit?`<button class="del" data-ckdel="${esc(it.id)}" title="Remove this point">✕</button>`:''}</li>`).join('')}</ul>
      ${agCheckEdit?`<div class="row"><input type="text" id="agCkNew" placeholder="Add a point…" style="flex:1"><button class="btn small" id="agCkAdd">Add</button></div>
        <button class="btn ghost small" id="agCkReset" title="Go back to the built-in list">Reset list</button>`:''}
      <div class="row" style="margin-top:6px">
        <button class="btn ghost small" id="agCkClear">Untick all</button>
        <button class="btn ghost small" id="agCkEdit">${agCheckEdit?'Done editing':'✎ Edit list'}</button>
      </div></details>`;
    box.querySelectorAll('[data-ck]').forEach(cb=>cb.addEventListener('change',e=>{
      e.stopPropagation();   /* the sheet's own change listener would save twice */
      if(cb.checked)agChecks[cb.dataset.ck]=true; else delete agChecks[cb.dataset.ck];
      renderChecklist(); queueAgSave();
    }));
    box.querySelectorAll('[data-ckdel]').forEach(b=>b.addEventListener('click',()=>{
      saveCheckItems(checkItems().filter(it=>it.id!==b.dataset.ckdel));
    }));
    const add=()=>{
      const inp=g('agCkNew'), t=inp&&inp.value.trim(); if(!t)return;
      saveCheckItems([...checkItems(),{id:'c'+Date.now().toString(36),text:t}]);
      const n=g('agCkNew'); if(n)n.focus();
    };
    if(g('agCkAdd'))g('agCkAdd').addEventListener('click',add);
    if(g('agCkNew'))g('agCkNew').addEventListener('keydown',e=>{ if(e.key==='Enter')add(); });
    if(g('agCkReset'))g('agCkReset').addEventListener('click',()=>{ if(confirm('Go back to the built-in checklist?'))saveCheckItems(AG_CHECK_DEFAULT); });
    g('agCkClear').addEventListener('click',()=>{ agChecks={}; renderChecklist(); queueAgSave(); });
    g('agCkEdit').addEventListener('click',()=>{ agCheckEdit=!agCheckEdit; renderChecklist(); });
  }
  /* bring the sheet on screen up to the saved copy, when it is safe to */
  function refreshFromSaved(){
    if(tab!=='agenda'||!mid||!g('agBody'))return;
    if(saveTimer||agSaving||agBusy())return;
    const saved=state.agendas&&state.agendas[mid];
    if(!saved||agSame(saved,collectAgState()))return;
    loadMeeting();
  }
  /* Target a few mm short of true A4 (297mm): printer rendering differs
     slightly from screen, and a sub-mm overflow spills a near-empty page 2. */
  const PAGE_W=210,PAGE_H=291,MAX_ZOOM=1.3;
  let pxPerMm=null,savedTitle=null;
  function measurePxPerMm(){
    const probe=document.createElement('div');
    probe.style.cssText='width:100mm;position:absolute;visibility:hidden;';
    document.body.appendChild(probe); pxPerMm=probe.offsetWidth/100; document.body.removeChild(probe);
  }
  function fitToPage(){
    const sheet=g('agSheet'); if(!sheet)return;
    savedTitle=document.title;
    const v=g('agDate').value; let datePart='';
    if(v){ const [y,m,d]=v.split('-').map(Number); datePart=`${String(d).padStart(2,'0')}${MONTHS[m-1]}${y}`; }
    /* a joint meeting has no club number — say what it is in the file name */
    document.title=g('agJoint').checked?`RTC_Joint_Meeting_${datePart}`:`RTC_Agenda_meeting no. ${g('agNo').value}_${datePart}`;
    if(!pxPerMm)measurePxPerMm();
    sheet.style.transform='';
    /* Converges on the page height from either side. It used to only ever
       shrink, so a short agenda printed at 100% and left the bottom third of
       the sheet blank. Capped, because blowing a very short agenda up to fill
       A4 looks like a poster rather than a meeting agenda. */
    let z=1;
    for(let i=0;i<10;i++){
      sheet.style.width=(PAGE_W/z)+'mm';
      const hMm=sheet.offsetHeight/pxPerMm;   /* offsetHeight ignores transform — true layout height */
      const rendered=z*hMm;
      if(Math.abs(rendered-PAGE_H)<1)break;
      const next=Math.min(MAX_ZOOM,z*(PAGE_H/rendered)*0.995);
      if(Math.abs(next-z)<0.002)break;
      z=next;
    }
    /* transform:scale prints deterministically (CSS zoom fragments unreliably
       when the sheet is nested); the .agprint clamp caps output at one page */
    sheet.style.transformOrigin='top left';
    sheet.style.transform=`scale(${z})`;
    document.documentElement.classList.add('agprint');
  }
  function unfit(){
    const sheet=g('agSheet'); if(!sheet)return;
    sheet.style.transform=''; sheet.style.transformOrigin=''; sheet.style.width='';
    document.documentElement.classList.remove('agprint');
    if(savedTitle)document.title=savedTitle;
  }
  window.addEventListener('beforeprint',fitToPage);
  window.addEventListener('afterprint',unfit);
  /* ---- agenda images (badge, ExCom banner) ----
     They used to live inside the settings row, which EVERY phone downloads
     on every open and reload — megabytes per member, on meeting-day wifi,
     for pictures only admins ever see. With the agenda_assets table in place
     they are loaded only here, once per session, and any copy still in
     settings is moved across and stripped from the row. Without the table
     the old place keeps working. */
  let agAssets=null,agAssetsTable=false,agAssetsLoading=null;
  function applyAgAssets(){
    const a={...((state.settings&&state.settings.agendaAssets)||{}),...(agAssets||{})};
    document.querySelectorAll('#agWrap img.agswap').forEach(img=>{
      if(a[img.dataset.asset])img.src=a[img.dataset.asset];
    });
  }
  function loadAgAssets(){
    if(agAssetsLoading)return agAssetsLoading;
    agAssetsLoading=(async()=>{
      try{ agAssets=await api.loadAssets(); agAssetsTable=true; }
      catch(e){ agAssets={}; agAssetsTable=false; return; }
      /* move any images still in settings into the table, then strip them —
         settings wins: only an older app version still writes there */
      const old=(state.settings&&state.settings.agendaAssets)||{};
      const keys=Object.keys(old).filter(k=>old[k]);
      if(keys.length&&isAdmin){
        try{
          for(const k of keys){ await api.saveAsset(k,old[k]); agAssets[k]=old[k]; }
          delete state.settings.agendaAssets; S.settings=state.settings;
          saveSettingsFields(['agendaAssets']);   /* undefined → key dropped from the row */
        }catch(e){ console.warn('asset move failed',e); }
      }
    })().finally(()=>{ applyAgAssets(); });
    return agAssetsLoading;
  }
  /* ---- the club's standard layout ----
     A new meeting's sheet used to start from the built-in defaults, so every
     week the timings and line order had to be fixed again by hand. An admin
     can now save a sheet as the standard (settings.agendaTemplate) and every
     NEW sheet starts from it. Only the layout is kept: names are blanked (the
     bookings refill them), speakers reset to standard speeches (their count
     and length change weekly), and the 🎓 session and Speakathon line are left
     out because the meeting itself decides those. */
  function templateFromSheet(){
    const st=collectAgState();
    return {
      blocks:st.blocks.filter(b=>b.type==='break'||b.k!=='s_edu').map(b=>b.type==='break'?b:{...b,
        rows:b.rows.filter(r=>r.k!=='r_tmodGe').map(r=>{
          if(r.kind==='speaker')return {kind:'speaker',fill:'spk',who:'TBD',preset:'std',dur:7};
          const x={...r}; delete x.n;
          if(x.fill)x.who=agT('p_blank','TBD');
          return x;
        })}),
      inputs:{start:st.inputs.start,buf:st.inputs.buf,bufE:st.inputs.bufE,bufO:st.inputs.bufO},
      savedAt:new Date().toISOString(),savedBy:me&&me.name
    };
  }
  function agTemplate(){
    const t=state.settings&&state.settings.agendaTemplate;
    return t&&Array.isArray(t.blocks)&&t.blocks.length?t:null;
  }
  /* ---- 🏆 contest sheet (v176) ----
     Built from the contests ticked on the meeting: an opening, one session per
     contest (b.ct = its name) and a closing. The standard speech/evaluation
     blocks stay in the list, empty and hidden, because the fill code needs
     them. Times are the usual contest ones: [green, yellow, red], plus one
     silent minute per contestant for the judges. */
  const CONTEST_TIMES={'Table Topics':['1','1.5','2'],'Evaluation':['2','2.5','3'],'Tall Tales':['3','4','5']};
  const contestTimes=n=>CONTEST_TIMES[n]||['5','6','7'];
  function contestRunMins(m,n){ return (contestEntrants(m.id,n).length||5)*(Number(contestTimes(n)[2])+1); }
  function contestSession(m,n){
    const P=agT('p_blank','TBD'), t=contestTimes(n), d=contestRunMins(m,n);
    return {type:'session',id:'contest',k:'s_contest',ct:n,title:esc(n)+' Contest',rows:[
      {act:'Contest Chair: contest rules &amp; speaking order',fill:'cchair',who:P,dur:2},
      ...(n==='Evaluation'?[
        {act:'Test Speech <span class="role-note">(5 – 7 min)</span>',fill:'ctest',who:P,dur:7,autoMode:'manual',lights:['5','6','7']},
        {act:'Contestants prepare their notes',who:'Contestants',dur:5}]:[]),
      {act:`Contestants <span class="role-note">(${t[0]} – ${t[2]} min each + 1 min of silence)</span>`,fill:'centrants',who:'Contestants',dur:d,autoDur:d,autoMode:'manual',lights:[...t]},
      {act:'Judges complete ballots; counters collect them',fill:'ccount',who:P,dur:5}]};
  }
  function contestBlocks(m){
    const P=agT('p_blank','TBD'), names=contestOf(m).names;
    const list=names.map(n=>contestSession(m,n));
    if(list.length>1)list.splice(1,0,{type:'break',dur:15});
    return [
      {type:'session',id:'opening',k:'s_ct_open',title:'Opening',rows:[
        {k:'r_call',act:agT('r_call','Call to Order by SAA'),fill:'saa',who:P,dur:2},
        {k:'r_ct_po',act:'Presidential Address',fill:'po',who:P,dur:3},
        {k:'r_ct_open',act:'Contest Chair: welcome &amp; introduction',fill:'cchair',who:P,dur:3},
        {k:'r_ct_cj',act:'Chief Judge confirms the officials are ready',fill:'cjudge',who:P,dur:1}]},
      ...list,
      {type:'session',id:'speech',hide:true,title:'',rows:[]},
      {type:'session',id:'eval',hide:true,title:'',rows:[]},
      {type:'session',id:'awards',k:'s_ct_close',title:'Results &amp; Closing',rows:[
        {k:'r_ct_int',act:'Contestant interviews &amp; participation certificates',fill:'cchair',who:P,dur:10},
        {k:'r_ct_res',act:'Results: 3rd, 2nd and 1st place in each contest',fill:'cchair',who:P,dur:5},
        {k:'r_ct_end',act:'Closing Remarks',fill:'po',who:P,dur:2},
        {k:'r_photo',act:agT('r_photo','Group Picture 📸'),who:agT('p_everyone','Everyone'),dur:1,autoMode:'manual',lights:['','','']}]}
    ];
  }
  /* ---- 🎭 showcase sheet (v180) ---- one session per speech: the speech, time
     for the evaluators to finish their notes, then their evaluations */
  /* the club's standing SAA opens a showcase; the drawn one helps that day and
     is listed under Supporting Roles */
  function clubSaa(m){
    const near=state.meetings.filter(x=>!x.cancelled&&!showcaseOf(x)&&((x.assignments||{})['saa|0']||{}).memberId)
      .sort((a,b)=>Math.abs(new Date(a.date)-new Date(m.date))-Math.abs(new Date(b.date)-new Date(m.date))||(a.date<b.date?1:-1))[0];
    return near?memberById(near.assignments['saa|0'].memberId):null;
  }
  function showcaseBlocks(m){
    const P=agT('p_blank','TBD'), s=showcaseOf(m), list=[];
    for(let i=0;i<s.speeches;i++){
      if(i===1)list.push({type:'break',dur:15});
      list.push({type:'session',id:'showcase',k:'s_showcase',title:`Showcase Speech ${i+1}`,rows:[
        {act:`TMOD introduces Speaker ${i+1}`,fill:'tmod',who:P,dur:1},
        {act:`Speech ${i+1} <span class="role-note">(5 – 7 min)</span>`,fill:'scSpk',n:i,who:P,dur:7,autoMode:'manual',lights:['5','6','7']},
        {act:'Evaluators finish their notes',who:'Evaluators',dur:5,autoMode:'manual',lights:['','','']},
        ...Array.from({length:s.evals},(_,j)=>({act:`Evaluation ${j+1} <span class="role-note">(2 – 3 min)</span>`,fill:'scEval',n:i*s.evals+j,who:P,dur:3,autoMode:'manual',lights:['2','2.5','3']}))]});
    }
    return [
      {type:'session',id:'opening',k:'s_sc_open',title:'Opening',rows:[
        {k:'r_call',act:agT('r_call','Call to Order by SAA'),fill:'scSaa',who:P,dur:2},
        {k:'r_sc_po',act:'Presidential Address',fill:'po',who:P,dur:3},
        {k:'r_sc_open',act:'TMOD: welcome &amp; how the showcase works',fill:'tmod',who:P,dur:3}]},
      ...list,
      {type:'session',id:'speech',hide:true,title:'',rows:[]},
      {type:'session',id:'eval',hide:true,title:'',rows:[]},
      {type:'session',id:'awards',k:'s_sc_close',title:'Feedback &amp; Closing',rows:[
        {k:'r_sc_ge',act:'TMOD: feedback on the speeches &amp; evaluations',fill:'tmod',who:P,dur:7},
        {k:'r_sc_rem',act:'Contest reminders',fill:'tmod',who:P,dur:2},
        {k:'r_sc_end',act:'Closing Remarks',fill:'po',who:P,dur:2},
        {k:'r_photo',act:agT('r_photo','Group Picture 📸'),who:agT('p_everyone','Everyone'),dur:1,autoMode:'manual',lights:['','','']}]}
    ];
  }
  function useShowcaseLayout(m){
    blocks=showcaseBlocks(m); g('agPrac').checked=false;
    g('agTheme2').value='showcase'; sheetTheme='showcase'; applyTheme();
    g('agBuf').value=0; g('agBufE').value=0; g('agBufO').value=0;
  }
  /* a contest ticked or unticked later adds or removes just its own session */
  function syncContestBlocks(m){
    if(g('agTheme2').value!=='contest'||!contestOf(m))return;
    const names=contestOf(m).names;
    blocks=blocks.filter(b=>!b.ct||names.includes(b.ct));
    for(const n of names)if(!blocks.some(b=>b.ct===n)){
      const last=blocks.map(b=>!!b.ct).lastIndexOf(true);
      blocks.splice(last>=0?last+1:1,0,contestSession(m,n));
    }
  }
  function useContestLayout(m){
    blocks=contestBlocks(m); g('agPrac').checked=false;
    g('agTheme2').value='contest'; sheetTheme='contest'; applyTheme();
    g('agBuf').value=0; g('agBufE').value=0; g('agBufO').value=0;
  }
  function useTemplate(t){
    blocks=agClone(t.blocks);
    const i=t.inputs||{};
    if(i.start)g('agStart').value=i.start;
    if(i.buf!=null)g('agBuf').value=i.buf;
    if(i.bufE!=null)g('agBufE').value=i.bufE;
    if(i.bufO!=null)g('agBufO').value=i.bufO;
  }
  function loadMeeting(){
    const m=state.meetings.find(x=>x.id===mid);
    const saved=state.agendas&&state.agendas[mid];
    blocks=agDefaultBlocks(); agChecks={};
    g('agPrac').checked=false;
    if(saved){ applyAgState(saved); }
    else{
      const tpl=agTemplate(); if(tpl)useTemplate(tpl);
      if(m&&showcaseOf(m))useShowcaseLayout(m);
      if(m&&contestRolesOn(m))useContestLayout(m);   /* a contest meeting's new sheet starts as a contest sheet */
      if(m)g('agDate').value=m.date;
      const no=nextNo(m); g('agNo').value=no; g('agChipNo').innerText=chipNo(no);
      applyBookings();
    }
    ensureEduBlock();   /* a 🎓-flagged meeting carries its block even on a saved sheet */
    /* the MEETING decides the format: a saved sheet remembers the Table Topics
       and running-order ticks from when it was saved, and with those ticks now
       off the toolbar a stale copy would silently keep the old format */
    if(m){ g('agTT').checked=ttOn(m); g('agSwap').checked=speechFirstOn(m); }
    /* saved sheets from before the edu slot existed: give their talk row the
       fill key so a booked session speaker lands on it (hand-typed names stay
       until the slot is actually booked) */
    for(const b of blocks)if(b.k==='s_edu')for(const r of b.rows){
      if(r.k==='r_eduTalk')r.fill='edu';
      if(r.k==='r_eduQa')r.fill='eduQa';
    }
    /* sheets (and the standard layout) saved before the Table Topics report
       row carried the TMOD: give it the fill key and the booked name now */
    const tmodName=m&&roleMap(m).tmod;
    for(const b of blocks)if(b.k==='s_tt')for(const r of b.rows)
      if(r.k==='r_timer'&&!r.fill){ r.fill='tmod'; if(tmodName)r.who=tmodName; }
    applyAgAssets();
    if(agAssets===null)loadAgAssets();
    showTT=g('agTT').checked; showSpeech=g('agSp').checked;
    swapOrder=g('agSwap').checked; juniorFirstOn=g('agJr').checked;
    /* the shell is fresh so the checkbox is the truth: a previous meeting may
       have left agUrdu set, and the defaults were built in that language */
    healKitLights(); healRetiredWording(); healEduTmod();
    /* applied after applyAgState so a stale copy saved into an old agenda's
       text list cannot overwrite the club's current header */
    applyHeader();
    agUrdu=g('agUr').checked; applyLanguage();
    sheetTheme=g('agTheme2').value; applyTheme();
    placeIntroRow(); placeTTEvalRow(); placeSpeakathonTmodRow();
    g('agChipSpk').style.display=(!showTT&&showSpeech)?'inline-block':'none';
    placePlanner(m);
    placeSupRoles(m);
    applyJoint(false);   /* banner / hidden panels follow the saved tick */
    agRender(); updateDates();
    agBase=agClone(collectAgState());   /* what this screen loaded — see saveAgNow */
    /* agRender queues a save; merely OPENING a saved sheet must not write it
       back (that is how a stale screen kept re-saving 4:30). A brand-new
       meeting's sheet still saves, so it exists for the other admins. */
    if(saved){ clearTimeout(saveTimer); saveTimer=null; }
  }
  function mount(main){
    /* a remount (any app redraw while on this tab) must not drop an edit
       still waiting out its 500 ms — save it from the old sheet first */
    if(saveTimer&&g('agBody'))saveAgNow();
    container=main;
    if(!mid||!state.meetings.some(m=>m.id===mid&&!m.cancelled)){
      const up=upcomingMeetings(); mid=up.length?up[0].id:(state.meetings[0]&&state.meetings[0].id);
    }
    main.innerHTML=shell();
    if(!mid){ g('agBody').innerHTML='<tr><td colspan="6">No meetings yet.</td></tr>'; return; }
    g('agMeeting').addEventListener('change',e=>{
      /* only a pending edit is saved on the way out — switching meetings used
         to save the whole sheet unasked, and from a stale screen that wrote
         an old copy back over everyone else's changes */
      if(saveTimer)saveAgNow();
      mid=e.target.value; mount(container);
    });
    g('agFill').addEventListener('click',()=>{ applyBookings(); agRender(); updateDates(); toast('Role players refreshed from bookings'); });
    g('agPrint').addEventListener('click',()=>window.print());
    /* every toolbar edit SAVES — the start time, date, meeting number and
       buffers used to update the sheet but never persist, so a remount
       quietly wound them back (the club watched 3:30 turn back into 4:30) */
    g('agDate').addEventListener('input',()=>{ updateDates(); queueAgSave(); });
    g('agStart').addEventListener('input',()=>{ updateTimes(); queueAgSave(); });
    g('agBuf').addEventListener('input',()=>{ updateTimes(); queueAgSave(); });
    g('agBufE').addEventListener('input',()=>{ updateTimes(); queueAgSave(); });
    g('agBufO').addEventListener('input',()=>{ updateTimes(); queueAgSave(); });
    g('agNo').addEventListener('input',()=>{ g('agChipNo').innerText=chipNo(g('agNo').value); queueAgSave(); });
    function updateToggles(){
      showTT=g('agTT').checked; showSpeech=g('agSp').checked;
      swapOrder=g('agSwap').checked; juniorFirstOn=g('agJr').checked;
      placeIntroRow(); placeTTEvalRow(); placeSpeakathonTmodRow();
      g('agChipSpk').style.display=(!showTT&&showSpeech)?'inline-block':'none';
      agRender(); queueAgSave();
    }
    g('agTT').addEventListener('change',updateToggles);
    g('agSp').addEventListener('change',updateToggles);
    g('agSwap').addEventListener('change',()=>{ updateToggles(); setMeetingOrder(mid,g('agSwap').checked,true); });
    /* re-order needs the names refetched from the bookings, not just a redraw */
    g('agJr').addEventListener('change',()=>{ juniorFirstOn=g('agJr').checked; applyBookings(); agRender(); });
    g('agTheme2').addEventListener('change',()=>{
      const prevTheme=sheetTheme;
      /* 🎯 Contest practice is a template: choosing it builds the layout ONCE
         (a later "Fill from bookings" or a changed minute keeps it); leaving it
         puts the standard layout back, after a confirm */
      if(g('agTheme2').value==='practice'&&!g('agPrac').checked){
        if(!applyPracticeLayout()){ g('agTheme2').value=prevTheme||''; return; }
      }else if(g('agTheme2').value==='contest'){
        if(prevTheme!=='contest'&&!applyContestLayout()){ g('agTheme2').value=prevTheme||''; return; }
      }else if(g('agTheme2').value==='showcase'){
        if(prevTheme!=='showcase'&&!applyShowcaseLayout()){ g('agTheme2').value=prevTheme||''; return; }
      }else if(g('agTheme2').value!=='practice'&&(g('agPrac').checked||prevTheme==='contest'||prevTheme==='showcase')){
        if(!confirm('Leave this layout?\n\nThe agenda goes back to the standard layout: its lines and timings replace the ones on this sheet. Names refill from the bookings.')){ g('agTheme2').value=prevTheme; return; }
        const t=agTemplate();
        if(t)useTemplate(t); else{ blocks=agDefaultBlocks(); g('agBuf').value=1; g('agBufE').value=1; g('agBufO').value=0; }
        g('agPrac').checked=false;
        ensureEduBlock(); applyBookings();
        placeIntroRow(); placeTTEvalRow(); placeSpeakathonTmodRow();
        agUrdu=g('agUr').checked; applyLanguage(); agRender(); updateDates();
        toast('Standard layout restored');
      }
      sheetTheme=g('agTheme2').value; applyTheme();
      /* 🤝 Joint Meeting is a template: picking it (or leaving it) switches
         the whole joint layout through the saved agJoint state */
      const nowJoint=sheetTheme==='joint';
      if(g('agJoint').checked!==nowJoint){ g('agJoint').checked=nowJoint; applyJoint(true); agRender(); }
      queueAgSave();
      /* one control for the occasion: choosing the 🇵🇰 theme offers the
         layout items too (anthem, Milli Naghma, quiz) — the separate
         toolbar button is retired */
      if(sheetTheme==='pk'&&confirm('Also add the Independence Day items — National Anthem, Milli Naghma and the Quiz?'))addPkKit();
    });
    g('agPkKit').addEventListener('click',addPkKit);
    g('agTplSave').addEventListener('click',()=>{
      if(!confirm('Make this sheet the standard layout?\n\nEvery NEW meeting\'s agenda will start with these timings, this line order and this start time. Names still fill from the bookings. Agendas already made are not changed.'))return;
      state.settings.agendaTemplate=templateFromSheet(); S.settings=state.settings;
      saveSettingsFields(['agendaTemplate'],null,ok=>{ if(ok)toast('Standard layout saved ✓ — new agendas will start from it'); });
    });
    g('agTplUse').addEventListener('click',()=>{
      const t=agTemplate();
      if(!t){ toast('No standard layout yet — set up a sheet and press ⭐ Save as standard layout'); return; }
      if(!confirm('Replace this meeting\'s layout with the standard one?\n\nTimings and line order on this sheet will change. Names are refilled from the bookings.'))return;
      useTemplate(t); g('agPrac').checked=false;
      if(['practice','contest','showcase'].includes(g('agTheme2').value)){ g('agTheme2').value=''; sheetTheme=''; applyTheme(); }
      ensureEduBlock(); applyBookings();
      placeIntroRow(); placeTTEvalRow(); placeSpeakathonTmodRow();
      agUrdu=g('agUr').checked; applyLanguage();
      agRender(); updateDates();
      toast('Standard layout applied');
    });
    /* 🎯 Contest practice (Dec 2026, owner's format): one meeting host (the
       TMOD booking), 5 prepared speeches, a break in which evaluators finish
       their ballots, 5 pre-selected Table Topics speakers, then ballot-based
       evaluations of 3 min each (TT evaluator included). No tag roles, no
       awards. Built on the standard block ids, so speakers/evaluators fill
       from the bookings and the speeches-first order puts the speeches before
       the break. Sets the meeting to 5 speakers, Table Topics on and
       speeches first — quietly, so the sheet is not remounted. */
    function practiceBlocks(){
      const P=agT('p_blank','TBD');
      const spk=()=>({kind:'speaker',fill:'spk',who:P,preset:'std',dur:7});
      const ev=()=>({kind:'evaluator',fill:'eval',who:P,dur:3});
      return [
        {type:'session',id:'opening',k:'s_pr_open',title:'Opening',rows:[
          {k:'r_call',act:agT('r_call','Call to Order by SAA'),fill:'saa',who:P,dur:2},
          {k:'r_pr_po',act:'Presidential Address',fill:'po',who:P,dur:3},
          {k:'r_pr_welcome',act:'Host: Welcome &amp; Purpose of the Practice <span class="role-note">(timing signals explained)</span>',fill:'tmod',who:P,dur:5}]},
        {type:'session',id:'tt',k:'s_pr_tt',title:'Table Topics Practice',rows:[
          {k:'r_pr_ttHost',act:'Host opens Table Topics',fill:'tmod',who:P,dur:1},
          {k:'r_pr_tt',act:'Table Topics <span class="role-note">(5 selected speakers: 1 – 2 min each)</span>',who:'Selected Speakers',dur:14,autoMode:'manual',lights:['1','1.5','2']}]},
        {type:'break',dur:20,label:'☕ Break — evaluators complete their ballots'},
        {type:'session',id:'speech',k:'s_pr_speech',title:'Prepared Speech Practice <span class="role-note">(Humorous &amp; International)</span>',rows:[spk(),spk(),spk(),spk(),spk()]},
        {type:'session',id:'eval',k:'s_pr_eval',title:'Ballot-based Evaluations <span class="role-note">(with scores)</span>',rows:[
          {k:'r_pr_evHost',act:'Host opens the Evaluation Session',fill:'tmod',who:P,dur:1},
          {kind:'tteval',k:'r_tteval',fill:'tte',act:agT('r_tteval','Table Topics Evaluator'),who:P,dur:3},ev(),ev(),ev(),ev(),ev()]},
        {type:'session',id:'awards',k:'s_pr_close',title:'Closing',rows:[
          {k:'r_pr_wrap',act:'Wrap-up &amp; Contest Reminders',fill:'tmod',who:P,dur:5},
          {k:'r_photo',act:agT('r_photo','Group Picture 📸'),who:agT('p_everyone','Everyone'),dur:1,autoMode:'manual',lights:['','','']}]}
      ];
    }
    function applyPracticeLayout(){
      if(!confirm('Use the contest practice layout for this meeting?\n\nThe agenda becomes: SAA, Presidential Address, host opening, 5 prepared speeches, 20-min break, host + Table Topics practice, host + ballot-based evaluations (3 min each), group photo. No tag roles except one Timer: the other supporting roles and the Word of the Day are hidden.\n\nThis meeting is also set to 5 speakers, speeches first and Table Topics on. Names fill from the bookings: SAA, Presiding Officer, the host as TMOD, the Timer, the 5 speakers and evaluators, and the Table Topics Evaluator.'))return false;
      const m=state.meetings.find(x=>x.id===mid);
      if(m){
        const cfg={...(m.config||{}),speakers:5,speechFirst:true};
        if(cfg.tt===false)delete cfg.tt;
        m.config=cfg;
        const row=S.meetings.find(x=>x.id===mid); if(row)row.config=cfg;
        sync(api.updateMeeting(mid,{config:cfg}));
        rebuild();
      }
      blocks=practiceBlocks(); g('agPrac').checked=true;
      g('agTheme2').value='practice'; sheetTheme='practice'; applyTheme();
      g('agBuf').value=1; g('agBufE').value=1; g('agBufO').value=0;
      ensureEduBlock(); applyBookings();
      placeIntroRow(); placeTTEvalRow(); placeSpeakathonTmodRow();
      agUrdu=g('agUr').checked; applyLanguage();
      agRender(); updateDates(); queueAgSave();
      toast('Contest practice layout applied');
      return true;
    }
    function applyShowcaseLayout(){
      const m=state.meetings.find(x=>x.id===mid), s=showcaseOf(m);
      if(!s){ toast('Make this a showcase meeting first: Roles & Meetings → 🎭 Make showcase meeting'); return false; }
      if(!confirm(`Use the showcase layout for this meeting?\n\nIt replaces the lines and timings on this sheet with an opening, ${s.speeches} speeches with ${s.evals} evaluations each, and a closing. Names fill from the app.`))return false;
      useShowcaseLayout(m);
      if(/Contests?\s*$/.test(g('agTheme').innerText))g('agTheme').innerText=m.theme||'Showcase Meeting';
      applyBookings();
      agUrdu=g('agUr').checked; applyLanguage();
      agRender(); updateDates(); queueAgSave();
      toast('Showcase layout applied');
      return true;
    }
    function applyContestLayout(){
      const m=state.meetings.find(x=>x.id===mid);
      if(!m||!contestOf(m)){ toast('Make this a contest meeting first: Roles & Meetings → 🏆 Make contest meeting'); return false; }
      if(!confirm(`Use the contest layout for this meeting?\n\nIt replaces the lines and timings on this sheet with an opening, one session for each contest (${contestOf(m).names.join(', ')}) and the results. Names and the number of contestants fill from the app.`))return false;
      useContestLayout(m); applyBookings();
      agUrdu=g('agUr').checked; applyLanguage();
      agRender(); updateDates(); queueAgSave();
      toast('Contest layout applied');
      return true;
    }
    g('agUr').addEventListener('change',()=>{ agUrdu=g('agUr').checked; applyLanguage(); agRender(); queueAgSave(); });
    g('agJoint').addEventListener('change',()=>{ applyJoint(true); agRender(); queueAgSave(); });
    g('agAdd').addEventListener('click',()=>{
      const rows=speechBlock().rows;
      rows.splice(rows.length-1,0,{kind:'speaker',fill:'spk',who:'TBD',preset:'std',dur:7});
      syncEvaluators(); agRender();
    });
    g('agJoke').addEventListener('click',()=>{
      /* a plain line, not a session of its own — a one-minute joke does not
         warrant a banner, and rows can now cross session boundaries anyway */
      const host=blocks.find(b=>b.id==='opening')||blocks.find(b=>b.rows);
      if(!host)return;
      /* fill from the booking straight away — the row is added after
         applyBookings has run, so it would otherwise sit blank until the next
         "Fill from bookings" */
      const mt=state.meetings.find(x=>x.id===mid);
      const who=(mt?roleMap(mt).jm:null)||agT('p_blank','TBD');
      host.rows.push({k:'r_joke',act:agT('r_joke','Joke Master'),fill:'jm',who,dur:1});
      agRender();
      toast('Added to the Opening — move it anywhere with ↑ ↓');
    });
    g('agAddSession').addEventListener('click',()=>{
      const idx=blocks.findIndex(b=>b.id==='eval');
      blocks.splice(idx<0?blocks.length:idx,0,{type:'session',title:'New Session',removable:true,rows:[
        {act:'New item',who:agT('p_blank','TBD'),dur:5}
      ]});
      agRender();
    });
    g('agEdu').addEventListener('click',()=>{
      insertEduBlock();
      /* the toolbar button now also flips the meeting's own flag (quietly —
         a full render here would remount the sheet and undo this insert), so
         the block regenerates on every future load and refill */
      setMeetingEdu(mid,true,true);
      agRender();
    });
    g('agHideBar').addEventListener('click',()=>{ g('agExcomSec').classList.add('nobar'); queueAgSave(); });
    g('agHideSec').addEventListener('click',()=>{ g('agExcomSec').classList.add('nosec'); queueAgSave(); });
    g('agExcomRestore').addEventListener('click',()=>{ g('agExcomSec').classList.remove('nobar','nosec'); queueAgSave(); });
    document.querySelectorAll('#agWrap img.agswap').forEach(img=>{
      img.title='Click to replace this image'; img.style.cursor='pointer';
      img.addEventListener('click',()=>{
        const inp=document.createElement('input'); inp.type='file'; inp.accept='image/*';
        inp.onchange=e=>{
          const f=e.target.files[0]; if(!f)return;
          const r=new FileReader();
          r.onload=async()=>{
            const key=img.dataset.asset;
            const url=await shrinkImage(r.result,key==='excom');
            img.src=url;
            toast('Saving the image…');
            if(agAssetsTable){
              agAssets={...(agAssets||{}),[key]:url};
              api.saveAsset(key,url).then(()=>toast('Image saved for all admins ✓'))
                .catch(e=>toast('Image NOT saved: '+(e.message||e)));
              return;
            }
            /* the images table is not set up yet — the old place */
            state.settings.agendaAssets={...(state.settings.agendaAssets||{}),[key]:url};
            S.settings=state.settings;
            saveSettingsFields(['agendaAssets'],{agendaAssets:[key]},
              ok=>{ if(ok)toast('Image saved for all admins ✓'); });
          };
          r.readAsDataURL(f);
        };
        inp.click();
      });
    });
    const wrap=document.getElementById('agWrap');
    /* the club header is club-wide, so edits go to settings rather than being
       buried in this one agenda's saved text */
    const club=g('agSheet').querySelector('.masthead h1');
    const sub=g('agSheet').querySelector('.masthead .sub');
    let hdrTimer=null;
    const saveHdr=()=>{
      clearTimeout(hdrTimer);
      hdrTimer=setTimeout(()=>{
        setAgHeader('club',club?club.innerHTML:'');
        setAgHeader('sub',sub?sub.innerHTML:'');
      },600);
    };
    if(club)club.addEventListener('input',saveHdr);
    if(sub)sub.addEventListener('input',saveHdr);
    wrap.addEventListener('input',queueAgSave);
    wrap.addEventListener('change',queueAgSave);
    loadMeeting();
  }
  /* another device saved a sheet (realtime) or a reload brought new ones */
  function remoteChanged(meetingId){
    if(meetingId&&meetingId!==mid)return;
    refreshFromSaved();
  }
  return {mount,remoteChanged};
})();

/* ============================================================
   SESSION FLOW
   ============================================================ */
function show(id){
  for(const x of ['authWrap','pendingWrap','appWrap','resetWrap'])
    document.getElementById(x).style.display=(x===id)?'':'none';
}
/* Delta updates: a realtime event already carries the changed row, so apply
   just that row instead of re-downloading the whole database. This is what
   makes voting night cheap — 25 phones each receive ~1 KB per vote instead of
   each pulling every table. Anything unrecognised falls back to a full reload,
   and a reconnect (missed events) forces one. */
const DELTA_KEYS={
  votes:{col:'votes',pk:r=>r.poll_id+'|'+r.voter},
  polls:{col:'polls',pk:r=>r.id},
  assignments:{col:'assignments',pk:r=>r.meeting_id+'|'+r.slot_key},
  meetings:{col:'meetings',pk:r=>r.id},
  announcements:{col:'announcements',pk:r=>r.id},
  birthday_changes:{col:'birthdayChanges',pk:r=>r.id},
};
function applyDelta(table,p){
  /* settings is one whole-blob row: take the server's copy unless this device
     is mid-edit on the Settings tab (settingsDirty) — a live update must not
     wipe the field the admin is typing in. agendas is a map by meeting. */
  if(table==='settings'){
    const d=p&&p.new&&p.new.data;
    if(d&&d.roles&&!settingsDirty)S.settings=d;
    return true;
  }
  if(table==='agendas'){
    if(p&&p.eventType==='DELETE'){ if(p.old&&p.old.meeting_id)delete S.agendas[p.old.meeting_id]; return true; }
    /* a big sheet can exceed the realtime payload cap and arrive stripped —
       never store a missing body over a good sheet; fetch the truth instead */
    if(p&&p.new&&p.new.meeting_id&&p.new.data&&typeof p.new.data==='object'){
      S.agendas[p.new.meeting_id]=p.new.data; return true;
    }
    return false;
  }
  const d=DELTA_KEYS[table]; if(!d||!S[d.col])return false;
  const type=p&&p.eventType;
  const nrow=p&&p.new&&Object.keys(p.new).length?p.new:null;
  const orow=p&&p.old&&Object.keys(p.old).length?p.old:null;
  if(type==='DELETE'){
    if(!orow)return false;
    S[d.col]=S[d.col].filter(r=>d.pk(r)!==d.pk(orow));
    return true;
  }
  if((type==='INSERT'||type==='UPDATE')&&nrow){
    const arr=S[d.col], i=arr.findIndex(r=>d.pk(r)===d.pk(nrow));
    if(i>=0)arr[i]={...arr[i],...nrow}; else arr.push(nrow);
    return true;
  }
  return false;
}
/* Reload is SINGLE-FLIGHT: a second caller while one is running waits for the
   same load instead of starting its own. This is both the stale-data guard
   (two loads can never race, so an old response can never land on top of a
   newer one) and a crash fix: entry runs route() twice — boot plus the auth
   library's signed-in event — and when a drop-the-superseded-reload guard let
   the first caller continue WITHOUT state ever being built, enterApp read
   state.settings off null and members got a blank screen at open. */
/* A vote changes nothing in the derived state, so on the Vote Counter screen
   an incoming vote only needs its two number cells patched — no rebuild, no
   full redraw, no lost focus while 25 phones vote at once. Returns false when
   the card is not on screen, and the caller falls back to the normal redraw. */
function tallyPatch(pollId){
  const p=S.polls.find(x=>x.id===pollId); if(!p)return false;
  const app=appVotes(p),total=pollTally(p);
  const sel=v=>window.CSS&&CSS.escape?CSS.escape(v):v.replace(/["\\]/g,'\\$&');
  let hit=false;
  for(const c of (p.candidates||[])){
    const a=document.querySelector(`[data-app="${sel(pollId+':'+c.key)}"]`);
    const t=document.querySelector(`[data-total="${sel(pollId+':'+c.key)}"]`);
    if(a){ a.textContent=app[c.key]; hit=true; }
    if(t){ t.textContent=total[c.key]; hit=true; }
  }
  return hit;
}
let reloadInflight=null, reloadTimer=null, reloadFails=0;
function reload(){
  if(reloadInflight)return reloadInflight;
  reloadInflight=doReload().then(ok=>{ if(ok)reloadFails=0; else reloadSoon(); return ok; },e=>{ reloadFails++; reloadSoon(); throw e; })
    .finally(()=>{ reloadInflight=null; });
  return reloadInflight;
}
/* a load that failed, or was held back by unsaved taps, tries again by itself */
function reloadSoon(){
  clearTimeout(reloadTimer);
  reloadTimer=setTimeout(async()=>{
    if(!me)return;
    if(document.hidden||!navigator.onLine){ reloadSoon(); return; }
    try{ if(await reload()){ renderLive(); await officerJobs(); renderLive(); } }catch(e){}
  },Math.min(30000,5000*2**Math.min(3,reloadFails)));
}
/* Every save is counted (guardApi). A download that began before a save, or
   while one was still going, is OLDER than what is on the screen, so it is
   thrown away and fetched again instead of undoing what someone just did. */
let writesOpen=0, writeSeq=0;
const writeMark=()=>writeSeq+'|'+settingsWriteGen;
async function writesSettled(ms){
  const end=Date.now()+ms;
  while(writesOpen||settingsSaving){ if(Date.now()>end)return false; await new Promise(r=>setTimeout(r,60)); }
  return true;
}
const WRITE_CALLS=['addBackup','delBackup','addSignup','delSignup','addSuggestion','updSuggestion','delSuggestion','markBcSeen',
  'addAnnouncement','delAnnouncement','createPoll','updatePoll','deletePoll','castVote','delVote','saveSettings','insertMeeting',
  'updateMeeting','book','adminAssign','unbook','setAsg','insertProfile','reassignData','updateProfile','deleteProfile',
  'addAward','delAward','addGoal','updGoal','delGoal','saveDcp','saveAgenda','saveAsset','pathStart','pathStop','pathAdd','pathDel'];
const OTHER_CALLS=['session','refresh','signUp','resetPassword','updatePassword','signIn','signOut','myProfile','loadSettings',
  'loadCore','loadRest','loadVoting','loadActivity','loadAssets','loadAgenda','savePushSub','deletePushSub'];
let libIsReady,signedInNow;
const libReady=new Promise(r=>{ libIsReady=r; }), signedIn=new Promise(r=>{ signedInNow=r; });
/* the screen can be up before the login is: a save made then waits its turn */
function guardApi(a){
  { const fn=a.pathLoad; a.pathLoad=async(...x)=>{ await signedIn; return fn.apply(a,x); }; }   /* an empty answer means "no path", so ask only when signed in */
  for(const n of OTHER_CALLS){ const fn=a[n]; if(typeof fn==='function')a[n]=async(...x)=>{ await libReady; return fn.apply(a,x); }; }
  for(const n of WRITE_CALLS){
    const fn=a[n]; if(typeof fn!=='function')continue;
    a[n]=async(...x)=>{
      const who=me&&me.profileId;
      writesOpen++; writeSeq++;
      try{
        await signedIn;
        if(who&&me&&me.profileId!==who)throw new Error('Someone else has signed in on this device.');
        return await fn.apply(a,x);
      }finally{ writesOpen--; writeSeq++; snapshotSoon(); }
    };
  }
  return a;
}
let coreFresh=false;   /* the club's data has arrived from the server this session */
async function doReload(){
  /* both halves fetch in parallel; the light half is applied — and painted —
     the moment it lands, without waiting for the agendas behind it */
  const lite=!isAdmin;
  for(let i=0;i<4;i++){
    if(!await writesSettled(20000))break;
    const mark=writeMark();
    const restP=api.loadRest(lite,me&&me.profileId); restP.catch(()=>{});
    const core=await api.loadCore(lite);
    if(mark!==writeMark())continue;
    S.profiles=core.profiles; S.meetings=core.meetings; S.assignments=core.assignments;
    S.polls=core.polls||[]; S.votes=core.votes||[]; S.announcements=core.announcements||[];
    S._hadSettings=!!(core.settingsRows[0]&&core.settingsRows[0].data&&core.settingsRows[0].data.roles);
    S.settings=S._hadSettings?core.settingsRows[0].data:defaultSettings();
    coreFresh=true;
    overlayPendingVotes();
    rebuild();
    if(entered||painted)renderLive();
    const rest=await restP;
    if(mark!==writeMark())continue;
    S.awards=rest.awards; S.goals=rest.goals;
    S.birthdayChanges=rest.birthdayChanges||[]; S.suggestions=rest.suggestions||[];
    S.backupsOn=Array.isArray(rest.backups); S.backups=rest.backups||[];
    S.signupsOn=Array.isArray(rest.signups); S.signups=rest.signups||[];
    S.dcp={}; for(const r of rest.dcpRows)S.dcp[r.year]=r.data;
    S.agendas={}; for(const r of rest.agendaRows)S.agendas[r.meeting_id]=r.data;
    const firstAgendas=!agendasLoaded;
    agendasLoaded=true;
    rebuild();
    if(firstAgendas&&entered&&tab==='agenda')render();   /* replace the loading note with the real sheet */
    else if(entered&&tab==='agenda')AgendaApp.remoteChanged();   /* a sheet left open must not stay stale */
    snapReady=true; saveSnapshot();
    return true;
  }
  authLog('reload-held',{open:writesOpen});
  return false;
}
/* the agenda tab may not mount, and must never SAVE, before the saved sheets
   have arrived at least once this session */
let agendasLoaded=false;
let agImgP=null;
function loadAgImages(){
  if(window.AG_BADGE)return Promise.resolve();
  if(agImgP)return agImgP;
  /* same folder and same ?v= as app.js, so the demo (../) and caching both work */
  const app=document.querySelector('script[src*="app.js"]');
  const v=app&&(/[?&]v=(\d+)/.exec(app.src)||[])[1];
  const base=app?app.src.replace(/app\.js.*$/,''):'';
  agImgP=new Promise(res=>{
    const s=document.createElement('script');
    s.src=base+'assets.js'+(v?'?v='+v:'');
    s.onload=res;
    /* offline: render the sheet anyway, without the built-in pictures */
    s.onerror=()=>{ agImgP=null; window.AG_BADGE=window.AG_BADGE||' '; window.AG_EXCOM=window.AG_EXCOM||' '; res(); };
    document.head.appendChild(s);
  });
  return agImgP;
}
/* ---- instant open: the last good load, kept on the device ----
   Painting it makes the app appear in well under a second; the real load then
   replaces it quietly. The snapshot is per-member (votes and admin-only rows
   differ by who is signed in), skips DEMO mode (the sandbox shares this
   origin's storage with the live app), and leaves out the agenda images,
   which would blow the storage quota. */
const SNAP_KEY='tmSnap.v1';
const snapAllowed=()=>!DEMO||localStorage.getItem('demoSnap')==='1';
let snapReady=false, snapTimer=null;   /* ready = S holds a whole copy, not half of one */
/* saved after every change too, so the next opening already shows it */
function snapshotSoon(){ clearTimeout(snapTimer); snapTimer=setTimeout(saveSnapshot,400); }
document.addEventListener('visibilitychange',()=>{ if(document.hidden)saveSnapshot(); });
window.addEventListener('pagehide',()=>saveSnapshot());
function saveSnapshot(){
  if(!snapReady||!snapAllowed()||!me)return;
  try{
    const s={...S.settings}; delete s.agendaAssets;
    localStorage.setItem(SNAP_KEY,JSON.stringify({profileId:me.profileId,t:Date.now(),
      d:{profiles:S.profiles,meetings:S.meetings,assignments:S.assignments,polls:S.polls,votes:S.votes,
         announcements:S.announcements,awards:S.awards,goals:S.goals,settings:s,dcp:S.dcp,
         signups:S.signups,signupsOn:S.signupsOn,backups:S.backups,backupsOn:S.backupsOn,suggestions:S.suggestions}}));
  }catch(e){ try{localStorage.removeItem(SNAP_KEY);}catch(e2){} }
}
function paintSnapshot(profileId){
  if(!snapAllowed())return false;
  try{
    const snap=JSON.parse(localStorage.getItem(SNAP_KEY)||'null');
    if(!snap||snap.profileId!==profileId)return false;
    if(Date.now()-snap.t>30*864e5)return false;
    const d=snap.d; if(!d||!d.settings||!d.settings.roles)return false;
    Object.assign(S,{profiles:d.profiles||[],meetings:d.meetings||[],assignments:d.assignments||[],
      polls:d.polls||[],votes:d.votes||[],announcements:d.announcements||[],
      awards:d.awards||[],goals:d.goals||[],settings:d.settings,dcp:d.dcp||{},
      signups:d.signups||[],signupsOn:!!d.signupsOn,backups:d.backups||[],backupsOn:!!d.backupsOn,suggestions:d.suggestions||[]});
    restorePendingVotes(); rebuild(); snapReady=true;
    return true;
  }catch(e){ return false; }
}
let entered=false;
let painted=false;   /* the saved copy is on screen */
function storedUserId(){
  if(DEMO)return null;
  try{
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i);
      if(/^sb-.*-auth-token$/.test(k)){ const o=JSON.parse(localStorage.getItem(k)); if(o&&o.refresh_token&&o.user)return o.user.id; }
    }
  }catch(e){}
  return null;
}
function openSavedTab(){
  const saved=localStorage.getItem('lastTab');
  tab=tabsFor().some(([id])=>id===saved)?saved:(actingAdmin()?'schedule':'book');
}
/* Instant open: before anything is asked of the internet, show this device's
   saved copy, but only to the person whose login is still stored here. The
   normal start-up then checks the login and brings fresh data in behind it. */
function earlyPaint(){
  if(recoveryMode||!snapAllowed())return;
  try{
    const uid=storedUserId(); if(!uid)return;
    const snap=JSON.parse(localStorage.getItem(SNAP_KEY)||'null');
    const p=snap&&snap.d&&(snap.d.profiles||[]).find(x=>x.id===snap.profileId);
    if(!p||p.auth_id!==uid||!p.approved||!p.active)return;
    me={profileId:p.id,name:p.name};
    isAdmin=p.role==='admin'||p.role==='officer'; realFull=p.role==='admin';
    if(!paintSnapshot(p.id)){ me=null; return; }
    applySavedView(); pathBoot(); openSavedTab();
    render(); show('appWrap'); painted=true;
  }catch(e){ console.error(e); me=null; painted=false; show(''); }
}
/* the saved copy is showing but the login could not be checked yet */
let routeTries=0;
function routeLater(){
  if(!routeTries)toast('Slow connection — showing your saved copy. It will update by itself.');
  setTimeout(()=>{ if(!entered)route(); },Math.min(30000,3000*2**Math.min(4,routeTries++)));
}
let officerJobsDone=false;
async function officerJobs(){
  /* never from a saved copy: these write bookings and meetings */
  if(!isAdmin||!coreFresh||officerJobsDone)return;
  officerJobsDone=true;
  /* first-ever run only: an EMPTY answer can also be a read the server
     filtered out, and writing the defaults then would wipe the club's
     roles, header and banner — so confirm the row is really missing */
  if(!S._hadSettings)sync(api.loadSettings().then(row=>{
    if(!(row&&row.data))return api.saveSettings(S.settings);
  }));
  await ensureMeetings();
  autoFillStanding();
}
/* votes are readable only by admins and the meeting's Vote Counter (secret
   ballot) — only their screens listen for them; see api.subscribe */
let liveOpts={};
function wantVotesLive(){ return !!(me&&(isAdmin||vcMeetings().length)); }
async function enterApp(profile){
  me={profileId:profile.id,name:profile.name};
  isAdmin=profile.role==='admin'||profile.role==='officer';
  realFull=profile.role==='admin'; applySavedView(); pathBoot();
  signedInNow();
  /* no early paint (first sign-in here): paint the device's copy now */
  if(!entered&&!painted&&paintSnapshot(profile.id)){
    applySavedView(); openSavedTab();
    show('appWrap'); render(); painted=true;
  }
  try{ await reload(); }
  catch(e){
    /* painted from the snapshot, the app is usable — say so instead of dying */
    if(!painted)throw e;
    authLog('entry-reload-failed',{err:String(e&&e.message||e)});
    toast('Could not refresh — showing the last saved data. Reconnecting…');
  }
  await officerJobs();
  applySavedView();
  if(!entered&&!painted){ restorePendingVotes(); openSavedTab(); }
  if(painted||entered){ show('appWrap'); renderLive(); } else { show('appWrap'); render(); }
  flushVotes();
  /* opening DIRECTLY onto these tabs must fetch fresh settings the same way
     clicking onto them does — a stale roles list edited here is how the
     Camera Master role kept getting erased */
  if(tab==='settings'||tab==='agenda')refreshSettings();
  if(!entered){
    entered=true;
    /* One realtime event used to mean one FULL loadAll on every connected
       phone — on a voting night each cast vote made the whole room re-download
       the whole database, and the app choked on its own traffic. Now a
       recognised event applies just its own row (applyDelta) and redraws,
       debounced — the full reload survives as the fallback for anything
       unrecognised, as the catch-up after a reconnect (events were missed),
       and as a slow safety net for the tables with no realtime (settings,
       agendas). Reload bursts are still coalesced: a short debounce folds
       them into one, and only one runs at a time. */
    let rlTimer=null,rlRunning=false,rlAgain=false;
    const scheduleReload=(delay)=>{
      clearTimeout(rlTimer);
      rlTimer=setTimeout(async()=>{
        if(rlRunning){ rlAgain=true; return; }
        rlRunning=true;
        try{ await reload(); if(['book','schedule','voting'].includes(tab))renderLive(); }
        catch(e){ authLog('reload-failed',{err:String(e&&e.message||e)}); }
        finally{ rlRunning=false; if(rlAgain){ rlAgain=false; scheduleReload(); } }
      },delay||400);
    };
    let dtTimer=null;
    const renderSoon=()=>{   /* fold a burst of deltas into one redraw */
      clearTimeout(dtTimer);
      dtTimer=setTimeout(()=>{
        overlayPendingVotes(); rebuild();
        if(['book','schedule','voting'].includes(tab))renderLive();
        /* booked as Vote Counter after opening the app: start receiving votes */
        if(!liveOpts.votes&&wantVotesLive())startLive();
      },250);
    };
    const onLive=(table,p)=>{
        if(!applyDelta(table,p)){ scheduleReload(); return; }
        if(table==='agendas'){
          if(tab==='agenda')AgendaApp.remoteChanged(p&&p.new&&p.new.meeting_id);
          return;
        }
        if(table==='votes'){
          const pid=(p.new&&p.new.poll_id)||(p.old&&p.old.poll_id);
          if(pid&&tallyPatch(pid))return;   /* numbers patched in place */
        }
        renderSoon();
      };
    const onLiveStatus=why=>{
      authLog('realtime:'+why);
      if(why!=='rejoined')return;
      /* officers catch up at once; a member's phone fetches the ballot now
         and the rest 15-45 s later, at a random moment, so a room of phones
         waking together does not all download everything together */
      if(isAdmin)scheduleReload();
      else{ quickVoteRefresh(); scheduleReload(15000+Math.random()*30000); }
    };
    /* back from the lock screen: fetch the ballot straight away rather than
       waiting for the live connection to notice it was asleep */
    let hiddenAt=0;
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){ hiddenAt=Date.now(); return; }
      if(hiddenAt&&Date.now()-hiddenAt>15000)quickVoteRefresh();
    });
    const startLive=()=>{
      liveOpts={votes:wantVotesLive(),agendas:isAdmin};
      api.subscribe(onLive,onLiveStatus,liveOpts);
    };
    startLive();
    /* members' safety-net refresh lands at a random point in the next minute,
       so phones opened together do not keep refreshing together */
    setInterval(()=>{ if(!document.hidden)scheduleReload(isAdmin?400:Math.random()*60000); },300000);
    setInterval(dateRollCheck,60000);
    window.addEventListener('offline',()=>authLog('browser:offline'));
    pushInit();   /* reads this device's alert state; never awaited */
    setTimeout(pruneSwCache,15000);
    document.addEventListener('visibilitychange',()=>{ if(!document.hidden)dateRollCheck(); });
  }
}
let _renderedDate=todayStr()+'|'+bookingDayStr();
async function dateRollCheck(){
  const t=todayStr()+'|'+bookingDayStr();   /* also redraws at the 8 pm booking rollover */
  if(t===_renderedDate)return;
  _renderedDate=t;
  await ensureMeetings(); autoFillStanding(); render();
}
async function route(){
  try{
    let session=await api.session();
    /* getSession returns null when the access token has expired and the refresh
       could not be made — a sleeping phone or a dropped connection is enough.
       Dropping straight to the sign-in screen is what members read as "it
       logged me out", so try once more before believing it. */
    if(!session&&hasStoredSession()){
      authLog('route:no-session-but-token-stored',{online:navigator.onLine});
      session=await api.refresh();
      authLog(session?'route:refresh-ok':'route:refresh-failed',
        {online:navigator.onLine,why:session?null:(lastRefreshError||'no reason given'),status:lastRefreshStatus});
      /* Clear a token the server has retired, or every load repeats this dance
         and the member is asked to sign in over a login that can never work. */
      if(!session&&refreshRejected()){
        authLog('route:stale-login-cleared');
        try{ await api.signOut(); }catch(e){}
      }
      if(!session&&!navigator.onLine){
        /* offline with a stored session: hold, do not send them to sign in */
        authLog('route:offline-hold');
        toast('Offline — you are still signed in, reconnecting…');
        if(entered||painted)return;
      }
      if(!session&&painted&&!entered&&hasStoredSession()){ routeLater(); return; }
    }
    /* the emailed link signs them in for real, so this check must come before
       the session check — otherwise they land straight in the app and the
       wrong password is never replaced */
    if(recoveryMode&&session){ show('resetWrap'); document.getElementById('resetPass').focus(); return; }
    if(!session){ authLog('route:signed-out-screen',{online:navigator.onLine}); show('authWrap'); return; }
    const profile=await api.myProfile();
    if(!profile){ authLog('route:no-profile'); show('authWrap'); return; }
    if(!profile.approved||!profile.active){ show('pendingWrap'); return; }
    await enterApp(profile);
  }catch(e){ console.error(e); if(painted&&!entered)routeLater(); else toast('Error: '+(e.message||e)); }
}

/* ---------- auth UI ---------- */
let authMode='signin';
/* supabase-js consumes and clears the URL hash while it builds the session, so
   the recovery marker has to be read before init() ever runs */
let recoveryMode=/[#&?]type=recovery/.test(location.hash)||/[?&]type=recovery/.test(location.search);
/* delegated so it also covers the field on the profile tab, which is re-rendered */
function bindPwEyes(){
  document.addEventListener('click',e=>{
    const eye=e.target.closest('.pweye'); if(!eye)return;
    const inp=eye.parentElement.querySelector('input'); if(!inp)return;
    const reveal=inp.type==='password';
    inp.type=reveal?'text':'password';
    eye.setAttribute('aria-pressed',String(reveal));
    eye.title=reveal?'Hide password':'Show password';
    eye.setAttribute('aria-label',eye.title);
    inp.focus();
  });
}
function bindAuth(){
  const form=document.getElementById('authForm');
  const errEl=document.getElementById('authErr');
  document.getElementById('authBm').innerHTML='<option value="">— month —</option>'+
    MD_MONTHS.map((n,i)=>`<option value="${String(i+1).padStart(2,'0')}">${n}</option>`).join('');
  document.getElementById('authBd').innerHTML='<option value="">— day —</option>'+
    Array.from({length:31},(_,i)=>`<option value="${String(i+1).padStart(2,'0')}">${i+1}</option>`).join('');
  document.getElementById('authToggle').addEventListener('click',()=>{
    authMode=authMode==='signin'?'signup':'signin';
    document.getElementById('nameRow').style.display=authMode==='signup'?'':'none';
    document.getElementById('authGo').textContent=authMode==='signup'?'Create account':'Sign in';
    document.getElementById('authSwitch').firstChild.textContent=authMode==='signup'?'Already a member? ':'New here? ';
    document.getElementById('authToggle').textContent=authMode==='signup'?'Sign in instead':'Create an account';
    document.getElementById('forgotRow').style.display=authMode==='signup'?'none':'';
    errEl.style.color=''; errEl.textContent='';
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault(); errEl.style.color=''; errEl.textContent='';
    const email=document.getElementById('authEmail').value.trim();
    const pass=document.getElementById('authPass').value;
    try{
      if(authMode==='signup'){
        const name=document.getElementById('authName').value.trim();
        if(!name){errEl.textContent='Please enter your name.';return;}
        const bm=document.getElementById('authBm').value,bd=document.getElementById('authBd').value;
        await api.signUp(email,pass,name,(bm&&bd)?bm+'-'+bd:null);
      } else await api.signIn(email,pass);
      await route();
    }catch(err){ errEl.textContent=friendlyAuthError(err); }
  });
  bindPwEyes();
  document.getElementById('authCheck').addEventListener('click',()=>checkConnection(errEl));
  document.getElementById('authForgot').addEventListener('click',async()=>{
    const email=document.getElementById('authEmail').value.trim();
    if(!email){ errEl.textContent='Type your email address above first, then tap this again.'; return; }
    errEl.textContent='';
    try{
      await api.resetPassword(email);
      errEl.style.color='var(--accent)';
      errEl.textContent='Reset link sent to '+email+'. Check your inbox (and spam), then tap the link.';
    }catch(err){ errEl.style.color=''; errEl.textContent=friendlyAuthError(err); }
  });
  const resetForm=document.getElementById('resetForm'),resetErr=document.getElementById('resetErr');
  resetForm.addEventListener('submit',async e=>{
    e.preventDefault(); resetErr.textContent='';
    const pw=document.getElementById('resetPass').value;
    if(pw.length<6){ resetErr.textContent='Please use at least 6 characters.'; return; }
    try{
      await api.updatePassword(pw);
      recoveryMode=false;
      toast('Password updated — you are signed in.');
      await route();
    }catch(err){ resetErr.textContent=err.message||String(err); }
  });
  document.getElementById('resetCancel').addEventListener('click',async()=>{
    recoveryMode=false; authLog('signout:reset-cancel'); await api.signOut(); route();
  });
  document.getElementById('pendingRefresh').addEventListener('click',route);
  document.getElementById('pendingOut').addEventListener('click',async()=>{ authLog('signout:pending-screen'); await api.signOut(); route(); });
  document.getElementById('signOut').addEventListener('click',async()=>{ authLog('signout:button'); try{localStorage.removeItem(SNAP_KEY);}catch(e){} await api.signOut();
    pathWho=null; entered=painted=snapReady=coreFresh=officerJobsDone=false; clearTimeout(reloadTimer); clearTimeout(snapTimer);
    pendingVotes.clear(); keepPendingVotes(); route(); });
  document.getElementById('viewAs').addEventListener('click',toggleMemberView);
  if(DEMO){
    document.getElementById('demoBanner').style.display='';
    document.getElementById('demoAdmin').addEventListener('click',()=>DemoApi.demoEnter('admin'));
    document.getElementById('demoMember').addEventListener('click',()=>DemoApi.demoEnter('member'));
    const dOff=document.getElementById('demoOfficer');
    if(dOff)dOff.addEventListener('click',()=>DemoApi.demoEnter('officer'));
  }
}

/* ---------- boot ---------- */
Object.assign(window,{pathStart,sugSend,setMemberFirst,mentorsOpen,mentorSet,showcaseStart,showcaseSet,showcaseStop,showcaseJoin,showcaseLeave,showcaseAdd,showcaseRemove,showcaseDraw,showcaseCopy,ptNextToggle,contestAdd,contestRemove,toggleHidden,contestJoin,contestLeave,contestStart,contestSet,contestStop,contestCopy,dcpWhoToggle,announceWinners,pAnnounce,actToggle,actPick,actFetch,renameCandidate,pRename,guestsToggle,specialAdd,specialDel,roleExtra,shiftOpen,shiftClose,shiftToggle,shiftLockToggle,shiftRun,backupJoin,backupLeave,backupPromote,backupRemove,dcpPlanBookAll,dcpPersonPick,dcpPersonCopy,printDcpPerson,dcpPlanReset,dcpPlanBook,printDcpPlan,dcpPlanSet,dcpPlanDel,dcpPlanAdd,dcpPlanToggle,printDcp,gameToggleMember,gameSet,gamePickMonth,gameToggleEdit,gameConfirm,gameUnconfirm,setTab,render,assign,setTheme,cancelMeeting,setOutcome,setActualRole,setReviewed,
  addMember,setMem,addAward,delAward,admGoalAdd,admGoalToggle,admGoalDel,approveMember,approveMerge,setRole,
  setUrduName,suggestUrduNames,
  authLogText,
  releaseOrphans,
  spkDelta,setMeetingTT,setMeetingOrder,setMeetingEdu,setPresent,markAllPresent,creditSpeech,deferBooking,deferAllBookings,undoMove,setWod,addPastMeeting,pastEditToggle,mergeProfiles,
  vcPick,startPoll,addCandidate,removeCandidate,adjustPoll,closePoll,finalizePoll,reopenPoll,deletePoll,castMyVote,setWinner,toggleSlotBlock,
  pStart,pAdd,pRemove,pAdjust,pPaper,pVote,pCastMine,pTrickleToggle,pClose,pFinalize,pReopen,pDelete,pReset,
  bdaySet,annAdd,annDel,paperVoter,bcSeen,cakeDone,pathAdd,pathDel,pathField,pathToggleDone,
  sugAdd,sugStatus,sugNote,sugAnnounce,sugDel,copyInvite,copyNudge,copyOpenRoles,copyRolePlayers,demoOpenVoting,
  toggleArchive,delMember,keepOpen,s_set,setRoleGap,roleEdit,roleDel,roleAdd,exportData,setDcp,
  myBook,myUnbook,meSet,meChangePw,meGoalAdd,meGoalToggle,meGoalDel,pushEnable,pushDisable,route});
Object.defineProperty(window,'memView',{get:()=>memView,set:v=>{memView=v;}});
Object.defineProperty(window,'dcpSelYear',{get:()=>dcpSelYear,set:v=>{dcpSelYear=v;}});

/* Assignment writes are put in a queue instead of being fired off together.
   A move-forward cascade sends a DELETE and an UPSERT for the same row in the
   same tick. Sent in parallel the DELETE can arrive last and wipe the booking
   that was just written, so on the next reload the member has vanished instead
   of moved. Ordering them costs nothing and removes the race. */
function serialiseWrites(a){
  let q=Promise.resolve();
  for(const name of ['book','adminAssign','unbook','setAsg']){
    const fn=a[name];
    if(typeof fn!=='function')continue;
    a[name]=function(...args){
      const run=()=>fn.apply(a,args);
      q=q.then(run,run);
      return q;
    };
  }
  return a;
}

/* ---------- add to home screen ----------
   Chrome decides for itself whether a site can be installed and fires
   beforeinstallprompt at the page before showing anything. The app ignored it,
   so the only route in was Chrome's hidden menu item and almost no member ever
   found it. Catching the event lets us keep it and fire it from a real button.
   iPhones have no such event, so those members get the manual steps instead. */
const INSTALL_HIDDEN='installHiddenUntil';
let deferredInstall=null;
function runningInstalled(){
  return window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;
}
function installHidden(){
  const until=Number(localStorage.getItem(INSTALL_HIDDEN)||0);
  return until>Date.now();
}
/* "Not now" means not now, not never — a member who dismisses it on the bus
   should still be offered it next month */
function hideInstallFor(days){
  try{ localStorage.setItem(INSTALL_HIDDEN,String(Date.now()+days*864e5)); }catch(e){}
}
function showInstallBar(msg,canPrompt){
  const bar=document.getElementById('installBar');
  if(!bar||runningInstalled()||installHidden())return;
  document.getElementById('installMsg').innerText=msg;
  document.getElementById('installGo').style.display=canPrompt?'':'none';
  bar.style.display='flex';
}
function hideInstallBar(){
  const bar=document.getElementById('installBar');
  if(bar)bar.style.display='none';
}
/* The browser will not offer to install a site that has no service worker.
   sw.js is network-first on purpose — see the long comment at the top of it —
   so registering it does not put the ?v=NN deploy ritual at risk. */
function registerWorker(){
  if(!('serviceWorker' in navigator))return;
  navigator.serviceWorker.register('sw.js')
    .then(()=>authLog('sw:registered'))
    .catch(e=>authLog('sw:failed',{why:String(e&&e.message||e)}));
}
function initInstall(){
  const bar=document.getElementById('installBar'); if(!bar)return;
  registerWorker();
  window.addEventListener('beforeinstallprompt',e=>{
    e.preventDefault();                 /* keep it: without this Chrome spends it on its own banner */
    deferredInstall=e;
    authLog('install:offered');
    showInstallBar('Add the club app to your home screen',true);
  });
  window.addEventListener('appinstalled',()=>{
    authLog('install:done');
    deferredInstall=null; hideInstallBar(); hideInstallFor(3650);
    toast('Installed — open it from your home screen next time');
  });
  document.getElementById('installGo').addEventListener('click',async()=>{
    if(!deferredInstall)return;
    deferredInstall.prompt();
    const {outcome}=await deferredInstall.userChoice;
    authLog('install:'+outcome);
    deferredInstall=null;               /* the event is single use */
    if(outcome!=='accepted'){ hideInstallBar(); hideInstallFor(30); }
  });
  document.getElementById('installNo').addEventListener('click',()=>{
    hideInstallBar(); hideInstallFor(30);
  });
  /* iPhone: Safari has no install event, so name the buttons they need */
  if(/iphone|ipad|ipod/i.test(navigator.userAgent)&&!runningInstalled())
    setTimeout(()=>showInstallBar('To install: tap Share, then Add to Home Screen',false),4000);
}

/* Demo-only test knob: localStorage.demoLag = milliseconds of fake latency on
   every api call. The demo backend used to answer instantly, which is why
   slow-network races (double-tap voting, stale reloads) could never be
   reproduced against it — set a lag and rehearse the messy case. */
function withLag(a){
  const out={};
  for(const k of Object.keys(a)){
    const v=a[k];
    out[k]=typeof v==='function'
      ?async(...args)=>{ const d=Number(localStorage.getItem('demoLag')||0); const half=()=>d?new Promise(r=>setTimeout(r,d/2)):null;
         await half(); const got=await v.apply(a,args); await half(); return got; }   /* half before, half after: an answer can be out of date when it lands */
      :v;
  }
  return out;
}
(async function boot(){
  api=guardApi(serialiseWrites(DEMO?withLag(DemoApi):SupabaseApi));
  bindAuth();
  earlyPaint();
  initInstall();
  window.addEventListener('online',()=>{ authLog('browser:online'); flushVotes(); route(); });
  /* an unsent vote waits on this device — still warn before the tab closes on one */
  window.addEventListener('beforeunload',e=>{ if(pendingVotes.size){ e.preventDefault(); e.returnValue=''; } });
  for(;;){
    try{ await api.init(); break; }
    catch(e){ if(!painted)throw e; await new Promise(r=>setTimeout(r,5000)); }
  }
  libIsReady();
  await route();
})();
