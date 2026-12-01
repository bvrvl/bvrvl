#!/usr/bin/env node
// Buildless publishing: node scripts/smiles.mjs add --url URL --note "For you" --publish
import { readFile, writeFile, mkdir, copyFile, stat, rename } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const feedPath = path.join(root, 'smiles/posts.json');
const kinds = ['tweet', 'media', 'gossip', 'link'];
const formats = new Map([['.jpg', 'image'], ['.jpeg', 'image'], ['.png', 'image'], ['.webp', 'image'], ['.gif', 'image'], ['.avif', 'image'], ['.mp4', 'video'], ['.webm', 'video']]);

export function canonicalURL(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Use an http(s) source URL without credentials.');
  if (['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'].includes(url.hostname)) {
    const match = url.pathname.match(/^\/([\w]+)\/status\/(\d+)\/?$/);
    if (!match) throw new Error('Use a full tweet link containing /username/status/id.');
    return `https://x.com/${match[1]}/status/${match[2]}`;
  }
  for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_') || ['fbclid', 'gclid'].includes(key)) url.searchParams.delete(key);
  url.hash = '';
  return url.href;
}

export function plainHTML(value) {
  // Only text is imported. Embedded scripts, markup and event handlers are never published.
  return value.replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, entity) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[entity.toLowerCase()];
  }).trim();
}

export function parseTweet(embed) {
  const paragraph = embed.html?.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i);
  if (!paragraph) throw new Error('X returned no readable tweet. Supply --text or a screenshot with --media and --alt.');
  const text = plainHTML(paragraph[1]);
  if (!text) throw new Error('X returned an empty tweet. Supply --text or --media.');
  const date = [...embed.html.matchAll(/<a\b[^>]*>([^<]*)<\/a>/gi)].map(match => plainHTML(match[1])).find(value => /\w+ \d{1,2}, \d{4}/.test(value));
  const source = { name: embed.author_name || '', handle: new URL(embed.author_url).pathname.replace('/', '@') };
  if (date && Number.isFinite(Date.parse(date))) source.publishedAt = new Date(date).toISOString().slice(0, 10);
  return { text, source };
}

export function validateFeed(feed) {
  if (feed.version !== 1 || !Array.isArray(feed.posts)) throw new Error('Expected a version 1 feed with a posts array.');
  const ids = new Set();
  for (const post of feed.posts) {
    if (typeof post.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,100}$/.test(post.id) || ids.has(post.id)) throw new Error(`Invalid or duplicate post id: ${post.id}`);
    ids.add(post.id);
    if (!kinds.includes(post.category)) throw new Error(`Invalid category: ${post.category}`);
    if (!Number.isFinite(Date.parse(post.addedAt))) throw new Error(`Invalid date: ${post.id}`);
    if (typeof post.text !== 'string' || typeof post.note !== 'string') throw new Error(`Text and note must be strings: ${post.id}`);
    if (!post.source || typeof post.source.name !== 'string' || typeof post.source.handle !== 'string') throw new Error(`Missing attribution: ${post.id}`);
    if (post.source.url) canonicalURL(post.source.url);
    if (post.source.publishedAt && !Number.isFinite(Date.parse(post.source.publishedAt))) throw new Error(`Invalid source date: ${post.id}`);
    if (!Array.isArray(post.media)) throw new Error(`Missing media array: ${post.id}`);
    for (const media of post.media) {
      if (!['image', 'video'].includes(media.type) || typeof media.alt !== 'string' || !media.alt.trim()) throw new Error(`Media needs a type and an accessible description: ${post.id}`);
      if (typeof media.src !== 'string' || !/^\/smiles\/media\/[a-z0-9][a-z0-9.-]+$/.test(media.src)) throw new Error(`Media must be stored in /smiles/media/: ${post.id}`);
      if (formats.get(path.extname(media.src)) !== media.type) throw new Error(`Unsupported media format: ${post.id}`);
      if (media.caption !== undefined && typeof media.caption !== 'string') throw new Error(`Invalid media caption: ${post.id}`);
    }
    if (!post.text.trim() && !post.source.url && !post.media.length) throw new Error(`Post is empty: ${post.id}`);
  }
  return feed;
}

function git(args, capture = true) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr?.trim() || `git ${args[0]} failed. Your local post is preserved.`);
  return result.stdout?.trim();
}

async function readFeed() { return validateFeed(JSON.parse(await readFile(feedPath, 'utf8'))); }

async function publish() {
  const feed = await readFeed();
  for (const post of feed.posts) for (const media of post.media) await stat(path.join(root, media.src));
  if (git(['branch', '--show-current']) !== 'main') throw new Error('Publish from main so the site deploys. Your local post is preserved.');
  if (git(['remote', 'get-url', 'origin']) !== 'https://github.com/bvrvl/bvrvl.git') throw new Error('Unexpected origin. Review the remote before publishing.');
  if (git(['diff', '--cached', '--name-only'])) throw new Error('Other changes are staged. Commit or unstage them before publishing.');
  git(['fetch', 'origin', 'main'], false);
  if (git(['rev-parse', 'HEAD']) !== git(['rev-parse', 'origin/main'])) throw new Error('Local main differs from origin/main. Reconcile it before publishing; nothing was pushed.');
  const files = ['smiles/posts.json', ...new Set(feed.posts.flatMap(post => post.media.map(media => media.src.slice(1))))];
  git(['add', '--', ...files]);
  if (!git(['diff', '--cached', '--name-only'])) { console.log('No new posts to publish.'); return; }
  git(['commit', '-m', 'smiles: update the good bits'], false);
  git(['push', 'origin', 'main'], false);
  console.log('Pushed to GitHub. Check deployment at https://bvrvl.com/smiles/');
}

