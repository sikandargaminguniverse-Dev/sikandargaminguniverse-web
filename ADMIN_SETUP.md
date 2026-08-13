# SGU admin setup

The site’s editor lives at:

<https://sikandargaminguniverse-web.universesikandargaming.workers.dev/admin/>

Sveltia CMS edits the JSON files under `content/` and commits changes directly to the repository’s `main` branch. Only give repository write access to people who should be allowed to publish site content.

## Option A — use the panel now with a GitHub token

This is the quickest option and requires no Cloudflare changes.

1. Open `/admin/`.
2. Select **Sign In with Token**.
3. Follow Sveltia’s GitHub link to create a token with access to `sikandargaminguniverse-Dev/sikandargaminguniverse-web`.
4. Paste the token into the Sveltia prompt.

The token is kept in that browser’s local storage. Do not commit it, put it in a site file, or send it in chat. Revoke it in GitHub settings if that device is lost.

## Option B — enable one-click “Sign in with GitHub”

GitHub’s client-side PKCE login is not available yet. A separate OAuth client is therefore required. Sveltia provides an official authenticator designed for Cloudflare Workers.

### 1. Deploy the official authenticator

Open <https://github.com/sveltia/sveltia-cms-auth> and use its **Deploy to Cloudflare Workers** button. Deploy it as a separate Worker, not inside this website Worker.

Copy its URL, for example:

```text
https://sveltia-cms-auth.YOUR-CLOUDFLARE-SUBDOMAIN.workers.dev
```

### 2. Register a GitHub OAuth App

Open <https://github.com/settings/applications/new> and enter:

- **Application name:** `SGU Content Admin`
- **Homepage URL:** `https://sikandargaminguniverse-web.universesikandargaming.workers.dev/admin/`
- **Authorization callback URL:** `<AUTH_WORKER_URL>/callback`

Create the app, then generate a client secret. Keep the Client ID and Client Secret private.

### 3. Configure encrypted Cloudflare variables

In **Cloudflare Dashboard → Workers & Pages → sveltia-cms-auth → Settings → Variables**, add:

- `GITHUB_CLIENT_ID` — the GitHub OAuth App Client ID
- `GITHUB_CLIENT_SECRET` — the GitHub OAuth App Client Secret; mark it **encrypted/secret**
- `ALLOWED_DOMAINS` — `sikandargaminguniverse-web.universesikandargaming.workers.dev`

Save and deploy the authenticator Worker. Never place the client secret in this repository, `admin/config.yml`, browser code, or chat.

### 4. Connect Sveltia to the authenticator

In `admin/config.yml`, uncomment and replace the example line under `backend`:

```yaml
backend:
  name: github
  repo: sikandargaminguniverse-Dev/sikandargaminguniverse-web
  branch: main
  base_url: https://sveltia-cms-auth.YOUR-CLOUDFLARE-SUBDOMAIN.workers.dev
```

Commit that single public Worker URL and let Cloudflare redeploy the website. `/admin/` will then show the GitHub OAuth sign-in flow. The Worker URL is safe to commit; the Client Secret is not.

## Using the editor

1. Pick a content area in the left navigation.
2. Open its **Manage** or **Edit** entry.
3. Use **Add** to create another list item, or expand an existing item to edit it.
4. Upload/select images from image fields.
5. Save and enter a clear commit message.
6. Wait for the production Cloudflare deployment, then refresh the website.

### Automated Free Games and Offers

The once-daily GitHub Action updates GamerPower-managed items. For any automated item you change by hand, enable **Keep my edits during automation** before saving. To suppress an automated item, enable **Hide from website** rather than deleting it. Fully manual items are always preserved.

## Troubleshooting

- **Panel says it cannot access the repository:** confirm the signed-in GitHub account has write access.
- **OAuth returns to the wrong place:** verify the OAuth callback is exactly `<AUTH_WORKER_URL>/callback`.
- **OAuth says the domain is not allowed:** verify `ALLOWED_DOMAINS` contains only the website hostname, without `https://` or a path.
- **Saved content is not live:** confirm Cloudflare deploys `main`, inspect the latest Cloudflare deployment, then hard-refresh.
- **Daily update cannot push:** enable repository **Settings → Actions → General → Workflow permissions → Read and write permissions**.
- **An automated edit was replaced:** edit it again, turn on **Keep my edits during automation**, and save.
