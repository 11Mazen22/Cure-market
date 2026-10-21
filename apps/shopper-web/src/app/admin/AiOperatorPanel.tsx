/**
 * AiOperatorPanel.tsx — the AI Business Operator surface.
 *
 * The panel shows exactly what the assistant is allowed to do (the tool
 * catalogue the gateway returns for this staff account, with each tool's
 * data scope, timeout, audit flag and confirmation requirement), lets an
 * operator run a read tool, and requires an explicit, informed confirmation
 * before a mutating tool touches the books.
 *
 * Nothing here decides anything: the gateway re-checks the role, the scope,
 * the argument schema and the confirmation on every call, and the panel only
 * renders what the gateway reports back (result, scope, audit id, duration).
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircleIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  FingerPrintIcon,
  KeyIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  type AiToolDescriptor,
  type AiToolRunResponse,
  fetchAiToolCatalogue,
  runAiTool,
} from "../../services/aiAssistantApi";
import { cn } from "../components/UI";
import { AdminEmptyState, AdminErrorBanner, AdminSectionCard } from "./adminShared";

const SCOPE_LABEL: Record<string, { ar: string; en: string }> = {
  public: { ar: "عام", en: "Public" },
  caller: { ar: "بيانات المُستدعي", en: "Caller-scoped" },
  branch: { ar: "حسب الفرع", en: "Branch-scoped" },
  global: { ar: "كل الفروع", en: "All branches" },
};

function prettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export default function AiOperatorPanel() {
  const { lang } = useLanguage();
  const isArabic = lang === "ar";

  const [tools, setTools] = useState<AiToolDescriptor[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [args, setArgs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<AiToolRunResponse | null>(null);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAiToolCatalogue();
      setTools(res.tools ?? []);
      setSelectedId((prev) => prev ?? (res.tools?.[0]?.id ?? null));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = useMemo(
    () => tools.find((t) => t.id === selectedId) ?? null,
    [tools, selectedId],
  );

  // Reset the argument form whenever a different tool is picked.
  useEffect(() => {
    setArgs({});
    setResult(null);
    setConfirming(false);
  }, [selectedId]);

  const buildArgs = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const p of selected?.parameters ?? []) {
      const raw = (args[p.name] ?? "").trim();
      if (raw === "") continue;
      if (p.type === "integer") {
        const n = Number(raw);
        if (Number.isFinite(n)) out[p.name] = Math.trunc(n);
      } else if (p.type === "boolean") {
        out[p.name] = raw === "true";
      } else {
        out[p.name] = raw;
      }
    }
    return out;
  };

  const execute = async (confirm: boolean) => {
    if (!selected) return;
    setRunning(true);
    setError(null);
    try {
      const res = await runAiTool(selected.id, buildArgs(), { confirm });
      setResult(res);
      setConfirming(false);
      if (res.ok) {
        toast.success(
          isArabic ? "تم تنفيذ الأداة" : "Tool executed",
        );
      } else {
        toast.error(res.error ?? (isArabic ? "فشل التنفيذ" : "Tool failed"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const staffTools = tools.filter((t) => t.access === "staff");
  const otherTools = tools.filter((t) => t.access !== "staff");

  const renderToolButton = (tool: AiToolDescriptor) => {
    const active = tool.id === selectedId;
    return (
      <button
        key={tool.id}
        type="button"
        onClick={() => setSelectedId(tool.id)}
        className={cn(
          "w-full rounded-xl border px-3 py-2.5 text-start transition",
          active
            ? "border-teal-500 bg-teal-50/70 shadow-sm"
            : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-mono text-[12px] font-bold text-slate-800">{tool.id}</span>
          {tool.requiresConfirmation && (
            <span className="shrink-0 rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-amber-700">
              {isArabic ? "تأكيد" : "confirm"}
            </span>
          )}
        </div>
        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-500">{tool.description}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[9px] font-bold uppercase tracking-wide text-slate-400">
          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5">
            {SCOPE_LABEL[tool.scope]?.[isArabic ? "ar" : "en"] ?? tool.scope}
          </span>
          {tool.audited && (
            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5">
              {isArabic ? "مُدقَّق" : "audited"}
            </span>
          )}
          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5">
            {tool.timeoutMs}ms
          </span>
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <AdminErrorBanner message={error ?? ""} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        {/* ── Catalogue ── */}
        <AdminSectionCard
          eyebrow={isArabic ? "كتالوج الأدوات" : "Tool catalogue"}
          title={isArabic ? "ما يستطيع المساعد تنفيذه" : "What the assistant may run"}
          description={
            isArabic
              ? "كل أداة تُنفَّذ على الخادم ضمن نطاق صلاحية المُستدعي، وكل عملية تُسجَّل في سجل التدقيق."
              : "Every tool runs server-side inside the caller's authorization scope, and every execution is written to the audit trail."
          }
          accent="sky"
        >
          {loading ? (
            <p className="text-sm text-slate-400">{isArabic ? "جارٍ التحميل…" : "Loading…"}</p>
          ) : tools.length === 0 ? (
            <AdminEmptyState
              title={isArabic ? "لا توجد أدوات متاحة" : "No tools available"}
              description={
                isArabic
                  ? "هذه الحساب لا يمكنه تشغيل أدوات الذكاء الاصطناعي."
                  : "This account cannot run AI tools."
              }
            />
          ) : (
            <div className="space-y-3">
              {staffTools.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                    {isArabic ? "أدوات الإدارة" : "Business tools"}
                  </p>
                  <div className="space-y-2">{staffTools.map(renderToolButton)}</div>
                </div>
              )}
              {otherTools.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                    {isArabic ? "أدوات عامة" : "Public tools"}
                  </p>
                  <div className="space-y-2">{otherTools.map(renderToolButton)}</div>
                </div>
              )}
            </div>
          )}
        </AdminSectionCard>

        {/* ── Runner ── */}
        <AdminSectionCard
          eyebrow={isArabic ? "التشغيل" : "Execution"}
          title={selected?.id ?? (isArabic ? "اختر أداة" : "Pick a tool")}
          description={selected?.returns ?? undefined}
          accent={selected?.requiresConfirmation ? "amber" : "teal"}
        >
          {!selected ? (
            <p className="text-sm text-slate-400">
              {isArabic ? "اختر أداة من الكتالوج لعرض معاملاتها." : "Pick a tool from the catalogue to see its parameters."}
            </p>
          ) : (
            <div className="space-y-4">
              {selected.parameters.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {selected.parameters.map((p) => (
                    <label key={p.name} className="grid gap-1.5">
                      <span className="text-sm font-medium text-slate-700">
                        {p.name}
                        {p.required && <span className="ms-1 text-red-500">*</span>}
                        <span className="ms-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">{p.type}</span>
                      </span>
                      <input
                        type={p.type === "integer" ? "number" : "text"}
                        value={args[p.name] ?? ""}
                        onChange={(e) => setArgs((prev) => ({ ...prev, [p.name]: e.target.value }))}
                        placeholder={p.description}
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-500/10"
                      />
                      <span className="text-[11px] text-slate-400">{p.description}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-400">
                  {isArabic ? "هذه الأداة لا تحتاج معاملات." : "This tool takes no parameters."}
                </p>
              )}

              {selected.requiresConfirmation && !confirming && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3">
                  <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <p className="text-xs leading-relaxed text-amber-800">
                    {isArabic
                      ? "هذه الأداة تغيّر سجلات العمل (مصروف أو تكلفة). ستُكتب فعليًا بعد التأكيد الصريح، وتُسجَّل في سجل التدقيق."
                      : "This tool writes to the books (an expense or a cost). It only runs after an explicit confirmation, and every write is audited."}
                  </p>
                </div>
              )}

              {confirming && (
                <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50/60 p-3.5">
                  <p className="text-xs font-black text-amber-900">
                    {isArabic ? "تأكيد التنفيذ" : "Confirm execution"}
                  </p>
                  <pre className="max-h-40 overflow-auto rounded-lg bg-white/80 p-2.5 text-[11px] leading-relaxed text-slate-700">
                    {prettyJson(buildArgs())}
                  </pre>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void execute(true)}
                      disabled={running}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-600 px-4 text-xs font-bold text-white transition hover:bg-amber-700 disabled:opacity-50"
                    >
                      <CheckCircleIcon className="h-4 w-4" />
                      {isArabic ? "تأكيد وتنفيذ" : "Confirm and run"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirming(false)}
                      className="h-9 rounded-lg border border-amber-300 bg-white px-4 text-xs font-bold text-amber-800 transition hover:bg-amber-100"
                    >
                      {isArabic ? "إلغاء" : "Cancel"}
                    </button>
                  </div>
                </div>
              )}

              {!confirming && (
                <button
                  type="button"
                  onClick={() => (selected.requiresConfirmation ? setConfirming(true) : void execute(false))}
                  disabled={running}
                  className={cn(
                    "inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-bold text-white transition disabled:opacity-50",
                    selected.requiresConfirmation
                      ? "bg-amber-600 hover:bg-amber-700"
                      : "bg-teal-700 hover:bg-teal-800",
                  )}
                >
                  {selected.requiresConfirmation ? (
                    <>
                      <KeyIcon className="h-4 w-4" />
                      {isArabic ? "مراجعة قبل التنفيذ" : "Review before running"}
                    </>
                  ) : (
                    <>
                      <ShieldCheckIcon className="h-4 w-4" />
                      {isArabic ? "تشغيل" : "Run tool"}
                    </>
                  )}
                </button>
              )}

              {/* ── Result ── */}
              {result && (
                <div
                  className={cn(
                    "space-y-2 rounded-xl border px-3.5 py-3",
                    result.ok
                      ? "border-emerald-200 bg-emerald-50/60"
                      : "border-rose-200 bg-rose-50/60",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "rounded-md px-2 py-0.5 text-[10px] font-black uppercase tracking-wide",
                        result.ok ? "bg-emerald-600 text-white" : "bg-rose-600 text-white",
                      )}
                    >
                      {result.ok ? (isArabic ? "نجح" : "ok") : (isArabic ? "فشل" : "failed")}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                      <ClockIcon className="h-3.5 w-3.5" /> {result.ms}ms
                    </span>
                    {result.scope && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                        <FingerPrintIcon className="h-3.5 w-3.5" />
                        {SCOPE_LABEL[result.scope]?.[isArabic ? "ar" : "en"] ?? result.scope}
                      </span>
                    )}
                    {result.confirmed && (
                      <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-amber-700">
                        {isArabic ? "مؤكَّد" : "confirmed"}
                      </span>
                    )}
                    {result.auditId && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500">
                        <FingerPrintIcon className="h-3.5 w-3.5" /> {result.auditId.slice(0, 8)}
                      </span>
                    )}
                  </div>
                  {result.error && (
                    <p className="text-xs font-semibold text-rose-700">{result.error}</p>
                  )}
                  <pre className="max-h-72 overflow-auto rounded-lg bg-white/85 p-3 text-[11px] leading-relaxed text-slate-700">
                    {prettyJson(result.data)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </AdminSectionCard>
      </div>
    </div>
  );
}
