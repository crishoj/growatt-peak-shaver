// battery-plan-card — next-24h view of price, battery plan and expected battery level.
// Self-contained Lovelace card (no HACS). Reads:
//   sensor.electricity_price      attributes.prices = [{start, spot, total}, ...] (15-min, local time strings)
//   sensor.battery_plan           attributes.{profitable, charge_start, charge_end, peak_start, saving}
//   input_select.battery_mode     Automatisk | Brug batteriet | Gem strømmen | Lad op nu
//   input_datetime.battery_manual_until
//   sensor.growatt_battery_soc, sensor.growatt_battery_first_slot1_{start,end}_raw (inverter window)
// The state logic mirrors sensor.battery_desired_state in packages/battery_control.yaml.

const CAP_KWH = 6.5;        // usable kWh per 100 % SOC (measured)
const CHARGE_KW = 4.0;      // grid charge power (measured)
const HOUSE_KW = 2.0;       // typical winter consumption the battery covers in "normal"
const MIN_SOC = 10;
const QUARTER_H = 0.25;

const COLORS = {
  charge: "#43a047",   // ⚡ charging from grid
  use: "#fb8c00",      // 🔋 battery covers the house
  hold: "#90a4ae",     // 🔒 saving for later
  normal: "#cfd8dc",   // nothing special
  soc: "#fdd835",
  now: "#1e88e5",
};

const pad = (n) => String(n).padStart(2, "0");
const key = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
const parseLocal = (s) => new Date(s.replace(" ", "T"));

class BatteryPlanCard extends HTMLElement {
  setConfig(config) {
    this._config = { hours: 24, compact: false, summary: true, ...config };
  }

  getCardSize() {
    return 4;
  }

  getGridOptions() {
    return { columns: "full", rows: 4, min_rows: 3 };
  }

  set hass(hass) {
    this._hass = hass;
    const sig = ["sensor.electricity_price", "sensor.battery_plan", "input_select.battery_mode",
      "sensor.growatt_battery_soc", "input_datetime.battery_manual_until"]
      .map((e) => hass.states[e]?.last_updated).join("|") + "|" + new Date().getMinutes();
    if (sig === this._sig) return;
    this._sig = sig;
    this._render();
  }

  // What the inverter will be doing at time t (mirrors battery_desired_state + inverter window).
  _stateAt(t, ctx) {
    const h = t.getHours();
    const k = key(t);
    let mode = ctx.mode;
    if (mode !== "Automatisk" && ctx.manualUntil && t >= ctx.manualUntil) mode = "Automatisk";

    let want;
    if (mode === "Brug batteriet") want = "normal";
    else if (mode === "Gem strømmen") want = "hold";
    else if (mode === "Lad op nu") want = "charge";
    else if (!ctx.plan.profitable || (h >= 17 && h < 21)) want = "normal";
    else if (ctx.plan.charge_start <= k && k < ctx.plan.charge_end) want = "charge";
    else want = "hold";

    // hold/charge only act inside the inverter's Battery First window; outside it the battery is used.
    const m = h * 60 + t.getMinutes();
    const inWindow = m >= ctx.winStart && m <= ctx.winEnd;
    if (want !== "normal" && !inWindow) want = "normal";
    return want;
  }

