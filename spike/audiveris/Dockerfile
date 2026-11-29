# syntax=docker/dockerfile:1

# Phase 1 test image: the Node base the processing service would move to,
# plus Audiveris. It is only for measuring; the real change goes in
# services/processing/Dockerfile in phase 2.
#
# Debian trixie (glibc 2.41) is used because the Audiveris .deb is built on
# Ubuntu 24.04 (glibc 2.39); Alpine (musl) cannot run its bundled Java.
# Build with --platform linux/amd64: the .deb is x86_64 only, like Azure.
FROM node:24.13.1-trixie-slim

ARG AUDIVERIS_VERSION=5.11.0
ADD --checksum=sha256:f20113aaa33b3149ec8d6a09b2a7963360e65fafd92d69389987a85bbc3ec7a3 \
  https://github.com/Audiveris/audiveris/releases/download/${AUDIVERIS_VERSION}/Audiveris-${AUDIVERIS_VERSION}-ubuntu24.04-x86_64.deb \
  /tmp/audiveris.deb

# Java's font code needs fontconfig and at least one font, even headless
# ("Fontconfig head is null" otherwise).
# The package's post-install script registers a desktop menu entry and a
# file type, and fails when those folders are missing, as in a slim image.
RUN mkdir -p /usr/share/applications /usr/share/desktop-directories \
    /usr/share/mime/packages /usr/share/icons/hicolor \
  && apt-get update \
  && apt-get install -y --no-install-recommends /tmp/audiveris.deb \
    fontconfig fonts-dejavu-core \
  && rm -rf /var/lib/apt/lists/* /tmp/audiveris.deb

# Headless, and let Java use most of the container's memory limit rather
# than its default quarter. uiScale is set so that Audiveris skips asking
# GTK for the screen's HiDPI scale at startup (WellKnowns.enableHiDpiScaling),
# which otherwise fails without libgtk-3, even in batch mode.
ENV JAVA_TOOL_OPTIONS="-Djava.awt.headless=true -Dsun.java2d.uiScale=1 -XX:MaxRAMPercentage=75"
ENV AUDIVERIS_PATH=/opt/audiveris/bin/Audiveris

USER node
WORKDIR /home/node
