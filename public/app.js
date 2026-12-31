// Stage 3 renders interactive roadmap nodes. State is local until API sync is added.
// Task 2: GET /api/state on load, ask for the passcode once, keep it in localStorage
// Task 5: PUT /api/state after each change, show a retry message if it fails

import { roadmaps, getTopics } from "./roadmaps.js?v=3";

const roadmapLabels = Object.fromEntries(
  roadmaps.map((roadmap) => [roadmap.id, roadmap.label || roadmap.id])
);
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

// Progress state loaded from /api/state.
const checked = {};

const ACTIVITY_KEY = "learnmap.activity";
function normalizeActivityLog(raw) {
  if (!Array.isArray(raw)) return [];
  const activeByTopic = new Map();
  const result = [];
  raw.forEach((event) => {
    if (!event || typeof event !== "object") return;
    // Migrate the older { t, id, done } local event format.
    if (typeof event.done === "boolean" && event.id) {
      if (event.done) {
        if (!activeByTopic.has(event.id) && typeof event.t === "number") {
          const entry = {
            topicId: event.id,
            completedAt: event.t,
            label: event.label || event.id,
            roadmap: event.roadmap || "",
          };
          activeByTopic.set(event.id, entry);
          result.push(entry);
        }
      } else {
        const entry = activeByTopic.get(event.id);
        if (entry) {
          const index = result.indexOf(entry);
          if (index >= 0) result.splice(index, 1);
          activeByTopic.delete(event.id);
        }
      }
      return;
    }
    if (event.topicId && typeof event.completedAt === "number") {
      if (!activeByTopic.has(event.topicId)) {
        const entry = {
          topicId: event.topicId,
          completedAt: event.completedAt,
          label: event.label || event.topicId,
          roadmap: event.roadmap || "",
        };
        activeByTopic.set(event.topicId, entry);
        result.push(entry);
      }
    }
  });
  return result;
}
function loadActivityLog() {
  try {
    const raw = JSON.parse(localStorage.getItem(ACTIVITY_KEY) || "[]");
    const normalized = normalizeActivityLog(raw);
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(normalized));
    return normalized;
  } catch {
    return [];
  }
}
let activityLog = loadActivityLog();
function saveActivityLog() {
  if (activityLog.length > 1000) activityLog = activityLog.slice(-1000);
  try {
    localStorage.setItem(ACTIVITY_KEY, JSON.stringify(activityLog));
  } catch {}
}
function recordActivity(id, done) {
  const existingIndex = activityLog.findIndex((event) => event.topicId === id);
  if (done) {
    if (existingIndex >= 0) return;
    const topic = allTopics.find((item) => item.id === id);
    activityLog.push({
      topicId: id,
      completedAt: Date.now(),
      label: topic?.label || id,
      roadmap: topic?.roadmap || "",
    });
  } else {
    if (existingIndex < 0) return;
    activityLog.splice(existingIndex, 1);
  }
  saveActivityLog();
}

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
const SVG_NS = "http://www.w3.org/2000/svg";
const ROUTE_MAX_STATIONS = 12;
const DASHVIEW_KEY = "learnmap.dashboardViewMode";
let dashboardView = "network";
try {
  dashboardView = localStorage.getItem(DASHVIEW_KEY) === "list" ? "list" : "network";
} catch {}

