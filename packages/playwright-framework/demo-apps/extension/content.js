// On every page: counts the words, marks paragraphs longer than the threshold, and tells the popup.
void (async () => {
  const { threshold } = await chrome.runtime.sendMessage({ type: 'settings' });
  const words = (text) => (text.trim().match(/\S+/g) ?? []).length;
  const total = words(document.body.innerText);
  let long = 0;
  for (const p of document.querySelectorAll('p')) {
    if (words(p.innerText) > threshold) {
      p.dataset.aiqaLong = 'true';
      p.style.outline = '2px dashed #b45309';
      long++;
    }
  }
  document.body.dataset.aiqaWords = String(total);
  chrome.runtime.onMessage.addListener((message, _sender, reply) => {
    if (message.type === 'count') reply({ total, long, threshold });
  });
})();
