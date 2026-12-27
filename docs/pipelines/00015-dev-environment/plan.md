# Plan 00015 — A development environment that matches standalone

- [x] `infra/process-compose.yaml`: the order and restarts both setups share, with a file for each setup merged over it. D5.
- [x] `infra/dev`: the start script, what each process runs, and the ports PostgreSQL and Restate open. D2, D6, D8.
- [x] `.env.schema` in the root and in each app, and varlock pinned with its telemetry off. D1, D3, D4.
- [x] `LISTEN_HOST` in Auth, API, and Worker. D7.
- [x] Development on ports 4380 to 4387, with standalone's unchanged. D10.
- [x] Web accepts `next dev`'s own requests from `WEB_URL`'s host, so a tunnel works.
- [x] README: how to run development, use a tunnel with either setup, and connect Threads in development.
- [x] The main Compose stack is gone, per D9: `compose.yaml`, `.env.example`, and every message, test, comment, and README section that pointed to them. Worker's tests read Restate's image from standalone's Compose file.
- [x] `pnpm dev` stops with a reason when the root has an `.env`, or when port 4380 is in use. D11.

## Verified

On 2026-12-27, on macOS 27.0.1 on Apple silicon, with process-compose 1.130.0, Caddy 2.11.9, Compose 5.6.1, and varlock 1.26.0. The outcomes are the intent's.

- **One command from a fresh clone.** `git clone`, then `pnpm dev`, with no other step. It was up in 49 seconds. pnpm's packages, Rust's crates, and the Docker images were already downloaded, so a new machine takes longer. With `curl` at `http://localhost:8080`, a new person signed up, created an organization, and read it through API. A publication ran through Worker and Restate to `failed`, because its channel had no access. A later start of a built checkout takes about 10 seconds.
- **Saved changes,** each edited and undone while `pnpm dev` ran:
  - Auth took 2 seconds, Web 1 second, and API and Worker 8 seconds.
  - After a change to a Worker handler's message, the next publication failed with the new message. A new handler appeared in Restate.
  - During a compile error, Web and Auth answered and API did not. Fixing the error brought API back in 7 seconds.
- **One definition.** `infra/standalone/check.sh` passed on fresh volumes with the shared start order. In that image, on process-compose 1.124.0, a failed one-off step still stopped the container.
- **`WEB_URL` alone, in development.** Behind a local HTTPS proxy that forwarded one port, headless Chrome signed in and opened the organization, and a saved change to Web appeared without a page reload.
- **`WEB_URL` alone, in standalone.** Behind the same kind of proxy, `curl` signed up, created an organization, read it through API, and ran a publication to its outcome.
- **Ports 4380 to 4387.** The checks above ran on development's first ports. After the move, `pnpm dev` on the same data signed in, ran a publication to its outcome, and came back after a saved change to Worker. `infra/standalone/check.sh` passed again, started at the same moment as development.
- **The main stack is gone.** With `compose.yaml` and `.env.example` deleted, `pnpm dev` started and `infra/standalone/check.sh` passed. A search of the repository outside `docs/pipelines` finds nothing that still uses either file.
- **Data.** The account, organization, and publications were there after several stops and starts.
- **Only this machine.** `lsof` showed every port on `127.0.0.1`.
- **Stopping.** Ctrl-C in a terminal, and `SIGTERM` without one, each stopped every server and container. PostgreSQL shut down cleanly.
- **Starts that would break something.** `infra/dev/start.sh`, in a throwaway copy with a stand-in for pnpm, stopped with its reason when the root had an `.env`, when a running `pnpm dev` held port 4380, and, with the check moved to a spare port, when a server listened only on `::1`. The running one kept answering. With neither, and with only an `.env.local`, it went on to `pnpm install`.
- **Bad settings.** A malformed `CREDENTIALS_KEY` stopped `pnpm dev` before any container started, and the message named it.
- **Tests.** `pnpm --filter @postwhere/auth test`, Web's and MCP's tests, `pnpm -r typecheck`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo fmt --check` passed. `cargo test --workspace` passed 174 of 175. This machine has no `psql`, so the tests ran it inside the test server's container.

The test that failed is `an_instance_that_never_answers_the_connection_refuses`. It needs the kernel to ignore a connection to a full queue, and macOS 27.0.1 resets it instead. A short Python script that uses only sockets shows the same, so this pipeline's changes are not the cause.

## Not verified

- A real tunnel, with either setup. A local HTTPS proxy stood in for one.
- Standalone behind an HTTPS address in a browser. Only `curl` was used.
- A machine with nothing downloaded or installed yet.
- Linux, which the intent does not need for now.
- A Threads connection from development. It belongs to 00008.
