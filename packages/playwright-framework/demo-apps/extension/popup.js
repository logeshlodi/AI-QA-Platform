// The popup: asks the content script of the active tab for its count, and edits the threshold.
const result = document.getElementById('result');
const threshold = document.getElementById('threshold');

chrome.storage.local.get({ threshold: 60 }).then((s) => (threshold.value = String(s.threshold)));

document.getElementById('save').addEventListener('click', async () => {
  const value = Number(threshold.value);
  if (!Number.isInteger(value) || value < 10 || value > 500) {
    result.textContent = 'The threshold must be a whole number from 10 to 500.';
    return;
  }
  await chrome.storage.local.set({ threshold: value });
  result.textContent = `Saved: paragraphs over ${value} words are marked on the next page load.`;
});

// Opened from the toolbar it counts the active tab. Opened as a page (popup.html?tab=<id>, as the
// specs do), it counts that tab instead, since the active tab would be the popup itself.
const forced = Number(new URLSearchParams(location.search).get('tab'));
const target = forced
  ? Promise.resolve([{ id: forced }])
  : chrome.tabs.query({ active: true, currentWindow: true });

target.then(async ([tab]) => {
  try {
    const { total, long } = await chrome.tabs.sendMessage(tab.id, { type: 'count' });
    result.textContent = `${total} words, ${long} long paragraph${long === 1 ? '' : 's'}`;
  } catch {
    result.textContent = 'This page cannot be counted.';
  }
});
