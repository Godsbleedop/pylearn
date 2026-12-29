// Stage 3 renders interactive roadmap nodes. State is local until API sync is added.
// Task 2: GET /api/state on load, ask for the passcode once, keep it in localStorage
// Task 5: PUT /api/state after each change, show a retry message if it fails

import { roadmaps, getTopics } from "./roadmaps.js?v=2";

const roadmapLabels = {
  python: "Python",
  cpp: "C++",
  network: "Networking",
  automation: "Automation",
};
const allTopics = roadmaps.flatMap((roadmap) =>
  getTopics(roadmap).map((topic) => ({ ...topic, roadmap: roadmap.id }))
);

// TODO (tasks 2 and 5): replace this with state loaded from /api/state.
const checked = {};

/* ---------- Python visualisation mode (roadmap / mind map) ---------- */
const PYVIEW_KEY = "pylearn.pythonView";
let pythonView = localStorage.getItem(PYVIEW_KEY) === "mindmap" ? "mindmap" : "roadmap";
let mindMapController = null;

const notice = document.getElementById("notice");

// Registered now so install works; caching is added in ROADMAP task 7.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("/sw.js", { updateViaCache: "none" })
    .then((registration) => registration.update())
    .catch(() => {});
}

export function showNotice(message) {
  notice.textContent = message;
  notice.hidden = false;
}

export function clearNotice() {
  notice.hidden = true;
  notice.textContent = "";
}

/* ---------- Access code (task 2) ---------- */
const ACCESS_KEY = "pylearn.accessCode";
const passcodeModal = document.getElementById("passcode-modal");
const passcodeForm = document.getElementById("passcode-form");
const passcodeInput = document.getElementById("passcode-input");
const passcodeCancel = document.getElementById("passcode-cancel");
let passcodeResolver = null;
let passcodePromise = null;

function requestPasscode() {
  if (passcodePromise) return passcodePromise;
  passcodePromise = new Promise((resolve) => {
    passcodeResolver = resolve;
    passcodeModal.hidden = false;
    passcodeInput.value = "";
    passcodeInput.focus();
  });
  return passcodePromise;
}

function finishPasscode(code) {
  if (!passcodeResolver) return;
  if (code) localStorage.setItem(ACCESS_KEY, code);
  passcodeModal.hidden = true;
  passcodeResolver(code);
  passcodeResolver = null;
  passcodePromise = null;
}

passcodeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  finishPasscode(passcodeInput.value.trim());
});
passcodeCancel.addEventListener("click", () => finishPasscode(null));

async function loadState() {
  let code = localStorage.getItem(ACCESS_KEY);
  if (!code) {
    code = await requestPasscode();
    if (!code) {
      showNotice("Access code required to load progress.");
      return;
    }
  }

  const response = await fetch("/api/state", {
    headers: { "X-Access-Code": code },
  });

  if (response.status === 401) {
    localStorage.removeItem(ACCESS_KEY);
    const retryCode = await requestPasscode();
    if (!retryCode) {
      showNotice("Access code required to load progress.");
      return;
    }
    return loadState();
  }

  if (!response.ok) {
    showNotice("Could not load progress.");
    return;
  }

  const data = await response.json();
  Object.assign(checked, data.checked ?? {});
  topicNodes.forEach((node, id) =>
    node.setAttribute("aria-pressed", String(Boolean(checked[id])))
  );
  roadmaps.forEach((roadmap) => {
    updateRoadmap(roadmap.id);
    if (roadmap.tree) updateTreeProgress(roadmap.id);
  });
  mindMapController?.refreshCompletion();
  renderDashboard();
  clearNotice();
}

/* ---------- Dashboard (stage 2) ---------- */
const dashboardSubject = "python";
const dashboardTopics = allTopics.filter((topic) => topic.roadmap === dashboardSubject);
const DASHVIEW_KEY = "learnmap.dashboardView";
let dashboardView = "map";
try {
  dashboardView = localStorage.getItem(DASHVIEW_KEY) === "list" ? "list" : "map";
} catch {}
let dashboardBuilt = false;
const dashMapRows = new Map();
const dashListRows = new Map();

