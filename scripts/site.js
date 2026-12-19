'use strict';

const theme = document.querySelector('#theme');
const root = document.documentElement;
const systemTheme = matchMedia('(prefers-color-scheme: dark)');

function setTheme(value) {
  root.dataset.theme = value;
  theme.setAttribute('aria-pressed', value === 'dark');
}
setTheme(root.dataset.theme || (systemTheme.matches ? 'dark' : 'light'));
theme.hidden = false;
theme.addEventListener('click', () => {
  setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
  try { localStorage.setItem('theme', root.dataset.theme); } catch {}
});

document.querySelector('#current-year').textContent = new Date().getFullYear();
for (const link of document.querySelectorAll('[data-contact]')) {
  const email = 'saurabh' + '@' + 'bvrvl.com';
  link.href = 'mailto:' + email;
  link.textContent = email;
}

function showClocks() {
  const clocks = Array.from(document.querySelectorAll('[data-zone]'), node => ({
    node,
    format: new Intl.DateTimeFormat('en-GB', {
      timeZone: node.dataset.zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    })
  }));
  function update() {
    const now = new Date();
    for (const { node, format } of clocks) {
      const time = format.format(now);
      const [hour, minute] = time.split(':').map(Number);
      node.querySelector('time').textContent = time;
      node.style.setProperty('--hour', (hour * 30 + minute / 2) + 'deg');
      node.style.setProperty('--minute', (minute * 6) + 'deg');
    }
    setTimeout(update, 60000 - Date.now() % 60000);
  }
  update();
  document.querySelector('.clocks').hidden = false;
}

function browseWriting() {
  const filters = document.querySelector('.filters');
  const buttons = filters.querySelectorAll('button');
  const random = document.querySelector('#random');
  const find = document.querySelector('#find');
  const query = document.querySelector('#query');
  const status = document.querySelector('.status');
  const entries = Array.from(document.querySelectorAll('.entries li'));
  let visible = entries;
  let category = 'All';
  filters.hidden = random.hidden = find.hidden = false;

  function filter() {
    const term = query.value.trim().toLowerCase();
    visible = entries.filter(entry => {
      const genre = entry.querySelector('.genre').textContent;
      const match = category === 'All' || category === genre;
      entry.hidden = !match || !entry.textContent.toLowerCase().includes(term);
      return !entry.hidden;
    });
    random.disabled = !visible.length;
    status.textContent = visible.length ? '' : 'No matches. Try another title, year or category.';
  }
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const option of buttons) option.setAttribute('aria-pressed', option === button);
      category = button.textContent === 'Essays' ? 'Essay' : button.textContent;
      filter();
    });
  }
  function toggleSearch() {
    query.hidden = !query.hidden;
    find.setAttribute('aria-expanded', !query.hidden);
    if (query.hidden) {
      query.value = '';
      filter();
      find.focus();
    } else query.focus();
  }
  find.addEventListener('click', toggleSearch);
  query.addEventListener('input', filter);
  query.addEventListener('keydown', event => {
    if (event.key === 'Escape') toggleSearch();
    if (event.key === 'Enter' && visible.length === 1) visible[0].querySelector('a').click();
  });
  random.addEventListener('click', () => {
    visible[Math.floor(Math.random() * visible.length)].querySelector('a').click();
  });
  window.addEventListener('pageshow', filter);
}
if (document.querySelector('#writing')) {
  browseWriting();
  showClocks();
}
