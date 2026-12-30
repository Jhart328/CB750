import csv, datetime as dt, io, json, math, os, random, statistics as st, urllib.request, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
SYMBOLS = "SPY QQQ IWM DIA AAPL MSFT NVDA AMZN GOOGL META TSLA AMD AVGO JPM XOM COST WMT SMH GLD TLT".split()
RULES = {"Trend pullback":(10,1.5,3), "Range breakout":(20,2,4), "Oversold recovery":(10,1.5,2.25)}
def features(rows,i):
    if i<60:return 0,[]
    w=rows[i-59:i+1]; c=[b[3] for b in w]; p=c[-1]; v=[b[4] for b in w]
    a=st.mean(max(w[j][1]-w[j][2],abs(w[j][1]-c[j-1]),abs(w[j][2]-c[j-1])) for j in range(46,60))
    m20=st.mean(c[-20:]);m50=st.mean(c[-50:]);d=[c[j]-c[j-1] for j in range(46,60)]; g=sum(max(0,x) for x in d); l=sum(max(0,-x) for x in d);rsi=100*g/(g+l) if g+l else 50
    rules=[]
    if m20>m50 and p>m50 and abs(p-m20)<=.7*a and p>c[-2]:rules.append("Trend pullback")
    if p>max(b[1] for b in w[-21:-1]) and v[-1]>1.2*st.mean(v[-21:-1]):rules.append("Range breakout")
    if rsi<35 and p>c[-2] and p>m50-3*a:rules.append("Oversold recovery")
    return a,rules
def stats(t):
    return {"n":len(t),"win":round(100*sum(x>0 for x in t)/len(t),1) if t else None,"mean_r":round(st.mean(t),3) if t else None}
def scan(data,mode):
    signals=[]; perf=[]; coverage=[]
    for s, pairs in data.items():
        rows=[b for date,b in pairs]
        if len(rows)<250:continue
        coverage.append({"symbol":s,"bars":len(rows),"date":pairs[-1][0]})
        split=int(len(rows)*.7); f=[features(rows,i) for i in range(len(rows))]
        for name,(h,sm,tm) in RULES.items():
            train=[]; test=[]; nxt=60
            for i in range(60,len(rows)-h):
                a,rs=f[i]
                if i<nxt or name not in rs or a<=0 or (i<split and i+h>=split):continue
                en=rows[i+1][0]; stop=en-sm*a; target=en+tm*a
                if stop<=0:continue
                ex=rows[i+h][3]; k=i+h
                for j in range(i+1,i+h+1):
                    o,hi,lo,c,v=rows[j]
                    if o<=stop:ex=o;k=j;break
                    if lo<=stop:ex=stop;k=j;break
                    if hi>=target:ex=target;k=j;break
                nxt=k+1
                (train if i<split else test).append((ex-en-en*.001)/(sm*a))
            tr,te=stats(train),stats(test)
            perf.append({"symbol":s,"rule":name,"train":tr,"test":te})
            a,rs=f[-1]; price=rows[-1][3]
            if name in rs and a>0 and price-sm*a>0:
                passed=tr["n"]>=20 and te["n"]>=20 and tr["mean_r"]>0 and te["mean_r"]>0
                signals.append({"symbol":s,"rule":name,"date":pairs[-1][0],"reference":round(price,2),"stop":round(price-sm*a,2),"target":round(price+tm*a,2),"atr":round(a,4),"sm":sm,"tm":tm,"horizon":h,"train":tr,"test":te,"passed":passed})
    signals.sort(key=lambda s:(s["passed"],s["test"]["mean_r"] if s["test"]["mean_r"] is not None else -999),reverse=True)
    return {"mode":mode,"generated":dt.datetime.now(dt.timezone.utc).isoformat(),"coverage":coverage,"signals":signals,"performance":perf}
def demo():
    rng=random.Random(41); out={}
    for s in ("DEMO-A","DEMO-B","DEMO-C","DEMO-D"):
        p=100; day=dt.date(2019,1,2); bars=[]
        while len(bars)<1600:
            if day.weekday()<5:
                o=p*math.exp(rng.gauss(0,.004));p=o*math.exp(rng.gauss(.0005+math.sin(len(bars)/90)*.0007,.014));bars.append((str(day),(o,max(o,p)*(1+abs(rng.gauss(0,.007))),min(o,p)*(1-abs(rng.gauss(0,.007))),p,rng.randint(400000,3000000))))
            day+=dt.timedelta(days=1)
        out[s]=bars
    return out