function buildDashboard() {
  const stationList = document.getElementById("dash-python-stations");
  const plainList = document.getElementById("dash-python-list");
  stationList.replaceChildren();
  plainList.replaceChildren();

  dashboardTopics.forEach((topic) => {
    const detailed = { ...topic };

    const row = document.createElement("li");
    row.className = "station-row";
    row.dataset.topicId = topic.id;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "station-toggle";
    const dot = document.createElement("span");
    dot.className = "station-dot";
    dot.setAttribute("aria-hidden", "true");
    toggle.append(dot);
    toggle.addEventListener("click", () => toggleTopic(topic.id));

    const label = document.createElement("button");
    label.type = "button";
    label.className = "station-label";
    label.textContent = topic.label;
    label.addEventListener("click", () => showTopicDetails(detailed));

    row.append(toggle, label);
    stationList.append(row);
    dashMapRows.set(topic.id, row);

    const plainRow = document.createElement("li");
    plainRow.className = "plain-row";
    plainRow.dataset.topicId = topic.id;

    const plainToggle = document.createElement("button");
    plainToggle.type = "button";
    plainToggle.className = "plain-toggle";
    const mark = document.createElement("span");
    mark.className = "plain-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.innerHTML =
      '<svg class="plain-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5 6.7 11.6 12.5 4.8"/></svg>';
    plainToggle.append(mark);
    plainToggle.addEventListener("click", () => toggleTopic(topic.id));

    const plainLabel = document.createElement("button");
    plainLabel.type = "button";
    plainLabel.className = "plain-label";
    plainLabel.textContent = topic.label;
    plainLabel.addEventListener("click", () => showTopicDetails(detailed));

    plainRow.append(plainToggle, plainLabel);
    plainList.append(plainRow);
    dashListRows.set(topic.id, plainRow);
  });

  dashboardBuilt = true;
}

function updateDashboardRail() {
  const map = document.getElementById("dash-python-map");
  const rail = document.getElementById("dash-python-rail");
  const fill = document.getElementById("dash-python-rail-fill");
  if (map.hidden || !dashboardTopics.length) return;

  const rows = dashboardTopics.map((topic) => dashMapRows.get(topic.id));
  const mapRect = map.getBoundingClientRect();
  if (!mapRect.height) return;

  const center = (row) => {
    const rect = row.getBoundingClientRect();
    return rect.top + rect.height / 2 - mapRect.top;
  };
  const top = center(rows[0]);
  const bottom = center(rows[rows.length - 1]);
  rail.style.top = `${top}px`;
  rail.style.height = `${Math.max(bottom - top, 0)}px`;

  const currentIndex = dashboardTopics.findIndex((topic) => !checked[topic.id]);
  const targetIndex = currentIndex === -1 ? rows.length - 1 : currentIndex;
  const fillHeight = Math.max(0, center(rows[targetIndex]) - top);
  fill.style.height = `${fillHeight}px`;
}

function renderDashboard() {
  if (!dashboardBuilt) buildDashboard();

  const done = dashboardTopics.filter((topic) => checked[topic.id]).length;
  const total = dashboardTopics.length;
  document.getElementById("dash-python-count").textContent = `${done} of ${total} done`;

  const currentIndex = dashboardTopics.findIndex((topic) => !checked[topic.id]);

  dashboardTopics.forEach((topic, index) => {
    const isDone = Boolean(checked[topic.id]);
    const isCurrent = !isDone && index === currentIndex;
    [dashMapRows.get(topic.id), dashListRows.get(topic.id)].forEach((row) => {
      row.classList.toggle("is-done", isDone);
      row.classList.toggle("is-current", isCurrent);
      row.classList.toggle("is-upcoming", !isDone && !isCurrent);
      const toggle = row.querySelector("button");
      toggle.setAttribute("aria-pressed", String(isDone));
      toggle.setAttribute("aria-label", `${isDone ? "Unmark" : "Mark"} ${topic.label}`);
    });
  });

  updateDashboardRail();
}

function applyDashboardViewUI() {
  const showMap = dashboardView === "map";
  document.getElementById("dash-python-map").hidden = !showMap;
  document.getElementById("dash-python-list").hidden = showMap;
  document.querySelectorAll(".dash-view-switch .view-switch-btn").forEach((btn) => {
    const active = btn.dataset.dashmode === dashboardView;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  });
}

function setDashboardView(mode) {
  dashboardView = mode === "list" ? "list" : "map";
  try {
    localStorage.setItem(DASHVIEW_KEY, dashboardView);
  } catch {}
  applyDashboardViewUI();
  renderDashboard();
}

/* ---------- Interactive roadmap (stage 3) ---------- */
const topicNodes = new Map();
let selectedTopicId = null;

