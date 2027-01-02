# Postwhere

What Postwhere is for, and where it is going: [product direction](docs/product.md).

Internal database, schema, role, Compose project, and Restate node names retain `pipewhere` on purpose so existing installs keep their data; applied API migrations also stay unchanged.

There are two ways to run Postwhere, with the same layout:

- **Standalone** runs built images. Use it to try Postwhere or to host it.
- **Development** runs the servers from source, so a saved change takes effect at once. See [Develop](#develop).

If you ran the Compose setup of earlier versions, stop it first, because standalone uses its port:

```sh
docker compose -p pipewhere down
```

This keeps its data. Adding `--volumes` deletes it. Then move the `.env` in the root out of the checkout: `pnpm dev` does not start while it is there, because its `WEB_URL` would replace development's. Keep the file for as long as you keep the data, because its `CREDENTIALS_KEY` decrypts the channel access stored there.

## Run it standalone

You need Docker with Compose v2. The standalone setup, in `infra/standalone`, runs Web, Auth, API, and Worker in one container, beside PostgreSQL, Restate, and RustFS in their own. It has one address and needs no `.env`:

```sh
docker compose -f infra/standalone/compose.yaml up -d --build
```

Then open <http://localhost:3000>, create an account, and create an organization. If another server listens on port 3000 on `::1`, such as a Node dev server, Compose does not report it, and `localhost` may open that server instead. Stop it first.

- **Its address.** Caddy, inside the container, serves Web, Auth, and API at one address, as [One domain behind a reverse proxy](#one-domain-behind-a-reverse-proxy) describes. To host it, point your HTTPS proxy or tunnel at port 3000, and set `WEB_URL` to the public address, such as `https://postwhere.example.com`. There is no `AUTH_URL` or `API_URL` to set. An agent's MCP server takes this one address for both `POSTWHERE_AUTH_URL` and `POSTWHERE_API_URL`. Everyone shares one sign-in limit of 3 attempts in 10 seconds, even behind your proxy ([#67](https://github.com/mempipe/postwhere/issues/67)).
- **Settings.** Put `WEB_URL`, and the settings for [Threads with the redirect](#with-the-redirect) or [LinkedIn](#connect-a-linkedin-account) if you use them, in `infra/standalone/.env`, then run the command above again.
- **Secrets.** Each is generated on the first start and kept in a Docker volume. Three volumes keep the database and channel access usable:
  - `postgres`, the database;
  - `postgres-secrets`, which holds the password that database was created with. Without it the app cannot sign in to a restored `postgres` volume;
  - `data`, which holds `CREDENTIALS_KEY`. Without it every channel must be connected again.
- **Backups.** Stop the stack and save all six volumes, including Restate, RustFS and RustFS's credentials, with the app's secrets and database. Save the deployment settings and Git revision too. Recovery rebuilds that revision and needs network access. Follow [Backup and restore](docs/backup.md) for the commands and the restore test's limits.
- **Your own PostgreSQL or Restate.** Give each installation, such as staging and production, a PostgreSQL server and a Restate of its own. Sharing either one breaks the installation that started first:
  - On a shared PostgreSQL server, it can no longer sign in, even with a database of its own. Postwhere's two roles, `pipewhere_auth` and `pipewhere_api`, belong to the whole server, and every start sets their passwords.
  - On a shared Restate, its publications go to the other installation's Worker, which does not have them.

  Set these on the `app` service:
  - **For PostgreSQL,** `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`. The database must exist. The user must be allowed to create roles (`CREATEROLE`) and must own the database, or be a superuser. Keep the same user afterwards, because by default only it or a superuser can change the two roles.
  - **For a PostgreSQL that requires TLS,** also `PGSSLMODE`, as `require`. If its certificate comes from a private authority, mount that authority's certificate and name the file in `NODE_EXTRA_CA_CERTS`.
  - **For Restate,** `RESTATE_INGRESS_URL`, `RESTATE_ADMIN_URL`, and `WORKER_URL`, which is where Restate reaches port 9080 of the container. Keep that port on a private network, because Worker does not check who calls it. Restate must accept requests without a token, so Restate Cloud does not work yet ([#80](https://github.com/mempipe/postwhere/issues/80)).

- **When it does not start.** `docker compose -f infra/standalone/compose.yaml logs app` shows why. When a setup step fails, the container stops and Docker starts it again, until the cause is fixed.
- **Removing it.** `docker compose -f infra/standalone/compose.yaml down` keeps your data. Adding `--volumes` deletes it, and the secrets.

## Use it

The addresses here are standalone's. In development, use `http://localhost:4380` instead of `http://localhost:3000`.

You work in one organization at a time. The side bar names it. Choose the name to switch to another, or to see whether another needs you. On a phone, the same menu also has **Activity** and **Settings**.

**Today** shows up to three posts that need you and the next three that are waiting. Choose a profile in the side bar to narrow it. **Post here** opens the composer over the page you are on.

**Settings** has the organization's channels, profiles, members and, for owners, API keys. Open the menu with your name for your own settings, where you can create another organization.

To connect a Mastodon account, enter its instance's address in the organization's settings, such as `mastodon.social`. Approve Postwhere at the instance. Postwhere registers itself with the instance, so there is no app to create first. A Threads account needs a Meta app of your own first; see [Connect a Threads account](#connect-a-threads-account).

If you publish for several teams, group their channels into profiles on the same page. A channel links one account to your organization. Choosing a profile when you write shows only its channels. A channel can be in several profiles, and you can publish without any. A profile gives nobody more access, and changing one never moves a publication to another channel.

To publish the same news to several channels, write it once and tick each channel. Every channel gets the shared text and time until you change its own. The composer lists what each one gets before you send. Postwhere then creates all the publications or none, and each has its own outcome. The results open beside the page you were on, and update by themselves. You can close them: anything that needs you is also in **Today** and **Schedule**.

Your browser keeps what you have not sent, for each organization, while you move around, close the composer or reload the page. It stays until you send it, clear it or sign out. Only you see it in Postwhere, and only in that browser. Postwhere tells you if the browser cannot keep it.

If Postwhere does not answer when you send, choose **Send again**, even after a reload. It repeats the same request, and nothing is posted twice. The same is true when you have the same writing open in two windows.

To write from an earlier text, open its post and choose **Use this text again**. Postwhere ticks no channel for you, and warns you when that post already went to a channel you choose. A draft you save from it no longer warns once it is closed and opened again.

You can save writing as a draft before it is ready, even before you connect a channel. A draft keeps its text, the channels you ticked, and each one's own text and time. Every member finds it under **Schedule → Drafts**, and can finish and publish it. Saving is never automatic, and a saved draft never goes out by itself. If someone else changes or publishes a draft while you have it open, Postwhere tells you when you save or publish, and keeps your text. Drafts cannot be deleted yet.

You can also plan a post that you will publish yourself, on a network Postwhere does not publish to. Tick **By hand** beside the channels, and give the network and the account. It takes the same text and time as the channels, or its own. Postwhere never sends it. It waits in the schedule as "Publish by hand", and as "Due" once its time has come, until someone acts, however late that is. Copy its text, publish it, then choose **Record the post** and add the link. Any member can do that, change the reminder, or cancel it. Postwhere sends no notification, so check **Today** or **Schedule**.

If you published something yourself, on any network, use **Record a post** in Schedule. Give the network, the account, the text, when it went live and its link. Postwhere sends nothing. The record appears under Finished as "Reported by hand" with the name of whoever recorded it, so nobody posts it again. Postwhere does not check the link. Any member can remove a record. To correct one, remove it and record the post again.

**History** beside a channel's result shows who created, changed, approved, cancelled, sent again or settled it, when, and the text and time before and after. **Activity**, in the side bar, shows the same for the whole organization. It also shows who planned, changed, cancelled, recorded or removed a post published by hand, and what it said. Actions from before your copy of Postwhere had this log are not in it. Only an owner sees an API key's name there. Other members see its id.

**Schedule** is the organization's whole list, by date in your browser's time zone. What needs you is first, then what is waiting, then drafts, then the posts planned since a week ago that are finished. A post that went to several channels is one entry, with each channel's result. A channel with its own text or time has its own entry. You can narrow the list to one part, one profile or one tag. Choosing a tag finds every post that has it, however old. Postwhere tells you when the list could not be loaded.

These need you: a request to approve, even an expired one, a post that is due to be published by hand, an unknown outcome, and a failure from the past week.

Choose a post to open it beside the list. Each publication can be put right there:

- **Scheduled or awaiting approval.** Change its text or its time. Changing an agent's draft does not approve it.
- **Failed.** Correct the text and send it again, now or later.
- **Outcome unknown.** Look for the post on the account, then say what you found. Give its link if it is there. If nothing was posted, you can send it again.

To add someone to an organization, invite their email address in its settings, and send them the invitation's link yourself. Postwhere sends no email. Whoever opens the link joins as a member after signing in with the invited address, so send it only to them. It expires after 48 hours. Once they have joined, confirm with them outside Postwhere that it was them, then change their role if they need more.

Each member has one of three roles:

- A **member** writes, schedules, edits, cancels, retries, resolves, and approves publications, and plans and records posts published by hand.
- An **admin** also connects channels, manages profiles, changes the organization's settings, invites people, changes roles, removes members, and renames the organization.
- An **owner** also manages API keys, and is the only role that can make someone an owner. An organization always keeps an owner.

Worker runs each publication when its time comes:

- Every 5 seconds it looks in PostgreSQL for `scheduled` publications whose planned time has passed, and sends up to 100 of them to Restate, oldest first. A failed tick is logged, and the next one tries again.
- It posts to a connected Mastodon or Threads account, LinkedIn profile or LinkedIn page.
- If the provider no longer accepts Postwhere's access, the publication fails and the channel shows its access as revoked. Connect the account again, then retry.

`GET /v1/orgs/{organization_id}/scheduler` shows `last_completed_at` (null until the first successful tick) and `stalled`. A tick counts only when its query and every send succeed, including when no work is due. No completion for 60 seconds means stalled. This is the installation's scheduler status, available to any member or key of the named organization. It does not prove that Restate can execute accepted work; use the overdue publication list as well. Web's publications card warns while the scheduler is stalled.

API serves its OpenAPI schema at `http://localhost:3000/v1/openapi.json`.

To call API, open the organization's settings in Web and create a key. Web shows the key once. The organization's id follows `/orgs/` in the URL. Leave out `?settings`. Exchange the key at Auth for an access token, then name the organization in API's path:

```sh
KEY=... # the key Web showed
ORGANIZATION_ID=... # from the URL, starting org_
TOKEN=$(curl -s -X POST -H "x-api-key: $KEY" http://localhost:3000/api-key/token | sed 's/.*"token":"\([^"]*\)".*/\1/')
curl -H "authorization: Bearer $TOKEN" http://localhost:3000/v1/orgs/$ORGANIZATION_ID
```

A token expires after 15 minutes. Exchange the key again for a new one.

A publication created with a key waits as `awaiting_approval`. It goes out only after a member approves it on the organization's page in Web. Cancelling it there rejects it. A key may create and read publications, and cancel one that still awaits approval. It cannot approve, edit, retry, or resolve them, or cancel one a member scheduled or approved.

## Use a tunnel

A tunnel gives Postwhere on your machine a public HTTPS address. Any tunnel that forwards an HTTPS address to a local port works. Standalone and [development](#develop) each need only one:

| Setup | Port to forward | Where `WEB_URL` goes |
| --- | --- | --- |
| Development | 4380 | `.env.local`, or before the command: `WEB_URL=https://… pnpm dev` |
| Standalone | 3000 | `infra/standalone/.env` |

Set `WEB_URL` to the tunnel's address, start Postwhere again, and open that address. Sign-in works only at `WEB_URL`, so `localhost` does not work while the tunnel's address is set.

Anyone who can reach the tunnel can create an account. Stop it when you finish.

## Choose your addresses

Web, Auth, and API each need an address that a browser can reach. The services read them from `WEB_URL`, `AUTH_URL`, and `API_URL`. Standalone and development both use one domain and need only `WEB_URL`, because Caddy is their proxy. The rest of this section is for running the four service images yourself, behind a proxy of your own. `infra/process-compose.yaml` has the order their steps run in, and `infra/standalone` has the database setup and the settings each one needs. Choosing a layout changes those settings and your proxy, not Postwhere itself.

### A subdomain for each service

| Service | Example address            | Setting    |
| ------- | -------------------------- | ---------- |
| Web     | `https://app.example.com`  | `WEB_URL`  |
| Auth    | `https://auth.example.com` | `AUTH_URL` |
| API     | `https://api.example.com`  | `API_URL`  |

Web and Auth must be subdomains of one domain. Auth's session cookie is `SameSite=Lax`, so a browser sends it from Web's pages only when the two share a site. A proxy in front sends every path on each host to that service's port: 3000 for Web, 3001 for Auth, and 3002 for API.

### One domain behind a reverse proxy

All three settings name the same origin, such as `https://postwhere.example.com`. A reverse proxy in front sends each path to its service:

| Path                           | Service | Port |
| ------------------------------ | ------- | ---- |
| `/api/auth/*` and `/api-key/*` | Auth    | 3001 |
| `/v1/*`                        | API     | 3002 |
| everything else                | Web     | 3000 |

- Pass each path through unchanged. Every service expects its full path, so the proxy must not strip a prefix.
- Remove the `Cookie` header from requests to Web and API. On one origin the browser sends Auth's session cookie with every request, and only Auth needs it.
- Do not send `/health` to Auth or API. It is for the deployment's own checks, so on the public address it falls through to Web, which answers 404.

For example, with [Caddy](https://caddyserver.com) on the same machine as the services:

```caddy
postwhere.example.com {
	@auth path /api/auth/* /api-key/*
	handle @auth {
		reverse_proxy 127.0.0.1:3001
	}
	handle /v1/* {
		request_header -Cookie
		reverse_proxy 127.0.0.1:3002
	}
	handle {
		request_header -Cookie
		reverse_proxy 127.0.0.1:3000
	}
}
```

### In either layout

- Auth's rate limits tell clients apart by the `x-forwarded-for` header the proxy sets. Behind a chain of proxies, or a proxy that passes on a client's own header, clients can share one limit or avoid it ([#67](https://github.com/mempipe/postwhere/issues/67)).
- An agent's MCP server takes the same addresses: `POSTWHERE_AUTH_URL` is `AUTH_URL`, and `POSTWHERE_API_URL` is `API_URL`.
- Changing `WEB_URL` changes the Threads and LinkedIn callbacks, so add the new ones to your Meta app, as [With the redirect](#with-the-redirect) describes, and to [your LinkedIn apps](#connect-a-linkedin-account). Postwhere registers the new Mastodon callback by itself on the next connection.

## Connect a Threads account

Threads has no way for Postwhere to register itself, so you create a Meta app of your own. Until Meta reviews the app, it can post only for the Threads accounts you add to it as testers. That is enough for your own accounts.

1. At <https://developers.facebook.com/apps>, create an app with the use case for the Threads API.
2. In the use case's permissions, add `threads_basic` and `threads_content_publish`.
3. Under App roles, then Roles, add each account you will post to as a Threads Tester. Then, signed in to that account on threads.com, accept the invitation under Settings, Account, Website permissions.

Then connect the account in one of two ways.

### With a token

This works at any address, including `http://localhost`, and needs no settings in Postwhere. The account must be public, because Meta makes these tokens only for public ones.

1. In the use case's settings, under User Token Generator, choose Generate Access Token beside the account, and copy the token. Treat it like a password.
2. In the organization's settings, paste it and choose Connect Threads with a token.

### With the redirect

This suits a Postwhere that several people use, because each connects an account without seeing a token. Meta sends the browser back to Web only at an HTTPS address that is not `localhost`. So `WEB_URL` must be such an address: a server you host Postwhere on, or [a tunnel to your machine](#use-a-tunnel). Web shows Connect Threads only when that is so and the two settings below are set.

1. In the use case's settings, add `<WEB_URL>/connect/threads` as a redirect callback URL, with your `WEB_URL`, such as `https://app.example.com/connect/threads`. The form may not save until you choose the address it suggests, and fill in the uninstall and delete addresses too. Postwhere does not use those two, so the same address will do.
2. Set `THREADS_APP_ID` and `THREADS_APP_SECRET` to the Threads app id and secret from the use case's settings, then start Postwhere again. They go in:
   - `infra/standalone/.env` for standalone;
   - `apps/api/.env.local` for development.
3. In the organization's settings, choose Connect Threads and approve Postwhere at Threads. An account that is not a tester cannot approve the app.

### Once it is connected

A connected account's access lasts 60 days, and Worker renews it about once a week. So it does not lapse while Worker runs, and you have nothing to do. If Threads no longer accepts the access, such as after you remove Postwhere at Threads, the channel shows it as revoked. Connect the account again, in either way.

A private profile is the exception. Meta ends its permission after 90 days whatever Postwhere does, so connect it again every 90 days.

Connect it again through the same Meta app. Meta may give the account another id in another app, and Postwhere would then add a second channel for it.

Threads allows each account 250 posts in 24 hours, counted across every app and organization that posts for it. A publication past that fails, and its reason names the cap.

## Connect a LinkedIn account

Postwhere posts as you on your own profile, or as a company on its page. LinkedIn treats the two differently, and each needs a LinkedIn app of your own. Set up either one alone, or both. Both are made at <https://www.linkedin.com/developers/apps>.

Before you start, read LinkedIn's [API Terms of Use](https://www.linkedin.com/legal/l/api-terms-of-use). They forbid an app to "automate posting", without saying whether that covers a post you wrote and planned for a time. Decide whether you accept that risk for your account.

### Your own profile

This needs no review by LinkedIn.

1. Create an app. LinkedIn asks for a company page to attach it to.
2. Under Products, add "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect".
3. Under Auth, add `<WEB_URL>/connect/linkedin-profile` as a redirect URL, with your `WEB_URL`.
4. Set `LINKEDIN_APP_ID` and `LINKEDIN_APP_SECRET` to the app's client id and secret, then start Postwhere again. They go in:
   - `infra/standalone/.env` for standalone;
   - `apps/api/.env.local` for development.
5. In the organization's settings, choose Connect LinkedIn profile and approve Postwhere at LinkedIn.

### A page

LinkedIn [reviews each app](https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review) that posts to pages. It accepts only registered legal organizations, for commercial use. It does not say how long that takes, and an app it refuses cannot apply again.

1. Create a second app. LinkedIn gives page access only to an app that has no other product.
2. Have a super admin of the company's page verify the app.
3. Under Products, request "Community Management API", and describe your use, including that posts are planned for a time.
4. Once it is approved, add `<WEB_URL>/connect/linkedin-page` as a redirect URL under Auth.
5. Set `LINKEDIN_PAGES_APP_ID` and `LINKEDIN_PAGES_APP_SECRET` in the same file, then start Postwhere again.
6. In the organization's settings, choose Connect LinkedIn pages, approve Postwhere at LinkedIn, and choose the pages. You must be a super admin or content admin of each. LinkedIn may not tell a content admin the page's name, and then Postwhere shows its number.

### Once it is connected

Access to a profile lasts 60 days. Access to a page lasts eight weeks, which is as long as LinkedIn lets Postwhere keep the page's name. Only a person can renew either. Settings shows the day it ends. Postwhere warns on Today and Schedule from two weeks before, and on any post planned for after that day. Connect the account again to renew it. A profile has to be connected by the same person, signed in to LinkedIn as themselves. The channel, its history and its planned posts stay. From the day before a page's access ends, it shows its number instead of its name until you connect it again.

If you lose your role on a page, posts to it fail and say so. Somebody else who manages the page can connect it again.

## Connect an agent

`apps/mcp` is an MCP server that your agent starts on your machine and talks to over stdio. It calls API with an organization's key, like any other client, so Postwhere must be running. Run `pnpm install` once, create a key as above, then add the server to your agent. For Claude Code:

```sh
claude mcp add postwhere \
  -e POSTWHERE_API_KEY=... \
  -e POSTWHERE_ORGANIZATION_ID=org_... \
  -e POSTWHERE_AUTH_URL=http://localhost:3000 \
  -e POSTWHERE_API_URL=http://localhost:3000 \
  -- node "$PWD/apps/mcp/src/server.ts"
```

Run it from this checkout, so `$PWD` names it. The server runs on the Node version pinned in `.prototools`, which runs its TypeScript directly. Claude Code adds it for this checkout only. To use it from every project, add `-s user` after `claude mcp add`. The agent gets five tools:

- `list_channels`: the organization's channels, whether each can publish, and the profiles that group them.
- `create_publication`: one post to one channel, now or at a set time. It waits for a member's approval in Web, like any publication made with a key. The agent must send its own `idempotency_key`, and the same one when it repeats the call, so a retry never creates a second publication. It can carry tags.
- `list_tags`: the tags in use in the organization, so the agent picks a name that exists.
- `list_publications` and `get_publication`: each publication's state, and its attempts with the reason any attempt failed.

Revoking the key in Web stops the agent at its next call, because API checks the key on every request. The key stays in the list, marked as revoked, so the activity log can still name the agent.

An agent set up for an earlier version needs changes, and then a restart:

- **Before the rename from Pipewhere,** the four settings were `PIPEWHERE_*`, and the server now refuses to start. Rename them to `POSTWHERE_*`.
- **With the earlier Compose setup,** the addresses used ports 3001 and 3002. Standalone and development are new installations, so set all four settings again, with a new key.

## Change Worker

An invocation in flight resumes on the new code when Worker's registration is forced, which every start of Postwhere does, and every saved change to Worker in development. This is safe only while a run's journal keeps its shape, so:

- You may change what a step does. Restate replays the steps it has recorded, and the next step runs on the new code.
- You may not add another kind of journal entry, such as a sleep or a call, rename the `step` entry, or change its return type. Doing so needs Restate's versioned deployments, or a drain that waits for runs in flight to end, per [00003 D6](docs/pipelines/00003-scheduling-recovery/spec.md).

## Develop

Node and pnpm versions are pinned in `.prototools`, and Rust's in `rust-toolchain.toml`.

### Run it from source

`pnpm dev` runs Web, Auth, API, and Worker from source on your machine, behind Caddy at one address, as standalone does. PostgreSQL, Restate, and RustFS run in Docker. It has been run on macOS only.

1. Besides Node, pnpm, and Rust, install Docker with Compose v2, Caddy, and [process-compose](https://github.com/F1bonacc1/process-compose):

   ```sh
   brew install caddy f1bonacc1/tap/process-compose
   ```

2. Start everything:

   ```sh
   pnpm dev
   ```

3. Open <http://localhost:4380>, create an account, and create an organization.

The first start compiles API and Worker, so it can take a few minutes. In a terminal, process-compose lists each process with its log. Ctrl-C stops everything.

- **Changes.** A saved change takes effect by itself. After one to API or Worker, both are down until the build finishes. A compile error shows in the log of `api-migrate`, and the next save tries again.
- **Settings.** Each app's `.env.schema` lists its settings, and the root's lists the shared ones. Put your own values in the `.env.local` beside the schema. `pnpm dev` generates the secrets there on the first start and never replaces one.
- **Ports.** All are on `127.0.0.1`, and none is standalone's. An agent's MCP server takes `http://localhost:4380` for both `POSTWHERE_AUTH_URL` and `POSTWHERE_API_URL`.

  | Port | Service                        |
  | ---- | ------------------------------ |
  | 4380 | Caddy, the one address to open |
  | 4381 | API                            |
  | 4382 | Auth                           |
  | 4383 | Web                            |
  | 4384 | Worker                         |
  | 4385 | PostgreSQL                     |
  | 4386 | Restate's ingress              |
  | 4387 | Restate's admin API and UI     |

- **One copy at a time.** `pnpm dev` does not start while port 4380 is in use. A second copy would share the first one's containers, and stop them when it exits.
- **Data.** It stays in Docker volumes named after the checkout's folder, such as `postwhere-dev-postwhere_postgres`. Keep `.env.local` with it. A new `CREDENTIALS_KEY` cannot read the channel access already stored.

### Test

Install dependencies with `pnpm install`.

Auth's, API's, and Worker's tests run against a disposable PostgreSQL server and need `psql` on your path. API's and Worker's tests also start Auth with Node, so run `pnpm install` first. Worker's tests start Restate's image with Docker, one container per test:

```sh
pnpm --filter @postwhere/auth test:db   # starts the server on port 5433
pnpm --filter @postwhere/auth test
pnpm --filter @postwhere/auth typecheck
pnpm --filter @postwhere/web typecheck
pnpm --filter @postwhere/mcp test
pnpm --filter @postwhere/mcp typecheck
cargo test -p postwhere-api
cargo test -p postwhere-worker
cargo clippy --workspace --all-targets -- -D warnings
```

Rerun API's tests whenever Auth's migrations or Better Auth's version change. API reads Better Auth's tables and verifies its tokens, so an upgrade can break API without breaking Auth.

Stop the test server with `docker stop postwhere-test-postgres`.

## License

Source available under the [Elastic License 2.0](LICENSE).
