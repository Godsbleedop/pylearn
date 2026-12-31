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

const TRACKS_KEY = "learnmap.tracks";
const LEGACY_TRACK_KEY = "learnmap.selectedTrack";
const validTrackIds = roadmaps.map((roadmap) => roadmap.id);
function readSelectedTracks() {
  try {
    let stored = JSON.parse(localStorage.getItem(TRACKS_KEY) || "[]");
    if (!Array.isArray(stored)) stored = [];
    const legacy = localStorage.getItem(LEGACY_TRACK_KEY);
    if (!stored.length && validTrackIds.includes(legacy)) stored = [legacy];
    return [...new Set(stored.filter((id) => validTrackIds.includes(id)))];
  } catch {
    return [];
  }
}
let selectedTracks = readSelectedTracks();
function saveSelectedTracks() {
  try {
    localStorage.setItem(TRACKS_KEY, JSON.stringify(selectedTracks));
    localStorage.removeItem(LEGACY_TRACK_KEY);
  } catch {}
}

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

async function loadState() {
  try {
    const response = await fetch("/api/state");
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
  } catch {
    showNotice("Could not load progress.");
  }
}
/* ---------- Dashboard (stage 2) ---------- */
let dashboardSubjects = [];
function refreshDashboardSubjects() {
  dashboardSubjects = roadmaps
    .filter((roadmap) => selectedTracks.includes(roadmap.id))
    .map((roadmap) => ({
      id: roadmap.id,
      label: roadmapLabels[roadmap.id] || roadmap.id,
      topics: allTopics.filter((topic) => topic.roadmap === roadmap.id),
    }));
}
refreshDashboardSubjects();
let dashboardBuilt = false;
const dashSubjects = new Map();

function readDashboardView(id) {
  try {
    return localStorage.getItem(`learnmap.dashboardView.${id}`) === "list" ? "list" : "map";
  } catch {
    return "map";
  }
}

function createDashboardRow(topic, state) {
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
  state.mapRows.set(topic.id, row);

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
  state.listRows.set(topic.id, plainRow);

  return { row, plainRow };
}

