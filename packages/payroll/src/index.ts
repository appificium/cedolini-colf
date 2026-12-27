/**
 * Motore di calcolo cedolini lavoro domestico.
 *
 * Estratto dall'app HTML single-file originale (v4.1, normativa 2026) con due
 * differenze deliberate:
 *  - gli importi sono in centesimi interi e ogni voce è arrotondata al
 *    centesimo, invece dei float con arrotondamento parziale dell'originale;
 *  - il netto negativo non viene tagliato a zero: viene restituito così com'è
 *    e segnalato in `warnings`, perché nasconderlo maschera gli errori.
 *
 * La normativa è un dato (NormativeYear), non codice: per un nuovo anno si
 * aggiunge una tabella, i cedolini degli anni passati restano riproducibili.
 */

export type Livello = 'A' | 'AS' | 'B' | 'BS' | 'C' | 'CS' | 'D' | 'DS';
export type TipoContratto = 'indeterminato' | 'determinato';
export type RegimeCuaf = 'con_cuaf' | 'senza_cuaf';
export type GestioneTredicesima = 'accantonata' | 'mensilizzata';

export interface InpsBracket {
  /** Soglia superiore della retribuzione oraria effettiva (con rateo 13esima), in centesimi. null = ultima fascia. */
  maxEffectiveWageCents: number | null;
  employeeCentsPerHour: number;
  totalCentsPerHour: Record<TipoContratto, Record<RegimeCuaf, number>>;
}

export interface NormativeYear {
  year: number;
  /** Riferimento della fonte (es. circolare INPS), da verificare a ogni aggiornamento. */
  source: string;
  minimiCentsPerHour: Record<Livello, number>;
  /** Fasce per contratti fino a 24 ore settimanali, in ordine crescente. */
  inpsBracketsUpTo24h: InpsBracket[];
  /** Aliquota fissa per contratti da 25 ore settimanali in su. */
  inpsFrom25h: Omit<InpsBracket, 'maxEffectiveWageCents'>;
  cassaColfCentsPerHour: { employee: number; employer: number };
  /** Maggiorazione festività lavorata (0.60 = +60%). */
  holidayWorkedSurcharge: number;
  /** Percentuale malattia primi 3 giorni (0.50) e dal 4° giorno (1). */
  sickFirst3DaysRate: number;
  sickFrom4thDayRate: number;
  /** Giorni di calendario minimi nel mese perché maturi il rateo pieno. */
  minCalendarDaysForFullAccrual: number;
  /** Settimane di ferie annue (26 giorni lavorativi = 4,3333 settimane). */
  vacationWeeksPerYear: number;
  /** Divisore TFR (art. 2120 c.c.). */
  tfrDivisor: number;
}

/** Tabelle 2026 riverificate il 27/12/2026 su fonti ufficiali:
 * minimi orari non conviventi: Ministero del Lavoro, tabella minimi retributivi
 * decorrenza 1/1/2026 (Commissione nazionale 11/2/2026);
 * contributi INPS: Circolare n. 9 del 3/2/2026;
 * Cas.Sa.Colf: art. 54 CCNL (0,06 €/h, codice F2). */
export const NORMATIVE_2026: NormativeYear = {
  year: 2026,
  source: 'Minimi: Ministero del Lavoro, tabella 1/1/2026 (Commissione nazionale 11/2/2026); INPS: Circolare n. 9 del 3/2/2026; Cas.Sa.Colf: art. 54 CCNL, codice F2 — riverificato 27/12/2026',
  minimiCentsPerHour: { A: 651, AS: 676, B: 701, BS: 745, C: 786, CS: 830, D: 957, DS: 997 },
  inpsBracketsUpTo24h: [
    {
      maxEffectiveWageCents: 961,
      employeeCentsPerHour: 43,
      totalCentsPerHour: {
        indeterminato: { con_cuaf: 170, senza_cuaf: 171 },
        determinato: { con_cuaf: 182, senza_cuaf: 183 },
      },
    },
    {
      maxEffectiveWageCents: 1170,
      employeeCentsPerHour: 48,
      totalCentsPerHour: {
        indeterminato: { con_cuaf: 192, senza_cuaf: 193 },
        determinato: { con_cuaf: 205, senza_cuaf: 206 },
      },
    },
    {
      maxEffectiveWageCents: null,
      employeeCentsPerHour: 59,
      totalCentsPerHour: {
        indeterminato: { con_cuaf: 234, senza_cuaf: 235 },
        determinato: { con_cuaf: 250, senza_cuaf: 251 },
      },
    },
  ],
  inpsFrom25h: {
    employeeCentsPerHour: 31,
    totalCentsPerHour: {
      indeterminato: { con_cuaf: 124, senza_cuaf: 125 },
      determinato: { con_cuaf: 132, senza_cuaf: 133 },
    },
  },
  cassaColfCentsPerHour: { employee: 2, employer: 4 },
  holidayWorkedSurcharge: 0.6,
  sickFirst3DaysRate: 0.5,
  sickFrom4thDayRate: 1,
  minCalendarDaysForFullAccrual: 15,
  vacationWeeksPerYear: 4.3333,
  tfrDivisor: 13.5,
};

