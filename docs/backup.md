# Backup and restore

This procedure covers the six bundled volumes in `infra/standalone/compose.yaml`. It stops the installation while copying them. It does not cover `pnpm dev`, external services, or changes to the bundled volumes and their mounts.

Recovery rebuilds the saved Git revision through the normal standalone setup. It needs access to that Git repository, image registries and package servers. It does not reproduce byte-identical images or provide offline recovery. Keep the same CPU architecture for these physical database and execution-store backups.

| Volume | What it holds |
| --- | --- |
| `postgres` | Accounts, organizations, writing, publications, attempts and activity |
| `postgres-secrets` | The password the PostgreSQL server was created with |
| `data` | App database passwords, Auth's secret and `CREDENTIALS_KEY` for channel access |
| `restate` | Execution journals and registrations |
| `rustfs` | Object bytes |
| `rustfs-secrets` | Credentials for RustFS |

Keep all six together. Restate holds work in flight. RustFS is not used by publishing yet, but its objects must not silently disappear from a backup.

The backup contains passwords and channel access. Keep it private and encrypt off-host copies. Save the host's HTTPS proxy or tunnel configuration separately.

## Back up

Use Bash, Git, `tar`, `shasum`, `jq` and Docker with Compose. Run from the committed checkout used by the installation. The tracked files must be clean, and the revision must be known on a retained branch at `origin`. Run `git fetch --prune origin` first if your remote-tracking refs are out of date. This also removes refs for deleted branches. Keep that remote history available for recovery. Put exported Postwhere settings into `infra/standalone/.env` before taking the backup.

Set `project` to the installation's existing Compose project name. The default is `pipewhere-standalone`. If you use additional `-f` files, list their paths in `overrides`, in the same order as your deployment command. List any other configuration files they reference in `extra_files`. Use paths relative to the checkout root. The archive preserves their paths and file contents. Copy configuration outside the checkout separately.

Do not upgrade or rebuild during the backup. Choose a quiet posting window: scheduled posts may go out late or fail their deadlines while the stack is stopped. The parentheses run the block in a child shell, so a failure stops the block without closing your terminal.

```bash
(
set -eo pipefail
umask 077
project=pipewhere-standalone
overrides=()
extra_files=()
backup_dir="$HOME/postwhere-backups/$(date -u +%Y%m%dT%H%M%SZ)"
compose_files=(-f infra/standalone/compose.yaml)
for file in "${overrides[@]}"; do compose_files+=(-f "$file"); done
compose() { docker compose -p "$project" "${compose_files[@]}" "$@"; }

if ! git diff --quiet HEAD; then
  echo 'Refusing backup: tracked files changed. Use the deployed committed revision; keep private settings in configuration files.' >&2
  exit 1
fi
if [ -z "$(git branch -r --contains HEAD --list 'origin/*')" ]; then
  echo 'Refusing backup: revision is not known on an origin branch. Push it, or fetch origin to refresh remote-tracking refs.' >&2
  exit 1
fi
mkdir -p "$HOME/postwhere-backups"
mkdir "$backup_dir"
printf 'Backup: %s\n' "$backup_dir"
git rev-parse HEAD > "$backup_dir/revision"
git remote get-url origin > "$backup_dir/repository"
printf '%s\n' "$project" > "$backup_dir/project"
printf '%s\n' "${overrides[@]}" > "$backup_dir/overrides"
compose config > "$backup_dir/resolved-compose.yaml"
settings=()
if [ -f infra/standalone/.env ]; then settings+=(infra/standalone/.env); fi
tar -chpf "$backup_dir/deployment.tar" -T /dev/null \
  "${settings[@]}" "${overrides[@]}" "${extra_files[@]}"
pg_container=$(compose ps -aq postgres)
pg_image=$(docker inspect --format '{{.Image}}' "$pg_container")

compose stop -t 60
running_containers=$(compose ps --status running -q)
if [ -n "$running_containers" ]; then
  echo 'Refusing backup: some containers are still running. Inspect the installation before copying its volumes.' >&2
  exit 1
fi
for volume in postgres postgres-secrets data restate rustfs rustfs-secrets; do
  docker volume inspect "${project}_${volume}" > /dev/null
  docker run --rm --pull=never --network none \
    --mount "type=volume,src=${project}_${volume},dst=/volume,readonly" \
    --entrypoint tar "$pg_image" \
    --numeric-owner -czpf - -C /volume . > "$backup_dir/$volume.tar.gz"
done
(cd "$backup_dir" && shasum -a 256 ./*.tar.gz deployment.tar \
  revision repository project overrides resolved-compose.yaml > SHA256SUMS)
(cd "$backup_dir" && shasum -a 256 -c SHA256SUMS)

compose up -d --no-build --wait --wait-timeout 180
printf 'Backup complete: %s\n' "$backup_dir"
)
```