function buildDashboard() {
  const root = document.getElementById("dash-subjects");
  const cardsRoot = document.getElementById("dashboard-cards");
  root.replaceChildren();
  cardsRoot.replaceChildren();
  dashSubjects.clear();

  dashboardSubjects.forEach((subject) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "track-card";
    card.dataset.subject = subject.id;
    card.setAttribute("aria-label", `Open ${subject.label} roadmap`);

    const cardHead = document.createElement("span");
    cardHead.className = "track-card-head";
    const cardName = document.createElement("span");
    cardName.className = "track-card-name";
    cardName.textContent = subject.label;
    const cardPercent = document.createElement("span");
    cardPercent.className = "track-card-percent";
    cardPercent.textContent = "0%";
    cardHead.append(cardName, cardPercent);

    const cardBar = document.createElement("span");
    cardBar.className = "track-card-bar";
    const cardFill = document.createElement("span");
    cardFill.className = "track-card-fill";
    cardFill.style.width = "0%";
    cardBar.append(cardFill);

    const cardMeta = document.createElement("span");
    cardMeta.className = "track-card-meta";
    cardMeta.textContent = `0 of ${subject.topics.length} stations`;

    const cardNext = document.createElement("span");
    cardNext.className = "track-card-next";
    const cardNextLabel = document.createElement("span");
    cardNextLabel.className = "track-card-next-label";
    cardNextLabel.textContent = "Next station";
    const cardNextTopic = document.createElement("strong");
    cardNextTopic.className = "track-card-next-topic";
    cardNextTopic.textContent = "—";
    cardNext.append(cardNextLabel, cardNextTopic);
    card.addEventListener("click", () => {
      location.hash = subject.id;
    });

    card.append(cardHead, cardBar, cardMeta, cardNext);
    cardsRoot.append(card);

    const section = document.createElement("section");
    section.className = "subject";
    section.dataset.subject = subject.id;
    section.setAttribute("aria-labelledby", `dash-${subject.id}-title`);

    const head = document.createElement("div");
    head.className = "subject-head";

    const titleWrap = document.createElement("div");
    const title = document.createElement("h2");
    title.className = "subject-title";
    title.id = `dash-${subject.id}-title`;
    title.textContent = subject.label;
    const count = document.createElement("p");
    count.className = "subject-count";
    count.id = `dash-${subject.id}-count`;
    count.textContent = `0 of ${subject.topics.length} done`;
    titleWrap.append(title, count);

    const viewSwitch = document.createElement("div");
    viewSwitch.className = "view-switch dash-view-switch";
    viewSwitch.setAttribute("role", "tablist");
    viewSwitch.setAttribute("aria-label", `${subject.label} view`);
    const mapButton = document.createElement("button");
    mapButton.type = "button";
    mapButton.className = "view-switch-btn";
    mapButton.setAttribute("role", "tab");
    mapButton.dataset.dashmode = "map";
    mapButton.textContent = "Map";
    const listButton = document.createElement("button");
    listButton.type = "button";
    listButton.className = "view-switch-btn";
    listButton.setAttribute("role", "tab");
    listButton.dataset.dashmode = "list";
    listButton.textContent = "List";
    viewSwitch.append(mapButton, listButton);
    head.append(titleWrap, viewSwitch);

    const mapEl = document.createElement("div");
    mapEl.className = "transit-map";
    mapEl.id = `dash-${subject.id}-map`;

    const railEl = document.createElement("div");
    railEl.className = "transit-rail";
    railEl.id = `dash-${subject.id}-rail`;
    railEl.setAttribute("aria-hidden", "true");
    const fillEl = document.createElement("div");
    fillEl.className = "transit-rail-fill";
    fillEl.id = `dash-${subject.id}-rail-fill`;
    railEl.append(fillEl);

    const stationsEl = document.createElement("ol");
    stationsEl.className = "transit-stations";
    stationsEl.id = `dash-${subject.id}-stations`;
    mapEl.append(railEl, stationsEl);

    const listEl = document.createElement("ol");
    listEl.className = "plain-list";
    listEl.id = `dash-${subject.id}-list`;

    const state = {
      ...subject,
      section,
      card,
      cardPercent,
      cardFill,
      cardMeta,
      cardNextTopic,
      countEl: count,
      mapEl,
      listEl,
      railEl,
      fillEl,
      mapRows: new Map(),
      listRows: new Map(),
      view: readDashboardView(subject.id),
    };

    subject.topics.forEach((topic) => {
      const { row, plainRow } = createDashboardRow(topic, state);
      stationsEl.append(row);
      listEl.append(plainRow);
    });

    section.append(head, mapEl, listEl);
    root.append(section);
    dashSubjects.set(subject.id, state);

    mapButton.addEventListener("click", () => setDashboardView(subject.id, "map"));
    listButton.addEventListener("click", () => setDashboardView(subject.id, "list"));
  });

  dashboardBuilt = true;
}

function updateDashboardRail(state) {
  if (state.view !== "map" || state.mapEl.hidden || !state.topics.length) return;

  const rows = state.topics.map((topic) => state.mapRows.get(topic.id));
  const mapRect = state.mapEl.getBoundingClientRect();
  if (!mapRect.height) return;

  const center = (row) => {
    const rect = row.getBoundingClientRect();
    return rect.top + rect.height / 2 - mapRect.top;
  };
  const top = center(rows[0]);
  const bottom = center(rows[rows.length - 1]);
  state.railEl.style.top = `${top}px`;
  state.railEl.style.height = `${Math.max(bottom - top, 0)}px`;

  const currentIndex = state.topics.findIndex((topic) => !checked[topic.id]);
  const lastDoneIndex = state.topics.reduce(
    (last, topic, index) => (checked[topic.id] ? index : last),
    -1
  );
  const progressIndex = currentIndex === -1 ? rows.length - 1 : currentIndex;
  const targetIndex = Math.max(progressIndex, lastDoneIndex);
  const fillHeight = Math.max(0, center(rows[targetIndex]) - top);
  state.fillEl.style.height = `${fillHeight}px`;
}