function svgNode(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function formatPercent(done, total) {
  if (!total) return "0%";
  const percent = (done / total) * 100;
  if (percent > 0 && percent < 1) return `${percent.toFixed(1)}%`;
  return `${Math.round(percent)}%`;
}

function pickRouteIndices(total, nextIndex) {
  const indices = new Set();
  if (total <= ROUTE_MAX_STATIONS) {
    for (let i = 0; i < total; i++) indices.add(i);
  } else {
    for (let i = 0; i < ROUTE_MAX_STATIONS; i++) {
      indices.add(Math.round((i * (total - 1)) / (ROUTE_MAX_STATIONS - 1)));
    }
  }
  if (nextIndex >= 0) indices.add(nextIndex);
  return [...indices].sort((a, b) => a - b);
}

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
const dashLines = new Map();
const dashCompact = new Map();
const dashDepartures = new Map();
const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function openSubject(id, element) {
  if (element) {
    activateCard(element, "is-opening", () => {
      location.hash = id;
    });
  } else {
    location.hash = id;
  }
}

function buildDashboard() {
  const linesRoot = document.getElementById("dash-network-lines");
  const compactRoot = document.getElementById("dash-compact-list");
  const nextRoot = document.getElementById("dash-next-list");
  linesRoot.replaceChildren();
  compactRoot.replaceChildren();
  nextRoot.replaceChildren();
  dashLines.clear();
  dashCompact.clear();
  dashDepartures.clear();

  dashboardSubjects.forEach((subject) => {
    // Network route (SVG)
    const line = document.createElement("button");
    line.type = "button";
    line.className = "network-line";
    line.dataset.subject = subject.id;
    line.setAttribute("aria-label", `Open ${subject.label} roadmap`);

    const info = document.createElement("span");
    info.className = "network-line-info";
    const infoTop = document.createElement("span");
    infoTop.className = "network-line-top";
    const name = document.createElement("span");
    name.className = "network-line-name";
    name.textContent = subject.label;
    const percent = document.createElement("span");
    percent.className = "network-line-percent";
    percent.textContent = "0%";
    infoTop.append(name, percent);
    const meta = document.createElement("span");
    meta.className = "network-line-meta";
    meta.textContent = `0 of ${subject.topics.length} stations`;
    const next = document.createElement("span");
    next.className = "network-line-next";
    next.textContent = "—";
    info.append(infoTop, meta, next);

    const graphic = document.createElement("span");
    graphic.className = "network-line-graphic";
    graphic.setAttribute("aria-hidden", "true");
    const svg = svgNode("svg", {
      class: "network-route",
      width: "100%",
      height: "32",
    });
    const base = svgNode("line", {
      class: "route-base",
      x1: "0",
      y1: "16",
      x2: "100%",
      y2: "16",
    });
    const progress = svgNode("line", {
      class: "route-progress",
      x1: "0",
      y1: "16",
      x2: "100%",
      y2: "16",
      pathLength: "1000",
    });
    const markers = svgNode("g", { class: "route-stations" });
    svg.append(base, progress, markers);
    const train = document.createElement("span");
    train.className = "route-train";
    train.setAttribute("aria-hidden", "true");
    graphic.append(svg, train);
    line.append(info, graphic);
    line.addEventListener("click", () => openSubject(subject.id, line));
    linesRoot.append(line);
    dashLines.set(subject.id, {
      line,
      percent,
      meta,
      next,
      progress,
      markers,
      train,
      trainTarget: "0%",
      needsInitial: true,
    });

    // Compact list view
    const compact = document.createElement("button");
    compact.type = "button";
    compact.className = "compact-track";
    compact.dataset.subject = subject.id;
    compact.setAttribute("aria-label", `Open ${subject.label} roadmap`);
    const compactTop = document.createElement("span");
    compactTop.className = "compact-track-top";
    const compactName = document.createElement("span");
    compactName.className = "compact-track-name";
    compactName.textContent = subject.label;
    const compactPercent = document.createElement("span");
    compactPercent.className = "compact-track-percent";
    compactPercent.textContent = "0%";
    compactTop.append(compactName, compactPercent);
    const compactBar = document.createElement("span");
    compactBar.className = "compact-track-bar";
    const compactFill = document.createElement("span");
    compactFill.className = "compact-track-fill";
    compactBar.append(compactFill);
    const compactBottom = document.createElement("span");
    compactBottom.className = "compact-track-bottom";
    const compactMeta = document.createElement("span");
    compactMeta.className = "compact-track-meta";
    compactMeta.textContent = `0 of ${subject.topics.length} stations`;
    const compactNext = document.createElement("span");
    compactNext.className = "compact-track-next";
    compactNext.textContent = "—";
    compactBottom.append(compactMeta, compactNext);
    compact.append(compactTop, compactBar, compactBottom);
    compact.addEventListener("click", () => openSubject(subject.id, compact));
    compactRoot.append(compact);
    dashCompact.set(subject.id, {
      button: compact,
      percent: compactPercent,
      fill: compactFill,
      meta: compactMeta,
      next: compactNext,
    });

    // Next departures board
    const departure = document.createElement("div");
    departure.className = "departure-row";
    departure.dataset.subject = subject.id;
    const departureLine = document.createElement("span");
    departureLine.className = "departure-line";
    departureLine.setAttribute("aria-hidden", "true");
    const departureBody = document.createElement("div");
    departureBody.className = "departure-body";
    const departureTrack = document.createElement("span");
    departureTrack.className = "departure-track";
    departureTrack.textContent = subject.label;
    const departureNext = document.createElement("span");
    departureNext.className = "departure-next";
    const departureNextLabel = document.createElement("span");
    departureNextLabel.className = "departure-next-label";
    departureNextLabel.textContent = "Next station:";
    const departureStation = document.createElement("span");
    departureStation.className = "departure-station";
    departureStation.textContent = "—";
    departureNext.append(departureNextLabel, departureStation);
    const departureCount = document.createElement("span");
    departureCount.className = "departure-count";
    departureCount.textContent = `0 / ${subject.topics.length} stations completed`;
    departureBody.append(departureTrack, departureNext, departureCount);
    const departureButton = document.createElement("button");
    departureButton.type = "button";
    departureButton.className = "departure-continue";
    departureButton.textContent = "Continue";
    departureButton.setAttribute("aria-label", `Continue ${subject.label}`);
    departureButton.addEventListener("click", () =>
      openSubject(subject.id, departureButton)
    );
    departure.append(departureLine, departureBody, departureButton);
    nextRoot.append(departure);
    dashDepartures.set(subject.id, {
      row: departure,
      station: departureStation,
      count: departureCount,
      button: departureButton,
    });
  });

  dashboardBuilt = true;
}

function renderRouteMarkers(lineRecord, subject, currentIndex) {
  lineRecord.markers.replaceChildren();
  const total = subject.topics.length;
  const indices = pickRouteIndices(total, currentIndex);
  indices.forEach((index) => {
    const topic = subject.topics[index];
    const pct = total > 1 ? `${(index / (total - 1)) * 100}%` : "50%";
    const group = svgNode("g", { class: "route-station" });
    const ring = svgNode("circle", {
      class: "route-station-ring",
      cx: pct,
      cy: "16",
      r: "8",
    });
    const dot = svgNode("circle", {
      class: "route-station-dot",
      cx: pct,
      cy: "16",
      r: "4.5",
    });
    const isDone = Boolean(checked[topic.id]);
    const isNext = index === currentIndex;
    group.classList.toggle("is-done", isDone);
    group.classList.toggle("is-next", isNext);
    const title = svgNode("title");
    title.textContent = topic.label;
    group.append(ring, dot, title);
    lineRecord.markers.append(group);
  });
}

function formatActivityDate(timestamp) {
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function formatActivityDateLong(timestamp) {
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
  });
}

