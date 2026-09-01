# SGU Voice — free server setup (Oracle Cloud Always Free)

> ## Status: built, waiting for a server
>
> Everything is written and committed — nothing needs re-doing. The voice
> page runs in **preview mode** (your own camera + screen share only) until a
> server exists.
>
> **To resume, you only need to do three things:**
> 1. Create a host for it — Oracle Cloud Always Free VM (needs a card for
>    identity check) *or* LiveKit Cloud free tier (no card, GitHub login).
> 2. Point `voice.` / `turn.` / `tokens.` at it — or copy the two URLs from
>    LiveKit Cloud.
> 3. Put those two URLs in `content/voice.json`:
>    ```json
>    { "serverUrl": "https://tokens.<your-host>", "livekitUrl": "wss://voice.<your-host>" }
>    ```
>    and push. That is the only site change needed.
>
> Already done and saved: `voice.html`, `voice.js`, `voice.css`,
> `voice-admin.html`, `server/voice-server.mjs`, `server/install.sh`,
> `server/docker-compose.yml`, `server/livekit.yaml`, `server/Caddyfile`,
> `content/voice.json` and 98 tests. Room key: `sikandar_gaming_universe`
> for 👑 OG Corner — the other six rooms stay open.

> ### Your setup: `sikandar.in`
>
> | Hostname | Type | Value | Use |
> |---|---|---|---|
> | `voice.sikandar.in` | A | `<VM public IP>` | media (LiveKit) |
> | `turn.sikandar.in` | A | `<VM public IP>` | TURN relay for strict networks |
> | `tokens.sikandar.in` | A | `<VM public IP>` | room passwords |
>
> **If your DNS is on Cloudflare, set all three to "DNS only" (grey cloud).**
> The orange proxy only speaks HTTP/HTTPS — it will break WebRTC and TURN.
> Verify before installing: `dig +short voice.sikandar.in` must print your VM IP.
>
> Install command:
> ```bash
> sudo bash install.sh voice.sikandar.in you@sikandar.in
> ```

Run your own Discord-style voice/video/screen-share rooms for **₹0/month**.
This is the whole stack:

```
browser (voice.html)  ──►  token server (Node, tiny)   →  checks the room password, signs a LiveKit token
       │
       └────────────────►  LiveKit SFU                →  carries audio / video / screen share
                             └── built-in TURN        →  makes it work on hostile networks (UAE, mobile data, hostel Wi-Fi)
```

Nothing is recorded. The token server never touches media.

---

## 0. What you need

- A domain you control (a ₹300 `.in`/`.com` is fine) — you need two subdomains, e.g.
  `voice.sikandar.in` (media) and `tokens.sikandar.in` (passwords).
- An **Oracle Cloud** account (free tier, card required for identity check, not charged).
- 45 minutes the first time.

> Oracle's free tier gives **up to 4 ARM Ampere cores + 24 GB RAM** — far more than
> LiveKit needs (it idles around 300–600 MB). Idle free instances can be reclaimed by
> Oracle, so keep it running; it costs nothing.

---

## 1. Create the VM

1. Sign in to Oracle Cloud → **Compute → Instances → Create instance**.
2. Name: `sgu-voice`. Image: **Ubuntu 22.04** (or 24.04).
3. Shape: click *Edit* → **Ampere (ARM)** → VM.Standard.A1.Flex → **2 cores, 12 GB RAM** (still free).
4. Download the SSH key pair, keep the `.key` file safe.
5. Create. Note the **public IP**.

### Open the ports

In Oracle: **Networking → Virtual Cloud Networks → your VCN → Security Lists → Default → Add Ingress Rules**

| Port | Protocol | Why |
|---|---|---|
| 80, 443 | TCP | Caddy (TLS) |
| 3478 | TCP + UDP | TURN |
| 5349 | TCP | TURN over TLS (the one that saves you in the UAE) |
| 7881 | TCP | media fallback when UDP is blocked |
| 50000–60000 | UDP | WebRTC media |

Then on the VM itself (Ubuntu's own firewall often ignores Oracle's list):

```bash
sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT -p tcp --dport 3478 -j ACCEPT
sudo iptables -I INPUT -p udp --dport 3478 -j ACCEPT
sudo iptables -I INPUT -p tcp --dport 5349 -j ACCEPT
sudo iptables -I INPUT -p tcp --dport 7881 -j ACCEPT
sudo iptables -I INPUT -p udp --dport 50000:60000 -j ACCEPT
sudo apt install -y iptables-persistent && sudo netfilter-persistent save
```

---

## 2. Point DNS at the VM

Add **A records** for both names → the VM's public IP:

```
voice.sikandar.in       A   <public ip>
turn.sikandar.in        A   <public ip>
tokens.sikandar.in      A   <public ip>
```

---

## 3. Install everything (one command)

```bash
sudo bash install.sh voice.sikandar.in you@sikandar.in
```

That script installs Docker + certbot, gets the certificate, generates the
LiveKit keys and admin key, fills in every config file, starts the stack and
prints exactly what to paste into `content/voice.json`. Re-running it reuses
the existing certificate, so it is safe to run twice.

<details>
<summary>Prefer to do it by hand? Expand.</summary>



