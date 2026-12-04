FROM node:22-bookworm-slim AS pot
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates git \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN git clone --depth 1 --branch 2.0.2 https://github.com/Brainicism/bgutil-ytdlp-pot-provider.git .
WORKDIR /src/server
RUN npm ci --no-audit --no-fund && npx tsc

FROM node:22-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl unzip \
  && curl -fsSL -o /usr/local/bin/yt-dlp https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux \
  && chmod 755 /usr/local/bin/yt-dlp \
  && curl -fsSL -o /tmp/deno.zip https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-unknown-linux-gnu.zip \
  && unzip -o /tmp/deno.zip -d /usr/local/bin \
  && chmod 755 /usr/local/bin/deno \
  && mkdir -p /opt/yt-dlp-plugins \
  && curl -fsSL -o /opt/yt-dlp-plugins/bgutil-ytdlp-pot-provider.zip \
    https://github.com/Brainicism/bgutil-ytdlp-pot-provider/releases/download/2.0.2/bgutil-ytdlp-pot-provider.zip \
  && rm -rf /var/lib/apt/lists/* /tmp/deno.zip

COPY --from=pot /src/server/build /opt/bgutil-ytdlp-pot-provider/server/build
COPY --from=pot /src/server/node_modules /opt/bgutil-ytdlp-pot-provider/server/node_modules
COPY --from=pot /src/server/package.json /opt/bgutil-ytdlp-pot-provider/server/package.json

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY public ./public

ENV PORT=8080 \
  DENO_PATH=/usr/local/bin/deno \
  YTDLP_PLUGIN_DIR=/opt/yt-dlp-plugins \
  BGUTIL_BASE_URL=http://127.0.0.1:4416
EXPOSE 8080
CMD ["sh", "-c", "node /opt/bgutil-ytdlp-pot-provider/server/build/main.js --host 127.0.0.1 --port 4416 & exec node server/index.js"]