function updateRoadmap(id) {
  const topics = allTopics.filter((topic) => topic.roadmap === id);
  const done = topics.filter((topic) => checked[topic.id]).length;
  const percent = topics.length ? Math.round((done / topics.length) * 100) : 0;
  const next = topics.find((topic) => !checked[topic.id]);

  document.getElementById(`${id}-count`).textContent = `${done} of ${topics.length} done`;
  document.getElementById(`${id}-fill`).style.width = `${percent}%`;
  document.getElementById(`${id}-progress`).setAttribute("aria-valuenow", String(percent));
  document.getElementById(`${id}-next`).textContent = next
    ? `Up next: ${next.label}`
    : "All done";
}

function refreshPanelStatus() {
  if (!selectedTopicId) return;
  const done = Boolean(checked[selectedTopicId]);
  document.getElementById("panel-status").textContent = done ? "Completed" : "Not started";
  document.getElementById("panel-toggle-status").textContent = done ? "Undo" : "Mark complete";
}

async function saveState() {
  const code = localStorage.getItem(ACCESS_KEY);
  if (!code) {
    showNotice("Not saved — enter your access code.");
    await requestPasscode();
    return saveState();
  }

  try {
    const response = await fetch("/api/state", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "X-Access-Code": code,
      },
      body: JSON.stringify({ checked }),
    });

    if (response.status === 401) {
      localStorage.removeItem(ACCESS_KEY);
      showNotice("Not saved — access code was wrong.");
      return;
    }
    if (!response.ok) {
      showNotice("Not saved — retry.");
      return;
    }
    clearNotice();
  } catch {
    showNotice("Not saved — retry.");
  }
}

function toggleTopic(id) {
  if (checked[id]) delete checked[id];
  else checked[id] = true;

  const node = topicNodes.get(id);
  node.setAttribute("aria-pressed", String(Boolean(checked[id])));
  updateRoadmap(node.dataset.roadmap);
  if (roadmaps.find((roadmap) => roadmap.id === node.dataset.roadmap)?.tree) {
    updateTreeProgress(node.dataset.roadmap);
  }
  renderDashboard();
  refreshPanelStatus();
  mindMapController?.refreshCompletion();
  saveState();
}

function showTopicDetails(topic) {
  selectedTopicId = topic.id;
  topicNodes.forEach((node, id) => node.classList.toggle("is-selected", id === topic.id));
  document.getElementById("panel-title").textContent = topic.label;
  document.getElementById("panel-meta").textContent =
    `${roadmapLabels[topic.roadmap]} · ${topic.path.join(" · ")}`;
  refreshPanelStatus();
  setPanel(true);
}

const collapsedBranches = new Set();
const branchMembers = new Map();

function makeTopicNode(topic, roadmapId, path) {
  const node = document.createElement("button");
  node.type = "button";
  node.className = "topic-node";
  node.dataset.topicId = topic.id;
  node.dataset.roadmap = roadmapId;
  node.setAttribute("aria-pressed", String(Boolean(checked[topic.id])));

  const mark = document.createElement("span");
  mark.className = "node-mark";
  mark.setAttribute("aria-hidden", "true");
  mark.innerHTML =
    '<svg class="node-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg>';

  const text = document.createElement("span");
  text.className = "topic-text";
  const label = document.createElement("span");
  label.className = "topic-label";
  label.textContent = topic.label;
  text.append(label);
  if (topic.alt) {
    const alt = document.createElement("span");
    alt.className = "alt-tag";
    alt.textContent = "alternative";
    text.append(alt);
  }

  node.append(mark, text);
  const detailed = { ...topic, roadmap: roadmapId, path };
  node.addEventListener("click", (event) => {
    const clickedMark = Boolean(event.target.closest(".node-mark"));
    toggleTopic(topic.id);
    if (!clickedMark) showTopicDetails(detailed);
  });
  topicNodes.set(topic.id, node);
  return node;
}

function updateTreeProgress(roadmapId) {
  document.querySelectorAll(`#${roadmapId}-topics [data-branch-id]`).forEach((header) => {
    const ids = branchMembers.get(header.dataset.branchId) ?? [];
    const done = ids.filter((id) => checked[id]).length;
    const percent = ids.length ? Math.round((done / ids.length) * 100) : 0;
    const count = header.querySelector(".branch-count");
    const fill = header.querySelector(".branch-progress-fill");
    if (count) count.textContent = `${done}/${ids.length}`;
    if (fill) fill.style.width = `${percent}%`;
  });
}

