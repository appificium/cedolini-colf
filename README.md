# Cedolini colf

Gestione cedolini per il lavoro domestico in Italia (colf, badanti,
baby-sitter): minimi CCNL, contributi INPS e Cas.Sa.Colf, ferie, festività,
malattia, tredicesima, TFR, firme su tablet, stampa/PDF, totale trimestrale
per il versamento INPS. **Self-hosted**: gira sulla tua VPS o sul tuo
computer, i dati (codici fiscali, retribuzioni, firme) restano tuoi e non
passano da nessun servizio cloud.

Stack: React + Fastify + Postgres, deploy con Docker Compose.

> ⚠️ **Strumento di calcolo personale: non sostituisce un consulente del
> lavoro.** Le tabelle normative cambiano ogni anno (circolare INPS sui
> contributi, verbale della Commissione nazionale sui minimi CCNL):
> verificale sulle fonti ufficiali prima dell'uso e a ogni nuovo anno.
> Chi lo usa è responsabile dei cedolini che emette.

> 🔒 **L'app non ha un login proprio.** È pensata per stare dietro un
> reverse proxy con autenticazione (nell'esempio: Caddy con basic auth e
> HTTPS). **Non esporre mai la porta dell'app direttamente su internet**:
> chiunque potrebbe leggere e modificare i dati. Postgres non viene mai
> esposto.

## Funzionalità

- Più datori di lavoro e più lavoratori domestici, contratti versionati nel tempo
  (livello CCNL A–DS, paga oraria, ore settimanali, tempo determinato/
  indeterminato, regime CUAF, tredicesima mensilizzata o accantonata)
- Calcolo mensile in centesimi interi: ore ordinarie, ferie, festività
  godute e lavorate (+60%), malattia 50%/100%, bonus/straordinari, acconti
- Contributi INPS per fascia di retribuzione effettiva (o aliquota fissa
  oltre 24 ore settimanali) e Cas.Sa.Colf, quote datore e lavoratore
- Saldi progressivi di ferie e fondo TFR, avvisi per paga sotto il minimo
  CCNL, saldo ferie negativo, netto negativo
- Cedolini con stato bozza → finalizzato → pagato: dopo la finalizzazione
  sono immutabili, le correzioni creano una revisione
- Firma del datore e per quietanza disegnate sul tablet, salvate nel DB
- Totale contributi del trimestre per il versamento pagoPA/MAV INPS
- Export backup JSON completo; import del backup dell'app HTML da cui
  questo progetto è nato, con anteprima e confronto dei ricalcoli
- Normativa come dato per anno: le tabelle 2026 sono riverificate su
  Circolare INPS n. 9 del 3/2/2026 e tabella minimi del Ministero del
  Lavoro (decorrenza 1/1/2026); per un nuovo anno si aggiunge una tabella

## Limiti noti

- Solo lavoratori **non conviventi**: niente vitto/alloggio in natura
- Niente scatti di anzianità, permessi, maternità/infortunio, liquidazione
  di fine rapporto, rivalutazione annuale del TFR, riepilogo annuale per CU
- Straordinari come importo libero, senza maggiorazioni per fascia oraria
- Tredicesima accantonata pagata nel cedolino di dicembre
- Un solo utente (l'autenticazione è del reverse proxy, non dell'app)

## Installazione (Docker, consigliata)

Requisiti: una macchina con Docker e Docker Compose, un dominio o
sottodominio che punta alla macchina, Caddy (o altro reverse proxy con
HTTPS e autenticazione) già in funzione su una rete Docker condivisa.

```bash
git clone https://github.com/appificium/cedolini-colf.git
cd cedolini-colf
cp .env.example .env
# Genera una password Postgres e mettila in .env (POSTGRES_PASSWORD e
# DATABASE_URL devono coincidere):
openssl rand -hex 24
chmod 600 .env
# Rete Docker del reverse proxy (creala se non esiste):
docker network create shared-network   # oppure imposta PROXY_NETWORK in .env
docker compose up -d --build
```

Poi aggiungi al Caddyfile un blocco con basic auth (hash generato con
`caddy hash-password`) che inoltra al container `cedolini_api:3000`:

```
cedolini.tuodominio.it {
    basic_auth {
        tuoutente $2a$14$...hash...
    }
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options "nosniff"
        X-Frame-Options "DENY"
        Referrer-Policy "strict-origin-when-cross-origin"
    }
    reverse_proxy cedolini_api:3000
}
```

Verifica che senza credenziali il sito risponda 401 e che con le credenziali
si apra l'interfaccia. Dettagli e aggiornamenti in
[docs/deploy.md](docs/deploy.md); schema del database in
[docs/database.md](docs/database.md); scelte di architettura in
[docs/architettura.md](docs/architettura.md).

### Backup

`scripts/backup.sh` fa un dump compresso del database con rotazione di
14 giorni; mettilo in cron (es. `30 3 * * *`). I dump contengono dati
personali: proteggili e valuta una copia cifrata fuori sede. Dall'interfaccia
puoi anche scaricare un export JSON completo.

## Sviluppo

```bash
npm install
npm test        # test motore di calcolo + API (Postgres emulato)
npm run build --workspace apps/web
```

Struttura: `packages/payroll` motore di calcolo puro e testato,
`apps/api` API Fastify (serve anche la build web), `apps/web` interfaccia
React, `db/migrations` schema Postgres applicato all'avvio.

## Origine

Evoluzione di un'app HTML single-file (dati in localStorage) in un progetto
con repo, database e cedolini finalizzati immutabili.

## Licenza

[MIT](LICENSE): puoi usarlo, modificarlo e ridistribuirlo liberamente,
anche per fini commerciali, mantenendo l'avviso di copyright.