function completionTooltip(date, count) {
  const dateText = new Date(date).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
  });
  return `${dateText} — ${count} ${count === 1 ? "station" : "stations"} completed`;
}

function startOfDay(date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function dayKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

function renderWeeklyActivity() {
  const root = document.getElementById("dash-weekly-chart");
  const meta = document.getElementById("dash-weekly-meta");
  root.replaceChildren();
  const today = startOfDay(new Date());
  const days = [];
  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    const start = date.getTime();
    const end = start + 24 * 60 * 60 * 1000;
    const count = activityLog.filter(
      (event) => event.completedAt >= start && event.completedAt < end
    ).length;
    days.push({ date, count });
  }
  const max = Math.max(1, ...days.map((day) => day.count));
  const total = days.reduce((sum, day) => sum + day.count, 0);
  meta.textContent = total ? `${total} this week` : "No activity yet";

  days.forEach((day) => {
    const tip = completionTooltip(day.date, day.count);
    const column = document.createElement("span");
    column.className = "weekly-day with-tooltip";
    column.dataset.tooltip = tip;
    column.setAttribute("aria-label", tip);
    column.tabIndex = 0;
    const value = document.createElement("span");
    value.className = "weekly-value";
    value.textContent = `${day.count}`;
    const bar = document.createElement("span");
    bar.className = "weekly-bar";
    const fill = document.createElement("span");
    fill.className = "weekly-bar-fill";
    fill.style.height = day.count ? `${Math.max(10, (day.count / max) * 100)}%` : "0%";
    bar.append(fill);
    const label = document.createElement("span");
    label.className = "weekly-day-label";
    label.textContent = WEEKDAY_LABELS[day.date.getDay()];
    column.append(value, bar, label);
    root.append(column);
  });
}

