# Contribuire

Grazie per l'interesse. Il progetto nasce per l'uso di una famiglia e
resta volutamente semplice: un utente, self-hosted, niente cloud.

## Prima di proporre modifiche

- Apri una issue per discutere funzionalità nuove, soprattutto se toccano
  i calcoli: le regole CCNL/INPS vanno citate dalla fonte ufficiale
  (circolare INPS, verbale Commissione nazionale, testo CCNL), non da
  blog o servizi commerciali.
- **Mai dati personali reali** in issue, test o commit: usa nomi e codici
  fiscali fittizi.
- I soldi sono in centesimi interi, la normativa è un dato per anno in
  `packages/payroll` / `normative_years`, un cedolino finalizzato è
  immutabile (le correzioni sono revisioni): sono invarianti del progetto.

## Sviluppo

```bash
npm install
npm test
npm run build --workspace apps/web
```

Ogni modifica al motore di calcolo deve avere un test; ogni nuova tabella
normativa annuale deve riportare la fonte nel campo `source`.