function updateAllDashboardRails() {
  for (const state of dashSubjects.values()) updateDashboardRail(state);
}

function renderDashboard() {
  if (!dashboardBuilt) {
    buildDashboard();
    applyDashboardViewUI();
  }

  for (const state of dashSubjects.values()) {
    const done = state.topics.filter((topic) => checked[topic.id]).length;
    const total = state.topics.length;
    const percent = total ? Math.round((done / total) * 100) : 0;
    state.countEl.textContent = `${done} of ${total} done · ${percent}%`;

    state.cardPercent.textContent = `${percent}%`;
    state.cardFill.style.width = `${percent}%`;
    state.cardMeta.textContent = `${done} of ${total} stations`;
    const nextTopic = state.topics.find((topic) => !checked[topic.id]);
    state.cardNextTopic.textContent = nextTopic ? nextTopic.label : "All stations complete";
    state.card.classList.toggle("is-complete", !nextTopic && total > 0);

    const currentIndex = state.topics.findIndex((topic) => !checked[topic.id]);

    state.topics.forEach((topic, index) => {
      const isDone = Boolean(checked[topic.id]);
      const isCurrent = !isDone && index === currentIndex;
      [state.mapRows.get(topic.id), state.listRows.get(topic.id)].forEach((row) => {
        row.classList.toggle("is-done", isDone);
        row.classList.toggle("is-current", isCurrent);
        row.classList.toggle("is-upcoming", !isDone && !isCurrent);
        const toggle = row.querySelector("button");
        toggle.setAttribute("aria-pressed", String(isDone));
        toggle.setAttribute("aria-label", `${isDone ? "Unmark" : "Mark"} ${topic.label}`);
      });
    });

    updateDashboardRail(state);
  }
}