For a planned move, omit the final `compose up` and leave the original installation stopped. For a routine backup, copy the completed directory to another device. A copy on the Docker host does not cover losing that host.

If copying or checking the archives fails before the final restart, the installation stays stopped. A failed final `compose up --wait` can leave containers running, including Worker. Inspect their state and logs rather than assuming the restart rolled back. Use the original project and Compose arguments with `ps -a`, `logs app` or `stop -t 60` as needed.

From the original checkout, resume with the full command below. Add your original `-p` and extra `-f` arguments if you use them. This command works in a new shell:

```bash
docker compose -f infra/standalone/compose.yaml up -d --no-build --wait --wait-timeout 180
```

For custom arguments, the complete Start and check block also works: use the original checkout as `restore_dir` and the printed partial backup as `backup_dir`.

## Restore on the replacement host

Keep the old installation stopped. Running two copies can publish the same scheduled work twice. Use the saved revision and its infrastructure versions; this is not a database upgrade procedure.

Use a fresh shell without exported Postwhere settings that would override the saved files.

Install Bash, Git, `tar`, `shasum`, `jq` and Docker with Compose on the replacement host too. Set the two absolute paths below. The block creates a private checkout directory so other host users cannot read restored settings, even if individual files were readable inside the old private directory. Its parent must already exist. Use a Docker host where the saved project has no containers or volumes. Recovery keeps the original project name and configuration, so the installation still uses its usual Compose commands afterward.

The block refuses existing target volumes. It restores before creating containers because Docker can copy image contents into an empty volume at container creation. RustFS 1.0.3 contains `.rustfs` directories this way.

```bash
(
set -eo pipefail
umask 022
backup_dir=/absolute/path/to/backup
restore_dir="$HOME/postwhere"
(cd "$backup_dir" && shasum -a 256 -c SHA256SUMS)
project=$(cat "$backup_dir/project")
existing_containers=$(docker ps -aq --filter "label=com.docker.compose.project=$project")
if [ -n "$existing_containers" ]; then
  echo 'Refusing restore: the target project already has containers.' >&2
  exit 1
fi
for volume in postgres postgres-secrets data restate rustfs rustfs-secrets; do
  if docker volume inspect "${project}_${volume}" > /dev/null 2>&1; then
    echo "Refusing existing volume: ${project}_${volume}" >&2
    exit 1
  fi
done
mkdir -m 700 "$restore_dir"
git clone --no-checkout "$(cat "$backup_dir/repository")" "$restore_dir"
git -C "$restore_dir" fetch origin "$(cat "$backup_dir/revision")"
git -C "$restore_dir" checkout --detach "$(cat "$backup_dir/revision")"
cd "$restore_dir"
tar -xpf "$backup_dir/deployment.tar"
compose_files=(-f infra/standalone/compose.yaml)
while IFS= read -r file; do
  if [ -n "$file" ]; then compose_files+=(-f "$file"); fi
done < "$backup_dir/overrides"
compose() { docker compose -p "$project" "${compose_files[@]}" "$@"; }

restored_config=$(mktemp)
trap 'rm -f "$restored_config"' EXIT
compose config > "$restored_config"
diff -u "$backup_dir/resolved-compose.yaml" "$restored_config" || test "$?" -eq 1
compose build app
compose pull postgres restate rustfs
pg_image=$(compose config --format json | jq -r '.services.postgres.image')
for volume in postgres postgres-secrets data restate rustfs rustfs-secrets; do
  docker volume create --label "com.docker.compose.project=$project" \
    --label "com.docker.compose.volume=$volume" "${project}_${volume}" > /dev/null
  docker run --rm -i --pull=never --network none \
    --mount "type=volume,src=${project}_${volume},dst=/volume" \
    --entrypoint sh "$pg_image" -ec \
    '[ -z "$(ls -A /volume)" ]; tar --numeric-owner -xzpf - -C /volume' \
    < "$backup_dir/$volume.tar.gz"
done
compose up -d --no-build --wait --wait-timeout 180 postgres restate rustfs
compose exec -T postgres psql -X -U postgres -d pipewhere -c \
  "SELECT o.id AS organization_id, o.name AS organization, u.email AS saved_owner_email
   FROM auth.organization o
   LEFT JOIN auth.member m ON m.\"organizationId\" = o.id
     AND 'owner' = ANY(string_to_array(m.role, ','))
   LEFT JOIN auth.\"user\" u ON u.id = m.\"userId\"
   ORDER BY o.name, o.id, u.email;
   SELECT o.id AS organization_id, o.name AS organization, p.id,
          c.provider, COALESCE(c.handle, c.id) AS account, p.state,
          p.planned_at, p.planned_at + p.tolerance_seconds * interval '1 second' AS deadline,
          p.body
   FROM pipewhere.publication p JOIN pipewhere.channel c ON c.id = p.channel_id
   JOIN auth.organization o ON o.id = p.organization_id
   WHERE p.state NOT IN ('published', 'cancelled')
   ORDER BY p.planned_at, p.id;"
)
```

