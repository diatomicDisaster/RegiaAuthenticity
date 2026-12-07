"use strict";

// Tabs and their filters are rendered and applied generically from the embedded definitions,
// so adding a section, period or category in data/taxonomy.toml needs no change here.
(() => {
  const { tabs } = JSON.parse(document.getElementById("kit-data").textContent);
  const byKey = Object.fromEntries(tabs.map((tab) => [tab.key, tab]));
  // each tab keeps its own filters so switching tabs does not lose them
  const states = Object.fromEntries(
    tabs.map((tab) => [
      tab.key,
      { q: "", specific: false, selected: Object.fromEntries(tab.facets.map((f) => [f.key, new Set()])) },
    ]),
  );
  let active = tabs[0];

  // facets whose values together define the scope a ruling covers
  const SCOPE_FACETS = ["period", "gender", "culture", "rank"];

  const tabList = document.getElementById("tabs");
  const panel = document.getElementById("panel");
  const form = document.getElementById("filters");
  const summary = document.getElementById("summary");
  const results = document.getElementById("results");

  // searches ignore case and diacritics, so "nalebound" finds "Nålebound"
  const fold = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  for (const tab of tabs) {
    tab.options = Object.fromEntries(
      tab.facets.map((f) => [f.key, new Map(f.options.map((o, index) => [o.value, { ...o, index }]))]),
    );
    tab.ratingOrder = tab.facets.find((f) => f.key === "rating").options.map((o) => o.value);
    tab.itemCount = tab.items.length;
    for (const item of tab.items) {
      item.haystack = fold([item.name, item.group].join(" "));
      for (const ruling of item.rulings) ruling.haystack = fold([ruling.info, ruling.note].join(" "));
    }
  }

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
  };

  const state = () => states[active.key];
  const label = (facet, value) => active.options[facet].get(value).label;

  // --- URL state, so filtered views can be linked from the prose pages ---

  function readUrl() {
    const params = new URLSearchParams(location.search);
    active = byKey[params.get("tab")] ?? tabs[0];
    state().q = params.get("q") ?? "";
    state().specific = params.get("specific") === "1";
    for (const { key } of active.facets) {
      const wanted = (params.get(key) ?? "").split(",").filter((value) => active.options[key].has(value));
      state().selected[key] = new Set(wanted);
    }
  }

  function writeUrl() {
    const params = new URLSearchParams();
    if (active !== tabs[0]) params.set("tab", active.key);
    if (state().q) params.set("q", state().q);
    if (state().specific) params.set("specific", "1");
    for (const { key } of active.facets) {
      if (state().selected[key].size) params.set(key, [...state().selected[key]].join(","));
    }
    const query = params.toString().replace(/%2C/g, ",");
    try {
      history.replaceState(null, "", query ? `?${query}` : location.pathname);
    } catch {
      // some browsers refuse replaceState on file:// URLs; filtering still works
    }
  }

  // --- tabs ---

  function buildTabs() {
    for (const tab of tabs) {
      tabList.append(
        el("button", { type: "button", role: "tab", id: `tab-${tab.key}`, className: "tab", textContent: tab.label }),
      );
    }
    tabList.addEventListener("click", (event) => {
      const button = event.target.closest("[role=tab]");
      if (button) selectTab(button.id.replace("tab-", ""));
    });
    // arrow keys move between tabs, as in the WAI-ARIA tabs pattern
    tabList.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!step) return;
      const next = tabs[(tabs.indexOf(active) + step + tabs.length) % tabs.length];
      selectTab(next.key);
      document.getElementById(`tab-${next.key}`).focus();
    });
  }

  function selectTab(key) {
    active = byKey[key];
    buildFacets();
    form.q.value = state().q;
    collapseOnNarrow();
    update();
  }

  // --- filter panel ---

  function buildFacets() {
    const container = document.getElementById("facets");
    container.replaceChildren();
    for (const facet of active.facets) {
      const body = el("div", { className: "options" });
      for (const option of facet.options) {
        body.append(
          el(
            "label",
            { className: "option" },
            el("input", { type: "checkbox", name: facet.key, value: option.value }),
            el("span", { textContent: option.label }),
            option.hint && el("small", { textContent: option.hint }),
          ),
        );
      }
      container.append(
        el("details", { className: "facet", open: true, id: `facet-${facet.key}` },
          el("summary", {}, facet.label, el("span", { className: "count" })),
          body,
        ),
      );
    }
  }

  // on narrow screens the open facets would push the results far down the page
  function collapseOnNarrow() {
    if (!matchMedia("(max-width: 51.99rem)").matches) return;
    for (const { key } of active.facets) {
      document.getElementById(`facet-${key}`).open = state().selected[key].size > 0;
    }
  }

  function syncControls() {
    for (const tab of tabList.children) {
      const selected = tab.id === `tab-${active.key}`;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    panel.setAttribute("aria-labelledby", `tab-${active.key}`);
    for (const box of form.querySelectorAll("#facets input[type=checkbox]")) {
      box.checked = state().selected[box.name].has(box.value);
    }
    for (const { key } of active.facets) {
      const count = state().selected[key].size;
      document.querySelector(`#facet-${key} .count`).textContent = count ? String(count) : "";
    }
    form.specific.checked = state().specific;
  }

  // --- matching ---

  // each facet is a predicate: values are OR-ed within a facet and facets are AND-ed
  const inSelection = (key, values) => {
    const chosen = state().selected[key];
    return chosen.size === 0 || values.some((value) => chosen.has(value));
  };

  function matchingRulings(item, query) {
    if (!inSelection("category", [item.category])) return [];
    const nameHit = query && item.haystack.includes(query);
    return item.rulings.filter(
      (ruling) =>
        active.facets.every(({ key }) => key === "category" || inSelection(key, ruling.f[key])) &&
        (!query || nameHit || ruling.haystack.includes(query)),
    );
  }

  // The scope points (period x gender x culture x rank) a ruling covers inside the current filters.
  function scopePoints(ruling, dims) {
    let points = [""];
    for (const key of dims) {
      const chosen = state().selected[key];
      const values = ruling.f[key].filter((value) => chosen.size === 0 || chosen.has(value));
      points = points.flatMap((prefix) => values.map((value) => `${prefix}|${value}`));
    }
    return points;
  }

  // A ruling is overridden when, for every point it covers inside the current filters, a narrower
  // ruling of the same variant gives a different rating; broader rulings still apply elsewhere.
  function markOverridden(rulings) {
    const dims = active.facets.map((f) => f.key).filter((key) => SCOPE_FACETS.includes(key));
    const byPoint = new Map();
    for (const ruling of rulings) {
      ruling.size = dims.reduce((n, key) => n * ruling.f[key].length, 1);
      ruling.points = scopePoints(ruling, dims);
      for (const point of ruling.points) {
        if (!byPoint.has(point)) byPoint.set(point, []);
        byPoint.get(point).push(ruling);
      }
    }
    for (const ruling of rulings) {
      ruling.overridden =
        ruling.points.length > 0 &&
        ruling.points.every((point) =>
          byPoint
            .get(point)
            .some(
              (other) =>
                other !== ruling &&
                (other.info ?? "") === (ruling.info ?? "") &&
                other.f.rating[0] !== ruling.f.rating[0] &&
                other.size < ruling.size,
            ),
        );
    }
  }

  // --- rendering ---

  // years are placed on a shared scale, so segment widths are proportional to period length
  function timeline(facet) {
    const first = facet.options[0].start;
    const span = facet.options[facet.options.length - 1].end - first + 1;
    return { first, span, at: (year) => `${(((year - first) / span) * 100).toFixed(3)}%` };
  }

  // adjacent year ranges are joined for the screen-reader label only
  function joinRanges(ranges) {
    const joined = [];
    for (const [start, end] of [...ranges].sort((x, y) => x[0] - y[0])) {
      const last = joined[joined.length - 1];
      if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
      else joined.push([start, end]);
    }
    return joined;
  }

  // Filled blocks are the exact years a ruling covers; the faint ticks mark period boundaries.
  function periodStrip(ruling) {
    const facet = active.facets.find((f) => f.key === "period");
    if (!facet) return null;
    const scale = timeline(facet);
    const width = (start, end) => scale.at(scale.first + end - start + 1);
    const chosen = state().selected.period;
    const marks = facet.options.map((option) => {
      const mark = el("span", {
        className: chosen.has(option.value) ? "seg chosen" : "seg",
        title: `${option.label} ${option.hint}`,
      });
      mark.style.left = scale.at(option.start);
      mark.style.width = width(option.start, option.end);
      return mark;
    });
    const fills = ruling.r.map(([start, end]) => {
      const fill = el("span", { className: "seg on", title: start === end ? `${start}` : `${start}–${end}` });
      fill.style.left = scale.at(start);
      fill.style.width = width(start, end);
      return fill;
    });
    const strip = el("span", { className: "strip" }, ...marks, ...fills);
    const years = joinRanges(ruling.r).map(([start, end]) => (start === end ? `${start}` : `${start}–${end}`));
    strip.setAttribute("role", "img");
    strip.setAttribute("aria-label", `Years: ${years.join(", ")}`);
    return strip;
  }

  // One axis above the results labels the boundary years for every strip below it.
  function renderAxis() {
    const facet = active.facets.find((f) => f.key === "period");
    if (!facet) return null;
    const scale = timeline(facet);
    const last = facet.options[facet.options.length - 1];
    const marks = [...facet.options.map((o) => ({ year: o.start, at: scale.at(o.start) })), { year: last.end, at: "100%" }];
    const track = el("div", { className: "axis-track" }, el("div", { className: "axis-line" }));
    marks.forEach((mark, index) => {
      const side = index % 2 === 0 ? "above" : "below";
      const edge = index === 0 ? " first" : index === marks.length - 1 ? " last" : "";
      const tick = el("span", { className: "tick" });
      const text = el("span", { className: `tick-label ${side}${edge}`, textContent: String(mark.year) });
      tick.style.left = text.style.left = mark.at;
      track.append(tick, text);
    });
    const axis = el("div", { className: "axis" }, track);
    axis.setAttribute("aria-hidden", "true");
    return axis;
  }

  // a facet that lists every value is unrestricted, so only narrower scopes get a chip; a facet
  // filtered to one value is already known to the reader, so its chips would only repeat it
  function scopeChips(ruling) {
    const chips = [];
    for (const facet of active.facets) {
      if (!["gender", "culture", "rank"].includes(facet.key)) continue;
      if (state().selected[facet.key].size === 1) continue;
      const values = ruling.f[facet.key];
      if (values.length === facet.options.length) continue;
      for (const value of values) {
        chips.push(
          el("span", { className: `chip chip-${facet.key}`, textContent: label(facet.key, value), title: active.options[facet.key].get(value).hint ?? "" }),
        );
      }
    }
    return chips;
  }

  // one line per ruling: who it applies to, then the periods it covers
  function renderLine(ruling) {
    const line = el("div", { className: `line${ruling.overridden ? " overridden" : ""}` }, el("span", { className: "chips" }, ...scopeChips(ruling)), periodStrip(ruling));
    if (ruling.overridden) line.title = "Overridden here by a more specific ruling";
    return line;
  }

  // Rulings with the same rating, variant, note and restriction share one row; their lines are
  // stacked, so differences in who they apply to and when are read down the strips.
  function groupRulings(rulings) {
    const groups = new Map();
    for (const ruling of rulings) {
      const key = JSON.stringify([ruling.f.rating[0], ruling.info ?? "", ruling.note ?? "", ruling.f.restriction?.[0]]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(ruling);
    }
    return [...groups.values()];
  }

  function renderRow(rulings) {
    const [first] = rulings;
    const [rating] = first.f.rating;
    const allOverridden = rulings.every((ruling) => ruling.overridden);
    const restricted = first.f.restriction?.[0] === "restricted" && state().selected.restriction?.size !== 1;
    return el(
      "li",
      { className: `ruling rating-${rating}${allOverridden ? " overridden" : ""}` },
      el("span", { className: "badge", textContent: label("rating", rating), title: active.hints[rating] }),
      el(
        "span",
        { className: "ruling-info", textContent: first.info ?? "" },
        restricted && el("span", { className: "chip chip-restricted", textContent: "Restricted", title: "Extra prerequisites apply; see the definitions" }),
      ),
      el("div", { className: "lines" }, ...rulings.map(renderLine)),
      first.note && el("span", { className: "ruling-note", textContent: first.note }),
      allOverridden && el("span", { className: "overridden-label", textContent: "Overridden here by a more specific ruling" }),
    );
  }

  const ratingIndex = (ruling) => active.ratingOrder.indexOf(ruling.f.rating[0]);
  const firstPeriod = (ruling) => Math.min(...ruling.f.period?.map((p) => active.options.period.get(p).index ?? 0) ?? [0]);

  function renderCard({ item, rulings }) {
    const rows = groupRulings(rulings).sort(
      (a, b) => ratingIndex(a[0]) - ratingIndex(b[0]) || (a[0].info ?? "").localeCompare(b[0].info ?? ""),
    );
    for (const row of rows) row.sort((a, b) => firstPeriod(a) - firstPeriod(b));
    return el(
      "article",
      { className: "card" },
      el(
        "header",
        { className: "card-head" },
        item.group && el("span", { className: "item-group", textContent: `${item.group}:` }),
        el("h4", { className: "card-name", textContent: item.name }),
      ),
      el("ul", { className: "rulings" }, ...rows.map(renderRow)),
    );
  }

  function renderLegend() {
    const facet = active.facets.find((f) => f.key === "period");
    if (!facet) return null;
    const entries = facet.options.map((o) => `${o.label} ${o.hint}`);
    return el("p", { className: "strip-legend", textContent: `Periods: ${entries.join(" · ")}` });
  }

  function render() {
    const query = fold(state().q.trim());
    const cards = [];
    let rulingCount = 0;
    for (const item of active.items) {
      let rulings = matchingRulings(item, query);
      if (!rulings.length) continue;
      markOverridden(rulings);
      if (state().specific) rulings = rulings.filter((ruling) => !ruling.overridden);
      if (!rulings.length) continue;
      rulingCount += rulings.length;
      cards.push({ item, rulings, best: Math.min(...rulings.map(ratingIndex)) });
    }
    // items keep category order; within a category the best-rated come first
    const categories = active.facets.find((f) => f.key === "category").options.map((o) => o.value);
    cards.sort(
      (a, b) =>
        categories.indexOf(a.item.category) - categories.indexOf(b.item.category) || a.best - b.best,
    );

    summary.textContent = `Showing ${cards.length} of ${active.itemCount} items (${rulingCount} ${rulingCount === 1 ? "ruling" : "rulings"})`;
    const nodes = [];
    if (active.note) nodes.push(el("p", { className: "section-note", textContent: active.note }));
    if (!cards.length) {
      nodes.push(el("p", { className: "empty", textContent: "No items match these filters. Try removing one." }));
    } else {
      nodes.push(renderLegend(), renderAxis());
      let category = null;
      for (const card of cards) {
        if (card.item.category !== category) {
          category = card.item.category;
          nodes.push(el("h3", { className: "category", textContent: label("category", category) }));
        }
        nodes.push(renderCard(card));
      }
    }
    results.replaceChildren(...nodes.filter(Boolean));
  }

  function update() {
    syncControls();
    writeUrl();
    render();
  }

  form.addEventListener("change", (event) => {
    const box = event.target;
    if (box.type !== "checkbox") return;
    if (box.name === "specific") state().specific = box.checked;
    else state().selected[box.name][box.checked ? "add" : "delete"](box.value);
    update();
  });
  form.q.addEventListener("input", () => {
    state().q = form.q.value;
    update();
  });
  form.addEventListener("submit", (event) => event.preventDefault());
  document.getElementById("reset").addEventListener("click", () => {
    state().q = "";
    state().specific = false;
    form.q.value = "";
    for (const { key } of active.facets) state().selected[key].clear();
    update();
  });

  buildTabs();
  readUrl();
  buildFacets();
  form.q.value = state().q;
  collapseOnNarrow();
  update();
})();
