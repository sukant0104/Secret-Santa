# ETPL Secret Santa

A small Node.js (Express) app. Each employee logs in with their own login ID and password and sees their Secret Child once.

## How the data is kept safe
- The pairs are drawn on the server as one gift chain: nobody gets themselves and no two people swap.
- Each person's match is encrypted (AES-256-GCM) with a key made from **their own password** (scrypt). The saved file holds no readable names or pairs.
- Passwords are shown to the organizer **once** and never stored.
- Each login can check **once**. After 5 wrong passwords a login is locked for 15 minutes, and after 20 wrong passwords an IP address is locked.
- The organizer page is protected by `ADMIN_PASSWORD`.

## Environment variables
| Variable | Required | What it does |
|---|---|---|
| `ADMIN_PASSWORD` | yes | Organizer password (10+ characters) |
| `DATA_DIR` | yes on Railway | Where the draw is saved. Set to the volume mount path, e.g. `/data` |
| `MAX_CHECKS_PER_IP` | no | Limits checks per IP address. Default `0` (off), because everyone on the office Wi-Fi shares one IP |

## Deploy on Railway
1. Push this folder to a **private** GitHub repo.
2. In Railway: **New Project → Deploy from GitHub repo**, and choose the repo.
3. Right-click the service (or use the project canvas) → **Attach volume**, mount path `/data`.
4. In the service's **Variables** tab, add `ADMIN_PASSWORD` and `DATA_DIR=/data`.
5. In **Settings → Networking**, click **Generate Domain**.
6. Open `https://<your-domain>/organizer`. Any username works; the password is `ADMIN_PASSWORD`.

## Run locally
```
npm install
ADMIN_PASSWORD=choose-a-long-password npm start
```
Then open http://localhost:3000 and http://localhost:3000/organizer
