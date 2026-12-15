import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeftRight, ArrowUpRight, Check, Minus, Play, RotateCcw, ShieldAlert, Sparkles } from 'lucide-react';
import { api, errorMessage } from '../services/api';
import { EmptyState, InfoNote, KeyValue, PageHeader, Panel, SectionHeader, StatusBadge } from '../components/ui';
import { useNexusStore } from '../stores/useNexusStore';
import { fmtBytes, fmtDateTime, num } from '../utils/format';

interface FormState {
  ram_gb: string;
  ram_type: string;
  storage_gb: string;
  storage_type: 'SSD' | 'HDD';
  gpu_name: string;
  gpu_vram_gb: string;
  cpu_name: string;
  cpu_cores: string;
  cpu_threads: string;
  cpu_base_ghz: string;
}

function currentForm(inventory: any): FormState {
  const memory = inventory?.memory || {};
  const drives = inventory?.storage?.drives || [];
  const primaryDrive = drives.find((d: any) => String(d.letter || '').toUpperCase().startsWith('C')) || drives[0];
  const gpu = inventory?.gpu || {};
  const primaryGpu = gpu.adapters?.[gpu.primary_index ?? 0] || gpu.adapters?.[0];
  const cpu = inventory?.cpu || {};
  const ramGb = num(memory.total_bytes) ? Math.round((num(memory.total_bytes) || 0) / 1024 ** 3) : null;
  const storageGb = num(primaryDrive?.capacity_bytes) ? Math.round((num(primaryDrive?.capacity_bytes) || 0) / 1024 ** 3) : null;
  const vramGb = num(primaryGpu?.dedicated_memory_bytes) ? Math.round(((num(primaryGpu?.dedicated_memory_bytes) || 0) / 1024 ** 3) * 10) / 10 : null;
  const baseGhz = num(cpu.base_frequency_mhz) ? Number((((num(cpu.base_frequency_mhz) || 0) / 1000)).toFixed(2)) : null;
  return {
    ram_gb: ramGb ? String(ramGb) : '',
    ram_type: memory.generation && memory.generation !== 'Unavailable' ? String(memory.generation) : '',
    storage_gb: storageGb ? String(storageGb) : '',
    storage_type: primaryDrive?.media_type === 'HDD' ? 'HDD' : 'SSD',
    gpu_name: primaryGpu?.name || '',
    gpu_vram_gb: vramGb !== null ? String(vramGb) : '',
    cpu_name: cpu.model || '',
    cpu_cores: cpu.cores_physical ? String(cpu.cores_physical) : '',
    cpu_threads: cpu.cores_logical ? String(cpu.cores_logical) : '',
    cpu_base_ghz: baseGhz !== null ? String(baseGhz) : '',
  };
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label !text-[8.5px] !tracking-[0.14em]">{label}</span>
      <div className="mt-1.5">{children}</div>
      {hint ? <span className="mt-1 block text-[10px] leading-relaxed text-dim/60">{hint}</span> : null}
    </label>
  );
}

