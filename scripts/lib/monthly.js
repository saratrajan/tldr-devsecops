// Helpers and validators for the monthly feed (feed/months/<Mon>-<YYYY>/).
// The mechanical form rules below mirror the Monthly edition section of the linkedin-tldr-weekly skill.
// They are hand-synced: if the skill changes, change them here. A mismatch fails the run loudly; it never publishes a bad file.
const fs=require('fs'),path=require('path');
const {sanitize,lint}=require('./edition');
const {parseScript,lintScript}=require('./podcast');

const MONTH_NAMES=['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTH_COUNT=10,MIN_WORDS=550,MAX_WORDS=720;
const STORY_WORDS=['two','three','four','five','six','seven','eight','nine','ten'];
const CLOSE_B="HOST_B: That's our brief. Thanks for listening. I'm Michael.",CLOSE_A="HOST_A: And I'm Alice. See you next month.";
const openLine=name=>`HOST_A: Hi, I'm Alice, and this is the T L D R Monthly Digest for ${name}. Ten stories in four minutes.`;
// Phrases that contain a time word but are not a time claim. Keep this short.
const TIME_ALLOW=['not just','just in time','just opening','just not'];
const TIME_WORDS=/\b(now|today|tonight|this week|this month|currently|recently|yesterday|tomorrow|just|latest|so far|ongoing|still|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi;
const SPACED_ACRONYM=/\bA I\b|A\.I\.|\bA P I\b|\bA W S\b/;
// First relative time word in `text` (outside the allow-list phrases), or null.
function timeWordIn(text){
  let s=String(text||'');TIME_ALLOW.forEach(a=>{s=s.replace(new RegExp(a,'gi'),' ')});
  const m=s.match(TIME_WORDS);return m?m[0]:null;
}

// Today's calendar date in Pacific time, as YYYY-MM-DD.
function laDate(now=new Date()){
  return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
// True when the day after `today` (YYYY-MM-DD) is the 1st of a month.
function isMonthEnd(today){
  const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.getUTCDate()===1;
}
function monthInfo(ym){
  const [y,m]=ym.split('-'),name=MONTH_NAMES[parseInt(m,10)-1];
  return {ym,monthName:name,dir:name.slice(0,3)+'-'+y,json:`${ym}-monthly.json`,script:`${ym}-monthly.script.txt`};
}
function readMonthDays(feedDir,ym){
  const dir=path.join(feedDir,'days');if(!fs.existsSync(dir))return [];
  return fs.readdirSync(dir).filter(f=>new RegExp(`^${ym}-\\d{2}\\.json$`).test(f)).sort().map(f=>{
    try{return {date:f.replace('.json',''),ed:JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'))}}catch(_){return null}
  }).filter(Boolean);
}
// Every story link on the pages of one edition (article u/u2, list items u, grid tiles u).
function urlsOf(ed){
  const out=[];
  (ed&&ed.P||[]).forEach(p=>{
    if(p.type==='article'){if(p.u)out.push(p.u);if(p.u2)out.push(p.u2)}
    else if(p.type==='list')(p.items||[]).forEach(x=>{if(x.u)out.push(x.u)});
    else if(p.type==='grid')(p.tiles||[]).forEach(x=>{if(x.u)out.push(x.u)});
  });
  return out;
}
// ed: the monthly edition as written by the session. days: [{date,ed}] from readMonthDays. Returns the sanitized edition too.
function checkMonthlyFeed(ed,days,ym){
  const clean=sanitize(ed),errors=[];
  lint(clean).errors.forEach(e=>errors.push(e));
  if(!days.length)errors.push(`no feed days found for ${ym}`);
  if(clean.P.length!==MONTH_COUNT)errors.push(`needs exactly ${MONTH_COUNT} pages, found ${clean.P.length}`);
  if(clean.total!==MONTH_COUNT)errors.push(`needs exactly ${MONTH_COUNT} stories, found ${clean.total}`);
  const last=days.length?days[days.length-1].date:null;
  if(last&&clean.date!==last)errors.push(`date must be the last feed day of the month (${last}), found ${clean.date}`);
  const known=new Set();days.forEach(d=>urlsOf(d.ed).forEach(u=>known.add(u)));
  const seen=new Set(),heads=new Set();
  clean.P.forEach((p,i)=>{
    [p.u,p.u2].filter(Boolean).forEach(u=>{
      if(!known.has(u))errors.push(`page ${i+1}: link ${u} was not found in the feed days of ${ym}`);
    });
    if(p.u){if(seen.has(p.u))errors.push(`page ${i+1}: duplicate link ${p.u}`);seen.add(p.u)}
    const h=(p.h||'').toLowerCase();if(h){if(heads.has(h))errors.push(`page ${i+1}: duplicate headline`);heads.add(h)}
    const w=timeWordIn(p.h);if(w)errors.push(`page ${i+1}: headline has time word "${w}"; use a calendar date and past tense instead`);
  });
  clean.TOP.forEach((x,i)=>{const w=timeWordIn(x[0]);if(w)errors.push(`TOP ${i+1}: headline has time word "${w}"; use a calendar date and past tense instead`)});
  return {errors,clean};
}
function checkMonthlyScript(text,monthName){
  const r=lintScript(text),errors=r.errors.filter(e=>!/words is too (short|long)/.test(e));
  const {turns}=parseScript(text),lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const words=r.stats.words;
  if(words<MIN_WORDS)errors.push(`${words} words is too short (min ${MIN_WORDS}, aim for 600 to 650)`);
  else if(words>MAX_WORDS)errors.push(`${words} words is too long (max ${MAX_WORDS}, aim for 600 to 650)`);
  if(lines[0]!==openLine(monthName))errors.push(`the first line must be exactly: ${openLine(monthName)}`);
  if(lines[lines.length-2]!==CLOSE_B||lines[lines.length-1]!==CLOSE_A)errors.push(`the last two lines must be exactly: ${CLOSE_B} then ${CLOSE_A}`);
  STORY_WORDS.forEach(w=>{
    const n=turns.filter(x=>new RegExp(`^Story ${w}(?![A-Za-z])`).test(x.t)).length;
    if(n!==1)errors.push(`"Story ${w}" must start exactly one turn, found ${n}`);
  });
  lines.forEach((l,i)=>{
    if(SPACED_ACRONYM.test(l))errors.push(`line ${i+1}: write AI, API and AWS unspaced and capitalised (not "A I", "A.I.", "A P I", "A W S")`);
    const w=timeWordIn(l);
    if(w)errors.push(`line ${i+1}: time word "${w}"; use a calendar date and past tense instead`);
  });
  return {errors,stats:{words,turns:turns.length}};
}
module.exports={laDate,isMonthEnd,monthInfo,readMonthDays,checkMonthlyFeed,checkMonthlyScript,TIME_ALLOW,MONTH_COUNT,MIN_WORDS,MAX_WORDS};
