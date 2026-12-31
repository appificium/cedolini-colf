import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import {
  calculatePayroll,
  type ContractTerms,
  type MonthInput,
  type NormativeYear,
  type PayrollResult,
} from '@cedolini/payroll';
import type { Queryable } from './db.ts';
import {
  compareLegacyBackup,
  legacyMonthInput,
  legacyTerms,
  parseLegacyBackup,
} from './legacy-import.ts';

export const ENGINE_VERSION = 'payroll-0.1.0';

const monthInputSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'mese non valido'),
  hoursWorked: z.number().min(0),
  hoursVacation: z.number().min(0).default(0),
  hoursHolidayOff: z.number().min(0).default(0),
  hoursHolidayWorked: z.number().min(0).default(0),
  hoursSickFirst3Days: z.number().min(0).default(0),
  hoursSickFrom4thDay: z.number().min(0).default(0),
  bonusCents: z.number().int().min(0).default(0),
  advancesCents: z.number().int().min(0).default(0),
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => {
  const parsed = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
}, 'data non valida');

const contractSchema = z.object({
  effectiveFrom: isoDate,
  startDate: isoDate.nullable().optional(),
  endDate: isoDate.nullable().optional(),
  livello: z.enum(['A', 'AS', 'B', 'BS', 'C', 'CS', 'D', 'DS']),
  hourlyWageCents: z.number().int().positive(),
  weeklyHours: z.number().positive().max(60),
  tipoContratto: z.enum(['indeterminato', 'determinato']),
  cuaf: z.enum(['con_cuaf', 'senza_cuaf']),
  tredicesima: z.enum(['accantonata', 'mensilizzata']),
});

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const err = new Error(result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    (err as any).statusCode = 400;
    throw err;
  }
  return result.data;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function idParam(req: { params: unknown }): string {
  const { id } = req.params as { id: string };
  if (!UUID_RE.test(id)) {
    const err = new Error('Identificativo non valido');
    (err as any).statusCode = 400;
    throw err;
  }
  return id;
}

function conflict(message: string): Error {
  const err = new Error(message);
  (err as any).statusCode = 409;
  return err;
}

function notFound(what: string): Error {
  const err = new Error(`${what} non trovato`);
  (err as any).statusCode = 404;
  return err;
}

async function normativeForYear(db: Queryable, year: number): Promise<NormativeYear> {
  const { rows } = await db.query('SELECT payload FROM normative_years WHERE year = $1', [year]);
  if (!rows[0]) {
    const err = new Error(`Normativa ${year} non presente: inserirla in normative_years prima di calcolare`);
    (err as any).statusCode = 422;
    throw err;
  }
  return typeof rows[0].payload === 'string' ? JSON.parse(rows[0].payload) : rows[0].payload;
}

async function contractForMonth(db: Queryable, workerId: string, month: string) {
  const { rows } = await db.query(
    `SELECT * FROM contracts WHERE worker_id = $1 AND effective_from <= ($2 || '-01')::date
       + interval '1 month' - interval '1 day'
     ORDER BY effective_from DESC LIMIT 1`,
    [workerId, month],
  );
  if (!rows[0]) throw notFound(`Contratto per il mese ${month}`);
  return rows[0];
}

function termsFromContract(c: any): ContractTerms {
  const iso = (d: unknown) =>
    d === null || d === undefined ? null : d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  return {
    livello: c.livello,
    hourlyWageCents: c.hourly_wage_cents,
    weeklyHours: Number(c.weekly_hours),
    tipoContratto: c.tipo_contratto,
    cuaf: c.cuaf,
    tredicesima: c.tredicesima,
    startDate: iso(c.start_date),
    endDate: iso(c.end_date),
  };
}

