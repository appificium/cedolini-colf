# Deploy VPS — Cedolini colf

Topologia: Caddy esistente (basic auth, HTTPS) → `cedolini_api:3000`
(container app, rete Docker condivisa `caddy-proxy_default`) →
`cedolini_db` (Postgres, solo rete interna del compose, mai esposto).

## Passi

1. DNS: record A `cedolini` → IP della VPS.
2. Deploy key SSH di sola lettura sulla repo privata, clone in
   `/root/cedolini-colf`.
3. `.env` con password Postgres generata sulla VPS (mai in chat):
   `POSTGRES_PASSWORD` e `DATABASE_URL` coerenti, permessi 600.
4. `docker compose up -d --build`, verifica `docker compose ps` e
   `curl -s http://localhost:3000/health` dal container o via rete Caddy.
   Le migrazioni girano all'avvio dell'API.
5. Blocco Caddy per `cedolini.appificium.cloud`: basic auth con hash
   generato sulla VPS, `reverse_proxy cedolini_api:3000`, header di
   sicurezza. Backup del Caddyfile, `caddy validate`, reload.
6. Verifica da fuori: HTTPS risponde 401 senza credenziali, login ok,
   creazione lavoratrice di prova, import backup HTML.
7. Backup: cron giornaliero `scripts/backup.sh` (rotazione 14 giorni).
   I dump contengono dati personali: restano sulla VPS, valutare copia
   cifrata fuori sede.

## Aggiornamenti

`cd /root/cedolini-colf && git pull && docker compose up -d --build`
