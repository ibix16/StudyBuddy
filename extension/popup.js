// keep in sync with DEFAULT_API in background.js
const DEFAULT_API = "https://study-buddy-theta-rose.vercel.app";

const input = document.getElementById("api");
const note = document.getElementById("note");
input.placeholder = DEFAULT_API;
chrome.storage.sync.get({ apiBase: DEFAULT_API }).then(({ apiBase }) => (input.value = apiBase || DEFAULT_API));

function say(text, ok) {
  note.textContent = text;
  note.className = ok ? "ok" : "bad";
}

document.getElementById("save").addEventListener("click", async () => {
  const value = input.value.trim();
  if (!value) {
    // cleared: go back to the deployed app
    await chrome.storage.sync.remove("apiBase");
    input.value = DEFAULT_API;
    return say("Reset to the default app.", true);
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    return say("That isn't a valid URL.", false);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return say("Use an http:// or https:// URL.", false);

  // the deployed app and localhost:3000 are already allowed in the manifest. any other url needs
  // the user's ok, and request() has to run straight from this click. it resolves true
  // right away if the permission was already granted
  const granted = await chrome.permissions.request({ origins: [`${url.origin}/*`] });
  if (!granted) return say("Permission denied, the importer can't reach that URL.", false);

  await chrome.storage.sync.set({ apiBase: url.origin });
  input.value = url.origin;
  say("Saved", true);
});
