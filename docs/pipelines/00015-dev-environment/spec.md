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

Proposed: awaiting operator approval.

Starting development runs a script first. It generates each secret that its `.env.local` does not have yet, and never replaces one that is there. It then checks every app's settings, so a mistake stops development before any server starts. A fresh clone therefore starts with one command, as the intent asks. The Threads app's id and secret are optional, and the developer adds them by hand.

varlock can generate a value itself, with `cache(randomHex())`. That was rejected because the value would live in varlock's own cache, which `varlock cache` can clear. Losing `CREDENTIALS_KEY` means connecting every channel again. Losing PostgreSQL's password locks development out of its own data. A file in the checkout can be seen and backed up.

### D3 — varlock is a development tool, and sends no telemetry

Proposed: awaiting operator approval.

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
