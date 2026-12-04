// growatt-peak-shaver dashboard cards (no HACS needed).
//
//   custom:battery-panel-card   the whole first screen: status line, plan graph, mode buttons, plan text
//   custom:battery-plan-card    plan graph only (price bars coloured by what the battery does + expected SOC)
//   custom:battery-plan-text    the plan in words
//   custom:battery-status-card  one-line live status
//   custom:battery-mode-card    the four mode buttons
//
// Options (all cards):
//   language: da | en           default: the Home Assistant user's language, falling back to English
//   currency: kr                shown after prices
//   hours: auto                 graph horizon: "auto" = to the end of the last day with prices (min 24 h), or a number
//   capacity_kwh / charge_kw / house_kw / min_soc   simulation parameters (defaults measured on the reference system)
//   entities: { key: entity_id }  override any entity id from DEFAULT_ENTITIES
//
// The backend (packages/*.yaml) only deals in codes and numbers; every user-facing string is in STRINGS below.
// Planning happens only in the backend (sensor.battery_plan → attributes.plans, one per coming peak); the cards
// apply those plans quarter by quarter, mirroring sensor.battery_desired_state, and simulate the battery level.

const DEFAULTS = {
  hours: "auto",
  currency: "kr",
  capacity_kwh: 6.5, // usable kWh per 100 % SOC (measured)
  charge_kw: 4.0,    // grid charge power (measured)
  house_kw: 2.0,     // typical winter consumption the battery covers when in use
  efficiency: 0.85,  // round-trip efficiency (matches eff in battery_control.yaml)
  min_soc: 10,
  hold_band: 0.05,   // keep holding until the price is within this much of the peak price (hysteresis, as in the backend)
  compact: false,
  summary: true,
};

const DEFAULT_ENTITIES = {
  price: "sensor.electricity_price",
  plan: "sensor.battery_plan",
  mode: "input_select.battery_mode",
  manual_until: "input_datetime.battery_manual_until",
  actual: "sensor.battery_actual_state",
  writes: "counter.battery_inverter_writes_today",
  contact: "input_text.battery_support_contact",
  soc: "sensor.growatt_battery_soc",
  charge_power: "sensor.growatt_battery_charge_power",
  discharge_power: "sensor.growatt_battery_discharge_power",
  import_power: "sensor.growatt_grid_import_power",
  export_power: "sensor.growatt_grid_export_power",
  house_power: "sensor.growatt_house_consumption",
  pv_power: "sensor.growatt_pv_power",
  window_start: "sensor.growatt_battery_first_slot1_start_raw",
  window_end: "sensor.growatt_battery_first_slot1_end_raw",
  saving_daily: "sensor.battery_saving_daily",
};

