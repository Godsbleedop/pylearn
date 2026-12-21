// Stage 3 renders interactive roadmap nodes. State is local until API sync is added.
// Task 2: GET /api/state on load, ask for the passcode once, keep it in localStorage
// Task 5: PUT /api/state after each change, show a retry message if it fails

import { roadmaps } from "./roadmaps.js";

const roadmapLabels = { python: "Python", network: "Networking", automation: "Automation" };
const allTopics = roadmaps.flatMap((roadmap) =>
  roadmap.stages.flatMap((stage) =>
    stage.topics.map((topic) => ({ ...topic, roadmap: roadmap.id, stage: stage.name }))
  )
);

// TODO (tasks 2 and 5): replace this with state loaded from /api/state.
const checked = {};

const notice = document.getElementById("notice");

// Registered now so install works; caching is added in ROADMAP task 7.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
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
  roadmaps.forEach((roadmap) => updateRoadmap(roadmap.id));
  renderDashboard();
  clearNotice();
}

/* ---------- Dashboard (stage 2) ---------- */
function renderDashboard() {
  const done = allTopics.filter((topic) => checked[topic.id]);
  const next = allTopics.find((topic) => !checked[topic.id]);
  const percent = allTopics.length ? Math.round((done.length / allTopics.length) * 100) : 0;

  document.getElementById("overall-count").textContent = `${done.length} of ${allTopics.length} done`;
  document.getElementById("overall-fill").style.width = `${percent}%`;
  document
    .getElementById("overall-progress")
    .setAttribute("aria-valuenow", String(percent));

  const stageLabel = document.getElementById("current-stage");
  const stageMeta = document.getElementById("current-stage-meta");
  if (next) {
    stageLabel.textContent = `${roadmapLabels[next.roadmap]} · ${next.stage}`;
    const stageSize = allTopics.filter(
      (topic) => topic.roadmap === next.roadmap && topic.stage === next.stage
    ).length;
    stageMeta.textContent = `${stageSize} topics in this stage`;
  } else {
    stageLabel.textContent = "All done";
    stageMeta.textContent = "Both roadmaps complete";
  }

  document.getElementById("next-topic").textContent = next ? next.label : "All done";
  document.getElementById("next-topic-meta").textContent = next
    ? roadmapLabels[next.roadmap]
    : "Nothing left to check";

  const continueButton = document.getElementById("continue-btn");
  continueButton.dataset.target = next ? next.roadmap : "dashboard";
  continueButton.disabled = !next;

  document.getElementById("recent-list").textContent = done.length
    ? done
        .slice(-3)
        .reverse()
        .map((topic) => `${roadmapLabels[topic.roadmap]} · ${topic.label}`)
        .join("  ·  ")
    : "Nothing completed yet.";
}

document.getElementById("continue-btn").addEventListener("click", (event) => {
  location.hash = event.currentTarget.dataset.target;
});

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
  renderDashboard();
  refreshPanelStatus();
  saveState();
}

function showTopicDetails(topic) {
  selectedTopicId = topic.id;
  topicNodes.forEach((node, id) => node.classList.toggle("is-selected", id === topic.id));
  document.getElementById("panel-title").textContent = topic.label;
  document.getElementById("panel-meta").textContent =
    `${roadmapLabels[topic.roadmap]} · ${topic.stage}`;
  refreshPanelStatus();
  setPanel(true);
}

function renderRoadmap(id) {
  const roadmap = roadmaps.find((item) => item.id === id);
  const list = document.getElementById(`${id}-topics`);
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

      const node = document.createElement("button");
      node.type = "button";
      node.className = "topic-node";
      node.dataset.topicId = topic.id;
      node.dataset.roadmap = id;
      node.setAttribute("aria-pressed", String(Boolean(checked[topic.id])));

      const mark = document.createElement("span");
      mark.className = "node-mark";
      mark.setAttribute("aria-hidden", "true");
      mark.innerHTML =
        '<svg class="node-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg>';

      const label = document.createElement("span");
      label.className = "topic-label";
      label.textContent = topic.label;

      node.append(mark, label);
      node.addEventListener("click", () => {
        toggleTopic(topic.id);
        showTopicDetails(topic);
      });

      item.append(node);
      inner.append(item);
      topicNodes.set(topic.id, node);
    });

    group.append(heading, inner);
    list.append(group);
  });

  updateRoadmap(id);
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
  themeMeta.setAttribute("content", next === "light" ? "#f7f8fa" : "#08090b");
  try {
    localStorage.setItem("pylearn.theme", next);
  } catch {}
}

applyTheme(document.documentElement.dataset.theme || "dark");
themeToggle.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
});

/* ---------- Application shell (stage 1) ---------- */
const titles = {
  dashboard: "Dashboard",
  python: "Python Roadmap",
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
renderRoadmap("network");
renderRoadmap("automation");
setView(location.hash.slice(1));
loadState();
