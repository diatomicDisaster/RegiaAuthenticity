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
      { q: "", specific: false, item: null, selected: Object.fromEntries(tab.facets.map((f) => [f.key, new Set()])) },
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
    tab.itemsById = new Map(tab.items.map((item) => [item.id, item]));
    for (const item of tab.items) {
      item.haystack = fold([item.name, item.group].join(" "));
      for (const ruling of item.rulings) ruling.haystack = fold([ruling.info, ruling.note].join(" "));
    }
  }

  // `tip` sets the hover hint shown by the shared tooltip below, in place of a native title
  const el = (tag, { tip, ...props } = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    if (tip) node.dataset.tip = tip;
    node.append(...children.filter(Boolean));
    return node;
  };

  const state = () => states[active.key];
  const label = (facet, value) => active.options[facet].get(value).label;

  // --- hover hints ---

  // Native title tooltips have a browser-fixed delay, so hints use one shared popup that appears
  // after TIP_DELAY_MS. It lives on <body> because the cards clip anything that overflows them.
  const TIP_DELAY_MS = 150;
  const tip = el("div", { className: "tip", role: "tooltip", hidden: true });
  document.body.append(tip);
  let tipTarget = null;
  let tipTimer = 0;

  function hideTip() {
    clearTimeout(tipTimer);
    tipTarget = null;
    tip.hidden = true;
  }

  function showTip(target) {
    tip.textContent = target.dataset.tip;
    tip.hidden = false;
    const box = target.getBoundingClientRect();
    const left = box.left + box.width / 2 - tip.offsetWidth / 2;
    const room = document.documentElement.clientWidth - tip.offsetWidth - 4;
    // above the target, or below it when there is no room above
    const above = box.top - tip.offsetHeight - 6;
    tip.style.left = `${Math.max(4, Math.min(left, room))}px`;
    tip.style.top = `${above >= 4 ? above : box.bottom + 6}px`;
  }

  results.addEventListener("mouseover", (event) => {
    const target = event.target.closest("[data-tip]");
    if (target === tipTarget) return;
    hideTip();
    if (!target) return;
    tipTarget = target;
    tipTimer = setTimeout(() => showTip(target), TIP_DELAY_MS);
  });
  results.addEventListener("mouseleave", hideTip);
  // fixed positioning would leave the popup behind when the page moves
  addEventListener("scroll", hideTip, { passive: true });

  // --- URL state, so filtered views can be linked from the prose pages ---

  function readUrl() {
    const params = new URLSearchParams(location.search);
    active = byKey[params.get("tab")] ?? tabs[0];
    state().q = params.get("q") ?? "";
    state().specific = params.get("specific") === "1";
    state().item = active.itemsById.has(params.get("item")) ? params.get("item") : null;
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
    if (state().item) params.set("item", state().item);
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

  const ratingOf = (ruling) => ruling.f.rating[0];
  const yearsText = ([start, end]) => (start === end ? `${start}` : `${start}–${end}`);
  const startYear = (ruling) => Math.min(...(ruling.r ?? []).map(([start]) => start));

  // Filled blocks are the exact years each ruling covers, coloured by its rating; the faint ticks
  // mark period boundaries. Broader rulings are drawn first so a narrower override paints over them.
  function periodStrip(rulings, dimFills) {
    const facet = active.facets.find((f) => f.key === "period");
    if (!facet) return null;
    const scale = timeline(facet);
    const width = (start, end) => scale.at(scale.first + end - start + 1);
    const chosen = state().selected.period;
    const marks = facet.options.map((option) => {
      const mark = el("span", {
        className: chosen.has(option.value) ? "seg chosen" : "seg",
        tip: `${option.label} ${option.hint}`,
      });
      mark.style.left = scale.at(option.start);
      mark.style.width = width(option.start, option.end);
      return mark;
    });
    const fills = [...rulings]
      .sort((a, b) => b.size - a.size)
      .flatMap((ruling) =>
        ruling.r.map((span) => {
          const rating = ratingOf(ruling);
          const dim = dimFills && ruling.overridden ? " overridden" : "";
          const fill = el("span", { className: `seg on rating-${rating}${dim}`, tip: `${label("rating", rating)} ${yearsText(span)}` });
          fill.style.left = scale.at(span[0]);
          fill.style.width = width(span[0], span[1]);
          return fill;
        }),
      );
    const strip = el("span", { className: "strip" }, ...marks, ...fills);
    // one phrase per rating, in the order the ratings first appear along the timeline
    const spoken = new Map();
    for (const ruling of [...rulings].sort((a, b) => startYear(a) - startYear(b))) {
      spoken.set(ratingOf(ruling), [...(spoken.get(ratingOf(ruling)) ?? []), ...ruling.r]);
    }
    const phrases = [...spoken].map(
      ([rating, ranges]) => `${label("rating", rating)} ${joinRanges(ranges).map(yearsText).join(", ")}`,
    );
    strip.setAttribute("role", "img");
    strip.setAttribute("aria-label", phrases.join("; "));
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
          el("span", { className: `chip chip-${facet.key}`, textContent: label(facet.key, value), tip: active.options[facet.key].get(value).hint }),
        );
      }
    }
    return chips;
  }

  const ratingIndex = (ruling) => active.ratingOrder.indexOf(ratingOf(ruling));
  const hasPeriods = () => active.facets.some((f) => f.key === "period");

  function badge(rating) {
    return el("span", { className: `badge rating-${rating}`, textContent: label("rating", rating), tip: active.hints[rating] });
  }

  // distinct ratings of some rulings, in the order they occur along the timeline
  const ratingsOf = (rulings) => [...new Set([...rulings].sort((a, b) => startYear(a) - startYear(b)).map(ratingOf))];

  // One line per scope: who it applies to, then the years it covers. Rulings that differ only in
  // period share the line, so a change of rating over time reads along a single strip.
  function groupLines(rulings) {
    const lines = new Map();
    for (const ruling of rulings) {
      const key = JSON.stringify(SCOPE_FACETS.filter((k) => k !== "period").map((k) => ruling.f[k] ?? []));
      if (!lines.has(key)) lines.set(key, []);
      lines.get(key).push(ruling);
    }
    return [...lines.values()].sort((a, b) => Math.min(...a.map(startYear)) - Math.min(...b.map(startYear)));
  }

  function renderLine(rulings) {
    const overridden = rulings.every((ruling) => ruling.overridden);
    const line = el(
      "div",
      { className: `line${overridden ? " overridden" : ""}` },
      el("span", { className: "chips" }, ...scopeChips(rulings[0])),
      periodStrip(rulings, !overridden),
    );
    if (overridden) line.dataset.tip = "Overridden here by a more specific ruling";
    return line;
  }

  // Rulings about the same variant (info, note, restriction) share one row, whatever their rating.
  // Without a period timeline a rating change would be invisible, so there it also splits rows.
  function groupRulings(rulings) {
    const groups = new Map();
    for (const ruling of rulings) {
      const key = JSON.stringify([ruling.info ?? "", ruling.note ?? "", ruling.f.restriction?.[0], hasPeriods() ? "" : ratingOf(ruling)]);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(ruling);
    }
    return [...groups.values()];
  }

  const bestRating = (rulings) => Math.min(...rulings.map(ratingIndex));

  // an info with links is rendered from its parts; the link targets are items of the same tab
  function infoNodes(ruling) {
    return (ruling.parts ?? [ruling.info ?? ""]).map((part) => {
      if (typeof part === "string") return part;
      const [text, id] = part;
      const link = el("a", { className: "xref", href: `?tab=${active.key}&item=${id}`, textContent: text });
      link.dataset.item = id;
      return link;
    });
  }

  function renderRow(rulings) {
    const [first] = rulings;
    const ratings = ratingsOf(rulings);
    const allOverridden = rulings.every((ruling) => ruling.overridden);
    const restricted = first.f.restriction?.[0] === "restricted" && state().selected.restriction?.size !== 1;
    // the strip colours carry the rating; a row without a timeline keeps a badge instead
    const classes = ["ruling", ratings.length > 1 ? "mixed" : `rating-${ratings[0]}`, allOverridden && "overridden"];
    return el(
      "li",
      { className: classes.filter(Boolean).join(" ") },
      el(
        "span",
        { className: "ruling-info" },
        ...infoNodes(first),
        restricted && el("span", { className: "chip chip-restricted", textContent: "Restricted" }),
        !hasPeriods() && badge(ratings[0]),
      ),
      el("div", { className: "lines" }, ...groupLines(rulings).map(renderLine)),
      first.note && el("span", { className: "ruling-note", textContent: first.note }),
      allOverridden && el("span", { className: "overridden-label", textContent: "Overridden here by a more specific ruling" }),
    );
  }

  // The linked item is highlighted; when the filters hide it, it is pinned above the results.
  function renderCard({ item, rulings }, hidden = false) {
    const linked = state().item === item.id;
    const rows = groupRulings(rulings).sort(
      (a, b) => bestRating(a) - bestRating(b) || (a[0].info ?? "").localeCompare(b[0].info ?? ""),
    );
    return el(
      "article",
      { className: linked ? "card linked" : "card", id: `item-${item.id}` },
      el(
        "header",
        { className: "card-head" },
        item.group && el("span", { className: "item-group", textContent: `${item.group}:` }),
        el("h4", { className: "card-name", textContent: item.name }),
        linked && el("button", { type: "button", className: "unpin", textContent: "Unpin" }),
      ),
      hidden && el("p", { className: "pin-note", textContent: "Shown because you followed a link. It does not match the current filters." }),
      el("ul", { className: "rulings" }, ...rows.map(renderRow)),
    );
  }

  function renderLegend() {
    const facet = active.facets.find((f) => f.key === "period");
    if (!facet) return null;
    const entries = facet.options.map((o) => `${o.label} ${o.hint}`);
    const ratings = active.facets.find((f) => f.key === "rating").options.map((o) =>
      el("span", { className: `key rating-${o.value}`, tip: o.hint }, el("span", { className: "swatch" }), o.label),
    );
    return el(
      "div",
      { className: "strip-legend" },
      el("p", { textContent: `Periods: ${entries.join(" · ")}` }),
      el("p", { className: "keys" }, ...ratings),
    );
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
    const pinned = state().item && !cards.some((card) => card.item.id === state().item) ? active.itemsById.get(state().item) : null;
    const nodes = [];
    if (active.note) nodes.push(el("p", { className: "section-note", textContent: active.note }));
    if (!cards.length) nodes.push(el("p", { className: "empty", textContent: "No items match these filters. Try removing one." }));
    if (cards.length || pinned) nodes.push(renderLegend(), renderAxis());
    if (pinned) {
      markOverridden(pinned.rulings);
      nodes.push(el("h3", { className: "category", textContent: "Linked item" }), renderCard({ item: pinned, rulings: pinned.rulings }, true));
    }
    let category = null;
    for (const card of cards) {
      if (card.item.category !== category) {
        category = card.item.category;
        nodes.push(el("h3", { className: "category", textContent: label("category", category) }));
      }
      nodes.push(renderCard(card));
    }
    hideTip();
    results.replaceChildren(...nodes.filter(Boolean));
  }

  // Scrolls to the linked card; used when a link is followed and when a page opens with ?item=.
  function reveal() {
    const card = state().item && document.getElementById(`item-${state().item}`);
    if (!card) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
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
  results.addEventListener("click", (event) => {
    const link = event.target.closest("a.xref");
    if (link && !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      event.preventDefault();
      state().item = link.dataset.item;
      update();
      reveal();
    } else if (event.target.closest(".unpin")) {
      state().item = null;
      update();
    }
  });
  form.addEventListener("submit", (event) => event.preventDefault());
  document.getElementById("reset").addEventListener("click", () => {
    state().q = "";
    state().specific = false;
    state().item = null;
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
  reveal();
})();
