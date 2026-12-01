const repository = 'bvrvl/bvrvl';
const api = `https://api.github.com/repos/${repository}`;
const categories = { tweet: 'tweet', media: 'picture / video', gossip: 'gossip', link: 'elsewhere' };
const feed = document.querySelector('#feed');
let posts = [];
let activeFilter = 'all';
let issueCache;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function webURL(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function storageGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function storageSet(key, value) { try { localStorage.setItem(key, value); } catch { /* Storage is optional. */ } }

const themeButton = document.querySelector('#theme-toggle-button');
function applyTheme(theme) {
  document.body.classList.toggle('dark-mode', theme === 'dark');
  themeButton.textContent = theme === 'dark' ? 'Light theme' : 'Dark theme';
}
applyTheme(storageGet('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
themeButton.addEventListener('click', () => {
  const theme = document.body.classList.contains('dark-mode') ? 'light' : 'dark';
  applyTheme(theme);
  storageSet('theme', theme);
});

function externalLink(text, href, className) {
  const a = element('a', className, text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function dateLabel(value) {
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(value));
}

async function getJSON(url) {
  const response = await fetch(url, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Request failed (${response.status}).`);
  return response.json();
}

async function getPages(path) {
  const results = [];
  for (let page = 1; ; page++) {
    const batch = await getJSON(`${api}/${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    if (!Array.isArray(batch)) throw new Error('Unexpected reply response.');
    results.push(...batch);
    if (batch.length < 100) return results;
  }
}

function replyItem(author, text, url, createdAt) {
  const item = element('article', 'reply-item');
  item.append(element('span', 'reply-author', `@${author}`), element('p', 'reply-body', text));
  item.append(externalLink(dateLabel(createdAt), url, 'reply-date'));
  return item;
}

function makeReplies(post) {
  const section = element('section', 'replies');
  section.id = `replies-${post.id}`;
  section.hidden = true;
  section.setAttribute('aria-label', 'Replies');
  const heading = element('h3', 'reply-heading', 'A note back');
  const help = element('p', 'reply-help', 'Anything to add? Finish posting on GitHub with your account. Replies are public and appear here after you refresh.');
  const list = element('div', 'reply-list');
  const status = element('p', 'reply-status');
  status.setAttribute('role', 'status');
  const form = element('form', 'reply-form');
  form.action = `https://github.com/${repository}/issues/new`;
  form.method = 'get';
  form.target = '_blank';
  form.rel = 'noopener noreferrer';
  const label = element('label', '', 'Your reply');
  const textarea = element('textarea');
  textarea.id = `draft-${post.id}`;
  textarea.required = true;
  textarea.maxLength = 2000;
  textarea.placeholder = 'Your thoughts, if you feel like it…';
  label.htmlFor = textarea.id;
  textarea.value = storageGet(textarea.id) || '';
  textarea.addEventListener('input', () => storageSet(textarea.id, textarea.value));
  const title = element('input');
  title.type = 'hidden';
  title.name = 'title';
  title.value = `[smiles:${post.id}] A note back`;
  const body = element('input');
  body.type = 'hidden';
  body.name = 'body';
  const controls = element('div', 'reply-controls');
  const submit = element('button', 'reply-submit', 'Continue on GitHub');
  submit.type = 'submit';
  const refresh = element('button', 'reply-refresh', 'Refresh replies');
  refresh.type = 'button';
  controls.append(submit, refresh);
  form.append(label, textarea, title, body, controls);
  form.addEventListener('submit', (event) => {
    if (!textarea.value.trim()) { event.preventDefault(); textarea.focus(); return; }
    body.value = `<!-- smiles-reply:${post.id} -->\n\n${textarea.value.trim()}\n\n<!-- /smiles-reply -->\n\n[Back to this post](https://www.bvrvl.com/smiles/#${post.id})`;
    const query = new URLSearchParams({ title: title.value, body: body.value });
    if (form.action.length + query.toString().length > 7500) {
      event.preventDefault();
      status.textContent = 'This reply is a little long to send to GitHub. Please shorten it before continuing.';
      return;
    }
    status.textContent = 'Finish with “Create” on GitHub, then return here and refresh replies. Your draft stays here until you clear it.';
  });
  async function loadReplies(force = false) {
    status.textContent = 'Checking for notes…';
    refresh.disabled = true;
    try {
      if (force || !issueCache) issueCache = getPages('issues?state=all&sort=created&direction=desc').catch(error => { issueCache = null; throw error; });
      const issues = (await issueCache).filter(issue => !issue.pull_request && issue.title.startsWith(`[smiles:${post.id}]`) && issue.body?.startsWith(`<!-- smiles-reply:${post.id} -->`));
      const threads = await Promise.all(issues.map(async issue => ({ issue, comments: issue.comments ? await getPages(`issues/${issue.number}/comments`) : [] })));
      list.replaceChildren();
      for (const { issue, comments } of threads.reverse()) {
        const text = issue.body.split(`<!-- smiles-reply:${post.id} -->`)[1].split('<!-- /smiles-reply -->')[0].trim();
        list.append(replyItem(issue.user?.login || 'reader', text, issue.html_url, issue.created_at));
        for (const comment of comments) list.append(replyItem(comment.user?.login || 'reader', comment.body || '', comment.html_url, comment.created_at));
      }
      status.textContent = issues.length ? 'All notes are up to date.' : 'No notes yet. No obligation, either.';
    } catch {
      status.replaceChildren(document.createTextNode('Couldn’t load replies just now. '), externalLink('Read them on GitHub', `https://github.com/${repository}/issues?q=${encodeURIComponent(`in:title [smiles:${post.id}]`)}`));
    } finally { refresh.disabled = false; }
  }
  refresh.addEventListener('click', () => loadReplies(true));
  section.append(heading, help, list, form, status);
  return { section, loadReplies };
}

function renderPost(post) {
  const article = element('article', 'feed-post');
  article.id = post.id;
  const top = element('div', 'post-top');
  const source = post.source || {};
  const name = source.name || 'Saurabh';
  const avatar = element('span', 'avatar', name[0].toLowerCase() + '.');
  avatar.setAttribute('aria-hidden', 'true');
  const byline = element('div', 'post-byline');
  byline.append(element('strong', '', name), element('span', '', source.handle || 'handpicked for you'));
  top.append(avatar, byline, element('span', 'post-category', categories[post.category]));
  const content = element('div', 'post-content-body');
  if (post.text) content.append(element('p', 'post-text', post.text));
  for (const media of post.media || []) {
    if (!media.src.startsWith('/smiles/media/') && !webURL(media.src)) continue;
    const figure = element('figure', 'post-media');
    const asset = element(media.type === 'video' ? 'video' : 'img');
    asset.src = media.src;
    if (media.type === 'video') {
      asset.controls = true;
      asset.preload = 'metadata';
      asset.setAttribute('playsinline', '');
      asset.setAttribute('aria-label', media.alt);
    } else { asset.alt = media.alt; asset.loading = 'lazy'; asset.decoding = 'async'; }
    asset.addEventListener('error', () => {
      const fallback = element('p', 'reply-help', 'This attachment couldn’t load.');
      if (webURL(source.url)) fallback.append(' ', externalLink('View the original', source.url));
      asset.replaceWith(fallback);
    }, { once: true });
    figure.append(asset);
    if (media.caption) figure.append(element('figcaption', '', media.caption));
    content.append(figure);
  }
  if (!post.text && !(post.media || []).length && webURL(source.url)) {
    const preview = externalLink('', source.url, 'saved-source');
    preview.append(element('span', '', new URL(source.url).hostname), element('strong', '', 'A little something saved for you'));
    content.append(preview);
  }
  if (post.note) {
    const note = element('p', 'post-note');
    note.append(element('span', 'note-label', 'Saurabh’s note'), document.createTextNode(post.note));
    content.append(note);
  }
  const metadata = element('div', 'post-meta-row');
  const time = element('time', '', source.publishedAt ? dateLabel(source.publishedAt) : `Saved ${dateLabel(post.addedAt)}`);
  time.dateTime = source.publishedAt || post.addedAt;
  metadata.append(time);
  if (webURL(source.url)) metadata.append(document.createTextNode('·'), externalLink(post.category === 'tweet' ? 'Original on X' : 'Original source', source.url));
  content.append(metadata);
  const { section, loadReplies } = makeReplies(post);
  const actions = element('div', 'post-actions');
  const toggle = element('button', 'reply-toggle');
  toggle.type = 'button';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M20 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-4.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 4H13a8 8 0 0 1 7 7v.5Z');
  path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.5');
  svg.append(path);
  const toggleText = element('span', '', 'Reply');
  toggle.append(svg, toggleText);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', section.id);
  toggle.addEventListener('click', () => {
    section.hidden = !section.hidden;
    toggle.setAttribute('aria-expanded', String(!section.hidden));
    toggleText.textContent = section.hidden ? 'Reply' : 'Close replies';
    if (!section.hidden) loadReplies();
  });
  const permalink = element('a', 'post-permalink', 'Permalink');
  permalink.href = `#${post.id}`;
  actions.append(toggle, permalink);
  content.append(actions, section);
  article.append(top, content);
  return article;
}

function renderFeed() {
  const visible = posts.filter(post => activeFilter === 'all' || post.category === activeFilter);
  feed.replaceChildren(...visible.map(renderPost));
  if (!visible.length) feed.append(element('p', 'feed-message', posts.length ? 'Nothing in this little pile yet. Check Everything for the latest.' : 'The first good bit is on its way.'));
  feed.setAttribute('aria-busy', 'false');
  document.querySelector('#post-count').textContent = `${visible.length} ${visible.length === 1 ? 'good bit' : 'good bits'}`;
  for (const button of document.querySelectorAll('[data-filter]')) button.setAttribute('aria-pressed', String(button.dataset.filter === activeFilter));
}

document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => { activeFilter = button.dataset.filter; renderFeed(); }));

async function loadFeed() {
  feed.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/smiles/posts.json', { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Feed unavailable');
    const data = await response.json();
    if (data.version !== 1 || !Array.isArray(data.posts)) throw new Error('Invalid feed');
    posts = data.posts.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    renderFeed();
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target?.classList.contains('feed-post')) target.scrollIntoView();
  } catch {
    const message = element('p', 'feed-message', 'The collection couldn’t load. ');
    const retry = element('button', '', 'Try again');
    retry.type = 'button'; retry.addEventListener('click', loadFeed);
    message.append(retry); feed.replaceChildren(message); feed.setAttribute('aria-busy', 'false');
  }
}
loadFeed();