  _render() {
    const hass = this._hass;
    if (!hass) return;
    const prices = hass.states["sensor.electricity_price"]?.attributes?.prices || [];
    const planAttr = hass.states["sensor.battery_plan"]?.attributes || {};
    const rawStart = Number(hass.states["sensor.growatt_battery_first_slot1_start_raw"]?.state ?? 256);
    const rawEnd = Number(hass.states["sensor.growatt_battery_first_slot1_end_raw"]?.state ?? 4352);
    const mu = hass.states["input_datetime.battery_manual_until"]?.state;
    const ctx = {
      mode: hass.states["input_select.battery_mode"]?.state || "Automatisk",
      manualUntil: mu && mu !== "unknown" ? parseLocal(mu) : null,
      plan: planAttr,
      winStart: Math.floor(rawStart / 256) * 60 + (rawStart % 256),
      winEnd: Math.floor(rawEnd / 256) * 60 + (rawEnd % 256),
    };

    const now = new Date();
    const q0 = new Date(now);
    q0.setMinutes(Math.floor(now.getMinutes() / 15) * 15, 0, 0);
    const from = key(q0);
    const quarters = prices.filter((p) => p.start >= from).slice(0, this._config.hours * 4);

    // Simulate expected SOC quarter by quarter.
    let soc = Number(hass.states["sensor.growatt_battery_soc"]?.state) || MIN_SOC;
    const rows = quarters.map((p) => {
      const t = parseLocal(p.start);
      let st = this._stateAt(t, ctx);
      const startSoc = soc;
      if (st === "charge") soc = Math.min(100, soc + (CHARGE_KW * QUARTER_H * 0.95 / CAP_KWH) * 100);
      else if (st === "normal") soc = Math.max(MIN_SOC, soc - (HOUSE_KW * QUARTER_H / CAP_KWH) * 100);
      // A full battery in "charge" is effectively holding; an empty one in "normal" isn't covering anything.
      let shown = st;
      if (st === "charge" && startSoc >= 100) shown = "hold";
      if (st === "normal") shown = startSoc > MIN_SOC + 0.5 ? "use" : "normal";
      return { t, price: p.total, state: shown, soc: startSoc };
    });

    // Summary (rough): cost of planned charging vs value of the energy used.
    let chargeKwh = 0, chargeCost = 0, useKwh = 0, useValue = 0;
    rows.forEach((r, i) => {
      const next = rows[i + 1]?.soc ?? r.soc;
      const d = ((next - r.soc) / 100) * CAP_KWH;
      if (r.state === "charge" && d > 0) { chargeKwh += d; chargeCost += d * r.price; }
      if (r.state === "use" && d < 0) { useKwh += -d; useValue += -d * r.price; }
    });

    this._draw(rows, { chargeKwh, chargeCost, useKwh, useValue, mode: ctx.mode });
  }

