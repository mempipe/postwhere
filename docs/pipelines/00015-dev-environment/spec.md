# Spec 00015 — A development environment that matches standalone

## Decisions

### D1 — varlock checks development's settings against a schema, and scripts help fill them in

This answers the open question "How does development get its secrets without a default that a hosted deployment could end up using?"

The operator chose [varlock](https://varlock.dev) on 2026-12-27, with scripts to help.

- A committed `.env.schema` lists each setting, with its type, whether it is required, and whether it is secret. It holds no secret's value.
- The values live in `.env.local`, which Git ignores.
- `varlock run` starts development. When a required secret is missing or malformed, it names the setting and starts nothing.

So a secret has no default anywhere in the repository, as [infrastructure D7](../00001-infrastructure/spec.md) requires. Standalone reads neither file. It generates its own secrets in its own volume, per [standalone D3](../00013-standalone-image/spec.md).

These were checked with varlock 1.26.0 on macOS, on a schema with one required secret that had to be 64 hex characters:

- With the secret missing, and with it too short, `varlock run` exited without running the command.
- With it set, the command ran and received it.
- A variable already set in the shell won over the file. So `WEB_URL=https://…` before the command is enough to use a tunnel.

### D2 — A setup script writes each missing secret once

Proposed: awaiting operator approval.

Starting development runs a script first. It generates each secret that `.env.local` does not have yet, and never replaces one that is there. A fresh clone therefore starts with one command, as the intent asks. The Threads app's id and secret are optional, and the developer adds them by hand.

varlock can generate a value itself, with `cache(randomHex())`. That was rejected because the value would live in varlock's own cache, which `varlock cache` can clear. Losing `CREDENTIALS_KEY` means connecting every channel again. Losing PostgreSQL's password locks development out of its own data. A file in the checkout can be seen and backed up.

### D3 — varlock is a development tool, and sends no telemetry

Proposed: awaiting operator approval.

- **Development only.** It is not in the standalone image. The services keep reading plain environment variables, so none of them depends on it.
- **Pinned.** It is a development dependency in the root `package.json`, so `pnpm install` gives everyone the same version.
- **`--inject vars`.** By default, `varlock run` also passes the command one variable that holds every resolved setting, secrets included. This flag leaves it out.
- **Telemetry off.** varlock collects anonymous usage data unless told not to. The repository's own varlock settings turn it off for everyone.

Every server in development receives every secret, unlike standalone, where [standalone D3](../00013-standalone-image/spec.md) gives each only its own. This is tolerated. On a developer's machine the servers run as one user, so splitting the secrets would protect nothing. The cost is that a server that starts relying on another's secret works in development and fails in standalone.
