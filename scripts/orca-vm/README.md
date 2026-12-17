# Orca Docker workspace

This recipe gives each Orca workspace its own local Linux container over SSH. It includes Git, Node.js, Python and Codex. Orca creates the linked worktree inside the container.

## First-time setup

Run these commands from the repository root with Docker Desktop running. The host also needs Bash, Git, jq, Python 3 and OpenSSH.

```sh
./scripts/orca-vm/docker-ssh.sh build-base
./scripts/orca-vm/docker-ssh.sh start-auth
docker exec -it -u orca -e HOME=/home/orca stayhungrystayfoolish-orca-codex-login codex login --device-auth
./scripts/orca-vm/docker-ssh.sh snapshot-auth
```

Complete device sign-in in your browser before running `snapshot-auth`. Keep the authenticated Docker image local because it contains Codex credentials. If sign-in expires, repeat the auth steps.

If a Docker registry mirror blocks the base image, run `build-base` with `ORCA_DOCKER_NODE_IMAGE=public.ecr.aws/docker/library/node:24-bookworm-slim`.

The repository is public. If it becomes private, export `GH_TOKEN` in the environment that starts Orca so the initial clone and fetch can use it.

## Verify and use the recipe

```sh
orca vm recipe doctor docker-ssh --repo-path "$PWD"
orca vm recipe doctor docker-ssh --repo-path "$PWD" --provision
```

The second command creates and removes a test container. Once `orca.yaml` is in the repository's primary checkout, select **Local Docker (SSH)** from Orca's **Run on** menu when creating a workspace. Sleeping stops the container and waking starts it again. Deleting the workspace removes its container and SSH credentials. Push or otherwise save any work you want to retain before deleting a workspace.

To preview the game, start a server in the workspace and forward remote port `8765` to your machine.

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory Program/Web/orbital-blocks
```
