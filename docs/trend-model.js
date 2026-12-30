function trendResearch(bars){
 const mean=a=>a.reduce((s,x)=>s+x,0)/a.length,rd=x=>+x.toFixed(2),cost=.0005,initial=10000;
 const feats=bars.map((b,i)=>({ma200:i>=199?mean(bars.slice(i-199,i+1).map(x=>x.close)):null,roc63:i>=63?b.close/bars[i-63].close-1:null}));
 const rules=[{id:"core",name:"Trend + momentum",rule:"Hold QQQ when last weekly close is above its 200-session average and 63-session return is positive; otherwise cash.",target:i=>feats[i].ma200!==null&&bars[i].close>feats[i].ma200&&feats[i].roc63>0?1:0},{id:"trend",name:"200-day trend",rule:"Hold QQQ when last weekly close is above its 200-session average; otherwise cash.",target:i=>feats[i].ma200!==null&&bars[i].close>feats[i].ma200?1:0},{id:"hold",name:"QQQ buy and hold",rule:"Buy QQQ on first session of segment, hold throughout.",target:i=>1}];
 function run(rule,begin,end){
 let ids=bars.map((b,i)=>i).filter(i=>bars[i].date>=begin&&bars[i].date<=end);
 let cash=initial,units=0,peak=initial,dd=0,days=0,entries=0,turns=0,last=initial,rets=[],points=[],lastWeight=0;
 // Rebalance on first available session of each ISO week using only prior session.
 const week=d=>{let t=new Date(d+"T00:00:00Z");t.setUTCDate(t.getUTCDate()-((t.getUTCDay()+6)%7));return t.toISOString().slice(0,10)};
 for(let i of ids){let b=bars[i],first=i===ids[0],rebalance=first||week(b.date)!==week(bars[i-1].date);
 if(rebalance&&i>0){let target=rule.target(i-1);
 if(target===1&&units===0){units=cash/(b.open*(1+cost));cash=0;entries++;turns++}
 else if(target===0&&units>0){cash=units*b.open*(1-cost);units=0;turns++}
 lastWeight=target;
 }
 if(units>0)days++;
 let eq=cash+units*b.close;peak=Math.max(peak,eq);dd=Math.max(dd,1-eq/peak);rets.push(eq/last-1);last=eq;
 points.push({date:b.date,equity:rd(eq)});
 }
 let yrs=ids.length/252,cagr=Math.pow(last/initial,1/yrs)-1,avg=mean(rets),sd=Math.sqrt(mean(rets.map(x=>(x-avg)**2)));
 let sample=points.filter((p,i)=>i===0||i===points.length-1||points[i+1].date.slice(0,7)!==p.date.slice(0,7));
 return {sessions:ids.length,net:rd(last-initial),returnPct:rd((last/initial-1)*100),cagr:rd(cagr*100),drawdown:rd(dd*100),sharpe:sd?rd(avg/sd*Math.sqrt(252)):null,exposure:rd(100*days/ids.length),entries,transactions:turns,points:sample,finalEquity:rd(last)};
 }
 let strategies=rules.map(r=>({id:r.id,name:r.name,rule:r.rule,development:run(r,"2014-01-01","2021-12-31"),evaluation:run(r,"2022-01-01","2026-07-13")}));
 return {version:1,primary:"core",symbol:"QQQ",archiveThrough:bars.at(-1).date,source:"Public third-party QQQ-Data archive; not independently audited",sourceUrl:"https://github.com/jameswdonoghue/QQQ-Data/blob/main/QQQ.csv",start:10000,development:"2014-01-01 to 2021-12-31",evaluation:"2022-01-01 to 2026-07-13",method:"Adjusted close and adjusted open (raw open multiplied by same-session adjustment factor), fractional shares, 0.05% friction per side, no cash interest, no leverage, weekly decisions from prior completed close executed at next regular open, independent $10,000 resets for each segment. Daily mark-to-market, including open positions at period end, no forced liquidation. Sharpe uses zero cash-rate approximation. Monthly chart sampling; drawdown calculated from daily equity. These periods were previously available to the researcher; evaluation is a retrospective chronological comparison, not blind out-of-sample or proof. The primary rule was specified before this run; no optimization or selection using these results.",strategies};
}
