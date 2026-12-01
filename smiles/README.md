# Aayushmasmiles

A finite, handpicked feed at **https://bvrvl.com/smiles/**. It uses the existing site's styles, works on static hosting, and needs no build or package installation. Node 22+ is needed only for the publishing helper. No X scripts, algorithmic feed, likes or reposts are loaded.

## Send a post in this Codex chat

Send a link or attach a picture/video and say **“Add this to Smiles”**. Add a caption or your own note if you like. Codex should:

1. Use `scripts/smiles.mjs add` to import and format the item. Prefer saving readable text and local media, so Aayushma can enjoy it without visiting the original platform. Attribute quoted material to its author and preserve the source link. If the source is inaccessible, ask for its text or a screenshot; do not invent content.
2. Run `node scripts/smiles.mjs validate` and inspect the change.
3. Run `node scripts/smiles.mjs publish` to commit only the feed and its attachments and push to `main`. This is authorized when the user asks to add a post. Check the live feed contains the new ID before claiming it is live.

This is an assisted pipeline in this repository/chat, not an inbox monitored while Codex is closed. Nothing runs until you send a request.

## Commands

Import a readable tweet using X's official oEmbed endpoint (strips tracking):

```sh
node scripts/smiles.mjs add --url 'https://x.com/someone/status/123' --note 'Thought of you.'
```

Save a picture or video, with a caption and accessible description:

```sh
node scripts/smiles.mjs add --media '/absolute/path/photo.jpg' --alt 'Describe what is in the picture' --text 'The caption' --note 'Your own commentary'
```

Save gossip or another link (supply the actual readable text you want to show):

```sh
node scripts/smiles.mjs add --url 'https://example.com/story' --category gossip --author 'Publication' --text 'Your summary' --note 'Your commentary'
```

For a tweet screenshot, combine `--url`, `--media`, `--alt`, and optionally `--text`. Repeat `--media` and `--alt` for multiple attachments, in matching order. Supports JPG, PNG, WebP, GIF, AVIF, MP4 and WebM, up to 25 MB each. Keep third-party attribution in `--author` / `--handle`, and your own commentary in `--note`. All fields render as text, never HTML.

```sh
node scripts/smiles.mjs validate
node --test tests/smiles.test.mjs
node scripts/smiles.mjs publish
```

Add `--publish` to an `add` command to combine saving and publishing. If the push fails, the post stays saved locally; fix Git authentication or connectivity and push the resulting commit. Publishing refuses other staged files or a branch that differs from remote `main`. New posts sort by `addedAt`, newest first. Edit `smiles/posts.json` to correct or remove a post, then publish again. Preserve IDs so existing replies continue to match.

## Replies

Readers draft a reply on the page, choose **Continue on GitHub**, sign in, and finish with GitHub's **Create** button. This creates a public issue in `bvrvl/bvrvl`, with a title and body marker tying it to the post. **Refresh replies** retrieves replies and subsequent GitHub comments using GitHub's public API. Closed issues remain visible, so closing a thread does not erase it. Repository owners can moderate with GitHub's issue and comment controls.

No browser tokens or third-party comment app are needed. Drafts are stored in this browser when storage is available; a draft is not a submitted reply. GitHub API outages/rate limits show a link to read the replies on GitHub. Replies require Issues to stay enabled and the repository to stay public. The feed itself works even when GitHub replies are unavailable.

The page and its content are public, including replies and media; `noindex` only discourages search indexing. This is not an access restriction.

## Deployment

The page is a folder containing `index.html`, so `/smiles/` works with standard static hosting. Publication uses the site's existing Cloudflare Pages deployment from GitHub `main`; the workflow added here validates the feed and importer, rather than replacing hosting configuration. Use `bvrvl.com`: at initial publication, `www.bvrvl.com` served an older deployment. Confirm the hosting provider is still connected to this branch if a push does not appear online. The first verified live publication is recorded in the task's completion message.