Review the configuration differences. Changed checkout paths are expected; changed ports or settings need checking before startup. Do not publish the output: differences can contain secrets. Source files use ordinary readable permissions for the image's unprivileged services; extracted private files retain their archived permissions.

Arrange reconciliation with verified current organization owners. The host operator's account may have no membership or authority in an organization. The first table shows owners in the snapshot; confirm current authority through contacts and records outside the snapshot. A transferred ownership may need the manual repair below.

Restricted startup does not require an owner from a dormant organization. It does require a safe plan for every unsafe scheduled publication: an authorized participant can cancel it in time, or the app stays stopped until its deadline passes. If an owner is unavailable or needs access repair, include that delay when deciding whether cancellation is possible. Normal access stays blocked until every organization's access changes have been reconciled.

Restore the HTTPS proxy or tunnel configuration with access restricted to the operator's administration device and the participating owners' devices. Keep the original public address so sign-in and callbacks use the expected origin, but keep everyone else and all automations blocked at the network access rule. Do not use an allow rule that also admits other members through a shared proxy or NAT. Test from an excluded member's connection that access is denied before starting the app. Keep this restriction until reconciliation is complete; asking teammates to wait is not an access control.

If a restore fails, keep the app stopped. To start over, remove only that new project's containers and six target volumes, and the new checkout directory, then rerun the block. Never remove the original installation or its backup. Do not run `down --volumes` against an installation whose data you need.

## Reconcile before reopening access

A snapshot cannot contain later publications, cancellations or edits. For every printed row, check the destination account, recovered records and the people who schedule posts. Confirm that the destination, text and time are still wanted exactly as printed. Absence from the destination account does not mean a post is still wanted. Treat an unconfirmed, withdrawn, changed or already-live version as unsafe. A restored approval request or failed publication may also have gone live afterward.

Use this sequence:

1. Identify unsafe `scheduled` or `preparing` publications. Keep the app stopped while any is due and its deadline has not passed. After its deadline, Worker fails it without starting a provider commit. Tolerance defaults to 30 minutes, but use the printed deadline: each publication keeps its own tolerance, up to 24 hours.
2. For an unsafe future publication, allow time to start the app, sign in and cancel it before its planned time. If that margin is uncertain, keep the app stopped until its deadline passes too. Do not start while an unreconciled future publication could become due during startup.
3. Start the app with access restricted to the operator and participating owners, once that condition is satisfied. Verify each owner's sign-in and access immediately. If the snapshot lost an ownership transfer, use the manual repair below. Stop again if recovery cannot finish before unsafe work becomes due. Each owner cancels their organization's unsafe future versions before their times. Create any corrected replacement after reconciliation. Do not approve or retry a restored publication until its intent and destination account have been checked.
4. Cancel every unsafe `awaiting_approval` publication before reopening access, including withdrawn, changed, unconfirmed and already-live versions. This applies even when its planned time is in the past. Leave an already-live `failed` publication alone; do not retry it. Record the live post by hand if it is missing from history. Resolve `outcome_unknown` through Web after checking the account, using the live link if it was published.
5. Have organization owners reapply access changes made since the snapshot: members, roles, invitations and API-key revocations. Check reminders against posts published by hand, including reminders people withdrew or changed. Ask about new plans absent from the snapshot and recreate them only after checking the destination accounts.
6. When reconciliation is complete, reopen normal proxy or tunnel access and tell teammates they can resume approvals and retries.

This uses the existing deadline and human recovery controls. It does not automatically reconstruct actions lost after the snapshot. A provider commit already in flight may become `outcome_unknown`; its deadline does not establish whether it published.

### Repair ownership lost after the snapshot

During recovery, the host operator may manually restore a verified current owner's membership. This is an exceptional repair of restored data. It does not give the operator an application role or change normal owner permissions.

