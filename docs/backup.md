# Backup and restore

These commands back up the bundled services in `infra/standalone/compose.yaml`. They stop the installation while copying its volumes. They do not cover an external PostgreSQL server or Restate, or `pnpm dev`.

Keep these six volumes together:

| Volume | What it holds |
| --- | --- |
| `postgres` | Accounts, organizations, writing, publications, attempts and activity |
| `postgres-secrets` | The password the PostgreSQL server was created with |
| `data` | App database passwords, Auth's secret and `CREDENTIALS_KEY` for channel access |
| `restate` | Execution journals and registrations |
| `rustfs` | Object bytes |
| `rustfs-secrets` | Credentials for RustFS |

RustFS is not used by publishing yet. Preserve it anyway, so a backup does not silently discard objects. Keeping Restate avoids relying on a separate recovery command to re-drive work in flight. The current Worker has no `recover` command, although [00003 D9](pipelines/00003-scheduling-recovery/spec.md) describes one.

The backup contains passwords and channel access. Keep it private and encrypt any off-host copy. Keep the deployment's HTTPS proxy settings separately too.

## Back up

Run from the repository root in Bash, with Docker running. Use the committed checkout from which the running images were built. Keep custom settings in `infra/standalone/.env`; exported overrides must be saved there first. The commands also save the resolved configuration for comparison during recovery.

Set `project` to the installation's Compose project name. The default is `pipewhere-standalone`. Do not upgrade or rebuild during the backup.

The `compose` function below uses the default Compose file. If your installation uses an override, include it in that function too.

```bash
set -euo pipefail
umask 077
project=pipewhere-standalone
backup_dir="$HOME/postwhere-backups/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$HOME/postwhere-backups"
mkdir "$backup_dir"
compose() { docker compose -p "$project" -f infra/standalone/compose.yaml "$@"; }

git rev-parse HEAD > "$backup_dir/revision"
git archive --format=tar -o "$backup_dir/source.tar" HEAD
compose config > "$backup_dir/resolved-compose.yaml"
if [ -f infra/standalone/.env ]; then
  cp infra/standalone/.env "$backup_dir/standalone.env"
fi

compose stop -t 60 app
compose stop -t 60
test -z "$(compose ps --status running -q)"

for volume in postgres postgres-secrets data restate rustfs rustfs-secrets; do
  docker volume inspect "${project}_${volume}" > /dev/null
  docker run --rm --network none \
    --mount "type=volume,src=${project}_${volume},dst=/volume,readonly" \
    --mount "type=bind,src=$backup_dir,dst=/backup" \
    --entrypoint tar postgres:18.6 \
    --numeric-owner -czpf "/backup/$volume.tar.gz" -C /volume .
done

for service in app postgres restate rustfs; do
  container=$(compose ps -aq "$service")
  image=$(docker inspect --format '{{.Image}}' "$container")
  docker tag "$image" "postwhere-snapshot-$service:restore"
done
docker image save -o "$backup_dir/images.tar" \
  postwhere-snapshot-app:restore postwhere-snapshot-postgres:restore \
  postwhere-snapshot-restate:restore postwhere-snapshot-rustfs:restore

cat > "$backup_dir/images.compose.yaml" <<'YAML'
services:
  app:
    image: postwhere-snapshot-app:restore
  postgres:
    image: postwhere-snapshot-postgres:restore
  secrets:
    image: postwhere-snapshot-postgres:restore
  restate:
    image: postwhere-snapshot-restate:restore
  rustfs:
    image: postwhere-snapshot-rustfs:restore
YAML

(cd "$backup_dir" && shasum -a 256 ./*.tar.gz images.tar source.tar \
  revision resolved-compose.yaml images.compose.yaml > SHA256SUMS)
if [ -f "$backup_dir/standalone.env" ]; then
  (cd "$backup_dir" && shasum -a 256 standalone.env >> SHA256SUMS)
fi
(cd "$backup_dir" && shasum -a 256 -c SHA256SUMS)

compose up -d --no-build --wait --wait-timeout 180
```

If a command fails after stopping, the installation stays stopped. Fix the backup failure, or run the final `compose up` command to resume it. Copy the completed backup directory to another device. Keeping it only on the Docker host does not cover losing that host.

This method takes downtime proportional to the volume sizes and image archive. Choose a quiet posting window: scheduled publications may go out late, or fail if their deadline passes while the stack is stopped. It favors a simple, consistent snapshot over a live backup. A PostgreSQL volume copied this way must use the saved PostgreSQL image when restored; this is not a database upgrade procedure.

## Restore into a fresh installation

Keep the old installation stopped during recovery. Running two copies can publish the same scheduled work twice. Use a machine with the same CPU architecture and Docker's Linux containers. The saved images provide the exact app, PostgreSQL, Restate and RustFS versions.

Set `backup_dir` to an absolute path. Use a new directory and a Compose project that has never held an installation. These commands refuse existing volumes and refuse to extract into a nonempty volume. Restore the volumes before creating containers: Docker can populate an empty volume from its image when a container is created. RustFS 1.0.3 includes `.rustfs` directories this way.

