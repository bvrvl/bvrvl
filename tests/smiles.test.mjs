import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalURL, parseTweet, validateFeed } from '../scripts/smiles.mjs';
import { mkdtemp, mkdir, copyFile, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

test('tweet links lose tracking parameters and use the canonical host', () => {
  assert.equal(canonicalURL('https://twitter.com/ayu/status/123?a=tracking&s=20'), 'https://x.com/ayu/status/123');
  assert.throws(() => canonicalURL('javascript:alert(1)'));
  assert.throws(() => canonicalURL('https://user:password@example.com'));
});

test('oEmbed imports readable text and attribution without executable markup', () => {
  const imported = parseTweet({ author_name: 'ayu. 🩷', author_url: 'https://x.com/ayushasmiles', html: '<blockquote><p>hello &amp; goodbye<br>second line &lt;3</p>— ayu <a href="https://x.com/ayu/status/123">November 24, 2026</a></blockquote>' });
  assert.equal(imported.text, 'hello & goodbye\nsecond line <3');
  assert.equal(imported.source.handle, '@ayushasmiles');
  assert.equal(imported.source.publishedAt, '2026-11-24');
  assert.throws(() => parseTweet({ html: '<script>broken embed</script>' }));
});

test('bad feed data cannot publish unsafe links, duplicate IDs, or unlabelled media', () => {
  const post = { id: 'test-post', category: 'tweet', addedAt: '2026-12-01', text: 'hello', note: '', source: { name: 'ayu', handle: '@ayu', url: 'https://x.com/ayu/status/123' }, media: [] };
  assert.equal(validateFeed({ version: 1, posts: [post] }).posts.length, 1);
  assert.throws(() => validateFeed({ version: 1, posts: [post, post] }));
  assert.throws(() => validateFeed({ version: 1, posts: [{ ...post, source: { ...post.source, url: 'javascript:alert(1)' } }] }));
  assert.throws(() => validateFeed({ version: 1, posts: [{ ...post, media: [{ type: 'image', src: '/smiles/media/test.png', alt: '' }] }] }));
  assert.throws(() => validateFeed({ version: 1, posts: [{ ...post, media: [{ type: 'image', src: '/smiles/media/../posts.json', alt: 'test' }] }] }));
});

test('CLI saves local attachments, rejects duplicates, and preserves the feed on invalid input', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'smiles-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(path.join(directory, 'scripts'));
  await mkdir(path.join(directory, 'smiles'));
  const script = path.join(directory, 'scripts/smiles.mjs');
  await copyFile(new URL('../scripts/smiles.mjs', import.meta.url), script);
  const feed = path.join(directory, 'smiles/posts.json');
  await writeFile(feed, JSON.stringify({ version: 1, posts: [] }));
  const image = path.join(directory, 'picture.png');
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJ1sAAAAASUVORK5CYII=', 'base64');
  await writeFile(image, bytes);
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: directory });
  assert.equal(run('add', '--url', 'https://example.com/story?utm_source=test', '--text', 'A saved story', '--media', image, '--alt', 'A tiny test picture').status, 0);
  const saved = await readFile(feed, 'utf8');
  const post = JSON.parse(saved).posts[0];
  assert.equal(post.source.url, 'https://example.com/story');
  assert.equal(post.category, 'media');
  assert.deepEqual(await readFile(path.join(directory, post.media[0].src)), bytes);
  assert.equal(run('validate').status, 0);
  assert.equal(run('add', '--url', 'https://example.com/story', '--text', 'Duplicate').status, 1);
  assert.equal(await readFile(feed, 'utf8'), saved);
  assert.equal(run('add', '--media', image).status, 1);
  assert.equal(await readFile(feed, 'utf8'), saved);
  assert.equal(run('add', '--url', 'javascript:alert(1)', '--text', 'Unsafe').status, 1);
  assert.equal(await readFile(feed, 'utf8'), saved);
  const importer = await import(pathToFileURL(script).href);
  const update = { id: post.id, replaceId: post.id, url: post.source.url, text: 'Updated from the phone', submissionIssue: 42, media: [image], alt: ['A tiny test picture'] };
  await importer.add(update);
  const updated = JSON.parse(await readFile(feed, 'utf8'));
  assert.equal(updated.posts.length, 1);
  assert.equal(updated.posts[0].id, post.id);
  assert.equal(updated.posts[0].addedAt, post.addedAt);
  assert.equal(updated.posts[0].submissionIssue, 42);
  assert.equal(updated.posts[0].text, 'Updated from the phone');
  await importer.add(update);
  assert.deepEqual(JSON.parse(await readFile(feed, 'utf8')), updated);
});