function renderHeatmap() {
  const grid = document.getElementById("dash-heatmap");
  const months = document.getElementById("dash-heatmap-months");
  const note = document.getElementById("dash-heatmap-note");
  if (!grid || !months) return;
  grid.replaceChildren();
  months.replaceChildren();
  const today = startOfDay(new Date());
  const endWeekStart = new Date(today);
  endWeekStart.setDate(today.getDate() - today.getDay());
  const weeks = 12;
  const start = new Date(endWeekStart);
  start.setDate(endWeekStart.getDate() - (weeks - 1) * 7);

  const counts = new Map();
  activityLog.forEach((event) => {
    const date = startOfDay(new Date(event.completedAt));
    const key = dayKey(date);
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  let lastMonth = -1;
  for (let week = 0; week < weeks; week++) {
    const weekStart = new Date(start);
    weekStart.setDate(start.getDate() + week * 7);
    const label = document.createElement("span");
    label.className = "heatmap-month";
    if (weekStart.getMonth() !== lastMonth) {
      label.textContent = weekStart.toLocaleDateString(undefined, { month: "short" });
      lastMonth = weekStart.getMonth();
    }
    months.append(label);
  }

  for (let week = 0; week < weeks; week++) {
    for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
      const date = new Date(start);
      date.setDate(start.getDate() + week * 7 + dayIndex);
      const future = date > today;
      const count = future ? 0 : counts.get(dayKey(date)) || 0;
      const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : 3;
      const cell = document.createElement("span");
      cell.className = `heatmap-day level-${level}${future ? " is-future" : ""}`;
      if (!future) {
        const tip = completionTooltip(date, count);
        cell.classList.add("with-tooltip");
        cell.dataset.tooltip = tip;
        cell.setAttribute("aria-label", tip);
        cell.tabIndex = 0;
      }
      grid.append(cell);
    }
  }

  note.textContent = activityLog.length
    ? "Recorded on this device."
    : "No activity recorded on this device yet.";
}

function renderHistory() {
  const root = document.getElementById("dash-history");
  root.replaceChildren();
  const doneEvents = [...activityLog].sort((a, b) => a.completedAt - b.completedAt);
  if (!doneEvents.length) {
    const empty = document.createElement("p");
    empty.className = "history-empty";
    empty.textContent = "History will appear as you tick stations on this device.";
    root.append(empty);
    return;
  }
  const monthCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const monthCount = doneEvents.filter((event) => event.completedAt >= monthCutoff).length;
  const last = doneEvents[doneEvents.length - 1];

  const stats = document.createElement("div");
  stats.className = "history-stats";
  const addStat = (label, value) => {
    const row = document.createElement("div");
    row.className = "history-stat";
    const name = document.createElement("span");
    name.className = "history-stat-label";
    name.textContent = label;
    const val = document.createElement("strong");
    val.className = "history-stat-value";
    val.textContent = value;
    row.append(name, val);
    stats.append(row);
  };
  addStat("Last 30 days", `${monthCount}`);
  addStat("All-time check-ins", `${doneEvents.length}`);
  addStat("Last activity", formatActivityDate(last.completedAt));
  root.append(stats);

  const recent = doneEvents.slice(-3).reverse();
  const recentList = document.createElement("div");
  recentList.className = "history-recent";
  recent.forEach((event) => {
    const row = document.createElement("div");
    row.className = "history-event";
    const name = document.createElement("span");
    name.className = "history-event-name";
    name.textContent = event.label || event.topicId;
    const date = document.createElement("span");
    date.className = "history-event-date";
    date.textContent = formatActivityDate(event.completedAt);
    row.append(name, date);
    recentList.append(row);
  });
  root.append(recentList);
}

function renderDashboard() {
  if (!dashboardBuilt) buildDashboard();

  let totalAvailable = 0;
  let totalCompleted = 0;
  dashboardSubjects.forEach((subject) => {
    const done = subject.topics.filter((topic) => checked[topic.id]).length;
    const total = subject.topics.length;
    totalCompleted += done;
    totalAvailable += total;
    const percentText = formatPercent(done, total);
    const ratio = total ? done / total : 0;
    const currentIndex = subject.topics.findIndex((topic) => !checked[topic.id]);
    const nextTopic = currentIndex >= 0 ? subject.topics[currentIndex] : null;

    const line = dashLines.get(subject.id);
    if (line) {
      line.percent.textContent = percentText;
      line.meta.textContent = `${done} of ${total} stations`;
      line.next.textContent = nextTopic
        ? `Next: ${nextTopic.label}`
        : "All stations complete";
      line.line.classList.toggle("is-complete", !nextTopic && total > 0);
      const targetOffset = 1000 * (1 - ratio);
      if (line.needsInitial) {
        line.needsInitial = false;
        line.progress.style.transition = "none";
        line.progress.style.strokeDashoffset = "1000";
        void line.progress.getBoundingClientRect();
        requestAnimationFrame(() => {
          line.progress.style.transition = "";
          line.progress.style.strokeDashoffset = `${targetOffset}`;
        });
      } else {
        line.progress.style.strokeDashoffset = `${targetOffset}`;
      }
      line.trainTarget = `${ratio * 100}%`;
      renderRouteMarkers(line, subject, currentIndex);
    }

    const compact = dashCompact.get(subject.id);
    if (compact) {
      compact.percent.textContent = percentText;
      compact.fill.style.width = `${ratio * 100}%`;
      compact.meta.textContent = `${done} of ${total} stations`;
      compact.next.textContent = nextTopic ? `Next: ${nextTopic.label}` : "All stations complete";
      compact.button.classList.toggle("is-complete", !nextTopic && total > 0);
    }

    const departure = dashDepartures.get(subject.id);
    if (departure) {
      departure.station.textContent = nextTopic
        ? nextTopic.label
        : "All stations completed";
      departure.count.textContent = `${done} / ${total} stations completed`;
      departure.button.hidden = !nextTopic;
      departure.row.classList.toggle("is-complete", !nextTopic);
    }
  });

  const overallPercent = totalAvailable ? (totalCompleted / totalAvailable) * 100 : 0;
  const overallText =
    overallPercent > 0 && overallPercent < 1
      ? `${overallPercent.toFixed(1)}%`
      : `${Math.round(overallPercent)}%`;
  document.getElementById("stat-percent").textContent = overallText;
  document.getElementById("stat-completed").textContent = `${totalCompleted}`;
  document.getElementById("stat-available").textContent = `${totalAvailable}`;
  document.getElementById("stat-tracks").textContent = `${dashboardSubjects.length}`;
  document.getElementById("dash-network-meta").textContent = `${dashboardSubjects.length} selected ${
    dashboardSubjects.length === 1 ? "line" : "lines"
  }`;

  renderHeatmap();
  renderWeeklyActivity();
  renderHistory();
}

function applyDashboardViewUI() {
  const network = document.getElementById("dash-network-lines");
  const compact = document.getElementById("dash-compact-list");
  const showNetwork = dashboardView === "network";
  network.hidden = !showNetwork;
  compact.hidden = showNetwork;
  document.querySelectorAll(".view-switch-btn[data-dashview]").forEach((btn) => {
    const active = btn.dataset.dashview === dashboardView;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  });
}

function setDashboardView(mode) {
  dashboardView = mode === "list" ? "list" : "network";
  try {
    localStorage.setItem(DASHVIEW_KEY, dashboardView);
  } catch {}
  applyDashboardViewUI();
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const root = document.getElementById(
      dashboardView === "network" ? "dash-network-lines" : "dash-compact-list"
    );
    if (root) {
      root.classList.remove("is-view-entering");
      void root.offsetWidth;
      root.classList.add("is-view-entering");
    }
  }
}

