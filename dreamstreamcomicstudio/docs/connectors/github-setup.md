# GitHub connector — exact setup runbook

Turns on the **Connect GitHub** button: people sign in at GitHub, and Chat can then work in their repositories
([what the feature does](../features/github.md), [why it is built this way](../decisions/0009-github-development.md)).

> **Time:** about 10 minutes. One form on GitHub, two rows in the database, one check. There is no review by GitHub.
>
> **Until this is done the feature already works** for anyone who pastes a token they made on GitHub (Part 5).
>
> **What linking allows:** reading every repository the account can see. Changing or running anything in one asks first,
> once for each repository ([the rules](../features/github.md#the-rules)).

GitHub's page names and button texts below were checked against GitHub's own documentation of 2026-12-23:
[Creating an OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) and
[Managing your personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).

---

## Part 1 — Who owns the app

Sign in to GitHub with the account that should own the app. GitHub lets you register one under a personal account or
under any organisation you administer. The company's organisation is better: it stays when people change.

- **Personal account:** https://github.com/settings/developers
- **Organisation:** open the organisation → **Settings** → **Developer settings** → **OAuth apps**

You can register it under your own account today and move it later: open the app → **Transfer ownership**.

---

## Part 2 — Register the OAuth App

1. Open **https://github.com/settings/developers**. By hand: your profile picture → **Settings** → **Developer settings**
   (left sidebar) → **OAuth apps**.
2. Click **New OAuth App**. If the account has no app yet, the button says **Register a new application**.
3. Fill in the form. Everything in it is public.

   | Field | Value |
   |---|---|
   | **Application name** | `DreamStream Studio` (people see it on the approval page) |
   | **Homepage URL** | `https://dreamstreamstudio.ai` |
   | **Application description** | optional, for example `Build and run code in your own repositories from DreamStream Chat.` |
   | **Authorization callback URL** | `https://dreamstreamstudio.ai/api/connectors/oauth/callback` |

4. Leave these as follows:
   - **Enable Device Flow:** off. We do not use it, and GitHub advises against turning it on without a reason.
   - **Expire user access tokens:** on, if the form shows it. We refresh the sign-in by ourselves. GitHub says that apps
     registered from January 5, 2027 have no other choice.
   - **Wildcard matching** for the callback URL: off. We always send exactly the address above.
5. Click **Register application**.

> **One callback is enough.** It is the same address the Google connectors use, and one route answers for both. GitHub
> accepts up to 10 callback URLs for one app, but keep one app for each environment
> ([golden rule 2](./README.md#golden-rules-apply-to-every-provider)). For local development register a second app with
> `http://localhost:7071/api/connectors/oauth/callback`, and see
> [Where a sign-in can start](#where-a-sign-in-can-start).

---

## Part 3 — Copy the Client ID and make a secret

On the page of the new app:

1. Copy the **Client ID**. It is not a secret.
2. Click **Generate a new client secret** and copy the value straight into your password manager.

---

## Part 4 — Give both to the backend

| Env var | Value | Where it lives |
|---|---|---|
| `GITHUB_OAUTH_CLIENT_ID` | the Client ID (Part 3) | D1 `backend_env` row (or Worker secret) |
| `GITHUB_OAUTH_CLIENT_SECRET` | the client secret (Part 3), **secret** | D1 `backend_env` row (or Worker secret) |
| `GOOGLE_OAUTH_REDIRECT_URL` | `https://dreamstreamstudio.ai/api/connectors/oauth/callback` | already in `api-proxy/wrangler.jsonc` `vars`; GitHub uses it too |

**Never put the secret in `wrangler.jsonc`, in a commit or in a chat. The repository is public.**

1. Cloudflare dashboard → **D1** → `dreamstream-backend-env` → **Console**, and run these with your own values:

   ```sql
   INSERT INTO backend_env(name, value) VALUES ('GITHUB_OAUTH_CLIENT_ID', '<Client ID>')
     ON CONFLICT(name) DO UPDATE SET value = excluded.value;
   INSERT INTO backend_env(name, value) VALUES ('GITHUB_OAUTH_CLIENT_SECRET', '<client secret>')
     ON CONFLICT(name) DO UPDATE SET value = excluded.value;
   ```

   Or use Worker secrets on `dreamstream-api` (`wrangler secret put <NAME>`). A Worker secret wins over the D1 row of the
   same name.
2. The container reads its env when it starts. Let it sleep (15 minutes without a request) or redeploy
   `dreamstream-api`.

The sign-in button needs **both** values. With only one of them it stays hidden and the token way stays open.

### Where a sign-in can start

Only on the app's own addresses, each written out in full. In production they are already set, so there is nothing to do:

- `APP_PUBLIC_URL` and the comics address beside it;
- every address in `CORS_ORIGIN` and `AUTH_LINK_ORIGINS`;
- `https://stream.dreamstreamstudio.ai`.

Anywhere else, preview addresses such as `<hash>.comic2.pages.dev` included, the button answers "Accounts cannot be
connected from this address." For local development put the page's address in `CORS_ORIGIN`, for example
`http://localhost:7000`. This holds for the Google connectors too. A pasted token works from any address.

---

## Part 5 — What works before that: a pasted token

Anyone can link GitHub with a token of their own. All tools work the same way with it.

**Fine-grained token (the one we link to).** In DreamStream: **Connect GitHub** → **Create a token on GitHub**. GitHub's
form opens with the name, a 90-day expiry and the permissions filled in. Then, on GitHub:

1. **Resource owner:** the account or organisation whose repositories Chat should work in. One token covers one owner.
2. **Repository access:** **All repositories**, or only some. With only some, Chat works in those and cannot create new
   ones.
3. **Permissions** (already filled in), each **Read and write** (Workflows has only **write**):

   | Permission | What it is for |
   |---|---|
   | Contents | Files, branches and commits, and merging |
   | Workflows | The file that starts a run, and workflow changes the person approves |
   | Actions | Reading a run and its output, and cancelling it |
   | Pull requests, Issues | Opening them, and changing a pull request |
   | Administration | Creating a repository. On GitHub it also covers deleting one, which DreamStream never does |

   Whoever only wants work in repositories that exist can set Administration to **Read-only**.
4. **Generate token**, copy it, paste it in DreamStream, **Connect with this token**.

An organisation can ask to approve such a token first. Until an owner does, it reads only public things.

**Classic token.** Works too, and needs both scopes `repo` and `workflow`. If one is missing, connecting says which. It is
the only kind that works for a repository where the person is an outside collaborator.

A token is stored encrypted, like a sign-in. When it runs out, the connection says **Needs reconnect** and the chat shows
the card that links GitHub; the allowed repositories stay. Disconnecting in DreamStream forgets the token but does not
delete it on GitHub: the person made it, and deletes it there. A token pasted over a sign-in replaces it, and the sign-in
is taken back at GitHub.

---

## Part 6 — Check it

1. Sign in to the app and open `GET /api/connectors/catalog`. The `github` entry should read:

   ```json
   { "id": "github", "configured": true, "oauthReady": true }
   ```

   `configured` is `true` even before the setup, because a pasted token always works. **`oauthReady` is the one to look
   at.** `false` means the backend does not have both values yet (Part 4, step 2).
2. **Settings → Connectors → GitHub → Connect.** The dialog now has a **Connect GitHub** button beside **Use a token
   instead**. Press it: GitHub's page shows the app's name and asks for repositories, workflows and your profile. Approve.
   The window closes by itself, the page you started from finishes the sign-in, and the connection shows your GitHub name.
   That page may say meanwhile that nothing is connected yet, and it may be reloaded: approve in the window all the same.
3. In Chat, with **Free-Only Mode** off, pick the starter **Build an app on GitHub**. A card asks before the repository is
   created. Press it, let the agent finish, and open the repository from its card.
4. Disconnect in Settings. On GitHub, **Settings → Applications → Authorized OAuth Apps** no longer lists the app.

---

## If something is wrong

| What you see | Why | What to do |
|---|---|---|
| Only the token form, no **Connect GitHub** button | `oauthReady` is `false` | Part 4: both rows, then a restart of the container |
| The sign-in stops with a message about `redirect_uri` | The callback differs from the one registered | Make it exactly `https://dreamstreamstudio.ai/api/connectors/oauth/callback`: scheme, host, path, no slash at the end |
| "Accounts cannot be connected from this address" | The page is not on one of the app's own addresses | [Where a sign-in can start](#where-a-sign-in-can-start) |
| "This page is from an older version" | The tab was opened before the last release | Reload it and connect again |
| "The request expired", or "This tab did not start the sign-in" | More than 10 minutes at GitHub, or the tab it was started in is closed or waits no longer, or it came back in another browser or account | Connect again, keep that tab open and finish in the same browser |
| "GitHub did not finish the sign-in", every time | GitHub refused the client ID, the secret or the callback, or the app is suspended. The backend logs the reason as `connector_oauth_complete_failed` | Copy both values again; check that the app is active |
| Connecting works, but an organisation's repositories are missing | The organisation restricts OAuth apps, and an owner must approve this one | An organisation owner approves the app on GitHub |
| "GitHub Actions is turned off for this repository" | Actions is off there | Repository → **Settings** → **Actions** → **General** |
| Runs do not start in a private repository | The owner's included Actions usage may be spent | GitHub → **Settings** → **Billing and licensing** |

**Changing the secret.** Generate a second client secret on the app's page, store it (Part 4), restart, check (Part 6),
then delete the old one. If a secret was ever seen by someone else, do this at once.

---

## Quick checklist

- [ ] OAuth App registered, homepage `https://dreamstreamstudio.ai`, callback
      `https://dreamstreamstudio.ai/api/connectors/oauth/callback` (Part 2)
- [ ] Device flow off, token expiry on (Part 2)
- [ ] `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET` in D1 `backend_env` or Worker secrets, container
      restarted (Part 4)
- [ ] Catalog shows `oauthReady: true` for `github` (Part 6)
- [ ] One real sign-in, one repository made from Chat, one disconnect (Part 6)
- [ ] The owner has read the open points in [ADR 0009](../decisions/0009-github-development.md#open-points-for-the-owner)
