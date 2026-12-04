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

The image contains ffmpeg and yt-dlp. On startup the server runs `yt-dlp -U`, so site support stays current without a new image.

## Render

`render.yaml` is a free Docker web service. Free instances sleep after 15 minutes without traffic, and the disk is ephemeral. A finished file stays only long enough for the browser to finish reading it.

## API

- `GET /api/health`
- `POST /api/probe` with `{ "url" }`
- `POST /api/jobs` with `{ "url", "quality", "filename", "start", "end" }`
- `GET /api/jobs/:id`
- `GET /api/jobs/:id/events` (server-sent events)
- `GET /api/jobs/:id/file` (`Content-Disposition: attachment`)
- `DELETE /api/jobs/:id`

`quality` is `max` (default), `1080`, `720`, or `audio`. A playlist link saves the first video. Private hosts, localhost, and link-local addresses are rejected.

There is no duration cap. A long file stays on disk for twice its length (at least 30 minutes, or 24 hours if the length is unknown) so the browser can keep reading it. The file response accepts `Range`, and the progress stream sends a heartbeat every 15 seconds.

From and To are optional. Leave them blank for the whole video. `1:30` and `1:02:00` are both fine.

## YouTube

The server tries YouTube with no account: Deno, a local PO-token provider (`bgutil`), and the player clients `mweb`, `tv`, `web_safari`, `android_vr`, and `ios`. If that is blocked, the page asks your browser to request the file itself. Cookies are only used after those fail, and only if you set them.

These are optional and are never stored in the repo:

- `YTDLP_COOKIES` — base64 of a Netscape `cookies.txt` from a signed-in browser. Last resort.
- `YTDLP_PO_TOKEN` — optional token in yt-dlp’s form, such as `mweb.gvs+TOKEN`. A token is tied to one video.
- `YTDLP_PLAYER_CLIENT` — overrides the client list. Set it empty to leave the choice to yt-dlp.

On Render, add secrets in the dashboard. Do not commit a cookies file.