```bash
ssh -i yourkey.key ubuntu@<public ip>

sudo apt update && sudo apt upgrade -y
sudo apt install -y docker.io docker-compose-plugin git
sudo usermod -aG docker $USER && newgrp docker

# Certificates (one cert covering both names — TURN needs it too)
sudo apt install -y certbot
sudo systemctl stop apache2 2>/dev/null; sudo systemctl stop nginx 2>/dev/null
sudo certbot certonly --standalone \
  -d voice.yourdomain.com \
  -d turn.yourdomain.com \
  -d tokens.yourdomain.com
```

Certs land in `/etc/letsencrypt/live/voice.yourdomain.com/`.

Auto-renewal (certbot installs a timer by default — just make sure containers reload):

```bash
sudo crontab -e
# add this line:
0 4 * * * certbot renew --quiet --deploy-hook "cd /opt/sgu-voice/server && docker compose restart caddy livekit"
```


</details>

---

## 4. Start the stack (only if you did it by hand)

```bash
sudo mkdir -p /opt/sgu-voice && sudo chown $USER /opt/sgu-voice
cd /opt/sgu-voice
git clone https://github.com/sikandargaminguniverse-Dev/sikandargaminguniverse-web.git
cd sikandargaminguniverse-web/server
```

### Fill in the three files

**`livekit.yaml`** — replace the domain and pick a key/secret:

```bash
sed -i 's/turn.REPLACE_ME.com/turn.yourdomain.com/' livekit.yaml
API_KEY=$(openssl rand -hex 5 | tr 'a-f' 'A-F')      # looks like APIxxxxx
API_SECRET=$(openssl rand -hex 16)
sed -i "s/REPLACE_KEY: REPLACE_SECRET/API$API_KEY: $API_SECRET/" livekit.yaml
echo "KEY=API$API_KEY"; echo "SECRET=$API_SECRET"     # copy these into .env
```

**`Caddyfile`**

```bash
sed -i 's/voice.REPLACE_ME.com/voice.yourdomain.com/; s/tokens.REPLACE_ME.com/tokens.yourdomain.com/' Caddyfile
```

**`docker-compose.yml`**

```bash
sed -i 's|REPLACE_ME.com|yourdomain.com|g' docker-compose.yml
```

**`.env`**

```bash
cp .env.example .env
nano .env     # LIVEKIT_API_KEY / LIVEKIT_API_SECRET from above,
              # LIVEKIT_URL=wss://voice.yourdomain.com
              # VOICE_ADMIN_KEY=<long random string>
              # VOICE_ALLOWED_ORIGINS=https://sikandargaminguniverse-web.universesikandargaming.workers.dev
```

Then:

```bash
docker compose up -d
docker compose logs -f livekit      # Ctrl+C when it looks healthy
curl https://tokens.yourdomain.com/api/health
# → {"ok":true,"rooms":7,"livekit":true,...}
```

---

## 5. Tell the website about it

Edit `content/voice.json`:

```json
{
  "serverUrl": "https://tokens.yourdomain.com",
  "livekitUrl": "wss://voice.yourdomain.com"
}
```

Commit and push — Cloudflare publishes it in a minute.

---

## 6. Change the private room password

- **Anywhere, any device:** `voice-admin.html` → enter server + admin key → set password.
- **Or over SSH:** `cd server && node set-password.mjs squad yourNewPassword`
- Unlock it completely: `node set-password.mjs og-corner unlock`

Default key out of the box: **`sikandar_gaming_universe`** — change it before you share the link.

---

## 7. Rooms (only one is locked)

| Room | Access |
|---|---|
| General, BGMI Squad, Roblox, GTA V, FPS Night, Chill & Chat | open to anyone with the link |
| 👑 OG Corner | key — `sikandar_gaming_universe` until you change it |

Everyone in a room can run **mic + camera + screen share at the same time**, and
several people can share their screen at once (tabs appear at the top of the stage).

---

## 8. Keeping data and RAM low

Built into the page — you do not need to configure anything:

- **Adaptive bitrate + simulcast**: each viewer receives only what their line can carry.
- **Low data mode**: forces LOW quality on incoming video and drops your camera to 320×180.
- **Audio-only mode**: unsubscribes all video, keeps the mic crystal clear.
- **Push-to-talk (hold `V`)**: mic only uploads while you hold the key — near-zero idle data.
- **Screen share**: pick 10 / 30 / 60 fps and 480p / 720p / 1080p. For gameplay, 30 fps @ 720p looks great at ~500–900 kbps.
- **Tile cap** (4 / 9 / 16 / 25) so an old phone never renders 25 video streams.

Rough usage: voice only ≈ **30–40 KB/s per person**; 720p screen share ≈ **60–120 KB/s**.

---

## 9. When something breaks

| Symptom | Fix |
|---|---|
| "Server unreachable" in the sidebar | `docker compose ps` on the VM; check Caddy logs; confirm DNS resolves |
| Joined but nobody hears me | Wrong mic in Settings → Microphone; check the browser's site permissions (lock icon) |
| Friend in Dubai connects but no audio | Their network may block UDP — LiveKit falls back to TCP 7881, then TURN 5349. Make sure both ports are open (step 1) |
| "Full" message | Room capacity (25, or 12 for Squad) — raise it in `server/data/rooms.json` |
| Echo | Use headphones; echo cancellation is on by default |

---

## 10. Cost

| Item | Cost |
|---|---|
| Oracle Ampere VM (2 cores / 12 GB) | ₹0 on Always Free |
| Domain | ~₹300–800 / year |
| Bandwidth | ₹0 up to 10 TB/month on Oracle |
| LiveKit | free, self-hosted, open source |

**Total: ₹0/month** beyond the domain.
