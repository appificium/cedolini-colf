-- Schema iniziale cedolini colf.
-- Importi in centesimi interi, ore numeric(8,2). Cedolini finalizzati immutabili:
-- le correzioni sono nuove revisioni (payroll_periods.revision).

CREATE TABLE IF NOT EXISTS employers (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    tax_code    text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workers (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    employer_id uuid NOT NULL REFERENCES employers(id),
    name        text NOT NULL,
    tax_code    text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Termini contrattuali versionati: ogni cambio (paga, livello, ore...) è una
-- nuova riga con effective_from, lo storico non viene mai riscritto.
CREATE TABLE IF NOT EXISTS contracts (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id           uuid NOT NULL REFERENCES workers(id),
    effective_from      date NOT NULL,
    start_date          date,
    end_date            date,
    livello             text NOT NULL CHECK (livello IN ('A','AS','B','BS','C','CS','D','DS')),
    hourly_wage_cents   integer NOT NULL CHECK (hourly_wage_cents >= 0),
    weekly_hours        numeric(5,2) NOT NULL CHECK (weekly_hours >= 0),
    tipo_contratto      text NOT NULL CHECK (tipo_contratto IN ('indeterminato','determinato')),
    cuaf                text NOT NULL CHECK (cuaf IN ('con_cuaf','senza_cuaf')),
    tredicesima         text NOT NULL CHECK (tredicesima IN ('accantonata','mensilizzata')),
    created_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (worker_id, effective_from)
);

-- Normativa come dato per anno: minimi CCNL, fasce INPS, Cas.Sa.Colf.
-- payload segue la forma di NormativeYear in packages/payroll.
CREATE TABLE IF NOT EXISTS normative_years (
    year        integer PRIMARY KEY,
    source      text NOT NULL,
    payload     jsonb NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payroll_periods (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    worker_id           uuid NOT NULL REFERENCES workers(id),
    contract_id         uuid NOT NULL REFERENCES contracts(id),
    month               date NOT NULL,  -- primo giorno del mese di riferimento
    revision            integer NOT NULL DEFAULT 1,
    status              text NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','finalized','paid')),
    -- Input del mese (ore e importi liberi), separati dai risultati.
    input               jsonb NOT NULL,
    -- Snapshot completo del calcolo al momento della finalizzazione,
    -- con versione del motore e anno normativo: riproducibile per sempre.
    calculation         jsonb,
    engine_version      text,
    normative_year      integer REFERENCES normative_years(year),
    gross_cents         integer,
    net_cents           integer,
    total_contributions_cents integer,
    finalized_at        timestamptz,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    UNIQUE (worker_id, month, revision)
);

CREATE TABLE IF NOT EXISTS payroll_lines (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payroll_period_id   uuid NOT NULL REFERENCES payroll_periods(id) ON DELETE CASCADE,
    code                text NOT NULL,
    label               text NOT NULL,
    kind                text NOT NULL CHECK (kind IN ('competenza','trattenuta')),
    quantity_hours      numeric(8,2),
    amount_cents        integer NOT NULL
);

-- Firme come file separati (non base64 nel JSON), con hash per integrità.
CREATE TABLE IF NOT EXISTS signatures (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payroll_period_id   uuid NOT NULL REFERENCES payroll_periods(id),
    role                text NOT NULL CHECK (role IN ('datore','lavoratore')),
    file_path           text NOT NULL,
    sha256              text NOT NULL,
    signed_at           timestamptz NOT NULL DEFAULT now(),
    UNIQUE (payroll_period_id, role)
);

CREATE TABLE IF NOT EXISTS payments (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payroll_period_id   uuid NOT NULL REFERENCES payroll_periods(id),
    paid_at             date NOT NULL,
    amount_cents        integer NOT NULL,
    method              text,
    note                text,
    created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entity      text NOT NULL,
    entity_id   uuid NOT NULL,
    action      text NOT NULL,
    detail      jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payroll_periods_worker_month_idx ON payroll_periods (worker_id, month);
CREATE INDEX IF NOT EXISTS contracts_worker_idx ON contracts (worker_id, effective_from);
