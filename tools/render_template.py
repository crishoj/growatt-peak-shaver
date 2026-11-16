"""Render a template from a package against live states, in a throwaway HomeAssistant instance.

Run inside the HA container (does not touch the running instance):
    python3 render_template.py states.json packages/battery_control.yaml plans [--now 2026-11-16T16:20]

Arguments: a states dump (tools/card-preview/dump_states.py), the package file, and the name of a
`variables:` entry in a trigger-based template (e.g. `plans`). Prints the rendered result as JSON.
"""
import argparse
import asyncio
import json
from datetime import datetime
from unittest.mock import patch
from zoneinfo import ZoneInfo

import yaml
from homeassistant.core import HomeAssistant
from homeassistant.helpers.template import Template
from homeassistant.util import dt as dt_util

TZ = "Europe/Copenhagen"


class Loader(yaml.SafeLoader):
    pass


Loader.add_constructor("!secret", lambda loader, node: "secret")


def find_variable(pkg, name):
    for block in pkg.get("template", []):
        for step in block.get("action", []):
            if name in step.get("variables", {}):
                return step["variables"][name]
    raise SystemExit(f"variable {name!r} not found")


async def main(args):
    states = json.load(open(args.states))
    pkg = yaml.load(open(args.package), Loader=Loader)
    source = find_variable(pkg, args.variable)

    hass = HomeAssistant("/tmp/render-template")
    await hass.config.async_set_time_zone(TZ)
    for entity_id, s in states.items():
        hass.states.async_set(entity_id, s["state"], s["attributes"])

    tpl = Template(source, hass)
    if args.now:
        fake = datetime.fromisoformat(args.now).replace(tzinfo=ZoneInfo(TZ))
        with patch.object(dt_util, "now", lambda tz=None: fake):
            result = tpl.async_render(parse_result=True)
    else:
        result = tpl.async_render(parse_result=True)
    print(json.dumps(result, indent=1, default=str))
    await hass.async_stop(force=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("states")
    ap.add_argument("package")
    ap.add_argument("variable")
    ap.add_argument("--now", help="pretend the current local time is this (ISO, no zone)")
    asyncio.run(main(ap.parse_args()))
