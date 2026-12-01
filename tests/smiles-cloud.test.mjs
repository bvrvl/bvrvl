import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSubmission, allowedAttachmentURL, attachmentExtension } from '../scripts/smiles-cloud.mjs';

const submission = body => ({ user: { login: 'bvrvl' }, title: '[Smiles post] A new post', body });

test('phone form imports link, text, note, attribution and uploaded media', () => {
  const parsed = parseSubmission(submission('### Link\n\nhttps://twitter.com/ayu/status/123?s=20\n\n### Text\n\nSome text\n\n### Attachments\n\n![A small cat](https://github.com/user-attachments/assets/1234-abcd)\n\n### Original author\n\nayu\n\n### Your note\n\nThought of you.'));
  assert.equal(parsed.url, 'https://x.com/ayu/status/123');
  assert.equal(parsed.text, 'Some text');
  assert.equal(parsed.note, 'Thought of you.');
  assert.equal(parsed.author, 'ayu');
  assert.deepEqual(parsed.attachments, [{ url: 'https://github.com/user-attachments/assets/1234-abcd', alt: 'A small cat' }]);
});

test('minimal tweet submissions handle blank optional fields', () => {
  const parsed = parseSubmission(submission('### Link\n\nhttps://x.com/ayu/status/123\n\n### Text\n\n_No response_\n\n### Attachments\n\n_No response_\n\n### Original author\n\n_No response_\n\n### Your note\n\n_No response_'));
  assert.equal(parsed.text, '');
  assert.equal(parsed.attachments.length, 0);
});

test('outsiders, reply issues, empty submissions, unsafe links and external attachments cannot publish', () => {
  const issue = submission('### Text\n\nhello');
  assert.throws(() => parseSubmission({ ...issue, user: { login: 'other-person' } }));
  assert.throws(() => parseSubmission({ ...issue, title: '[smiles:issue-1] A note back' }));
  assert.throws(() => parseSubmission(submission('### Text\n\n_No response_')));
  assert.throws(() => parseSubmission(submission('### Link\n\njavascript:alert(1)')));
  assert.throws(() => parseSubmission(submission('### Attachments\n\n![cat](http://localhost/private.png)')));
  assert.throws(() => parseSubmission(submission('### Text\n\nhello\n\n### Text\n\ngoodbye')));
});

test('attachment redirects cannot access private networks or forward credentials', () => {
  for (const url of ['https://localhost/file', 'https://127.0.0.1/file', 'http://github.com/user-attachments/assets/1234', 'https://evilgithubusercontent.com/file', 'https://user:secret@user-images.githubusercontent.com/file', 'https://github.com/other/path', 'https://user-images.githubusercontent.com:8888/file']) assert.equal(allowedAttachmentURL(url), false, url);
  assert.equal(allowedAttachmentURL('https://github.com/user-attachments/assets/1234-abcd'), true);
  assert.equal(allowedAttachmentURL('https://user-images.githubusercontent.com/123/picture.png'), true);
  assert.equal(allowedAttachmentURL('https://github-production-user-asset-6210df.s3.amazonaws.com/123/file?signature=abc'), true);
});

test('attachment formats are detected from bytes rather than trusting filenames', () => {
  assert.equal(attachmentExtension(Buffer.from([137,80,78,71,13,10,26,10])), '.png');
  assert.equal(attachmentExtension(Buffer.from('GIF89a')), '.gif');
  assert.equal(attachmentExtension(Buffer.from('0000ftypisom')), '.mp4');
  assert.throws(() => attachmentExtension(Buffer.from('<script>not an image</script>')));
  assert.throws(() => attachmentExtension(Buffer.from('0000ftypheic')));
});
