"""Print latest HA states (and recent logbook entries) from the recorder DB, read-only.
Usage (inside the HA container): python3 /tmp/hastate.py [entity_substring ...]"""
import sqlite3
import sys
from datetime import date

TODAY = date.today().isoformat()


def when(t):
    """Time only for today; full date otherwise, so a long-dead entity doesn't look current."""
    return t[11:] if t.startswith(TODAY) else t

c = sqlite3.connect("file:/config/home-assistant_v2.db?mode=ro", uri=True)
pats = sys.argv[1:] or ["battery_", "growatt_battery_first", "growatt_ac_charge"]
q = """select m.entity_id, s.state, datetime(s.last_updated_ts, 'unixepoch', 'localtime')
       from states s join states_meta m on s.metadata_id = m.metadata_id
       where s.state_id in (select max(state_id) from states group by metadata_id)
       order by m.entity_id"""
for e, st, t in c.execute(q):
    if any(p in e for p in pats):
        print(f"{when(t):>19s}  {e:52s} {st}")
print("-- logbook")
q2 = """select datetime(time_fired_ts, 'unixepoch', 'localtime'), shared_data from events e
        join event_data d on e.data_id = d.data_id join event_types t on e.event_type_id = t.event_type_id
        where t.event_type = 'logbook_entry' order by time_fired_ts desc limit 6"""
for t, d in c.execute(q2):
    print(when(t), d)