const STRINGS = {
  da: {
    mode_auto: "Automatisk", mode_normal: "Brug batteriet", mode_hold: "Gem strømmen", mode_charge: "Lad op nu",
    legend_charge: "Lader fra elnettet", legend_use: "Batteriet bruges", legend_hold: "Gemmer strømmen",
    legend_empty: "Tomt", legend_soc: "Forventet batteri %", unit_price: "{cur}/kWh",
    now: "nu", tomorrow: "i morgen", no_prices: "Ingen priser endnu.", title: "Plan for de næste {h} timer",
    range: "kl. {a}–{b}",
    head_charge: "⚡ Lader batteriet fra elnettet",
    head_hold_tonight: "🔒 Gemmer strømmen til i aften",
    head_hold: "🔒 Gemmer strømmen til senere",
    head_covering: "🏠 Batteriet dækker husets forbrug",
    head_empty: "🏠 Batteriet er tomt – huset bruger elnettet",
    manual: "Manuel tilstand: <b>{mode}</b>",
    manual_until: "Går tilbage til {auto} kl. {t}", manual_until_full: " eller når batteriet er fuldt",
    waiting: "Venter på elpriser …",
    not_profitable: "Ingen opladning fra elnettet planlagt – prisforskellen er for lille.",
    already_full: "Batteriet er fuldt – ingen opladning nødvendig.",
    plan_charge: "Lader {range}, når strømmen er billigst ({price})",
    plan_charge_until: "Lader til kl. {end}, når strømmen er billigst ({price})",
    plan_use: "Bruger strømmen {range}, når den er dyrest ({price})",
    plan_use_until: "Bruger strømmen til kl. {end}, når den er dyrest ({price})",
    saving_today: "Forventet besparelse i dag ca. {amount}",
    saved_today: "Sparet i dag: {amount}",
    day_today: "I dag", day_tomorrow: "I morgen",
    day_charge: "lader {range} ({price})",
    day_charge_until: "lader til kl. {end} ({price})",
    day_use: "bruges {range} ({price})",
    day_use_until: "bruges til kl. {end} ({price})",
    day_saving: "sparer ca. {amount}",
    day_saved: "sparet {amount}",
    day_not_profitable: "ingen opladning – prisforskellen er for lille",
    summary_cycle: "Lader {kwh} kWh for ca. {cost} · bruges når strømmen koster ca. {value} · besparelse ca. <b>{net}</b>",
    summary_use: "Batteriet dækker ca. {kwh} kWh (værdi ca. {value})",
    summary_none: "Ingen planlagt opladning",
    paused: "⚠️ Automatisk styring er sat på pause i dag – {who}.",
    paused_call: "ring til {name}", paused_setup: "kontakt den, der har sat systemet op",
    st_idle: "batteriet hviler", st_charging: "batteriet lader {kw}", st_discharging: "batteriet aflader {kw}",
    st_house: "huset bruger {kw}", st_import: "fra nettet {kw}", st_export: "til nettet {kw}",
    st_grid_none: "intet fra nettet", st_price: "elpris {price}",
  },
  en: {
    mode_auto: "Automatic", mode_normal: "Use battery", mode_hold: "Save power", mode_charge: "Charge now",
    legend_charge: "Charging from grid", legend_use: "Battery in use", legend_hold: "Saving power",
    legend_empty: "Empty", legend_soc: "Expected battery %", unit_price: "{cur}/kWh",
    now: "now", tomorrow: "tomorrow", no_prices: "No prices yet.", title: "Plan for the next {h} hours",
    range: "{a}–{b}",
    head_charge: "⚡ Charging the battery from the grid",
    head_hold_tonight: "🔒 Saving power for tonight",
    head_hold: "🔒 Saving power for later",
    head_covering: "🏠 The battery is powering the house",
    head_empty: "🏠 Battery empty – the house runs on the grid",
    manual: "Manual mode: <b>{mode}</b>",
    manual_until: "Returns to {auto} at {t}", manual_until_full: " or when the battery is full",
    waiting: "Waiting for prices …",
    not_profitable: "No charging from the grid planned – the price difference is too small.",
    already_full: "The battery is full – no charging needed.",
    plan_charge: "Charging {range}, when power is cheapest ({price})",
    plan_charge_until: "Charging until {end}, when power is cheapest ({price})",
    plan_use: "Using it {range}, when power is most expensive ({price})",
    plan_use_until: "Using it until {end}, when power is most expensive ({price})",
    saving_today: "Expected saving today approx. {amount}",
    saved_today: "Saved today: {amount}",
    day_today: "Today", day_tomorrow: "Tomorrow",
    day_charge: "charges {range} ({price})",
    day_charge_until: "charges until {end} ({price})",
    day_use: "used {range} ({price})",
    day_use_until: "in use until {end} ({price})",
    day_saving: "saving approx. {amount}",
    day_saved: "saved {amount}",
    day_not_profitable: "no charging – price difference is too small",
    summary_cycle: "Charges {kwh} kWh for approx. {cost} · used when power costs approx. {value} · saving approx. <b>{net}</b>",
    summary_use: "The battery covers approx. {kwh} kWh (worth approx. {value})",
    summary_none: "No charging planned",
    paused: "⚠️ Automatic control is paused for today – {who}.",
    paused_call: "call {name}", paused_setup: "contact whoever set this up",
    st_idle: "battery idle", st_charging: "battery charging {kw}", st_discharging: "battery discharging {kw}",
    st_house: "house uses {kw}", st_import: "from grid {kw}", st_export: "to grid {kw}",
    st_grid_none: "grid idle", st_price: "price {price}",
  },
};

const MODES = [
  { code: "normal", icon: "mdi:home-battery-outline" },
  { code: "hold", icon: "mdi:battery-lock" },
  { code: "charge", icon: "mdi:battery-charging-high" },
  { code: "auto", icon: "mdi:robot-happy-outline" },
];

const COLORS = {
  charge: "#43a047", // charging from grid
  use: "#fb8c00",    // battery covers the house
  hold: "#90a4ae",   // saving for later
  normal: "#cfd8dc", // battery empty / nothing special
  soc: "#fdd835",
  now: "#1e88e5",
};

