// The demo Electron app's window script: lists, adds and clears notes through the preload bridge,
// so the desktop specs have a real app to drive.
const list = document.getElementById('notes');
const error = document.getElementById('error');

async function render() {
  list.replaceChildren(
    ...(await window.notes.list()).map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }),
  );
}

document.getElementById('add').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = document.getElementById('note');
  const result = await window.notes.add(input.value);
  error.textContent = result.ok ? '' : result.error;
  if (result.ok) input.value = '';
  await render();
});

window.notes.onCleared(render);
window.notes
  .info()
  .then((i) => {
    document.getElementById('about').textContent = `${i.name} ${i.version}, Electron ${i.electron}`;
  })
  .catch((error) => {
    document.getElementById('error').textContent = `Could not read the app details: ${error.message}`;
  });
void render();