/** Saldi progressivi dai mesi precedenti (ultima revisione di ogni mese). */
async function contextForMonth(db: Queryable, workerId: string, month: string) {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (month) month, calculation FROM payroll_periods
     WHERE worker_id = $1 AND month < ($2 || '-01')::date AND calculation IS NOT NULL
     ORDER BY month, revision DESC`,
    [workerId, month],
  );
  let vacationBalance = 0;
  let tfrFund = 0;
  let priorThirteenthBase = 0;
  for (const row of rows) {
    const calc: PayrollResult =
      typeof row.calculation === 'string' ? JSON.parse(row.calculation) : row.calculation;
    vacationBalance = calc.vacation.balanceHours;
    tfrFund = calc.tfr.fundCents;
    if (calc.month.startsWith(month.slice(0, 4)) && calc.fullAccrual) {
      priorThirteenthBase += calc.thirteenth.baseCents;
    }
  }
  return {
    openingVacationBalanceHours: vacationBalance,
    openingTfrCents: tfrFund,
    priorMonthsThirteenthBaseCents: priorThirteenthBase,
  };
}

async function computeForWorker(
  db: Queryable,
  workerId: string,
  input: MonthInput,
): Promise<{ contract: any; result: PayrollResult }> {
  const contract = await contractForMonth(db, workerId, input.month);
  const normative = await normativeForYear(db, Number(input.month.slice(0, 4)));
  const context = await contextForMonth(db, workerId, input.month);
  const result = calculatePayroll(termsFromContract(contract), input, normative, context);
  return { contract, result };
}

async function savePeriod(
  db: Queryable,
  workerId: string,
  contractId: string,
  input: MonthInput,
  result: PayrollResult,
  status: 'draft' | 'finalized',
) {
  const { rows: existing } = await db.query(
    `SELECT id, revision, status FROM payroll_periods
     WHERE worker_id = $1 AND month = ($2 || '-01')::date ORDER BY revision DESC LIMIT 1`,
    [workerId, input.month],
  );
  const latest = existing[0];
  // Bozza esistente: si aggiorna. Finalizzato: nuova revisione, mai riscritto.
  if (latest && latest.status === 'draft' && status === 'draft') {
    const { rows } = await db.query(
      `UPDATE payroll_periods SET contract_id = $2, input = $3, calculation = $4,
         engine_version = $5, normative_year = $6, gross_cents = $7, net_cents = $8,
         total_contributions_cents = $9, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [
        latest.id, contractId, JSON.stringify(input), JSON.stringify(result),
        ENGINE_VERSION, result.normativeYear, result.grossCents, result.netCents,
        result.totalContributionsCents,
      ],
    );
    await replaceLines(db, latest.id, result);
    return rows[0];
  }
  const revision = latest ? latest.revision + 1 : 1;
  const { rows } = await db.query(
    `INSERT INTO payroll_periods
       (worker_id, contract_id, month, revision, status, input, calculation,
        engine_version, normative_year, gross_cents, net_cents,
        total_contributions_cents, finalized_at)
     VALUES ($1, $2, ($3 || '-01')::date, $4, $5, $6, $7, $8, $9, $10, $11, $12,
             CASE WHEN $5 = 'finalized' THEN now() ELSE NULL END)
     RETURNING *`,
    [
      workerId, contractId, input.month, revision, status,
      JSON.stringify(input), JSON.stringify(result), ENGINE_VERSION,
      result.normativeYear, result.grossCents, result.netCents,
      result.totalContributionsCents,
    ],
  );
  await replaceLines(db, rows[0].id, result);
  return rows[0];
}

