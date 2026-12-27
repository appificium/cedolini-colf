# Cedolini colf

Gestione cedolini per lavoro domestico (colf e badanti) in Italia:
minimi CCNL, contributi INPS e Cas.Sa.Colf, ferie, festività, malattia,
tredicesima, TFR, firme e PDF. Self-hosted, pensata per una famiglia.

Stack: **React + Fastify + Postgres**, deploy Docker sulla propria VPS
dietro reverse proxy con basic auth.

> ⚠️ Strumento di calcolo personale: non sostituisce un consulente del
> lavoro. Le tabelle normative vanno verificate ogni anno sulle circolari
> INPS e sul CCNL vigenti prima dell'uso.

## Struttura

- `packages/payroll` — motore di calcolo puro e testato (normativa come dato per anno)
- `apps/api` — API Fastify
- `apps/web` — interfaccia React
- `db/migrations` — schema Postgres
- `docs/architettura.md` — scelte, principi e fasi di lavoro

## Sviluppo

```bash
npm test          # test del motore di calcolo (parità con app HTML originale)
cp .env.example .env   # impostare la password Postgres
docker compose up -d   # Postgres + API (Caddy esterno per l'accesso web)
```

## Origine

Evoluzione di un'app HTML single-file (dati in localStorage) in un progetto
con repo, database e cedolini finalizzati immutabili. L'import del backup
JSON dell'app originale è previsto con report di confronto dei ricalcoli.
