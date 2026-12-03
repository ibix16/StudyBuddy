// Keep in sync with DEFAULT_API in background.js.
const DEFAULT_API = "https://study-buddy-theta-rose.vercel.app";

const input = document.getElementById("api");
input.placeholder = DEFAULT_API;
chrome.storage.sync.get({ apiBase: DEFAULT_API }).then(({ apiBase }) => (input.value = apiBase || DEFAULT_API));
input.addEventListener("change", async () => {
  const value = input.value.trim();
  if (value) await chrome.storage.sync.set({ apiBase: value });
  else {
    // Cleared: go back to the deployed app.
    await chrome.storage.sync.remove("apiBase");
    input.value = DEFAULT_API;
  }
  const saved = document.getElementById("saved");
  saved.style.visibility = "visible";
  setTimeout(() => (saved.style.visibility = "hidden"), 1200);
});