Verify the person and the ownership transfer through records and contacts outside the snapshot. An email address alone is insufficient: this installation does not verify email ownership. Agree on the exact organization id and the person's account id. Record the evidence and the repair privately.

If their account is absent, let the person create it through Web under the restricted access rule. First satisfy the deadline conditions above: using Web requires starting the app and Worker together. Stop the app again before changing memberships. The same person must confirm the new account is theirs outside Postwhere before it receives owner access.

Use the saved paths to list account ids after any new account has been created. Check the person's account against this private output:

```bash
(
set -eo pipefail
backup_dir=/absolute/path/to/backup
restore_dir="$HOME/postwhere"
cd "$restore_dir"
project=$(cat "$backup_dir/project")
compose_files=(-f infra/standalone/compose.yaml)
while IFS= read -r file; do
  if [ -n "$file" ]; then compose_files+=(-f "$file"); fi
done < "$backup_dir/overrides"
docker compose -p "$project" "${compose_files[@]}" exec -T postgres \
  psql -X -v ON_ERROR_STOP=1 -U postgres -d pipewhere \
  -c 'SELECT id, email FROM auth."user" ORDER BY email;'
)
```

Use the paths from the restore. Set the two ids to the verified organization and account. The block stops the app, refuses unknown ids, promotes an existing membership or inserts a missing one, and leaves the app stopped. It runs the id generator from the app image already built during restore, without building or pulling images. It does not change other organizations or remove former owners.

The image lookup prints Compose's build definition to obtain the image name. It does not run a build.

```bash
(
set -eo pipefail
backup_dir=/absolute/path/to/backup
restore_dir="$HOME/postwhere"
organization_id=org_replace_with_verified_id
owner_user_id=usr_replace_with_verified_id
cd "$restore_dir"
project=$(cat "$backup_dir/project")
compose_files=(-f infra/standalone/compose.yaml)
while IFS= read -r file; do
  if [ -n "$file" ]; then compose_files+=(-f "$file"); fi
done < "$backup_dir/overrides"
compose() { docker compose -p "$project" "${compose_files[@]}" "$@"; }
compose stop -t 60 app
psql() {
  compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U postgres -d pipewhere \
    -v organization_id="$organization_id" -v owner_user_id="$owner_user_id" "$@"
}
ids_exist=$(printf '%s\n' "
SELECT EXISTS (SELECT 1 FROM auth.organization WHERE id = :'organization_id')
   AND EXISTS (SELECT 1 FROM auth.\"user\" WHERE id = :'owner_user_id');
" | psql -At)
if [ "$ids_exist" != t ]; then
  echo 'Refusing repair: unknown organization or account; no membership changed.' >&2
  exit 1
fi
app_image=$(compose build --print app | jq -er '.target.app.tags[0]')
member_id=$(docker run --rm --pull=never --network none --entrypoint node "$app_image" --input-type=module -e \
  "import { generateAuthId } from '/opt/postwhere/auth/apps/auth/src/ids.ts'; console.log(generateAuthId({ model: 'member' }));")
printf '%s\n' "
BEGIN;
INSERT INTO auth.member (id, \"organizationId\", \"userId\", role, \"createdAt\")
SELECT :'member_id', :'organization_id', :'owner_user_id', 'owner', now()
WHERE NOT EXISTS (
  SELECT 1 FROM auth.member
  WHERE \"organizationId\" = :'organization_id' AND \"userId\" = :'owner_user_id'
);
UPDATE auth.member SET role = 'owner'
WHERE \"organizationId\" = :'organization_id' AND \"userId\" = :'owner_user_id'
RETURNING id, \"organizationId\", \"userId\", role;
COMMIT;
" | psql -v member_id="$member_id"
)
```

Restart under restricted access with Start and check. Have the verified owner confirm their role, then reapply the organization's actual members, roles, invitations and revoked keys. Remove former owners' access where appropriate. Keep normal access blocked until those changes and publication reconciliation are complete.

## Start and check

Keep the restricted reconciliation access in place. Use the same paths as in the restore block. Set `probe_url` to the restored local HTTP address, including the port from any saved override. This block is complete and can run in a new Bash shell:

```bash
(
set -eo pipefail
backup_dir=/absolute/path/to/backup
restore_dir="$HOME/postwhere"
probe_url=http://127.0.0.1:3000
cd "$restore_dir"
project=$(cat "$backup_dir/project")
compose_files=(-f infra/standalone/compose.yaml)
while IFS= read -r file; do
  if [ -n "$file" ]; then compose_files+=(-f "$file"); fi
done < "$backup_dir/overrides"
docker compose -p "$project" "${compose_files[@]}" up -d --no-build --wait --wait-timeout 180
curl -fsS "$probe_url/" > /dev/null
curl -fsS "$probe_url/api/auth/ok"
curl -fsS "$probe_url/v1/openapi.json" > /dev/null
)
```

