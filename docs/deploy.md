# Deploy — Cedolini colf

Topologia: reverse proxy esistente (Caddy con basic auth e HTTPS) →
`cedolini_api:3000` (container app, rete Docker condivisa col proxy) →
`cedolini_db` (Postgres, solo rete interna del compose, mai esposto).

> L'app non ha autenticazione propria: il blocco basic auth del proxy è
> l'unica protezione dei dati. Non pubblicare la porta 3000 su internet.

## Passi

1. DNS: record A del sottodominio scelto → IP della macchina.
2. Clone della repo sulla macchina, in una cartella a piacere.
3. `.env` da `.env.example`, con password Postgres generata sulla macchina
   (`openssl rand -hex 24`): `POSTGRES_PASSWORD` e `DATABASE_URL` coerenti,
   permessi 600. Se la rete Docker del proxy non si chiama
   `shared-network`, impostala in `PROXY_NETWORK`.
4. `docker compose up -d --build`, verifica `docker compose ps` e
   `docker compose exec api wget -qO- http://127.0.0.1:3000/health`.
   Le migrazioni e la normativa dell'anno girano all'avvio dell'API.
5. Blocco Caddy per il sottodominio: basic auth con hash generato sulla
   macchina (`caddy hash-password`), `reverse_proxy cedolini_api:3000`,
   header di sicurezza (esempio nel README). Backup del Caddyfile,
   `caddy validate`, reload.
6. Verifica da fuori: HTTPS risponde 401 senza credenziali, login ok,
   creazione di una lavoratrice di prova.
7. Backup: cron giornaliero `scripts/backup.sh` (rotazione 14 giorni).
   I dump contengono dati personali: restano sulla macchina, valutare una
   copia cifrata fuori sede.

## Aggiornamenti

`git pull && docker compose up -d --build` nella cartella del clone.
Le migrazioni nuove vengono applicate all'avvio; fai un backup del
database prima di aggiornare.
