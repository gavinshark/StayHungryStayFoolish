#!/usr/bin/env bash
set -euo pipefail
umask 077

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
state_file="$script_dir/docker-ssh-state.json"
auth_container=stayhungrystayfoolish-orca-codex-login
recipe_label=dev.orca.recipe=stayhungrystayfoolish-docker-ssh
ssh_user=orca

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

state_value() {
  jq -er --arg key "$1" '.[$key]' "$state_file"
}

require_managed_container() {
  local actual_label
  actual_label=$(docker container inspect --format '{{ index .Config.Labels "dev.orca.recipe" }}' "$1")
  [[ "$actual_label" == "${recipe_label#*=}" ]] || fail "Unexpected Docker container: $1"
}

build_base() {
  docker build --build-arg "NODE_IMAGE=${ORCA_DOCKER_NODE_IMAGE:-node:24-bookworm-slim}" \
    --tag "$(state_value baseImage)" --file "$script_dir/Dockerfile" "$script_dir" >&2
}

start_auth() {
  if docker container inspect "$auth_container" >/dev/null 2>&1; then
    require_managed_container "$auth_container"
    docker start "$auth_container" >&2
  else
    docker run --detach --init --name "$auth_container" --label "$recipe_label" \
      --entrypoint /bin/sleep "$(state_value baseImage)" infinity >&2
  fi
  printf 'Run from a terminal: docker exec -it -u orca -e HOME=/home/orca %s codex login --device-auth\n' \
    "$auth_container" >&2
}

snapshot_auth() {
  require_managed_container "$auth_container"
  docker exec --user "$ssh_user" --env HOME=/home/orca "$auth_container" codex login status >&2
  docker commit \
    --change='ENTRYPOINT ["/usr/local/bin/orca-docker-ssh-entrypoint"]' --change='CMD []' \
    "$auth_container" "$(state_value authImage)" >&2
  docker rm -f "$auth_container" >&2
}