// Below this width (px) the cards switch to a one-column phone layout; the 800-px touchscreen stays above it.
const NARROW = 600;
const QUARTER_H = 0.25;
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const key = (d) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
const parseLocal = (s) => new Date(String(s).replace(" ", "T"));
const hm = (t) => `${pad(t.getHours())}:${pad(t.getMinutes())}`;
const plus15 = (t) => new Date(t.getTime() + 15 * 60 * 1000);

// ---------------------------------------------------------------------------------------------------------------
// Shared base: config, i18n, number formatting, re-render throttling and the plan simulation.
class BatteryBaseCard extends HTMLElement {
  setConfig(config) {
    this._config = { ...DEFAULTS, ...this.constructor.defaults, ...config };
    this._e = { ...DEFAULT_ENTITIES, ...(config.entities || {}) };
  }

  getCardSize() {
    return 3;
  }

  // Entities whose changes trigger a re-render (subclasses extend).
  get watched() {
    return ["price", "plan", "mode", "manual_until", "actual", "soc", "writes"];
  }

  set hass(hass) {
    this._hass = hass;
    const sig = this.watched.map((k) => hass.states[this._e[k]]?.last_updated).join("|") + "|" + new Date().getMinutes();
    if (sig === this._sig) return;
    this._sig = sig;
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this.render();
  }

  get lang() {
    const l = (this._config.language || this._hass?.locale?.language || this._hass?.language || "en").slice(0, 2);
    return STRINGS[l] ? l : "en";
  }

  t(k, vars = {}) {
    const s = STRINGS[this.lang][k] ?? STRINGS.en[k] ?? k;
    return s.replace(/\{(\w+)\}/g, (_, v) => (vars[v] ?? `{${v}}`));
  }

  num(v, digits) {
    return new Intl.NumberFormat(this.lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
  }

  money(v, digits = 2) {
    return `${this.num(v, digits)} ${this._config.currency}`;
  }

  kw(watts) {
    return `${this.num(watts / 1000, 1)} kW`;
  }

  st(k) {
    return this._hass.states[this._e[k]];
  }

  range(a, b) {
    const short = a.getMinutes() === 0 && b.getMinutes() === 0;
    return this.t("range", short ? { a: pad(a.getHours()), b: pad(b.getHours()) } : { a: hm(a), b: hm(b) });
  }

  // What the inverter will be doing at time t: the backend plan covering t, applied like battery_desired_state,
  // limited to the inverter's Battery First window.
  stateAt(t, price, ctx, prev) {
    const h = t.getHours();
    const k = key(t);
    let mode = ctx.mode;
    if (mode !== "auto" && ctx.manualUntil && t >= ctx.manualUntil) mode = "auto";
    let want;
    if (["normal", "hold", "charge"].includes(mode)) want = mode;
    else if (h >= 17 && h < 21) want = "normal";
    else {
      const p = ctx.plans.find((pl) => pl.window_start <= k && k < pl.peak_start);
      if (!p) want = "normal";
      else if (p.profitable && p.charge_start <= k && k < p.charge_end) want = "charge";
      else if (price < p.hold_below || (prev === "hold" && price < p.peak_price - this._config.hold_band)) want = "hold";
      else want = "normal";
    }
    const m = h * 60 + t.getMinutes();
    if (want !== "normal" && !(m >= ctx.winStart && m <= ctx.winEnd)) want = "normal";
    return want;
  }

  simulate() {
    const c = this._config;
    const prices = this.st("price")?.attributes?.prices || [];
    const rawStart = Number(this.st("window_start")?.state ?? 256);
    const rawEnd = Number(this.st("window_end")?.state ?? 4352);
    const mu = this.st("manual_until")?.state;
    const ctx = {
      mode: this.st("mode")?.state || "auto",
      manualUntil: mu && mu !== "unknown" ? parseLocal(mu) : null,
      plan: this.st("plan")?.attributes || {},
      winStart: Math.floor(rawStart / 256) * 60 + (rawStart % 256),
      winEnd: Math.floor(rawEnd / 256) * 60 + (rawEnd % 256),
      plans: this.st("plan")?.attributes?.plans || [],
    };
    const q0 = new Date();
    q0.setMinutes(Math.floor(q0.getMinutes() / 15) * 15, 0, 0);
    const ahead = prices.filter((p) => p.start >= key(q0));
    const limit = c.hours === "auto" ? Math.max(96, ahead.length) : Number(c.hours) * 4;
    const quarters = ahead.slice(0, limit);

    let soc = Number(this.st("soc")?.state) || c.min_soc;
    let prev = this.st("actual")?.state;
    const rows = quarters.map((p) => {
      const t = parseLocal(p.start);
      const st = this.stateAt(t, p.total, ctx, prev);
      prev = st;
      const startSoc = soc;
      if (st === "charge") soc = Math.min(100, soc + ((c.charge_kw * QUARTER_H * 0.95) / c.capacity_kwh) * 100);
      else if (st === "normal") soc = Math.max(c.min_soc, soc - ((c.house_kw * QUARTER_H) / c.capacity_kwh) * 100);
      // A full battery in "charge" is effectively holding; an empty one in "normal" isn't covering anything.
      let shown = st;
      const empty = startSoc <= c.min_soc + 0.5;
      if (st === "charge" && startSoc >= 100) shown = "hold";
      if (st === "hold" && empty) shown = "normal"; // holding an empty battery isn't saving anything
      if (st === "normal") shown = empty ? "normal" : "use";
      return { t, day: p.start.slice(0, 10), price: p.total, state: shown, soc: startSoc, endSoc: soc };
    });

    const sum = { chargeKwh: 0, chargeCost: 0, useKwh: 0, useValue: 0 };
    rows.forEach((r) => {
      const d = ((r.endSoc - r.soc) / 100) * c.capacity_kwh;
      if (r.state === "charge" && d > 0) { const gridKwh = d / c.efficiency; sum.chargeKwh += gridKwh; sum.chargeCost += gridKwh * r.price; }
      if (r.state === "use" && d < 0) { sum.useKwh += -d; sum.useValue += -d * r.price; }
    });
    return { rows, sum, ctx };
  }
}

// ---------------------------------------------------------------------------------------------------------------
class BatteryPlanCard extends BatteryBaseCard {
  getCardSize() {
    return 4;
  }