  _draw(rows, sum) {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const compact = this._config.compact;
    const W = 760, H = compact ? 150 : 230, L = 36, R = 34, T = 14, B = compact ? 22 : 34;
    const pw = W - L - R, ph = H - T - B;
    if (!rows.length) {
      this.shadowRoot.innerHTML = `<ha-card><div style="padding:16px">Ingen priser endnu.</div></ha-card>`;
      return;
    }
    const maxP = Math.max(...rows.map((r) => r.price)) * 1.08;
    const bw = pw / rows.length;
    const x = (i) => L + i * bw;
    const yP = (p) => T + ph - (p / maxP) * ph;
    const yS = (s) => T + ph - (s / 100) * ph;

    let bars = "", labels = "", grid = "";
    rows.forEach((r, i) => {
      const y = yP(r.price);
      bars += `<rect x="${x(i) + 0.4}" y="${y}" width="${Math.max(bw - 0.8, 0.5)}" height="${T + ph - y}" fill="${COLORS[r.state]}"/>`;
      if (r.t.getMinutes() === 0 && r.t.getHours() % 3 === 0) {
        labels += `<text x="${x(i)}" y="${H - B + 16}" class="ax" text-anchor="middle">${pad(r.t.getHours())}</text>`;
        grid += `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${T + ph}" class="grid"/>`;
      }
      if (r.t.getHours() === 0 && r.t.getMinutes() === 0 && i > 0) {
        grid += `<line x1="${x(i)}" x2="${x(i)}" y1="${T - 6}" y2="${T + ph}" class="midnight"/>`;
        labels += `<text x="${x(i) + 3}" y="${T + 2}" class="ax small">i morgen</text>`;
      }
    });
    // price axis
    for (const p of [0, 1, 2, 3, 4, 5].filter((v) => v <= maxP)) {
      grid += `<line x1="${L}" x2="${L + pw}" y1="${yP(p)}" y2="${yP(p)}" class="grid"/>`;
      labels += `<text x="${L - 5}" y="${yP(p) + 4}" class="ax" text-anchor="end">${p}</text>`;
    }
    // SOC axis + line
    for (const s of [0, 50, 100]) {
      labels += `<text x="${L + pw + 5}" y="${yS(s) + 4}" class="ax soc">${s}%</text>`;
    }
    const pts = rows.map((r, i) => `${x(i) + bw / 2},${yS(r.soc)}`).join(" ");
    const soc = `<polyline points="${pts}" fill="none" stroke="${COLORS.soc}" stroke-width="3" stroke-linejoin="round"/>`;
    const socNow = rows[0].soc;
    const now = `<line x1="${L}" x2="${L}" y1="${T - 6}" y2="${T + ph}" stroke="${COLORS.now}" stroke-width="1"/>
                 <circle cx="${L}" cy="${yS(socNow)}" r="4.5" fill="${COLORS.soc}" stroke="#8d7a00" stroke-width="1"/>
                 <text x="${L + 7}" y="${yS(socNow) - 6}" class="ax socnow">${Math.round(socNow)}%</text>
                 <text x="${L + 3}" y="${T + 2}" class="ax small" fill="${COLORS.now}">nu</text>`;
    const kr = (v) => v.toFixed(0);
    const net = sum.useValue - sum.chargeCost;
    const summary = sum.chargeKwh > 0.1
      ? `Lader ${sum.chargeKwh.toFixed(1)} kWh for ca. ${kr(sum.chargeCost)} kr · bruges når strømmen koster ca. ${kr(sum.useValue)} kr · gevinst ca. <b>${kr(net)} kr</b>`
      : sum.useKwh > 0.1
        ? `Batteriet dækker ca. ${sum.useKwh.toFixed(1)} kWh (værdi ca. ${kr(sum.useValue)} kr)`
        : `Ingen planlagt opladning`;

    this.shadowRoot.innerHTML = `
      <style>
        ha-card { padding: 12px 12px 8px; }
        .title { font-size: 1.15em; font-weight: 500; margin: 0 4px 6px; }
        svg { width: 100%; height: auto; display: block; }
        .ax { font: 11px sans-serif; fill: var(--secondary-text-color); }
        .small { font-size: 10px; }
        .soc { fill: #b59a00; }
        .socnow { font-weight: 600; fill: #8d7a00; font-size: 12px; }
        .grid { stroke: var(--divider-color); stroke-width: 0.6; }
        .midnight { stroke: var(--secondary-text-color); stroke-dasharray: 3 3; }
        .compact .legend { font-size: 0.72em; margin-top: 2px; }
        .compact .sum { font-size: 0.8em; margin: 0 0 0 auto; }
        .compact .foot { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
        .compact { padding: 6px 8px 6px; }
        .legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 6px 4px 2px; font-size: 0.85em; color: var(--secondary-text-color); }
        .sw { display: inline-block; width: 11px; height: 11px; border-radius: 2px; margin-right: 4px; vertical-align: -1px; }
        .sum { margin: 4px 4px 0; font-size: 0.9em; }
      </style>
      <ha-card class="${compact ? "compact" : ""}">
        ${compact ? "" : `<div class="title">Plan for de næste ${Math.round(rows.length / 4)} timer</div>`}
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
          ${grid}${bars}${soc}${now}${labels}
          <text x="${L - 30}" y="${T - 2}" class="ax small">kr/kWh</text>
        </svg>
        <div class="${compact ? "foot" : ""}">
        <div class="legend">
          <span><i class="sw" style="background:${COLORS.charge}"></i>Lader fra nettet</span>
          <span><i class="sw" style="background:${COLORS.use}"></i>Batteriet bruges</span>
          <span><i class="sw" style="background:${COLORS.hold}"></i>Gemmer strømmen</span>
          <span><i class="sw" style="background:${COLORS.normal}"></i>Tomt</span>
          <span><i class="sw" style="background:${COLORS.soc};height:3px;vertical-align:3px"></i>Forventet batteri %</span>
        </div>
        ${this._config.summary ? `<div class="sum">${summary}</div>` : ""}
        </div>
      </ha-card>`;
  }
}

customElements.define("battery-plan-card", BatteryPlanCard);

// battery-plan-text — the plan in words, from the same simulation as the graph (so the numbers agree).
class BatteryPlanText extends BatteryPlanCard {
  getCardSize() {
    return 2;
  }

