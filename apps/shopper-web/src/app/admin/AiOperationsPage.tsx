/**
 * AiOperationsPage — admin/manager view of the ai-gateway.
 *
 * Shows, from the gateway itself:
 *   • provider/registry health (configured, routable models, last probe),
 *   • the FULL Fanar model registry with evidence-based availability —
 *     including registered-but-unauthorized models and the reason, so
 *     operators see exactly what Auto routing may and may not use,
 *   • in-memory usage telemetry (requests, tokens, fallback, tools, buckets).
 *
 * Honest scope notes are rendered inline: usage counters are per-container
 * and reset when the function restarts (see docs/AI_USAGE_AND_COST_CONTROLS.md).
 * This page is read-only by design — no model picking, no configuration
 * writes from the browser; routing stays a server concern.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowPathIcon,
  BoltIcon,
  CheckCircleIcon,
  CircleStackIcon,
  CpuChipIcon,
  ExclamationTriangleIcon,
  BeakerIcon,
  ShieldCheckIcon,
  SparklesIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  fetchAiHealth,
  fetchAiRegistry,
  fetchAiUsage,
  describeAiError,
  type AiHealthResponse,
  type AiRegistryModelView,
  type AiRegistryResponse,
  type AiUsageResponse,
} from "../../services/aiAssistantApi";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminMetricCard,
  AdminPageShell,
  AdminSectionCard,
  AdminTableSkeleton,
  type AdminRole,
} from "./adminShared";
import AiOperatorPanel from "./AiOperatorPanel";

type AvailabilityTone = { labelAr: string; labelEn: string; cls: string; dot: string };

const AVAILABILITY_TONES: Record<AiRegistryModelView["availability"], AvailabilityTone> = {
  available: {
    labelAr: "متاح",
    labelEn: "Available",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
    dot: "bg-emerald-500",
  },
  not_authorized: {
    labelAr: "غير مصرّح",
    labelEn: "Not authorized",
    cls: "border-rose-200 bg-rose-50 text-rose-700",
    dot: "bg-rose-500",
  },
  not_probed: {
    labelAr: "لم يُختبر بعد",
    labelEn: "Not probed",
    cls: "border-amber-200 bg-amber-50 text-amber-700",
    dot: "bg-amber-500",
  },
  disabled: {
    labelAr: "معطّل",
    labelEn: "Disabled",
    cls: "border-slate-200 bg-slate-50 text-slate-500",
    dot: "bg-slate-400",
  },
};

function formatDate(value: number | null, lang: "ar" | "en"): string {
  if (!value) return lang === "ar" ? "—" : "—";
  try {
    return new Date(value).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB");
  } catch {
    return String(value);
  }
}

function CountTable({
  title,
  emptyLabel,
  rows,
}: {
  title: string;
  emptyLabel: string;
  rows: { key: string; value: number }[];
}) {
  if (rows.length === 0) {
    return <p className="text-xs font-semibold text-slate-400">{emptyLabel}</p>;
  }
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
          <tr>
            <th className="px-3 py-2 text-start">{title}</th>
            <th className="px-3 py-2 text-end">#</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.key}>
              <td className="px-3 py-2 font-semibold text-slate-600">{row.key}</td>
              <td className="px-3 py-2 text-end font-black text-slate-800">{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AiOperationsPage() {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const isArabic = lang === "ar";

  const [registry, setRegistry] = useState<AiRegistryResponse | null>(null);
  const [health, setHealth] = useState<AiHealthResponse | null>(null);
  const [usage, setUsage] = useState<AiUsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh: boolean) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [registryData, healthData] = await Promise.all([fetchAiRegistry(), fetchAiHealth()]);
      setRegistry(registryData);
      setHealth(healthData);
      // Usage is staff-only; managers/admins pass. Fetch separately so a
      // usage failure never blanks the registry view.
      try {
        setUsage(await fetchAiUsage());
      } catch {
        setUsage(null);
      }
    } catch (thrown) {
      setError(describeAiError(thrown, isArabic ? "ar" : "en"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isArabic]);

  useEffect(() => {
    void load(false);
  }, [load]);

  const usageRows = useMemo(() => {
    if (!usage) return { models: [], tasks: [], tools: [] };
    const toRows = (record: Record<string, number>) =>
      Object.entries(record)
        .sort((a, b) => b[1] - a[1])
        .map(([key, value]) => ({ key, value }));
    return { models: toRows(usage.byModel), tasks: toRows(usage.byTask), tools: toRows(usage.toolCalls) };
  }, [usage]);

  const unauthorizedCount = useMemo(
    () => (registry?.models ?? []).filter((model) => model.availability === "not_authorized").length,
    [registry],
  );

  return (
    <AdminPageShell
      userRole={user?.role as AdminRole | undefined}
      allowedRoles={["admin", "manager"]}
      lang={lang}
    >
      <div className="space-y-5">
        {/* ── Header ─────────────────────────────────────────────────────── */}
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.3em] text-teal-600">
              {isArabic ? "الذكاء الاصطناعي" : "AI operations"}
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-800">
              {isArabic ? "عمليات المساعد الذكي" : "AI assistant operations"}
            </h1>
            <p className="mt-1 max-w-2xl text-sm font-medium text-slate-500">
              {isArabic
                ? "كل حركة الذكاء الاصطناعي تمر من بوابة الخادم (ai-gateway) في الوضع التلقائي — لا اختيار يدوي للنموذج من الواجهة."
                : "All AI traffic flows through the server-side ai-gateway in Auto mode — there is no manual model picker in any client."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-4 text-sm font-bold text-teal-800 transition hover:bg-teal-100 disabled:opacity-50"
          >
            <ArrowPathIcon className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            {isArabic ? "تحديث" : "Refresh"}
          </button>
        </div>

        <AdminErrorBanner message={error ?? ""} />

        {/* ── Health cards ───────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <AdminMetricCard
            label={isArabic ? "حالة المزود" : "Provider status"}
            value={
              health?.configured
                ? isArabic ? "مُهيأ" : "Configured"
                : isArabic ? "غير مُهيأ" : "Not configured"
            }
            note={isArabic ? "المفتاح يبقى على الخادم فقط" : "Key stays server-side only"}
            icon={health?.configured ? ShieldCheckIcon : XCircleIcon}
            tone={health?.configured ? "emerald" : "rose"}
          />
          <AdminMetricCard
            label={isArabic ? "نماذج قابلة للتوجيه" : "Routable models"}
            value={health?.routableModels ?? "—"}
            note={isArabic ? "وفق سجل التوفر الموثّق" : "Evidence-based availability registry"}
            icon={CpuChipIcon}
            tone="teal"
          />
          <AdminMetricCard
            label={isArabic ? "آخر فحص للمزود" : "Last provider probe"}
            value={health?.lastProbe?.ok ? (isArabic ? "ناجح" : "OK") : health?.lastProbe ? (isArabic ? "فاشل" : "Failed") : "—"}
            note={health?.lastProbe ? formatDate(health.lastProbe.at, lang) : undefined}
            icon={BoltIcon}
            tone={health?.lastProbe?.ok ? "sky" : "amber"}
          />
          <AdminMetricCard
            label={isArabic ? "نماذج غير مصرّح بها" : "Unauthorized models"}
            value={unauthorizedCount}
            note={isArabic ? "مسجَّلة وظاهرة مع السبب" : "Registered and visible with the reason"}
            icon={ExclamationTriangleIcon}
            tone="amber"
          />
        </div>

        {/* ── Usage telemetry ────────────────────────────────────────────── */}
        <AdminSectionCard
          eyebrow={isArabic ? "قياس الاستخدام" : "Usage telemetry"}
          title={isArabic ? "عدّادات الجلسة" : "Session counters"}
          description={
            isArabic
              ? "عدّادات في الذاكرة لكل حاوية — تتصفّر عند إعادة تشغيل الدالة. الحدود الحقيقية هي حدود المزود لكل نموذج."
              : "In-memory per-container counters — they reset when the function restarts. The provider's per-model limits remain the hard ceiling."
          }
          accent="sky"
        >
          {loading ? (
            <AdminTableSkeleton rows={3} />
          ) : !usage ? (
            <AdminEmptyState
              title={isArabic ? "لا تتوفر عدّادات الآن" : "No counters available"}
              description={isArabic ? "تعذّر جلب عدّادات الاستخدام من البوابة." : "Could not load usage counters from the gateway."}
            />
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                {[
                  { label: isArabic ? "طلبات" : "Requests", value: usage.chat.requests },
                  { label: isArabic ? "ناجحة" : "Successful", value: usage.chat.ok },
                  { label: isArabic ? "فاشلة" : "Errors", value: usage.chat.errors },
                  { label: isArabic ? "باستخدام البديل" : "Fallback used", value: usage.chat.fallbackUsed },
                  { label: isArabic ? "توكن الدخل" : "Tokens in", value: usage.chat.tokensIn },
                  { label: isArabic ? "توكن الخرج" : "Tokens out", value: usage.chat.tokensOut },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5">
                    <p className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-400">{item.label}</p>
                    <p className="mt-1 text-xl font-black text-slate-800">{item.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <CountTable
                  title={isArabic ? "حسب النموذج" : "By model"}
                  emptyLabel={isArabic ? "لا توجد بيانات بعد" : "No data yet"}
                  rows={usageRows.models}
                />
                <CountTable
                  title={isArabic ? "حسب المهمة" : "By task"}
                  emptyLabel={isArabic ? "لا توجد بيانات بعد" : "No data yet"}
                  rows={usageRows.tasks}
                />
                <CountTable
                  title={isArabic ? "استدعاءات الأدوات" : "Tool calls"}
                  emptyLabel={isArabic ? "لا توجد بيانات بعد" : "No data yet"}
                  rows={usageRows.tools}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 text-xs font-semibold text-slate-500 md:grid-cols-3">
                <p>
                  {isArabic ? "بدأت العدّادات: " : "Counters started: "}
                  <span className="font-black text-slate-700">{formatDate(usage.startedAt, lang)}</span>
                </p>
                <p>
                  {isArabic ? "خانات تحديد المعدل النشطة: " : "Active rate-limit buckets: "}
                  <span className="font-black text-slate-700">{usage.rateLimitBuckets}</span>
                </p>
                <p>
                  {isArabic ? "آخر تحديث للسجل: " : "Registry refreshed: "}
                  <span className="font-black text-slate-700">{formatDate(usage.registryRefreshedAt, lang)}</span>
                </p>
              </div>
            </div>
          )}
        </AdminSectionCard>

        {/* ── Model registry ─────────────────────────────────────────────── */}
        <AdminSectionCard
          eyebrow={isArabic ? "سجل النماذج" : "Model registry"}
          title={isArabic ? "كل نماذج Fanar المسجّلة" : "Every registered Fanar model"}
          description={
            isArabic
              ? "التوجيه التلقائي يستخدم فقط النماذج المتاحة الموثّقة. النماذج غير المصرّح بها تبقى مسجّلة وظاهرة مع السبب وتصبح قابلة للتوجيه تلقائيًا عند منح الصلاحية."
              : "Auto routing only uses live-verified available models. Unauthorized models stay registered and visible with their reason, and become routable automatically once the provider grants access."
          }
          accent="violet"
        >
          {loading ? (
            <AdminTableSkeleton rows={6} />
          ) : !registry || registry.models.length === 0 ? (
            <AdminEmptyState
              title={isArabic ? "لا توجد نماذج" : "No models"}
              description={isArabic ? "لم يُرجع سجل النماذج أي عناصر." : "The registry returned no models."}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-sm">
                <thead className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
                  <tr className="border-b border-slate-200">
                    <th className="px-3 py-2.5 text-start">{isArabic ? "النموذج" : "Model"}</th>
                    <th className="px-3 py-2.5 text-start">{isArabic ? "النوع" : "Kind"}</th>
                    <th className="px-3 py-2.5 text-start">{isArabic ? "القدرات" : "Capabilities"}</th>
                    <th className="px-3 py-2.5 text-start">{isArabic ? "الحدود" : "Limits"}</th>
                    <th className="px-3 py-2.5 text-start">{isArabic ? "التوفر" : "Availability"}</th>
                    <th className="px-3 py-2.5 text-center">{isArabic ? "تلقائي" : "Auto"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {registry.models.map((model) => {
                    const tone = AVAILABILITY_TONES[model.availability] ?? AVAILABILITY_TONES.disabled;
                    return (
                      <tr key={model.id} className="align-top">
                        <td className="px-3 py-3">
                          <p className="font-black text-slate-800">{model.label}</p>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-400" dir="ltr">{model.id}</p>
                          {model.notes && (
                            <p className="mt-1 max-w-sm text-[11px] font-medium leading-snug text-slate-400">{model.notes}</p>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-bold text-slate-500">
                            {model.kind}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex max-w-[14rem] flex-wrap gap-1">
                            {model.capabilities.map((capability) => (
                              <span
                                key={capability}
                                className="rounded-md border border-teal-100 bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-700"
                              >
                                {capability}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-[11.5px] font-bold text-slate-500" dir="ltr">
                          {model.rateLimit.rpm ? `${model.rateLimit.rpm} rpm` : ""}
                          {model.rateLimit.rpm && model.rateLimit.rpd ? " · " : ""}
                          {model.rateLimit.rpd ? `${model.rateLimit.rpd} rpd` : ""}
                        </td>
                        <td className="px-3 py-3">
                          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-black ${tone.cls}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                            {isArabic ? tone.labelAr : tone.labelEn}
                          </span>
                          {model.availabilityDetail && (
                            <p className="mt-1 max-w-[14rem] text-[11px] font-medium leading-snug text-slate-400">
                              {model.availabilityDetail}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center">
                          {model.routable ? (
                            <CheckCircleIcon className="mx-auto h-5 w-5 text-emerald-500" aria-label={isArabic ? "قابل للتوجيه" : "Routable"} />
                          ) : (
                            <XCircleIcon className="mx-auto h-5 w-5 text-slate-300" aria-label={isArabic ? "غير قابل للتوجيه" : "Not routable"} />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </AdminSectionCard>

        {/* ── Operating notes ────────────────────────────────────────────── */}
        <AdminSectionCard
          eyebrow={isArabic ? "ملاحظات تشغيلية" : "Operating notes"}
          title={isArabic ? "حدود وضمانات" : "Limits and guarantees"}
          accent="amber"
        >
          <ul className="space-y-2.5 text-sm font-medium text-slate-600">
            {[
              isArabic
                ? "لا يمكن لأي عميل (ويب/تطبيق) اختيار نموذج أو الوصول للمزود مباشرة — التوجيه والاسترجاع يتمان على الخادم."
                : "No client (web/native) can pick a model or reach the provider directly — routing and retrieval happen server-side.",
              isArabic
                ? "الأسعار والمخزون وحالة الطلب تُجلب دائمًا من بيانات المتجر الفعلية (RLS لكل مستدعي) ولا يخترعها النموذج."
                : "Prices, stock and order status always come from real store data (caller-scoped RLS); the model never invents them.",
              isArabic
                ? "لا نصيحة طبية ولا جرعات ولا قرارات وصفات — المراجعة دائمًا من الصيدلي."
                : "No medical advice, no dosages, no prescription decisions — pharmacist review always applies.",
              isArabic
                ? "عمليات الوسائط المتخصصة (ترجمة/صور/صوت/صمود) متاحة للموظفين فقط في هذا الإصدار لحماية الحدود اليومية."
                : "Specialist media operations (translation/image/speech/validation) are staff-only in this release to protect daily quotas.",
              isArabic
                ? "عدّادات الاستخدام داخل الذاكرة؛ السجل الدائم للحدود مخطَّط كترحيل قادم ولم يُكتب بعد، بانتظار اعتماد تخزين المحادثات."
                : "Usage counters are in-memory; a durable quota ledger is planned as a future migration — not written yet, pending conversation-storage approval.",
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5">
                <SparklesIcon className="mt-0.5 h-4 w-4 shrink-0 text-teal-500" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-xs font-bold text-slate-500">
            <BeakerIcon className="h-4 w-4 shrink-0 text-slate-400" />
            {isArabic
              ? `سجل النماذج: ${registry?.models.length ?? 0} نموذجًا — منها ${registry?.routableCount ?? 0} قابلًا للتوجيه الآن.`
              : `Registry: ${registry?.models.length ?? 0} models — ${registry?.routableCount ?? 0} routable right now.`}
          </div>
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-xs font-bold text-slate-500">
            <CircleStackIcon className="h-4 w-4 shrink-0 text-slate-400" />
            {isArabic ? "آخر تحديث للسجل: " : "Registry last refreshed: "}
            {formatDate(health?.registryRefreshedAt ?? null, lang)}
          </div>
        </AdminSectionCard>

        {/* ── AI Business Operator (tool catalogue, audited execution) ──── */}
        <AiOperatorPanel />
      </div>
    </AdminPageShell>
  );
}
