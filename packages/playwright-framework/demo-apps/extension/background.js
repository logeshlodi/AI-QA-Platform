// Keeps the setting (the long-paragraph threshold) and answers the popup and content script.
const DEFAULTS = { threshold: 60 };

chrome.runtime.onInstalled.addListener(() => chrome.storage.local.set(DEFAULTS));

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.type === 'settings') {
    chrome.storage.local.get(DEFAULTS).then(reply);
    return true; // the reply comes later
  }
  return false;
});
