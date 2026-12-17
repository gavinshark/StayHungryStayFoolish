ARG NODE_IMAGE=node:24-bookworm-slim
FROM ${NODE_IMAGE}

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates curl gh git openssh-server python3 ripgrep \
    && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_*

RUN npm install --global @openai/codex@0.177.4 \
    && codex --version \
    && useradd --create-home --shell /bin/bash orca \
    && install -d -o orca -g orca /workspace /home/orca/.codex \
    && printf '%s\n' 'cli_auth_credentials_store = "file"' > /home/orca/.codex/config.toml \
    && chown orca:orca /home/orca/.codex/config.toml

COPY --chmod=755 docker-ssh-entrypoint.sh /usr/local/bin/orca-docker-ssh-entrypoint

EXPOSE 22
ENTRYPOINT ["/usr/local/bin/orca-docker-ssh-entrypoint"]