  getGridOptions() {
    return { columns: "full", rows: 4, min_rows: 3 };
  }

  get watched() {
    return [...super.watched, "window_start", "window_end"];
  }

  // Phones: draw at the card's real width so the text stays readable, instead of shrinking the 760-wide drawing.
  connectedCallback() {
    this.style.display = "block"; // a custom element is inline by default, and an inline box reports no width
    this._ro ??= new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      const W = w > 0 && w < NARROW ? Math.max(w - 16, 280) : 760;
      if (W === this._W) return;
      this._W = W;
      if (this._hass) this.render();
    });
    this._ro.observe(this);
  }

  disconnectedCallback() {
    this._ro?.disconnect();
  }

  render() {
    const { rows, sum } = this.simulate();
    const compact = this._config.compact;
    const W = this._W || 760, narrow = W < 760;
    const H = narrow ? 190 : compact ? 150 : 230, L = 36, R = 34, T = 16, B = compact ? 22 : 34;
    const pw = W - L - R, ph = H - T - B;
    if (!rows.length) {
      this.shadowRoot.innerHTML = `<ha-card><div style="padding:16px">${this.t("no_prices")}</div></ha-card>`;
      return;
    }
    const maxP = Math.max(1, ...rows.map((r) => r.price)) * 1.08;
    const bw = pw / rows.length;
    const hourStep = narrow && 12 * bw < 36 ? 6 : 3; // hour labels every 3 h, or 6 h when they would crowd
    const x = (i) => L + i * bw;
    const yP = (p) => T + ph - (p / maxP) * ph;
    const yS = (s) => T + ph - (s / 100) * ph;

    let bars = "", labels = "", grid = "";
    rows.forEach((r, i) => {
      const y = yP(r.price);
      const tip = `${hm(r.t)}–${hm(plus15(r.t))} · ${this.money(r.price)} · ${Math.round(r.soc)}%`;
      bars += `<rect x="${x(i) + 0.4}" y="${Math.min(y, T + ph)}" width="${Math.max(bw - 0.8, 0.5)}" height="${Math.max(0, T + ph - y)}" fill="${COLORS[r.state]}"><title>${tip}</title></rect>`;
      if (r.t.getMinutes() === 0 && r.t.getHours() % hourStep === 0) {
        labels += `<text x="${x(i)}" y="${H - B + 16}" class="ax" text-anchor="middle">${pad(r.t.getHours())}</text>`;
        grid += `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${T + ph}" class="grid"/>`;
      }
      if (r.t.getHours() === 0 && r.t.getMinutes() === 0 && i > 0) {
        grid += `<line x1="${x(i)}" x2="${x(i)}" y1="${T - 4}" y2="${T + ph}" class="midnight"/>`;
        labels += `<text x="${x(i) + 3}" y="${T - 5}" class="ax small">${this.t("tomorrow")}</text>`;
      }
    });
    const rawStep = maxP / 6;
    const mag = 10 ** Math.floor(Math.log10(rawStep));
    const norm = rawStep / mag;
    const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
    for (let p = 0; p <= maxP + 1e-9; p = Math.round((p + step) * 1e6) / 1e6) {
      grid += `<line x1="${L}" x2="${L + pw}" y1="${yP(p)}" y2="${yP(p)}" class="grid"/>`;
      labels += `<text x="${L - 5}" y="${yP(p) + 4}" class="ax" text-anchor="end">${Number.isInteger(p) ? p : this.num(p, 1)}</text>`;
    }
    for (const s of [0, 50, 100]) {
      labels += `<text x="${L + pw + 5}" y="${yS(s) + 4}" class="ax soc">${s}%</text>`;
    }
    // price unit along the left axis, so it never collides with the "now" marker
    labels += `<text transform="translate(9 ${T + ph / 2}) rotate(-90)" class="ax small" text-anchor="middle">${this.t("unit_price", { cur: this._config.currency })}</text>`;

    const pts = rows.map((r, i) => `${x(i) + bw / 2},${yS(r.soc)}`).join(" ");
    const socLine = `<polyline points="${pts}" fill="none" stroke="${COLORS.soc}" stroke-width="3" stroke-linejoin="round"/>`;
    const socNow = rows[0].soc;
    const labelY = yS(socNow) - 7 < T + 8 ? yS(socNow) + 16 : yS(socNow) - 7; // keep the % label inside the plot
    const nowMarker = `<line x1="${L}" x2="${L}" y1="${T - 4}" y2="${T + ph}" stroke="${COLORS.now}" stroke-width="1"/>
      <circle cx="${L}" cy="${yS(socNow)}" r="4.5" fill="${COLORS.soc}" stroke="#8d7a00" stroke-width="1"/>
      <text x="${L + 7}" y="${labelY}" class="ax socnow">${Math.round(socNow)}%</text>
      <text x="${L + 3}" y="${T - 5}" class="ax small" fill="${COLORS.now}">${this.t("now")}</text>`;

    const net = sum.useValue - sum.chargeCost;
    const summary = sum.chargeKwh > 0.1
      ? this.t("summary_cycle", { kwh: this.num(sum.chargeKwh, 1), cost: this.money(sum.chargeCost, 0), value: this.money(sum.useValue, 0), net: this.money(net, 0) })
      : sum.useKwh > 0.1
        ? this.t("summary_use", { kwh: this.num(sum.useKwh, 1), value: this.money(sum.useValue, 0) })
        : this.t("summary_none");
    const legend = [
      [COLORS.charge, "legend_charge"], [COLORS.use, "legend_use"], [COLORS.hold, "legend_hold"], [COLORS.normal, "legend_empty"],
    ].map(([c, k]) => `<span><i class="sw" style="background:${c}"></i>${this.t(k)}</span>`).join("")
      + `<span><i class="sw" style="background:${COLORS.soc};height:3px;vertical-align:3px"></i>${this.t("legend_soc")}</span>`;

    this.shadowRoot.innerHTML = `
      <style>
        ha-card { padding: 12px 12px 8px; height: 100%; box-sizing: border-box; }
        ha-card.compact { padding: 6px 8px; }
        .title { font-size: 1.15em; font-weight: 500; margin: 0 4px 6px; }
        svg { width: 100%; height: auto; display: block; }
        .ax { font: 11px sans-serif; fill: var(--secondary-text-color); }
        .small { font-size: 10px; }
        .soc { fill: #b59a00; }
        .socnow { font-weight: 600; fill: #b59a00; font-size: 12px; paint-order: stroke; stroke: var(--ha-card-background, var(--card-background-color, #fff)); stroke-width: 3px; stroke-linejoin: round; }
        .grid { stroke: var(--divider-color); stroke-width: 0.6; }
        .midnight { stroke: var(--secondary-text-color); stroke-dasharray: 3 3; }
        .legend { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 6px 4px 2px; font-size: 0.85em; color: var(--secondary-text-color); }
        .compact .legend { font-size: 0.72em; margin-top: 2px; }
        .sw { display: inline-block; width: 11px; height: 11px; border-radius: 2px; margin-right: 4px; vertical-align: -1px; }
        .sum { margin: 4px 4px 0; font-size: 0.9em; }
      </style>
      <ha-card class="${compact ? "compact" : ""}">
        ${compact ? "" : `<div class="title">${this.t("title", { h: Math.round(rows.length / 4) })}</div>`}
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${grid}${bars}${socLine}${nowMarker}${labels}</svg>
        <div class="legend">${legend}</div>
        ${this._config.summary ? `<div class="sum">${summary}</div>` : ""}
      </ha-card>`;
  }
}

