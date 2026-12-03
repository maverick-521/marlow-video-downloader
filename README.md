# Marlow

Paste a video link. The file downloads in your browser.

yt-dlp fetches the best picture and best audio. ffmpeg merges them. Max keeps the highest streams the site offers. 1080p and 720p cap the height. Audio saves an MP3.

## Run locally

Node.js 22 or newer. The server listens on `0.0.0.0` and `$PORT` (default `8080`). If `yt-dlp` or `ffmpeg` is missing, startup downloads them into the temp folder.

```bash
npm install
npm test
npm start
```

Open http://127.0.0.1:8080

## Docker

```bash
docker build -t marlow .
docker run --rm -p 8080:8080 marlow
```

The image already contains ffmpeg and a current yt-dlp binary. Rebuild the image when sites change.

## Render

`render.yaml` is a free Docker web service. Free instances sleep after 15 minutes without traffic, and the disk is ephemeral. Finished files are streamed once and then deleted.

## API

- `GET /api/health`
- `POST /api/probe` with `{ "url" }`
- `POST /api/jobs` with `{ "url", "quality", "filename" }`
- `GET /api/jobs/:id`
- `GET /api/jobs/:id/events` (server-sent events)
- `GET /api/jobs/:id/file` (`Content-Disposition: attachment`)
- `DELETE /api/jobs/:id`

`quality` is `max` (default), `1080`, `720`, or `audio`. Private hosts, localhost, and link-local addresses are rejected.
