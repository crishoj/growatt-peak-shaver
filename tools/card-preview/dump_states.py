"""Dump the latest state + attributes of the entities the cards use, as JSON (run inside the HA container).
Usage: python3 dump_states.py > states.json"""
import json
import sqlite3

c = sqlite3.connect("file:/config/home-assistant_v2.db?mode=ro", uri=True)
q = """select m.entity_id, s.state, a.shared_attrs, s.last_updated_ts
       from states s join states_meta m on s.metadata_id = m.metadata_id
       left join state_attributes a on s.attributes_id = a.attributes_id
       where s.state_id in (select max(state_id) from states group by metadata_id)"""
prefixes = ("sensor.electricity_price", "sensor.battery_", "input_select.battery_", "input_datetime.battery_",
            "counter.battery_", "input_text.battery_", "sensor.growatt_")
out = {}
for e, st, attrs, ts in c.execute(q):
    if e.startswith(prefixes):
        out[e] = {"entity_id": e, "state": st, "attributes": json.loads(attrs or "{}"), "last_updated": str(ts)}
print(json.dumps(out))
