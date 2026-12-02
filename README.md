# growatt-peak-shaver

Local Modbus control for a Growatt SPH hybrid inverter: charge the battery when power is cheap,
use it during the grid's evening peak. Home Assistant on a Raspberry Pi with a touchscreen.

Shifts household consumption out of the grid's peak hours (17–21 in Denmark) by charging the
battery when power is cheap — good for the bill, and a small contribution to balancing the grid.

> ⚠️ **This writes to a live inverter.** Tested only on a Growatt **SPH 10000TL3 BH-UP** with
> 3× ARK 2.5H-A1 battery modules. Use at your own risk.

<img width="964" height="441" alt="image" src="https://github.com/user-attachments/assets/aa0319b1-ee4d-4c9f-a6d7-18d82ec93252" />



*Full documentation (setup, register map, findings) is coming.*

## Layout

| Path | What |
|---|---|
| `homeassistant/config/packages/` | Modbus sensors, prices + tariffs, battery planner/control, peak-shaving tracker |
| `homeassistant/config/www/battery-plan-card.js` | Dashboard cards: plan graph and plan text |
| `homeassistant/config/kiosk.yaml` | Touchscreen dashboard |
| `pi/` | Kiosk browser launcher, labwc + kanshi config, WiFi watchdog, persistent journal |
| `tools/` | `hastate.py` (inspect HA state), `write_test.sh` (controlled inverter write test) |
| `deploy.sh` | Copy to the Pi, validate, restart, verify |

## License

MIT