function applyDashboardViewUI() {
  for (const state of dashSubjects.values()) {
    const showMap = state.view === "map";
    state.mapEl.hidden = !showMap;
    state.listEl.hidden = showMap;
    state.section.querySelectorAll(".dash-view-switch .view-switch-btn").forEach((btn) => {
      const active = btn.dataset.dashmode === state.view;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
  }
}

function setDashboardView(id, mode) {
  const state = dashSubjects.get(id);
  if (!state) return;
  state.view = mode === "list" ? "list" : "map";
  try {
    localStorage.setItem(`learnmap.dashboardView.${id}`, state.view);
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
  try {
    const response = await fetch("/api/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checked }),
    });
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
  onboarding: "Let's get started",
  dashboard: "Dashboard",
  python: "Python Roadmap",
  cpp: "C++ Roadmap",
  network: "Networking Roadmap",
  automation: "Network Automation",
};

const views = [...document.querySelectorAll(".view")];
const navItems = [...document.querySelectorAll(".nav-item[data-view]")];
const changeTrackButton = document.getElementById("change-track");
const topbarTitle = document.getElementById("topbar-title");
const sidebar = document.getElementById("sidebar");
const scrim = document.getElementById("scrim");
const menuToggle = document.getElementById("menu-toggle");
const sidebarToggle = document.getElementById("sidebar-toggle");
const panel = document.getElementById("context-panel");
const panelToggle = document.getElementById("panel-toggle");
const closePanelButton = document.getElementById("close-panel");
const mobileQuery = window.matchMedia("(max-width: 900px)");

function buildOnboarding() {
  const root = document.getElementById("onboarding-lines");
  if (!root) return;
  root.replaceChildren();
  roadmaps.forEach((roadmap) => {
    const count = allTopics.filter((topic) => topic.roadmap === roadmap.id).length;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "track-pick";
    button.dataset.subject = roadmap.id;
    button.dataset.track = roadmap.id;

    const line = document.createElement("span");
    line.className = "track-pick-line";
    line.setAttribute("aria-hidden", "true");

    const text = document.createElement("span");
    text.className = "track-pick-text";
    const name = document.createElement("span");
    name.className = "track-pick-name";
    name.textContent = roadmapLabels[roadmap.id] || roadmap.id;
    const meta = document.createElement("span");
    meta.className = "track-pick-meta";
    meta.textContent = `${count} topics`;
    text.append(name, meta);

    button.append(line, text);
    button.addEventListener("click", () => addTrackToPath(roadmap.id));
    root.append(button);
  });
}

function applyTrackToUI() {
  const allowed = new Set(["dashboard", ...selectedTracks]);
  navItems.forEach((item) => {
    item.hidden = !allowed.has(item.dataset.view);
  });
  changeTrackButton.hidden = selectedTracks.length === 0;
  document.querySelectorAll(".track-pick").forEach((btn) => {
    const added = selectedTracks.includes(btn.dataset.track);
    btn.classList.toggle("is-added", added);
    btn.classList.toggle("is-current", added);
    btn.setAttribute("aria-pressed", String(added));
    const meta = btn.querySelector(".track-pick-meta");
    if (meta) {
      if (!btn.dataset.baseMeta) btn.dataset.baseMeta = meta.textContent;
      meta.textContent = added ? `${btn.dataset.baseMeta} · added` : btn.dataset.baseMeta;
    }
  });
  const onboardingTitle = document.getElementById("onboarding-title");
  const onboardingSub = document.getElementById("onboarding-sub");
  if (onboardingTitle && onboardingSub) {
    const firstTime = selectedTracks.length === 0;
    onboardingTitle.textContent = firstTime ? "Let's get started" : "Add a station to your path";
    onboardingSub.textContent = firstTime
      ? "Pick the first line you want to focus on. More can be added later."
      : "Add another line to your path. Everything you add stays in the sidebar.";
  }
}

function addTrackToPath(id) {
  if (!validTrackIds.includes(id)) return;
  if (!selectedTracks.includes(id)) {
    selectedTracks = [...selectedTracks, id];
    saveSelectedTracks();
  }
  dashboardBuilt = false;
  dashSubjects.clear();
  refreshDashboardSubjects();
  applyTrackToUI();
  renderDashboard();
  if (location.hash === "#dashboard" || location.hash === "#onboarding" || !location.hash) {
    history.replaceState(null, "", "#dashboard");
    setView("dashboard");
  } else {
    location.hash = "dashboard";
  }
}

function setView(name) {
  let active;
  if (selectedTracks.length === 0) {
    active = "onboarding";
  } else if (name === "onboarding" || name === "dashboard" || selectedTracks.includes(name)) {
    active = name;
  } else {
    active = "dashboard";
  }
  views.forEach((view) => {
    view.hidden = view.dataset.view !== active;
  });
  navItems.forEach((item) => {
    if (item.dataset.view === active) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
  topbarTitle.textContent = titles[active];
  if (active !== "onboarding") {
    try {
      localStorage.setItem("learnmap.lastView", active);
    } catch {}
  }
  setMenu(false);
  syncMindMapVisibility(active);
  if (active === "dashboard") requestAnimationFrame(updateAllDashboardRails);
}

function setMenu(open) {
  if (!mobileQuery.matches) return;
  sidebar.dataset.open = String(open);
  scrim.dataset.open = String(open);
  menuToggle.setAttribute("aria-expanded", String(open));
  document.body.classList.toggle("menu-open", open);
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
changeTrackButton.addEventListener("click", () => {
  if (location.hash === "#onboarding") setView("onboarding");
  else location.hash = "onboarding";
  setMenu(false);
});

window.addEventListener("hashchange", () => setView(location.hash.slice(1)));
mobileQuery.addEventListener("change", () => setMenu(false));
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  setMenu(false);
  if (panel.dataset.open === "true") setPanel(false);
});

if (!location.hash) {
  let initial = "dashboard";
  try {
    const last = localStorage.getItem("learnmap.lastView");
    if (last === "dashboard" || selectedTracks.includes(last)) initial = last;
  } catch {}
  history.replaceState(null, "", `#${initial}`);
}
buildOnboarding();
applyTrackToUI();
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

if ("ResizeObserver" in window) {
  new ResizeObserver(() => updateAllDashboardRails()).observe(
    document.getElementById("dash-subjects")
  );
}

setView(location.hash.slice(1));
loadState();
