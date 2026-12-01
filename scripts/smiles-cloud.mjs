import { readFile, writeFile, mkdtemp, rm, appendFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { add, canonicalURL, validateFeed } from './smiles.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repository = 'bvrvl/bvrvl';
const site = 'https://bvrvl.com/smiles/';

export function parseSubmission(issue) {
  if (issue.user?.login !== 'bvrvl' || !issue.title?.startsWith('[Smiles post]')) throw new Error('Only bvrvl can publish Smiles submissions.');
  const parts = (issue.body || '').split(/^### (Link|Text|Attachments|Original author|Your note)\s*$/m);
  const fields = {};
  for (let index = 1; index < parts.length; index += 2) {
    if (fields[parts[index]] !== undefined) throw new Error('Duplicate form fields. Please use the Post to Smiles template.');
    fields[parts[index]] = parts[index + 1].trim().replace(/^_No response_$/, '');
  }
  if (!Object.keys(fields).length) throw new Error('Please use the Post to Smiles form.');
  const url = fields.Link ? canonicalURL(fields.Link) : '';
  const attachments = [];
  const mediaText = fields.Attachments || '';
  for (const match of mediaText.matchAll(/https:\/\/(?:github\.com\/user-attachments\/assets\/[a-f\d-]+|user-images\.githubusercontent\.com\/[^\s)"<>]+)/gi)) {
    const src = match[0];
    if (attachments.some(item => item.url === src)) continue;
    const before = mediaText.slice(0, match.index);
    const alt = before.match(/!\[([^\]]*)\]\($/)?.[1] || before.match(/alt="([^"]*)"[^>]*src="$/)?.[1];
    attachments.push({ url: src, alt: alt?.trim() || fields.Text?.trim() || 'Attachment shared by Saurabh' });
  }
  if (attachments.length > 4) throw new Error('Use up to four attachments per post.');
  if (mediaText && !attachments.length) throw new Error('Upload attachments using GitHub’s attachment button. External media URLs are not imported.');
  if (!url && !fields.Text && !attachments.length) throw new Error('Add a link, some text, or an attachment.');
  return { url, text: fields.Text || '', note: fields['Your note'] || '', author: fields['Original author'] || '', attachments };
}

export function allowedAttachmentURL(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return false;
  return url.hostname === 'github.com' && /^\/user-attachments\/assets\/[a-f\d-]+$/i.test(url.pathname) ||
    url.protocol === 'https:' && (url.hostname.endsWith('.githubusercontent.com') || /^github-production-user-asset[^.]*\.s3\.amazonaws\.com$/.test(url.hostname));
}

export function attachmentExtension(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return '.jpg';
  if (['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString())) return '.gif';
  if (bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return '.webp';
  if (bytes.subarray(4, 8).toString() === 'ftyp') {
    const brand = bytes.subarray(8, 12).toString();
    if (['avif', 'avis'].includes(brand)) return '.avif';
    if (['isom', 'iso2', 'mp41', 'mp42', 'M4V ', 'MSNV'].includes(brand)) return '.mp4';
  }
  if (bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]))) return '.webm';
  throw new Error('Unsupported attachment. Upload JPG, PNG, GIF, WebP, AVIF, MP4 or WebM.');
}

async function downloadAttachment(value) {
  let url = value;
  for (let redirects = 0; redirects < 6; redirects++) {
    if (!allowedAttachmentURL(url)) throw new Error('Attachment redirected outside GitHub’s storage.');
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30000) });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (!response.headers.get('location')) throw new Error('Attachment redirect is missing its destination.');
      url = new URL(response.headers.get('location'), url).href;
      continue;
    }
    if (!response.ok) throw new Error(`Attachment download failed (${response.status}).`);
    if (Number(response.headers.get('content-length')) > 25 * 1024 * 1024) throw new Error('Keep each attachment under 25 MB.');
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 25 * 1024 * 1024) throw new Error('Keep each attachment under 25 MB.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  throw new Error('Too many attachment redirects.');
}

async function github(endpoint, options = {}) {
  const response = await fetch(`https://api.github.com/repos/${repository}/${endpoint}`, {
    ...options,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${process.env.GH_TOKEN}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error(`GitHub request failed (${response.status}).`);
  return response.json();
}

function git(args) { return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim(); }

async function main() {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_REPOSITORY !== repository || process.env.GITHUB_ACTOR !== 'bvrvl' || !process.env.GH_TOKEN) throw new Error('Run this publisher through its GitHub Actions workflow as bvrvl.');
  const number = process.env.SUBMISSION_NUMBER;
  if (!/^\d+$/.test(number)) throw new Error('Invalid submission number.');
  const temporary = await mkdtemp(path.join(tmpdir(), 'smiles-upload-'));
  let published;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      // This script runs only in a disposable GitHub-hosted checkout. Start retries from current main.
      git(['fetch', 'origin', 'main']);
      git(['reset', '--hard', 'origin/main']);
      const issue = await github(`issues/${number}`);
      const values = parseSubmission(issue);
      const feed = validateFeed(JSON.parse(await readFile(path.join(root, 'smiles/posts.json'), 'utf8')));
      const existing = feed.posts.find(post => post.submissionIssue === Number(number)) || (values.url && feed.posts.find(post => post.source.url === values.url));
      if (existing?.submissionIssue && existing.submissionIssue !== Number(number)) throw new Error(`That source is already managed by issue #${existing.submissionIssue}. Edit that issue instead.`);
      const media = [];
      const alt = [];
      let totalSize = 0;
      for (const [index, item] of values.attachments.entries()) {
        const bytes = await downloadAttachment(item.url);
        totalSize += bytes.length;
        if (totalSize > 50 * 1024 * 1024) throw new Error('Keep all attachments together under 50 MB.');
        const file = path.join(temporary, `${index}${attachmentExtension(bytes)}`);
        await writeFile(file, bytes); media.push(file); alt.push(item.alt);
      }
      published = await add({ ...values, media, alt, id: existing?.id || `issue-${number}`, replaceId: existing?.id, submissionIssue: Number(number) });
      git(['add', '--', 'smiles/posts.json', ...published.media.map(item => item.src.slice(1))]);
      if (!git(['diff', '--cached', '--name-only'])) break;
      git(['commit', '-m', `smiles: publish submission #${number}`]);
      try { git(['push', 'origin', 'HEAD:main']); break; }
      catch (error) { if (attempt === 3) throw error; }
    }
    // Confirm the public post matches this submission before closing its issue.
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        const response = await fetch(`${site}posts.json?submission=${number}&check=${attempt}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
        if (response.ok) {
          const live = await response.json();
          if (live.posts?.some(post => post.id === published.id && JSON.stringify(post) === JSON.stringify(published))) {
            await github(`issues/${number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'completed' }) });
            if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `Published [this post](${site}#${published.id}) and verified it live.\n`);
            console.log(`Published and verified ${site}#${published.id}`);
            return;
          }
        }
      } catch { /* Domain propagation may lag behind the Git push. */ }
      await delay(10000);
    }
    throw new Error('Committed to GitHub, but the live post did not update within five minutes. Check Cloudflare Pages, then retry this workflow.');
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
