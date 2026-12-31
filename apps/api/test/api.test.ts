import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
// @ts-expect-error pg-mem non ha tipi completi per questo uso
import { DataType, newDb } from 'pg-mem';
import { buildApp } from '../src/app.ts';
import { seedNormative2026, type Queryable } from '../src/db.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

async function setup() {
  const mem = newDb();
  mem.public.registerFunction({
    name: 'gen_random_uuid',
    returns: DataType.uuid,
    implementation: () => randomUUID(), impure: true,
  });
  const { Pool } = mem.adapters.createPg();
  const pool = new Pool();
  const db: Queryable = {
    query: async (text, params) => pool.query(text, params),
  };
  await db.query(readFileSync(path.resolve(here, '../../../db/migrations/0001_init.sql'), 'utf8'));
  await db.query(readFileSync(path.resolve(here, '../../../db/migrations/0002_signatures_data.sql'), 'utf8'));
  await seedNormative2026(db);
  return { app: buildApp(db), db };
}

async function seedWorker(app: ReturnType<typeof buildApp>) {
  const employer = (await app.inject({
    method: 'POST', url: '/api/employers', payload: { name: 'Famiglia Test' },
  })).json();
  const worker = (await app.inject({
    method: 'POST', url: '/api/workers',
    payload: { employerId: employer.id, name: 'Maria Rossi', taxCode: 'RSSMRA80A41H501Z' },
  })).json();
  const contract = await app.inject({
    method: 'POST', url: `/api/workers/${worker.id}/contracts`,
    payload: {
      effectiveFrom: '2026-01-01', startDate: '2026-01-01', livello: 'B',
      hourlyWageCents: 800, weeklyHours: 5, tipoContratto: 'indeterminato',
      cuaf: 'con_cuaf', tredicesima: 'mensilizzata',
    },
  });
  assert.equal(contract.statusCode, 201, contract.body);
  return { employer, worker };
}

test('flusso completo: anteprima, bozza, finalizzazione, pagamento, trimestre', async () => {
  const { app } = await setup();
  const { worker } = await seedWorker(app);
  const input = { month: '2026-10', hoursWorked: 15 };

  const preview = await app.inject({
    method: 'POST', url: '/api/payroll/preview', payload: { workerId: worker.id, input },
  });
  assert.equal(preview.statusCode, 200, preview.body);
  assert.equal(preview.json().netCents, 12_325);

  const draft = await app.inject({
    method: 'POST', url: '/api/payroll', payload: { workerId: worker.id, input },
  });
  assert.equal(draft.statusCode, 201, draft.body);
  const period = draft.json().period;
  assert.equal(period.status, 'draft');

  // Pagamento prima della finalizzazione: rifiutato
  const earlyPay = await app.inject({
    method: 'POST', url: `/api/payroll/${period.id}/payments`,
    payload: { paidAt: '2026-11-05', amountCents: 12_325, method: 'bonifico' },
  });
  assert.equal(earlyPay.statusCode, 409);

  const finalized = await app.inject({ method: 'POST', url: `/api/payroll/${period.id}/finalize` });
  assert.equal(finalized.json().status, 'finalized');
  const refinalize = await app.inject({ method: 'POST', url: `/api/payroll/${period.id}/finalize` });
  assert.equal(refinalize.statusCode, 409);

  // Correzione di un mese finalizzato = nuova revisione, originale intatto
  const correction = await app.inject({
    method: 'POST', url: '/api/payroll',
    payload: { workerId: worker.id, input: { month: '2026-10', hoursWorked: 16 } },
  });
  assert.equal(correction.json().period.revision, 2);
  assert.equal(correction.json().period.status, 'draft');

  const pay = await app.inject({
    method: 'POST', url: `/api/payroll/${period.id}/payments`,
    payload: { paidAt: '2026-11-05', amountCents: 12_325, method: 'bonifico' },
  });
  assert.equal(pay.statusCode, 201, pay.body);
  assert.equal(pay.json().paidTotalCents, 12_325);

  const quarter = await app.inject({
    method: 'GET', url: `/api/workers/${worker.id}/contributions?year=2026&quarter=4`,
  });
  assert.equal(quarter.statusCode, 200, quarter.body);
  // La bozza di correzione non azzera il trimestre: conta l'ultima
  // revisione finalizzata/pagata (15 h × 1,76 € = 26,40 €)
  assert.equal(quarter.json().totalContributionsCents, 2640);

  // Doppio pagamento e mese inesistente rifiutati
  const repay = await app.inject({
    method: 'POST', url: `/api/payroll/${period.id}/payments`,
    payload: { paidAt: '2026-11-06', amountCents: 100 },
  });
  assert.equal(repay.statusCode, 409, repay.body);
  const badMonth = await app.inject({
    method: 'POST', url: '/api/payroll/preview',
    payload: { workerId: worker.id, input: { month: '2026-13', hoursWorked: 1 } },
  });
  assert.equal(badMonth.statusCode, 400, badMonth.body);
  // Eliminazione: pagato bloccato, bozza eliminabile
  const delPaid = await app.inject({ method: 'DELETE', url: `/api/payroll/${period.id}` });
  assert.equal(delPaid.statusCode, 409, delPaid.body);
  const delDraft = await app.inject({
    method: 'DELETE', url: `/api/payroll/${correction.json().period.id}`,
  });
  assert.equal(delDraft.statusCode, 204, delDraft.body);
  const dupContract = await app.inject({
    method: 'POST', url: `/api/workers/${worker.id}/contracts`,
    payload: {
      effectiveFrom: '2026-01-01', livello: 'B', hourlyWageCents: 900, weeklyHours: 5,
      tipoContratto: 'indeterminato', cuaf: 'con_cuaf', tredicesima: 'mensilizzata',
    },
  });
  assert.equal(dupContract.statusCode, 409, dupContract.body);
});

