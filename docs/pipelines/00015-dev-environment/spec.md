# Spec 00015 — A development environment that matches standalone

## Decisions

### D1 — varlock checks development's settings against a schema, and scripts help fill them in

This answers the open question "How does development get its secrets without a default that a hosted deployment could end up using?"

The operator chose [varlock](https://varlock.dev) on 2026-12-27, with scripts to help.

- A committed `.env.schema` lists each setting, with its type, whether it is required, and whether it is secret. It holds no secret's value. D4 says where each one lives.
- The values live in `.env.local`, which Git ignores.
- `varlock run` starts each server. When one of its required secrets is missing or malformed, it names the setting and does not start that server.

So a secret has no default anywhere in the repository, as [infrastructure D7](../00001-infrastructure/spec.md) requires. Standalone reads neither file. It generates its own secrets in its own volume, per [standalone D3](../00013-standalone-image/spec.md).

These were checked with varlock 1.26.0 on macOS, on a schema with one required secret that had to be 64 hex characters:

- With the secret missing, and with it too short, `varlock run` exited without running the command.
- With it set, the command ran and received it.
- A variable already set in the shell won over the file. So `WEB_URL=https://…` before the command is enough to use a tunnel.

### D2 — A setup script writes each missing secret once

Starting development runs a script first. It generates each secret that its `.env.local` does not have yet, and never replaces one that is there. It then checks every app's settings, so a mistake stops development before any server starts. A fresh clone therefore starts with one command, as the intent asks. The Threads app's id and secret are optional, and the developer adds them by hand.

varlock can generate a value itself, with `cache(randomHex())`. That was rejected because the value would live in varlock's own cache, which `varlock cache` can clear. Losing `CREDENTIALS_KEY` means connecting every channel again. Losing PostgreSQL's password locks development out of its own data. A file in the checkout can be seen and backed up.

### D3 — varlock is a development tool, and sends no telemetry

- **Development only.** It is not in the standalone image. The services keep reading plain environment variables, so none of them depends on it.
- **Pinned.** It is a development dependency in the root `package.json`, so `pnpm install` gives everyone the same version.
- **`--inject vars`.** By default, `varlock run` also passes the command one variable that holds every resolved setting, secrets included. This flag leaves it out.
- **Telemetry off.** varlock collects anonymous usage data unless told not to. The repository's own varlock settings turn it off for everyone.

### D4 — Each app declares its own settings, and imports the shared ones it uses

The operator chose this on 2026-12-27.

- **An app's own settings** are in its folder, in `apps/<app>/.env.schema` and `.env.local`. `BETTER_AUTH_SECRET` is Auth's, and the Threads app's id and secret are API's.
- **Shared settings** are in the root's `.env.schema` and `.env.local`, and only when more than one part uses them. `WEB_URL`, `CREDENTIALS_KEY`, and the two database roles' passwords are shared.
- **An app imports shared settings by name**, with varlock's `@import(../../, pick=[…])`. It never loads the whole root file.
- **A value built from another** is written in the app's schema. Auth's and API's addresses come from `WEB_URL`, and each `DATABASE_URL` comes from its role's password.

So each server receives only its own secrets, as in standalone, per [standalone D3](../00013-standalone-image/spec.md). A server that starts relying on another's secret fails in development too.

These were checked with varlock 1.26.0 on macOS, with a root schema and one for each of two apps:

- Auth received only the settings it picked and its own. It started while a root secret it did not pick was missing.
- With a shared secret it picked missing, it did not start.
- `WEB_URL` set in the shell reached an app's addresses through the import.

varlock also reads an `.env` in the root, which the main Compose stack uses. Its `WEB_URL` would then override development's. This lasts only until that stack is retired, and the README will say to remove the file.

### D5 — The start order is one file, and each setup merges its own over it

- `infra/process-compose.yaml` holds what both setups share: the order, and which processes restart.
- `infra/dev/process-compose.yaml` and `infra/standalone/process-compose.yaml` each say what every process runs, and on which port. process-compose merges one of them over the shared file.
- Both setups run `infra/standalone/Caddyfile`, so the routing rules are one file too. Its ports are standalone's unless development sets others.

Development could instead have merged its changes over standalone's file, with no third file. That was tried and rejected. In standalone, a one-off step that fails stops everything, so that Docker starts the container again. In development, a compile error must not stop everything. process-compose 1.130.0 cannot turn that setting off in a merged file, so it belongs in standalone's own.

### D6 — Development runs standalone's PostgreSQL, Restate, and RustFS

Development starts those three services from `infra/standalone/compose.yaml`. `infra/dev/compose.yaml` only adds the ports that servers outside Docker need, on `127.0.0.1`. So the images, their versions, and their settings are defined once.

The Compose project is `postwhere-dev-<folder>`, named after the checkout's folder. Development's data is therefore separate from standalone's. It is also separate for each checkout, because each checkout has its own `CREDENTIALS_KEY`. The ports are fixed, so only one checkout runs at a time.

### D7 — `LISTEN_HOST` keeps development's servers on the developer's machine

Auth, API, and Worker listened on every network interface. That is right in a container. On a laptop it would let anyone on the same network call Worker, which does not check who calls it.

They now read `LISTEN_HOST`, and development sets it to `127.0.0.1`. When it is not set, they listen on every interface, as before. Web and Caddy get the same limit through their own options.

### D8 — A saved Rust change builds and restarts API and Worker together

Worker is built from API's crate, so a change to API can change both. Restate also has to register Worker again before API starts, per [infrastructure D14 and D15](../00001-infrastructure/spec.md). So a saved change to either runs one build, then API's migrations, Worker, its registration, and API, in the shared order.

API and Worker are down while the build runs, and stay down after a compile error until the next save. Web and Auth keep running. Keeping the old servers up during a build would need a second watcher beside process-compose's, to save a few seconds.

### D9 — The main Compose stack is retired

Overturns: 00001 D7, for the main stack, which is the last setup that reads its secrets from `.env`.

Overturns: 00014 D1, only where it says that the subdomain layout stays the Compose stack's layout.

The approved intent retires this stack once development meets its outcomes. These are the decisions that still describe it:

- **Secrets.** 00001 D7 has the operator generate each secret into `.env`, and Compose refuse to start without them. Development and standalone generate their own, per D2 and [standalone D3](../00013-standalone-image/spec.md). The rule that no secret has a default stays.
- **Subdomains.** No setup in the repository would use a subdomain for each service. `WEB_URL`, `AUTH_URL`, and `API_URL` stay separate settings of the services, so an operator can still host them that way. The README keeps the layout's rules. The fixed paths of 00014 D1 stay binding.
- **Registration.** 00001 D14 and D15 stay in force. Development and standalone both register Worker on every start, and API waits for it.

### D10 — Development uses ports 4380 to 4389

The operator chose these on 2026-12-27.

| Port          | Service                                      |
| ------------- | -------------------------------------------- |
| 4380          | Caddy, the only one a browser or tunnel uses |
| 4381 to 4384  | API, Auth, Web, and Worker                   |
| 4385          | PostgreSQL                                   |
| 4386 and 4387 | Restate's ingress and admin API              |
| 4388 and 4389 | Kept for RustFS's API and console            |

They avoid the ports other development servers commonly use, and macOS's range for outgoing connections. RustFS's two stay closed until something outside Docker uses it.

If several checkouts must run at once, the next block starts at 4390.

Standalone keeps its ports. Restate remembers the address of the Worker that each run started on, so moving Worker from 9080 could strand an installation's runs in flight.

### D11 — `pnpm dev` stops before it starts anything it would break

The operator chose both checks on 2026-12-27, after meeting both problems. They run first, before the script installs, generates, or starts anything.

- **An `.env` in the root.** D4 left its removal to the README. A checkout that had run the main Compose stack still had one, and its `WEB_URL` won over the schema's. Development started, but Web called `localhost:3000`, and signing in failed with only "Failed to fetch". The script stops and does not remove the file, because it holds the old stack's `CREDENTIALS_KEY`.
- **Port 4380 in use.** A second `pnpm dev` in one checkout has the same Compose project, per D6. It cannot take the ports, and when it exits it stops the containers that the first copy uses. The first copy then has no database. The script checks `localhost`, so it also finds another server on `::1` that a browser would open instead.

  The check sees a first copy only while its Caddy listens. It misses a second start while the first is still installing, downloading images, or preparing the database, and while the first is stopping its containers. Starting again recovers, and no data is lost. A lock held from the first line to the last would close the gap, but it would be one more mechanism for a mistake that is rare and easy to undo.
