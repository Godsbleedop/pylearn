// Interactive 2D mind map for the Python roadmap.
// Self-contained SVG tree with pan/zoom, no external library and no WebGL.
// It reuses the roadmap data from public/roadmaps.js and the shared `checked`
// progress object owned by app.js, so both views stay in sync.

import { roadmaps } from "./roadmaps.js?v=3";

const ROOT_ID = "py-root";

const ROW_HEIGHT = 28;
const NODE_HEIGHT = { root: 34, level: 30, category: 28, topic: 26 };
const NODE_WIDTH = { root: 96, level: 150, category: 230, topic: 340 };
const NODE_X = { root: 0, level: 170, category: 400, topic: 720 };
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;

const clamps = (value, min, max) => Math.min(max, Math.max(min, value));

function buildGraph() {
  const py = roadmaps.find((r) => r.id === "python");
  const nodes = [];
  const byId = new Map();

  const add = (node) => {
    node.children = [];
    nodes.push(node);
    byId.set(node.id, node);
    return node;
  };

  const root = add({
    id: ROOT_ID,
    label: "Python",
    group: "root",
    levelLabel: "",
    parentId: null,
    alt: false,
  });

  for (const level of py.tree) {
    const levelNode = add({
      id: level.id,
      label: level.label,
      group: "level",
      levelLabel: level.label,
      parentId: root.id,
      alt: false,
    });
    root.children.push(levelNode.id);

    for (const branch of level.children) {
      const category = add({
        id: branch.id,
        label: branch.label,
        group: "category",
        levelLabel: level.label,
        parentId: levelNode.id,
        alt: false,
      });
      levelNode.children.push(category.id);

      for (const topic of branch.children) {
        const topicNode = add({
          id: topic.id,
          label: topic.label,
          group: "topic",
          levelLabel: level.label,
          parentId: category.id,
          alt: !!topic.alt,
        });
        category.children.push(topicNode.id);
      }
    }
  }

  const topics = nodes.filter((n) => n.group === "topic");
  const categories = nodes.filter((n) => n.group === "category");

  const countTopics = (id) => {
    const node = byId.get(id);
    if (node.group === "topic") return 1;
    return node.children.reduce((sum, child) => sum + countTopics(child), 0);
  };
  const topicCounts = new Map(nodes.map((n) => [n.id, countTopics(n.id)]));

  return { nodes, byId, root, topics, categories, topicCounts };
}

function svgEl(tag, attrs = {}, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, value);
  }
  if (text != null) node.textContent = text;
  return node;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const SVG = {
  search:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>',
  reset:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a5 5 0 0 1 9-2M13 8a5 5 0 0 1-9 2"/><path d="M3 3v3h3M13 13v-3h-3"/></svg>',
  fit: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2H2v4M10 2h4v4M6 14H2v-4M10 14h4v-4"/></svg>',
  focus:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5"/><path d="M8 3.5v2M8 10.5v2M3.5 8h2M10.5 8h2"/></svg>',
  close:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
};

