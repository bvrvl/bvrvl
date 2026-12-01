# Working in this repository

This is Saurabh's static personal website. Preserve its buildless structure and the shared paper, serif and blue-accent aesthetic in `css/style.css`. Do not introduce a framework or replace the existing hosting setup for a small change.

## Adding to Smiles

Phone publishing is available through `.github/ISSUE_TEMPLATE/smiles-post.yml` and `.github/workflows/smiles-publish.yml`. See `smiles/README.md`. It runs on GitHub-hosted runners independently of the Mac. Preserve the owner-only checks; reader reply issues must never become posts. The cloud publisher must only run in a disposable GitHub Actions checkout.

When the user sends a link, image, video or text and asks to add it to Smiles / Aayushmasmiles, carry the request through to publication. See `smiles/README.md` for the format and commands.

- Import with `node scripts/smiles.mjs add`. Keep original source attribution separate from Saurabh's `--note`. Save readable text and supplied attachments locally so the reader does not need to return to social media. Do not invent unavailable source content.
- Validate with `node scripts/smiles.mjs validate` and inspect the diff. Run importer tests when changing the importer, and browser checks when changing the UI.
- Publish with `node scripts/smiles.mjs publish`. This stages only feed data and its referenced media, commits and pushes to `main`. The user's request to add a post authorizes this normal publication flow. Preserve unrelated work. Resolve divergence before pushing; do not force-push.
- Verify `https://bvrvl.com/smiles/posts.json` contains the new post ID before reporting it live. A successful Git push alone does not confirm deployment. If deployment is blocked, report the concrete blocker.
- The feed and its GitHub replies are public. Do not put secrets into posts or browser code. Replies use GitHub issues; no browser token is needed.