  _draw(rows, sum) {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const hass = this._hass;
    const st = hass.states["sensor.battery_actual_state"]?.state;
    const mode = hass.states["input_select.battery_mode"]?.state || "Automatisk";
    const plan = hass.states["sensor.battery_plan"]?.attributes || {};
    const soc = Number(hass.states["sensor.growatt_battery_soc"]?.state) || 0;
    const mu = hass.states["input_datetime.battery_manual_until"]?.state;
    const paused = Number(hass.states["counter.battery_inverter_writes_today"]?.state) >= 12;
    const contact = hass.states["input_text.battery_support_contact"]?.state || "";

    const kr = (v) => v.toFixed(0);
    const dk = (v, d = 2) => v.toFixed(d).replace(".", ",");
    const hm = (t) => `${pad(t.getHours())}:${pad(t.getMinutes())}`;
    const plus15 = (t) => new Date(t.getTime() + 15 * 60 * 1000);
    const range = (a, b) => (a.getMinutes() === 0 && b.getMinutes() === 0)
      ? `${pad(a.getHours())}–${pad(b.getHours())}` : `${hm(a)}–${hm(b)}`;
    const avg = (rs) => rs.reduce((x, r) => x + r.price, 0) / rs.length;

    // Upcoming charge block and the evening block where the battery is used (from the simulation).
    const charge = rows.filter((r) => r.state === "charge");
    const use = rows.filter((r) => r.state === "use" && r.t.getHours() >= 17 && r.t.getHours() < 21);

    let head;
    if (st === "charge") head = "⚡ Lader batteriet fra elnettet";
    else if (st === "hold") head = mode === "Automatisk" && new Date().getHours() < 17
      ? "🔒 Gemmer strømmen til i aften" : "🔒 Gemmer strømmen til senere";
    else head = soc > 11 ? "🏠 Batteriet dækker husets forbrug" : "🏠 Batteriet er tomt – huset bruger elnettet";

    const lines = [];
    if (mode !== "Automatisk") {
      const until = mu && mu !== "unknown" ? hm(new Date(mu.replace(" ", "T"))) : null;
      lines.push(`Manuel tilstand: <b>${mode}</b>`);
      if (until) lines.push(`<span class="dim">Går tilbage til Automatisk kl. ${until}${mode === "Lad op nu" ? " eller når batteriet er fuldt" : ""}</span>`);
    } else if (plan.ok === false || plan.ok === undefined) {
      lines.push("Venter på elpriser …");
    } else if (!plan.profitable) {
      lines.push("I dag kan det ikke betale sig at lade fra elnettet – prisforskellen er for lille.");
    } else {
      if (charge.length) {
        lines.push(`Lader kl. ${range(charge[0].t, plus15(charge[charge.length - 1].t))}, når strømmen er billigst (${dk(avg(charge))} kr)`);
      }
      if (use.length) {
        lines.push(`Bruger strømmen kl. ${range(use[0].t, plus15(use[use.length - 1].t))}, når den er dyrest (${dk(avg(use))} kr)`);
      }
      const net = sum.useValue - sum.chargeCost;
      if (sum.chargeKwh > 0.1 && net > 0) lines.push(`<span class="dim">Forventet besparelse ca. ${kr(net)} kr</span>`);
    }

    this.shadowRoot.innerHTML = `
      <style>
        ha-card { padding: 10px 14px; height: 100%; box-sizing: border-box; line-height: 1.35; }
        .status { font-weight: 600; font-size: 1.05em; margin-bottom: 4px; }
        .line { margin: 2px 0; }
        .dim { color: var(--secondary-text-color); }
        .warn { color: var(--error-color); font-weight: 600; margin-top: 4px; }
      </style>
      <ha-card>
        <div class="status">${head}</div>
        ${lines.map((l) => `<div class="line">${l}</div>`).join("")}
        ${paused ? `<div class="warn">⚠️ Automatisk styring er sat på pause i dag – ${contact ? `ring til ${contact}` : "kontakt den, der har sat systemet op"}.</div>` : ""}
      </ha-card>`;
  }
}

customElements.define("battery-plan-text", BatteryPlanText);

window.customCards = window.customCards || [];
window.customCards.push(
  { type: "battery-plan-card", name: "Battery plan card", description: "Price, battery plan and expected SOC" },
  { type: "battery-plan-text", name: "Battery plan text", description: "The battery plan in words" },
);
