// A task board that keeps its state in the page. Adding and deleting take 120 ms, like a call to a server.
const LATENCY = 120;
const list = document.querySelector('#tasks');
const summary = document.querySelector('#summary');
let filter = 'all';
let nextId = 1;

function render() {
  const items = [...list.children];
  for (const li of items) {
    const done = li.classList.contains('done');
    li.hidden = (filter === 'open' && done) || (filter === 'done' && !done);
  }
  const done = items.filter((li) => li.classList.contains('done')).length;
  summary.textContent = `${items.length - done} open, ${done} done`;
}

function addTask(title, owner) {
  const li = document.createElement('li');
  li.dataset.id = String(nextId++);
  li.innerHTML = `<input type="checkbox" aria-label="Done: ${title}"><span class="title"></span><span class="owner"></span><button type="button" aria-label="Delete ${title}">Delete</button>`;
  li.querySelector('.title').textContent = title;
  li.querySelector('.owner').textContent = owner;
  li.querySelector('input').addEventListener('change', (e) => {
    li.classList.toggle('done', e.target.checked);
    render();
  });
  li.querySelector('button').addEventListener('click', () => {
    li.classList.add('adding');
    setTimeout(() => { li.remove(); render(); }, LATENCY);
  });
  list.append(li);
  render();
}

document.querySelector('#new-task').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const title = form.title.value;
  const owner = form.owner.value;
  form.title.value = '';
  setTimeout(() => addTask(title, owner), LATENCY);
});

for (const button of document.querySelectorAll('[data-filter]')) {
  button.addEventListener('click', () => {
    filter = button.dataset.filter;
    for (const b of document.querySelectorAll('[data-filter]')) b.setAttribute('aria-pressed', String(b === button));
    render();
  });
}

for (const [title, owner] of [
  ['Write release notes', 'Ada'], ['Review pull request', 'Grace'], ['Fix login redirect', 'Linus'], ['Update dependencies', 'Margaret'],
  ['Plan sprint', 'Ada'], ['Triage bug reports', 'Grace'], ['Rotate API keys', 'Linus'], ['Archive old projects', 'Margaret'],
]) addTask(title, owner);
