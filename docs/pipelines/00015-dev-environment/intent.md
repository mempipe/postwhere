---
status: approved
---

# Intent 00015 — A development environment that matches standalone

## Problem

Postwhere has no development mode. The main Compose stack runs built images, so a change to any service needs its image built again before it can be seen. A first build compiles two Rust services, which took over 30 minutes on the builder's machine.

The main Compose stack also differs from standalone, the setup an operator hosts:

- It gives Web, Auth, and API a port each. Standalone serves all three at one address, behind Caddy.
- It defines the services' start order in its own file. Standalone defines the same order again.
- A tunnel to it needs three public addresses. A tunnel to standalone needs one. Connecting a Threads account needs an HTTPS address, so a developer working on it needs a tunnel.

A problem in the shared address, the routing, or the start order can therefore stay hidden until standalone runs.

Adding a development mode beside both would leave three ways to run Postwhere to maintain and explain.

## Proposed outcome

Two ways to run Postwhere remain, with the same layout:

- **Development** runs the servers from source, directly on the developer's machine.
- **Standalone** runs the same servers, built, in one container. It is the production setup.

The main Compose stack is retired.

This is true when:

- With the tools the README names installed, one command starts everything from a fresh clone. A new person signs up at one address, creates an organization, and a publication runs through Worker and Restate to its outcome.
- A saved change to Web, Auth, API, or Worker takes effect without building an image or running another command. After a change to Worker's handlers, the next publication runs on the new code.
- Development and standalone use the same routing rules and the same start order, each defined once.
- An HTTPS tunnel that forwards one port works with either, by setting `WEB_URL` alone. A person can sign in and open their organization through it.
- Stopping and starting development keeps its data.
- The main Compose stack is gone. The README explains development and standalone, and nothing in the repository still depends on the old stack.

## Affected users and systems

Developers and agents working on Postwhere, and anyone running the main Compose stack today; the repository's setup files, its tests, and the README.

## Constraints

- In development, process-compose runs Web, Auth, API, Worker, and Caddy on the machine itself, not in containers. Caddy sits in front, as in standalone. Only PostgreSQL, Restate, and RustFS run in Docker. The operator chose this on 2026-12-27.
- The main Compose stack is retired last, once development meets the outcomes above. No one has data in it that must move to standalone.
- Development has to work on macOS. Linux is not needed for now.
- The services and their boundaries in [infrastructure D1](../00001-infrastructure/spec.md) do not change.
- Hosting with a subdomain for each service stays possible through configuration, per [public addresses D1](../00014-public-addresses/spec.md). Postwhere stops shipping a stack for it.
- Development is reachable only from the developer's own machine, unless they point a tunnel at it. Worker does not check who calls it.
- Postwhere works with any tunnel that forwards an HTTPS address to a local port. Running or configuring one is out of scope.
- Making a public address safe for strangers, including [#67](https://github.com/mempipe/postwhere/issues/67), is out of scope.
- Connecting a real Threads account belongs to [intent 00008](../00008-threads-delivery/intent.md), and does not wait for this pipeline.

## Open questions

- How does development get its secrets without a default that a hosted deployment could end up using?
