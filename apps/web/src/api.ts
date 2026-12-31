export interface Employer { id: string; name: string; tax_code: string | null }
export interface Worker { id: string; employer_id: string; name: string; tax_code: string | null }
export interface Contract {
  id: string; worker_id: string; effective_from: string; start_date: string | null;
  end_date: string | null; livello: string; hourly_wage_cents: number;
  weekly_hours: string; tipo_contratto: string; cuaf: string; tredicesima: string;
}
export interface PayrollLine {
  code: string; label: string; quantityHours: number | null;
  amountCents: number; kind: 'competenza' | 'trattenuta';
}
export interface PayrollResult {
  month: string; normativeYear: number; lines: PayrollLine[]; paidHours: number;
  grossCents: number; employeeDeductionsCents: number; netCents: number;
  inps: { employeeCents: number; employerCents: number; employeeCentsPerHour: number };
  cassaColf: { employeeCents: number; employerCents: number };
  totalContributionsCents: number;
  thirteenth: { accruedCents: number; paidInSlipCents: number };
  vacation: { accruedHours: number; takenHours: number; balanceHours: number };
  tfr: { monthCents: number; fundCents: number };
  calendarDaysInForce: number;
  warnings: string[];
}
export interface Period {
  id: string; worker_id: string; contract_id: string; month: string; revision: number;
  status: 'draft' | 'finalized' | 'paid';
  input: MonthInput; calculation: PayrollResult;
  gross_cents: number; net_cents: number; total_contributions_cents: number;
  finalized_at: string | null;
}
export interface MonthInput {
  month: string; hoursWorked: number; hoursVacation: number; hoursHolidayOff: number;
  hoursHolidayWorked: number; hoursSickFirst3Days: number; hoursSickFrom4thDay: number;
  bonusCents: number; advancesCents: number;
}
export interface Signature { role: 'datore' | 'lavoratore'; data_url: string; signed_at: string }

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    // Content-Type solo con body: Fastify rifiuta DELETE/GET con
    // application/json e corpo vuoto.
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Errore ${res.status}`);
  return data as T;
}

const post = <T,>(url: string, body: unknown) =>
  request<T>(url, { method: 'POST', body: JSON.stringify(body) });
const patch = <T,>(url: string, body: unknown) =>
  request<T>(url, { method: 'PATCH', body: JSON.stringify(body) });
const del = (url: string) => request<void>(url, { method: 'DELETE' });

export const api = {
  employers: () => request<Employer[]>('/api/employers'),
  createEmployer: (name: string, taxCode?: string) => post<Employer>('/api/employers', { name, taxCode }),
  updateEmployer: (id: string, name: string, taxCode?: string | null) =>
    patch<Employer>(`/api/employers/${id}`, { name, taxCode }),
  deleteEmployer: (id: string) => del(`/api/employers/${id}`),
  workers: () => request<Worker[]>('/api/workers'),
  createWorker: (employerId: string, name: string, taxCode?: string) =>
    post<Worker>('/api/workers', { employerId, name, taxCode }),
  updateWorker: (id: string, employerId: string, name: string, taxCode?: string | null) =>
    patch<Worker>(`/api/workers/${id}`, { employerId, name, taxCode }),
  deleteWorker: (id: string) => del(`/api/workers/${id}`),
  contracts: (workerId: string) => request<Contract[]>(`/api/workers/${workerId}/contracts`),
  createContract: (workerId: string, body: Record<string, unknown>) =>
    post<Contract>(`/api/workers/${workerId}/contracts`, body),
  preview: (workerId: string, input: MonthInput) =>
    post<PayrollResult>('/api/payroll/preview', { workerId, input }),
  saveDraft: (workerId: string, input: MonthInput) =>
    post<{ period: Period; result: PayrollResult }>('/api/payroll', { workerId, input }),
  periods: (workerId: string) => request<Period[]>(`/api/workers/${workerId}/payroll`),
  finalize: (periodId: string) => post<Period>(`/api/payroll/${periodId}/finalize`, {}),
  deletePeriod: (periodId: string) => del(`/api/payroll/${periodId}`),
  pay: (periodId: string, paidAt: string, amountCents: number, method: string) =>
    post(`/api/payroll/${periodId}/payments`, { paidAt, amountCents, method }),
  signatures: (periodId: string) => request<Signature[]>(`/api/payroll/${periodId}/signatures`),
  sign: (periodId: string, role: 'datore' | 'lavoratore', dataUrl: string) =>
    post(`/api/payroll/${periodId}/signatures`, { role, dataUrl }),
  contributions: (workerId: string, year: number, quarter: number) =>
    request<{ totalContributionsCents: number; months: Array<{ month: string; total_contributions_cents: number; status: string }> }>(
      `/api/workers/${workerId}/contributions?year=${year}&quarter=${quarter}`,
    ),
  importPreview: (backup: unknown) => post<any>('/api/import/legacy/preview', { backup }),
  importLegacy: (backup: unknown) => post<any>('/api/import/legacy', { backup }),
};

export const eur = (cents: number) =>
  (cents / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });

export const monthLabel = (month: string) => {
  const [y, m] = month.slice(0, 7).split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
};