let routeTrainTimer = null;
function runRouteTrains() {
  if (!dashLines.size) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  clearTimeout(routeTrainTimer);
  let anyRunning = false;
  for (const line of dashLines.values()) {
    if (line.trainTarget === "0%" || line.line.hidden) continue;
    line.train.classList.remove("is-running");
    void line.train.offsetWidth;
    line.train.style.setProperty("--train-target", line.trainTarget);
    line.train.classList.add("is-running");
    anyRunning = true;
  }
  if (anyRunning) {
    routeTrainTimer = setTimeout(() => {
      for (const line of dashLines.values()) line.train.classList.remove("is-running");
    }, 1300);
  }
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
  recordActivity(id, Boolean(checked[id]));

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
  const panelDesc = document.getElementById("panel-desc");
  if (panelDesc) {
    panelDesc.textContent = topic.description || "";
    panelDesc.hidden = !topic.description;
  }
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
  const commit = () => {
    document.documentElement.dataset.theme = next;
    themeLabel.textContent = next === "light" ? "Dark mode" : "Light mode";
    themeMeta.setAttribute("content", next === "light" ? "#f6f5f1" : "#1a1a19");
    try {
      localStorage.setItem("pylearn.theme", next);
    } catch {}
    mindMapController?.refreshTheme();
  };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (
    !reduce &&
    document.startViewTransition &&
    document.documentElement.dataset.theme !== next
  ) {
    let committed = false;
    const runCommit = () => {
      if (committed) return;
      committed = true;
      commit();
    };
    document.startViewTransition(runCommit);
    setTimeout(runCommit, 120);
  } else {
    commit();
  }
}