async function replaceLines(db: Queryable, periodId: string, result: PayrollResult) {
  await db.query('DELETE FROM payroll_lines WHERE payroll_period_id = $1', [periodId]);
  for (const line of result.lines) {
    await db.query(
      `INSERT INTO payroll_lines (payroll_period_id, code, label, kind, quantity_hours, amount_cents)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [periodId, line.code, line.label, line.kind, line.quantityHours, line.amountCents],
    );
  }
}

export function buildApp(db: Queryable, options: { staticDir?: string } = {}): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 10 * 1024 * 1024 });

  if (options.staticDir && existsSync(options.staticDir)) {
    app.register(fastifyStatic, { root: options.staticDir, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Non trovato' });
      return reply.sendFile('index.html');
    });
  }

  app.setErrorHandler((err: Error, _req, reply) => {
    const code = (err as any).code;
    if (code === '23505') return reply.status(409).send({ error: 'Record duplicato: esiste già un elemento con gli stessi dati chiave.' });
    if (code === '23503') return reply.status(409).send({ error: 'Riferimento non valido: elemento collegato inesistente.' });
    if (code === '22P02') return reply.status(400).send({ error: 'Valore non valido.' });
    const status = (err as any).statusCode ?? 500;
    if (status >= 500) {
      console.error(err);
      return reply.status(500).send({ error: 'Errore interno: riprova o controlla i log del server.' });
    }
    return reply.status(status).send({ error: err.message });
  });

  app.get('/health', async () => ({ status: 'ok', service: 'cedolini-colf-api' }));

  app.get('/api/employers', async () => (await db.query('SELECT * FROM employers ORDER BY created_at')).rows);
  app.post('/api/employers', async (req, reply) => {
    const body = parse(z.object({ name: z.string().min(1), taxCode: z.string().optional() }), req.body);
    const { rows } = await db.query(
      'INSERT INTO employers (name, tax_code) VALUES ($1, $2) RETURNING *',
      [body.name, body.taxCode ?? null],
    );
    return reply.status(201).send(rows[0]);
  });

  app.patch('/api/employers/:id', async (req) => {
    const id = idParam(req);
    const body = parse(
      z.object({ name: z.string().trim().min(1), taxCode: z.string().trim().nullable().optional() }),
      req.body,
    );
    const { rows } = await db.query(
      'UPDATE employers SET name = $2, tax_code = $3 WHERE id = $1 RETURNING *',
      [id, body.name, body.taxCode || null],
    );
    if (!rows[0]) throw notFound('Datore');
    return rows[0];
  });

  app.delete('/api/employers/:id', async (req, reply) => {
    const id = idParam(req);
    const { rows: linked } = await db.query('SELECT count(*)::int AS n FROM workers WHERE employer_id = $1', [id]);
    if (linked[0].n > 0) {
      const err = new Error('Impossibile eliminare: ci sono lavoratori collegati a questo datore.');
      (err as any).statusCode = 409;
      throw err;
    }
    const { rows } = await db.query('DELETE FROM employers WHERE id = $1 RETURNING id', [id]);
    if (!rows[0]) throw notFound('Datore');
    return reply.status(204).send();
  });

  app.get('/api/workers', async () => (await db.query('SELECT * FROM workers ORDER BY created_at')).rows);
  app.post('/api/workers', async (req, reply) => {
    const body = parse(
      z.object({ employerId: z.string().uuid(), name: z.string().min(1), taxCode: z.string().optional() }),
      req.body,
    );
    const { rows: emp } = await db.query('SELECT id FROM employers WHERE id = $1', [body.employerId]);
    if (!emp[0]) throw notFound('Datore');
    const { rows } = await db.query(
      'INSERT INTO workers (employer_id, name, tax_code) VALUES ($1, $2, $3) RETURNING *',
      [body.employerId, body.name, body.taxCode ?? null],
    );
    return reply.status(201).send(rows[0]);
  });

  app.patch('/api/workers/:id', async (req) => {
    const id = idParam(req);
    const body = parse(
      z.object({
        employerId: z.string().uuid(),
        name: z.string().trim().min(1),
        taxCode: z.string().trim().nullable().optional(),
      }),
      req.body,
    );
    const { rows: emp } = await db.query('SELECT id FROM employers WHERE id = $1', [body.employerId]);
    if (!emp[0]) throw notFound('Datore');
    const { rows } = await db.query(
      'UPDATE workers SET employer_id = $2, name = $3, tax_code = $4 WHERE id = $1 RETURNING *',
      [id, body.employerId, body.name, body.taxCode || null],
    );
    if (!rows[0]) throw notFound('Lavoratore');
    return rows[0];
  });

  app.delete('/api/workers/:id', async (req, reply) => {
    const id = idParam(req);
    const { rows: linked } = await db.query(
      'SELECT count(*)::int AS n FROM payroll_periods WHERE worker_id = $1', [id],
    );
    if (linked[0].n > 0) {
      const err = new Error('Impossibile eliminare: ci sono cedolini registrati per questo lavoratore.');
      (err as any).statusCode = 409;
      throw err;
    }
    await db.query('DELETE FROM contracts WHERE worker_id = $1', [id]);
    const { rows } = await db.query('DELETE FROM workers WHERE id = $1 RETURNING id', [id]);
    if (!rows[0]) throw notFound('Lavoratore');
    return reply.status(204).send();
  });

  /** Export JSON completo: backup leggibile di tutti i dati. */
  app.get('/api/export', async (_req, reply) => {
    const tables = ['employers', 'workers', 'contracts', 'payroll_periods', 'payroll_lines', 'signatures', 'payments', 'normative_years'];
    const data: Record<string, unknown> = {
      app: 'cedolini-colf', version: 1, exportedAt: new Date().toISOString(),
    };
    for (const table of tables) {
      data[table] = (await db.query(`SELECT * FROM ${table}`)).rows;
    }
    const filename = `cedolini-backup-${new Date().toISOString().slice(0, 10)}.json`;
    return reply
      .header('content-type', 'application/json; charset=utf-8')
      .header('content-disposition', `attachment; filename="${filename}"`)
      .send(JSON.stringify(data, null, 2));
  });

  app.post('/api/workers/:id/contracts', async (req, reply) => {
    const id = idParam(req);
    const body = parse(contractSchema, req.body);
    const { rows: wk } = await db.query('SELECT id FROM workers WHERE id = $1', [id]);
    if (!wk[0]) throw notFound('Lavoratore');
    const { rows: dup } = await db.query(
      'SELECT id FROM contracts WHERE worker_id = $1 AND effective_from = $2', [id, body.effectiveFrom]);
    if (dup[0]) throw conflict(`Esistono già termini contrattuali validi dal ${body.effectiveFrom}: usa una data diversa per la nuova versione.`);
    const { rows } = await db.query(
      `INSERT INTO contracts
         (worker_id, effective_from, start_date, end_date, livello, hourly_wage_cents,
          weekly_hours, tipo_contratto, cuaf, tredicesima)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        id, body.effectiveFrom, body.startDate ?? null, body.endDate ?? null,
        body.livello, body.hourlyWageCents, body.weeklyHours,
        body.tipoContratto, body.cuaf, body.tredicesima,
      ],
    );
    return reply.status(201).send(rows[0]);
  });

  app.get('/api/workers/:id/contracts', async (req) => {
    const id = idParam(req);
    return (await db.query('SELECT * FROM contracts WHERE worker_id = $1 ORDER BY effective_from', [id])).rows;
  });

  app.get('/api/normative', async () =>
    (await db.query('SELECT year, source FROM normative_years ORDER BY year')).rows,
  );

  /** Anteprima calcolo senza salvare. */
  app.post('/api/payroll/preview', async (req) => {
    const body = parse(z.object({ workerId: z.string().uuid(), input: monthInputSchema }), req.body);
    const { result } = await computeForWorker(db, body.workerId, body.input as MonthInput);
    return result;
  });

  /** Crea o aggiorna la bozza del mese. */
  app.post('/api/payroll', async (req, reply) => {
    const body = parse(z.object({ workerId: z.string().uuid(), input: monthInputSchema }), req.body);
    const { contract, result } = await computeForWorker(db, body.workerId, body.input as MonthInput);
    const period = await savePeriod(db, body.workerId, contract.id, body.input as MonthInput, result, 'draft');
    return reply.status(201).send({ period, result });
  });

  app.get('/api/workers/:id/payroll', async (req) => {
    const id = idParam(req);
    return (
      await db.query(
        `SELECT DISTINCT ON (month) * FROM payroll_periods WHERE worker_id = $1
         ORDER BY month, revision DESC`,
        [id],
      )
    ).rows;
  });

  /** Finalizza: da qui il cedolino è immutabile, le correzioni sono revisioni. */
  app.post('/api/payroll/:id/finalize', async (req) => {
    const id = idParam(req);
    const { rows: self } = await db.query('SELECT worker_id, month, revision FROM payroll_periods WHERE id = $1', [id]);
    if (!self[0]) throw notFound('Cedolino');
    const { rows: latest } = await db.query(
      'SELECT max(revision)::int AS rev FROM payroll_periods WHERE worker_id = $1 AND month = $2',
      [self[0].worker_id, self[0].month]);
    if (latest[0].rev > self[0].revision) {
      throw conflict('Esiste una revisione più recente di questo cedolino: finalizza quella.');
    }
    const { rows } = await db.query(
      `UPDATE payroll_periods SET status = 'finalized', finalized_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'draft' RETURNING *`,
      [id],
    );
    if (!rows[0]) {
      const { rows: found } = await db.query('SELECT status FROM payroll_periods WHERE id = $1', [id]);
      if (!found[0]) throw notFound('Cedolino');
      const err = new Error(`Cedolino già ${found[0].status}: per correggerlo crea una nuova revisione`);
      (err as any).statusCode = 409;
      throw err;
    }
    await db.query(
      'INSERT INTO audit_log (entity, entity_id, action) VALUES ($1, $2, $3)',
      ['payroll_period', id, 'finalized'],
    );
    return rows[0];
  });

  /** Elimina un cedolino (bozza o finalizzato senza pagamenti). */
  app.delete('/api/payroll/:id', async (req, reply) => {
    const id = idParam(req);
    const { rows: period } = await db.query('SELECT * FROM payroll_periods WHERE id = $1', [id]);
    if (!period[0]) throw notFound('Cedolino');
    if (period[0].status === 'paid') {
      throw conflict('Cedolino già pagato: non può essere eliminato.');
    }
    const { rows: pays } = await db.query(
      'SELECT count(*)::int AS n FROM payments WHERE payroll_period_id = $1', [id]);
    if (pays[0].n > 0) {
      throw conflict('Ci sono pagamenti registrati su questo cedolino: eliminazione bloccata.');
    }
    await db.query(
      'INSERT INTO audit_log (entity, entity_id, action, detail) VALUES ($1,$2,$3,$4)',
      ['payroll_period', id, 'deleted',
       JSON.stringify({ month: period[0].month, revision: period[0].revision, status: period[0].status })],
    );
    await db.query('DELETE FROM signatures WHERE payroll_period_id = $1', [id]);
    await db.query('DELETE FROM payroll_periods WHERE id = $1', [id]);
    return reply.status(204).send();
  });

  app.post('/api/payroll/:id/payments', async (req, reply) => {
    const id = idParam(req);
    const body = parse(
      z.object({
        paidAt: isoDate,
        amountCents: z.number().int().positive(),
        method: z.string().optional(),
        note: z.string().optional(),
      }),
      req.body,
    );
    const { rows: period } = await db.query('SELECT * FROM payroll_periods WHERE id = $1', [id]);
    if (!period[0]) throw notFound('Cedolino');
    if (period[0].status === 'draft') {
      throw conflict('Finalizza il cedolino prima di registrare il pagamento');
    }
    if (period[0].status === 'paid') {
      throw conflict('Cedolino già pagato per intero.');
    }
    if (period[0].net_cents <= 0) {
      throw conflict('Netto non positivo: nessun pagamento da registrare.');
    }
    const { rows: already } = await db.query(
      'SELECT COALESCE(SUM(amount_cents),0)::int AS total FROM payments WHERE payroll_period_id = $1', [id]);
    if (already[0].total + body.amountCents > period[0].net_cents) {
      throw conflict('Importo superiore al netto residuo da pagare.');
    }
    const { rows } = await db.query(
      `INSERT INTO payments (payroll_period_id, paid_at, amount_cents, method, note)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, body.paidAt, body.amountCents, body.method ?? null, body.note ?? null],
    );
    const { rows: sums } = await db.query(
      'SELECT COALESCE(SUM(amount_cents),0)::int AS total FROM payments WHERE payroll_period_id = $1',
      [id],
    );
    if (sums[0].total >= period[0].net_cents) {
      await db.query(
        "UPDATE payroll_periods SET status = 'paid', updated_at = now() WHERE id = $1",
        [id],
      );
    }
    return reply.status(201).send({ payment: rows[0], paidTotalCents: sums[0].total, netCents: period[0].net_cents });
  });

  app.get('/api/payroll/:id/signatures', async (req) => {
    const id = idParam(req);
    return (await db.query(
      'SELECT role, data_url, sha256, signed_at FROM signatures WHERE payroll_period_id = $1', [id],
    )).rows;
  });

  app.post('/api/payroll/:id/signatures', async (req, reply) => {
    const id = idParam(req);
    const body = parse(z.object({
      role: z.enum(['datore', 'lavoratore']),
      dataUrl: z.string().startsWith('data:image/png;base64,').max(2_000_000),
    }), req.body);
    const { rows: period } = await db.query('SELECT id FROM payroll_periods WHERE id = $1', [id]);
    if (!period[0]) throw notFound('Cedolino');
    const sha256 = createHash('sha256').update(body.dataUrl).digest('hex');
    const { rows } = await db.query(
      `INSERT INTO signatures (payroll_period_id, role, data_url, sha256)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (payroll_period_id, role)
       DO UPDATE SET data_url = EXCLUDED.data_url, sha256 = EXCLUDED.sha256, signed_at = now()
       RETURNING role, sha256, signed_at`,
      [id, body.role, body.dataUrl, sha256],
    );
    return reply.status(201).send(rows[0]);
  });

  /** Totale contributi del trimestre (base per il versamento MAV INPS). */
  app.get('/api/workers/:id/contributions', async (req) => {
    const id = idParam(req);
    const query = parse(
      z.object({ year: z.coerce.number().int(), quarter: z.coerce.number().int().min(1).max(4) }),
      req.query,
    );
    const firstMonth = (query.quarter - 1) * 3 + 1;
    const from = `${query.year}-${String(firstMonth).padStart(2, '0')}-01`;
    const toDate = new Date(Date.UTC(query.year, firstMonth - 1 + 3, 1));
    const to = toDate.toISOString().slice(0, 10);
    const { rows } = await db.query(
      `SELECT month, total_contributions_cents, status FROM (
         SELECT DISTINCT ON (month) month, total_contributions_cents, status, revision
         FROM payroll_periods WHERE worker_id = $1 AND status IN ('finalized','paid')
         ORDER BY month, revision DESC
       ) latest
       WHERE month >= $2::date AND month < $3::date
       ORDER BY month`,
      [id, from, to],
    );
    return {
      year: query.year,
      quarter: query.quarter,
      months: rows,
      totalContributionsCents: rows.reduce((sum, r) => sum + r.total_contributions_cents, 0),
    };
  });

  /** Anteprima import backup HTML: ricalcolo e confronto, senza salvare nulla. */
  app.post('/api/import/legacy/preview', async (req) => {
    const backup = parseLegacyBackup((req.body as any)?.backup ?? req.body);
    const years = [...new Set(backup.workers.flatMap((w) => w.records.map((r) => Number(r.mese.slice(0, 4)))))];
    const rows = [];
    for (const year of years) {
      const normative = await normativeForYear(db, year);
      const subset = {
        ...backup,
        workers: backup.workers.map((w) => ({
          ...w,
          records: w.records.filter((r) => r.mese.startsWith(String(year))),
        })),
      };
      rows.push(...compareLegacyBackup(subset, normative));
    }
    return {
      employer: backup.datore,
      workers: backup.workers.map((w) => ({ name: w.name, months: w.records.length })),
      rows,
      signaturesPresent: rows.filter((r) => r.hasSignatures).length,
    };
  });

  /**
   * Import effettivo del backup HTML: crea datore, lavoratori, contratti e
   * cedolini già finalizzati (sono storia), firme incluse.
   */
  app.post('/api/import/legacy', async (req, reply) => {
    const backup = parseLegacyBackup((req.body as any)?.backup ?? req.body);
    // Preflight: normativa presente per tutti gli anni, così l'import non si
    // interrompe a metà lasciando dati parziali.
    for (const year of new Set(backup.workers.flatMap((w) => w.records.map((r) => Number(r.mese.slice(0, 4)))))) {
      await normativeForYear(db, year);
    }
    const { rows: dupImport } = await db.query(
      `SELECT w.id FROM workers w JOIN employers e ON e.id = w.employer_id
       WHERE e.name = $1 AND w.name = ANY($2) LIMIT 1`,
      [backup.datore || 'Datore di lavoro', backup.workers.map((w) => w.name)]);
    if (dupImport[0]) {
      throw conflict('Questo backup sembra già importato (datore e lavoratore già presenti): importazione annullata per non duplicare i cedolini.');
    }
    const { rows: employerRows } = await db.query(
      'INSERT INTO employers (name) VALUES ($1) RETURNING *',
      [backup.datore || 'Datore di lavoro'],
    );
    const employer = employerRows[0];
    let periods = 0;
    let signaturesSkipped = 0;
    let signaturesImported = 0;
    for (const w of backup.workers) {
      const { rows: workerRows } = await db.query(
        'INSERT INTO workers (employer_id, name, tax_code) VALUES ($1,$2,$3) RETURNING *',
        [employer.id, w.name, w.cf || null],
      );
      const worker = workerRows[0];
      const records = [...w.records].sort((a, b) => a.mese.localeCompare(b.mese));
      const effectiveFrom = w.data_inizio || (records[0] ? `${records[0].mese}-01` : '2026-01-01');
      const terms = legacyTerms(w);
      const { rows: contractRows } = await db.query(
        `INSERT INTO contracts
           (worker_id, effective_from, start_date, end_date, livello, hourly_wage_cents,
            weekly_hours, tipo_contratto, cuaf, tredicesima)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [
          worker.id, effectiveFrom, terms.startDate, terms.endDate, terms.livello,
          terms.hourlyWageCents, terms.weeklyHours, terms.tipoContratto,
          terms.cuaf, terms.tredicesima,
        ],
      );
      for (const r of records) {
        const legacySignatures: Array<['datore' | 'lavoratore', string | null | undefined]> = [
          ['datore', r.firmaDatore], ['lavoratore', r.firmaColf],
        ];
        const input = legacyMonthInput(r);
        const normative = await normativeForYear(db, Number(r.mese.slice(0, 4)));
        const context = await contextForMonth(db, worker.id, r.mese);
        const result = calculatePayroll(legacyTerms(w, r), input, normative, context);
        const period = await savePeriod(db, worker.id, contractRows[0].id, input, result, 'finalized');
        for (const [role, dataUrl] of legacySignatures) {
          if (dataUrl?.startsWith('data:image/')) {
            await db.query(
              `INSERT INTO signatures (payroll_period_id, role, data_url, sha256)
               VALUES ($1,$2,$3,$4) ON CONFLICT (payroll_period_id, role) DO NOTHING`,
              [period.id, role, dataUrl, createHash('sha256').update(dataUrl).digest('hex')],
            );
            signaturesImported += 1;
          } else if (dataUrl) {
            signaturesSkipped += 1;
          }
        }
        periods += 1;
      }
    }
    await db.query(
      'INSERT INTO audit_log (entity, entity_id, action, detail) VALUES ($1,$2,$3,$4)',
      ['employer', employer.id, 'legacy_import', JSON.stringify({ periods, signaturesImported, signaturesSkipped })],
    );
    return reply.status(201).send({ employer, workers: backup.workers.length, periods, signaturesImported, signaturesSkipped });
  });

  return app;
}
