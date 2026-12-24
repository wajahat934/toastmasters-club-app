/* 🌱 Speaking path — a private page for ONE member and the person helping them.
   Kept out of app.js on purpose: app.js imports this file only for people who
   have a path, so nobody else downloads it. The data is in two private tables
   (migrations/2026-12-24-speaking-path.sql). The page's styles are in here too.

   A log row is just {ref}: day:YYYY-MM-DD, vid:YYYY-MM-DD, club, rec1-3, call, ice.
   Score and badges are worked out from those rows, never stored. Missed days
   cost nothing and there are no streaks, on purpose. */
const DAYS=28, ROLES=2;
const TAGS=['timer','gram','ah','al','jm','vc','tech'];
const PTS={day:10,vid:5,role:20,club:30,rec:20,call:40,ice:100};
const RECS=['rec1','rec2','rec3'];
const BADGES=[
  ['first','🌱','First practice','Practise once',x=>x.days>=1],
  ['film','🎬','On camera','Record one practice',x=>x.vids>=1],
  ['seven','⭐','7 practices','Practise 7 times',x=>x.days>=7],
  ['half','💪','Halfway','Practise '+DAYS/2+' times',x=>x.days>=DAYS/2],
  ['home','🎤','Table Topics star','Finish step 1',x=>x.days>=DAYS],
  ['tags','🤝','Team player','Finish step 2',x=>x.roles>=ROLES],
  ['club','⚡','Quick thinker','Finish step 3',x=>x.has.has('club')],
  ['recs','🎥','Camera ready','Finish step 4',x=>x.recs>=3],
  ['call','🎧','Dress rehearsal','Finish step 5',x=>x.has.has('call')],
  ['ice','🏆','Ice Breaker','Give your speech',x=>x.ice]];

const CSS=`
.px{--g:#1f5a52;--g2:#3d8a7d;--gs:#e3f1ec;--gl:#cfe0da;--p:#fde6da;--pl:#f0b99f;--o:#b9532f;max-width:680px;margin:0 auto}
.px h2,.px h3{color:var(--g)}.px h3{margin:0 0 4px}
.px .card{border-color:var(--gl)}
.px .hero{background:var(--gs)}
.px .score{font:700 2.3rem/1 var(--serif);color:var(--g)}
.px .bar{height:10px;border-radius:9px;background:#fff;overflow:hidden;margin-top:10px}
.px .bar i{display:block;height:100%;background:var(--g2);border-radius:9px}
.px button.btn{background:var(--g2)}
.px button.big{width:100%;padding:13px;font-size:1.05rem}
.px button.lnk{background:none;border:0;color:var(--muted);text-decoration:underline;font:inherit;font-size:.8rem;cursor:pointer;padding:6px}
.px a.btn.linkbtn{background:#fff;color:var(--g);border:1px solid var(--gl)}
.px .dots{display:grid;grid-template-columns:repeat(7,1fr);gap:6px;margin:12px 0;max-width:330px}
.px .dots span{aspect-ratio:1;border-radius:50%;border:1px solid var(--gl);display:flex;align-items:center;justify-content:center;font-size:.78rem;color:var(--muted)}
.px .dots .on{background:var(--g2);border-color:var(--g2);color:#fff;font-weight:700}
.px .st{display:flex;gap:12px;padding:12px 0;border-top:1px solid var(--gl)}
.px .st:first-of-type{border-top:0}
.px .st .grow{min-width:0}
.px .num{flex:none;width:30px;height:30px;border-radius:50%;background:var(--gs);color:var(--g);font-weight:700;display:flex;align-items:center;justify-content:center}
.px .ok .num{background:var(--g2);color:#fff}
.px .last .num{background:var(--p);color:var(--o)}
.px .bdg{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:10px;margin-top:8px}
.px .bdg div{text-align:center;font-size:.76rem;line-height:1.25;color:var(--muted)}
.px .bdg b{display:flex;width:52px;height:52px;margin:0 auto 5px;border-radius:50%;align-items:center;justify-content:center;font-size:1.5rem;border:2px dashed var(--gl);filter:grayscale(1);opacity:.45}
.px .bdg .on{color:var(--g);font-weight:600}
.px .bdg .on b{background:var(--p);border:2px solid var(--pl);filter:none;opacity:1}
.px summary{cursor:pointer;font-weight:600;color:var(--g)}
.px details li{margin:6px 0}
.pxpop{position:fixed;inset:0;z-index:9998;background:rgba(20,50,45,.45);display:flex;align-items:center;justify-content:center;padding:20px}
.pxpop>div{background:#fff;border-radius:18px;padding:26px 30px;text-align:center;max-width:320px;width:100%}
.pxpop .em{font-size:4rem;line-height:1.1}
.pxpop h3{font:700 1.4rem/1.2 var(--serif);color:#1f5a52;margin:8px 0 4px}
.pxpop button{margin-top:16px;background:#3d8a7d;color:#fff;border:0;border-radius:9px;padding:11px 30px;font:inherit;font-weight:600;cursor:pointer}
.pxbit{position:fixed;z-index:9999;pointer-events:none;border-radius:2px;will-change:transform}
.pxplus{position:fixed;left:50%;top:38%;z-index:9999;pointer-events:none;font:700 2.4rem/1 Georgia,serif;color:#b9532f;background:#fff;border-radius:30px;padding:12px 24px;box-shadow:0 4px 18px rgba(0,0,0,.18)}
`;

