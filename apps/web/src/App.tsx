import { useCallback, useEffect, useRef, useState } from 'react';
import {
  api, eur, monthLabel,
  type Contract, type Employer, type MonthInput, type PayrollResult,
  type Period, type Signature, type Worker,
} from './api';

const localIso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const currentMonth = () => localIso().slice(0, 7);
const emptyInput = (): MonthInput => ({
  month: currentMonth(), hoursWorked: 0, hoursVacation: 0, hoursHolidayOff: 0,
  hoursHolidayWorked: 0, hoursSickFirst3Days: 0, hoursSickFrom4thDay: 0,
  bonusCents: 0, advancesCents: 0,
});

export default function App() {
  const [employers, setEmployers] = useState<Employer[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [workerId, setWorkerId] = useState('');
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [input, setInput] = useState<MonthInput>(emptyInput());
  const [preview, setPreview] = useState<PayrollResult | null>(null);
  const [selected, setSelected] = useState<Period | null>(null);
  const [signatures, setSignatures] = useState<Signature[]>([]);
  const [signingRole, setSigningRole] = useState<'datore' | 'lavoratore' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [quarter, setQuarter] = useState({ year: new Date().getFullYear(), q: Math.floor(new Date().getMonth() / 3) + 1 });
  const [contributions, setContributions] = useState<number | null>(null);
  const [importReport, setImportReport] = useState<any>(null);
  const [importBackup, setImportBackup] = useState<unknown>(null);

  const worker = workers.find((w) => w.id === workerId);
  const employer = employers.find((e) => e.id === worker?.employer_id);
  const contract = contracts[contracts.length - 1];

  const run = async (fn: () => Promise<void>) => {
    setError('');
    setNotice('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  const reload = useCallback(async () => {
    const [emps, works] = await Promise.all([api.employers(), api.workers()]);
    setEmployers(emps);
    setWorkers(works);
    if (works.length && !works.some((w) => w.id === workerId)) setWorkerId(works[0].id);
    if (!works.length) setWorkerId('');
  }, [workerId]);

  useEffect(() => { run(reload); }, [reload]);

  useEffect(() => {
    if (!workerId) return;
    run(async () => {
      const [cs, ps] = await Promise.all([api.contracts(workerId), api.periods(workerId)]);
      setContracts(cs);
      setPeriods(ps);
      setSelected(null);
      setPreview(null);
      setContributions(null);
    });
  }, [workerId]);

  useEffect(() => {
    if (!selected) { setSignatures([]); return; }
    run(async () => setSignatures(await api.signatures(selected.id)));
  }, [selected]);

  const updateInput = (patch: Partial<MonthInput>) => {
    setInput({ ...input, ...patch });
    setPreview(null);
  };
  const num = (key: keyof MonthInput) => ({
    value: (input[key] as number) || '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      updateInput({ [key]: Number(e.target.value.replace(',', '.')) || 0 }),
  });
  const euros = (key: 'bonusCents' | 'advancesCents') => ({
    value: input[key] ? input[key] / 100 : '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      updateInput({ [key]: Math.round((Number(e.target.value.replace(',', '.')) || 0) * 100) }),
  });

  return (
    <main>
      <header className="no-print">
        <div>
          <h1>Cedolini colf</h1>
          <p className="subtitle">Cedolini per il lavoro domestico, a casa tua</p>
        </div>
        <label>
          Lavoratore domestico
          <select value={workerId} onChange={(e) => setWorkerId(e.target.value)}>
            {workers.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
      </header>

      {error && <p className="error no-print">{error}</p>}
      {notice && <p className="notice no-print">{notice}</p>}

      <Setup
        employers={employers} workers={workers} worker={worker} contract={contract}
        onDone={() => run(async () => {
          await reload();
          if (workerId) {
            const [cs, ps] = await Promise.all([api.contracts(workerId), api.periods(workerId)]);
            setContracts(cs); setPeriods(ps);
          }
          setNotice('Salvato.');
        })}
        run={run}
      />

      {worker && contract && (
        <>
          <section className="card no-print">
            <h2>1. Mese corrente</h2>
            <div className="grid">
              <label>Mese<input type="month" value={input.month}
                onChange={(e) => updateInput({ month: e.target.value })} /></label>
              <label>Ore lavorate<input type="number" step="0.5" min="0" {...num('hoursWorked')} /></label>
              <label>Ore ferie<input type="number" step="0.5" min="0" {...num('hoursVacation')} /></label>
              <label>Festività godute (h)<input type="number" step="0.5" min="0" {...num('hoursHolidayOff')} /></label>
              <label>Festività lavorate +60% (h)<input type="number" step="0.5" min="0" {...num('hoursHolidayWorked')} /></label>
              <label>Malattia primi 3 gg 50% (h)<input type="number" step="0.5" min="0" {...num('hoursSickFirst3Days')} /></label>
              <label>Malattia dal 4° gg 100% (h)<input type="number" step="0.5" min="0" {...num('hoursSickFrom4thDay')} /></label>
              <label>Straordinari / bonus (€)<input type="number" step="0.01" min="0" {...euros('bonusCents')} /></label>
              <label>Acconti erogati (€)<input type="number" step="0.01" min="0" {...euros('advancesCents')} /></label>
            </div>
            <div className="actions">
              <button onClick={() => run(async () => setPreview(await api.preview(workerId, input)))}>
                Calcola anteprima
              </button>
              <button className="primary" onClick={() => run(async () => {
                const { period, result } = await api.saveDraft(workerId, input);
                setPreview(result);
                setPeriods(await api.periods(workerId));
                setSelected(period);
                setNotice(`Bozza ${monthLabel(input.month)} salvata.`);
              })}>Salva bozza</button>
            </div>
            {preview && <ResultSummary result={preview} />}
          </section>

          <section className="card no-print">
            <h2>2. Storico e saldi</h2>
            <div className="table-wrap"><table>
              <thead><tr><th>Mese</th><th>Stato</th><th>Lordo</th><th>Netto</th><th>Contributi</th><th></th></tr></thead>
              <tbody>
                {periods.map((p) => (
                  <tr key={p.id} className={selected?.id === p.id ? 'selected' : ''}>
                    <td>{monthLabel(p.month)}{p.revision > 1 ? ` (rev. ${p.revision})` : ''}</td>
                    <td><span className={`badge badge-${p.status}`}>{p.status === 'draft' ? 'bozza' : p.status === 'finalized' ? 'finalizzato' : 'pagato'}</span></td>
                    <td>{eur(p.gross_cents)}</td><td>{eur(p.net_cents)}</td>
                    <td>{eur(p.total_contributions_cents)}</td>
                    <td><button onClick={() => setSelected(p)}>Apri cedolino</button></td>
                  </tr>
                ))}
                {!periods.length && <tr><td colSpan={6}>Nessun cedolino ancora.</td></tr>}
              </tbody>
            </table></div>
            <div className="actions">
              <label>Trimestre contributi (MAV)
                <input type="number" value={quarter.year} style={{ width: 80 }}
                  onChange={(e) => { setQuarter({ ...quarter, year: Number(e.target.value) }); setContributions(null); }} />
                <select value={quarter.q} onChange={(e) => { setQuarter({ ...quarter, q: Number(e.target.value) }); setContributions(null); }}>
                  {[1, 2, 3, 4].map((q) => <option key={q} value={q}>Q{q}</option>)}
                </select>
              </label>
              <button onClick={() => run(async () =>
                setContributions((await api.contributions(workerId, quarter.year, quarter.q)).totalContributionsCents))}>
                Calcola totale
              </button>
              {contributions !== null && <strong>{eur(contributions)}</strong>}
            </div>
          </section>
        </>
      )}

      {selected && worker && (
        <Slip
          period={selected} worker={worker} employer={employer} contract={contracts.find((c) => c.id === selected.contract_id) ?? contract}
          signatures={signatures}
          onSign={setSigningRole}
          onFinalize={() => run(async () => {
            const p = await api.finalize(selected.id);
            setSelected({ ...selected, status: p.status });
            setPeriods(await api.periods(workerId));
            setNotice('Cedolino finalizzato: da ora è immutabile.');
          })}
          onDelete={() => {
            if (!window.confirm(`Eliminare il cedolino di ${monthLabel(selected.month)} (${selected.status === 'draft' ? 'bozza' : 'finalizzato'})? L'operazione non è reversibile.`)) return;
            run(async () => {
              await api.deletePeriod(selected.id);
              setSelected(null);
              setPeriods(await api.periods(workerId));
              setNotice('Cedolino eliminato.');
            });
          }}
          onPay={() => run(async () => {
            await api.pay(selected.id, localIso(), selected.net_cents, 'bonifico');
            setSelected({ ...selected, status: 'paid' });
            setPeriods(await api.periods(workerId));
            setNotice('Pagamento registrato.');
          })}
        />
      )}

      <section className="card no-print">
        <h2>Backup e import</h2>
        <p>Scarica un backup JSON completo (datori, lavoratori domestici, contratti, cedolini, firme e pagamenti)
          oppure carica il JSON esportato dalla vecchia app HTML: prima vedi il confronto dei ricalcoli, poi confermi.</p>
        <div className="actions">
          <a className="button-link primary" href="/api/export" download>Esporta backup JSON</a>
        </div>
        <input type="file" accept=".json,application/json" onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          run(async () => {
            const backup = JSON.parse(await file.text());
            setImportBackup(backup);
            setImportReport(await api.importPreview(backup));
          });
        }} />
        {importReport && (
          <>
            <div className="table-wrap"><table>
              <thead><tr><th>Lavoratore</th><th>Mese</th><th>Netto ricalcolato</th><th>Diff. netto</th><th>Diff. contributi</th></tr></thead>
              <tbody>
                {importReport.rows.map((r: any, i: number) => (
                  <tr key={i}>
                    <td>{r.workerName}</td><td>{monthLabel(r.month)}</td>
                    <td>{eur(r.netCents)}</td>
                    <td>{r.diffNetCents === null ? '—' : eur(r.diffNetCents)}</td>
                    <td>{r.diffContributionsCents === null ? '—' : eur(r.diffContributionsCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <p>Firme presenti nel backup: {importReport.signaturesPresent}</p>
            <button className="primary" onClick={() => run(async () => {
              const res = await api.importLegacy(importBackup);
              setNotice(`Importati ${res.periods} cedolini, ${res.signaturesImported} firme.`);
              setImportReport(null);
              await reload();
            })}>Conferma import</button>
          </>
        )}
      </section>

      <footer className="no-print">
        Powered by{' '}
        <a href="https://github.com/appificium" target="_blank" rel="noreferrer">Appificium</a>
        {' '}· <a href="https://github.com/appificium/cedolini-colf" target="_blank" rel="noreferrer">Codice sorgente (MIT)</a>
      </footer>

      {signingRole && selected && (
        <SignaturePad
          role={signingRole}
          onCancel={() => setSigningRole(null)}
          onConfirm={(dataUrl) => run(async () => {
            await api.sign(selected.id, signingRole, dataUrl);
            setSignatures(await api.signatures(selected.id));
            setSigningRole(null);
          })}
        />
      )}
    </main>
  );
}

function ResultSummary({ result }: { result: PayrollResult }) {
  return (
    <div className="summary">
      <span>Lordo <strong>{eur(result.grossCents)}</strong></span>
      <span>Trattenute <strong>{eur(result.employeeDeductionsCents)}</strong></span>
      <span>Netto <strong>{eur(result.netCents)}</strong></span>
      <span>Contributi totali <strong>{eur(result.totalContributionsCents)}</strong></span>
      <span>Ferie residue <strong>{result.vacation.balanceHours.toFixed(2)} h</strong></span>
      <span>Fondo TFR <strong>{eur(result.tfr.fundCents)}</strong></span>
      {result.warnings.map((w) => <p key={w} className="error">{w}</p>)}
    </div>
  );
}

function Slip(props: {
  period: Period; worker: Worker; employer?: Employer; contract?: Contract;
  signatures: Signature[];
  onSign: (role: 'datore' | 'lavoratore') => void;
  onFinalize: () => void; onPay: () => void; onDelete: () => void;
}) {
  const { period, worker, employer, contract, signatures } = props;
  const r = period.calculation;
  const sig = (role: string) => signatures.find((s) => s.role === role);
  const wage = contract?.hourly_wage_cents ?? 0;
  const year = r.normativeYear;
  const fmtDate = (iso?: string | null) =>
    iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('it-IT') : '—';
  const labels: Record<string, string> = {
    ordinarie: 'Ore Ordinarie Lavorate',
    ferie: 'Ore Ferie Godute',
    festivita_godute: 'Ore Festività Godute (100% CCNL Art. 16)',
    festivita_lavorate: 'Ore Festività Lavorate (+60% CCNL Art. 16)',
    malattia_50: 'Indennità Malattia primi 3 gg (50% CCNL Art. 26)',
    malattia_100: 'Indennità Malattia dal 4° gg (100% CCNL Art. 26)',
    tredicesima: contract?.tredicesima === 'mensilizzata'
      ? 'Rateo 13esima Mensile (8,33%)' : 'Tredicesima mensilità',
    bonus: 'Straordinari / Bonus',
    inps_dipendente: `Trattenuta INPS c/dipendente (${eur(r.inps.employeeCentsPerHour)} €/h - Circ. 9/${year})`,
    cassa_colf_dipendente: 'Trattenuta Cassa Colf c/dipendente (0,02 €/h - Cod. F2)',
    acconti: 'Acconti / anticipi erogati',
  };
  const tariffa = (code: string): string => {
    switch (code) {
      case 'festivita_lavorate': return eur(Math.round(wage * 1.6));
      case 'malattia_50': return eur(Math.round(wage / 2));
      case 'inps_dipendente': return eur(r.inps.employeeCentsPerHour);
      case 'cassa_colf_dipendente': return eur(2);
      case 'tredicesima': case 'bonus': case 'acconti': return '€ -';
      default: return eur(wage);
    }
  };
  const totalCompetenze = r.lines.filter((l) => l.kind === 'competenza')
    .reduce((sum, l) => sum + l.amountCents, 0);
  const totalTrattenute = r.lines.filter((l) => l.kind === 'trattenuta')
    .reduce((sum, l) => sum + l.amountCents, 0);
  return (
    <section className="card slip">
      <div className="slip-head">
        <div>
          <h2>PROSPETTO PAGA COLLABORATORE FAMILIARE</h2>
          <p className="slip-sub">CCNL Lavoro Domestico - Conforme all'Art. 38 (Parametri {year})</p>
        </div>
        <div className="slip-month">
          <strong>Mese di Riferimento: {period.month.slice(0, 7)}</strong>
          <span>Data rilascio: {fmtDate(period.finalized_at ?? localIso())}</span>
        </div>
      </div>
      <div className="slip-parties">
        <div className="slip-box">
          <h4>DATORE DI LAVORO:</h4>
          <p><strong>{employer?.name ?? '—'}</strong>
            {employer?.tax_code && <><br />C.F. {employer.tax_code}</>}</p>
        </div>
        <div className="slip-box">
          <h4>COLLABORATORE DOMESTICO:</h4>
          <p><strong>{worker.name}</strong>
            {worker.tax_code && <> - C.F. {worker.tax_code}</>}
            {contract && <><br />Inquadramento: <strong>Livello {contract.livello}</strong>
              {' '}| Paga oraria: {eur(contract.hourly_wage_cents)} €/h
              <br />Data assunzione: {fmtDate(contract.start_date)}
              {' '}({r.calendarDaysInForce} gg in forza nel mese)</>}
          </p>
        </div>
      </div>
      <div className="table-wrap"><table className="slip-table">
        <thead><tr>
          <th>Elemento / Voce Retributiva</th><th>Quantità</th><th>Tariffa Base</th>
          <th>Competenze Lorde (€)</th><th>Trattenute (€)</th>
        </tr></thead>
        <tbody>
          {r.lines.filter((l) => l.amountCents !== 0).map((l) => (
            <tr key={l.code}>
              <td>{labels[l.code] ?? l.label}</td>
              <td>{l.quantityHours !== null ? `${l.quantityHours} h` : '-'}</td>
              <td>{tariffa(l.code)}</td>
              <td>{l.kind === 'competenza' ? eur(l.amountCents) : '-'}</td>
              <td>{l.kind === 'trattenuta' ? eur(l.amountCents) : '-'}</td>
            </tr>
          ))}
          <tr className="slip-totals">
            <td colSpan={3}>TOTALE SPETTANZE E TRATTENUTE</td>
            <td>{eur(totalCompetenze)}</td><td>{eur(totalTrattenute)}</td>
          </tr>
          <tr className="slip-net">
            <td colSpan={4}>NETTO CORRISPOSTO AL LAVORATORE</td>
            <td>{eur(r.netCents)}</td>
          </tr>
        </tbody>
      </table></div>
      <div className="slip-boxes">
        <div className="slip-box">
          <h4>FERIE (ORE)</h4>
          <p>Maturate nel mese: {r.vacation.accruedHours.toFixed(2)} h (1/12 CCNL)<br />
            Godute nel mese: {r.vacation.takenHours.toFixed(2)} h<br />
            <strong>Saldo residuo: {r.vacation.balanceHours.toFixed(2)} h</strong></p>
        </div>
        <div className="slip-box">
          <h4>T.F.R. (ACCANTONAMENTO)</h4>
          <p>Quota mese: {eur(r.tfr.monthCents)}<br />
            <strong>Fondo TFR maturato: {eur(r.tfr.fundCents)}</strong><br />
            (Ex art. 2120 c.c. /13,5)</p>
        </div>
        <div className="slip-box">
          <h4>ONERI PREVIDENZIALI DEL MESE</h4>
          <p>Tratt. c/dip. (INPS+CC): {eur(r.inps.employeeCents + r.cassaColf.employeeCents)}<br />
            Carico datore (INPS+CC): {eur(r.inps.employerCents + r.cassaColf.employerCents)}<br />
            (Totale MAV: {eur(r.totalContributionsCents)})</p>
        </div>
      </div>
      <div className="signatures">
        {(['datore', 'lavoratore'] as const).map((role) => (
          <div key={role}>
            <p>{role === 'datore' ? 'Firma Datore di Lavoro' : 'Firma Ricevuta Collaboratore'}</p>
            {sig(role)
              ? <img src={sig(role)!.data_url} alt={`Firma ${role}`} />
              : <div className="sig-empty" />}
            <button className="no-print" onClick={() => props.onSign(role)}>Firma sul tablet</button>
          </div>
        ))}
      </div>
      <div className="actions no-print">
        {period.status === 'draft' && <button className="primary" onClick={props.onFinalize}>Finalizza cedolino</button>}
        {period.status === 'finalized' && <button className="primary" onClick={props.onPay}>Registra pagamento netto</button>}
        <button onClick={() => window.print()}>Stampa / salva PDF</button>
        {period.status !== 'paid' && <button className="danger" onClick={props.onDelete}>Elimina cedolino</button>}
      </div>
    </section>
  );
}

function SignaturePad(props: {
  role: 'datore' | 'lavoratore';
  onCancel: () => void;
  onConfirm: (dataUrl: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [drawn, setDrawn] = useState(false);
  const pos = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (canvasRef.current!.width / rect.width),
      y: (e.clientY - rect.top) * (canvasRef.current!.height / rect.height),
    };
  };
  return (
    <div className="modal no-print">
      <div className="modal-box">
        <h3>Firma {props.role === 'datore' ? 'datore di lavoro' : 'per quietanza'}</h3>
        <canvas
          ref={canvasRef} width={640} height={240}
          onPointerDown={(e) => {
            drawing.current = true;
            const ctx = canvasRef.current!.getContext('2d')!;
            ctx.lineWidth = 2.5; ctx.lineCap = 'round';
            const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y);
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const ctx = canvasRef.current!.getContext('2d')!;
            const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); setDrawn(true);
          }}
          onPointerUp={() => { drawing.current = false; }}
          onPointerLeave={() => { drawing.current = false; }}
        />
        <div className="actions">
          <button onClick={() => {
            const c = canvasRef.current!;
            c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
            setDrawn(false);
          }}>Cancella</button>
          <button onClick={props.onCancel}>Annulla</button>
          <button className="primary" disabled={!drawn} onClick={() => props.onConfirm(canvasRef.current!.toDataURL('image/png'))}>
            Conferma firma
          </button>
        </div>
      </div>
    </div>
  );
}

function Setup(props: {
  employers: Employer[]; workers: Worker[]; worker?: Worker; contract?: Contract;
  onDone: () => void; run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [employerName, setEmployerName] = useState('');
  const [employerCf, setEmployerCf] = useState('');
  const [workerName, setWorkerName] = useState('');
  const [workerCf, setWorkerCf] = useState('');
  const [employerId, setEmployerId] = useState('');
  const [editEmployer, setEditEmployer] = useState<Record<string, { name: string; taxCode: string }>>({});
  const [editWorker, setEditWorker] = useState<Record<string, { employerId: string; name: string; taxCode: string }>>({});
  const [form, setForm] = useState({
    effectiveFrom: localIso(),
    startDate: localIso(),
    livello: 'B', wageEuros: 8, weeklyHours: 5,
    tipoContratto: 'indeterminato', cuaf: 'con_cuaf', tredicesima: 'mensilizzata',
  });
  const set = (k: string, v: unknown) => setForm({ ...form, [k]: v });

  return (
    <details className="card no-print" open={!props.worker || !props.contract}>
      <summary>Anagrafiche e contratto</summary>
      {props.contract && props.worker && (
        <p>Contratto attivo di {props.worker.name}: livello {props.contract.livello},
          {' '}{eur(props.contract.hourly_wage_cents)}/h, {props.contract.weekly_hours} h/sett.,
          {' '}{props.contract.tipo_contratto}, tredicesima {props.contract.tredicesima}.</p>
      )}

      <h3>Datori di lavoro</h3>
      {props.employers.map((e) => {
        const draft = editEmployer[e.id] ?? { name: e.name, taxCode: e.tax_code ?? '' };
        const setDraft = (patch: Partial<typeof draft>) =>
          setEditEmployer({ ...editEmployer, [e.id]: { ...draft, ...patch } });
        return (
          <div className="grid manage-row" key={e.id}>
            <label>Nome<input value={draft.name} onChange={(ev) => setDraft({ name: ev.target.value })} /></label>
            <label>Codice fiscale<input value={draft.taxCode} onChange={(ev) => setDraft({ taxCode: ev.target.value })} /></label>
            <div className="actions inline-actions">
              <button disabled={!draft.name.trim()} onClick={() => props.run(async () => {
                await api.updateEmployer(e.id, draft.name.trim(), draft.taxCode.trim() || null);
                setEditEmployer(Object.fromEntries(Object.entries(editEmployer).filter(([k]) => k !== e.id)));
                props.onDone();
              })}>Salva</button>
              <button className="danger" onClick={() => {
                if (window.confirm(`Eliminare il datore ${e.name}?`)) {
                  props.run(async () => { await api.deleteEmployer(e.id); props.onDone(); });
                }
              }}>Elimina</button>
            </div>
          </div>
        );
      })}
      <div className="grid manage-row">
        <label>Nuovo datore<input value={employerName} onChange={(e) => setEmployerName(e.target.value)} /></label>
        <label>Codice fiscale<input value={employerCf} onChange={(e) => setEmployerCf(e.target.value)} /></label>
        <div className="actions inline-actions">
          <button disabled={!employerName.trim()} onClick={() => props.run(async () => {
            await api.createEmployer(employerName.trim(), employerCf.trim() || undefined);
            setEmployerName(''); setEmployerCf('');
            props.onDone();
          })}>Aggiungi datore</button>
        </div>
      </div>

      <h3>Lavoratori domestici</h3>
      {props.workers.map((w) => {
        const draft = editWorker[w.id] ?? { employerId: w.employer_id, name: w.name, taxCode: w.tax_code ?? '' };
        const setDraft = (patch: Partial<typeof draft>) =>
          setEditWorker({ ...editWorker, [w.id]: { ...draft, ...patch } });
        return (
          <div className="grid manage-row" key={w.id}>
            <label>Nome<input value={draft.name} onChange={(ev) => setDraft({ name: ev.target.value })} /></label>
            <label>Codice fiscale<input value={draft.taxCode} onChange={(ev) => setDraft({ taxCode: ev.target.value })} /></label>
            <label>Datore
              <select value={draft.employerId} onChange={(ev) => setDraft({ employerId: ev.target.value })}>
                {props.employers.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </label>
            <div className="actions inline-actions">
              <button disabled={!draft.name.trim()} onClick={() => props.run(async () => {
                await api.updateWorker(w.id, draft.employerId, draft.name.trim(), draft.taxCode.trim() || null);
                setEditWorker(Object.fromEntries(Object.entries(editWorker).filter(([k]) => k !== w.id)));
                props.onDone();
              })}>Salva</button>
              <button className="danger" onClick={() => {
                if (window.confirm(`Eliminare il lavoratore ${w.name}?`)) {
                  props.run(async () => { await api.deleteWorker(w.id); props.onDone(); });
                }
              }}>Elimina</button>
            </div>
          </div>
        );
      })}
      <div className="grid manage-row">
        <label>Nuovo lavoratore<input value={workerName} onChange={(e) => setWorkerName(e.target.value)} /></label>
        <label>Codice fiscale<input value={workerCf} onChange={(e) => setWorkerCf(e.target.value)} /></label>
        <label>Datore
          <select value={employerId} onChange={(e) => setEmployerId(e.target.value)}>
            <option value="">— scegli —</option>
            {props.employers.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
        <div className="actions inline-actions">
          <button disabled={!employerId || !workerName.trim()} onClick={() => props.run(async () => {
            await api.createWorker(employerId, workerName.trim(), workerCf.trim() || undefined);
            setWorkerName(''); setWorkerCf('');
            props.onDone();
          })}>Aggiungi lavoratore</button>
        </div>
      </div>

      {props.worker && (
        <>
          <h3>Nuovi termini contrattuali per {props.worker.name}</h3>
          <div className="grid">
            <label>Valido dal<input type="date" value={form.effectiveFrom}
              onChange={(e) => set('effectiveFrom', e.target.value)} /></label>
            <label>Inizio contratto<input type="date" value={form.startDate}
              onChange={(e) => set('startDate', e.target.value)} /></label>
            <label>Livello CCNL
              <select value={form.livello} onChange={(e) => set('livello', e.target.value)}>
                {['A', 'AS', 'B', 'BS', 'C', 'CS', 'D', 'DS'].map((l) => <option key={l}>{l}</option>)}
              </select>
            </label>
            <label>Paga oraria (€)<input type="number" step="0.01" min="0" value={form.wageEuros}
              onChange={(e) => set('wageEuros', Number(e.target.value))} /></label>
            <label>Ore settimanali<input type="number" step="0.5" min="0" value={form.weeklyHours}
              onChange={(e) => set('weeklyHours', Number(e.target.value))} /></label>
            <label>Tipo contratto
              <select value={form.tipoContratto} onChange={(e) => set('tipoContratto', e.target.value)}>
                <option value="indeterminato">Tempo indeterminato</option>
                <option value="determinato">Tempo determinato</option>
              </select>
            </label>
            <label>CUAF
              <select value={form.cuaf} onChange={(e) => set('cuaf', e.target.value)}>
                <option value="con_cuaf">Standard</option>
                <option value="senza_cuaf">Esente (parenti entro 3° grado)</option>
              </select>
            </label>
            <label>Tredicesima
              <select value={form.tredicesima} onChange={(e) => set('tredicesima', e.target.value)}>
                <option value="mensilizzata">Ogni mese (8,33%)</option>
                <option value="accantonata">Accantonata a dicembre</option>
              </select>
            </label>
          </div>
          <div className="actions">
            <button className="primary" onClick={() => props.run(async () => {
              await api.createContract(props.worker!.id, {
                effectiveFrom: form.effectiveFrom, startDate: form.startDate,
                livello: form.livello, hourlyWageCents: Math.round(form.wageEuros * 100),
                weeklyHours: form.weeklyHours, tipoContratto: form.tipoContratto,
                cuaf: form.cuaf, tredicesima: form.tredicesima,
              });
              props.onDone();
            })}>Salva termini contrattuali</button>
          </div>
        </>
      )}
    </details>
  );
}