applyTheme(document.documentElement.dataset.theme || "light");
themeToggle.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
});

/* ---------- Dynamic subject navigation and views ---------- */
const subjectMarks = {
  cybersecurity: "CS",
  rust: "Rs",
  csharp: "C#",
  lua: "Lua",
  gdscript: "GD",
  java: "Ja",
};
const subjectIcons = {
  python: '<svg class="nav-icon nav-icon-language" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M11.914 0C5.421 0 5.629 2.815 5.629 2.815l.007 1.918h6.46v.99H3.017S0 5.415 0 11.856c0 6.44 2.634 6.209 2.634 6.209h1.572v-2.986s-.084-2.634 2.593-2.634h4.47s2.503.04 2.503-2.416V2.869S13.802 0 11.914 0zM8.356 1.352a.811.811 0 1 1 0 1.623.811.811 0 0 1 0-1.623zm7.825 4.247v2.986s.084 2.634-2.593 2.634h-4.47s-2.503-.04-2.503 2.416v6.161s-.152 3.823 3.433 3.823c0 0 4.442.09 4.442-3.823v-2.986h-4.44v-1.062h6.46s2.634.298 2.634-6.143c0 0 .084-2.634-2.634-2.634l-1.572 0z" /></svg>',
  cpp: '<svg class="nav-icon nav-icon-language" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8 20.8 6.9v10.2L12 22.2 3.2 17.1V6.9L12 1.8Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" /><text x="12" y="15" text-anchor="middle" font-size="9.5" font-weight="700" fill="currentColor" font-family="system-ui, sans-serif">C++</text></svg>',
  network: '<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="3" cy="8" r="1.5" /><circle cx="13" cy="3" r="1.5" /><circle cx="13" cy="13" r="1.5" /><path d="M4.5 8h7M12 4.3 4.6 7.2M12 11.7 4.6 8.8" /></svg>',
  automation: '<svg class="nav-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 3 2 8l3 5M11 3l3 5-3 5M9 3 7 13" /></svg>',
};

function subjectIcon(id) {
  if (subjectIcons[id]) return subjectIcons[id];
  const mark = subjectMarks[id] || roadmapLabels[id]?.slice(0, 2) || "?";
  return `<svg class="nav-icon nav-icon-language" viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="16" text-anchor="middle" font-size="${mark.length > 2 ? 8 : 10}" font-weight="700" fill="currentColor" font-family="system-ui, sans-serif">${mark}</text></svg>`;
}