const calm=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
/* A short burst: a few plain boxes moved by the browser's own animation engine,
   then removed. No library, no image, nothing left running. */
function confetti(n){
  if(calm()||!document.body.animate)return;
  const col=['#3d8a7d','#f0b99f','#f3cf6b','#8ec9bd','#e07a55'], w=innerWidth, h=innerHeight;
  for(let i=0;i<n;i++){
    const b=document.createElement('i'), s=6+Math.random()*7;
    b.className='pxbit';
    b.style.cssText=`left:${w/2}px;top:${h*.4}px;width:${s}px;height:${s*1.5}px;background:${col[i%5]}`;
    document.body.appendChild(b);
    const x=(Math.random()-.5)*Math.min(w,760), up=-60-Math.random()*h*.3, r=Math.random()*900-450;
    b.animate([{transform:'translate(0,0)',opacity:1},
      {transform:`translate(${x*.7}px,${up}px) rotate(${r/2}deg)`,opacity:1,offset:.35,easing:'ease-in'},
      {transform:`translate(${x}px,${h*.6}px) rotate(${r}deg)`,opacity:0}],
      {duration:1300+Math.random()*700,easing:'ease-out'});
    setTimeout(()=>b.remove(),2050);   /* a timer, not onfinish: that never fires while the page is hidden */
  }
}
function plus(n){
  const d=document.createElement('div'); d.className='pxplus'; d.textContent='+'+n; d.setAttribute('aria-hidden','true');
  document.body.appendChild(d);
  if(!calm()&&d.animate)d.animate([{transform:'translate(-50%,20px) scale(.6)',opacity:0},{transform:'translate(-50%,0) scale(1)',opacity:1,offset:.25},{transform:'translate(-50%,0)',opacity:1,offset:.7},{transform:'translate(-50%,-50px)',opacity:0}],1200);
  else d.style.transform='translateX(-50%)';
  setTimeout(()=>d.remove(),1180);
}
function badgePop(list,esc){
  document.querySelectorAll('.pxpop').forEach(e=>e.remove());
  const o=document.createElement('div'); o.className='pxpop';
  o.innerHTML=`<div role="dialog" aria-modal="true" aria-label="New badge"><div class="em">${list.map(b=>b[1]).join(' ')}</div>
    <div class="small muted">New badge${list.length>1?'s':''}</div><h3>${list.map(b=>esc(b[2])).join(' · ')}</h3><button>Great!</button></div>`;
  const close=()=>{ o.remove(); document.removeEventListener('keydown',key); };
  const key=e=>{ if(e.key==='Escape')close(); };
  o.addEventListener('click',e=>{ if(e.target===o||e.target.tagName==='BUTTON')close(); });
  document.addEventListener('keydown',key);
  document.body.appendChild(o); o.querySelector('button').focus();
  const box=o.firstElementChild;
  if(!calm()&&box.animate)box.animate([{transform:'scale(.6)',opacity:0},{transform:'scale(1.05)',opacity:1,offset:.7},{transform:'scale(1)'}],{duration:380,easing:'ease-out'});
  confetti(60);
}

