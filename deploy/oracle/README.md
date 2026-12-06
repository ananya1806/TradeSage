# Self-hosting on Oracle Cloud Always Free

Vercel Hobby limits are **per account**: every project you own shares the same 1M function
invocations, 4 CPU-hours and 100 GB transfer each month. If TradeSage gets busy, it could pause
your other projects. Moving it to a free Oracle VM takes it off that shared quota.

## Why Oracle

- **Always Free Ampere A1 (ARM):** up to 4 OCPUs and 24 GB RAM, free with no time limit. That is
  far more than this app needs; one Next.js process uses about 200–400 MB.
- **10 TB of outbound transfer a month**, free.
- The server stays warm, so there are no cold starts. Orders and pages respond in tens of
  milliseconds, plus the network distance to your users.
- The sweep job can run **every 5 minutes**. Vercel Hobby allows only one cron run a day.

There are trade-offs. You patch the OS yourself (`unattended-upgrades` is on by default in
Ubuntu). Oracle can reclaim A1 instances it considers idle, but this app's constant traffic keeps
it busy. Free A1 capacity is sometimes "out of capacity" in popular regions; retry, try another
availability domain, or upgrade to Pay-As-You-Go. On Pay-As-You-Go the Always Free resources
stay free, and these limits are more reliable.

The database can stay on Neon's free tier, so nothing changes there.

## Steps

1. **Create the VM.** In the Oracle Cloud console, open Compute → Instances → Create.
   - Image: Ubuntu 24.04. Shape: VM.Standard.A1.Flex (2 OCPU, 12 GB is plenty).
   - Add your SSH key.
2. **Open the ports.** In Networking → your VCN → Security List, add ingress rules for TCP 80
   and 443 from `0.0.0.0/0`. `setup.sh` opens the VM's own iptables firewall too.
3. **Point DNS at the VM.** Create an `A` record for your domain pointing to the VM's public IP.
   Optionally proxy it through Cloudflare's free plan for DDoS protection and caching.
4. **Run the setup script.**
   ```bash
   ssh ubuntu@<vm-ip>
   git clone <your repo url> /tmp/ts && cd /tmp/ts
   sudo REPO_URL=<your repo url> DOMAIN=trade.example.com bash deploy/oracle/setup.sh
   ```
   For a private repo, use a GitHub deploy key or a fine-grained read-only token in the URL.
5. **Fill in the secrets.** Edit `/opt/tradesage/.env` (mode 600, owned by the service user):
   - `DATABASE_URL`: your Neon connection string.
   - `GROQ_API_KEY`: your Groq key.
   - `NEXT_PUBLIC_SITE_URL`: `https://trade.example.com`.
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD`, for `npm run db:seed` only.

   The script generated `AUTH_SECRET` and `CRON_SECRET` already.
6. **Deploy.**
   ```bash
   sudo bash /opt/tradesage/app/deploy/oracle/update.sh
   ```
   Run the same command after every push you want live.

Caddy obtains and renews the HTTPS certificate automatically. The site is served at
`https://trade.example.com`.

## Operations

| Task | Command |
| --- | --- |
| Logs | `journalctl -u tradesage -f` |
| Restart | `sudo systemctl restart tradesage` |
| Sweep status | `systemctl list-timers tradesage-sweep.timer` and `journalctl -u tradesage-sweep` |
| Health | `curl -s https://trade.example.com/api/health` |

If you keep Vercel as well, either leave the Vercel deployment up as a backup or remove it, so the
two don't run the daily sweep twice. The sweep is idempotent (orders are claimed before they fill),
so running both is safe.

## Real-time prices: what is free

- **Browser streaming, free.** Each visitor's browser connects straight to Yahoo's public
  streaming websocket and receives ticks within about a second. That traffic never touches your
  server, so it costs nothing on Vercel or Oracle.
- **Polling fallback.** If the stream is blocked, the app polls `/api/quotes`:
  - every 10 s while the market is open;
  - every 30 s while the stream is healthy;
  - every 60 s while the market is closed.

  Polling pauses when the tab is hidden or idle. Responses are CDN-cached, so one upstream
  request serves every viewer of a symbol.
- **Limits.** Yahoo's endpoints are unofficial, with no SLA. Some exchanges (for example NSE and
  BSE) may be delayed by up to 15 minutes. Licensed, exchange-certified real-time data, such as
  NSE via a broker API, Polygon, or IEX Cloud, is paid. For a simulator, the free feed is the
  usual choice.
