"""Back-fill the savings sensors from recorder history (one-off; see savings.yaml for the live definitions).

  compute  — read-only: hourly grid-charged kWh, charge cost and discharge value from the recorded
             power/price history up to the moment the savings sensors were created; prints totals.
  apply    — with Home Assistant STOPPED: prepend those hours to the long-term statistics of the
             cumulative sensors (shifting the newer rows so the series stays continuous) and seed the
             sensors' restore state so their live values include the back-filled totals.

Definitions (same as savings.yaml):
  grid charge = max(0, battery charge − PV)        (solar charging counts as free)
  value       = min(battery discharge, house load) × price   (battery power sold to the grid isn't valued
                at the import price)
  cost        = grid charge × price;  saving = value − cost

Usage on the Pi (paths are the defaults):
  sudo python3 -I backfill_savings.py compute --until 2026-11-16T21:50:48
  sudo docker stop homeassistant && sudo python3 -I backfill_savings.py apply --until ... && sudo docker start homeassistant
"""
import argparse
import json
import os
import sqlite3
import time
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

_HOME = Path(f"/home/{os.environ['SUDO_USER']}") if os.environ.get("SUDO_USER") else Path.home()
CONFIG = os.environ.get("HA_CONFIG", str(_HOME / "homeassistant/config"))
DB = f"{CONFIG}/home-assistant_v2.db"
RESTORE = f"{CONFIG}/.storage/core.restore_state"
TZ = ZoneInfo("Europe/Copenhagen")

SRC = {
    "charge": "sensor.growatt_battery_charge_power",
    "pv": "sensor.growatt_pv_power",
    "discharge": "sensor.growatt_battery_discharge_power",
    "house": "sensor.growatt_house_consumption",
    "price": "sensor.electricity_price",
}
TOTALS = {  # statistic/entity id -> key in the hourly rows
    "sensor.battery_grid_charge_energy": "grid_kwh",
    "sensor.battery_grid_charge_cost_total": "cost",
    "sensor.battery_discharge_value_total": "value",
    "sensor.battery_saving_total": "saving",
}


def series(c, entity, until_ts):
    q = """select s.last_updated_ts, s.state from states s join states_meta m on s.metadata_id = m.metadata_id
           where m.entity_id = ? and s.last_updated_ts < ? order by s.last_updated_ts"""
    out = []
    for ts, st in c.execute(q, (entity, until_ts)):
        try:
            out.append((ts, float(st)))
        except (TypeError, ValueError):
            out.append((ts, None))
    return out


def compute(until_ts):
    c = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    data = {k: series(c, e, until_ts) for k, e in SRC.items()}
    start = max(data["price"][0][0], data["charge"][0][0])  # need both prices and battery data
    # merge all change points; integrate piecewise-constant (left) between them
    points = sorted({ts for s in data.values() for ts, _ in s if start <= ts < until_ts} | {start, until_ts})
    idx = {k: 0 for k in data}
    cur = {k: None for k in data}
    hourly = defaultdict(lambda: {"grid_kwh": 0.0, "cost": 0.0, "value": 0.0})
    for a, b in zip(points, points[1:]):
        for k, s in data.items():
            while idx[k] < len(s) and s[idx[k]][0] <= a:
                cur[k] = s[idx[k]][1]
                idx[k] += 1
        if None in (cur["price"], cur["charge"], cur["discharge"]):
            continue
        # split the interval at hour boundaries
        t = a
        while t < b:
            h = datetime.fromtimestamp(t, TZ).replace(minute=0, second=0, microsecond=0)
            nxt = min(b, (h + timedelta(hours=1)).timestamp())
            dt_h = (nxt - t) / 3600
            grid_kw = max(0.0, cur["charge"] - (cur["pv"] or 0)) / 1000
            use_kw = min(cur["discharge"], cur["house"] if cur["house"] is not None else cur["discharge"]) / 1000
            row = hourly[h.timestamp()]
            row["grid_kwh"] += grid_kw * dt_h
            row["cost"] += grid_kw * dt_h * cur["price"]
            row["value"] += use_kw * dt_h * cur["price"]
            t = nxt
    rows = []
    for ts in sorted(hourly):
        r = hourly[ts]
        r["saving"] = r["value"] - r["cost"]
        rows.append({"start_ts": ts, **{k: round(v, 4) for k, v in r.items()}})
    return rows