If any command in Start and check fails, the app and Worker may still be running. Keep access restricted and stop the app while investigating. This complete block uses the saved deployment settings and leaves the infrastructure available for inspection:

```bash
(
set -eo pipefail
backup_dir=/absolute/path/to/backup
restore_dir="$HOME/postwhere"
cd "$restore_dir"
project=$(cat "$backup_dir/project")
compose_files=(-f infra/standalone/compose.yaml)
while IFS= read -r file; do
  if [ -n "$file" ]; then compose_files+=(-f "$file"); fi
done < "$backup_dir/overrides"
docker compose -p "$project" "${compose_files[@]}" stop -t 60 app
)
```

After fixing a startup failure, rerun Start and check. Once it succeeds, sign in with the original account. Check organizations, drafts, tags, schedules, recorded posts, history and channel status. Check scheduler status and overdue work. A healthy container alone does not prove the data or channel access survived.

Future backups use this Git checkout and the original project name and override files. There is no restore-specific image configuration to retain. Changing settings, logs and removal use the usual standalone commands, with the same custom arguments you used before recovery. When intentionally upgrading, switch from the detached saved revision to the branch or release you want before rebuilding.

## Verification

Tested on 2026-12-31 with source revision [f16f9aa](https://github.com/mempipe/postwhere/commit/f16f9aa9421087d858d58bf7869462c253cca53a), Darwin 27 arm64, Bash 5.3.20, Docker Engine 29.9.2 and Compose 5.6.1. The infrastructure versions were PostgreSQL 18.6, Restate 1.7.13 and RustFS 1.0.3. Build caches were available; a fully cold rebuild was not measured.

The disposable drill used a custom port, `.env`, an untracked Compose override and an extra configuration file. It backed up all six volumes, deleted the source containers and volumes, cloned the saved revision from its remote, rebuilt it, and restored the original project and configuration. All 43 integration checks passed. The small fixture's backup occupied about 7.1 MiB; this is not a size estimate for a production installation.

The fixtures included tagged writing, a manual reminder and record, failed and future publications, a synthetic encrypted Mastodon token, and a RustFS object. Approval and unknown-outcome states were seeded in SQL. Before app startup, a restored publication's time was moved into the past to simulate an expired deadline.

Verified:

- Stored content, publications, attempts, activity, reminders, manual records and encrypted channel rows matched before app startup. Secret files matched byte for byte.
- The original account signed in and retained its organization membership. Saved address settings, override paths and the extra file survived.
- Restate retained the old execution ids and outcomes. RustFS served the fixture object using its original credentials.
- Expired work failed before a provider commit. Future duplicates and old approval requests were cancelled. An unknown outcome was resolved using a live-link fixture. An already-live failed publication was left without another attempt.
- A new publication ran through Worker and Restate after recovery. Worker decrypted the original synthetic token, then reached the expected unreachable-host failure at `backup.invalid`. No public post was sent.
- Another backup from the restored checkout kept the project, records and runtime image. It needed no restore-specific image configuration.
- Corrupted checksums and an existing target installation were refused before cloning. The configuration archive and override reader also worked with no `.env` or overrides.

Further targeted checks verified digest-pinned PostgreSQL selection, explanatory refusals for changed or unpublished source, configuration differences without aborting, and failure propagation from a container-state query.

A focused restore drill used source revision `0cdc239` and passed 27 checks for the manual ownership repair and withdrawn approvals. It backed up before an ownership transfer, key revocation and approval withdrawal, then restored the stale records. The repaired owner could revoke the key and remove the former owner. Unknown account or organization ids were refused without changes. Repeating a repair kept one membership. An account created after recovery received a missing membership and could perform an owner-only action. Cancelling the withdrawn approval made another approval return 409 and left it with no Worker attempt.

Targeted checks also verified id generation from default, custom and compatibility-mode app images with unbuildable source files. The standalone account lookup worked. A failed readiness wait left the app running and answering Auth requests; the recovery stop block then stopped the app while keeping PostgreSQL available.

Not verified: live-provider acceptance, a provider call interrupted in flight, reconciliation against real native accounts, a move between two hosts, external infrastructure, another CPU architecture, a fully cold build, or a large installation. Access restrictions were checked with a disposable local proxy, not the production HTTPS gateway. Sign-in and recovery actions were exercised through HTTP; no browser interaction was tested.
