"use client";

import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import Papa from "papaparse";
import { Activity, ArrowDownToLine, ArrowLeft, ArrowUpRight, BadgeCheck, Check, ChevronDown, CircleAlert, Clock3, FileSpreadsheet, Globe2, Inbox, LoaderCircle, RefreshCw, Search, Send, Settings2, ShieldAlert, Sparkles, Upload, Webhook, X } from "lucide-react";
import type { ExtractedLead, Lead, LeadEvent, LeadStatus, LeadSource, OutboundDelivery } from "@/lib/types";

type Filter = "ALL" | LeadStatus;
type RowStatus = "PENDING" | "CREATED" | "DUPLICATE" | "FAILED";
interface BatchResult { total: number; rows: Array<{ row: number; status: RowStatus; lead_id?: string; error?: string }>; }
interface DetailResult { lead: Lead; events: LeadEvent[]; deliveries: OutboundDelivery[]; }

const samples = [
  { label: "Logistics · high intent", source: "email" as LeadSource, text: "fwd: hi!! got your contact from a friend. we run a 40-person logistics startup called FreightPulse (freightpulse.com) and our ops team is drowning in manual whatsapp orders. can we hop on a call this week? need to fix this before Q1. -Neha, neha@freightpulse.com" },
  { label: "Clinic · incomplete", source: "form" as LeadSource, text: "hey do u guys build custom ai agents? we might need one for our clinic soon, let me know pricing. reach me at doc.rahul99@gmail.com" },
  { label: "Support · billing", source: "dm" as LeadSource, text: "looking for help with a billing bug on our account, no email attached" },
];
const filters: Array<{ key: Filter; label: string }> = [
  { key: "ALL", label: "All leads" }, { key: "AUTO_QUALIFIED", label: "Qualified" },
  { key: "NEEDS_REVIEW", label: "Review queue" }, { key: "APPROVED", label: "Approved" }, { key: "REJECTED", label: "Rejected" },
];

function statusLabel(status: LeadStatus) {
  return ({ AUTO_QUALIFIED: "Qualified", NEEDS_REVIEW: "Needs review", APPROVED: "Approved", REJECTED: "Rejected" })[status];
}
function statusStyle(status: LeadStatus) {
  return status === "AUTO_QUALIFIED" || status === "APPROVED" ? "bg-[#e2f3ed] text-[#17674f]" : status === "NEEDS_REVIEW" ? "bg-[#fff1db] text-[#996116]" : "bg-[#fae7e4] text-[#a84234]";
}
function initials(name: string | null) { return (name || "?").split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join(""); }
function formatDate(value: string) { return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value)); }
function errorMessage(value: unknown) { return value instanceof Error ? value.message : "Something went wrong. Please retry."; }

