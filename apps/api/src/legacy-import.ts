import {
  calculatePayroll,
  type ContractTerms,
  type MonthInput,
  type NormativeYear,
} from '@cedolini/payroll';

/**
 * Import del backup JSON dell'app HTML originale (localStorage
 * `colf_payroll_multi_v1`): { datore, activeWorkerId, workers[] } dove ogni
 * worker ha i parametri contrattuali e `records[]` mensili con snapshot dei
 * parametri e, se calcolati, `calcs` e firme base64.
 */

export interface LegacyRecord {
  mese: string;
  oreLav?: number; oreFerie?: number; oreFestGodute?: number; oreFestLavorate?: number;
  oreMalattia50?: number; oreMalattia100?: number; bonus?: number; anticipi?: number;
  livello?: string; paga_oraria?: number; ore_sett?: number;
  tipo_contratto?: string; cuaf?: string; tredicesima?: string;
  firmaDatore?: string | null; firmaColf?: string | null;
  calcs?: { totLordo?: number; netto?: number; totaleMavMese?: number };
}

export interface LegacyWorker {
  id: string; name: string; cf?: string;
  data_inizio?: string; data_fine?: string;
  livello: string; paga_oraria: number; ore_sett: number;
  tipo_contratto: string; cuaf?: string; tredicesima: string;
  records: LegacyRecord[];
}

export interface LegacyBackup {
  datore: string;
  activeWorkerId?: string;
  workers: LegacyWorker[];
}

export function parseLegacyBackup(raw: unknown): LegacyBackup {
  const data = raw as Partial<LegacyBackup>;
  if (!data || !Array.isArray(data.workers)) {
    throw new Error('Backup non valido: manca la lista workers');
  }
  for (const w of data.workers) {
    if (!w.name || !Array.isArray(w.records)) {
      throw new Error(`Backup non valido: worker senza nome o records (${w.id ?? '?'})`);
    }
  }
  return { datore: data.datore ?? '', activeWorkerId: data.activeWorkerId, workers: data.workers };
}

export function legacyTerms(w: LegacyWorker, r?: LegacyRecord): ContractTerms {
  return {
    livello: ((r?.livello ?? w.livello) || 'B') as ContractTerms['livello'],
    hourlyWageCents: Math.round((r?.paga_oraria ?? w.paga_oraria ?? 0) * 100),
    weeklyHours: r?.ore_sett ?? w.ore_sett ?? 0,
    tipoContratto: (r?.tipo_contratto ?? w.tipo_contratto) === 'determinato' ? 'determinato' : 'indeterminato',
    cuaf: (r?.cuaf ?? w.cuaf) === 'senza_cuaf' ? 'senza_cuaf' : 'con_cuaf',
    tredicesima: (r?.tredicesima ?? w.tredicesima) === 'accantonata' ? 'accantonata' : 'mensilizzata',
    startDate: w.data_inizio || null,
    endDate: w.data_fine || null,
  };
}

export function legacyMonthInput(r: LegacyRecord): MonthInput {
  return {
    month: r.mese,
    hoursWorked: r.oreLav ?? 0,
    hoursVacation: r.oreFerie ?? 0,
    hoursHolidayOff: r.oreFestGodute ?? 0,
    hoursHolidayWorked: r.oreFestLavorate ?? 0,
    hoursSickFirst3Days: r.oreMalattia50 ?? 0,
    hoursSickFrom4thDay: r.oreMalattia100 ?? 0,
    bonusCents: Math.round((r.bonus ?? 0) * 100),
    advancesCents: Math.round((r.anticipi ?? 0) * 100),
  };
}

export interface LegacyComparisonRow {
  workerName: string;
  month: string;
  /** Valori ricalcolati dal nuovo motore, in centesimi. */
  grossCents: number;
  netCents: number;
  totalContributionsCents: number;
  /** Differenze rispetto ai calcs salvati dall'app HTML, se presenti (centesimi). */
  diffGrossCents: number | null;
  diffNetCents: number | null;
  diffContributionsCents: number | null;
  hasSignatures: boolean;
  warnings: string[];
}

/**
 * Ricalcola ogni mese del backup in ordine cronologico (saldi ferie/TFR e
 * base tredicesima progressivi) e confronta con i valori salvati dall'HTML.
 * Differenze di 1 centesimo possono derivare dall'arrotondamento per voce.
 */
export function compareLegacyBackup(backup: LegacyBackup, normative: NormativeYear): LegacyComparisonRow[] {
  const rows: LegacyComparisonRow[] = [];
  for (const w of backup.workers) {
    const records = [...w.records].sort((a, b) => a.mese.localeCompare(b.mese));
    let vacationBalance = 0;
    let tfrFund = 0;
    const thirteenthBaseByYear = new Map<string, number>();
    for (const r of records) {
      const year = r.mese.slice(0, 4);
      const result = calculatePayroll(legacyTerms(w, r), legacyMonthInput(r), normative, {
        openingVacationBalanceHours: vacationBalance,
        openingTfrCents: tfrFund,
        priorMonthsThirteenthBaseCents: thirteenthBaseByYear.get(year) ?? 0,
      });
      vacationBalance = result.vacation.balanceHours;
      tfrFund = result.tfr.fundCents;
      if (result.fullAccrual) {
        thirteenthBaseByYear.set(year, (thirteenthBaseByYear.get(year) ?? 0) + result.thirteenth.baseCents);
      }
      const diff = (legacy: number | undefined, cents: number) =>
        legacy === undefined ? null : cents - Math.round(legacy * 100);
      rows.push({
        workerName: w.name,
        month: r.mese,
        grossCents: result.grossCents,
        netCents: result.netCents,
        totalContributionsCents: result.totalContributionsCents,
        diffGrossCents: diff(r.calcs?.totLordo, result.grossCents),
        diffNetCents: diff(r.calcs?.netto, result.netCents),
        diffContributionsCents: diff(r.calcs?.totaleMavMese, result.totalContributionsCents),
        hasSignatures: Boolean(r.firmaDatore || r.firmaColf),
        warnings: result.warnings,
      });
    }
  }
  return rows;
}
