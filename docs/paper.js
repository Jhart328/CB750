function evaluatePaper(p,bars,costRate=.001){
 const valid=x=>Number.isFinite(x)&&x>0, side=p.side==="Long"?1:p.side==="Short"?-1:0;
 if(!side||![p.lower,p.upper,p.stop,p.target].every(valid)||p.lower>=p.upper||!(p.watchSessions>0&&p.holdSessions>0&&p.minRR>0))return {status:"Invalid plan",note:"Missing or invalid rule parameters."};
 const b=bars.filter(x=>x.date>p.publishedDate).sort((a,z)=>a.date.localeCompare(z.date));
 let seen=new Set();
 for(let x of b){if(seen.has(x.date)||![x.open,x.high,x.low,x.close].every(valid)||x.high<Math.max(x.open,x.close,x.low)||x.low>Math.min(x.open,x.close,x.high))return {status:"Data unavailable",note:"Invalid or duplicate daily observations."};seen.add(x.date)}
 let reclaimed=false,signal=-1;
 for(let i=0;i<Math.min(b.length,p.watchSessions);i++){
  let x=b[i];
  if(side===1){if(reclaimed&&x.low>=p.lower&&x.low<=p.upper&&x.close>p.upper){signal=i;break}if(x.close<p.lower)reclaimed=false;if(x.close>p.upper)reclaimed=true}
  else if(x.high>=p.lower&&x.high<=p.upper&&x.close<p.lower){signal=i;break}
 }
 if(signal<0)return {status:b.length>=p.watchSessions?"Expired":reclaimed?"Waiting for retest":"Waiting for trigger",note:b.length>=p.watchSessions?"No confirmed pattern in the allowed watch window.":reclaimed?"A close reclaimed the upper boundary; a later valid retest is required.":"No qualifying completed daily pattern yet."};
 let signalDate=b[signal].date;
 if(signal+1>=b.length)return {status:"Trigger confirmed",signalDate,note:"Paper entry can be evaluated only after the next regular session open is verified."};
 let ent=b[signal+1],entry=ent.open,risk=side*(entry-p.stop),reward=side*(p.target-entry);
 if(risk<=0||reward<=0||reward/risk<p.minRR)return {status:"Skipped",signalDate,entryDate:ent.date,entry,note:"Next open failed the minimum reward/risk or crossed a planned stop/target; no modeled position."};
 let record={signalDate,entryDate:ent.date,entry,rr:reward/risk};
 for(let j=signal+1;j<Math.min(b.length,signal+1+p.holdSessions);j++){
  let x=b[j],exit=null,status=null;
  if(side*(x.open-p.stop)<=0){exit=x.open;status="Stopped out"}
  else if(side*(x.open-p.target)>=0){exit=p.target;status="Target reached"}
  else if(side===1?x.low<=p.stop:x.high>=p.stop){exit=p.stop;status="Stopped out"}
  else if(side===1?x.high>=p.target:x.low<=p.target){exit=p.target;status="Target reached"}
  else if(j===signal+p.holdSessions){exit=x.close;status="Time exit"}
  if(status)return {...record,status,exit,exitDate:x.date,netR:(side*(exit-entry)-entry*costRate)/risk,note:"Modeled exit; stop assumed first if both levels traded in the same daily bar."}
 }
 return {...record,status:"Paper trade open",note:"No modeled exit in the available completed sessions."}
}
function paperPortfolio(bars,results,costRate=.001){
 const starting=10000, allocation=5000, riskBudget=25;
 const positions=results.map(({p,r})=>{
  let dir=p.side==="Long"?1:-1, filled=["Paper trade open","Target reached","Stopped out","Time exit"].includes(r.status);
  let risk=dir*(r.entry-p.stop)+r.entry*costRate;
  let shares=filled&&Number.isFinite(risk)&&risk>0?Math.max(0,Math.floor(Math.min(allocation/r.entry,riskBudget/risk))):0;
  return {p,r,dir,shares};
 });
 let prev=starting, days=[];
 for(let b of [...bars].sort((a,z)=>a.date.localeCompare(z.date))){
  let realized=0,unrealized=0;
  for(let {r,dir,shares} of positions){
   if(!shares||!r.entryDate||b.date<r.entryDate)continue;
   let closed=r.exitDate&&b.date>=r.exitDate;
   let value=shares*(dir*((closed?r.exit:b.close)-r.entry)-r.entry*costRate);
   if(closed)realized+=value;else unrealized+=value;
  }
  let equity=starting+realized+unrealized;
  days.push({date:b.date,equity,realized,unrealized,daily:equity-prev,total:equity-starting});prev=equity;
 }
 return {starting,positions,days,last:days.at(-1)||null};
}