// ---------------------------------------------------------------------------------------------------------------
class BatteryPlanText extends BatteryBaseCard {
  get watched() {
    return [...super.watched, "contact", "window_start", "window_end", "saving_daily"];
  }

  render() {
    const { rows, ctx } = this.simulate();
    const st = this.st("actual")?.state;
    const soc = Number(this.st("soc")?.state) || 0;
    const planState = this.st("plan")?.state;
    const contact = this.st("contact")?.state || "";
    const paused = Number(this.st("writes")?.state) >= 12;
    const dailyRaw = this.st("saving_daily")?.state;
    const dailyVal = dailyRaw != null && !["unknown", "unavailable"].includes(dailyRaw) ? Number(dailyRaw) : NaN;
    const hasDaily = Number.isFinite(dailyVal);

    const avg = (rs) => rs.reduce((x, r) => x + r.price, 0) / rs.length;
    const firstBlock = (list, pred) => {
      const i = list.findIndex(pred);
      if (i < 0) return [];
      const out = [];
      for (let j = i; j < list.length && pred(list[j]); j++) out.push(list[j]);
      return out;
    };
    const atPeak = (r) => {
      const h = r.t.getHours();
      if (h >= 17 && h < 21) return true;
      const k = key(r.t);
      return ctx.plans.some((p) => p.peak_start <= k && k < `${p.peak_day}T21:00:00`);
    };
    const now = new Date();
    const todayStr = ymd(now);
    const tomorrowStr = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
    const planToday = ctx.plans.find((p) => p.peak_day === todayStr);
    const planTomorrow = ctx.plans.find((p) => p.peak_day === tomorrowStr);
    const hasTomorrow = Boolean(planTomorrow);

    const summarizeDay = (dayRows, isToday) => {
      const charge = firstBlock(dayRows, (r) => r.state === "charge");
      const peakUse = firstBlock(dayRows, (r) => r.state === "use" && atPeak(r));
      const use = peakUse.length ? peakUse : firstBlock(dayRows, (r) => r.state === "use");
      let chargeCost = 0, useValue = 0;
      dayRows.forEach((r) => {
        const d = ((r.endSoc - r.soc) / 100) * this._config.capacity_kwh;
        if (r.state === "charge" && d > 0) chargeCost += (d / this._config.efficiency) * r.price;
        if (r.state === "use" && d < 0) useValue += -d * r.price;
      });
      // For today, combine actual savings accrued so far with simulated remaining charge/discharge.
      let saving = null;
      if (isToday && hasDaily) saving = dailyVal + useValue - chargeCost;
      else if (chargeCost > 0) saving = useValue - chargeCost;
      return { charge, use, chargeCost, useValue, saving, hasActivity: charge.length > 0 || use.length > 0 };
    };

    const blockText = (blk, keyRange, keyUntil) => {
      const end = plus15(blk[blk.length - 1].t);
      const price = this.money(avg(blk));
      return blk[0] === rows[0]
        ? this.t(keyUntil, { end: hm(end), price })
        : this.t(keyRange, { range: this.range(blk[0].t, end), price });
    };

    let head;
    const hasCharge = soc > this._config.min_soc + 1;
    if (st === "charge" && (ctx.mode === "charge" || soc < 100)) head = this.t("head_charge");
    else if ((st === "hold" || st === "charge") && (ctx.mode === "hold" || hasCharge)) {
      head = this.t(ctx.mode === "auto" && now.getHours() < 17 ? "head_hold_tonight" : "head_hold");
    } else head = this.t(hasCharge ? "head_covering" : "head_empty");

    const lines = [];
    if (ctx.mode !== "auto") {
      lines.push(this.t("manual", { mode: this.t(`mode_${ctx.mode}`) }));
      if (ctx.manualUntil && ctx.manualUntil > now) {
        const full = ctx.mode === "charge" ? this.t("manual_until_full") : "";
        lines.push(`<span class="dim">${this.t("manual_until", { auto: this.t("mode_auto"), t: hm(ctx.manualUntil) })}${full}</span>`);
      }
    } else if (!rows.length && planState !== "planned" && planState !== "not_profitable") {
      lines.push(this.t("waiting"));
    } else if (hasTomorrow) {
      // Once tomorrow's prices are available, split into Today and Tomorrow so plans and savings never mix.
      const formatDay = (labelKey, dayRows, dayPlan, isToday) => {
        const d = summarizeDay(dayRows, isToday);
        const label = this.t(labelKey);
        if (!d.hasActivity) {
          if (dayPlan && !dayPlan.full && !dayPlan.profitable) return `<b>${label}:</b> ${this.t("day_not_profitable")}`;
          if (isToday && hasDaily && d.saving !== null && Math.round(d.saving) > 0) {
            return `<b>${label}:</b> ${this.t("day_saved", { amount: this.money(d.saving, 0) })}`;
          }
          return null;
        }
        const parts = [];
        if (d.charge.length) parts.push([d.charge[0].t, blockText(d.charge, "day_charge", "day_charge_until")]);
        if (d.use.length) parts.push([d.use[0].t, blockText(d.use, "day_use", "day_use_until")]);
        parts.sort((a, b) => a[0] - b[0]);
        const savingHtml = d.saving !== null && Math.round(d.saving) > 0
          ? `<span class="dim"> · ${this.t("day_saving", { amount: this.money(d.saving, 0) })}</span>` : "";
        return `<b>${label}:</b> ${parts.map(([, txt]) => txt).join(", ")}${savingHtml}`;
      };
      const todayLine = formatDay("day_today", rows.filter((r) => r.day === todayStr), planToday, true);
      const tomorrowLine = formatDay("day_tomorrow", rows.filter((r) => r.day === tomorrowStr), planTomorrow, false);
      if (todayLine) lines.push(todayLine);
      if (tomorrowLine) lines.push(tomorrowLine);
    } else {
      const d = summarizeDay(rows.filter((r) => r.day === todayStr), true);
      if (!d.hasActivity) {
        if (planToday && !planToday.full && !planToday.profitable) lines.push(this.t("not_profitable"));
        else if (hasDaily && d.saving !== null && Math.round(d.saving) > 0) {
          lines.push(this.t("saved_today", { amount: this.money(d.saving, 0) }));
        } else if (planState !== "planned" && planState !== "not_profitable") lines.push(this.t("waiting"));
        else lines.push(this.t(ctx.plan.full ? "already_full" : "not_profitable"));
      } else {
        const items = [];
        if (d.charge.length) items.push([d.charge[0].t, blockText(d.charge, "plan_charge", "plan_charge_until")]);
        if (d.use.length) items.push([d.use[0].t, blockText(d.use, "plan_use", "plan_use_until")]);
        items.sort((a, b) => a[0] - b[0]).forEach(([, l]) => lines.push(l));
        if (!d.charge.length && d.saving === null && planToday?.full) lines.push(this.t("already_full"));
        if (d.saving !== null && Math.round(d.saving) > 0) {
          lines.push(`<span class="dim">${this.t("saving_today", { amount: this.money(d.saving, 0) })}</span>`);
        }
      }
    }
    const who = contact ? this.t("paused_call", { name: contact }) : this.t("paused_setup");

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
        ${paused ? `<div class="warn">${this.t("paused", { who })}</div>` : ""}
      </ha-card>`;
  }
}

// ---------------------------------------------------------------------------------------------------------------
class BatteryStatusCard extends BatteryBaseCard {
  get watched() {
    return ["soc", "charge_power", "discharge_power", "import_power", "export_power", "house_power", "pv_power", "price"];
  }

  render() {
    const n = (k) => Number(this.st(k)?.state) || 0;
    const chg = n("charge_power"), dis = n("discharge_power"), imp = n("import_power"), exp = n("export_power");
    const battery = chg > 30 ? this.t("st_charging", { kw: this.kw(chg) })
      : dis > 30 ? this.t("st_discharging", { kw: this.kw(dis) }) : this.t("st_idle");
    const gridTxt = imp > 30 ? this.t("st_import", { kw: this.kw(imp) })
      : exp > 30 ? this.t("st_export", { kw: this.kw(exp) }) : this.t("st_grid_none");
    const pv = n("pv_power");
    const pvTxt = pv >= 1000 ? this.kw(pv) : `${Math.round(pv)} W`;
    const parts = [
      `🔋 <b>${Math.round(n("soc"))} %</b> · ${battery}`,
      `🏠 ${this.t("st_house", { kw: this.kw(n("house_power")) })}`,
      `🔌 ${gridTxt}`,
      `☀️ ${pvTxt}`,
      `💰 ${this.t("st_price", { price: this.money(n("price")) })}`,
    ];
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; container-type: inline-size; }
        ha-card { padding: 10px 14px; }
        .row { display: flex; flex-wrap: wrap; gap: 2px 0; align-items: baseline; }
        .row span + span::before { content: "│"; margin: 0 8px; color: var(--divider-color); }
        @container (max-width: ${NARROW}px) {
          .row { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 12px; }
          .row span:first-child { grid-column: 1 / -1; }
          .row span + span::before { content: none; }
        }
      </style>
      <ha-card><div class="row">${parts.map((p) => `<span>${p}</span>`).join("")}</div></ha-card>`;
  }
}

