const STATE_KEY = "progress";
const VALID_IDS = new Set([
  "py-install", "py-hello", "py-input", "py-if", "py-loop", "py-list", "py-dict",
  "py-func", "py-import", "py-file", "py-error", "py-pip", "py-project",
  "net-ip", "net-dns", "net-ports", "net-http", "net-https", "net-passwords",
  "net-2fa", "net-updates", "net-phishing", "net-wifi", "net-perms",
  "auto-ip", "auto-requests", "auto-socket", "auto-scan", "auto-ssh", "auto-monitor",
]);

// The worker does two jobs:
// 1. Serve the website files in public/
// 2. Store the checked items in one place so phone and computer share them
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/state") {
      if (!hasAccess(request, env)) {
        return Response.json({ error: "Invalid access code" }, { status: 401 });
      }
      if (request.method === "GET") return getState(env);
      if (request.method === "PUT") return saveState(env, request);
      return new Response("Method not allowed", { status: 405 });
    }

    return env.ASSETS.fetch(request);
  },
};

function hasAccess(request, env) {
  return request.headers.get("X-Access-Code") === env.ACCESS_CODE;
}

async function getState(env) {
  const state = await env.PROGRESS.get(STATE_KEY, "json");
  return Response.json(state ?? { checked: {} });
}

async function saveState(env, request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const checked = body?.checked;
  if (!checked || typeof checked !== "object" || Array.isArray(checked)) {
    return Response.json({ error: "Invalid state" }, { status: 400 });
  }

  const clean = {};
  for (const [id, value] of Object.entries(checked)) {
    if (!VALID_IDS.has(id) || value !== true) {
      return Response.json({ error: "Invalid topic state" }, { status: 400 });
    }
    clean[id] = true;
  }

  const state = { checked: clean };
  await env.PROGRESS.put(STATE_KEY, JSON.stringify(state));
  return Response.json({ ok: true });
}
