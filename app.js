const { useState, useEffect, useRef, useMemo, useCallback } = React;
const html = htm.bind(React.createElement);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pad2 = (n) => (n < 10 ? "0" + n : "" + n);
const fmtTime = (d) => pad2(d.getHours()) + ":" + pad2(d.getMinutes());
const fmtDate = (d) =>
  ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()] +
  ", " +
  pad2(d.getDate()) +
  " " +
  ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];

let UID = 0;
const uid = () => "u" + UID++;

const MAX = 60;

const SENSORS = [
  { id: "temperature", name: "Temperature", unit: "°C", icon: "🌡️", location: "Living Room", node: "WSN-01", base: 22, amp: 3.4, peak: 15, noise: 0.5, safeMin: 18, safeMax: 26, color: "#ff7a59" },
  { id: "humidity", name: "Humidity", unit: "%", icon: "💧", location: "Living Room", node: "WSN-01", base: 48, amp: 13, peak: 6, noise: 1.6, safeMin: 30, safeMax: 65, color: "#38bdf8" },
  { id: "co2", name: "CO₂ Air Quality", unit: "ppm", icon: "🌫️", location: "Bedroom", node: "WSN-02", base: 640, amp: 280, peak: 21, noise: 35, safeMin: 400, safeMax: 1000, color: "#a78bfa" },
  { id: "light", name: "Ambient Light", unit: "lux", icon: "💡", location: "Kitchen", node: "WSN-03", base: 360, amp: 330, peak: 13, noise: 28, safeMin: 0, safeMax: 900, color: "#fbbf24" },
  { id: "power", name: "Power Usage", unit: "kW", icon: "⚡", location: "Main Panel", node: "WSN-04", base: 1.45, amp: 0.85, peak: 19, noise: 0.1, safeMin: 0, safeMax: 3.2, color: "#34d399" },
  { id: "noise", name: "Noise Level", unit: "dB", icon: "🔊", location: "Street Side", node: "WSN-05", base: 38, amp: 11, peak: 21, noise: 1.4, safeMin: 30, safeMax: 60, color: "#f472b6" },
  { id: "motion", name: "Motion / Presence", unit: "", icon: "🚶", location: "Hallway", node: "WSN-06", boolean: true, color: "#22d3ee" },
  { id: "leak", name: "Water Leak", unit: "", icon: "🚰", location: "Bathroom", node: "WSN-07", boolean: true, color: "#60a5fa" },
];

const NUMERIC = SENSORS.filter((s) => !s.boolean);

function motionProb(h) {
  if (h >= 7 && h < 10) return 0.5;
  if (h >= 17 && h < 23) return 0.75;
  if (h >= 23 || h < 7) return 0.12;
  return 0.35;
}

function sensorValueAt(sensor, date, forced) {
  const h = date.getHours() + date.getMinutes() / 60;
  const diurnal = Math.sin((2 * Math.PI * (h - sensor.peak)) / 24);
  let v = sensor.base + sensor.amp * diurnal + (Math.random() - 0.5) * sensor.noise * 2;
  if (forced && forced.id === sensor.id && Date.now() < forced.until) return forced.value;
  return v;
}

function seedHistory() {
  const now = Date.now();
  const arr = [];
  for (let i = MAX - 1; i >= 0; i--) {
    const t = new Date(now - i * 30 * 60 * 1000);
    const values = {};
    NUMERIC.forEach((s) => (values[s.id] = sensorValueAt(s, t, null)));
    values.motion = Math.random() < motionProb(t.getHours());
    values.leak = false;
    arr.push({ t, values });
  }
  return arr;
}

function statusOf(sensor, v) {
  if (sensor.boolean) return v ? "bad" : "ok";
  if (v < sensor.safeMin || v > sensor.safeMax) return "bad";
  const margin = (sensor.safeMax - sensor.safeMin) * 0.12;
  if (v < sensor.safeMin + margin || v > sensor.safeMax - margin) return "warn";
  return "ok";
}

