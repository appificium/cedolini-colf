# Sicurezza

Cedolini colf tratta dati personali delicati (codici fiscali, retribuzioni,
firme). Il modello di sicurezza è **self-hosted a utente singolo**:

- L'app **non ha autenticazione propria**: va messa dietro un reverse proxy
  con autenticazione e HTTPS (es. Caddy basic auth, vedi README). Esporla
  direttamente su internet significa rendere i dati leggibili e
  modificabili da chiunque.
- Postgres non è mai esposto fuori dalla rete interna di Docker Compose.
- I backup (dump del database ed export JSON) contengono gli stessi dati
  personali: proteggili come il database, valuta copie cifrate fuori sede.
- Nessun dato viene inviato a servizi esterni: niente telemetria, niente
  chiamate di rete in uscita da parte dell'app.

## Segnalare una vulnerabilità

Apri una issue su GitHub descrivendo il problema **senza includere dati
personali reali** (niente codici fiscali, firme o cedolini veri: usa dati
fittizi). Se la vulnerabilità è grave e sfruttabile da remoto, segnalala
in modo privato tramite le security advisory di GitHub della repo.
