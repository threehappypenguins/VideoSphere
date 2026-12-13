# Let's Church API Setup

VideoSphere publishes videos to [Let's Church](https://lets.church/) using a per-user **API key** and a **channel** selected from that key. There is no OAuth flow and **no deployer environment variables** — each user enters their own credentials in the app.

| VideoSphere field | Where to find it in Let's Church |
| ----------------- | -------------------------------- |
| **API Key** | **Account → Security → API keys** (keys start with `lc_` and are shown once) |
| **Channel** | Chosen after the key is verified via `GET /me` |
| **Label** (optional) | Any friendly name in VideoSphere (defaults to the channel name) |

Recommended key scopes:

- `account:read`
- `uploads:read`
- `uploads:write`
- `series:read`
- `series:write` (if creating series from the draft editor)
- `speakers:read`
- `speakers:write`

The server encrypts the API key in MongoDB (`TOKEN_ENCRYPTION_KEY` must be set on the VideoSphere instance). Credentials are verified against `GET https://lets.church/api/v1/me` before they are saved.

API reference: [lets.church/about/api](https://lets.church/about/api) · [llms.txt](https://lets.church/about/api/llms.txt)

---

## Connect in VideoSphere

1. In Let's Church, create an API key under **Account → Security → API keys** with the scopes above. Optionally limit the key to specific channels.
2. In VideoSphere, open **Profile → Connections** (`/profile/connections`).
3. Click **Connect Let's Church**.
4. Paste the API key and continue. VideoSphere loads channels from `GET /me`.
5. Select the channel to upload to, optionally set a label, then **Connect**.
6. When creating or editing a draft, enable **Let's Church**, choose a speaker (required), and set license, series, dates, comments/downloads, and thumbnail as needed.

After upload, VideoSphere marks the platform row `completed` and (when a speaker was selected) polls until **`transcriptReady`** is true (up to ~3 hours), then attributes speakers via `primary-speaker` and `speaker-labels`. If attribution times out or fails, upload history shows **Retry speaker attribution** without re-uploading the file. You can also remap diarized labels from upload history once the transcript is ready.

See [Uploads, Livestreams & Distribution](/uploads-and-distribution).