export default function(c){
  const {esc}=c;
  let paths=[];
  const st=document.createElement('style'); st.textContent=CSS; document.head.appendChild(st);
  const meId=()=>c.me().profileId, find=id=>paths.find(p=>p.profile_id===id);
  const name=id=>{ const m=c.member(id); return m?m.name:''; };
  const first=id=>name(id).split(' ')[0]||'your helper';

  /* roles and speeches come from the bookings: nobody has to tick them */
  function booked(p){
    const out={tags:0,next:[],ice:false}, t=c.today();
    for(const m of c.meetings()){
      if(m.cancelled||m.date<p.started)continue;
      for(const [key,a] of Object.entries(m.assignments||{})){
        if(!a||a.memberId!==p.profile_id||a.status==='absent'||a.status==='other')continue;
        const rid=key.split('|')[0], nm=c.roleName(rid), past=m.date<t;
        if(rid==='spk'){ if(past)out.ice=true; }
        else if(TAGS.includes(c.roleKey(nm))){ if(past)out.tags++; else out.next.push(nm+', '+c.fmtDate(m.date)); }
      }
    }
    return out;
  }
  function calc(p){
    const has=new Set(p.log), b=booked(p), n=k=>p.log.filter(r=>r.startsWith(k)).length;
    const x={has,b,days:n('day:'),vids:n('vid:'),recs:RECS.filter(r=>has.has(r)).length,roles:Math.min(b.tags,ROLES),ice:b.ice||has.has('ice')};
    x.score=x.days*PTS.day+x.vids*PTS.vid+x.roles*PTS.role+x.recs*PTS.rec+(has.has('club')?PTS.club:0)+(has.has('call')?PTS.call:0)+(x.ice?PTS.ice:0);
    x.badges=BADGES.filter(g=>g[4](x));
    x.done=[x.days>=DAYS,x.roles>=ROLES,has.has('club'),x.recs>=3,has.has('call'),x.ice];
    return x;
  }
  const seenKey=p=>'pathSeen:'+p.profile_id;
  const saveSeen=(p,x)=>{ try{ localStorage.setItem(seenKey(p),x.badges.map(b=>b[0]).join()); }catch(e){} };

  const btn=(p,ref,on,label,pts)=>on
    ?`<button class="lnk" onclick="pathAct('${p.profile_id}','${ref}')">Undo</button>`
    :`<button class="btn small" onclick="pathAct('${p.profile_id}','${ref}')">${label} <span style="opacity:.85">+${pts}</span></button>`;

  function practice(p,x){
    if(x.done[0])return '';
    const t=c.today(), did=x.has.has('day:'+t), vid=x.has.has('vid:'+t), nth=x.days+(did?0:1), film=nth%3===0;
    let dots='';
    for(let i=1;i<=DAYS;i++)dots+=`<span class="${i<=x.days?'on':''}">${i<=x.days?'✓':i%3===0?'🎬':i}</span>`;
    return `<div class="card"><h3>🎤 Today's Table Topic</h3>
      <p class="small" style="margin:0 0 10px">${did?'✓ Done for today. Well done!':film?'🎬 This one is a video one. Record it, then watch it yourself.':'It takes only a few minutes. If you miss a day, just carry on the next day.'}</p>
      ${did?(vid?`<p class="small" style="margin:0">✓ Recorded on video</p>`:`<button class="btn ${film?'big':'small'}" onclick="pathAct('${p.profile_id}','vid:${t}')">🎬 I recorded it on video +${PTS.vid}</button>`)
        :`<a class="btn linkbtn" href="${esc(c.tool)}" target="_blank" rel="noopener">1. Open the practice tool ↗</a>
          <button class="btn big" style="margin-top:8px" onclick="pathAct('${p.profile_id}','day:${t}')">2. I practised today +${PTS.day}</button>`}
      ${did?`<button class="lnk" onclick="pathAct('${p.profile_id}','day:${t}')">Undo</button>`:''}
      <div class="dots" role="img" aria-label="${x.days} of ${DAYS} practices done">${dots}</div>
      <details class="small"><summary>About the practice tool</summary><p>Use Wi-Fi the first time, as it downloads about 77 MB. You will need to sign up, and Zameer will approve your account. The club's coaches can see your practice dates and scores, but not your recordings. Your videos are just for you.</p></details></div>`;
  }
  function steps(p,x,mine){
    const L=[
      ['Table Topics at home',`One a day for 4 weeks. Record every 3rd one on video.`,`${Math.min(x.days,DAYS)} of ${DAYS}`,''],
      ['Tag roles, from the third meeting','Such as Timer, Ah-Counter or Grammarian. This fills in by itself after the meeting.',`${x.roles} of ${ROLES}`,
        x.b.next.length?`<div class="small">Booked: ${x.b.next.map(esc).join(' · ')}</div>`:mine?`<button class="btn small" onclick="setTab('${c.bookTab()}')">Book a role</button>`:''],
      ['One Table Topic in the club, at the fourth meeting','Agreed beforehand, so it is not a surprise.','',btn(p,'club',x.has.has('club'),'Done',PTS.club)],
      ['Three recorded practices of the Ice Breaker','On a phone, at home. Pick one thing to work on each time.',`${x.recs} of 3`,
        RECS.map((r,i)=>i>x.recs&&!x.has.has(r)?'':`<div class="row small"><span class="grow">${x.has.has(r)?'✓ ':''}Recording ${i+1}</span>${btn(p,r,x.has.has(r),'Done',PTS.rec)}</div>`).join('')],
      ['One online practice with the mentor','The full speech, with the camera on.','',btn(p,'call',x.has.has('call'),'Done',PTS.call)],
      ['The Ice Breaker in the club','We pick the date right after step 5.','',x.b.ice||!(x.has.has('call')||x.has.has('ice'))?'':btn(p,'ice',x.has.has('ice'),'I did it!',PTS.ice)]];
    return L.map((s,i)=>`<div class="st ${x.done[i]?'ok':''} ${i===5&&!x.done[5]?'last':''}"><span class="num">${x.done[i]?'✓':i+1}</span><div class="grow"><b>${s[0]}</b>${s[2]?` <span class="chip">${s[2]}</span>`:''}
      ${x.done[i]?'':`<div class="small muted" style="margin-bottom:6px">${s[1]}</div>`}${s[3]}</div></div>`).join('');
  }
  const badges=x=>`<div class="bdg">${BADGES.map(b=>{ const on=x.badges.includes(b); return `<div class="${on?'on':''}"><b>${b[1]}</b>${b[2]}${on?'':`<br>${b[3]}`}</div>`; }).join('')}</div>`;
  const hero=(x,title)=>{ const n=x.done.filter(Boolean).length; return `<div class="card hero"><div class="row"><div class="grow"><h3>${title}</h3><div class="small">${n} of 6 steps · ${x.badges.length} of ${BADGES.length} badges</div></div>
      <div style="text-align:right"><div class="score">${x.score}</div><div class="small">points</div></div></div><div class="bar"><i style="width:${Math.max(3,Math.round(100*x.badges.length/BADGES.length))}%"></i></div></div>`; };

  function own(p){
    const x=calc(p), coach=esc(first(p.coach_id));
    return `<h2>🌱 Your path to the Ice Breaker</h2>
      <p class="small muted">Go at your own pace. Only you and ${esc(name(p.coach_id)||'your helper')} can see this page.</p>
      ${hero(x,x.ice?'You did it! 🎉':'Your score')}${practice(p,x)}
      <div class="card"><h3>Your six steps</h3>${steps(p,x,true)}</div>
      <div class="card"><h3>Your badges</h3>${badges(x)}</div>
      <details class="card"><summary>The three recorded practices</summary><ul class="small">
        <li>For each recording, pick one thing to work on. Don't try to fix everything at once.</li>
        <li>Watch each one yourself first, and write down one thing you liked and one thing you would like to improve.</li>
        <li>The recordings stay with you. You can share them with your mentor if you like. If you want suggestions, just ask ${coach}.</li></ul></details>
      <details class="card"><summary>Voice warm-up</summary><ol class="small">
        <li><b>Breathe (1 minute).</b> Put a hand on your belly. Breathe in for 4 counts and out for 6. Your belly should move, not your shoulders.</li>
        <li><b>Lip trills (2 minutes).</b> Blow through loose lips to make a “brrr” sound. Slide slowly from your lowest comfortable note to your highest, and back down. If you prefer, hum instead.</li></ol><p class="small">Stop if your throat hurts.</p></details>
      <details class="card"><summary>What to talk about</summary><ul class="small">
        <li><b>Opening:</b> an interesting fact, a question, or the start of a story</li>
        <li><b>Three short stories:</b> for example, where you grew up, something you love doing, and why you joined Toastmasters</li>
        <li><b>Closing:</b> one thing you want to get better at this year</li></ul>
        <p class="small">Don't try to memorize the speech. Write it once by hand. Then practise by recording yourself, and focus on how you say it.</p></details>
      <details class="card"><summary>If you feel nervous</summary><p class="small">Feeling nervous is normal, even for people who have given many speeches.</p><ul class="small">
        <li><b>Message your mentor or ${coach}.</b> You don't need to have a solution first.</li>
        <li><b>Come to the meeting anyway.</b> You will be among friends, and we can decide there together.</li></ul>
        <p class="small">Before you start, take one slow breath, find a friendly face, and say your first line.</p></details>`;
  }
  function helped(p){
    const x=calc(p), last=p.log.filter(r=>r.startsWith('day:')).sort().pop();
    return `${hero(x,esc(name(p.profile_id)))}<div class="card"><p class="small" style="margin:0 0 6px">${last?'Last practice: <b>'+esc(c.fmtDate(last.slice(4)))+'</b>':'No practice yet'} · ${x.vids} on video</p>
      ${steps(p,x,false)}</div><div class="card"><h3>Badges</h3>${badges(x)}
      <button class="lnk" style="margin-top:12px" onclick="pathEnd('${p.profile_id}')">End this path</button></div>`;
  }
  function view(){
    const mine=find(meId()), help=c.helping()?paths.filter(p=>p.coach_id===meId()):[];
    return `<div class="px">${mine?own(mine):''}${help.length?`<h2>🌱 Speaking path</h2><p class="small muted">Private: only you and the member can see this.</p>`+help.map(helped).join(''):''}</div>`;
  }
  /* badges earned since the last visit, e.g. a role at Saturday's meeting */
  function greet(){
    const p=find(meId()); if(!p)return;
    let seen=null; try{ seen=localStorage.getItem(seenKey(p)); }catch(e){ return; }
    const x=calc(p); saveSeen(p,x);
    if(seen===null)return;
    const news=x.badges.filter(b=>!seen.split(',').includes(b[0]));
    if(news.length)badgePop(news,esc);
  }
  const busy=new Set();
  window.pathAct=async(pid,ref)=>{
    const p=find(pid), k=pid+ref; if(!p)return;
    if(busy.has(k)){ c.toast('Still saving…'); return; }
    busy.add(k);
    const before=calc(p), old=p.log, off=old.includes(ref);
    /* undoing a day also takes back that day's video */
    const gone=off?[ref,...(ref.startsWith('day:')?['vid:'+ref.slice(4)]:[])].filter(r=>old.includes(r)):[];
    p.log=off?old.filter(r=>!gone.includes(r)):[...old,ref];
    const x=calc(p), news=x.badges.filter(b=>!before.badges.includes(b)), mine=pid===meId();
    c.render();
    if(!off&&mine){ if(news.length)badgePop(news,esc); else{ plus(x.score-before.score); confetti(26); } }
    if(mine)saveSeen(p,x);
    try{ await (off?c.api.pathDel(pid,gone):c.api.pathAdd(pid,ref)); }
    catch(e){
      p.log=off?[...p.log,...gone]:p.log.filter(r=>r!==ref); if(mine)saveSeen(p,calc(p));
      document.querySelectorAll('.pxpop').forEach(n=>n.remove());
      c.render(); c.toast('Not saved. Check your internet and tap again.');
    }finally{ busy.delete(k); }
  };
  window.pathEnd=async pid=>{
    if(!await c.confirm(`End the path of ${name(pid)}?\n\nTheir score and badges will be deleted. This cannot be undone.`,'End path'))return;
    try{ await c.api.pathStop(pid); c.changed(); }catch(e){ c.toast('Could not end it: '+(e.message||e)); }
  };
  return {view,greet,busy:()=>busy.size>0,set(rows){ paths=rows; }};
}
