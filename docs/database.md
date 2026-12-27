# Schema database — Cedolini colf

Postgres, migrazioni in `db/migrations/` applicate all'avvio dell'API.
Importi in **centesimi interi**, ore `numeric`. Un cedolino finalizzato è
immutabile: le correzioni sono nuove revisioni dello stesso mese.

```mermaid
erDiagram
    employers ||--o{ workers : "ha"
    workers ||--o{ contracts : "termini versionati"
    workers ||--o{ payroll_periods : "cedolini mensili"
    contracts ||--o{ payroll_periods : "termini applicati"
    normative_years ||--o{ payroll_periods : "tabelle dell'anno"
    payroll_periods ||--o{ payroll_lines : "voci"
    payroll_periods ||--o{ signatures : "firme"
    payroll_periods ||--o{ payments : "pagamenti"

    employers {
        uuid id PK
        text name
        text tax_code
    }
    workers {
        uuid id PK
        uuid employer_id FK
        text name
        text tax_code
    }
    contracts {
        uuid id PK
        uuid worker_id FK
        date effective_from "da quando valgono questi termini"
        date start_date
        date end_date
        text livello "A..DS"
        int hourly_wage_cents
        numeric weekly_hours
        text tipo_contratto
        text cuaf
        text tredicesima
    }
    normative_years {
        int year PK
        text source "circolare INPS / CCNL"
        jsonb payload "minimi, fasce INPS, Cas.Sa.Colf"
    }
    payroll_periods {
        uuid id PK
        uuid worker_id FK
        uuid contract_id FK
        date month "primo del mese"
        int revision
        text status "draft/finalized/paid"
        jsonb input "ore e importi inseriti"
        jsonb calculation "snapshot completo del calcolo"
        text engine_version
        int normative_year FK
        int gross_cents
        int net_cents
        int total_contributions_cents
        timestamptz finalized_at
    }
    payroll_lines {
        uuid id PK
        uuid payroll_period_id FK
        text code
        text label
        text kind "competenza/trattenuta"
        numeric quantity_hours
        int amount_cents
    }
    signatures {
        uuid id PK
        uuid payroll_period_id FK
        text role "datore/lavoratore"
        text data_url "PNG base64"
        text sha256
        timestamptz signed_at
    }
    payments {
        uuid id PK
        uuid payroll_period_id FK
        date paid_at
        int amount_cents
        text method
    }
    audit_log {
        uuid id PK
        text entity
        uuid entity_id
        text action
        jsonb detail
    }
```

## Scelte chiave

- **`contracts` versionati** (`effective_from`): un aumento di paga o un
  cambio livello è una nuova riga; i cedolini passati puntano ai termini
  che valevano allora e non cambiano mai.
- **`payroll_periods.calculation` è uno snapshot JSON** del risultato
  completo (voci, saldi ferie/TFR, contributi, avvisi) con
  `engine_version` e `normative_year`: un cedolino finalizzato resta
  riproducibile e verificabile anche dopo anni e cambi di normativa.
  Lordo, netto e contributi sono anche colonne, per storico e trimestre MAV
  senza dover leggere il JSON.
- **`payroll_lines`** duplica le voci in forma relazionale, per future
  query annuali (riepilogo CU) senza parsing JSON.
- **`normative_years.payload`**: minimi CCNL, fasce INPS e Cas.Sa.Colf sono
  dati per anno con la fonte; il 2027 si aggiunge con una riga, non con
  una modifica al codice. Se manca l'anno, l'API rifiuta il calcolo.
- **`signatures.data_url`**: PNG base64 nel DB (migrazione 0002). Per un
  uso familiare evita un volume file separato da proteggere e backuppare;
  `sha256` per l'integrità. Una firma per ruolo per cedolino.
- **Unicità**: `(worker_id, month, revision)` sui cedolini,
  `(worker_id, effective_from)` sui contratti,
  `(payroll_period_id, role)` sulle firme.
