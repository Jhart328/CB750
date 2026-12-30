# QuantEdge | QuantConnect cloud Research notebook (not a live algorithm)
# Copy into a Research notebook cell. No broker connection or orders.
# Independent vendor check of the fixed ETF rotation hypothesis, NOT a recommendation.
from AlgorithmImports import *
from datetime import datetime
import pandas as pd
import numpy as np

UNIVERSE = ["SPY","QQQ","IWM","EFA","EEM","EWJ","GLD","TLT","XLE","XLV"]
START, END = datetime(2016,1,1), datetime(2026,12,30)
PERIODS = [("Full","2017-01-01","2026-12-29"),
           ("Earlier","2017-01-01","2021-12-31"),
           ("Later","2022-01-01","2026-12-29")]

def load():
    qb = QuantBook()
    opens, closes = {}, {}
    for ticker in UNIVERSE:
        asset = qb.add_equity(ticker, Resolution.DAILY, fill_forward=False,
                              data_normalization_mode=DataNormalizationMode.ADJUSTED)
        bars = list(qb.history[TradeBar](asset.symbol, START, END, Resolution.DAILY,
                    fill_forward=False, data_normalization_mode=DataNormalizationMode.ADJUSTED))
        # TradeBar.Time is the start of the exchange-local daily bar; do not use
        # the pandas History EndTime (which can be next midnight).
        dates = pd.DatetimeIndex([pd.Timestamp(b.time).normalize() for b in bars])
        if len(dates) != 2763 or dates.has_duplicates or not dates.is_monotonic_increasing:
            raise ValueError(f"{ticker}: expected 2763 unique ordered sessions; check data availability")
        if str(dates[0].date()) != "2016-01-04" or str(dates[-1].date()) != "2026-12-29":
            raise ValueError(f"{ticker}: session boundaries do not match reference run")
        opens[ticker] = pd.Series([float(b.open) for b in bars], index=dates)
        closes[ticker] = pd.Series([float(b.close) for b in bars], index=dates)
    op, cl = pd.DataFrame(opens), pd.DataFrame(closes)
    if len(op) != 2763 or not op.index.equals(cl.index) or op.isna().any().any() or cl.isna().any().any():
        raise ValueError("Incomplete aligned data; no simulation")
    if not np.isfinite(op.values).all() or not np.isfinite(cl.values).all() or (op<=0).any().any() or (cl<=0).any().any():
        raise ValueError("Invalid price observations")
    return op,cl

def simulate(op,cl,start,end,fee=0.001,benchmark=False):
    cash, units, prev_month, fees = 10000., np.zeros(len(UNIVERSE)), None, 0.
    rows = []
    o,c=op.to_numpy(),cl.to_numpy()
    for i,d in enumerate(cl.index):
        if i<252 or d<pd.Timestamp(start) or d>pd.Timestamp(end): continue
        month=d.to_period("M")
        if (not benchmark and month!=prev_month) or (benchmark and not rows):
            if benchmark:
                selected=[0]
            else:
                momentum=c[i-21]/c[i-252]-1
                avg=c[i-200:i].mean(axis=0)
                selected=sorted([j for j in range(len(UNIVERSE)) if momentum[j]>0 and c[i-1,j]>avg[j]],key=lambda j:(-momentum[j],UNIVERSE[j]))[:3]
            before=cash+float(units@o[i])
            next_units=np.zeros_like(units)
            for j in selected:
                next_units[j]=before*(1-2*fee)*(1 if benchmark else 1/3)/o[i,j]
            charge=fee*float(np.abs(next_units-units)@o[i])
            cash=before-float(next_units@o[i])-charge
            if cash < -1e-5: raise ValueError("Negative cash")
            units=next_units; fees+=charge; prev_month=month
        rows.append((d,cash+float(units@c[i])))
    if not rows: raise ValueError("No observations")
    curve=pd.Series(dict(rows),name="equity")
    peak=curve.cummax().clip(lower=10000)
    n=len(curve)
    return {"equity":round(curve.iloc[-1],2),
            "net":round(curve.iloc[-1]-10000,2),
            "annualized_pct":round(100*((curve.iloc[-1]/10000)**(252/n)-1),2),
            "max_drawdown_pct":round(100*(1-curve/peak).max(),2),
            "fees":round(fees,2),"sessions":n},curve

if __name__ == "__main__":
    op,cl=load()
    results,curves=[],{}
    for label,start,end in PERIODS:
        for model,fee,benchmark in [("Rotation",.001,False),("Stress",.002,False),("SPY",.001,True)]:
            summary,curve=simulate(op,cl,start,end,fee,benchmark)
            results.append({"period":label,"model":model,**summary})
            if label=="Full": curves[model]=curve
    display(pd.DataFrame(results))
    pd.DataFrame(curves).plot(title="Historical research only: starting $10,000")
# Not executed on QuantConnect yet. Vendor adjustments and fills may differ.
# No real orders. Don't optimize the model against the later comparison period.
