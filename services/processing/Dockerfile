# syntax=docker/dockerfile:1

# Every stage is Debian (glibc), not Alpine: Audiveris ships a Java runtime
# built for glibc, and node_modules must be installed on the same C library
# as it runs on (pdf.js pulls in a native canvas package). The Audiveris
# package is x86_64 only, so this image is built for linux/amd64, as Azure
# runs it (on Apple silicon, docker-compose.yml asks for amd64 under Rosetta).
ARG NODE_IMAGE=node:24.13.1-trixie-slim

# Build stage: installs every dependency, including the TypeScript compiler,
# and compiles src/ to dist/.
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# Dependencies stage: only what the service needs at runtime, from the lockfile.
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Runtime image: compiled code, runtime dependencies, migrations and
# Audiveris. No sources, tests, compiler or .env, and it runs as the
# unprivileged node user.
FROM ${NODE_IMAGE}

# Audiveris (https://audiveris.github.io) reads scanned PDFs (ADR-10). The
# release is pinned and its checksum checked, so a build never picks up a
# different program. To upgrade, change both from the release's assets.
ARG AUDIVERIS_VERSION=5.11.0
ADD --checksum=sha256:f20113aaa33b3149ec8d6a09b2a7963360e65fafd92d69389987a85bbc3ec7a3 \
  https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}/Audiveris-${AUDIVERIS_VERSION}-ubuntu24.04-x86_64.deb \
  /tmp/audiveris.deb
# - The package's post-install script registers a desktop menu entry and a
#   file type, and fails when those folders are missing, as in a slim image.
# - Java's font code needs fontconfig and at least one font, even headless.
# No OCR languages are installed: notes don't need them (titles and lyrics
# are not read), and they would make the image much bigger.
RUN mkdir -p /usr/share/applications /usr/share/desktop-directories \
    /usr/share/mime/packages /usr/share/icons/hicolor \
  && apt-get update \
  && apt-get install -y --no-install-recommends /tmp/audiveris.deb \
    fontconfig fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/* /tmp/audiveris.deb
# Headless, and Java may use most of the memory limit rather than its default
# quarter. uiScale makes Audiveris skip asking GTK for the screen's HiDPI
# scale at startup, which crashes without GTK even in batch mode.
ENV JAVA_TOOL_OPTIONS="-Djava.awt.headless=true -Dsun.java2d.uiScale=1 -XX:MaxRAMPercentage=75"
ENV AUDIVERIS_PATH=/opt/audiveris/bin/Audiveris

ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
# The commit the image was built from, reported by /health.
ARG GIT_SHA=dev
ENV GIT_SHA=$GIT_SHA
USER node
EXPOSE 8002
CMD ["node", "dist/server.js"]