def summarize(rows):
    days = defaultdict(lambda: defaultdict(float))
    for r in rows:
        d = datetime.fromtimestamp(r["start_ts"], TZ).strftime("%Y-%m-%d")
        for k in ("grid_kwh", "cost", "value", "saving"):
            days[d][k] += r[k]
    for d, v in days.items():
        print(f"{d}: grid charge {v['grid_kwh']:.2f} kWh  cost {v['cost']:.2f}  value {v['value']:.2f}  saving {v['saving']:.2f} DKK")
    return days


def apply(rows, days):
    totals = {k: round(sum(r[k] for r in rows), 3) for k in ("grid_kwh", "cost", "value", "saving")}
    c = sqlite3.connect(DB)
    now = time.time()
    for stat_id, key in TOTALS.items():
        meta = c.execute("select id from statistics_meta where statistic_id = ?", (stat_id,)).fetchone()
        if not meta:
            raise SystemExit(f"no statistics metadata for {stat_id} yet — wait for HA's hourly compile")
        mid = meta[0]
        first = c.execute("select min(start_ts) from statistics where metadata_id = ?", (mid,)).fetchone()[0]
        tot = totals[key]
        # shift existing rows, then prepend the back-filled hours (cumulative state/sum)
        c.execute("update statistics set state = state + ?, sum = sum + ? where metadata_id = ?", (tot, tot, mid))
        c.execute("update statistics_short_term set state = state + ?, sum = sum + ? where metadata_id = ?", (tot, tot, mid))
        # never write the current hour (HA compiles it itself; a duplicate start_ts would collide) —
        # its share is still in `tot`, so HA's next sum (prev sum + state change) stays continuous
        this_hour = datetime.now(TZ).replace(minute=0, second=0, microsecond=0).timestamp()
        cum = 0.0
        for r in rows:
            cum += r[key]
            if r["start_ts"] >= this_hour or (first is not None and r["start_ts"] >= first):
                continue
            c.execute("insert into statistics (created_ts, metadata_id, start_ts, state, sum) values (?, ?, ?, ?, ?)",
                      (now, mid, r["start_ts"], round(cum, 4), round(cum, 4)))
        print(f"{stat_id}: +{tot} (prepended up to first live row)")
    c.commit()

    # restore state: live values continue from the back-filled totals
    rs = json.load(open(RESTORE))
    dec = lambda v: {"__type": "<class 'decimal.Decimal'>", "decimal_str": str(round(v, 3))}
    today = datetime.now(TZ).strftime("%Y-%m-%d")
    yesterday = (datetime.now(TZ) - timedelta(days=1)).strftime("%Y-%m-%d")
    month = datetime.now(TZ).strftime("%Y-%m")
    month_saving = sum(v["saving"] for d, v in days.items() if d.startswith(month))
    for x in rs["data"]:
        e = x["state"]["entity_id"]
        ed = x.get("extra_data") or {}
        if e in TOTALS and e != "sensor.battery_saving_total":
            live = float(x["state"]["state"]) if x["state"]["state"] not in ("unknown", "unavailable") else 0.0
            v = live + totals[TOTALS[e]]
            x["state"]["state"] = str(round(v, 3))
            ed["native_value"] = dec(v)
            ed["last_valid_state"] = str(round(v, 3))
        elif e == "sensor.battery_saving_daily":
            v = days.get(today, {}).get("saving", 0.0)
            x["state"]["state"] = str(round(v, 2))
            ed["native_value"] = dec(v)
            ed["last_period"] = str(round(days.get(yesterday, {}).get("saving", 0.0), 2))
        elif e == "sensor.battery_saving_monthly":
            x["state"]["state"] = str(round(month_saving, 2))
            ed["native_value"] = dec(month_saving)
        x["extra_data"] = ed
    json.dump(rs, open(RESTORE, "w"))
    print("restore state seeded:", totals, "| month saving", round(month_saving, 2))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["compute", "apply"])
    ap.add_argument("--until", required=True, help="local time the savings sensors went live, e.g. 2026-11-16T21:50:48")
    a = ap.parse_args()
    until_ts = datetime.fromisoformat(a.until).replace(tzinfo=TZ).timestamp()
    rows = compute(until_ts)
    days = summarize(rows)
    if a.cmd == "apply":
        apply(rows, days)
