/* Klima-Radar – Seitenlogik. Keine Build-Schritte, nur Chart.js vom CDN. */
(() => {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nf = (d = 0) => new Intl.NumberFormat("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d });
  const CAT = { wissenschaft: "Wissenschaft", news: "Nachrichten", extremwetter: "Extremwetter", analyse: "Analyse & Kritik", video: "Video" };
  const YEAR_MS = 365.25 * 24 * 3600 * 1000;

  const load = (p) => fetch(`${p}?v=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);

  function rel(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    const h = (Date.now() - d) / 36e5;
    if (h < 1) return "vor wenigen Minuten";
    if (h < 24) return `vor ${Math.round(h)} Std.`;
    if (h < 48) return "gestern";
    return d.toLocaleDateString("de-DE", { day: "numeric", month: "short" });
  }
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  /* ---------- Kopf ---------- */
  $("#dateline").textContent = new Date().toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  /* ---------- Segment-Schalter ---------- */
  function seg(id, onChange) {
    const el = $(id);
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      el.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      onChange(b.dataset.v);
    });
    return () => el.querySelector('[aria-pressed="true"]').dataset.v;
  }

  /* ---------- Tageslage ---------- */
  function renderCurated(c) {
    if (!c || !Array.isArray(c.items) || !c.items.length) return;
    const d = new Date(c.generated_at || c.date);
    const stale = (Date.now() - d) / 36e5 > 36;
    $("#curated-meta").textContent = `Von Claude ausgewählt und zusammengefasst · Stand ${d.toLocaleString("de-DE", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}${stale ? " · (nicht von heute)" : ""}`;
    const paras = String(c.lede || "").split(/\n\s*\n/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("");
    $("#lede").innerHTML = paras || "";
    $("#picks").innerHTML = c.items.map((it) => `
      <article class="pick">
        <div class="badges"><span class="badge lang">${esc((it.lang || "").toUpperCase())}</span><span class="badge cat-${esc(it.category)}">${esc(CAT[it.category] || it.category || "")}</span><span>${esc(it.source)}</span></div>
        <h3><a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a></h3>
        <p>${esc(it.summary)}</p>
        ${it.why ? `<div class="why">${esc(it.why)}</div>` : ""}
      </article>`).join("");
  }

  /* ---------- Feed ---------- */
  let ALL = [];
  let shown = 60;
  const getCat = seg("#f-cat", () => { shown = 60; renderFeed(); });
  const getLang = seg("#f-lang", () => { shown = 60; renderFeed(); });
  $("#f-q").addEventListener("input", () => { shown = 60; renderFeed(); });
  $("#more").addEventListener("click", () => { shown += 60; renderFeed(); });

  function renderFeed() {
    const cat = getCat(), lang = getLang();
    const q = $("#f-q").value.trim().toLowerCase();
    const list = ALL.filter((it) =>
      (cat === "alle" || (it.tags || [it.category]).includes(cat)) &&
      (lang === "alle" || it.lang === lang) &&
      (!q || `${it.title} ${it.summary} ${it.source}`.toLowerCase().includes(q)));
    $("#f-count").textContent = `${list.length} Meldungen`;
    const dayAgo = Date.now() - 24 * 36e5;
    $("#feed").innerHTML = list.slice(0, shown).map((it) => {
      const isNew = new Date(it.first_seen) > dayAgo;
      const thumb = it.category === "video" && it.image ? `<img class="thumb" src="${esc(it.image)}" alt="" loading="lazy">` : "";
      return `<article class="item">
        ${thumb}
        <div class="badges"><span class="badge lang">${esc(it.lang.toUpperCase())}</span>${(it.tags || []).map((t) => `<span class="badge cat-${esc(t)}">${esc(CAT[t] || t)}</span>`).join("")}<span>${esc(it.source)}</span><span>· ${esc(rel(it.published || it.first_seen))}</span>${isNew ? '<span class="new">· neu</span>' : ""}</div>
        <h3><a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a></h3>
        ${it.summary ? `<p>${esc(it.summary)}</p>` : ""}
      </article>`;
    }).join("") || '<p class="empty">Keine Meldungen für diese Auswahl.</p>';
    $("#more").hidden = list.length <= shown;
  }

  function renderStatus(s) {
    if (!s) return;
    const ok = s.sources.filter((x) => x.ok).length;
    $("#status summary").textContent = `Quellenstatus: ${ok} von ${s.sources.length} erreichbar (Abruf ${rel(s.updated)})`;
    const rows = [...s.sources].sort((a, b) => a.name.localeCompare(b.name, "de"));
    $("#status-body").innerHTML = `<ul>${rows.map((x) => `<li><span class="${x.ok ? "ok" : "bad"}">${x.ok ? "✓" : "✗"}</span> ${esc(x.name)}${x.ok ? ` – ${x.kept} übernommen` : ` – ${esc(x.error || "Fehler")}`}</li>`).join("")}</ul>`;
  }

  /* ---------- Emissionen & Budget ---------- */
  let E = null, B = null, charts = {};
  const getTarget = seg("#c-target", () => drawBudget());
  const getLike = seg("#c-like", () => drawBudget());

  function budgetNow(target, like) {
    const rb = B.remaining_budget;
    const start = new Date(rb.from + "T00:00:00Z");
    const rate = B.current_rate.total;
    const total = rb.targets[target][like];
    const remaining = total - rate * ((Date.now() - start) / YEAR_MS);
    const exhaust = new Date(start.getTime() + (total / rate) * YEAR_MS);
    return { total, remaining, exhaust, rate, start };
  }

  function tick() {
    if (!B) return;
    const t = budgetNow("1.5", "50%");
    $("#t-budget").textContent = t.remaining > 0 ? nf(3).format(t.remaining) : "aufgebraucht";
    const h = budgetNow(getTarget(), getLike());
    $("#hero-num").innerHTML = `${h.remaining > 0 ? nf(3).format(h.remaining) : "−" + nf(1).format(-h.remaining)}<small> Gt CO₂${h.remaining > 0 ? "" : " überschritten"}</small>`;
  }

  function drawBudget() {
    if (!B) return;
    const t = getTarget(), l = getLike();
    const h = budgetNow(t, l);
    const tLabel = t.replace(".", ",");
    $("#hero-label").textContent = `Verbleibendes Budget für ${tLabel} °C (${l.replace("%", " %")} Wahrscheinlichkeit)`;
    const yrs = h.remaining / h.rate;
    $("#hero-sub").textContent = h.remaining > 0
      ? `Bei heutigem Ausstoß (${nf(1).format(h.rate)} Gt CO₂/Jahr) in rund ${nf(1).format(yrs)} Jahren aufgebraucht – etwa ${h.exhaust.toLocaleDateString("de-DE", { month: "long", year: "numeric" })}. Ausgangswert: ${nf(0).format(h.total)} Gt ab ${new Date(h.start).toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" })}.`
      : `Bei heutigem Ausstoß rechnerisch seit ${h.exhaust.toLocaleDateString("de-DE", { month: "long", year: "numeric" })} aufgebraucht.`;
    tick();
    if (E) drawCumulative();
  }

  function legend(el, items) {
    el.innerHTML = items.map((i) => `<span><i class="${i.dash ? "dash" : ""}" style="background:${i.color};color:${i.color}"></i>${esc(i.label)}</span>`).join("");
  }

  function baseOptions(yTitle) {
    const grid = css("--grid"), txt = css("--text-secondary");
    return {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: css("--surface-1"), titleColor: css("--text-primary"), bodyColor: css("--text-primary"),
          borderColor: css("--border"), borderWidth: 1, padding: 10, boxPadding: 4,
          filter: (ctx) => ctx.raw != null && !ctx.dataset.noTooltip,
          callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${nf(1).format(ctx.raw)} Gt` },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: txt, maxRotation: 0, autoSkip: true, autoSkipPadding: 18 }, border: { color: grid } },
        y: { beginAtZero: true, grid: { color: grid }, border: { display: false }, ticks: { color: txt, callback: (v) => nf(0).format(v) }, title: { display: false, text: yTitle } },
      },
      elements: { point: { radius: 0, hoverRadius: 5, hitRadius: 8 }, line: { borderWidth: 2, tension: 0 } },
    };
  }

  function drawAnnual() {
    const s = E.series;
    const cr = B.current_rate;
    const lastYear = s[s.length - 1].year;
    const years = s.map((x) => x.year);
    const proj = [];
    if (cr.previous_year > lastYear) proj.push({ year: cr.previous_year, fossil: cr.previous_fossil, total: cr.previous_total });
    if (cr.year > lastYear) proj.push({ year: cr.year, fossil: cr.fossil, total: cr.total });
    proj.forEach((p) => years.push(p.year));
    const n = years.length, nReal = s.length;
    const realF = s.map((x) => x.fossil).concat(proj.map(() => null));
    const realT = s.map((x) => x.total).concat(proj.map(() => null));
    const pF = Array(n).fill(null), pT = Array(n).fill(null);
    if (proj.length) {
      pF[nReal - 1] = s[nReal - 1].fossil; pT[nReal - 1] = s[nReal - 1].total;
      proj.forEach((p, i) => { pF[nReal + i] = p.fossil; pT[nReal + i] = p.total; });
    }
    const c1 = css("--series-1"), c2 = css("--series-2");
    legend($("#lg-annual"), [
      { label: "Gesamt (fossil + Landnutzung)", color: c2 },
      { label: "Fossil (inkl. Zement)", color: c1 },
      ...(proj.length ? [{ label: `Schätzung/Projektion ${proj.map((p) => p.year).join(", ")}`, color: css("--text-secondary"), dash: true }] : []),
    ]);
    charts.annual?.destroy();
    charts.annual = new Chart($("#ch-annual"), {
      type: "line",
      data: {
        labels: years,
        datasets: [
          { label: "Gesamt", data: realT, borderColor: c2, backgroundColor: c2 },
          { label: "Fossil", data: realF, borderColor: c1, backgroundColor: c1 },
          { label: "Gesamt (Projektion)", data: pT, borderColor: c2, backgroundColor: c2, borderDash: [5, 4], spanGaps: true, pointRadius: (ctx) => (ctx.dataIndex >= nReal ? 3 : 0) },
          { label: "Fossil (Projektion)", data: pF, borderColor: c1, backgroundColor: c1, borderDash: [5, 4], spanGaps: true, pointRadius: (ctx) => (ctx.dataIndex >= nReal ? 3 : 0) },
        ],
      },
      options: (() => {
        const o = baseOptions("Gt CO₂/Jahr");
        o.plugins.tooltip.filter = (ctx) => ctx.raw != null && !(ctx.dataset.label.includes("Projektion") && ctx.dataIndex < nReal);
        return o;
      })(),
    });
    const rows = years.map((y, i) => [y, realT[i] ?? pT[i], realF[i] ?? pF[i], i >= nReal]).reverse();
    $("#tb-annual").innerHTML = `<table><tr><th>Jahr</th><th>Gesamt</th><th>Fossil</th></tr>${rows.map((r) => `<tr><td>${r[0]}${r[3] ? "*" : ""}</td><td>${r[1] != null ? nf(2).format(r[1]) : "–"}</td><td>${r[2] != null ? nf(2).format(r[2]) : "–"}</td></tr>`).join("")}</table><div>* Schätzung bzw. Projektion des Global Carbon Budget</div>`;
  }

  // Beschriftet die Budgetlinien direkt am rechten Rand
  const lineLabels = {
    id: "lineLabels",
    afterDatasetsDraw(chart) {
      const { ctx, chartArea } = chart;
      chart.data.datasets.forEach((ds, i) => {
        if (!ds.lineLabel) return;
        const meta = chart.getDatasetMeta(i);
        const pt = meta.data[meta.data.length - 1];
        if (!pt) return;
        ctx.save();
        ctx.font = `${ds.emph ? 600 : 400} 12px system-ui, sans-serif`;
        ctx.fillStyle = ds.emph ? css("--text-primary") : css("--text-secondary");
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(ds.lineLabel, chartArea.right - 2, pt.y - 3);
        ctx.restore();
      });
    },
  };

  function drawCumulative() {
    const s = E.series.filter((x) => x.cumulative_total != null);
    const cr = B.current_rate, rb = B.remaining_budget;
    const t = getTarget(), l = getLike();
    const startYear = Number(rb.from.slice(0, 4));
    const lastReal = s[s.length - 1];
    const END = 2060;
    const years = [];
    for (let y = s[0].year; y <= END; y++) years.push(y);
    const idx = (y) => y - s[0].year;
    const real = years.map((y) => (y <= lastReal.year ? s[idx(y)]?.cumulative_total ?? null : null));
    // Fortschreibung
    const proj = years.map(() => null);
    let c = lastReal.cumulative_total;
    proj[idx(lastReal.year)] = c;
    const cum = {}; cum[lastReal.year] = c;
    for (let y = lastReal.year + 1; y <= END; y++) {
      const annual = y === cr.previous_year ? cr.previous_total : cr.total;
      c += annual; cum[y] = c; proj[idx(y)] = c;
    }
    const base = (startYear - 1 <= lastReal.year ? s[idx(startYear - 1)].cumulative_total : cum[startYear - 1]);
    const ink = css("--text-primary"), soft = css("--text-tertiary"), c2 = css("--series-2");
    const targets = ["1.5", "1.7", "2.0"];
    const budgetSets = targets.map((tg) => {
      const v = base + rb.targets[tg][l];
      const emph = tg === t;
      return {
        label: `Grenze ${tg.replace(".", ",")} °C`, data: years.map(() => v), borderColor: emph ? ink : soft,
        borderWidth: emph ? 2 : 1, borderDash: emph ? [] : [2, 3], pointRadius: 0, pointHitRadius: 0,
        lineLabel: `${tg.replace(".", ",")} °C (${l.replace("%", " %")}): ${nf(0).format(v)} Gt`, emph,
      };
    });
    legend($("#lg-cum"), [
      { label: "Kumuliert seit 1850 (inkl. Landnutzung)", color: c2 },
      { label: "Fortschreibung bei heutigem Ausstoß", color: c2, dash: true },
      { label: "Budgetgrenzen (gewählte hervorgehoben)", color: ink },
    ]);
    charts.cum?.destroy();
    charts.cum = new Chart($("#ch-cum"), {
      type: "line",
      data: {
        labels: years,
        datasets: [
          { label: "Kumuliert", data: real, borderColor: c2, backgroundColor: c2 },
          { label: "Fortschreibung", data: proj, borderColor: c2, backgroundColor: c2, borderDash: [5, 4] },
          ...budgetSets,
        ],
      },
      options: (() => {
        const o = baseOptions("Gt CO₂");
        o.plugins.tooltip.filter = (ctx) => ctx.raw != null && !(ctx.dataset.label === "Fortschreibung" && ctx.dataIndex === idx(lastReal.year));
        return o;
      })(),
      plugins: [lineLabels],
    });
    const rows = [];
    for (let y = END; y >= s[0].year; y -= (y > lastReal.year ? 5 : 1)) {
      const v = real[idx(y)] ?? proj[idx(y)];
      if (v != null) rows.push(`<tr><td>${y}${y > lastReal.year ? "*" : ""}</td><td>${nf(0).format(v)}</td></tr>`);
    }
    $("#tb-cum").innerHTML = `<table><tr><th>Jahr</th><th>Kumuliert (Gt)</th></tr>${rows.join("")}</table><div>* Fortschreibung mit ${nf(1).format(cr.total)} Gt/Jahr. Budgetgrenze = kumulierte Emissionen bis Ende ${startYear - 1} (${nf(0).format(base)} Gt) + verbleibendes Budget.</div>`;
  }

  function renderTicker() {
    const cr = B.current_rate;
    $("#t-rate").textContent = nf(0).format((cr.total * 1e9) / (YEAR_MS / 1000));
    $("#t-year").textContent = cr.year;
    $("#t-annual").textContent = nf(1).format(cr.total);
    $("#t-annual-s").textContent = `Gt CO₂ (${cr.status}, ${cr.previous_year}: ${nf(1).format(cr.previous_total)})`;
    $("#t-warm").textContent = `${nf(2).format(B.warming.human_induced_2025)} °C`;
    $("#t-warm-s").textContent = "2025, gegenüber 1850–1900";
    $("#srcnote").innerHTML = `Quellen: Emissionen – <a href="${esc(E?.source_url || "https://github.com/owid/co2-data")}" target="_blank" rel="noopener">${esc(E?.source || "Global Carbon Budget / Our World in Data")}</a>${E ? ` (Stand ${new Date(E.updated).toLocaleDateString("de-DE")})` : ""}; aktuelle Jahresrate – <a href="${esc(cr.source_url)}" target="_blank" rel="noopener">${esc(cr.source)}</a>; verbleibendes Budget – <a href="${esc(B.remaining_budget.source_url)}" target="_blank" rel="noopener">${esc(B.remaining_budget.source)}</a>. Die Live-Werte schreiben das Budget mit der aktuellen Jahresrate linear fort.`;
  }

  /* ---------- Start ---------- */
  Promise.all([load("data/news.json"), load("data/curated.json"), load("data/status.json"), load("data/emissions.json"), load("data/budget.json")])
    .then(([news, cur, status, em, bud]) => {
      renderCurated(cur);
      if (news) {
        ALL = news.items || [];
        $("#feed-meta").textContent = `Automatisch aus ${status ? status.sources.filter((x) => x.ok).length : "vielen"} Quellen gesammelt, letzte vier Tage · Abruf ${rel(news.updated)}`;
      }
      renderFeed();
      renderStatus(status);
      B = bud; E = em;
      if (B) {
        renderTicker();
        if (E) drawAnnual();
        drawBudget();
        setInterval(tick, 200);
      }
    });

  // Farben bei Wechsel hell/dunkel neu setzen
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (B && E) { renderTicker(); drawAnnual(); drawCumulative(); } });
})();