test('import backup HTML: anteprima con confronto e import finalizzato', async () => {
  const { app } = await setup();
  const backup = {
    datore: 'Mario Bianchi (C.F. BNCMRA80A01H501X)',
    activeWorkerId: 'worker_1',
    workers: [{
      id: 'worker_1', name: 'Maria Rossi (Colf)', cf: 'RSSMRA80A41H501Z',
      data_inizio: '2026-01-01', data_fine: '', livello: 'B', paga_oraria: 8,
      ore_sett: 5, tipo_contratto: 'indeterminato', cuaf: 'con_cuaf',
      tredicesima: 'mensilizzata',
      records: [{
        mese: '2026-10', oreLav: 15, oreFerie: 0, oreFestGodute: 0,
        oreFestLavorate: 0, oreMalattia50: 0, oreMalattia100: 0,
        bonus: 0, anticipi: 0, livello: 'B', paga_oraria: 8, ore_sett: 5,
        tipo_contratto: 'indeterminato', cuaf: 'con_cuaf',
        tredicesima: 'mensilizzata', firmaDatore: 'data:image/png;base64,xxx',
        firmaColf: null,
        calcs: { totLordo: 130, netto: 123.25, totaleMavMese: 26.4 },
      }],
    }],
  };

  const preview = await app.inject({
    method: 'POST', url: '/api/import/legacy/preview', payload: { backup },
  });
  assert.equal(preview.statusCode, 200, preview.body);
  const row = preview.json().rows[0];
  assert.equal(row.netCents, 12_325);
  assert.equal(row.diffNetCents, 0);
  assert.equal(row.diffGrossCents, 0);
  assert.equal(preview.json().signaturesPresent, 1);

  const imported = await app.inject({
    method: 'POST', url: '/api/import/legacy', payload: { backup },
  });
  assert.equal(imported.statusCode, 201, imported.body);
  assert.equal(imported.json().periods, 1);
  assert.equal(imported.json().signaturesImported, 1);

  const workers = (await app.inject({ method: 'GET', url: '/api/workers' })).json();
  const periods = (await app.inject({
    method: 'GET', url: `/api/workers/${workers[0].id}/payroll`,
  })).json();
  assert.equal(periods[0].status, 'finalized');
  assert.equal(periods[0].net_cents, 12_325);
});

test('validazione: input negativi e normativa mancante', async () => {
  const { app } = await setup();
  const { worker } = await seedWorker(app);
  const bad = await app.inject({
    method: 'POST', url: '/api/payroll/preview',
    payload: { workerId: worker.id, input: { month: '2026-10', hoursWorked: -2 } },
  });
  assert.equal(bad.statusCode, 400);
  const future = await app.inject({
    method: 'POST', url: '/api/payroll/preview',
    payload: { workerId: worker.id, input: { month: '2027-01', hoursWorked: 15 } },
  });
  assert.equal(future.statusCode, 422);
});

test('gestione anagrafiche: modifica, eliminazione protetta, export JSON', async () => {
  const { app } = await setup();
  const { employer, worker } = await seedWorker(app);

  const renamed = await app.inject({
    method: 'PATCH', url: `/api/employers/${employer.id}`,
    payload: { name: 'Famiglia Test 2', taxCode: 'TSTFML80A01H501Z' },
  });
  assert.equal(renamed.statusCode, 200, renamed.body);
  assert.equal(renamed.json().name, 'Famiglia Test 2');

  const updatedWorker = await app.inject({
    method: 'PATCH', url: `/api/workers/${worker.id}`,
    payload: { employerId: employer.id, name: 'Maria Bianchi', taxCode: null },
  });
  assert.equal(updatedWorker.statusCode, 200, updatedWorker.body);
  assert.equal(updatedWorker.json().name, 'Maria Bianchi');

  const blockedEmployer = await app.inject({ method: 'DELETE', url: `/api/employers/${employer.id}` });
  assert.equal(blockedEmployer.statusCode, 409);

  const exported = await app.inject({ method: 'GET', url: '/api/export' });
  assert.equal(exported.statusCode, 200, exported.body);
  assert.match(exported.headers['content-disposition'] as string, /cedolini-backup-.*\.json/);
  const backup = exported.json();
  assert.equal(backup.employers[0].name, 'Famiglia Test 2');
  assert.equal(backup.workers[0].name, 'Maria Bianchi');
  assert.equal(backup.contracts.length, 1);

  const deletedWorker = await app.inject({ method: 'DELETE', url: `/api/workers/${worker.id}` });
  assert.equal(deletedWorker.statusCode, 204);
  const deletedEmployer = await app.inject({ method: 'DELETE', url: `/api/employers/${employer.id}` });
  assert.equal(deletedEmployer.statusCode, 204);
});