export function Dashboard() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<LeadSource>("email");
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const [batch, setBatch] = useState<BatchResult | null>(null);
  const [detail, setDetail] = useState<DetailResult | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [outboundUrl, setOutboundUrl] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [draft, setDraft] = useState<ExtractedLead | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [tab, setTab] = useState<"intake" | "upload">("intake");

  const loadLeads = useCallback(async (status: Filter = filter) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/leads?status=${status}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load leads.");
      setLeads(data.leads);
    } catch (error) {
      setNotice({ type: "error", text: errorMessage(error) });
    } finally { setLoading(false); }
  }, [filter]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch("/api/leads?status=ALL", { cache: "no-store" }).then(async (response) => ({ response, data: await response.json() })),
      fetch("/api/settings", { cache: "no-store" }).then((response) => response.json()),
    ]).then(([leadResult, settings]) => {
      if (!active) return;
      if (leadResult.response.ok) setLeads(leadResult.data.leads);
      else setNotice({ type: "error", text: leadResult.data.error || "Unable to load leads." });
      if (settings.outbound_webhook_url) setOutboundUrl(settings.outbound_webhook_url);
    }).catch((error) => { if (active) setNotice({ type: "error", text: errorMessage(error) }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { const timer = setTimeout(() => setNotice(null), 6000); return () => clearTimeout(timer); }, [notice]);

  const counts = useMemo(() => ({
    total: leads.length,
    review: leads.filter((lead) => lead.status === "NEEDS_REVIEW").length,
    qualified: leads.filter((lead) => lead.status === "AUTO_QUALIFIED").length,
    delivered: leads.filter((lead) => lead.status === "APPROVED" || lead.status === "AUTO_QUALIFIED").length,
  }), [leads]);

  const visibleLeads = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return leads;
    return leads.filter((lead) => [lead.extracted.contact_name, lead.extracted.company_name, lead.extracted.email, lead.raw_text, lead.extracted.intent].some((part) => part?.toLowerCase().includes(query)));
  }, [leads, search]);

  async function submitLead(event: FormEvent) {
    event.preventDefault();
    if (!rawText.trim()) return;
    setBusy(true); setNotice(null);
    try {
      const response = await fetch("/api/ingest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, raw_text: rawText }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Lead could not be processed.");
      setRawText("");
      setNotice({ type: "success", text: data.duplicate ? "That lead was already in the pipeline." : `Lead added · ${statusLabel(data.status)}.` });
      await loadLeads(filter);
      if (data.lead_id) void openDetail(data.lead_id);
    } catch (error) { setNotice({ type: "error", text: errorMessage(error) }); }
    finally { setBusy(false); }
  }

  async function uploadCsv(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true); setBatch(null);
    try {
      if (file.size > 1_000_000) throw new Error("CSV must be smaller than 1 MB.");
      const parsed = Papa.parse<Record<string, string>>(await file.text(), { header: true, skipEmptyLines: "greedy", transformHeader: (header) => header.trim().toLowerCase() });
      const fields = parsed.meta.fields ?? [];
      if (!fields.includes("source") || !fields.includes("raw_text")) throw new Error("CSV headers must include source and raw_text. external_id is optional.");
      if (parsed.data.length > 50) throw new Error("A batch can contain at most 50 non-empty rows.");
      const rows: BatchResult["rows"] = parsed.data.map((_, index) => ({ row: index + 2, status: "PENDING" }));
      setBatch({ total: rows.length, rows: [...rows] });
      setNotice({ type: "info", text: `Processing ${file.name} · 0 of ${rows.length} rows complete.` });
      let cursor = 0;
      let completed = 0;
      const processWorker = async () => {
        while (cursor < parsed.data.length) {
          const index = cursor++;
          const row = parsed.data[index];
          const result = rows[index];
          const text = row.raw_text?.trim();
          const source = row.source?.trim().toLowerCase();
          const parseError = parsed.errors.find((error) => error.row === index + 1);
          if (!text) { result.status = "FAILED"; result.error = "raw_text is empty."; }
          else if (!source || !["email", "form", "dm", "transcript"].includes(source)) { result.status = "FAILED"; result.error = "source must be email, form, dm, or transcript."; }
          else if (text.length > 10_000) { result.status = "FAILED"; result.error = "raw_text exceeds the 10,000 character limit."; }
          else if (parseError) { result.status = "FAILED"; result.error = `CSV parse error: ${parseError.message}`; }
          else {
            try {
              const response = await fetch("/api/ingest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, raw_text: text, external_id: row.external_id?.trim() || null }) });
              const data = await response.json();
              if (!response.ok) throw new Error(data.error || "Row processing failed.");
              result.status = data.duplicate ? "DUPLICATE" : "CREATED";
              result.lead_id = data.lead_id;
            } catch (error) { result.status = "FAILED"; result.error = errorMessage(error); }
          }
          completed += 1;
          setBatch({ total: rows.length, rows: [...rows] });
          setNotice({ type: "info", text: `Processing ${file.name} · ${completed} of ${rows.length} rows complete.` });
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, parsed.data.length) }, () => processWorker()));
      const failed = rows.filter((row) => row.status === "FAILED").length;
      setNotice({ type: failed ? "info" : "success", text: `Batch complete · ${rows.length - failed} processed, ${failed} failed row${failed === 1 ? "" : "s"}.` });
      await loadLeads(filter);
    } catch (error) { setNotice({ type: "error", text: errorMessage(error) }); }
    finally { setBusy(false); }
  }

  async function openDetail(id: string) {
    setDetailBusy(true);
    try {
      const response = await fetch(`/api/leads/${id}`, { cache: "no-store" }); const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not open lead.");
      setDetail(data); setDraft(data.lead.extracted);
    } catch (error) { setNotice({ type: "error", text: errorMessage(error) }); }
    finally { setDetailBusy(false); }
  }

  async function review(action: "approve" | "reject" | "edit") {
    if (!detail || !draft) return;
    setReviewBusy(true);
    try {
      const response = await fetch(`/api/leads/${detail.lead.id}/review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, extracted: draft }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not save review.");
      setNotice({ type: data.delivery?.delivered === false ? "info" : "success", text: action === "approve" ? (data.delivery?.delivered ? "Lead approved and sent to the webhook." : `Lead approved. Webhook delivery failed: ${data.delivery?.error || "no response"}`) : action === "reject" ? "Lead rejected." : "Lead fields saved." });
      await loadLeads(filter); await openDetail(detail.lead.id);
    } catch (error) { setNotice({ type: "error", text: errorMessage(error) }); }
    finally { setReviewBusy(false); }
  }

  async function retryWebhook() {
    if (!detail) return;
    setReviewBusy(true);
    try {
      const response = await fetch(`/api/leads/${detail.lead.id}/retry`, { method: "POST" }); const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Retry failed.");
      setNotice({ type: data.delivery.delivered ? "success" : "error", text: data.delivery.delivered ? "Webhook delivery succeeded." : `Webhook delivery failed: ${data.delivery.error}` });
      await openDetail(detail.lead.id);
    } catch (error) { setNotice({ type: "error", text: errorMessage(error) }); }
    finally { setReviewBusy(false); }
  }

  async function saveSettings(event: FormEvent) {
    event.preventDefault(); setSettingsBusy(true);
    try {
      const response = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ outbound_webhook_url: outboundUrl }) }); const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save webhook URL.");
      setOutboundUrl(data.outbound_webhook_url); setNotice({ type: "success", text: "Outbound webhook setting saved." }); setSettingsOpen(false);
    } catch (error) { setNotice({ type: "error", text: errorMessage(error) }); }
    finally { setSettingsBusy(false); }
  }

  function updateDraft<K extends keyof ExtractedLead>(field: K, value: ExtractedLead[K]) {
    setDraft((previous) => {
      if (!previous) return previous;
      const next = { ...previous, [field]: value };
      const missing: string[] = [];
      if (!next.contact_name) missing.push("contact_name");
      if (!next.email) missing.push("email");
      if (!next.company_name) missing.push("company_name");
      if (!next.company_domain) missing.push("company_domain");
      if (!next.budget) missing.push("budget");
      return { ...next, missing_fields: missing };
    });
  }

  return <main className="min-h-screen">
    <header className="sticky top-0 z-20 border-b border-[#e4e9e7] bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between px-5 py-3.5 md:px-8">
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-xl bg-[#176d55] text-white shadow-sm"><Activity size={20} strokeWidth={2.3} /></div>
          <div><div className="text-[15px] font-bold tracking-tight">Signal Desk</div><div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#87948f]">Lead intelligence</div></div>
          <div className="ml-5 hidden h-8 w-px bg-[#e7ece9] sm:block" />
          <div className="ml-2 hidden items-center gap-2 text-xs text-[#687771] sm:flex"><span className="size-2 rounded-full bg-[#42a47f]" /> Pipeline online</div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setSettingsOpen(true)} className="inline-flex items-center gap-2 rounded-lg border border-[#dfe7e3] bg-white px-3 py-2 text-sm font-semibold text-[#51635b] hover:bg-[#f7faf8]"><Settings2 size={16} /><span className="hidden sm:inline">Settings</span></button>
          <div className="grid size-9 place-items-center rounded-full bg-[#e5f2ec] text-xs font-bold text-[#176d55]">SD</div>
        </div>
      </div>
    </header>

    <div className="mx-auto max-w-[1440px] px-5 pb-14 pt-8 md:px-8 md:pt-10">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div><div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#18805f]"><Sparkles size={14} /> Intake operations</div><h1 className="text-3xl font-semibold tracking-[-0.04em] md:text-[38px]">Lead command center</h1><p className="mt-2 max-w-xl text-sm leading-6 text-[#77847f]">Turn unstructured inbound into verified, decision-ready pipeline.</p></div>
        <div className="flex items-center gap-2 rounded-xl border border-[#e2e9e5] bg-white px-3.5 py-2.5 text-xs text-[#687771]"><Clock3 size={15} /><span>Live workspace</span><span className="mx-1 h-4 w-px bg-[#e2e9e5]" /><span className="font-medium text-[#36473f]">{new Date().toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span></div>
      </div>

      <section className="mb-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric icon={<Inbox size={17} />} label="Leads in view" value={counts.total} note="Latest 250 records" tint="green" />
        <Metric icon={<CircleAlert size={17} />} label="Needs review" value={counts.review} note="Waiting for a decision" tint="amber" />
        <Metric icon={<BadgeCheck size={17} />} label="Auto-qualified" value={counts.qualified} note="Passed verification rules" tint="blue" />
        <Metric icon={<Send size={17} />} label="Ready to route" value={counts.delivered} note="Qualified or approved" tint="violet" />
      </section>

      {notice && <div className={`mb-5 flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${notice.type === "error" ? "border-[#f0cfca] bg-[#fff7f5] text-[#a84234]" : notice.type === "success" ? "border-[#cfe6da] bg-[#f1faf5] text-[#17674f]" : "border-[#e7dfc9] bg-[#fffaf0] text-[#89651e]"}`}><span className="mt-0.5">{notice.type === "error" ? <ShieldAlert size={16} /> : notice.type === "success" ? <Check size={16} /> : <CircleAlert size={16} />}</span><span>{notice.text}</span><button onClick={() => setNotice(null)} className="ml-auto opacity-60 hover:opacity-100"><X size={15} /></button></div>}

      <div className="grid items-start gap-6 xl:grid-cols-[370px_minmax(0,1fr)]">
        <section className="overflow-hidden rounded-2xl border border-[#e0e8e3] bg-white shadow-[0_3px_14px_rgba(32,67,52,0.035)]">
          <div className="border-b border-[#e9eeeb] px-5 pb-4 pt-5"><div className="flex items-center justify-between"><div><div className="text-sm font-bold">Bring a lead in</div><div className="mt-1 text-xs text-[#85918c]">Paste a conversation or upload a batch</div></div><div className="grid size-9 place-items-center rounded-xl bg-[#edf6f1] text-[#197256]"><ArrowDownToLine size={17} /></div></div>
            <div className="mt-4 flex rounded-lg bg-[#f3f6f4] p-1"><button onClick={() => setTab("intake")} className={`flex-1 rounded-md py-2 text-xs font-semibold ${tab === "intake" ? "bg-white text-[#176d55] shadow-sm" : "text-[#7d8984]"}`}>Single lead</button><button onClick={() => setTab("upload")} className={`flex-1 rounded-md py-2 text-xs font-semibold ${tab === "upload" ? "bg-white text-[#176d55] shadow-sm" : "text-[#7d8984]"}`}>CSV batch</button></div>
          </div>
          {tab === "intake" ? <form onSubmit={submitLead} className="p-5">
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-[#718079]">Source channel</label>
            <div className="relative mb-4"><select value={source} onChange={(event) => setSource(event.target.value as LeadSource)} className="w-full appearance-none rounded-lg border border-[#dfe7e3] bg-white px-3 py-2.5 text-sm text-[#31433b] outline-none focus:border-[#59a98c] focus:ring-2 focus:ring-[#e2f3ed]"><option value="email">Email</option><option value="form">Web form</option><option value="dm">Direct message</option><option value="transcript">Call transcript</option></select><ChevronDown size={15} className="pointer-events-none absolute right-3 top-3 text-[#84918b]" /></div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-[#718079]">Raw message</label>
            <textarea value={rawText} onChange={(event) => setRawText(event.target.value)} maxLength={10_000} rows={7} placeholder="Paste an email, DM, or conversation…" className="w-full resize-y rounded-lg border border-[#dfe7e3] bg-[#fcfdfc] px-3.5 py-3 text-[13px] leading-5 text-[#304139] outline-none placeholder:text-[#a5afaa] focus:border-[#59a98c] focus:ring-2 focus:ring-[#e2f3ed]" />
            <div className="mt-1 flex justify-between text-[10px] text-[#9aa59f]"><span>Up to 10,000 characters</span><span>{rawText.length.toLocaleString()} / 10,000</span></div>
            <div className="mt-4"><div className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#718079]">Try a sample</div><div className="flex flex-wrap gap-1.5">{samples.map((sample) => <button type="button" key={sample.label} onClick={() => { setSource(sample.source); setRawText(sample.text); }} className="rounded-full border border-[#e1e9e4] bg-white px-2.5 py-1.5 text-[10px] font-semibold text-[#617169] hover:border-[#8dc7ad] hover:bg-[#f5fbf7]">{sample.label}</button>)}</div></div>
            <button disabled={busy || !rawText.trim()} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#176d55] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#115c48] disabled:cursor-not-allowed disabled:opacity-50">{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Sparkles size={15} />}{busy ? "Processing lead…" : "Extract & triage"}<ArrowUpRight size={15} className="ml-auto" /></button>
          </form> : <div className="p-5">
            <label className="group flex cursor-pointer flex-col items-center rounded-xl border border-dashed border-[#bfd5c9] bg-[#f7fbf8] px-5 py-8 text-center hover:bg-[#f0f8f3]"><div className="mb-3 grid size-11 place-items-center rounded-full bg-white text-[#267858] shadow-sm"><Upload size={19} /></div><span className="text-sm font-bold text-[#33453c]">Choose a CSV file</span><span className="mt-1 text-xs text-[#87938d]">Headers: source, raw_text, optional external_id</span><input type="file" accept=".csv,text/csv" disabled={busy} onChange={uploadCsv} className="sr-only" /></label>
            <div className="mt-3 flex items-start gap-2 rounded-lg bg-[#f5f7f6] p-3 text-[11px] leading-5 text-[#78857f]"><FileSpreadsheet size={15} className="mt-0.5 shrink-0 text-[#618172]" /><span>Maximum 50 rows · processed 3 at a time · row failures stay isolated</span></div>
            {batch && <div className="mt-4 rounded-xl border border-[#e2e9e5] p-3"><div className="mb-2 flex justify-between text-xs font-bold"><span>Batch result</span><span className="text-[#7a8981]">{batch.total} rows</span></div><div className="max-h-48 space-y-1 overflow-auto scrollbar-thin">{batch.rows.map((row) => <div key={row.row} className="flex items-center gap-2 rounded-md bg-[#f8faf9] px-2.5 py-2 text-[11px]"><span className="w-10 text-[#8b9791]">Row {row.row}</span><RowState status={row.status} /><span className="min-w-0 flex-1 truncate text-[#6e7e75]">{row.error || row.lead_id?.slice(0, 12) || "Complete"}</span></div>)}</div></div>}
          </div>}
          <div className="border-t border-[#edf0ee] bg-[#fbfcfb] px-5 py-3"><div className="flex items-center gap-2 text-[10px] text-[#89958f]"><ShieldAlert size={13} className="text-[#6a9480]" /> Extraction and verification run on the server; API keys stay private.</div></div>
        </section>

        <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e0e8e3] bg-white shadow-[0_3px_14px_rgba(32,67,52,0.035)]">
          <div className="border-b border-[#e9eeeb] px-5 pb-0 pt-5 md:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-bold"><Inbox size={16} className="text-[#24795e]" /> Lead pipeline</div><p className="mt-1 text-xs text-[#87938d]">Review, qualify, and route incoming demand</p></div><a href={`/api/leads/export?status=${filter}`} className="inline-flex items-center gap-2 rounded-lg border border-[#dfe7e3] px-3 py-2 text-xs font-bold text-[#53655c] hover:bg-[#f7faf8]"><ArrowDownToLine size={14} /> Export CSV</a></div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2"><div className="flex gap-1 overflow-x-auto">{filters.map((item) => <button onClick={() => { setFilter(item.key); void loadLeads(item.key); }} key={item.key} className={`relative whitespace-nowrap px-2.5 pb-3 text-[11px] font-semibold transition ${filter === item.key ? "text-[#176d55]" : "text-[#85918c] hover:text-[#485a51]"}`}>{item.label}{filter === item.key && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#238365]" />}</button>)}</div><div className="relative mb-2 w-full sm:w-52"><Search size={14} className="absolute left-2.5 top-2.5 text-[#a0aaa5]" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search leads…" className="w-full rounded-md border border-[#e4eae6] bg-[#fcfdfc] py-2 pl-8 pr-2 text-xs outline-none focus:border-[#74b89b]" /></div></div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left"><thead><tr className="bg-[#fafcfb] text-[10px] font-bold uppercase tracking-[0.12em] text-[#98a39e]"><th className="px-5 py-3 md:px-6">Contact</th><th className="px-3 py-3">Intent</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Verification</th><th className="px-3 py-3">Received</th><th className="px-4 py-3"></th></tr></thead>
              <tbody className="divide-y divide-[#edf1ee]">{loading ? <tr><td colSpan={6} className="py-16 text-center text-sm text-[#88958f]"><LoaderCircle size={20} className="mx-auto mb-2 animate-spin text-[#428c6e]" />Loading pipeline…</td></tr> : visibleLeads.length === 0 ? <tr><td colSpan={6} className="py-16 text-center"><div className="mx-auto mb-2 grid size-10 place-items-center rounded-full bg-[#f1f6f3] text-[#639078]"><Inbox size={18} /></div><div className="text-sm font-semibold text-[#56665e]">No leads here yet</div><div className="mt-1 text-xs text-[#929d97]">New leads will appear as they enter the pipeline.</div></td></tr> : visibleLeads.map((lead) => <tr key={lead.id} onClick={() => void openDetail(lead.id)} className="group cursor-pointer transition hover:bg-[#f9fcfa]"><td className="px-5 py-3.5 md:px-6"><div className="flex items-center gap-3"><div className="grid size-9 shrink-0 place-items-center rounded-full bg-[#ecf4ef] text-[11px] font-bold text-[#4e7964]">{initials(lead.extracted.contact_name)}</div><div className="min-w-0"><div className="truncate text-[12px] font-bold text-[#33443b]">{lead.extracted.contact_name || "Unknown contact"}</div><div className="mt-0.5 truncate text-[10px] text-[#8b9791]">{lead.extracted.company_name || lead.extracted.email || lead.source}</div></div></div></td><td className="px-3 py-3"><span className="rounded-md bg-[#f2f5f3] px-2 py-1 text-[10px] font-bold text-[#65756c]">{lead.extracted.intent}</span></td><td className="px-3 py-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold ${statusStyle(lead.status)}`}>{statusLabel(lead.status)}</span></td><td className="px-3 py-3"><Verification lead={lead} /></td><td className="whitespace-nowrap px-3 py-3 text-[10px] text-[#89958f]">{formatDate(lead.created_at)}</td><td className="px-4 py-3 text-[#9ca8a2]"><ArrowUpRight size={15} className="transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#28795d]" /></td></tr>)}</tbody></table>
          </div>
          <div className="flex items-center justify-between border-t border-[#edf1ee] px-5 py-3 text-[10px] text-[#939e98]"><span>Showing {visibleLeads.length} of {leads.length} loaded leads</span><span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-[#4caa7d]" /> Saved automatically</span></div>
        </section>
      </div>

      <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 px-1 text-[10px] text-[#98a39d]"><span>Signal Desk · Messy Lead Intake & Triage Pipeline</span><span className="inline-flex items-center gap-2"><span>Rules run on the server</span><span className="size-1 rounded-full bg-[#bac4bf]" /><span>Audit trail enabled</span></span></footer>
    </div>

    {settingsOpen && <Modal title="Outbound delivery" onClose={() => setSettingsOpen(false)}><form onSubmit={saveSettings}><p className="mb-4 text-xs leading-5 text-[#77847e]">Qualified and approved leads are POSTed here as JSON. Use a webhook receiver you control; the destination must resolve to a public address.</p><label className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-[#718079]">Destination URL</label><div className="relative"><Webhook size={15} className="absolute left-3 top-3 text-[#829188]" /><input type="url" value={outboundUrl} onChange={(event) => setOutboundUrl(event.target.value)} placeholder="https://example.com/webhook" className="w-full rounded-lg border border-[#dfe7e3] py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#59a98c]" /></div><div className="mt-2 text-[10px] text-[#929d97]">Leave blank to disable outbound delivery.</div><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setSettingsOpen(false)} className="rounded-lg border border-[#e0e7e3] px-3.5 py-2 text-xs font-bold text-[#617169]">Cancel</button><button disabled={settingsBusy} className="inline-flex items-center gap-2 rounded-lg bg-[#176d55] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{settingsBusy && <LoaderCircle size={13} className="animate-spin" />}Save setting</button></div></form></Modal>}

    {detail && draft && <div className="fixed inset-0 z-40 flex justify-end bg-[#15251d]/35 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) setDetail(null); }}><aside className="scrollbar-thin flex h-full w-full max-w-[680px] flex-col overflow-y-auto border-l border-[#e2e9e5] bg-[#fbfcfb] shadow-2xl">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#e8eeea] bg-white px-5 py-4"><div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[#798780]"><button onClick={() => setDetail(null)} className="mr-1 rounded-md p-1 hover:bg-[#f1f5f2]"><ArrowLeft size={16} /></button>Lead record <span className="text-[#bbc4bf]">/</span> <span className="font-mono text-[10px] tracking-normal">{detail.lead.id.slice(0, 8)}</span></div><button onClick={() => void openDetail(detail.lead.id)} className="rounded-md p-2 text-[#77857d] hover:bg-[#f1f5f2]"><RefreshCw size={15} className={detailBusy ? "animate-spin" : ""} /></button></div>
      <div className="space-y-4 p-5 md:p-6">
        <section className="rounded-xl border border-[#e0e8e3] bg-white p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><div className="grid size-11 place-items-center rounded-full bg-[#e8f3ed] font-bold text-[#3e795e]">{initials(draft.contact_name)}</div><div><div className="text-base font-bold">{draft.contact_name || "Unknown contact"}</div><div className="mt-0.5 text-xs text-[#7d8983]">{draft.company_name || "Company not identified"} {draft.email && <span>· {draft.email}</span>}</div></div></div><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${statusStyle(detail.lead.status)}`}>{statusLabel(detail.lead.status)}</span></div><p className="mt-4 border-t border-[#eef1ef] pt-3 text-xs leading-5 text-[#5f7067]">{draft.summary}</p><div className="mt-3 flex flex-wrap gap-2 text-[10px] text-[#7f8d85]"><span className="rounded-md bg-[#f2f5f3] px-2 py-1">{detail.lead.source}</span><span className="rounded-md bg-[#f2f5f3] px-2 py-1">{draft.urgency} urgency</span><span className="rounded-md bg-[#f2f5f3] px-2 py-1">Confidence {(draft.confidence_score * 100).toFixed(0)}%</span></div></section>
        <section className="rounded-xl border border-[#e0e8e3] bg-white p-4"><div className="mb-3 flex items-center justify-between"><h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#65766c]">Extracted fields</h3><span className="text-[10px] text-[#99a39e]">Editable for review</span></div><div className="grid gap-3 sm:grid-cols-2">{(["contact_name", "email", "company_name", "company_domain", "budget"] as const).map((key) => <Field key={key} label={key.replaceAll("_", " ")} value={draft[key] || ""} onChange={(value) => updateDraft(key, value || null)} />)}<label className="text-[10px] font-bold capitalize text-[#77847e]">Intent<select value={draft.intent} onChange={(event) => updateDraft("intent", event.target.value as ExtractedLead["intent"])} className="mt-1 block w-full rounded-md border border-[#e0e7e3] bg-white px-2.5 py-2 text-xs font-normal text-[#37483f] outline-none focus:border-[#69ad8d]"><option>SALES</option><option>PARTNERSHIP</option><option>SUPPORT</option><option>SPAM</option><option>UNKNOWN</option></select></label><label className="text-[10px] font-bold capitalize text-[#77847e]">Urgency<select value={draft.urgency} onChange={(event) => updateDraft("urgency", event.target.value as ExtractedLead["urgency"])} className="mt-1 block w-full rounded-md border border-[#e0e7e3] bg-white px-2.5 py-2 text-xs font-normal text-[#37483f] outline-none focus:border-[#69ad8d]"><option>HIGH</option><option>MEDIUM</option><option>LOW</option></select></label><Field label="Summary" value={draft.summary} onChange={(value) => updateDraft("summary", value)} multiline /></div><div className="mt-3 flex flex-wrap gap-1.5">{draft.missing_fields.map((item) => <span key={item} className="rounded-full bg-[#fff3df] px-2 py-1 text-[9px] font-semibold text-[#9b6c26]">Missing {item.replaceAll("_", " ")}</span>)}</div></section>
        <section className="rounded-xl border border-[#e0e8e3] bg-white p-4"><h3 className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-[#65766c]">Verification & routing</h3><div className="grid grid-cols-2 gap-2"><Evidence label="Email domain" value={detail.lead.enrichment.domain_valid === null ? "Not available" : detail.lead.enrichment.domain_valid ? "DNS / MX found" : "Not verified"} good={detail.lead.enrichment.domain_valid === true} /><Evidence label="Free email" value={detail.lead.enrichment.is_free_email ? "Personal provider" : "Business / unknown"} good={!detail.lead.enrichment.is_free_email} /><Evidence label="Company website" value={detail.lead.enrichment.website_live === null ? "Not checked" : detail.lead.enrichment.website_live ? `Live · ${detail.lead.enrichment.website_status_code}` : `Unavailable${detail.lead.enrichment.website_status_code ? ` · ${detail.lead.enrichment.website_status_code}` : ""}`} good={detail.lead.enrichment.website_live === true} /></div>{detail.lead.enrichment.website_title && <div className="mt-2 text-[10px] text-[#728279]">Page title: {detail.lead.enrichment.website_title}</div>}{detail.lead.enrichment.enrichment_errors.map((item) => <div key={item} className="mt-2 text-[10px] text-[#ad594a]">{item}</div>)}<div className="mt-3 rounded-lg bg-[#f4f7f5] p-3"><div className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#89968f]">Deterministic routing reason</div><div className="mt-1 text-xs leading-5 text-[#52645a]">{detail.lead.routing_reason}</div></div></section>
        <section className="rounded-xl border border-[#e0e8e3] bg-white p-4"><h3 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[#65766c]">Original message</h3><pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#f7f9f8] p-3 text-[11px] leading-5 text-[#5a6d62]">{detail.lead.raw_text}</pre></section>
        <section className="rounded-xl border border-[#e0e8e3] bg-white p-4"><div className="mb-3 flex items-center justify-between"><h3 className="text-xs font-bold uppercase tracking-[0.12em] text-[#65766c]">Execution trace</h3><span className="text-[9px] font-mono text-[#9aa59f]">{detail.lead.created_at}</span></div><div className="relative space-y-3 before:absolute before:bottom-1 before:left-[5px] before:top-1 before:w-px before:bg-[#dce7e1]">{detail.events.map((event) => <div key={event.id} className="relative flex gap-3 pl-5"><span className="absolute left-0 top-1.5 size-[11px] rounded-full border-2 border-white bg-[#4b9b78] shadow-[0_0_0_1px_#b5d4c3]" /><div className="min-w-0"><div className="text-[11px] font-bold capitalize text-[#506359]">{event.event_type.replaceAll("_", " ")}</div><div className="mt-0.5 text-[9px] text-[#98a49e]">{formatDate(event.created_at)}</div>{Object.keys(event.details || {}).length > 0 && <pre className="mt-1 max-h-20 overflow-auto whitespace-pre-wrap break-all text-[9px] text-[#8a9790]">{JSON.stringify(event.details, null, 2)}</pre>}</div></div>)}{detail.deliveries.map((delivery) => <div key={delivery.id} className="relative flex gap-3 pl-5"><span className={`absolute left-0 top-1.5 size-[11px] rounded-full border-2 border-white shadow-[0_0_0_1px_#d4ddd8] ${delivery.status === "DELIVERED" ? "bg-[#4b9b78]" : "bg-[#ce695a]"}`} /><div><div className="text-[11px] font-bold text-[#506359]">Webhook {delivery.status.toLowerCase()} · attempt {delivery.attempts}</div><div className="mt-0.5 text-[9px] text-[#98a49e]">{formatDate(delivery.created_at)}{delivery.status_code ? ` · HTTP ${delivery.status_code}` : ""}</div>{delivery.error && <div className="mt-1 text-[10px] text-[#ad594a]">{delivery.error}</div>}{delivery.response_body && <pre className="mt-1 max-h-16 overflow-auto whitespace-pre-wrap text-[9px] text-[#8a9790]">{delivery.response_body}</pre>}</div></div>)}</div></section>
        {detail.lead.status === "NEEDS_REVIEW" && <section className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-[#e3e9e5] bg-[#fbfcfb]/95 py-3 backdrop-blur"><button disabled={reviewBusy} onClick={() => void review("edit")} className="mr-auto rounded-lg border border-[#dbe5df] bg-white px-3.5 py-2.5 text-xs font-bold text-[#506258] disabled:opacity-50">Save edits</button><button disabled={reviewBusy} onClick={() => void review("reject")} className="rounded-lg border border-[#ecd1cc] bg-white px-3.5 py-2.5 text-xs font-bold text-[#aa4a3d] disabled:opacity-50">Reject</button><button disabled={reviewBusy} onClick={() => void review("approve")} className="inline-flex items-center gap-2 rounded-lg bg-[#176d55] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{reviewBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />}Approve & send</button></section>}
        {detail.deliveries.some((item) => item.status === "FAILED") && ["AUTO_QUALIFIED", "APPROVED"].includes(detail.lead.status) && <button onClick={() => void retryWebhook()} disabled={reviewBusy} className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#e0e7e3] bg-white px-4 py-2.5 text-xs font-bold text-[#52655a] disabled:opacity-50"><RefreshCw size={14} /> Retry webhook</button>}
      </div>
    </aside></div>}
  </main>;
}

function Metric({ icon, label, value, note, tint }: { icon: React.ReactNode; label: string; value: number; note: string; tint: string }) {
  const styles: Record<string, string> = { green: "bg-[#e9f5ef] text-[#24795e]", amber: "bg-[#fff3df] text-[#b17924]", blue: "bg-[#edf2fb] text-[#5779b1]", violet: "bg-[#f2effa] text-[#7967a5]" };
  return <div className="rounded-xl border border-[#e1e9e4] bg-white p-4 shadow-[0_2px_9px_rgba(32,67,52,0.025)]"><div className="flex items-center justify-between"><span className="text-[11px] font-semibold text-[#7b8881]">{label}</span><span className={`grid size-8 place-items-center rounded-lg ${styles[tint]}`}>{icon}</span></div><div className="mt-2 text-2xl font-semibold tracking-tight">{value}</div><div className="mt-1 text-[10px] text-[#98a39d]">{note}</div></div>;
}
function Verification({ lead }: { lead: Lead }) {
  const verified = lead.enrichment.domain_valid || lead.enrichment.website_live;
  return <span className={`inline-flex items-center gap-1 text-[10px] font-semibold ${verified ? "text-[#388363]" : "text-[#a58750]"}`}><Globe2 size={12} />{verified ? "Verified" : lead.enrichment.enrichment_errors.length ? "Check failed" : "Pending"}</span>;
}
function RowState({ status }: { status: RowStatus }) {
  const color = status === "FAILED" ? "text-[#b55041]" : status === "PENDING" ? "text-[#999f9c]" : status === "DUPLICATE" ? "text-[#8b733f]" : "text-[#438568]";
  return <span className={`inline-flex w-[72px] items-center gap-1 text-[9px] font-bold ${color}`}>{status === "CREATED" ? <Check size={11} /> : status === "FAILED" ? <X size={11} /> : status === "DUPLICATE" ? <RefreshCw size={10} /> : <LoaderCircle size={10} />}{status}</span>;
}
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-50 grid place-items-center bg-[#15251d]/35 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className="w-full max-w-md rounded-2xl border border-[#e2e9e5] bg-white p-5 shadow-2xl"><div className="mb-4 flex items-center justify-between"><h2 className="text-sm font-bold">{title}</h2><button onClick={onClose} className="rounded-md p-1.5 text-[#809088] hover:bg-[#f2f5f3]"><X size={16} /></button></div>{children}</div></div>;
}
function Field({ label, value, onChange, multiline = false }: { label: string; value: string; onChange: (value: string) => void; multiline?: boolean }) {
  const classes = "mt-1 block w-full rounded-md border border-[#e0e7e3] bg-white px-2.5 py-2 text-xs font-normal text-[#37483f] outline-none focus:border-[#69ad8d]";
  return <label className="text-[10px] font-bold capitalize text-[#77847e]">{label}{multiline ? <textarea value={value} onChange={(event) => onChange(event.target.value)} rows={2} className={classes} /> : <input value={value} onChange={(event) => onChange(event.target.value)} className={classes} />}</label>;
}
function Evidence({ label, value, good }: { label: string; value: string; good: boolean }) {
  return <div className="rounded-lg bg-[#f6f8f7] p-2.5"><div className="text-[9px] font-semibold text-[#909d96]">{label}</div><div className={`mt-1 text-[10px] font-bold ${good ? "text-[#388363]" : "text-[#9b7841]"}`}>{value}</div></div>;
}
