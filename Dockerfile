FROM node:20

WORKDIR /app

# Docker CLI + buildx so authcontrollerextra can build/run app containers.
# git is required by the generated apps.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl git sqlite3 && \
  install -m 0755 -d /etc/apt/keyrings && \
  curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc && \
  chmod a+r /etc/apt/keyrings/docker.asc && \
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/debian $(. /etc/os-release && echo \"$VERSION_CODENAME\") stable" > /etc/apt/sources.list.d/docker.list && \
  apt-get update && apt-get install -y --no-install-recommends docker-ce-cli docker-buildx-plugin && \
  rm -rf /var/lib/apt/lists/*

# Sanity check the binaries the runtime spawns
RUN docker --version && git --version

EXPOSE 5001
# Source is bind-mounted at /app (Coolify: /root/apps/builder -> /app), so
# dependencies are installed at startup instead of baked into the image.
CMD ["sh", "-c", "npm install && node app.js"]
