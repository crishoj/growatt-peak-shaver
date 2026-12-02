"""One-off: give sensor.battery_saving_closed_days the hourly statistics of sensor.battery_saving_total
up to local midnight today, so the per-day savings chart keeps its finished days.
Run on the Pi with Home Assistant STOPPED:  sudo python3 -I seed_closed_days.py [--dry-run]"""
import os
import sqlite3
import sys
import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

_HOME = Path(f"/home/{os.environ['SUDO_USER']}") if os.environ.get("SUDO_USER") else Path.home()
DB = os.environ.get("HA_DB", str(_HOME / "homeassistant/config/home-assistant_v2.db"))
SRC, DST = "sensor.battery_saving_total", "sensor.battery_saving_closed_days"
midnight = datetime.now(ZoneInfo("Europe/Copenhagen")).replace(hour=0, minute=0, second=0, microsecond=0).timestamp()

c = sqlite3.connect(DB)
src = c.execute("select * from statistics_meta where statistic_id=?", (SRC,)).fetchone()
cols = [r[1] for r in c.execute("pragma table_info(statistics_meta)")]
meta = dict(zip(cols, src))
dst = c.execute("select id from statistics_meta where statistic_id=?", (DST,)).fetchone()
if dst and c.execute("select count(*) from statistics where metadata_id=?", (dst[0],)).fetchone()[0]:
    sys.exit(f"{DST} already has statistics — refusing")
if not dst:
    meta.pop("id")
    meta["statistic_id"] = DST
    cur = c.execute(f"insert into statistics_meta ({','.join(meta)}) values ({','.join('?' * len(meta))})", list(meta.values()))
    dst_id = cur.lastrowid
else:
    dst_id = dst[0]
rows = c.execute("""select start_ts, mean, mean_weight, min, max, last_reset_ts, state, sum from statistics
                    where metadata_id=? and start_ts < ? order by start_ts""", (src[0], midnight)).fetchall()
now = time.time()
c.executemany("""insert into statistics (created_ts, metadata_id, start_ts, mean, mean_weight, min, max, last_reset_ts, state, sum)
                 values (?,?,?,?,?,?,?,?,?,?)""", [(now, dst_id, *r) for r in rows])
print(f"{DST}: meta id {dst_id}, {len(rows)} rows, last {datetime.fromtimestamp(rows[-1][0])} state {rows[-1][6]}")
if "--dry-run" in sys.argv:
    c.rollback()
    print("dry run — rolled back")
else:
    c.commit()
