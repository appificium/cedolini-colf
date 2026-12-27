import assert from 'node:assert/strict';
import test from 'node:test';
import {
  NORMATIVE_2026,
  activeCalendarDaysInMonth,
  calculatePayroll,
  inpsRates,
  type ContractTerms,
  type MonthInput,
} from '../src/index.ts';

const terms: ContractTerms = {
  livello: 'B',
  hourlyWageCents: 800,
  weeklyHours: 5,
  tipoContratto: 'indeterminato',
  cuaf: 'con_cuaf',
  tredicesima: 'mensilizzata',
  startDate: '2026-01-01',
  endDate: null,
};

const month: MonthInput = {
  month: '2026-10',
  hoursWorked: 15,
  hoursVacation: 0,
  hoursHolidayOff: 0,
  hoursHolidayWorked: 0,
  hoursSickFirst3Days: 0,
  hoursSickFrom4thDay: 0,
  bonusCents: 0,
  advancesCents: 0,
};

test('caso base: parità con app HTML (8 €/h, 15 ore, 13esima mensilizzata)', () => {
  const r = calculatePayroll(terms, month, NORMATIVE_2026);
  assert.equal(r.grossCents, 13_000); // 120,00 + 10,00 di tredicesima
  assert.equal(r.inps.employeeCents, 645); // 0,43 €/h × 15
  assert.equal(r.inps.employerCents, 1_905); // 1,27 €/h × 15
  assert.equal(r.cassaColf.employeeCents, 30);
  assert.equal(r.cassaColf.employerCents, 60);
  assert.equal(r.netCents, 12_325);
  assert.equal(r.totalContributionsCents, 2_640);
  assert.equal(r.tfr.monthCents, 963); // 130,00 / 13,5
  assert.ok(Math.abs(r.vacation.accruedHours - 1.8055) < 0.001);
  assert.deepEqual(r.warnings, []);
});

test('fasce INPS: soglie retribuzione effettiva e 25 ore settimanali', () => {
  // 8,00 €/h + rateo 13esima = 8,67 effettivi → prima fascia
  assert.equal(inpsRates(terms, NORMATIVE_2026).employeeCentsPerHour, 43);
  // 10,00 €/h → 10,83 effettivi → seconda fascia
  assert.equal(inpsRates({ ...terms, hourlyWageCents: 1000 }, NORMATIVE_2026).employeeCentsPerHour, 48);
  // 12,00 €/h → 13,00 effettivi → terza fascia
  assert.equal(inpsRates({ ...terms, hourlyWageCents: 1200 }, NORMATIVE_2026).employeeCentsPerHour, 59);
  // Da 25 ore settimanali aliquota fissa, indipendente dalla paga
  const full = inpsRates({ ...terms, weeklyHours: 24.5, hourlyWageCents: 1200 }, NORMATIVE_2026);
  assert.equal(full.employeeCentsPerHour, 31);
  assert.equal(full.totalCentsPerHour, 124);
  // Determinato + senza CUAF: 1 centesimo in più che con CUAF (Circ. INPS 9/2026)
  const det = inpsRates({ ...terms, tipoContratto: 'determinato', cuaf: 'senza_cuaf' }, NORMATIVE_2026);
  assert.equal(det.totalCentsPerHour, 183);
  // Minimi orari non conviventi 2026 (Ministero del Lavoro, tabella 1/1/2026)
  assert.deepEqual(NORMATIVE_2026.minimiCentsPerHour,
    { A: 651, AS: 676, B: 701, BS: 745, C: 786, CS: 830, D: 957, DS: 997 });
});

test('festività lavorate +60%, malattia 50%/100%, acconti', () => {
  const r = calculatePayroll(
    terms,
    { ...month, hoursWorked: 10, hoursHolidayWorked: 2, hoursSickFirst3Days: 4, hoursSickFrom4thDay: 3, advancesCents: 2_000 },
    NORMATIVE_2026,
  );
  const line = (code: string) => r.lines.find((l) => l.code === code)?.amountCents;
  assert.equal(line('festivita_lavorate'), 2_560); // 2 × 8,00 × 1,60
  assert.equal(line('malattia_50'), 1_600); // 4 × 8,00 × 50%
  assert.equal(line('malattia_100'), 2_400); // 3 × 8,00
  assert.equal(r.paidHours, 19);
  // Base 13esima senza maggiorazione festiva: 80+16+16+24 = 136 → 11,33
  assert.equal(r.thirteenth.baseCents, 13_600);
  assert.equal(r.thirteenth.paidInSlipCents, 1_133);
  assert.equal(r.netCents, r.grossCents - r.employeeDeductionsCents);
});

test('tredicesima accantonata: niente in busta fino a dicembre, poi totale annuo/12', () => {
  const accantonata = { ...terms, tredicesima: 'accantonata' as const };
  const oct = calculatePayroll(accantonata, month, NORMATIVE_2026);
  assert.equal(oct.thirteenth.paidInSlipCents, 0);
  assert.equal(oct.thirteenth.accruedCents, 1_000);
  assert.equal(oct.grossCents, 12_000);

  const dec = calculatePayroll(
    accantonata,
    { ...month, month: '2026-12' },
    NORMATIVE_2026,
    { priorMonthsThirteenthBaseCents: 132_000 }, // 11 mesi × 120,00
  );
  assert.equal(dec.thirteenth.paidInSlipCents, 12_000); // (1320+120)/12
});

test('regola >=15 giorni: contratto iniziato a fine mese non matura ratei pieni', () => {
  assert.equal(activeCalendarDaysInMonth('2026-10', '2026-10-20', null), 12);
  assert.equal(activeCalendarDaysInMonth('2026-10', '2026-10-17', null), 15);
  assert.equal(activeCalendarDaysInMonth('2026-02', null, null), 28);
  const r = calculatePayroll(
    { ...terms, tredicesima: 'accantonata', startDate: '2026-10-20' },
    month,
    NORMATIVE_2026,
  );
  assert.equal(r.fullAccrual, false);
  assert.equal(r.thirteenth.accruedCents, 0);
  assert.equal(r.vacation.accruedHours, 0);
});

test('saldi progressivi ferie e TFR dal contesto', () => {
  const r = calculatePayroll(
    terms,
    { ...month, hoursVacation: 5 },
    NORMATIVE_2026,
    { openingVacationBalanceHours: 10, openingTfrCents: 50_000 },
  );
  assert.ok(Math.abs(r.vacation.balanceHours - (10 + 1.8055 - 5)) < 0.001);
  assert.equal(r.tfr.fundCents, 50_000 + r.tfr.monthCents);
});

test('avvisi: paga sotto minimo e netto negativo non nascosto', () => {
  const r = calculatePayroll({ ...terms, hourlyWageCents: 600 }, { ...month, advancesCents: 99_999 }, NORMATIVE_2026);
  assert.ok(r.netCents < 0);
  assert.equal(r.warnings.length, 2);
});

test('input negativi rifiutati', () => {
  assert.throws(() => calculatePayroll(terms, { ...month, hoursWorked: -1 }, NORMATIVE_2026));
  assert.throws(() => calculatePayroll(terms, { ...month, month: 'ottobre' }, NORMATIVE_2026));
});