function renderBranch(branchNode, roadmap, path) {
  const item = document.createElement("li");
  item.className = "tree-branch";

  const members = getTopics({ tree: [branchNode] }).map((topic) => topic.id);
  branchMembers.set(branchNode.id, members);
  const done = members.filter((id) => checked[id]).length;
  const percent = members.length ? Math.round((done / members.length) * 100) : 0;
  const isCollapsed = collapsedBranches.has(branchNode.id);

  const header = document.createElement("button");
  header.type = "button";
  header.className = "tree-branch-head";
  header.dataset.branchId = branchNode.id;
  header.setAttribute("aria-expanded", String(!isCollapsed));

  const chevron = document.createElement("span");
  chevron.className = "branch-chevron";
  chevron.setAttribute("aria-hidden", "true");
  chevron.innerHTML =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 4 4 4-4 4"/></svg>';

  const label = document.createElement("span");
  label.className = "branch-label";
  label.textContent = branchNode.label;

  const count = document.createElement("span");
  count.className = "branch-count";
  count.textContent = `${done}/${members.length}`;

  const bar = document.createElement("span");
  bar.className = "branch-progress";
  const fill = document.createElement("span");
  fill.className = "branch-progress-fill";
  fill.style.width = `${percent}%`;
  bar.append(fill);

  header.append(chevron, label, count, bar);
  header.addEventListener("click", () => {
    if (collapsedBranches.has(branchNode.id)) collapsedBranches.delete(branchNode.id);
    else collapsedBranches.add(branchNode.id);
    const open = !collapsedBranches.has(branchNode.id);
    header.setAttribute("aria-expanded", String(open));
    children.hidden = !open;
  });

  const children = document.createElement("ul");
  children.className = "tree-children";
  children.hidden = isCollapsed;
  const nextPath = [...path, branchNode.label];

  branchNode.children.forEach((child) => {
    const leaf = document.createElement("li");
    if (child.kind === "topic") {
      leaf.className = "tree-leaf";
      leaf.append(makeTopicNode(child, roadmap.id, nextPath));
    } else {
      leaf.append(renderBranch(child, roadmap, nextPath));
    }
    children.append(leaf);
  });

  item.append(header, children);
  return item;
}

function renderTree(roadmap) {
  const list = document.getElementById(`${roadmap.id}-topics`);
  list.replaceChildren();

  const scroll = document.createElement("div");
  scroll.className = "tree-scroll";
  const root = document.createElement("ul");
  root.className = "tree";
  roadmap.tree.forEach((node) => root.append(renderBranch(node, roadmap, [])));
  scroll.append(root);
  list.append(scroll);
  updateRoadmap(roadmap.id);
}

function renderStages(roadmap) {
  const list = document.getElementById(`${roadmap.id}-topics`);
  list.replaceChildren();

  roadmap.stages.forEach((stage) => {
    const group = document.createElement("li");
    group.className = "stage-group";

    const heading = document.createElement("div");
    heading.className = "stage-heading";
    heading.textContent = stage.name;

    const inner = document.createElement("ol");
    inner.className = "stage-topics";

    stage.topics.forEach((topic) => {
      const item = document.createElement("li");
      item.className = "topic-item";
      item.append(makeTopicNode(topic, roadmap.id, [stage.name]));
      inner.append(item);
    });

    group.append(heading, inner);
    list.append(group);
  });

  updateRoadmap(roadmap.id);
}

function renderRoadmap(id) {
  const roadmap = roadmaps.find((item) => item.id === id);
  if (roadmap.tree) renderTree(roadmap);
  else renderStages(roadmap);
}

/* ---------- Mind map mode (loaded on demand) ---------- */
function applyPythonViewUI() {
  const showingMap = pythonView === "mindmap";
  document.getElementById("python-topics").hidden = showingMap;
  document.getElementById("python-mindmap").hidden = !showingMap;
  document.querySelectorAll(".view-switch-btn").forEach((btn) => {
    const active = btn.dataset.pymode === pythonView;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  });
}

function setPythonView(mode) {
  pythonView = mode === "mindmap" ? "mindmap" : "roadmap";
  try {
    localStorage.setItem(PYVIEW_KEY, pythonView);
  } catch {}
  applyPythonViewUI();
  if (pythonView === "mindmap") ensureMindMap().then((controller) => controller?.resume());
  else mindMapController?.pause();
}

async function ensureMindMap() {
  if (mindMapController) return mindMapController;
  const container = document.getElementById("python-mindmap");
  try {
    const mod = await import("./mindmap.js?v=2");
    mindMapController = await mod.initMindMap(container, {
      getChecked: () => checked,
      onToggle: (id) => toggleTopic(id),
      getTheme: () => document.documentElement.dataset.theme || "dark",
    });
  } catch (err) {
    console.error("Mind map failed to load:", err);
    container.classList.add("mm-error");
    container.textContent = "The mind map could not be loaded.";
    mindMapController = null;
  }
  return mindMapController;
}