export async function initMindMap(container, api) {
  const graph = buildGraph();
  const { byId, root, topics, categories, topicCounts } = graph;

  container.innerHTML = "";
  container.classList.remove("mm-error");

  const svg = svgEl("svg", { class: "mm-svg", role: "img", "aria-label": "Python roadmap mind map" });
  const viewport = svgEl("g", { class: "mm-viewport" });
  const linksLayer = svgEl("g", { class: "mm-links" });
  const nodesLayer = svgEl("g", { class: "mm-nodes" });
  viewport.append(linksLayer, nodesLayer);
  svg.append(viewport);

  const toolbar = el("div", "mm-toolbar");
  const searchBox = el("label", "mm-search");
  searchBox.innerHTML = SVG.search;
  const searchInput = el("input", "mm-search-input");
  searchInput.type = "text";
  searchInput.placeholder = "Search topics…";
  searchInput.setAttribute("aria-label", "Search topics");
  searchBox.append(searchInput);
  const searchResults = el("div", "mm-search-results");
  searchResults.hidden = true;

  const actions = el("div", "mm-actions");
  const btn = (action, title, icon) => {
    const b = el("button", "mm-btn", "");
    b.type = "button";
    b.dataset.action = action;
    b.title = title;
    b.setAttribute("aria-label", title);
    b.innerHTML = icon;
    return b;
  };
  const resetBtn = btn("reset", "Reset view", SVG.reset);
  const fitBtn = btn("fit", "Zoom to fit", SVG.fit);
  const focusBtn = btn("focus", "Focus selected", SVG.focus);
  const clearBtn = btn("clear", "Clear selection", SVG.close);
  actions.append(resetBtn, fitBtn, focusBtn, clearBtn);
  toolbar.append(searchBox, searchResults, actions);

  const hint = el("div", "mm-hint", "Drag to pan · Scroll or pinch to zoom · Click ▸ to collapse");

  const info = el("div", "mm-info");
  info.hidden = true;
  const infoHead = el("div", "mm-info-head");
  const infoTitle = el("strong", "mm-info-title");
  const infoClose = el("button", "mm-info-close", "");
  infoClose.type = "button";
  infoClose.setAttribute("aria-label", "Close");
  infoClose.innerHTML = SVG.close;
  infoHead.append(infoTitle, infoClose);
  const infoMeta = el("div", "mm-info-meta");
  const infoDesc = el("p", "mm-info-desc");
  const facts = el("dl", "mm-info-facts");
  const fact = (label) => {
    const row = el("div", "mm-info-fact");
    const dt = el("dt", "", label);
    const dd = el("dd", "");
    row.append(dt, dd);
    facts.append(row);
    return dd;
  };
  const infoLevel = fact("Level");
  const infoStatus = fact("Status");
  const infoChildren = fact("Children");
  const infoRelated = el("div", "mm-info-related");
  const relatedLabel = el("span", "mm-info-related-label", "Related");
  const relatedList = el("div", "mm-info-related-list");
  infoRelated.append(relatedLabel, relatedList);
  const infoToggle = el("button", "mm-info-toggle", "Mark complete");
  infoToggle.type = "button";
  info.append(infoHead, infoMeta, infoDesc, facts, infoRelated, infoToggle);

  container.append(svg, toolbar, hint, info);

  // ---- State ----
  const collapsed = new Set();
  const state = {
    selectedId: null,
    selectedNode: null,
    highlight: null,
    searchMatches: null,
    suppressClick: false,
  };
  const view = { k: 0.85, tx: 24, ty: 24 };
  const nodeEls = new Map();
  const linkEls = new Map();
  let layoutMap = new Map();
  let maxX = 1000;

  const isChecked = (id) => Boolean(api.getChecked()[id]);

  function applyView() {
    viewport.setAttribute(
      "transform",
      `translate(${view.tx.toFixed(1)} ${view.ty.toFixed(1)}) scale(${view.k.toFixed(4)})`
    );
  }

  function layout() {
    layoutMap = new Map();
    let cursor = 0;

    const visit = (node, depth) => {
      const item = {
        node,
        depth,
        x: NODE_X[node.group],
        width: NODE_WIDTH[node.group],
        height: NODE_HEIGHT[node.group],
        y: 0,
      };
      const children = collapsed.has(node.id)
        ? []
        : node.children.map((id) => byId.get(id));

      if (!children.length) {
        item.y = cursor;
        cursor += ROW_HEIGHT;
      } else {
        const childItems = children.map((child) => visit(child, depth + 1));
        item.y = (childItems[0].y + childItems[childItems.length - 1].y) / 2;
      }
      if (node.id === ROOT_ID) item.y = 0;
      layoutMap.set(node.id, item);
      return item;
    };

    visit(root, 0);
    maxX = 0;
    for (const item of layoutMap.values()) {
      maxX = Math.max(maxX, item.x + item.width);
    }
    return { height: Math.max(cursor, ROW_HEIGHT) };
  }

  function makeNodeElement(item) {
    const { node } = item;
    const h = item.height;
    const g = svgEl("g", {
      class: `mm-node mm-node-${node.group}`,
      "data-id": node.id,
      transform: `translate(${item.x} ${item.y.toFixed(1)})`,
    });
    const title = svgEl("title", {}, node.label);
    g.append(title);

    if (node.group === "topic") {
      const hit = svgEl("rect", {
        class: "mm-hit",
        x: 0,
        y: -h / 2,
        width: item.width,
        height: h,
        rx: 4,
      });
      const mark = svgEl("circle", { class: "mm-mark", cx: 12, cy: 0, r: 7 });
      const check = svgEl("path", {
        class: "mm-check",
        d: "M8.5 0.5 L11 3 L15.5 -2",
      });
      const label = svgEl("text", { class: "mm-node-label", x: 28, y: 4 }, node.label);
      g.append(hit, mark, check, label);
      g.addEventListener("click", () => {
        if (state.suppressClick) return;
        setSelection(node);
      });
    } else {
      const box = svgEl("rect", {
        class: "mm-box",
        x: 0,
        y: -h / 2,
        width: item.width,
        height: h,
        rx: 7,
      });
      g.append(box);

      if (node.group === "root") {
        const label = svgEl(
          "text",
          {
            class: "mm-node-label mm-root-label",
            x: item.width / 2,
            y: 4,
            "text-anchor": "middle",
          },
          node.label
        );
        g.append(label);
      } else {
        const expanded = !collapsed.has(node.id);
        const caretHit = svgEl("rect", {
          class: "mm-caret-hit",
          x: 0,
          y: -h / 2,
          width: 24,
          height: h,
        });
        const caret = svgEl(
          "text",
          { class: "mm-caret", x: 13, y: 4 },
          expanded ? "▾" : "▸"
        );
        const label = svgEl("text", { class: "mm-node-label", x: 26, y: 4 }, node.label);
        caretHit.addEventListener("click", (event) => {
          event.stopPropagation();
          if (state.suppressClick) return;
          toggleCollapse(node.id);
        });
        g.append(caretHit, caret, label);
      }

      g.addEventListener("click", () => {
        if (state.suppressClick) return;
        setSelection(node);
      });
    }

    return g;
  }

  function makeLinkElement(childId, parentId) {
    const parent = layoutMap.get(parentId);
    const child = layoutMap.get(childId);
    if (!parent || !child) return null;
    const x1 = parent.x + parent.width;
    const y1 = parent.y;
    const x2 = child.x;
    const y2 = child.y;
    const mx = (x1 + x2) / 2;
    return svgEl("path", {
      class: "mm-link",
      d: `M${x1} ${y1.toFixed(1)} C${mx} ${y1.toFixed(1)} ${mx} ${y2.toFixed(1)} ${x2} ${y2.toFixed(1)}`,
    });
  }

  function renderTree() {
    layout();
    linksLayer.replaceChildren();
    nodesLayer.replaceChildren();
    nodeEls.clear();
    linkEls.clear();

    // Links first so nodes draw on top.
    for (const item of layoutMap.values()) {
      if (item.node.parentId && layoutMap.has(item.node.parentId)) {
        const link = makeLinkElement(item.node.id, item.node.parentId);
        if (link) {
          linkEls.set(item.node.id, link);
          linksLayer.append(link);
        }
      }
    }

    for (const item of layoutMap.values()) {
      const nodeEl = makeNodeElement(item);
      nodeEls.set(item.node.id, nodeEl);
      nodesLayer.append(nodeEl);
    }

    applyStateClasses();
  }

  function applyStateClasses() {
    const selectedId = state.selectedId;
    const highlight = state.highlight;

    for (const [id, nodeEl] of nodeEls) {
      const node = byId.get(id);
      nodeEl.classList.toggle("is-checked", node.group === "topic" && isChecked(id));
      nodeEl.classList.remove("is-selected", "is-neighbor", "is-related", "is-dim");

      if (state.searchMatches) {
        if (!state.searchMatches.has(id)) nodeEl.classList.add("is-dim");
        else if (id === selectedId) nodeEl.classList.add("is-selected");
        continue;
      }
      if (!highlight) continue;
      if (id === selectedId) nodeEl.classList.add("is-selected");
      else if (highlight.neighbors.has(id)) nodeEl.classList.add("is-neighbor");
      else if (highlight.related.has(id)) nodeEl.classList.add("is-related");
      else nodeEl.classList.add("is-dim");
    }

    for (const [childId, linkEl] of linkEls) {
      const child = byId.get(childId);
      linkEl.classList.remove("is-highlight", "is-dim");
      if (state.searchMatches) {
        if (!state.searchMatches.has(childId) && !state.searchMatches.has(child.parentId)) {
          linkEl.classList.add("is-dim");
        }
        continue;
      }
      if (!highlight) continue;
      if (childId === selectedId || child.parentId === selectedId) {
        linkEl.classList.add("is-highlight");
      } else {
        linkEl.classList.add("is-dim");
      }
    }
  }

  // ---- Selection / highlighting ----
  function setSelection(node) {
    state.selectedId = node ? node.id : null;
    state.selectedNode = node || null;
    computeHighlight(node);
    updateInfo();
    applyStateClasses();
  }

  function computeHighlight(node) {
    if (!node) {
      state.highlight = null;
      return;
    }
    const neighbors = new Set();
    const related = new Set();
    if (node.parentId && byId.has(node.parentId)) {
      neighbors.add(node.parentId);
      const parent = byId.get(node.parentId);
      for (const sibling of parent.children) {
        if (sibling !== node.id) related.add(sibling);
      }
    }
    for (const child of node.children) neighbors.add(child);
    state.highlight = { neighbors, related };
  }

  // ---- Info panel ----
  function updateInfo() {
    const node = state.selectedNode;
    focusBtn.disabled = !node;
    if (!node) {
      info.hidden = true;
      return;
    }
    info.hidden = false;
    infoTitle.textContent = node.label;

    const isTopic = node.group === "topic";
    const children = node.children;

    const metaParts = [];
    if (node.group === "root") metaParts.push("The Python learning roadmap");
    else if (node.group === "level") metaParts.push(`Level · ${node.label}`);
    else if (node.group === "category") metaParts.push(`Category · ${node.levelLabel}`);
    else {
      const parent = byId.get(node.parentId);
      metaParts.push(parent ? parent.label : "Python");
      metaParts.push(node.levelLabel);
      if (node.alt) metaParts.push("alternative");
    }
    infoMeta.textContent = metaParts.join(" · ");

    if (node.group === "root") {
      infoDesc.textContent = `${topics.length} topics across ${categories.length} categories.`;
    } else if (node.group === "level") {
      infoDesc.textContent = `${children.length} categories · ${topicCounts.get(node.id)} topics in this level.`;
    } else if (node.group === "category") {
      infoDesc.textContent = `${children.length} topics · ${node.levelLabel} level.`;
    } else {
      infoDesc.textContent = `${node.levelLabel} level topic within ${
        (byId.get(node.parentId) || {}).label || "Python"
      }.`;
    }

    infoLevel.textContent = node.levelLabel || "—";
    if (isTopic) {
      infoStatus.textContent = isChecked(node.id) ? "Completed" : "Not started";
      infoToggle.hidden = false;
      infoToggle.textContent = isChecked(node.id) ? "Undo" : "Mark complete";
    } else {
      const done = children.filter((id) => isChecked(id)).length;
      infoStatus.textContent =
        node.group === "category"
          ? `${done} of ${children.length} topics complete`
          : `${topicCounts.get(node.id)} topics`;
      infoToggle.hidden = true;
    }
    infoChildren.textContent = String(children.length);

    let relatedIds;
    if (node.id === ROOT_ID) relatedIds = root.children;
    else if (node.parentId) {
      relatedIds = (byId.get(node.parentId)?.children || []).filter((id) => id !== node.id);
    } else relatedIds = [];
    const relatedNames = relatedIds
      .slice(0, 8)
      .map((id) => byId.get(id)?.label)
      .filter(Boolean);
    relatedList.innerHTML = "";
    if (relatedNames.length) {
      relatedNames.forEach((label) => relatedList.append(el("span", "mm-chip", label)));
    } else {
      relatedList.append(el("span", "mm-info-none", "None"));
    }
  }

  // ---- Collapse / expand ----
  function toggleCollapse(id) {
    if (collapsed.has(id)) collapsed.delete(id);
    else collapsed.add(id);
    renderTree();
    if (state.selectedId && !layoutMap.has(state.selectedId)) {
      // Keep the info panel, just stop showing it as selected on screen.
    }
  }

  // ---- View helpers ----
  function containerSize() {
    return {
      w: container.clientWidth || 800,
      h: container.clientHeight || 600,
    };
  }

  function resetView() {
    layout();
    const { w } = containerSize();
    view.k = clamps((w - 32) / Math.max(maxX, 1), 0.3, 1);
    view.tx = 16;
    view.ty = 16;
    applyView();
  }

  function fitView() {
    layout();
    if (!layoutMap.size) return;
    let minX = Infinity;
    let maxXPos = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const item of layoutMap.values()) {
      minX = Math.min(minX, item.x);
      maxXPos = Math.max(maxXPos, item.x + item.width);
      minY = Math.min(minY, item.y - item.height / 2);
      maxY = Math.max(maxY, item.y + item.height / 2);
    }
    const { w, h } = containerSize();
    const bw = Math.max(maxXPos - minX, 1);
    const bh = Math.max(maxY - minY, 1);
    view.k = clamps(Math.min((w - 24) / bw, (h - 24) / bh), MIN_ZOOM, MAX_ZOOM);
    view.tx = (w - bw * view.k) / 2 - minX * view.k;
    view.ty = (h - bh * view.k) / 2 - minY * view.k;
    applyView();
  }

  function centerOn(node) {
    const item = layoutMap.get(node.id);
    if (!item) return;
    const { w, h } = containerSize();
    const k = Math.max(view.k, 0.9);
    view.k = k;
    view.tx = w / 2 - (item.x + item.width / 2) * k;
    view.ty = h / 2 - item.y * k;
    applyView();
  }

  function zoomAt(px, py, factor) {
    const nextK = clamps(view.k * factor, MIN_ZOOM, MAX_ZOOM);
    const worldX = (px - view.tx) / view.k;
    const worldY = (py - view.ty) / view.k;
    view.k = nextK;
    view.tx = px - worldX * nextK;
    view.ty = py - worldY * nextK;
    applyView();
  }

  // ---- Pan / zoom interaction ----
  const pointers = new Map();
  let drag = null;
  let pinch = null;
  let suppressTimer = null;

  const markSuppressed = () => {
    state.suppressClick = true;
    clearTimeout(suppressTimer);
    suppressTimer = setTimeout(() => {
      state.suppressClick = false;
    }, 60);
  };

  svg.addEventListener("pointerdown", (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      svg.setPointerCapture(event.pointerId);
    } catch {}
    state.suppressClick = false;
    if (pointers.size === 1) {
      drag = {
        startX: event.clientX,
        startY: event.clientY,
        tx: view.tx,
        ty: view.ty,
        moved: false,
      };
      pinch = null;
    } else if (pointers.size === 2) {
      const pts = [...pointers.values()];
      drag = null;
      pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        k: view.k,
        tx: view.tx,
        ty: view.ty,
        midX: (pts[0].x + pts[1].x) / 2,
        midY: (pts[0].y + pts[1].y) / 2,
      };
    }
  });

  svg.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 2 && pinch) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const ratio = dist / pinch.dist;
      const rect = svg.getBoundingClientRect();
      const oldMidX = pinch.midX - rect.left;
      const oldMidY = pinch.midY - rect.top;
      const newMidX = (pts[0].x + pts[1].x) / 2 - rect.left;
      const newMidY = (pts[0].y + pts[1].y) / 2 - rect.top;
      const nextK = clamps(pinch.k * ratio, MIN_ZOOM, MAX_ZOOM);
      const worldX = (oldMidX - pinch.tx) / pinch.k;
      const worldY = (oldMidY - pinch.ty) / pinch.k;
      view.k = nextK;
      view.tx = newMidX - worldX * nextK;
      view.ty = newMidY - worldY * nextK;
      applyView();
    } else if (drag && pointers.size === 1) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved) {
        view.tx = drag.tx + dx;
        view.ty = drag.ty + dy;
        applyView();
      }
    }
  });

  const endPointer = (event) => {
    if (drag && drag.moved) markSuppressed();
    pointers.delete(event.pointerId);
    if (pointers.size === 0) {
      drag = null;
      pinch = null;
    } else if (pointers.size === 1) {
      const point = [...pointers.values()][0];
      drag = {
        startX: point.x,
        startY: point.y,
        tx: view.tx,
        ty: view.ty,
        moved: false,
      };
      pinch = null;
    }
  };
  svg.addEventListener("pointerup", endPointer);
  svg.addEventListener("pointercancel", endPointer);

  svg.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      zoomAt(event.clientX - rect.left, event.clientY - rect.top, factor);
    },
    { passive: false }
  );

  // ---- Toolbar actions ----
  resetBtn.addEventListener("click", () => {
    resetView();
  });
  fitBtn.addEventListener("click", () => fitView());
  focusBtn.addEventListener("click", () => {
    if (state.selectedNode) {
      ensureVisible(state.selectedNode.id);
      centerOn(state.selectedNode);
    }
  });
  clearBtn.addEventListener("click", () => {
    clearSearch();
    setSelection(null);
  });

  infoClose.addEventListener("click", () => setSelection(null));
  infoToggle.addEventListener("click", () => {
    if (state.selectedNode && state.selectedNode.group === "topic") {
      api.onToggle(state.selectedNode.id);
    }
  });

  // ---- Search ----
  let searchDebounce = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => runSearch(searchInput.value), 120);
  });
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") clearSearch();
  });

  function ensureVisible(id) {
    let changed = false;
    let node = byId.get(id);
    while (node && node.parentId) {
      if (collapsed.has(node.parentId)) {
        collapsed.delete(node.parentId);
        changed = true;
      }
      node = byId.get(node.parentId);
    }
    if (changed) renderTree();
  }

  function runSearch(query) {
    const q = query.trim().toLowerCase();
    if (!q) {
      clearSearch();
      return;
    }
    const matches = [...byId.values()].filter((n) => n.label.toLowerCase().includes(q));
    state.searchMatches = new Set(matches.map((n) => n.id));

    searchResults.innerHTML = "";
    searchResults.hidden = matches.length === 0;
    const shown = matches.slice(0, 30);
    shown.forEach((match) => {
      const item = el("button", "mm-search-result", match.label);
      item.type = "button";
      item.addEventListener("click", () => {
        clearSearch();
        ensureVisible(match.id);
        setSelection(match);
        centerOn(match);
      });
      searchResults.append(item);
    });
    if (matches.length > shown.length) {
      searchResults.append(
        el("div", "mm-search-more", `+${matches.length - shown.length} more`)
      );
    }
    applyStateClasses();
  }

  function clearSearch() {
    state.searchMatches = null;
    searchInput.value = "";
    searchResults.hidden = true;
    searchResults.innerHTML = "";
    applyStateClasses();
  }

  // ---- Resize ----
  const resizeObserver = new ResizeObserver(() => {
    // Keep the current view; only the SVG viewport size changes.
  });
  resizeObserver.observe(container);

  // ---- Initial render ----
  renderTree();
  updateInfo();
  resetView();

  // ---- Controller returned to app.js ----
  return {
    refreshTheme() {
      // Colours come from CSS variables, so the theme updates automatically.
    },
    refreshCompletion() {
      applyStateClasses();
      updateInfo();
    },
    resume() {},
    pause() {},
    dispose() {
      resizeObserver.disconnect();
      clearTimeout(suppressTimer);
      container.innerHTML = "";
    },
  };
}
