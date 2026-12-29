import { roadmaps, getTopics } from "../public/roadmaps.js";

const STATE_KEY = "progress";
const VALID_IDS = new Set(roadmaps.flatMap(getTopics).map((topic) => topic.id));

// The worker does two jobs:
// 1. Serve the website files in public/
// 2. Store the checked items in one place so phone and computer share them
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/state") {
      if (!hasAccess(request, env)) {
        return secure(Response.json({ error: "Invalid access code" }, { status: 401 }), true);
      }
      if (request.method === "GET") return secure(await getState(env), true);
      if (request.method === "PUT") return secure(await saveState(env, request), true);
      return secure(new Response("Method not allowed", { status: 405 }), true);
    }

    return secure(await env.ASSETS.fetch(request), false);
  },
};

function secure(response, noStore) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (noStore) headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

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