// ---------------------------------------------------------------------------------------------------------------
class BatteryModeCard extends BatteryBaseCard {
  get watched() {
    return ["mode"];
  }

  render() {
    const current = this.st("mode")?.state || "auto";
    this.shadowRoot.innerHTML = `
      <style>
        /* --battery-mode-columns: set by the panel's phone layout (on the touchscreen this card is narrow too) */
        .grid { display: grid; grid-template-columns: repeat(var(--battery-mode-columns, 4), 1fr); gap: 8px; height: 100%; }
        button {
          font: inherit; color: var(--primary-text-color); background: var(--ha-card-background, var(--card-background-color));
          border: 1px solid var(--divider-color); border-radius: var(--ha-card-border-radius, 12px);
          padding: 10px 4px; display: flex; flex-direction: column; align-items: center; justify-content: center;
          gap: 6px; cursor: pointer; min-height: 84px; font-size: 1em; line-height: 1.2; text-align: center;
        }
        button.on { border: 2px solid var(--state-icon-active-color, #fdd835); }
        ha-icon { --mdc-icon-size: 30px; color: var(--state-icon-color, #44739e); }
        button.on ha-icon { color: var(--state-icon-active-color, #fdd835); }
      </style>
      <div class="grid">
        ${MODES.map((m) => `<button data-mode="${m.code}" class="${m.code === current ? "on" : ""}">
            <ha-icon icon="${m.icon}"></ha-icon><span>${this.t(`mode_${m.code}`)}</span></button>`).join("")}
      </div>`;
    this.shadowRoot.querySelectorAll("button").forEach((b) =>
      b.addEventListener("click", () =>
        this._hass.callService("input_select", "select_option", { entity_id: this._e.mode, option: b.dataset.mode })));
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The whole first screen as one card: status line, plan graph, mode buttons + plan text.
class BatteryPanelCard extends HTMLElement {
  setConfig(config) {
    this._config = config;
    const child = (tag, extra = {}) => {
      const el = document.createElement(tag);
      el.setConfig({ ...config, ...extra });
      return el;
    };
    this._children = {
      status: child("battery-status-card"),
      graph: child("battery-plan-card", { compact: true, summary: false }),
      modes: child("battery-mode-card"),
      text: child("battery-plan-text"),
    };
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; container-type: inline-size; }
        .panel { display: flex; flex-direction: column; gap: 8px; }
        .bottom { display: grid; grid-template-columns: min(45%, 390px) 1fr; gap: 8px; align-items: stretch; }
        /* Phones: one column, and what is happening (the plan text) before the graph */
        @container (max-width: ${NARROW}px) {
          .bottom { display: contents; }
          #modes { --battery-mode-columns: 2; }
          #status { order: 1; } #text { order: 2; } #graph { order: 3; } #modes { order: 4; }
        }
      </style>
      <div class="panel"><div id="status"></div><div id="graph"></div><div class="bottom"><div id="modes"></div><div id="text"></div></div></div>`;
    for (const [id, el] of Object.entries(this._children)) this.shadowRoot.getElementById(id).appendChild(el);
  }

  set hass(hass) {
    for (const el of Object.values(this._children || {})) el.hass = hass;
  }

  getCardSize() {
    return 8;
  }
}

customElements.define("battery-plan-card", BatteryPlanCard);
customElements.define("battery-plan-text", BatteryPlanText);
customElements.define("battery-status-card", BatteryStatusCard);
customElements.define("battery-mode-card", BatteryModeCard);
customElements.define("battery-panel-card", BatteryPanelCard);

window.customCards = window.customCards || [];
window.customCards.push(
  { type: "battery-panel-card", name: "Battery panel", description: "Status, plan graph, mode buttons and plan text" },
  { type: "battery-plan-card", name: "Battery plan graph", description: "Price, battery plan and expected SOC" },
  { type: "battery-plan-text", name: "Battery plan text", description: "The battery plan in words" },
  { type: "battery-status-card", name: "Battery status line", description: "Live battery, house, grid, PV and price" },
  { type: "battery-mode-card", name: "Battery mode buttons", description: "Automatic / use / save / charge now" },
);