def parse_csv(raw):
    out={}
    for r in csv.DictReader(io.StringIO(raw)):
        s=r["symbol"].strip().upper(); date=dt.date.fromisoformat(r["date"][:10]); vals=tuple(float(r[k]) for k in ("open","high","low","close","volume"))
        if not s or len(s)>20 or not all(math.isfinite(v) for v in vals) or min(vals[:4])<=0 or vals[4]<0 or vals[1]<max(vals[:4]) or vals[2]>min(vals[:4]):raise ValueError("Invalid row")
        if date>=dt.datetime.now(dt.timezone.utc).date():continue
        out.setdefault(s,{})[str(date)]=vals
        if len(out)>50:raise ValueError("Maximum 50 symbols")
    return {s:sorted(b.items()) for s,b in out.items()}
def alpaca(key,secret):
    out={};page=None; end=dt.datetime.now(dt.timezone.utc).date()-dt.timedelta(days=1)
    for _ in range(20):
        q={"symbols":",".join(SYMBOLS),"timeframe":"1Day","start":str(end-dt.timedelta(days=2190)),"end":str(end)+"T23:59:59Z","limit":10000,"adjustment":"all","feed":"iex"}
        if page:q["page_token"]=page
        req=urllib.request.Request("https://data.alpaca.markets/v2/stocks/bars?"+urllib.parse.urlencode(q),headers={"APCA-API-KEY-ID":key,"APCA-API-SECRET-KEY":secret})
        with urllib.request.urlopen(req,timeout=25) as resp: data=json.load(resp)
        for s,bs in data.get("bars",{}).items():
            for b in bs:out.setdefault(s,{})[b["t"][:10]]=tuple(b[k] for k in ("o","h","l","c","v"))
        page=data.get("next_page_token")
        if not page:break
    else:raise ValueError("Data pagination limit reached")
    return {s:sorted(b.items()) for s,b in out.items()}
DEMO=scan(demo(),"synthetic demo")
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def send(self,status,body,kind="application/json"):
        if not isinstance(body,bytes):body=json.dumps(body,allow_nan=False).encode()
        self.send_response(status);self.send_header("Content-Type",kind);self.send_header("Cache-Control","no-store");self.send_header("X-Content-Type-Options","nosniff");self.send_header("Referrer-Policy","no-referrer");self.send_header("X-Frame-Options","DENY");self.send_header("Content-Length",str(len(body)));self.end_headers();self.wfile.write(body)
    def do_GET(self):
        if self.path=="/healthz":return self.send(200,{"ok":True})
        if self.path=="/api/demo":return self.send(200,DEMO)
        if self.path=="/":return self.send(200,Path(__file__).with_name("index.html").read_bytes(),"text/html; charset=utf-8")
        self.send(404,{"error":"Not found"})
    def do_POST(self):
        if self.path not in ("/api/csv","/api/scan"):return self.send(404,{"error":"Not found"})
        try:
            n=int(self.headers.get("Content-Length","0"))
            if not 0<n<=5000000 or self.headers.get("Content-Type","").split(";")[0]!="application/json":raise ValueError("Invalid request")
            b=json.loads(self.rfile.read(n))
            if self.path=="/api/csv":data=parse_csv(b["csv"]);mode="user CSV"
            else:
                key=str(b["key"]);secret=str(b["secret"])
                if not key.startswith("PK") or not secret or len(key)>200 or len(secret)>200:raise ValueError("Use paper data credentials")
                data=alpaca(key,secret);mode="Alpaca IEX daily"
            result=scan(data,mode)
            if not result["coverage"]:raise ValueError("At least 250 completed daily bars per symbol required")
            self.send(200,result)
        except urllib.error.HTTPError as e:self.send(400,{"error":"Market data provider rejected the request (HTTP "+str(e.code)+"). Check paper data access."})
        except Exception:self.send(400,{"error":"Scan failed. Check data format, credentials, coverage or provider availability."})
if __name__=="__main__":ThreadingHTTPServer(("0.0.0.0",int(os.environ.get("PORT","10000"))),Handler).serve_forever()