set_instance_paths() {
  local instance_id=$1
  [[ "$instance_id" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || fail "Missing or invalid Orca instance ID"
  container="orca-stayhungrystayfoolish-$instance_id"
  # The common Git directory keeps all workspace keys outside the tracked files.
  instance_dir="$(git rev-parse --path-format=absolute --git-common-dir)/orca-docker-ssh/$container"
  identity="$instance_dir/id_ed25519"
  host_record="$instance_dir/host.json"
}

checkout_repo() {
  local resource=$1 repo_url repo_ref project_root
  local git_env=(--env HOME=/home/orca)
  repo_url=${ORCA_REPO_URL:-$(state_value repoUrl)}
  repo_ref=${ORCA_REPO_REF:-$(state_value repoRef)}
  project_root=$(state_value projectRoot)

  case "$repo_url" in
    git@github.com:*) repo_url="https://github.com/${repo_url#git@github.com:}" ;;
    ssh://git@github.com/*) repo_url="https://github.com/${repo_url#ssh://git@github.com/}" ;;
  esac
  [[ "$repo_url" == https://github.com/* && "$repo_url" != *'@'* ]] \
    || fail "Expected a GitHub HTTPS repository URL without embedded credentials"
  [[ -z "${GH_TOKEN:-}" ]] || git_env+=(--env GH_TOKEN)

  docker exec -i --user "$ssh_user" "${git_env[@]}" \
    "$resource" bash -s -- "$repo_url" "$repo_ref" "$project_root" "${ORCA_REPO_REF_HEAD:-}" >&2 <<'CONTAINER'
set -euo pipefail
repo_url=$1 ref=$2 root=$3 expected_head=$4
export GIT_TERMINAL_PROMPT=0

if [[ -n "${GH_TOKEN:-}" ]]; then
  GIT_ASKPASS=$(mktemp)
  export GIT_ASKPASS
  trap 'rm -f -- "$GIT_ASKPASS"' EXIT
  cat >"$GIT_ASKPASS" <<'ASKPASS'
#!/usr/bin/env bash
case "$1" in
  *Username*) printf '%s\n' x-access-token ;;
  *Password*) printf '%s\n' "$GH_TOKEN" ;;
  *) exit 1 ;;
esac
ASKPASS
  chmod 700 "$GIT_ASKPASS"
fi

git clone --no-tags -- "$repo_url" "$root"
cd "$root"
case "$ref" in
  refs/remotes/origin/*) ref="refs/heads/${ref#refs/remotes/origin/}" ;;
  origin/*) ref="refs/heads/${ref#origin/}" ;;
esac
git fetch --no-tags -- origin "$ref"
target=${expected_head:-$(git rev-parse FETCH_HEAD)}
git cat-file -e "${target}^{commit}" || git fetch --no-tags -- origin "$target"
if [[ "$(git rev-parse HEAD)" != "$target" ]]; then
  git checkout --detach "$target"
fi
CONTAINER
}

emit_target() {
  local resource=$1 port public_key root ready=false
  port=$(docker port "$resource" 22/tcp)
  [[ "$port" =~ ^127\.0\.0\.1:([0-9]+)$ ]] || fail "Expected Docker to publish SSH to localhost"
  port=${BASH_REMATCH[1]}
  root=$(state_value projectRoot)

  for ((attempt = 0; attempt < 30; attempt++)); do
    if public_key=$(docker exec "$resource" cat /etc/ssh/ssh_host_ed25519_key.pub 2>/dev/null); then
      ready=true
      break
    fi
    [[ "$(docker inspect --format '{{.State.Running}}' "$resource")" == true ]] \
      || break
    sleep 1
  done
  if [[ "$ready" != true ]]; then
    docker logs "$resource" >&2
    fail "SSH host key did not become available for $resource"
  fi

  python3 "$script_dir/docker-ssh-known-hosts.py" remember "$host_record" "[127.0.0.1]:$port" "$public_key" "$resource"
  ready=false
  for ((attempt = 0; attempt < 10; attempt++)); do
    if ssh -i "$identity" -p "$port" -o IdentitiesOnly=yes -o BatchMode=yes \
      -o StrictHostKeyChecking=yes -o ConnectTimeout=2 "$ssh_user@127.0.0.1" 'codex --version' >&2; then
      ready=true
      break
    fi
    sleep 1
  done
  [[ "$ready" == true ]] || fail "Docker published SSH but the target did not accept the workspace key"

  jq -n --arg root "$root" --arg container "$container" --arg resource "$resource" \
    --arg user "$ssh_user" --arg identity "$identity" --argjson port "$port" '{
      schemaVersion: 1,
      connection: {
        type: "ssh", projectRoot: $root,
        target: {label: $container, host: "127.0.0.1", port: $port, username: $user, identityFile: $identity, identitiesOnly: true}
      },
      userData: {provider: "docker", resourceId: $resource}
    }'
}

forget_instance() {
  python3 "$script_dir/docker-ssh-known-hosts.py" forget "$host_record"
  rm -f -- "$identity" "$identity.pub"
  if [[ -d "$instance_dir" ]]; then rmdir -- "$instance_dir"; fi
}

create() {
  set_instance_paths "${ORCA_VM_INSTANCE_ID:-}"
  local image
  image=$(state_value authImage)
  docker image inspect "$image" >/dev/null 2>&1 || fail "Codex auth image missing. Run the Docker environment setup in scripts/orca-vm/README.md."
  mkdir -p -- "$instance_dir"
  if [[ ! -f "$identity" ]]; then
    ssh-keygen -q -t ed25519 -N '' -C "$container" -f "$identity" >&2
  fi

  # The name stays stable so destroy can recover a container even if create is interrupted.
  resource=$(docker create --init --name "$container" --label "$recipe_label" \
    --publish 127.0.0.1::22 --env "ORCA_SSH_PUBLIC_KEY=$(cat "$identity.pub")" "$image")
  trap 'status=$?; if ((status != 0)); then docker logs "$resource" >&2 || true; docker rm -f "$resource" >&2 && forget_instance || true; fi' EXIT
  docker start "$resource" >&2
  docker exec --user "$ssh_user" --env HOME=/home/orca "$resource" codex login status >&2
  checkout_repo "$resource"
  emit_target "$resource"
}

lifecycle() {
  local action=$1 payload resource actual_name instance_id
  payload=$(cat)
  instance_id=$(jq -r '.instanceId // empty' <<<"$payload")
  set_instance_paths "${instance_id:-${ORCA_VM_INSTANCE_ID:-}}"
  resource=$(jq -r '.recipeResult.userData.resourceId // empty' <<<"$payload")
  resource=${resource:-$container}
  if [[ "$action" == destroy ]]; then
    local matching_container
    matching_container=$(docker container ls --all --quiet --no-trunc --filter "name=^/$container$")
    if [[ -z "$matching_container" ]]; then
      forget_instance
      return
    fi
  fi

  require_managed_container "$resource"
  actual_name=$(docker container inspect --format '{{.Name}}' "$resource")
  [[ "$actual_name" == "/$container" ]] || fail "Docker container does not match the Orca instance"
  case "$action" in
    suspend) docker stop "$resource" >&2 ;;
    resume) docker start "$resource" >&2; emit_target "$resource" ;;
    destroy) docker rm -f "$resource" >&2; forget_instance ;;
  esac
}

docker info --format '{{.ServerVersion}}' >/dev/null
case "${1:-}" in
  build-base) build_base ;;
  start-auth) start_auth ;;
  snapshot-auth) snapshot_auth ;;
  create) create ;;
  suspend|resume|destroy) lifecycle "$1" ;;
  *) fail 'Usage: docker-ssh.sh {build-base|start-auth|snapshot-auth|create|suspend|resume|destroy}' ;;
esac
