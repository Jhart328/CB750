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
(function(){
 const $=id=>document.getElementById(id), node=(tag,txt,cls)=>{let e=document.createElement(tag);if(txt!=null)e.textContent=txt;if(cls)e.className=cls;return e;};
 const money=x=>Number.isFinite(x)?'$'+x.toFixed(2):'—';
 const fmtR=x=>Number.isFinite(x)?(x>=0?'+':'')+x.toFixed(2)+'R':'—';
 async function refresh(){
 try{let res=await fetch('./paper.json?v='+Math.floor(Date.now()/60000),{cache:'no-store'});if(!res.ok)throw Error();let d=await res.json();if(d.symbol!=='QQQ'||!Array.isArray(d.bars)||!Array.isArray(d.plans))throw Error();
 let results=d.plans.map(p=>({p,r:evaluatePaper(p,d.bars,Number.isFinite(d.costRate)?d.costRate:.001)}));
 $('paperCoverage').textContent=(d.checkedThrough?'Completed sessions checked through '+d.checkedThrough+'. ':'')+(d.coverage||'');
 let stale=!d.checkedThrough||!Number.isFinite(Date.parse(d.checkedThrough))||(Date.now()-Date.parse(d.checkedThrough)>5*86400000);
 $('paperFresh').textContent=stale?'NOT LIVE / AWAITING DATA':'DAILY BARS ONLY';
 let closed=results.filter(x=>Number.isFinite(x.r.netR));
 $('paperTotal').textContent=String(results.length);$('paperClosed').textContent=String(closed.length);$('paperNet').textContent=closed.length?fmtR(closed.reduce((s,x)=>s+x.r.netR,0)):'—';
 $('paperRows').replaceChildren();for(let {p,r} of results){let e=node('article',null,'tile plan '+(p.side==='Long'?'bull':'bear'));let top=node('div',null,'summarybar');top.append(node('h3',p.title),node('span',r.status.toUpperCase(),'statuslabel'));e.append(top,node('p',p.side+' · First target '+money(p.target)+' · Fixed stop '+money(p.stop),'small'));let dl=node('dl');for(let [k,v] of [['Entry',r.entryDate&&r.status!=='Skipped'?money(r.entry)+' · '+r.entryDate:'Not filled'],['Trigger',r.signalDate||'Not confirmed'],['Exit',r.exitDate?money(r.exit)+' · '+r.exitDate:'—'],['Modeled net result',fmtR(r.netR)]])dl.append(node('dt',k),node('dd',v));e.append(dl,node('p',r.note,'small'));$('paperRows').append(e)}
 }catch(e){$('paperFresh').textContent='TRACKING UNAVAILABLE';$('paperCoverage').textContent='Could not load verified observations. No new modeled result is available.'}}
 refresh();setInterval(refresh,300000);
})();