export async function add(values) {
  const feed = await readFeed();
  const previous = values.replaceId ? feed.posts.find(post => post.id === values.replaceId) : undefined;
  if (values.replaceId && !previous) throw new Error('The post to update no longer exists.');
  const url = values.url ? canonicalURL(values.url) : '';
  const tweet = url.match(/^https:\/\/x\.com\/([\w]+)\/status\/(\d+)$/);
  const mediaFiles = values.media || [];
  const alts = values.alt || [];
  if (mediaFiles.length !== alts.length || alts.some(alt => !alt.trim())) throw new Error('Add one --alt description for each --media file.');
  const category = values.category || (tweet ? 'tweet' : mediaFiles.length ? 'media' : 'link');
  if (!kinds.includes(category)) throw new Error(`Choose a category: ${kinds.join(', ')}.`);
  const id = values.id || (tweet ? `tweet-${tweet[2]}` : `post-${Date.now()}-${createHash('sha256').update(url + (values.text || '')).digest('hex').slice(0, 6)}`);
  if (feed.posts.some(post => post !== previous && (post.id === id || (url && post.source.url === url)))) throw new Error('This item is already saved. Edit smiles/posts.json to update it.');
  const post = { id, category, addedAt: previous?.addedAt || new Date().toISOString(), text: values.text || '', note: values.note || '', source: { name: values.author || (tweet ? tweet[1] : 'Saurabh'), handle: values.handle || (tweet ? `@${tweet[1]}` : ''), url }, media: [] };
  if (values.submissionIssue) post.submissionIssue = values.submissionIssue;
  if (tweet && !values.text && !mediaFiles.length) {
    const endpoint = new URL('https://publish.twitter.com/oembed');
    endpoint.search = new URLSearchParams({ url, omit_script: 'true', hide_thread: 'true' }).toString();
    const response = await fetch(endpoint, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`X couldn't provide this tweet (${response.status}). Supply --text or a screenshot with --media and --alt.`);
    const imported = parseTweet(await response.json());
    post.text = imported.text;
    post.source = { ...post.source, ...imported.source };
    if (values.author) post.source.name = values.author;
    if (values.handle) post.source.handle = values.handle;
  }
  if (values['source-date']) post.source.publishedAt = values['source-date'];
  const copies = [];
  for (const [index, file] of mediaFiles.entries()) {
    const source = path.resolve(file);
    const ext = path.extname(source).toLowerCase();
    if (!formats.has(ext)) throw new Error(`Unsupported attachment: ${ext}. Use an image or MP4/WebM.`);
    const size = (await stat(source)).size;
    if (size > 25 * 1024 * 1024) throw new Error('Keep each attachment under 25 MB.');
    const bytes = await readFile(source);
    const filename = `${createHash('sha256').update(bytes).digest('hex').slice(0, 20)}${ext}`;
    const destination = path.join(root, 'smiles/media', filename);
    post.media.push({ type: formats.get(ext), src: `/smiles/media/${filename}`, alt: alts[index] });
    copies.push({ source, destination });
  }
  if (previous) feed.posts[feed.posts.indexOf(previous)] = post;
  else feed.posts.unshift(post);
  validateFeed(feed);
  for (const { source, destination } of copies) { await mkdir(path.dirname(destination), { recursive: true }); await copyFile(source, destination); }
  const temporary = `${feedPath}.tmp`;
  await writeFile(temporary, JSON.stringify(feed, null, 2) + '\n');
  await rename(temporary, feedPath);
  console.log(`Saved ${post.id}. Preview at /smiles/#${post.id}`);
  if (values.publish) await publish();
  return post;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    url: { type: 'string' }, text: { type: 'string' }, note: { type: 'string' }, category: { type: 'string' },
    author: { type: 'string' }, handle: { type: 'string' }, 'source-date': { type: 'string' }, id: { type: 'string' },
    media: { type: 'string', multiple: true }, alt: { type: 'string', multiple: true }, publish: { type: 'boolean' }
  } });
  const command = positionals[0];
  if (command === 'add') await add(values);
  else if (command === 'publish') await publish();
  else if (command === 'validate') {
    const feed = await readFeed();
    for (const post of feed.posts) for (const media of post.media) await stat(path.join(root, media.src));
    console.log(`Validated ${feed.posts.length} posts and their attachments.`);
  } else throw new Error('Usage: node scripts/smiles.mjs add --url URL [--text TEXT] [--note NOTE] [--media FILE --alt DESCRIPTION] [--category gossip] [--publish]\n       node scripts/smiles.mjs validate\n       node scripts/smiles.mjs publish');
}

if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