function buildSubjectUI() {
  const nav = document.querySelector(".nav");
  const main = document.getElementById("main");
  roadmaps.forEach((roadmap) => {
    const id = roadmap.id;
    const label = roadmapLabels[id] || id;
    const heading =
      id === "network"
        ? "Networking Roadmap"
        : id === "automation"
          ? "Network Automation"
          : `${label} Roadmap`;
    const cardTitle =
      id === "network"
        ? "Networking + security basics"
        : id === "automation"
          ? "Network automation with Python"
          : label;
    const description = roadmap.description || `${label} learning path.`;

    const navButton = document.createElement("button");
    navButton.className = "nav-item";
    navButton.type = "button";
    navButton.dataset.view = id;
    navButton.setAttribute("aria-label", `${label} Roadmap`);
    navButton.innerHTML = `${subjectIcon(id)}<span class="nav-label">${heading}</span>`;
    nav.append(navButton);

    const section = document.createElement("section");
    section.className = "view";
    section.id = `view-${id}`;
    section.dataset.view = id;
    section.hidden = true;

    const headingWrap = document.createElement("div");
    headingWrap.className = "page-heading";
    const h1 = document.createElement("h1");
    h1.textContent = heading;
    const p = document.createElement("p");
    p.textContent = description;
    headingWrap.append(h1, p);

    const card = document.createElement("section");
    card.className = "card";
    card.dataset.roadmap = id;
    card.setAttribute("aria-labelledby", `${id}-title`);

    const cardHead = document.createElement("div");
    cardHead.className = "card-head";
    const h2 = document.createElement("h2");
    h2.id = `${id}-title`;
    h2.textContent = cardTitle;
    const count = document.createElement("span");
    count.className = "count";
    count.id = `${id}-count`;
    count.textContent = "0 of 0 done";
    cardHead.append(h2, count);

    if (id === "python") {
      const viewSwitch = document.createElement("div");
      viewSwitch.className = "view-switch";
      viewSwitch.setAttribute("role", "tablist");
      viewSwitch.setAttribute("aria-label", "Python visualisation");
      viewSwitch.innerHTML =
        '<button class="view-switch-btn is-active" type="button" role="tab" aria-selected="true" data-pymode="roadmap">Roadmap</button><button class="view-switch-btn" type="button" role="tab" aria-selected="false" data-pymode="mindmap">Mind Map</button>';
      card.append(cardHead, viewSwitch);
    } else {
      card.append(cardHead);
    }

    const progress = document.createElement("div");
    progress.className = "progress";
    progress.id = `${id}-progress`;
    progress.setAttribute("role", "progressbar");
    progress.setAttribute("aria-label", `${label} progress`);
    progress.setAttribute("aria-valuemin", "0");
    progress.setAttribute("aria-valuemax", "100");
    progress.setAttribute("aria-valuenow", "0");
    const fill = document.createElement("div");
    fill.className = "progress-fill";
    fill.id = `${id}-fill`;
    progress.append(fill);

    const upNext = document.createElement("p");
    upNext.className = "up-next";
    upNext.id = `${id}-next`;
    upNext.textContent = "Up next: coming soon";

    const topicsList = document.createElement("div");
    topicsList.className = "topics";
    topicsList.id = `${id}-topics`;

    card.append(progress, upNext, topicsList);
    if (id === "python") {
      const mindmap = document.createElement("div");
      mindmap.className = "mindmap";
      mindmap.id = "python-mindmap";
      mindmap.hidden = true;
      card.append(mindmap);
    }

    section.append(headingWrap, card);
    main.append(section);
  });
}

buildSubjectUI();

/* ---------- Application shell (stage 1) ---------- */
const titles = {
  onboarding: "Let's get started",
  dashboard: "Dashboard",
  ...Object.fromEntries(
    roadmaps.map((roadmap) => {
      const label = roadmapLabels[roadmap.id] || roadmap.id;
      return [
        roadmap.id,
        roadmap.id === "network"
          ? "Networking Roadmap"
          : roadmap.id === "automation"
            ? "Network Automation"
            : `${label} Roadmap`,
      ];
    })
  ),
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

function activateCard(card, activeClass, action) {
  if (card.dataset.animating === "true") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    action();
    return;
  }
  card.dataset.animating = "true";
  card.classList.add(activeClass);
  setTimeout(() => {
    delete card.dataset.animating;
    card.classList.remove(activeClass);
    action();
  }, 140);
}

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
    button.addEventListener("click", () =>
      activateCard(button, "is-selecting", () => addTrackToPath(roadmap.id))
    );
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
  setPanel(false);
  syncMindMapVisibility(active);
  if (active === "dashboard" && dashboardView === "network") {
    requestAnimationFrame(runRouteTrains);
  }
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
roadmaps.forEach((roadmap) => renderRoadmap(roadmap.id));

// Wire the Roadmap / Mind Map visualisation toggle (Python only).
document.querySelectorAll(".view-switch-btn[data-pymode]").forEach((btn) => {
  btn.addEventListener("click", () => setPythonView(btn.dataset.pymode));
});
applyPythonViewUI();

document.querySelectorAll(".view-switch-btn[data-dashview]").forEach((btn) => {
  btn.addEventListener("click", () => setDashboardView(btn.dataset.dashview));
});
applyDashboardViewUI();



setView(location.hash.slice(1));
loadState();