export interface ContractTerms {
  livello: Livello;
  hourlyWageCents: number;
  weeklyHours: number;
  tipoContratto: TipoContratto;
  cuaf: RegimeCuaf;
  tredicesima: GestioneTredicesima;
  /** Data inizio contratto ISO (YYYY-MM-DD), se nota. */
  startDate?: string | null;
  /** Data fine contratto ISO (YYYY-MM-DD), null se in corso. */
  endDate?: string | null;
}

export interface MonthInput {
  /** Mese di riferimento YYYY-MM. */
  month: string;
  hoursWorked: number;
  hoursVacation: number;
  hoursHolidayOff: number;
  hoursHolidayWorked: number;
  hoursSickFirst3Days: number;
  hoursSickFrom4thDay: number;
  /** Straordinari/bonus come importo libero, in centesimi (come nell'originale). */
  bonusCents: number;
  /** Acconti/anticipi già erogati, in centesimi. */
  advancesCents: number;
}

export interface PayrollContext {
  /** Saldo ferie (ore) a inizio mese, dai mesi precedenti. */
  openingVacationBalanceHours?: number;
  /** Fondo TFR (centesimi) a inizio mese, dai mesi precedenti. */
  openingTfrCents?: number;
  /**
   * Base tredicesima già maturata nei mesi precedenti dello stesso anno
   * (centesimi), usata solo a dicembre con tredicesima accantonata.
   */
  priorMonthsThirteenthBaseCents?: number;
}

export interface PayrollLine {
  code: string;
  label: string;
  quantityHours: number | null;
  amountCents: number;
  kind: 'competenza' | 'trattenuta';
}

export interface PayrollResult {
  month: string;
  normativeYear: number;
  lines: PayrollLine[];
  paidHours: number;
  grossCents: number;
  employeeDeductionsCents: number;
  netCents: number;
  inps: { employeeCents: number; employerCents: number; employeeCentsPerHour: number; employerCentsPerHour: number };
  cassaColf: { employeeCents: number; employerCents: number };
  /** Totale da versare (INPS + Cas.Sa.Colf, entrambe le quote) per il mese. */
  totalContributionsCents: number;
  thirteenth: { accruedCents: number; paidInSlipCents: number; baseCents: number };
  vacation: { accruedHours: number; takenHours: number; balanceHours: number };
  tfr: { monthCents: number; fundCents: number };
  calendarDaysInForce: number;
  fullAccrual: boolean;
  warnings: string[];
}

const roundCents = (value: number): number => Math.round(value);

function assertNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} deve essere un numero >= 0, ricevuto: ${value}`);
  }
}

/** Giorni di calendario del mese in cui il contratto è in vigore. */
export function activeCalendarDaysInMonth(month: string, startDate?: string | null, endDate?: string | null): number {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) throw new Error(`Mese non valido (atteso YYYY-MM): ${month}`);
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const last = new Date(Date.UTC(year, monthIndex + 1, 0));
  let from = first;
  let to = last;
  if (startDate) {
    const start = new Date(`${startDate}T00:00:00Z`);
    if (start > from) from = start;
  }
  if (endDate) {
    const end = new Date(`${endDate}T00:00:00Z`);
    if (end < to) to = end;
  }
  if (to < from) return 0;
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000) + 1;
}

export interface InpsRates {
  employeeCentsPerHour: number;
  employerCentsPerHour: number;
  totalCentsPerHour: number;
}

export function inpsRates(terms: ContractTerms, normative: NormativeYear): InpsRates {
  // Retribuzione oraria effettiva comprensiva del rateo di tredicesima (+1/12).
  const effectiveWageCents = terms.hourlyWageCents + terms.hourlyWageCents / 12;
  const bracket =
    terms.weeklyHours > 24
      ? normative.inpsFrom25h
      : normative.inpsBracketsUpTo24h.find(
          (b) => b.maxEffectiveWageCents === null || effectiveWageCents <= b.maxEffectiveWageCents,
        );
  if (!bracket) throw new Error('Nessuna fascia INPS applicabile');
  const total = bracket.totalCentsPerHour[terms.tipoContratto][terms.cuaf];
  return {
    employeeCentsPerHour: bracket.employeeCentsPerHour,
    employerCentsPerHour: total - bracket.employeeCentsPerHour,
    totalCentsPerHour: total,
  };
}

export function calculatePayroll(
  terms: ContractTerms,
  input: MonthInput,
  normative: NormativeYear,
  context: PayrollContext = {},
): PayrollResult {
  assertNonNegative('hourlyWageCents', terms.hourlyWageCents);
  assertNonNegative('weeklyHours', terms.weeklyHours);
  for (const [name, value] of Object.entries(input)) {
    if (typeof value === 'number') assertNonNegative(name, value);
  }

  const warnings: string[] = [];
  const wage = terms.hourlyWageCents;
  const minimo = normative.minimiCentsPerHour[terms.livello];
  if (wage < minimo) {
    warnings.push(
      `Paga oraria ${(wage / 100).toFixed(2)} € sotto il minimo ${normative.year} del livello ${terms.livello} (${(minimo / 100).toFixed(2)} €).`,
    );
  }

  const calendarDaysInForce = activeCalendarDaysInMonth(input.month, terms.startDate, terms.endDate);
  const fullAccrual = calendarDaysInForce >= normative.minCalendarDaysForFullAccrual;

  const paidHours =
    input.hoursWorked +
    input.hoursVacation +
    input.hoursHolidayOff +
    input.hoursHolidayWorked +
    input.hoursSickFirst3Days +
    input.hoursSickFrom4thDay;

  const compOrdinarie = roundCents(input.hoursWorked * wage);
  const compFerie = roundCents(input.hoursVacation * wage);
  const compFestGodute = roundCents(input.hoursHolidayOff * wage);
  const compFestLavorate = roundCents(input.hoursHolidayWorked * wage * (1 + normative.holidayWorkedSurcharge));
  const compMalattia50 = roundCents(input.hoursSickFirst3Days * wage * normative.sickFirst3DaysRate);
  const compMalattia100 = roundCents(input.hoursSickFrom4thDay * wage * normative.sickFrom4thDayRate);

  // Base tredicesima: retribuzione globale di fatto, festività lavorate alla
  // sola quota base (senza la maggiorazione del 60%), come nell'originale.
  const thirteenthBaseCents =
    compOrdinarie +
    compFerie +
    compFestGodute +
    roundCents(input.hoursHolidayWorked * wage) +
    compMalattia50 +
    compMalattia100;

  const isDecember = input.month.endsWith('-12');
  let thirteenthAccruedCents = 0;
  let thirteenthPaidCents = 0;
  if (terms.tredicesima === 'mensilizzata') {
    thirteenthPaidCents = roundCents(thirteenthBaseCents / 12);
    thirteenthAccruedCents = thirteenthPaidCents;
  } else {
    thirteenthAccruedCents = fullAccrual ? roundCents(thirteenthBaseCents / 12) : 0;
    if (isDecember) {
      const priorBase = context.priorMonthsThirteenthBaseCents ?? 0;
      thirteenthPaidCents = roundCents((priorBase + (fullAccrual ? thirteenthBaseCents : 0)) / 12);
    }
  }

  const subtotalCents = compOrdinarie + compFerie + compFestGodute + compFestLavorate + compMalattia50 + compMalattia100;
  const grossCents = subtotalCents + thirteenthPaidCents + input.bonusCents;

  const rates = inpsRates(terms, normative);
  const inpsEmployeeCents = roundCents(paidHours * rates.employeeCentsPerHour);
  const inpsEmployerCents = roundCents(paidHours * rates.employerCentsPerHour);
  const cassaEmployeeCents = roundCents(paidHours * normative.cassaColfCentsPerHour.employee);
  const cassaEmployerCents = roundCents(paidHours * normative.cassaColfCentsPerHour.employer);

  const employeeDeductionsCents = inpsEmployeeCents + cassaEmployeeCents + input.advancesCents;
  const netCents = grossCents - employeeDeductionsCents;
  if (netCents < 0) {
    warnings.push('Netto negativo: trattenute e acconti superano le competenze del mese.');
  }

  const vacationAccruedHours = fullAccrual ? (terms.weeklyHours * normative.vacationWeeksPerYear) / 12 : 0;
  const vacationBalanceHours =
    (context.openingVacationBalanceHours ?? 0) + vacationAccruedHours - input.hoursVacation;
  if (vacationBalanceHours < 0) {
    warnings.push('Saldo ferie negativo: ferie godute superiori a quelle maturate.');
  }

  const tfrBaseCents = subtotalCents + thirteenthAccruedCents + input.bonusCents;
  const tfrMonthCents = roundCents(tfrBaseCents / normative.tfrDivisor);
  const tfrFundCents = (context.openingTfrCents ?? 0) + tfrMonthCents;

  const lines: PayrollLine[] = [
    { code: 'ordinarie', label: 'Ore ordinarie', quantityHours: input.hoursWorked, amountCents: compOrdinarie, kind: 'competenza' },
    { code: 'ferie', label: 'Ferie godute', quantityHours: input.hoursVacation, amountCents: compFerie, kind: 'competenza' },
    { code: 'festivita_godute', label: 'Festività godute', quantityHours: input.hoursHolidayOff, amountCents: compFestGodute, kind: 'competenza' },
    { code: 'festivita_lavorate', label: 'Festività lavorate (+60%)', quantityHours: input.hoursHolidayWorked, amountCents: compFestLavorate, kind: 'competenza' },
    { code: 'malattia_50', label: 'Malattia primi 3 giorni (50%)', quantityHours: input.hoursSickFirst3Days, amountCents: compMalattia50, kind: 'competenza' },
    { code: 'malattia_100', label: 'Malattia dal 4° giorno (100%)', quantityHours: input.hoursSickFrom4thDay, amountCents: compMalattia100, kind: 'competenza' },
    { code: 'tredicesima', label: 'Tredicesima mensilità', quantityHours: null, amountCents: thirteenthPaidCents, kind: 'competenza' },
    { code: 'bonus', label: 'Straordinari / bonus', quantityHours: null, amountCents: input.bonusCents, kind: 'competenza' },
    { code: 'inps_dipendente', label: 'Contributo INPS c/dipendente', quantityHours: paidHours, amountCents: inpsEmployeeCents, kind: 'trattenuta' },
    { code: 'cassa_colf_dipendente', label: 'Cas.Sa.Colf c/dipendente', quantityHours: paidHours, amountCents: cassaEmployeeCents, kind: 'trattenuta' },
    { code: 'acconti', label: 'Acconti / anticipi', quantityHours: null, amountCents: input.advancesCents, kind: 'trattenuta' },
  ];

  return {
    month: input.month,
    normativeYear: normative.year,
    lines,
    paidHours,
    grossCents,
    employeeDeductionsCents,
    netCents,
    inps: {
      employeeCents: inpsEmployeeCents,
      employerCents: inpsEmployerCents,
      employeeCentsPerHour: rates.employeeCentsPerHour,
      employerCentsPerHour: rates.employerCentsPerHour,
    },
    cassaColf: { employeeCents: cassaEmployeeCents, employerCents: cassaEmployerCents },
    totalContributionsCents: inpsEmployeeCents + inpsEmployerCents + cassaEmployeeCents + cassaEmployerCents,
    thirteenth: { accruedCents: thirteenthAccruedCents, paidInSlipCents: thirteenthPaidCents, baseCents: thirteenthBaseCents },
    vacation: { accruedHours: vacationAccruedHours, takenHours: input.hoursVacation, balanceHours: vacationBalanceHours },
    tfr: { monthCents: tfrMonthCents, fundCents: tfrFundCents },
    calendarDaysInForce,
    fullAccrual,
    warnings,
  };
}