function comfortIndex(last) {
  if (!last) return 0;
  const checks = [
    [last.temperature, 21.5, 24.5, 16, 28],
    [last.humidity, 42, 58, 28, 72],
    [last.co2, 400, 800, 350, 1200],
    [last.noise, 30, 48, 25, 65],
  ];
  let score = 0;
  checks.forEach(([v, lo, hi, min, max]) => {
    if (v >= lo && v <= hi) score += 25;
    else {
      const d = v < lo ? lo - v : v - hi;
      const span = v < lo ? lo - min : max - hi;
      score += Math.max(0, 25 - (d / span) * 25);
    }
  });
  return Math.round(score);
}

/* ---------------- Charts ---------------- */

function TrendChart({ points, series, height = 280, area = true }) {
  const W = 820,
    H = height;
  const pad = { l: 48, r: 18, t: 18, b: 30 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const n = points.length;
  let vals = [];
  series.forEach((s) => points.forEach((p) => vals.push(p.values[s.key])));
  let min = Math.min(...vals),
    max = Math.max(...vals);
  const padR = (max - min) * 0.12 || 1;
  min -= padR;
  max += padR;
  const xs = (i) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const ys = (v) => pad.t + ih - ((v - min) / (max - min)) * ih;
  const gid = uid();

  const paths = series.map((s) => {
    let d = "";
    points.forEach((p, i) => {
      const x = xs(i).toFixed(1),
        y = ys(p.values[s.key]).toFixed(1);
      d += (i ? "L" : "M") + x + " " + y + " ";
    });
    const areaD = d + `L ${xs(n - 1).toFixed(1)} ${(pad.t + ih).toFixed(1)} L ${xs(0).toFixed(1)} ${(pad.t + ih).toFixed(1)} Z`;
    return { s, d, areaD };
  });

  const ticks = 4;
  const grid = [];
  for (let k = 0; k <= ticks; k++) {
    const val = min + ((max - min) * k) / ticks;
    const y = ys(val).toFixed(1);
    grid.push(html`<g key=${k}>
      <line className="grid-line" x1=${pad.l} y1=${y} x2=${W - pad.r} y2=${y} />
      <text className="axis-text" x=${pad.l - 8} y=${(+y + 4).toFixed(1)} text-anchor="end">${Math.round(val)}</text>
    </g>`);
  }
  const xStep = Math.max(1, Math.round(n / 6));
  const xlabels = [];
  for (let i = 0; i < n; i += xStep) {
    xlabels.push(html`<text key=${i} className="axis-text" x=${xs(i).toFixed(1)} y=${H - 8} text-anchor="middle">${fmtTime(points[i].t)}</text>`);
  }

  return html`<div className="chart-wrap">
    <svg className="chart-svg" viewBox=${`0 0 ${W} ${H}`} role="img">
      <defs>${series.map(
        (s) => html`<linearGradient key=${s.key} id=${gid + s.key} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color=${s.color} stop-opacity="0.35" />
          <stop offset="100%" stop-color=${s.color} stop-opacity="0" />
        </linearGradient>`
      )}</defs>
      ${grid}
      ${paths.map(
        (p) => html`<g key=${p.s.key}>
          ${area && html`<path d=${p.areaD} fill=${"url(#" + gid + p.s.key + ")"} className="area-fill" />`}
          <path d=${p.d} className="line-path draw" stroke=${p.s.color} />
        </g>`
      )}
      ${xlabels}
    </svg>
    <div className="chart-legend">
      ${series.map(
        (s) => html`<span key=${s.key} className="legend-item"><span className="legend-dot" style=${{ background: s.color }}></span>${s.label}</span>`
      )}
    </div>
  </div>`;
}

function Sparkline({ data, color, height = 38 }) {
  const W = 200,
    H = height;
  if (!data || data.length < 2) return html`<div className="spark" />`;
  const min = Math.min(...data),
    max = Math.max(...data);
  const xs = (i) => (i / (data.length - 1)) * W;
  const ys = (v) => H - 4 - ((v - min) / (max - min || 1)) * (H - 8);
  let d = "";
  data.forEach((v, i) => (d += (i ? "L" : "M") + xs(i).toFixed(1) + " " + ys(v).toFixed(1) + " "));
  const area = d + `L ${W} ${H} L 0 ${H} Z`;
  const gid = uid();
  return html`<svg className="spark" viewBox=${`0 0 ${W} ${H}`} preserveAspectRatio="none">
    <defs><linearGradient id=${gid} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color=${color} stop-opacity="0.4" />
      <stop offset="100%" stop-color=${color} stop-opacity="0" />
    </linearGradient></defs>
    <path d=${area} fill=${"url(#" + gid + ")"} />
    <path d=${d} fill="none" stroke=${color} stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
  </svg>`;
}

function Gauge({ value, min, max, safeMin, safeMax, unit, label, color, status }) {
  const r = 78,
    cx = 100,
    cy = 104;
  const frac = clamp((value - min) / (max - min || 1), 0, 1);
  const endAng = Math.PI - frac * Math.PI;
  const ex = cx + r * Math.cos(endAng);
  const ey = cy - r * Math.sin(endAng);
  const col = status === "bad" ? "var(--bad)" : status === "warn" ? "var(--warn)" : color;
  const gid = uid();
  return html`<div className="gauge-wrap">
    <svg viewBox="0 0 200 130" style=${{ width: "100%", maxWidth: "220px" }}>
      <defs><linearGradient id=${gid} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color=${color} /><stop offset="100%" stop-color=${col} />
      </linearGradient></defs>
      <path d=${`M ${cx - r} ${cy} A ${r} ${r} 0 0 0 ${cx + r} ${cy}`} className="gauge-arc-bg" fill="none" stroke-width="14" stroke-linecap="round" />
      <path d=${`M ${cx - r} ${cy} A ${r} ${r} 0 0 0 ${ex.toFixed(1)} ${ey.toFixed(1)}`} className="gauge-arc draw" fill="none" stroke=${"url(#" + gid + ")"} stroke-width="14" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100" />
      <text x="100" y="98" text-anchor="middle" style=${{ fill: "var(--text)", fontSize: "26px", fontWeight: "800", fontFamily: "inherit" }}>${value.toFixed(unit === "ppm" ? 0 : 1)}</text>
      <text x="100" y="118" text-anchor="middle" className="axis-text">${unit}</text>
    </svg>
    <div className="gauge-label">${label}</div>
  </div>`;
}

function Doughnut({ segments, centerText, centerSub }) {
  const R = 70,
    C = 2 * Math.PI * R;
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  let acc = 0;
  return html`<div className="gauge-wrap">
    <svg viewBox="0 0 220 220" style=${{ width: "100%", maxWidth: "220px" }}>
      <circle cx="110" cy="110" r=${R} fill="none" stroke="var(--surface-2)" stroke-width="22" />
      ${segments.map((s) => {
        const len = (s.value / total) * C;
        const el = html`<circle key=${s.label} className="doughnut-arc" cx="110" cy="110" r=${R} fill="none" stroke=${s.color} stroke-width="22" stroke-dasharray=${`${len} ${C - len}`} stroke-dashoffset=${-acc.toFixed(2)} transform="rotate(-90 110 110)" stroke-linecap="butt" />`;
        acc += len;
        return el;
      })}
      <text x="110" y="104" text-anchor="middle" style=${{ fill: "var(--text)", fontSize: "26px", fontWeight: "800", fontFamily: "inherit" }}>${centerText}</text>
      <text x="110" y="126" text-anchor="middle" className="axis-text">${centerSub}</text>
    </svg>
    <div className="chart-legend" style=${{ justifyContent: "center" }}>
      ${segments.map((s) => html`<span key=${s.label} className="legend-item"><span className="legend-dot" style=${{ background: s.color }}></span>${s.label} (${s.value})</span>`)}
    </div>
  </div>`;
}

function BarChart({ items, unit }) {
  const W = 820,
    H = 280;
  const pad = { l: 40, r: 16, t: 16, b: 40 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = Math.max(...items.map((i) => i.value)) * 1.15 || 1;
  const bw = (iw / items.length) * 0.55;
  const gap = iw / items.length;
  return html`<div className="chart-wrap">
    <svg className="chart-svg" viewBox=${`0 0 ${W} ${H}`}>
      ${[0, 0.25, 0.5, 0.75, 1].map((f, i) => {
        const y = (pad.t + ih - f * ih).toFixed(1);
        return html`<g key=${i}><line className="grid-line" x1=${pad.l} y1=${y} x2=${W - pad.r} y2=${y} />
          <text className="axis-text" x=${pad.l - 8} y=${(+y + 4).toFixed(1)} text-anchor="end">${Math.round(f * max)}</text></g>`;
      })}
      ${items.map((it, i) => {
        const h = (it.value / max) * ih;
        const x = pad.l + gap * i + (gap - bw) / 2;
        const y = pad.t + ih - h;
        return html`<g key=${it.label}>
          <rect className="bar-rect" x=${x.toFixed(1)} y=${y.toFixed(1)} width=${bw.toFixed(1)} height=${h.toFixed(1)} rx="7" fill=${it.color} style=${{ animationDelay: i * 0.07 + "s" }} />
          <text className="axis-text" x=${(x + bw / 2).toFixed(1)} y=${H - 18} text-anchor="middle">${it.label}</text>
          <text x=${(x + bw / 2).toFixed(1)} y=${(y - 6).toFixed(1)} text-anchor="middle" style=${{ fill: "var(--text)", fontSize: "12px", fontWeight: "700", fontFamily: "inherit" }}>${it.value.toFixed(2)}</text>
        </g>`;
      })}
    </svg>
  </div>`;
}

/* ---------------- UI bits ---------------- */

function AnimatedNumber({ value, decimals = 0, duration = 700 }) {
  const [disp, setDisp] = useState(value);
  const fromRef = useRef(value);
  const rafRef = useRef(0);
  useEffect(() => {
    const from = fromRef.current,
      to = value,
      start = performance.now();
    cancelAnimationFrame(rafRef.current);
    const tick = (now) => {
      const t = clamp((now - start) / duration, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      setDisp(from + (to - from) * e);
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
      else fromRef.current = to;
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [value]);
  return html`<span>${disp.toFixed(decimals)}</span>`;
}

function Pill({ status, children }) {
  const cls = status === "ok" ? "pill-ok" : status === "warn" ? "pill-warn" : status === "bad" ? "pill-bad" : "pill-off";
  return html`<span className=${"status-pill " + cls}>${children}</span>`;
}

/* ---------------- Views ---------------- */

function Dashboard({ history, statuses, alerts, onAlerts }) {
  const last = history[history.length - 1];
  const prev = history[history.length - 8] || history[0];
  const comfort = comfortIndex(last.values);
  const activeCount = Object.values(statuses).filter((s) => s === "bad").length;
  const recentAlerts = alerts;

  const kpis = SENSORS.map((s) => {
    const spark = history.slice(-20).map((p) => (s.boolean ? (p.values[s.id] ? 1 : 0) : p.values[s.id]));
    const cur = s.boolean ? last.values[s.id] : last.values[s.id];
    const old = s.boolean ? prev.values[s.id] : prev.values[s.id];
    let trend = "flat",
      pct = 0;
    if (!s.boolean && old) {
      pct = ((cur - old) / Math.abs(old)) * 100;
      trend = pct > 1.5 ? "up" : pct < -1.5 ? "down" : "flat";
    }
    const st = statuses[s.id] || "ok";
    return { s, cur, st, spark, trend, pct };
  });

  const tempSeries = [
    { key: "temperature", color: SENSORS[0].color, label: "Temperature (°C)" },
    { key: "humidity", color: SENSORS[1].color, label: "Humidity (%)" },
  ];
  const co2Series = [{ key: "co2", color: SENSORS[2].color, label: "CO₂ (ppm)" }];
  const co2v = last.values.co2,
    powv = last.values.power;

  return html`<div>
    <div className="stat-strip">
      <div className="mini-stat"><div className="v">${SENSORS.length}</div><div className="l">Sensors Online</div></div>
      <div className="mini-stat"><div className="v" style=${{ color: activeCount ? "var(--bad)" : "var(--good)" }}>${activeCount}</div><div className="l">Active Alerts</div></div>
      <div className="mini-stat"><div className="v">${comfort}<span style=${{ fontSize: "13px", color: "var(--muted)" }}>/100</span></div><div className="l">Comfort Index</div></div>
      <div className="mini-stat"><div className="v" style=${{ color: "var(--good)" }}>WSN</div><div className="l">Network Connected</div></div>
    </div>

    <div className="grid kpi-grid">
      ${kpis.map(
        (k) => html`<div key=${k.s.id} className="card kpi">
          <div className="kpi-top">
            <div className="kpi-icon" style=${{ color: k.s.color }}>${k.s.icon}</div>
            ${k.s.boolean
              ? html`<${Pill} status=${k.cur ? "bad" : "ok"}>${k.cur ? "ACTIVE" : "CLEAR"}<//>`
              : html`<${Pill} status=${k.st}>${k.st === "ok" ? "NORMAL" : k.st === "warn" ? "WATCH" : "ALERT"}<//>`}
          </div>
          <div>
            <div className="kpi-name">${k.s.name}</div>
            <div className="kpi-val-row">
              ${k.s.boolean
                ? html`<span className="kpi-val">${k.cur ? "Yes" : "No"}</span>`
                : html`<${AnimatedNumber} value=${k.cur} decimals=${k.s.unit === "ppm" ? 0 : 1} /><span className="kpi-unit">${k.s.unit}</span>`}
            </div>
          </div>
          <div style=${{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            ${!k.s.boolean && html`<span className=${"kpi-trend trend-" + k.trend}>${k.trend === "up" ? "▲" : k.trend === "down" ? "▼" : "■"} ${Math.abs(k.pct).toFixed(1)}%</span>`}
            <div style=${{ width: "55%" }}>${Sparkline({ data: k.spark, color: k.s.color })}</div>
          </div>
        </div>`
      )}
    </div>

    <div className="grid two-col" style=${{ marginTop: "18px" }}>
      <div className="card">
        <div className="card-head"><div className="card-title">Climate Trend · Last 24h</div><div className="card-sub">Temperature & Humidity</div></div>
        <${TrendChart} points=${history} series=${tempSeries} height=${280} />
      </div>
      <div className="card">
        <div className="card-head"><div className="card-title">Live Gauges</div><div className="card-sub">Real-time status</div></div>
        <div className="grid" style=${{ gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
          <${Gauge} value=${co2v} min=${300} max=${1400} safeMin=${400} safeMax=${1000} unit="ppm" label="Air Quality" color=${SENSORS[2].color} status=${statuses.co2} />
          <${Gauge} value=${powv} min=${0} max=${4} safeMin=${0} safeMax=${3.2} unit="kW" label="Power Load" color=${SENSORS[4].color} status=${statuses.power} />
        </div>
        <div className="card-sub" style=${{ marginTop: "10px", textAlign: "center" }}>Optimal ranges are highlighted by gauge color</div>
      </div>
    </div>

    <div className="grid two-col" style=${{ marginTop: "18px" }}>
      <div className="card">
        <div className="card-head"><div className="card-title">Air Quality Trend</div><div className="card-sub">CO₂ concentration (ppm)</div></div>
        <${TrendChart} points=${history} series=${co2Series} height=${240} />
      </div>
      <div className="card">
        <div className="card-head"><div className="card-title">Recent Alerts</div><button className="btn btn-ghost" style=${{ fontSize: "12px", padding: "6px 10px" }} onClick=${onAlerts}>View all →</button></div>
        ${recentAlerts.length === 0
          ? html`<div className="alert-empty"><div className="big">✅</div>All systems normal</div>`
          : html`<div className="alerts">${recentAlerts.slice(0, 3).map(
              (a) => html`<div key=${a.id} className=${"alert sev-" + a.severity}>
                <div className="alert-ico">${a.severity === "high" ? "⛔" : "⚠️"}</div>
                <div className="alert-body"><div className="alert-msg">${a.message}</div><div className="alert-time">${fmtTime(a.time)}</div></div>
              </div>`
            )}</div>`}
      </div>
    </div>
  </div>`;
}

function SensorsView({ history, statuses }) {
  const last = history[history.length - 1];
  return html`<div>
    <div className="section-title"><span className="bar"></span>Sensor Nodes · Wireless Sensor Network</div>
    <div className="grid three-col">
      ${SENSORS.map((s) => {
        const v = last.values[s.id];
        const st = statuses[s.id] || "ok";
        const spark = history.slice(-24).map((p) => (s.boolean ? (p.values[s.id] ? 1 : 0) : p.values[s.id]));
        return html`<div key=${s.id} className="card">
          <div className="sensor-row" style=${{ marginBottom: "12px", border: "none", background: "transparent", padding: "0" }}>
            <div className="sensor-ico" style=${{ color: s.color }}>${s.icon}</div>
            <div className="sensor-meta">
              <div className="sensor-name">${s.name}</div>
              <div className="sensor-range">${s.location} · ${s.node}</div>
            </div>
            <div style=${{ textAlign: "right" }}>
              <div className="sensor-val">${s.boolean ? (v ? "Active" : "Clear") : v.toFixed(s.unit === "ppm" ? 0 : 1)}<small> ${s.unit}</small></div>
              <${Pill} status=${st}>${st === "ok" ? "OK" : st === "warn" ? "WATCH" : "ALERT"}<//>
            </div>
          </div>
          ${!s.boolean && html`<${Sparkline} data=${spark} color=${s.color} height=${34} />`}
          <div className="sensor-range" style=${{ marginTop: "8px" }}>Safe range: ${s.safeMin} – ${s.safeMax} ${s.unit}</div>
        </div>`;
      })}
    </div>
  </div>`;
}

function AnalyticsView({ history, last, statuses }) {
  const power = last.values.power;
  const rooms = [
    { label: "Living", p: 0.3 },
    { label: "Bedroom", p: 0.24 },
    { label: "Kitchen", p: 0.22 },
    { label: "Bath", p: 0.1 },
    { label: "Garage", p: 0.14 },
  ];
  const items = rooms.map((r) => ({ label: r.label, value: +(power * r.p * rand(0.9, 1.1)).toFixed(2), color: "#5b8cff" }));
  const counts = { ok: 0, warn: 0, bad: 0 };
  Object.values(statuses).forEach((s) => counts[s] != null && counts[s]++);
  const seg = [
    { label: "Normal", value: counts.ok || 1, color: "var(--good)" },
    { label: "Watch", value: counts.warn || 0, color: "var(--warn)" },
    { label: "Alert", value: counts.bad || 0, color: "var(--bad)" },
  ];
  const lightSeries = [{ key: "light", color: SENSORS[3].color, label: "Light (lux)" }];
  const noiseSeries = [{ key: "noise", color: SENSORS[5].color, label: "Noise (dB)" }];
  return html`<div>
    <div className="section-title"><span className="bar"></span>Data Analytics & Visualisation</div>
    <div className="grid two-col">
      <div className="card">
        <div className="card-head"><div className="card-title">Power Consumption by Room</div><div className="card-sub">Live distribution (kW)</div></div>
        <${BarChart} items=${items} unit="kW" />
      </div>
      <div className="card">
        <div className="card-head"><div className="card-title">Sensor Health</div><div className="card-sub">Network status mix</div></div>
        <${Doughnut} segments=${seg} centerText=${SENSORS.length} centerSub="Nodes" />
      </div>
    </div>
    <div className="grid two-col" style=${{ marginTop: "18px" }}>
      <div className="card">
        <div className="card-head"><div className="card-title">Ambient Light</div><div className="card-sub">Lux over time</div></div>
        <${TrendChart} points=${history} series=${lightSeries} height=${240} />
      </div>
      <div className="card">
        <div className="card-head"><div className="card-title">Noise Monitoring</div><div className="card-sub">Decibels over time</div></div>
        <${TrendChart} points=${history} series=${noiseSeries} height=${240} />
      </div>
    </div>
  </div>`;
}

function AlertsView({ alerts, onSimulate }) {
  return html`<div>
    <div className="section-title"><span className="bar"></span>Alerts & Notifications</div>
    <div className="card" style=${{ marginBottom: "18px" }}>
      <div style=${{ display: "flex", flexWrap: "wrap", gap: "14px", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <div className="card-title">Threshold Monitoring</div>
          <div className="card-sub">Abnormal readings trigger automatic alerts</div>
        </div>
        <button className="btn btn-primary" onClick=${onSimulate}>⚡ Simulate Event</button>
      </div>
      <div className="grid three-col" style=${{ marginTop: "14px" }}>
        ${SENSORS.filter((s) => !s.boolean).map(
          (s) => html`<div key=${s.id} className="mini-stat"><div className="v" style=${{ fontSize: "15px", color: s.color }}>${s.name}</div><div className="l">${s.safeMin} – ${s.safeMax} ${s.unit}</div></div>`
        )}
      </div>
    </div>
    <div className="card">
      <div className="card-head"><div className="card-title">Alert Log</div><div className="card-sub">${alerts.length} events recorded</div></div>
      ${alerts.length === 0
        ? html`<div className="alert-empty"><div className="big">🔔</div>No alerts yet — system healthy</div>`
        : html`<div className="alerts">${alerts.map(
            (a) => html`<div key=${a.id} className=${"alert sev-" + a.severity}>
              <div className="alert-ico">${a.severity === "high" ? "⛔" : "⚠️"}</div>
              <div className="alert-body">
                <div className="alert-msg">${a.message}</div>
                <div className="alert-time">${fmtDate(a.time)} · ${fmtTime(a.time)} · ${a.node}</div>
              </div>
              <${Pill} status=${a.severity === "high" ? "bad" : "warn"}>${a.severity === "high" ? "HIGH" : "MEDIUM"}<//>
            </div>`
          )}</div>`}
    </div>
  </div>`;
}

/* ---------------- App ---------------- */

const NAV = [
  { id: "dashboard", label: "Dashboard", ico: "🏠" },
  { id: "sensors", label: "Sensors", ico: "📡" },
  { id: "analytics", label: "Analytics", ico: "📊" },
  { id: "alerts", label: "Alerts", ico: "🔔" },
];

function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem("theme") || "dark");
  const [view, setView] = useState("dashboard");
  const [history, setHistory] = useState(seedHistory);
  const [statuses, setStatuses] = useState({});
  const [alerts, setAlerts] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [now, setNow] = useState(new Date());
  const [activeCount, setActiveCount] = useState(0);

  const forcedRef = useRef(null);
  const alertStateRef = useRef({});
  const tickRef = useRef(() => {});
  const toastSeq = useRef(0);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (a) => {
      const id = ++toastSeq.current;
      setToasts((prev) => [...prev, { id, ...a }]);
      setTimeout(() => removeToast(id), 4800);
    },
    [removeToast]
  );

  const addAlert = useCallback(
    (a) => {
      setAlerts((prev) => [a, ...prev].slice(0, 80));
      pushToast(a);
    },
    [pushToast]
  );

  const tick = useCallback(() => {
    setHistory((prev) => {
      const t = new Date();
      const f = forcedRef.current;
      const values = {};
      SENSORS.forEach((s) => {
        if (s.id === "motion") values.motion = Math.random() < motionProb(t.getHours());
        else if (s.id === "leak") values.leak = !!(f && f.id === "leak" && Date.now() < f.until);
        else {
          let v = sensorValueAt(s, t, null);
          if (f && f.id === s.id && Date.now() < f.until) v = f.value;
          values[s.id] = v;
        }
      });
      const next = [...prev, { t, values }];
      return next.length > MAX ? next.slice(next.length - MAX) : next;
    });
  }, []);
  tickRef.current = tick;

  useEffect(() => {
    const id = setInterval(() => tickRef.current(), 3500);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const last = history[history.length - 1];
    if (!last) return;
    const st = {};
    let bad = 0;
    SENSORS.forEach((s) => {
      if (s.id === "motion") {
        st.motion = "ok";
        return;
      }
      if (s.id === "leak") {
        const v = last.values.leak;
        const was = alertStateRef.current.leak;
        st.leak = v ? "bad" : "ok";
        if (v) bad++;
        if (v && !was) {
          addAlert({
            id: "al" + Date.now() + s.id,
            sensorId: s.id,
            message: "Water leak detected in " + s.location,
            time: new Date(),
            node: s.node,
            severity: "high",
          });
        }
        alertStateRef.current.leak = v;
        return;
      }
      const v = last.values[s.id];
      const s2 = statusOf(s, v);
      st[s.id] = s2;
      if (s2 === "bad") bad++;
      const was = alertStateRef.current[s.id];
      if (s2 === "bad" && !was) {
        const hi = v > s.safeMax ? v - s.safeMax : s.safeMin - v;
        const span = s.safeMax - s.safeMin;
        const severity = hi / span > 0.2 ? "high" : "medium";
        const dir = v > s.safeMax ? "HIGH" : "LOW";
        addAlert({
          id: "al" + Date.now() + s.id,
          sensorId: s.id,
          message: s.name + " " + dir + ": " + v.toFixed(s.unit === "ppm" ? 0 : 1) + s.unit + " (safe " + (v > s.safeMax ? "≤ " + s.safeMax : "≥ " + s.safeMin) + s.unit + ")",
          time: new Date(),
          node: s.node,
          severity,
        });
      }
      alertStateRef.current[s.id] = s2 === "bad";
    });
    setStatuses(st);
    setActiveCount(bad);
  }, [history, addAlert]);

  const simulateEvent = () => {
    const targets = [
      ...NUMERIC.map((s) => ({ s, kind: "num" })),
      { s: SENSORS.find((s) => s.id === "leak"), kind: "leak" },
    ];
    const pick = targets[Math.floor(Math.random() * targets.length)];
    if (pick.kind === "leak") {
      forcedRef.current = { id: "leak", until: Date.now() + 16000 };
    } else {
      const s = pick.s;
      const over = Math.random() > 0.5;
      const value = over ? s.safeMax + (s.safeMax - s.safeMin) * 0.35 : s.safeMin - (s.safeMax - s.safeMin) * 0.3;
      forcedRef.current = { id: s.id, value, until: Date.now() + 16000 };
    }
    tickRef.current();
  };

  const last = history[history.length - 1];

  return html`<div>
    <div className="bg-blobs"><span className="blob-1"></span><span className="blob-2"></span><span className="blob-3"></span></div>
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">🏡</div>
          <div><div className="brand-name">HomeSense</div><div className="brand-sub">WSN Monitor</div></div>
        </div>
        <div className="nav-label">Navigation</div>
        <nav className="nav">
          ${NAV.map(
            (n) => html`<div key=${n.id} className=${"nav-item" + (view === n.id ? " active" : "")} onClick=${() => setView(n.id)}>
              <span className="ico">${n.ico}</span>${n.label}
            </div>`
          )}
        </nav>
        <div className="sidebar-foot">Simulated IoT data<br />v1.0 · No backend</div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <div className="topbar-title">${NAV.find((n) => n.id === view).label}</div>
            <div className="topbar-sub">${view === "dashboard" ? "Real-time smart home overview" : view === "sensors" ? "Wireless sensor nodes" : view === "analytics" ? "Trends & consumption" : "Threshold & notification log"}</div>
          </div>
          <div className="topbar-spacer"></div>
          <div className="live-badge"><span className="live-dot"></span>LIVE</div>
          <div className="clock">${fmtTime(now)}</div>
          <button className="btn btn-primary" onClick=${simulateEvent}>⚡ Event</button>
          <button className="theme-toggle" onClick=${toggleTheme} aria-label="Toggle theme"><span className="knob">${theme === "dark" ? "🌙" : "☀️"}</span></button>
        </header>

        <div className="content">
          <div className="view" key=${view}>
            ${view === "dashboard" && html`<${Dashboard} history=${history} statuses=${statuses} alerts=${alerts} onAlerts=${() => setView("alerts")} />`}
            ${view === "sensors" && html`<${SensorsView} history=${history} statuses=${statuses} />`}
            ${view === "analytics" && html`<${AnalyticsView} history=${history} last=${last} statuses=${statuses} />`}
            ${view === "alerts" && html`<${AlertsView} alerts=${alerts} onSimulate=${simulateEvent} />`}
          </div>
        </div>
      </main>
    </div>

    <div className="toasts">
      ${toasts.map(
        (t) => html`<div key=${t.id} className="toast">
          <div className="toast-ico">${t.severity === "high" ? "⛔" : "⚠️"}</div>
          <div style=${{ flex: 1 }}>
            <div className="toast-title">${t.severity === "high" ? "Critical Alert" : "Warning"}</div>
            <div className="toast-msg">${t.message}</div>
            <div className="toast-bar"></div>
          </div>
        </div>`
      )}
    </div>
  </div>`;
}

ReactDOM.createRoot(document.getElementById("root")).render(html`<${App} />`);