```bash
set -euo pipefail
umask 077
backup_dir=/absolute/path/to/backup
restore_dir="$HOME/postwhere-restored"
project=pipewhere-restore

(cd "$backup_dir" && shasum -a 256 -c SHA256SUMS)
mkdir "$restore_dir"
tar -xpf "$backup_dir/source.tar" -C "$restore_dir"
cd "$restore_dir"
if [ -f "$backup_dir/standalone.env" ]; then
  cp "$backup_dir/standalone.env" infra/standalone/.env
fi
docker image load -i "$backup_dir/images.tar"
compose() {
  docker compose -p "$project" -f infra/standalone/compose.yaml \
    -f "$backup_dir/images.compose.yaml" "$@"
}

test -z "$(compose ps -aq)"
for volume in postgres postgres-secrets data restate rustfs rustfs-secrets; do
  if docker volume inspect "${project}_${volume}" > /dev/null 2>&1; then
    echo "Refusing existing volume: ${project}_${volume}" >&2
    exit 1
  fi
done
for volume in postgres postgres-secrets data restate rustfs rustfs-secrets; do
  docker volume create --label "com.docker.compose.project=$project" \
    --label "com.docker.compose.volume=$volume" "${project}_${volume}" > /dev/null
  docker volume inspect "${project}_${volume}" > /dev/null
  docker run --rm --network none \
    --mount "type=volume,src=${project}_${volume},dst=/volume" \
    --mount "type=bind,src=$backup_dir,dst=/backup,readonly" \
    --entrypoint sh postwhere-snapshot-postgres:restore -ec \
    '[ -z "$(ls -A /volume)" ]; tar --numeric-owner -xzpf "/backup/$1.tar.gz" -C /volume' \
    sh "$volume"
done

compose create --no-build
compose up -d --no-build --wait --wait-timeout 180 postgres restate rustfs
compose exec -T postgres psql -X -U postgres -d pipewhere -c \
  "SELECT id, channel_id, state, planned_at, body FROM pipewhere.publication
   WHERE state IN ('scheduled', 'preparing', 'publishing', 'outcome_unknown')
   ORDER BY planned_at;"
```

**Reconcile before starting the app.** A snapshot cannot know about posts sent after it was taken. Compare its unfinished publications with the native accounts and the old installation's records. Include publications whose time was changed after the backup. If any could already have gone live, leave the app stopped and plan how to reconcile them first. Starting it can send restored scheduled work immediately. This guide does not provide an automatic way to settle those newer outcomes.

Compare the restored settings with `resolved-compose.yaml`. Keep the original address where possible, so sign-in and provider callbacks still use the expected address. If the snapshot is safe to resume:

```bash
compose up -d --no-build --wait --wait-timeout 180
curl -fsS http://localhost:3000/ > /dev/null
curl -fsS http://localhost:3000/api/auth/ok
curl -fsS http://localhost:3000/v1/openapi.json > /dev/null
```

Sign in with the original account. Check organizations, drafts, tags, schedules, recorded posts, history and channel status. Check scheduler status and any overdue work. A healthy container alone does not prove that the data or channel access survived.

Keep using the image override on later Compose commands, including backups, until you intentionally upgrade. The source archive contains no Git metadata. Use a Git checkout at the saved revision before taking the next backup. Do not use `down --volumes` on an installation whose data you need.

## Restore test

Tested on 2026-12-31, using source revision [074946c](https://github.com/mempipe/postwhere/commit/074946c84e7ef6f950fcaa9c19a34c83647e560f). The standalone app was rebuilt from that checkout. The environment was Darwin 27 arm64, Docker Engine 29.9.2 with Linux containers, and Compose 5.6.1. The bundled images were PostgreSQL 18.6, Restate 1.7.13 and RustFS 1.0.3.

The drill used two disposable Compose projects on the same Docker host. It saved all six stopped volumes, the images and the source archive. It then deleted the original containers and volumes. Recovery loaded the saved images and extracted the source archive into another directory. It restored the volumes before creating containers, and inspected PostgreSQL before starting the app. All 40 smoke checks passed.

The fixtures were:

- An account and organization, and a draft named `Backup draft` tagged `Restore` and `Tutorial`.
- A publication and a manual reminder scheduled for `2099-01-01T09:00:00Z`.
- A manual record, a failed publication, and an unknown outcome seeded directly in SQL with its ended attempt.
- An encrypted synthetic Mastodon token for `backup.invalid`.
- An S3 object at `backup-check/object.txt` containing `Postwhere restore fixture` and a newline.

Verified through the actual Auth, API, Worker, Restate and RustFS services:

- The original account signed in again and retained its organization membership.
- All five list responses matched: drafts, publications, reminders, manual records and tags.
- Content, publications, attempts, activity, reminders, manual records and encrypted channel rows matched their saved values. The secret files matched byte for byte.
- Restate retained the completed invocation's id and outcome.
- RustFS returned the original object through an authenticated S3 request using its original credentials.
- Existing publications gained no attempts during a 12-second observation after startup, spanning at least two scheduler polls.
- A new publication ran after restore. Worker decrypted the original synthetic token and reached the expected `could not reach backup.invalid` failure. Before backup, the same check had passed. No public post was sent.

The documented `shasum -a 256 -c SHA256SUMS` command passed too. The Bash blocks passed `bash -n`, and the Markdown passed `pnpm exec oxfmt --check README.md docs/backup.md`. No application code changed, so no new unit tests were added. The integration drill exercised recovery instead.

Not verified: a live provider accepting a restored token, a provider call interrupted in flight, reconciliation with posts sent after the snapshot, custom `.env` settings, external infrastructure, another CPU architecture, or a large installation. The unknown-outcome fixture checks preservation, not crash recovery. No browser interaction was tested; sign-in and list checks used HTTP. The disposable containers, volumes and backup archives were removed after verification. Build images remain cached locally.