function syncMindMapVisibility(activeView) {
  if (activeView === "python" && pythonView === "mindmap") {
    ensureMindMap().then((controller) => controller?.resume());
  } else {
    mindMapController?.pause();
  }
}

document.getElementById("panel-toggle-status").addEventListener("click", () => {
  if (selectedTopicId) toggleTopic(selectedTopicId);
});

/* ---------- Theme ---------- */
const themeToggle = document.getElementById("theme-toggle");
const themeLabel = document.getElementById("theme-label");
const themeMeta = document.querySelector('meta[name="theme-color"]');

function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  themeLabel.textContent = next === "light" ? "Dark mode" : "Light mode";
  themeMeta.setAttribute("content", next === "light" ? "#f6f5f1" : "#1a1a19");
  try {
    localStorage.setItem("pylearn.theme", next);
  } catch {}
  mindMapController?.refreshTheme();
}

applyTheme(document.documentElement.dataset.theme || "light");
themeToggle.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
});

/* ---------- Application shell (stage 1) ---------- */
const titles = {
  dashboard: "Dashboard",
  python: "Python Roadmap",
  cpp: "C++ Roadmap",
  network: "Networking Roadmap",
  automation: "Network Automation",
};

const views = [...document.querySelectorAll(".view")];
const navItems = [...document.querySelectorAll(".nav-item[data-view]")];
const topbarTitle = document.getElementById("topbar-title");
const sidebar = document.getElementById("sidebar");
const scrim = document.getElementById("scrim");
const menuToggle = document.getElementById("menu-toggle");
const sidebarToggle = document.getElementById("sidebar-toggle");
const panel = document.getElementById("context-panel");
const panelToggle = document.getElementById("panel-toggle");
const closePanelButton = document.getElementById("close-panel");
const mobileQuery = window.matchMedia("(max-width: 900px)");

function setView(name) {
  const active = titles[name] ? name : "dashboard";
  views.forEach((view) => {
    view.hidden = view.dataset.view !== active;
  });
  navItems.forEach((item) => {
    if (item.dataset.view === active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  topbarTitle.textContent = titles[active];
  setMenu(false);
  syncMindMapVisibility(active);
  if (active === "dashboard") requestAnimationFrame(updateDashboardRail);
}

function setMenu(open) {
  if (!mobileQuery.matches) return;
  sidebar.dataset.open = String(open);
  scrim.dataset.open = String(open);
  menuToggle.setAttribute("aria-expanded", String(open));
}

function setPanel(open) {
  panel.dataset.open = String(open);
  panelToggle.setAttribute("aria-expanded", String(open));
}

navItems.forEach((item) => {
  item.addEventListener("click", () => {
    location.hash = item.dataset.view;
  });
});

menuToggle.addEventListener("click", () => setMenu(sidebar.dataset.open !== "true"));
scrim.addEventListener("click", () => setMenu(false));

sidebarToggle.addEventListener("click", () => {
  if (mobileQuery.matches) {
    setMenu(false);
    return;
  }
  const wasCollapsed = sidebar.dataset.collapsed === "true";
  sidebar.dataset.collapsed = String(!wasCollapsed);
  sidebarToggle.setAttribute("aria-expanded", String(wasCollapsed));
});

panelToggle.addEventListener("click", () => setPanel(panel.dataset.open !== "true"));
closePanelButton.addEventListener("click", () => setPanel(false));

window.addEventListener("hashchange", () => setView(location.hash.slice(1)));
mobileQuery.addEventListener("change", () => setMenu(false));
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!passcodeModal.hidden) {
    finishPasscode(null);
    return;
  }
  setMenu(false);
  if (panel.dataset.open === "true") setPanel(false);
});

if (!location.hash) history.replaceState(null, "", "#dashboard");
renderDashboard();
renderRoadmap("python");
renderRoadmap("cpp");
renderRoadmap("network");
renderRoadmap("automation");

// Wire the Roadmap / Mind Map visualisation toggle (Python only).
document.querySelectorAll(".view-switch-btn[data-pymode]").forEach((btn) => {
  btn.addEventListener("click", () => setPythonView(btn.dataset.pymode));
});
applyPythonViewUI();

// Wire the dashboard Map / List toggle.
document.querySelectorAll(".dash-view-switch .view-switch-btn").forEach((btn) => {
  btn.addEventListener("click", () => setDashboardView(btn.dataset.dashmode));
});
applyDashboardViewUI();

if ("ResizeObserver" in window) {
  new ResizeObserver(() => updateDashboardRail()).observe(
    document.getElementById("dash-python-map")
  );
}

setView(location.hash.slice(1));
loadState();