export default function ComparePage() {
  const inventory = useNexusStore((s) => s.inventory);
  const pushToast = useNexusStore((s) => s.pushToast);
  const [form, setForm] = useState<FormState>(() => currentForm(inventory));
  const [baseline, setBaseline] = useState<FormState>(() => currentForm(inventory));
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current || !inventory) return;
    const initial = currentForm(inventory);
    setForm(initial);
    setBaseline(initial);
    initialized.current = true;
  }, [inventory]);

  const update = (key: keyof FormState, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const reset = () => {
    const initial = currentForm(inventory);
    setForm(initial);
    setBaseline(initial);
    setResult(null);
    setError(null);
  };

  const run = async () => {
    setError(null);
    const payload: Record<string, unknown> = {};
    const numericFields: [keyof FormState, string][] = [
      ['ram_gb', 'RAM capacity'], ['storage_gb', 'Storage capacity'], ['gpu_vram_gb', 'GPU VRAM'],
      ['cpu_cores', 'CPU cores'], ['cpu_threads', 'CPU threads'], ['cpu_base_ghz', 'CPU base clock'],
    ];
    try {
      for (const [key, label] of numericFields) {
        const raw = String(form[key] || '').trim();
        const previous = String(baseline[key] || '').trim();
        if (!raw) continue;
        const value = Number(raw);
        if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be a positive number.`);
        if (raw !== previous && value !== Number(previous)) payload[key] = value;
      }
      const textFields: [keyof FormState, string][] = [['ram_type', 'ram_type'], ['gpu_name', 'gpu_name'], ['cpu_name', 'cpu_name']];
      for (const [key, field] of textFields) {
        const raw = String(form[key] || '').trim();
        if (raw && raw !== String(baseline[key] || '').trim()) payload[field] = raw;
      }
      if (form.storage_type !== baseline.storage_type) payload.storage_type = form.storage_type;
      if (typeof payload.cpu_cores === 'number' && typeof payload.cpu_threads === 'number' && payload.cpu_threads < payload.cpu_cores) {
        throw new Error('Thread count cannot be lower than core count.');
      }
      if (!Object.keys(payload).length) {
        throw new Error('Change at least one specification before running the comparison.');
      }
      setLoading(true);
      const response = await api<any>('/compare', { method: 'POST', body: JSON.stringify(payload) });
      setResult(response);
      pushToast({ kind: 'success', title: 'Comparison complete', message: 'Rule-based projections were generated from the entered specifications.' });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const changedComparisons = (result?.comparisons || []).filter((item: any) => item.changed);
  const changedWorkloads = (result?.workload_impact || []).filter((item: any) => item.changed);

  return (
    <div>
      <PageHeader
        eyebrow="HARDWARE COMPARISON // UPGRADE SIMULATOR"
        title="Upgrade Simulator"
        description="Compare the detected hardware with proposed specifications. NEXUS shows rule-based differences, compatibility warnings, and qualified workload projections — never guaranteed performance gains."
        actions={<span className="chip !py-1.5"><ArrowLeftRight size={12} /> Local rule engine</span>}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel className="p-4 sm:p-5">
          <SectionHeader
            eyebrow="Proposed configuration"
            title="Enter upgrade specifications"
            description="Fields are prefilled with the current detected hardware. Change only what you are considering."
            right={<button type="button" className="btn btn-ghost !min-h-8 !px-2 !py-1 !text-[11px]" onClick={reset}><RotateCcw size={12} /> Reset to current</button>}
          />
          <div className="space-y-4">
            <div>
              <div className="mb-2 flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-cyan" /><span className="label !text-[9px]">Memory</span></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Proposed RAM (GB)" hint={inventory?.memory?.total_bytes ? `Current: ${fmtBytes(inventory.memory.total_bytes)}` : 'Current capacity unavailable'}>
                  <input className="field input-number" type="number" min="1" step="1" value={form.ram_gb} onChange={(e) => update('ram_gb', e.target.value)} />
                </Field>
                <Field label="Memory type" hint="For example DDR4 or DDR5.">
                  <input className="field" type="text" maxLength={20} value={form.ram_type} onChange={(e) => update('ram_type', e.target.value)} placeholder="DDR4" />
                </Field>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-accent" /><span className="label !text-[9px]">Storage</span></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Proposed storage (GB)" hint={inventory?.storage?.drives?.[0]?.capacity_bytes ? `Current primary: ${fmtBytes(inventory.storage.drives[0].capacity_bytes)}` : 'Current capacity unavailable'}>
                  <input className="field input-number" type="number" min="1" step="1" value={form.storage_gb} onChange={(e) => update('storage_gb', e.target.value)} />
                </Field>
                <Field label="Storage type">
                  <select className="field" value={form.storage_type} onChange={(e) => update('storage_type', e.target.value)}>
                    <option value="SSD">SSD</option>
                    <option value="HDD">HDD</option>
                  </select>
                </Field>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-[#A78BFA]" /><span className="label !text-[9px]">Graphics</span></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Proposed GPU name" hint="A model name is used for identification only; no benchmark database is consulted.">
                  <input className="field" type="text" maxLength={120} value={form.gpu_name} onChange={(e) => update('gpu_name', e.target.value)} placeholder="Graphics adapter" />
                </Field>
                <Field label="Dedicated VRAM (GB)">
                  <input className="field input-number" type="number" min="0" step="0.5" value={form.gpu_vram_gb} onChange={(e) => update('gpu_vram_gb', e.target.value)} />
                </Field>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-warn" /><span className="label !text-[9px]">Processor</span></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Proposed CPU name">
                  <input className="field" type="text" maxLength={120} value={form.cpu_name} onChange={(e) => update('cpu_name', e.target.value)} placeholder="Processor model" />
                </Field>
                <Field label="Base clock (GHz)">
                  <input className="field input-number" type="number" min="0.2" max="10" step="0.1" value={form.cpu_base_ghz} onChange={(e) => update('cpu_base_ghz', e.target.value)} />
                </Field>
                <Field label="Physical cores">
                  <input className="field input-number" type="number" min="1" step="1" value={form.cpu_cores} onChange={(e) => update('cpu_cores', e.target.value)} />
                </Field>
                <Field label="Logical threads">
                  <input className="field input-number" type="number" min="1" step="1" value={form.cpu_threads} onChange={(e) => update('cpu_threads', e.target.value)} />
                </Field>
              </div>
            </div>

            {error ? <InfoNote tone="warn">{error}</InfoNote> : null}
            <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
              <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={loading}>
                <Play size={14} /> {loading ? 'Comparing…' : 'Run comparison'}
              </button>
              <span className="text-[10.5px] leading-relaxed text-dim/60">No changes are made to your computer. This is a local projection only.</span>
            </div>
          </div>
        </Panel>

        <div className="space-y-4">
          {!result ? (
            <Panel className="p-4 sm:p-5">
              <SectionHeader eyebrow="Current hardware" title="Detected baseline" description="The comparison uses this detected configuration as the current state." />
              <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
                <KeyValue label="Processor" value={inventory?.cpu?.model || 'Unavailable'} />
                <KeyValue label="Memory" value={inventory?.memory?.total_bytes ? `${fmtBytes(inventory.memory.total_bytes)} ${inventory.memory.generation || ''}` : 'Unavailable'} />
                <KeyValue label="Graphics" value={inventory?.gpu?.adapters?.[inventory?.gpu?.primary_index ?? 0]?.name || 'Unavailable'} />
                <KeyValue label="Storage" value={inventory?.storage?.drives?.[0]?.capacity_bytes ? `${fmtBytes(inventory.storage.drives[0].capacity_bytes)} ${inventory.storage.drives[0].media_type || ''}` : 'Unavailable'} />
              </div>
              <div className="mt-4">
                <EmptyState icon={ArrowLeftRight} title="No comparison yet" message="Adjust the proposed specifications and run the comparison. NEXUS will show differences, warnings, and rule-based workload projections." />
              </div>
            </Panel>
          ) : (
            <>
              <Panel className="p-4 sm:p-5">
                <SectionHeader
                  eyebrow="Comparison result"
                  title={result.has_changes ? 'Projected changes' : 'No specification changes'}
                  description={result.summary}
                  right={<StatusBadge status={result.has_changes ? 'DETECTED' : 'NOT DETECTED'} />}
                />
                <div className="flex flex-wrap gap-2 font-mono text-[9px] uppercase tracking-[0.1em] text-dim/65">
                  <span className="chip !py-1">Profile: {result.profile || 'balanced'}</span>
                  <span className="chip !py-1">Device: {result.device_type || 'Unknown'}</span>
                  <span className="chip !py-1">Generated: {fmtDateTime(result.generated_at)}</span>
                </div>
                {result.warnings?.length ? (
                  <div className="mt-3 space-y-1.5">
                    {result.warnings.map((line: string, index: number) => (
                      <div key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-warn/90"><AlertTriangle size={12} className="mt-0.5 shrink-0" /><span>{line}</span></div>
                    ))}
                  </div>
                ) : null}
              </Panel>

              <div className="space-y-3">
                {changedComparisons.map((item: any) => (
                  <Panel key={item.component} className="p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="label !text-[9px]">{item.component}</div>
                        <h3 className="mt-1 font-display text-[16px] font-medium text-ink">{item.title}</h3>
                      </div>
                      <span className="chip !border-accent/25 !text-accent">CHANGED</span>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <div className="rounded-xl border border-white/[0.05] bg-black/15 p-3"><div className="label !text-[8.5px]">Current</div><div className="mt-1 text-[12px] text-ink/80">{item.current}</div></div>
                      <div className="rounded-xl border border-accent/15 bg-accent/[0.035] p-3"><div className="label !text-[8.5px] text-accent/80">Proposed</div><div className="mt-1 text-[12px] text-ink/85">{item.proposed}</div></div>
                    </div>
                    {item.differences?.length ? (
                      <ul className="mt-3 space-y-1.5">{item.differences.map((line: string, index: number) => <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-ink/75"><Minus size={12} className="mt-0.5 shrink-0 text-cyan/70" /><span>{line}</span></li>)}</ul>
                    ) : null}
                    {item.benefits?.length ? (
                      <div className="mt-3"><div className="label mb-1.5 !text-[8.5px] text-accent/80">Potential benefits</div><ul className="space-y-1.5">{item.benefits.map((line: string, index: number) => <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-ink/75"><Check size={12} className="mt-0.5 shrink-0 text-accent" /><span>{line}</span></li>)}</ul></div>
                    ) : null}
                    {item.warnings?.length ? (
                      <div className="mt-3"><div className="label mb-1.5 !text-[8.5px] text-warn/85">Compatibility warnings</div><ul className="space-y-1.5">{item.warnings.map((line: string, index: number) => <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-warn/85"><ShieldAlert size={12} className="mt-0.5 shrink-0" /><span>{line}</span></li>)}</ul></div>
                    ) : null}
                    <div className="mt-3 rounded-xl border border-white/[0.05] bg-black/15 px-3 py-2.5"><div className="label !text-[8.5px]">Recommendation</div><p className="mt-1 text-[11.5px] leading-relaxed text-ink/80">{item.recommendation}</p><p className="mt-1 font-mono text-[9px] uppercase tracking-[0.08em] text-dim/55">{item.confidence}</p></div>
                  </Panel>
                ))}
                {!changedComparisons.length ? <InfoNote>No specification changes were detected. Adjust at least one field to compare a proposed upgrade.</InfoNote> : null}
              </div>

              {changedWorkloads.length ? (
                <Panel className="p-4 sm:p-5">
                  <SectionHeader eyebrow="Workload impact" title="Rule-based readiness projection" description="These are capability projections from entered specifications, not measured frame rates or benchmark results." />
                  <div className="space-y-2">
                    {changedWorkloads.map((item: any) => (
                      <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.05] bg-white/[0.018] px-3 py-2.5">
                        <div className="min-w-0"><div className="text-[12px] text-ink/85">{item.name}</div><div className="mt-0.5 text-[10.5px] leading-relaxed text-dim/70">{item.note}</div></div>
                        <div className="flex shrink-0 items-center gap-2">
                          <StatusBadge status={item.current_rating} />
                          <ArrowUpRight size={12} className="text-dim" />
                          <StatusBadge status={item.projected_rating} />
                        </div>
                      </div>
                    ))}
                  </div>
                </Panel>
              ) : null}

              {result.recommendations?.length ? (
                <Panel className="p-4 sm:p-5">
                  <SectionHeader eyebrow="Upgrade guidance" title="Recommendations" />
                  <ul className="space-y-2">{result.recommendations.map((line: string, index: number) => <li key={index} className="flex items-start gap-2 text-[12px] leading-relaxed text-ink/80"><Sparkles size={13} className="mt-0.5 shrink-0 text-cyan" /><span>{line}</span></li>)}</ul>
                </Panel>
              ) : null}

              {result.caveats?.length ? (
                <Panel className="p-4 sm:p-5">
                  <SectionHeader eyebrow="Limitations" title="What this comparison cannot guarantee" />
                  <ul className="space-y-2">{result.caveats.map((line: string, index: number) => <li key={index} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-dim"><AlertTriangle size={12} className="mt-0.5 shrink-0 text-warn/70" /><span>{line}</span></li>)}</ul>
                </Panel>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
