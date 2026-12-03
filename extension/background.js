// sends import requests from the content script to the app's API. Running the
// request here (with host_permissions) avoids CORS from the catalog page origin.

// sends program page to POST /api/import/program
//  fetches any missing course pages one every 3 seconds and sends them to POST /api/import/course.

// the deployed app. the popup can point the extension somewhere else (like http://localhost:3000
// while developing), Chrome asks the user for permission when they save a new url there
const DEFAULT_API = "https://study-buddy-theta-rose.vercel.app";

async function apiBase() {
  const { apiBase } = await chrome.storage.sync.get({ apiBase: DEFAULT_API });
  return (apiBase || DEFAULT_API).replace(/\/+$/, "");
}

async function post(path, payload) {
  const base = await apiBase();
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(`Can't reach the app at ${base}. Is it running, and is the URL saved in the extension popup?`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error || `HTTP ${res.status}`);
    err.status = res.status;
    // 429 = rate limited: the app says how many seconds to wait before trying again.
    if (res.status === 429) err.retryAfter = Number(res.headers.get("Retry-After")) || Number(body.retryAfter) || 60;
    throw err;
  }
  return body;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const path = { importProgram: "/api/import/program", importCourse: "/api/import/course" }[msg.type];
  if (!path) return false;
  post(path, msg.payload)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((e) => sendResponse({ ok: false, error: String(e.message || e), status: e.status, retryAfter: e.retryAfter }));
  return true; // async response
});
