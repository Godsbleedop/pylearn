// Interactive 3D spherical mind map for the Python roadmap.
// Loads the 3d-force-graph library on demand (via CDN) so the core app keeps working offline.
//
// It reuses the exact same roadmap data as the roadmap view (public/roadmaps.js) and the
// exact same progress state (the `checked` object owned by app.js), so completion status
// stays in sync between the two views without duplicating any data.

import { roadmaps } from "./roadmaps.js";

const ROOT_ID = "py-root";
const CDN = "https://esm.sh/3d-force-graph@1.73.3";

// Spherical layout tuning
const CAT_R = 60; // category shell radius
const TOPIC_R = 66; // topic shell radius
const SPHERE_BLEND = 0.35; // fraction of the way toward the shell each tick
const LINK_ROOT_CAT = 55;
const LINK_CAT_TOPIC = 16;
const CHARGE = -50;
const JITTER = 5;

// Labels
const ZOOM_LABEL_THRESHOLD = 150; // camera distance at which topic labels appear
const MAX_ZOOM_LABELS = 45;

function webglSupported() {
  try {
    const canvas = document.createElement("canvas");
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Evenly distribute points on a sphere (fibonacci lattice) for a tidy starting layout.
function fibonacciSphere(count, radius) {
  const pts = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / Math.max(count - 1, 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    pts.push({
      x: Math.cos(theta) * r * radius,
      y: y * radius,
      z: Math.sin(theta) * r * radius,
    });
  }
  return pts;
}

function palette(theme) {
  if (theme === "light") {
    return {
      bg: "#f7f8fa",
      root: "#15171b",
      category: "#6f5fe8",
      topic: "#7b8290",
      done: "#6f5fe8",
      highlight: "#15171b",
      neighbor: "#6f5fe8",
      related: "#a6adba",
      dim: "#dde2ea",
      link: "#c2c9d4",
      linkHighlight: "#6f5fe8",
      linkDim: "#e9ecf2",
      label: "#3a3f4b",
    };
  }
  return {
    bg: "#0a0b0e",
    root: "#f1f1f3",
    category: "#a89ff7",
    topic: "#7e8089",
    done: "#8b7cf6",
    highlight: "#ffffff",
    neighbor: "#a89ff7",
    related: "#64656f",
    dim: "#24262d",
    link: "#34363f",
    linkHighlight: "#8b7cf6",
    linkDim: "#191b20",
    label: "#c9cbd2",
  };
}

// Build the graph (nodes + links) from the existing Python tree data.
function buildGraph() {
  const py = roadmaps.find((r) => r.id === "python");
  const nodes = [];
  const links = [];

  const root = {
    id: ROOT_ID,
    label: "PYTHON",
    group: "root",
    levelLabel: "",
    parentId: null,
    categoryId: null,
    depth: 0,
    alt: false,
  };
  nodes.push(root);

  for (const level of py.tree) {
    for (const branch of level.children) {
      const category = {
        id: branch.id,
        label: branch.label,
        group: "category",
        levelLabel: level.label,
        parentId: ROOT_ID,
        categoryId: null,
        depth: 1,
        alt: false,
      };
      nodes.push(category);
      links.push({ id: `${ROOT_ID}|${category.id}`, source: root, target: category });

      for (const topic of branch.children) {
        const node = {
          id: topic.id,
          label: topic.label,
          group: "topic",
          levelLabel: level.label,
          parentId: category.id,
          categoryId: category.id,
          depth: 2,
          alt: !!topic.alt,
        };
        nodes.push(node);
        links.push({ id: `${category.id}|${node.id}`, source: category, target: node });
      }
    }
  }

  return { nodes, links };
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
  if (!webglSupported()) {
    throw new Error("WebGL is not available in this browser.");
  }

  const { nodes, links } = buildGraph();
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const linkById = new Map(links.map((l) => [l.id, l]));

  const categories = nodes.filter((n) => n.group === "category");
  const topics = nodes.filter((n) => n.group === "topic");
  const root = nodeById.get(ROOT_ID);

  // Parent / child relationships (derived from the same data, not duplicated).
  const childrenOf = (id) => {
    const out = [];
    for (const l of links) {
      if (l.source.id === id) out.push(l.target.id);
      else if (l.target.id === id) out.push(l.source.id);
    }
    return out;
  };
  const childrenMap = new Map();
  for (const l of links) {
    if (!childrenMap.has(l.source.id)) childrenMap.set(l.source.id, []);
    childrenMap.get(l.source.id).push(l.target.id);
  }
  const siblingsOf = (node) => {
    if (node.group === "category") return categories.map((c) => c.id);
    if (node.group === "topic") return childrenMap.get(node.categoryId) || [];
    return [];
  };

  // Seed deterministic-ish starting positions before handing to the force engine.
  const catPos = fibonacciSphere(categories.length, CAT_R);
  categories.forEach((c, i) => {
    c.x = catPos[i].x;
    c.y = catPos[i].y;
    c.z = catPos[i].z;
  });
  root.x = root.y = root.z = 0;
  root.fx = root.fy = root.fz = 0;
  for (const n of topics) {
    const parent = nodeById.get(n.parentId);
    const d = Math.hypot(parent.x, parent.y, parent.z) || 1;
    n.x = (parent.x / d) * TOPIC_R + (Math.random() - 0.5) * JITTER;
    n.y = (parent.y / d) * TOPIC_R + (Math.random() - 0.5) * JITTER;
    n.z = (parent.z / d) * TOPIC_R + (Math.random() - 0.5) * JITTER;
  }

  // ---- Load the 3D library ----
  let ForceGraph3D;
  try {
    ForceGraph3D = (await import(CDN)).default;
  } catch (err) {
    throw new Error("Could not load the 3D mind map library. Check your connection and try again.");
  }

  // ---- Build DOM ----
  container.innerHTML = "";

  const canvasEl = el("div", "mm-canvas");
  const labelsLayer = el("div", "mm-labels");
  const particles = el("div", "mm-particles");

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
  const resetBtn = btn("reset", "Reset camera", SVG.reset);
  const fitBtn = btn("fit", "Zoom to fit", SVG.fit);
  const focusBtn = btn("focus", "Focus selected", SVG.focus);
  const clearBtn = btn("clear", "Clear selection", SVG.close);
  actions.append(resetBtn, fitBtn, focusBtn, clearBtn);
  toolbar.append(searchBox, searchResults, actions);

  const hint = el("div", "mm-hint", "Drag to rotate · Scroll to zoom · Right-drag to pan");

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

  const tooltip = el("div", "mm-tooltip");
  tooltip.hidden = true;

  container.append(particles, canvasEl, labelsLayer, toolbar, hint, info, tooltip);

  // Decorative ambient particles (solid colours, no gradients).
  const particleCount = reducedMotion() ? 0 : 55;
  for (let i = 0; i < particleCount; i++) {
    const p = el("span", "mm-particle");
    p.style.left = `${Math.random() * 100}%`;
    p.style.top = `${Math.random() * 100}%`;
    p.style.animationDelay = `${(Math.random() * 6).toFixed(2)}s`;
    particles.append(p);
  }

  // ---- State ----
  let colors = palette(api.getTheme());
  const state = {
    selectedId: null,
    selectedNode: null,
    nodeLevel: new Map(),
    linkLevel: new Map(),
    searchMatches: null,
    searchQuery: "",
    showTopicLabels: false,
    paused: false,
    dirty: false,
    ready: false,
    zoomIn: false,
  };

  // ---- Create the graph ----
  const graph = ForceGraph3D()(canvasEl);
  graph.showNavInfo(false);
  graph.enableNodeDrag(false);

  const isChecked = (id) => Boolean(api.getChecked()[id]);

  const baseColor = (node) => {
    if (node.group === "root") return colors.root;
    if (node.group === "category") return colors.category;
    return isChecked(node.id) ? colors.done : colors.topic;
  };

  graph.backgroundColor(colors.bg);
  graph.nodeRelSize(3.2);
  graph.nodeVal((node) => {
    let s = node.group === "root" ? 2.4 : node.group === "category" ? 1.15 : 0.5;
    if (isChecked(node.id)) s *= 1.2;
    if (node.id === state.selectedId) s *= 1.3;
    return s;
  });
  graph.nodeColor((node) => {
    if (state.searchMatches) {
      return state.searchMatches.has(node.id) ? baseColor(node) : colors.dim;
    }
    if (state.selectedId) {
      const lvl = state.nodeLevel.get(node.id);
      if (lvl === 0) return colors.highlight;
      if (lvl === 1) return colors.neighbor;
      if (lvl === 2) return colors.related;
      return colors.dim;
    }
    return baseColor(node);
  });
  graph.linkColor((link) => {
    if (state.selectedId) {
      return state.linkLevel.get(link.id) === 0 ? colors.linkHighlight : colors.linkDim;
    }
    if (state.searchMatches) return colors.linkDim;
    return colors.link;
  });
  graph.linkWidth((link) => {
    if (state.selectedId && state.linkLevel.get(link.id) === 0) return 1.4;
    return 0.5;
  });

  // ---- Forces: constrain layout to a sphere ----
  // A hard-ish radial projection keeps every node on its shell while the charge and
  // link forces handle the *angular* arrangement (spreading + parent/child clustering).
  const sphereForce = () => {
    let forceNodes = [];
    const force = () => {
      for (const n of forceNodes) {
        if (n.id === ROOT_ID) continue;
        const target = n.group === "category" ? CAT_R : TOPIC_R;
        const len = Math.hypot(n.x, n.y, n.z) || 1e-4;
        const scale = (len + (target - len) * SPHERE_BLEND) / len;
        n.x *= scale;
        n.y *= scale;
        n.z *= scale;
      }
    };
    force.initialize = (ns) => {
      forceNodes = ns;
    };
    return force;
  };

  graph.d3Force("center", null);
  graph.d3Force("sphere", sphereForce());
  const linkForce = graph.d3Force("link");
  if (linkForce && typeof linkForce.distance === "function") {
    linkForce.distance((link) => {
      const s = link.source;
      const t = link.target;
      if (s.id === ROOT_ID || t.id === ROOT_ID) return LINK_ROOT_CAT;
      return LINK_CAT_TOPIC;
    });
  }
  const charge = graph.d3Force("charge");
  if (charge && typeof charge.strength === "function") charge.strength(CHARGE);

  graph.graphData({ nodes, links });
  graph.warmupTicks(20);

  // ---- Camera ----
  const DEFAULT_CAM = { x: 0, y: 0, z: 300 };
  graph.cameraPosition(DEFAULT_CAM, { x: 0, y: 0, z: 0 }, 0);

  const controls = graph.controls();
  if (controls) {
    controls.autoRotate = !reducedMotion();
    controls.autoRotateSpeed = 0.55;
  }

  // ---- Interaction callbacks ----
  let lastClickId = null;
  let lastClickTime = 0;

  graph.onNodeClick((node) => {
    const now = Date.now();
    if (node.id === lastClickId && now - lastClickTime < 350) {
      focusNode(node); // double-click -> focus / zoom
      lastClickId = null;
      return;
    }
    lastClickId = node.id;
    lastClickTime = now;
    setSelection(node);
  });

  graph.onNodeHover((node) => {
    if (node) {
      tooltip.textContent = node.label;
      tooltip.hidden = false;
    } else {
      tooltip.hidden = true;
    }
  });

  graph.onBackgroundClick(() => setSelection(null));

  let pointerX = 0;
  let pointerY = 0;
  canvasEl.addEventListener("pointermove", (e) => {
    const rect = canvasEl.getBoundingClientRect();
    pointerX = e.clientX - rect.left;
    pointerY = e.clientY - rect.top;
    if (!tooltip.hidden) {
      tooltip.style.left = `${pointerX + 12}px`;
      tooltip.style.top = `${pointerY + 12}px`;
    }
  });

  // Pause auto-rotate while the user is interacting, resume after idle.
  let idleTimer = null;
  const wakeAutoRotate = () => {
    if (controls) controls.autoRotate = false;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (controls && !reducedMotion()) controls.autoRotate = true;
    }, 4000);
  };
  canvasEl.addEventListener("pointerdown", wakeAutoRotate);
  canvasEl.addEventListener("wheel", wakeAutoRotate, { passive: true });

  // ---- Toolbar actions ----
  resetBtn.addEventListener("click", () => {
    graph.cameraPosition(DEFAULT_CAM, { x: 0, y: 0, z: 0 }, 800);
    if (controls) {
      controls.target.set(0, 0, 0);
      controls.autoRotate = !reducedMotion();
    }
  });
  fitBtn.addEventListener("click", () => graph.zoomToFit(700, 60));
  focusBtn.addEventListener("click", () => {
    if (state.selectedNode) focusNode(state.selectedNode);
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
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") clearSearch();
  });

  function runSearch(query) {
    const q = query.trim().toLowerCase();
    state.searchQuery = q;
    if (!q) {
      clearSearch();
      return;
    }
    const matches = nodes.filter((n) => n.label.toLowerCase().includes(q));
    state.searchMatches = new Set(matches.map((n) => n.id));

    searchResults.innerHTML = "";
    searchResults.hidden = matches.length === 0;
    const shown = matches.slice(0, 30);
    shown.forEach((m) => {
      const item = el("button", "mm-search-result", m.label);
      item.type = "button";
      item.addEventListener("click", () => {
        clearSearch();
        setSelection(m);
        focusNode(m);
      });
      searchResults.append(item);
    });
    if (matches.length > shown.length) {
      searchResults.append(el("div", "mm-search-more", `+${matches.length - shown.length} more`));
    }

    rebuildLabelSet();
    applyVisuals();
  }

  function clearSearch() {
    state.searchQuery = "";
    state.searchMatches = null;
    searchInput.value = "";
    searchResults.hidden = true;
    searchResults.innerHTML = "";
    rebuildLabelSet();
    applyVisuals();
  }

  // ---- Selection / highlighting ----
  function setSelection(node) {
    state.selectedId = node ? node.id : null;
    state.selectedNode = node || null;
    computeHighlight(node);
    updateInfo();
    rebuildLabelSet();
    applyVisuals();
  }

  function computeHighlight(node) {
    state.nodeLevel = new Map();
    state.linkLevel = new Map();
    if (!node) return;

    state.nodeLevel.set(node.id, 0);

    if (node.parentId && nodeById.has(node.parentId)) {
      state.nodeLevel.set(node.parentId, 1);
      const l = linkById.get(`${node.parentId}|${node.id}`) || linkById.get(`${node.id}|${node.parentId}`);
      if (l) state.linkLevel.set(l.id, 0);
    }

    for (const childId of childrenMap.get(node.id) || []) {
      state.nodeLevel.set(childId, 1);
      const l = linkById.get(`${node.id}|${childId}`) || linkById.get(`${childId}|${node.id}`);
      if (l) state.linkLevel.set(l.id, 0);
    }

    for (const sib of siblingsOf(node)) {
      if (sib !== node.id) state.nodeLevel.set(sib, 2);
    }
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
    const children = childrenMap.get(node.id) || [];

    const metaParts = [];
    if (node.group === "root") metaParts.push("The Python learning universe");
    else if (node.group === "category") metaParts.push(`Category · ${node.levelLabel}`);
    else {
      const parent = nodeById.get(node.parentId);
      metaParts.push(parent ? parent.label : "Python");
      metaParts.push(node.levelLabel);
      if (node.alt) metaParts.push("alternative");
    }
    infoMeta.textContent = metaParts.join(" · ");

    // Short description, synthesised from the data (no per-topic hardcoded copy).
    if (node.group === "root") {
      infoDesc.textContent = `${topics.length} topics across ${categories.length} categories.`;
    } else if (node.group === "category") {
      infoDesc.textContent = `${children.length} topics · ${node.levelLabel} level.`;
    } else {
      infoDesc.textContent = `${node.levelLabel} level topic within ${
        (nodeById.get(node.parentId) || {}).label || "Python"
      }.`;
    }

    infoLevel.textContent = node.levelLabel || "—";
    if (isTopic) {
      infoStatus.textContent = isChecked(node.id) ? "Completed" : "Not started";
      infoToggle.hidden = false;
      infoToggle.textContent = isChecked(node.id) ? "Undo" : "Mark complete";
    } else {
      const done = children.filter((id) => isChecked(id)).length;
      infoStatus.textContent = `${done} of ${children.length} topics complete`;
      infoToggle.hidden = true;
    }
    infoChildren.textContent = String(children.length);

    const related = (node.group === "root" ? categories.map((c) => c.id) : siblingsOf(node))
      .filter((id) => id !== node.id)
      .slice(0, 8)
      .map((id) => nodeById.get(id)?.label)
      .filter(Boolean);
    relatedList.innerHTML = "";
    if (related.length) {
      related.forEach((label) => {
        relatedList.append(el("span", "mm-chip", label));
      });
    } else {
      relatedList.append(el("span", "mm-info-none", "None"));
    }
  }

  // ---- Camera focus ----
  function focusNode(node) {
    const dist =
      node.group === "root" ? 160 : node.group === "category" ? 110 : 70;
    const cam = graph.camera();
    const target = controls ? controls.target : { x: 0, y: 0, z: 0 };
    let dx = cam.position.x - target.x;
    let dy = cam.position.y - target.y;
    let dz = cam.position.z - target.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;
    const camPos = {
      x: node.x + dx * dist,
      y: node.y + dy * dist,
      z: node.z + dz * dist,
    };
    graph.cameraPosition(camPos, { x: node.x, y: node.y, z: node.z }, 800);
    if (controls) controls.autoRotate = false;
  }

  // ---- Visual refresh (node/link colours + sizes) ----
  function applyVisuals() {
    if (!state.ready) return;
    graph.refresh();
  }

  // ---- DOM labels (projected onto the canvas each frame) ----
  const labelEls = new Map(); // nodeId -> DOM element
  let frameCount = 0;

  function desiredLabelIds() {
    const ids = new Set();
    ids.add(ROOT_ID);
    categories.forEach((c) => ids.add(c.id));
    if (state.selectedId) ids.add(state.selectedId);
    if (state.searchMatches) state.searchMatches.forEach((id) => ids.add(id));

    if (state.zoomIn && !state.searchMatches) {
      for (const t of nearestTopics(MAX_ZOOM_LABELS)) ids.add(t.id);
    }
    return ids;
  }

  function nearestTopics(count) {
    const cam = graph.camera().position;
    const target = controls ? controls.target : { x: 0, y: 0, z: 0 };
    const fx = target.x - cam.x;
    const fy = target.y - cam.y;
    const fz = target.z - cam.z;
    const fl = Math.hypot(fx, fy, fz) || 1;
    return topics
      .map((n) => {
        const dx = n.x - cam.x;
        const dy = n.y - cam.y;
        const dz = n.z - cam.z;
        const dot = (dx * fx + dy * fy + dz * fz) / fl;
        if (dot < 1) return null;
        return { n, d2: dx * dx + dy * dy + dz * dz };
      })
      .filter(Boolean)
      .sort((a, b) => a.d2 - b.d2)
      .slice(0, count)
      .map((x) => x.n);
  }

  function rebuildLabelSet() {
    const wanted = desiredLabelIds();
    // Remove labels no longer wanted.
    for (const [id, labelEl] of labelEls) {
      if (!wanted.has(id)) {
        labelEl.remove();
        labelEls.delete(id);
      }
    }
    // Add missing labels.
    for (const id of wanted) {
      if (!labelEls.has(id)) {
        const node = nodeById.get(id);
        const labelEl = el("div", `mm-label mm-label-${node.group}`);
        labelEl.textContent = node.label;
        labelsLayer.append(labelEl);
        labelEls.set(id, labelEl);
      }
    }
  }

  function updateLabelPositions() {
    if (!labelEls.size) return;
    const cam = graph.camera().position;
    const target = controls ? controls.target : { x: 0, y: 0, z: 0 };
    const fx = target.x - cam.x;
    const fy = target.y - cam.y;
    const fz = target.z - cam.z;
    const fl = Math.hypot(fx, fy, fz) || 1;

    for (const [id, labelEl] of labelEls) {
      const node = nodeById.get(id);
      const dx = node.x - cam.x;
      const dy = node.y - cam.y;
      const dz = node.z - cam.z;
      const dot = (dx * fx + dy * fy + dz * fz) / fl;
      if (dot < 1) {
        labelEl.hidden = true;
        continue;
      }
      const screen = graph.graph2ScreenCoords(node.x, node.y, node.z);
      labelEl.hidden = false;
      labelEl.style.transform = `translate(-50%, -130%) translate(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px)`;
    }
  }

  // Zoom-based label density.
  function updateZoomState() {
    const cam = graph.camera().position;
    const target = controls ? controls.target : { x: 0, y: 0, z: 0 };
    const dist = Math.hypot(cam.x - target.x, cam.y - target.y, cam.z - target.z);
    const nextZoomIn = dist < ZOOM_LABEL_THRESHOLD;
    if (nextZoomIn !== state.zoomIn) {
      state.zoomIn = nextZoomIn;
      rebuildLabelSet();
    }
  }

  let rafId = null;
  function frame() {
    frameCount++;
    updateLabelPositions();
    if (frameCount % 12 === 0) updateZoomState();
    if (state.zoomIn && frameCount % 30 === 0) rebuildLabelSet();
    rafId = requestAnimationFrame(frame);
  }

  // ---- Resize ----
  const resizeObserver = new ResizeObserver(() => {
    const w = canvasEl.clientWidth;
    const h = canvasEl.clientHeight;
    if (w > 0 && h > 0) {
      graph.width(w);
      graph.height(h);
    }
  });
  resizeObserver.observe(canvasEl);

  // ---- Initial state ----
  state.ready = true;
  rebuildLabelSet();
  rafId = requestAnimationFrame(frame);

  // ---- Controller returned to app.js ----
  return {
    refreshTheme() {
      colors = palette(api.getTheme());
      graph.backgroundColor(colors.bg);
      if (state.paused) state.dirty = true;
      else applyVisuals();
    },
    refreshCompletion() {
      updateInfo();
      if (state.paused) state.dirty = true;
      else applyVisuals();
    },
    resume() {
      if (state.paused) {
        state.paused = false;
        graph.resumeAnimation();
        if (state.dirty) {
          state.dirty = false;
          applyVisuals();
        }
      }
      if (!rafId) rafId = requestAnimationFrame(frame);
    },
    pause() {
      if (!state.paused) {
        state.paused = true;
        graph.pauseAnimation();
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    },
    dispose() {
      this.pause();
      resizeObserver.disconnect();
      try {
        graph._destructor();
      } catch {
        /* ignore */
      }
      container.innerHTML = "";
    },
  };
}
