#!/usr/bin/env node
// Validate one month's feed JSON and podcast script, then write them to feed/months/<Mon>-<YYYY>/.
// Usage: node scripts/publish-monthly.js --check [--today YYYY-MM-DD] [--month YYYY-MM]
//        node scripts/publish-monthly.js <monthly.json> <script.txt> [--today YYYY-MM-DD] [--month YYYY-MM]
// Runs only on the last calendar day of a month (Pacific time); --month YYYY-MM skips that guard (manual re-fire).
// Exit codes: 0 written (or check ok), 1 lint or input error (nothing written), 2 unchanged,
//             4 not the last day of the month (nothing written), 5 no feed days for the month.
// The last line on stdout is "result: <published|unchanged|notmonthend|nofeed|ok>". FEED_DIR overrides the feed folder (tests).
const fs=require('fs'),path=require('path');
const M=require('./lib/monthly');
const feed=process.env.FEED_DIR||path.join(__dirname,'..','feed');
const fail=(msg,code=1)=>{console.error(msg);process.exit(code)};
const done=(word,code)=>{console.log('result: '+word);process.exit(code)};

const args=process.argv.slice(2),pos=[];let check=false,today=null,month=null;
for(let i=0;i<args.length;i++){
  const a=args[i];
  if(a==='--check')check=true;
  else if(a==='--today')today=args[++i];
  else if(a==='--month')month=args[++i];
  else if(a.startsWith('--'))fail('unknown option '+a);
  else pos.push(a);
}
if(month!==null&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||''))fail('--month must be YYYY-MM');
if(today!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(today||''))fail('--today must be YYYY-MM-DD');
today=today||M.laDate();
if(month===null&&!M.isMonthEnd(today)){console.error(`${today} is not the last day of the month`);done('notmonthend',4)}
const ym=month||today.slice(0,7),info=M.monthInfo(ym);

const days=M.readMonthDays(feed,ym);
if(!days.length){console.error(`no feed days found for ${ym}`);done('nofeed',5)}
if(check)done('ok',0);

if(pos.length!==2)fail('usage: publish-monthly.js <monthly.json> <script.txt>');
let ed;try{ed=JSON.parse(fs.readFileSync(pos[0],'utf8'))}catch(e){fail('monthly JSON is missing or invalid: '+e.message)}
let text;try{text=fs.readFileSync(pos[1],'utf8')}catch(e){fail('script is missing: '+e.message)}

const f=M.checkMonthlyFeed(ed,days,ym),s=M.checkMonthlyScript(text,info.monthName);
const errors=[...f.errors.map(e=>'feed: '+e),...s.errors.map(e=>'script: '+e)];
if(errors.length){console.error(errors.join('\n'));console.error(`LINT FAIL: ${errors.length} problem(s), nothing written`);process.exit(1)}

const dir=path.join(feed,'months',info.dir),jf=path.join(dir,info.json),sf=path.join(dir,info.script);
const jsonOut=JSON.stringify(f.clean)+'\n',scriptOut=text.trim()+'\n';
const same=(p,c)=>fs.existsSync(p)&&fs.readFileSync(p,'utf8')===c;
if(same(jf,jsonOut)&&same(sf,scriptOut))done('unchanged',2);
fs.mkdirSync(dir,{recursive:true});
fs.writeFileSync(jf,jsonOut);fs.writeFileSync(sf,scriptOut);
console.log(`wrote ${path.relative(path.join(feed,'..'),jf)} and ${path.relative(path.join(feed,'..'),sf)} (${s.stats.words} words)`);
done('published',0);
