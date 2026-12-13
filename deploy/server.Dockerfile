# Dinner Shelf API: Node + yt-dlp + ffmpeg + whisper.cpp. Build from the repo root:
#   docker build -f deploy/server.Dockerfile -t dinnershelf-server .

# whisper.cpp's command-line tool and the base speech model.
FROM debian:bookworm-slim AS whisper
RUN apt-get update && apt-get install -y --no-install-recommends git cmake build-essential ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch v1.9.5 https://github.com/ggml-org/whisper.cpp /whisper \
  && cmake -S /whisper -B /whisper/build -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DWHISPER_BUILD_TESTS=OFF \
  && cmake --build /whisper/build -j --config Release --target whisper-cli
RUN curl -fL -o /ggml-base.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin

# Server dependencies (better-sqlite3 compiles here).
FROM node:22-bookworm-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/* \
  && corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@dinnershelf/server..."

FROM node:22-bookworm-slim
# yt-dlp from pip so it can be updated in place (sites change often); ffmpeg for audio and frames.
# curl-cffi lets yt-dlp look like a browser; without it TikTok refuses requests from servers.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-pip ca-certificates tini \
  && rm -rf /var/lib/apt/lists/* \
  && pip3 install --break-system-packages --no-cache-dir "yt-dlp[default,curl-cffi]"
COPY --from=whisper /whisper/build/bin/whisper-cli /usr/local/bin/whisper-cli
COPY --from=whisper /ggml-base.bin /models/ggml-base.bin
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY package.json pnpm-workspace.yaml ./
COPY packages/shared packages/shared
COPY apps/server apps/server
# The link to packages/shared lives in the server's own node_modules.
COPY --from=deps /app/apps/server/node_modules apps/server/node_modules
# The commit this image was built from: HEAD, or the branch it points at.
COPY .git/HEAD /tmp/git/HEAD
COPY .git/refs /tmp/git/refs
RUN ref=$(sed -n 's/^ref: //p' /tmp/git/HEAD); \
  if [ -n "$ref" ]; then cat "/tmp/git/$ref" 2>/dev/null; else cat /tmp/git/HEAD; fi | head -c 40 > /tmp/commit; \
  [ -s /tmp/commit ] || echo unknown > /tmp/commit
RUN mv /tmp/commit /app/COMMIT && rm -rf /tmp/git
ENV NODE_ENV=production PORT=8787 DS_WHISPER_MODEL=/models/ggml-base.bin DS_DB=/data/dinnershelf.db DS_DATA_DIR=/data
VOLUME /data
EXPOSE 8787
WORKDIR /app/apps/server
# Freshest yt-dlp on every start, in the background: the server answers at once and picks it up when it lands.
ENTRYPOINT ["tini", "--"]
CMD ["sh", "-c", "(pip3 install --break-system-packages --no-cache-dir -q -U 'yt-dlp[default,curl-cffi]' >/dev/null 2>&1 &); exec node --import tsx src/index.ts"]
