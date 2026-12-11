# growatt-peak-shaver

Local Modbus control for a Growatt SPH hybrid inverter: charge the battery when power is cheap,
use it during the grid's evening peak. Home Assistant on a Raspberry Pi with a touchscreen.

Shifts household consumption out of the grid's peak hours (17–21 in Denmark) by charging the
battery when power is cheap — good for the bill, and a small contribution to balancing the grid.

> ⚠️ **This writes to a live inverter.** Tested only on a Growatt **SPH 10000TL3 BH-UP** with
> 3× ARK 2.5H-A1 battery modules. Use at your own risk.

<img width="964" height="441" alt="Battery plan dashboard" src="https://github.com/user-attachments/assets/aa0319b1-ee4d-4c9f-a6d7-18d82ec93252" />

## How it works

- **Local RS485 Modbus RTU** (inverter port `485-3`, 9600 8N1) — no Growatt cloud dependency, keeps controlling the battery even if WiFi drops. Growatt cloud "AI Schedule" must be turned off.
- **Two-flag inverter control + hardware failsafe:** Only holding registers `1102` (Battery First slot 1 enable) and `1092` (AC charge enable) are toggled; slot 1's time registers (`1100`/`1101`, e.g. `00:00–17:00`) are left alone because time writes apply unreliably on this inverter. If the Pi goes down, the inverter automatically drops back to Load First at 17:00 and discharges through the peak.
- **Quarter-hourly planner:**
  - Picks the highest-average contiguous ~3 h evening discharge block (starting `≤ 17:00`, staying at `17:00` unless starting earlier beats `17:00–20:00` by `> 0.05 kr/kWh`).
  - Picks the cheapest contiguous grid-charge block inside the Battery First window, sized to what the battery is missing now (skipped when full or when the spread doesn't cover round-trip loss + margin).
  - Holds the battery whenever the current price is below the peak threshold, with hysteresis to avoid flapping.
- **Safety guardrails:** Daily inverter write budget (pauses automatic control at 12 writes/day if something external fights the settings), 6-hour auto-expiry on manual overrides, and persistent spot-price caching across restarts and API rate limits.

## Dashboard

Self-contained custom Lovelace cards in `homeassistant/config/www/battery-plan-card.js` — **no HACS required**, supports **Danish and English** (`language: da | en`), and adapts between an 800×480 touchscreen kiosk and portrait phones (`< 600 px`).

Four tabs in `kiosk.yaml` (each fits 800×480 without scrolling):

- **Nu** — live status line, price & expected-SOC graph, mode buttons (`Automatisk`, `Brug batteriet`, `Gem strømmen`, `Lad op nu`), and plain-language plan + expected saving
- **Historik** — peak-shaved kWh totals, 24 h battery SOC, and house load vs. grid import
- **Besparelse** — daily/monthly/total savings, finished-days savings bar chart, and daily grid-charged kWh
- **Priser** — next 24 h hourly prices with planned charge (`⚡`) and discharge (`🔋`) markers

## Adapting to your setup

1. **Secrets:** Copy `homeassistant/config/secrets.yaml.example` to `~/homeassistant/config/secrets.yaml` on the Pi and fill in `growatt_serial_port`, `kiosk_user_id`, and `support_contact` (optionally add `ha_token` to let `deploy.sh` reload card JS changes without restarting HA).
2. **Prices & tariffs:** `homeassistant/config/packages/prices.yaml` fetches 15-min day-ahead prices (`DayAheadPrices`) and hourly grid/system tariffs + `elafgift` (`DatahubPricelist`) from Energinet's open API, then adds 25% VAT. Update the price area (`DK1`), grid operator GLN (`5790001089030`), and tariff code (`CD`) for your region/grid company.
3. **Battery sizing:** Adjust `cap` (`6.5` kWh usable), `pw` (`4.0` kW charge), `house_kw` (`2.0` kW), and `eff` (`0.85`) in `battery_control.yaml` and the matching `DEFAULTS` in `battery-plan-card.js`.
4. **Hardware:** Tested with a Growatt SPH 10000TL3 BH-UP, 3× ARK 2.5H-A1, a USB-to-RS485 (FTDI) adapter on port `485-3`, and a Raspberry Pi running Home Assistant in Docker (touchscreen optional).
5. **Deploy:** `./deploy.sh [host]` copies the tracked files, validates the HA config (rolling back on error), restarts HA, reloads the kiosk browser, and prints live states.
6. **Remote phone access (optional):** `homeassistant/compose.yaml` includes an optional `cloudflared` service (`profiles: [tunnel]`) on a dedicated bridge IP (`172.30.0.2`, gateway `172.30.0.1`) so tunnel traffic never arrives from `127.0.0.1` and cannot match the kiosk's `trusted_networks` auto-login. To enable it, copy `homeassistant/.env.example` to `~/homeassistant/.env` on the Pi with your Cloudflare Tunnel token, point the tunnel's Published application route at `http://172.30.0.1:8123`, gate the hostname with a Cloudflare **mTLS client certificate** (ECC) + WAF Block rule, and enable **Trust X-Forwarded-For** for `172.30.0.2` only under HA **Settings → System → Network → HTTP server → Reverse proxy**. Import the `.p12` bundle into the Home Assistant Companion app and set `Strøm` as the default dashboard for a non-admin user.
7. **Update notice (optional):** HA in Docker never shows core updates under Settings → Updates. Add the **Version** integration in the UI (source "Docker Hub", channel "stable"); `packages/updates.yaml` then raises a notification when a new stable image is out. Adjust its entity ids if your device's area differs.

## Layout

| Path | What |
|---|---|
| `homeassistant/config/packages/` | Modbus sensors (`growatt.yaml`), prices & tariffs (`prices.yaml`), planner & inverter control (`battery_control.yaml`), peak-shaving & savings trackers (`peak_shaving.yaml`, `savings.yaml`), HA update notice (`updates.yaml`) |
| `homeassistant/config/www/battery-plan-card.js` | Custom cards: full panel, plan graph, plan text, live status line, mode buttons (no HACS) |
| `homeassistant/config/kiosk.yaml` | Four-tab touchscreen & phone dashboard (`Nu`, `Historik`, `Besparelse`, `Priser`) |
| `pi/` | Kiosk browser launcher, `labwc` + `kanshi` config, WiFi watchdog, persistent `journald` |
| `tools/` | `hastate.py` (inspect HA state), `render_template.py` (offline Jinja test), `card-preview/` (local card preview), `write_test.sh` (controlled inverter write test), `screenshot.sh` |
| `deploy.sh` | Copy to the Pi, validate config, restart HA, verify states |

## License

MIT
