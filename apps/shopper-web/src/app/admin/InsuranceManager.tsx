/**
 * InsuranceManager.tsx — Insurance carriers, claims, approvals, settlements,
 * and receivables ledger (`/admin/insurance`).
 *
 * The claim lifecycle is enforced in the database (`record_insurance_claim` /
 * `update_insurance_claim`): a rejection needs a reason, an approval cannot
 * exceed the claimed amount, a payment cannot exceed the approved amount, and
 * every transition is written to the admin audit log. The outstanding
 * receivable is what the financial engine reports — this screen shows carrier
 * breakdowns, filters, one-click full approval/settlement, and CSV export.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownTrayIcon,
  BanknotesIcon,
  BuildingOffice2Icon,
  CheckCircleIcon,
  PlusIcon,
  ShieldCheckIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";
import { toast } from "sonner";
import { useLanguage } from "../../contexts/LanguageContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  type InsuranceClaim,
  listInsuranceClaims,
  recordInsuranceClaim,
  updateInsuranceClaim,
} from "../../services/erpApi";
import { cn } from "../components/UI";
import {
  AdminEmptyState,
  AdminErrorBanner,
  AdminFormField,
  AdminPageShell,
  AdminSectionCard,
  BdiValue,
  type AdminRole,
} from "./adminShared";
import { formatEgp, normalizeUserErrorMessage } from "../../lib/adminFormatting";

function fmtMoney(value: number | null, lang: "ar" | "en"): string {
  if (value === null) return "—";
  return formatEgp(value, lang);
}

const STATUS_TONE: Record<string, string> = {
  draft: "bg-slate-100 text-slate-600",
  submitted: "bg-sky-100 text-sky-700",
  approved: "bg-violet-100 text-violet-700",
  partially_paid: "bg-amber-100 text-amber-700",
  paid: "bg-emerald-100 text-emerald-700",
  rejected: "bg-rose-100 text-rose-700",
  void: "bg-slate-100 text-slate-400",
};

const COMMON_CARRIERS = [
  "AXA Egypt",
  "MetLife",
  "MedNet",
  "NextCare",
  "GlobeMed",
  "DMS Egypt",
  "نقابة الأطباء / المهندسين",
];

function downloadCsv(filename: string, content: string) {
  const blob = new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function InsuranceManager() {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const isAr = lang === "ar";

  const [claims, setClaims] = useState<InsuranceClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [carrierFilter, setCarrierFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // New claim
  const [carrier, setCarrier] = useState("");
  const [claimedAmount, setClaimedAmount] = useState("");
  const [claimRef, setClaimRef] = useState("");
  const [claimNote, setClaimNote] = useState("");

  // Per-claim decision inputs
  const [approved, setApproved] = useState<Record<string, string>>({});
  const [paid, setPaid] = useState<Record<string, string>>({});
  const [rejectReason, setRejectReason] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setClaims(await listInsuranceClaims());
    } catch (err) {
      setError(normalizeUserErrorMessage(err, lang).message);
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    let outstanding = 0;
    let settled = 0;
    let claimed = 0;
    let rejectedCount = 0;
    for (const c of claims) {
      claimed += c.claimed_amount;
      if (c.status === "paid") settled += c.paid_amount;
      else if (c.status === "rejected") rejectedCount += 1;
      else if (
        c.status === "submitted" ||
        c.status === "approved" ||
        c.status === "partially_paid"
      ) {
        outstanding += Math.max(0, (c.approved_amount ?? c.claimed_amount) - c.paid_amount);
      }
    }
    return { outstanding, settled, claimed, rejectedCount };
  }, [claims]);

  // Per-carrier summary
  const carrierSummaries = useMemo(() => {
    const map: Record<
      string,
      {
        carrier: string;
        count: number;
        claimed: number;
        approved: number;
        paid: number;
        outstanding: number;
      }
    > = {};
    for (const c of claims) {
      const key = c.carrier.trim() || "Unknown";
      const cur = map[key] ?? {
        carrier: key,
        count: 0,
        claimed: 0,
        approved: 0,
        paid: 0,
        outstanding: 0,
      };
      cur.count += 1;
      cur.claimed += c.claimed_amount;
      cur.approved += c.approved_amount ?? 0;
      cur.paid += c.paid_amount;
      if (
        c.status === "submitted" ||
        c.status === "approved" ||
        c.status === "partially_paid"
      ) {
        cur.outstanding += Math.max(0, (c.approved_amount ?? c.claimed_amount) - c.paid_amount);
      }
      map[key] = cur;
    }
    return Object.values(map).sort((a, b) => b.outstanding - a.outstanding);
  }, [claims]);

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return claims.filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (carrierFilter !== "all" && c.carrier !== carrierFilter) return false;
      if (q) {
        const hay = `${c.carrier} ${c.claim_ref ?? ""} ${c.note ?? ""} ${c.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [claims, statusFilter, carrierFilter, searchQuery]);

  const exportClaimsCsv = () => {
    if (filteredClaims.length === 0) {
      toast.error(isAr ? "لا توجد مطالبات لتصديرها" : "No claims to export");
      return;
    }
    const lines = [
      [
        "claim_id",
        "carrier",
        "claim_ref",
        "status",
        "claimed_egp",
        "approved_egp",
        "paid_egp",
        "outstanding_egp",
        "created_at",
        "settled_on",
        "rejection_reason",
      ].join(","),
      ...filteredClaims.map((c) => {
        const out =
          c.status === "rejected" || c.status === "void" || c.status === "paid"
            ? 0
            : Math.max(0, (c.approved_amount ?? c.claimed_amount) - c.paid_amount);
        return [
          c.id,
          `"${c.carrier.replace(/"/g, '""')}"`,
          `"${(c.claim_ref ?? "").replace(/"/g, '""')}"`,
          c.status,
          c.claimed_amount.toFixed(2),
          c.approved_amount === null ? "" : c.approved_amount.toFixed(2),
          c.paid_amount.toFixed(2),
          out.toFixed(2),
          c.created_at,
          c.settled_on ?? "",
          `"${(c.rejection_reason ?? "").replace(/"/g, '""')}"`,
        ].join(",");
      }),
    ];
    downloadCsv(`curemarket-insurance-claims-${new Date().toISOString().slice(0, 10)}.csv`, lines.join("\n"));
    toast.success(isAr ? "تم تصدير سجل مطالبات التأمين CSV" : "Insurance claims exported to CSV");
  };

  const submitClaim = async () => {
    const amount = Number(claimedAmount);
    if (!carrier.trim()) {
      toast.error(isAr ? "اسم الشركة التأمينية مطلوب" : "Carrier is required");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error(isAr ? "المبلغ غير صالح" : "Invalid amount");
      return;
    }
    setBusy(true);
    try {
      await recordInsuranceClaim({
        carrier: carrier.trim(),
        claimedAmount: amount,
        claimRef: claimRef.trim() || null,
        note: claimNote.trim() || null,
      });
      toast.success(isAr ? "تم تسجيل المطالبة" : "Claim recorded");
      setCarrier("");
      setClaimedAmount("");
      setClaimRef("");
      setClaimNote("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const decide = async (
    claim: InsuranceClaim,
    status: InsuranceClaim["status"],
    extra?: { approved?: number | null; paid?: number | null; reason?: string | null },
  ) => {
    setBusy(true);
    try {
      const res = await updateInsuranceClaim({
        claimId: claim.id,
        status,
        approvedAmount: extra?.approved ?? null,
        paidAmount: extra?.paid ?? null,
        rejectionReason: extra?.reason ?? null,
      });
      toast.success(
        isAr
          ? `تم التحديث — المتبقي ${fmtMoney(res.outstanding, lang)}`
          : `Updated — ${fmtMoney(res.outstanding, lang)} outstanding`,
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminPageShell
      userRole={user?.role as AdminRole | undefined}
      allowedRoles={["admin", "manager"]}
      lang={lang}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-teal-600">
              {isAr ? "التعاقدات وشركات التأمين" : "Insurance & corporate carriers"}
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">
              {isAr ? "المطالبات التأمينية والمستحقات" : "Insurance Claims & Receivables"}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              {isAr
                ? "المطالبة المُعتمدة والمُسدَّدة هي ما يظهر في المستحقات داخل غرفة المالية، مع تفصيل كامل لكل شركة تأمين."
                : "Approved, unpaid claims feed directly into finance cockpit receivables, with per-carrier breakdowns and settlement controls."}
            </p>
          </div>

          <button
            type="button"
            onClick={exportClaimsCsv}
            disabled={filteredClaims.length === 0}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-black text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
          >
            <ArrowDownTrayIcon className="h-4 w-4" />
            {isAr ? "تصدير المطالبات CSV" : "Export Claims CSV"}
          </button>
        </div>

        {error && <AdminErrorBanner message={error} />}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: isAr ? "إجمالي المطالبات" : "Total claimed",
              value: fmtMoney(totals.claimed, lang),
              cls: "text-slate-900",
            },
            {
              label: isAr ? "مستحقات قائمة (تحت التحصيل)" : "Outstanding receivable",
              value: fmtMoney(totals.outstanding, lang),
              cls: "text-amber-600",
            },
            {
              label: isAr ? "تم تحصيلها وسدادها" : "Settled & collected",
              value: fmtMoney(totals.settled, lang),
              cls: "text-emerald-600",
            },
            {
              label: isAr ? "شركات التأمين المتعاملة" : "Active carriers",
              value: carrierSummaries.length,
              cls: "text-violet-700",
            },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">
                {c.label}
              </p>
              <BdiValue mono className={cn("mt-2 block text-2xl font-black", c.cls)}>
                {c.value}
              </BdiValue>
            </div>
          ))}
        </div>

        {/* Carrier Receivables Breakdown */}
        {carrierSummaries.length > 0 && (
          <AdminSectionCard
            eyebrow={isAr ? "كشف حساب الشركات" : "Carrier breakdown"}
            title={isAr ? "مستحقات شركات التأمين حسب الشركة" : "Receivables by insurance carrier"}
            accent="sky"
          >
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[38rem] text-sm">
                <thead className="bg-slate-50 text-[11px] font-black uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2.5 text-start">{isAr ? "شركة التأمين" : "Carrier"}</th>
                    <th className="px-3.5 py-2.5 text-center">{isAr ? "عدد المطالبات" : "Claims"}</th>
                    <th className="px-3.5 py-2.5 text-end">{isAr ? "إجمالي المطالب" : "Claimed"}</th>
                    <th className="px-3.5 py-2.5 text-end">{isAr ? "المعتمد" : "Approved"}</th>
                    <th className="px-3.5 py-2.5 text-end">{isAr ? "المحصَّل" : "Collected"}</th>
                    <th className="px-3.5 py-2.5 text-end">{isAr ? "المتبقي تحت التحصيل" : "Outstanding"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {carrierSummaries.map((row) => (
                    <tr
                      key={row.carrier}
                      onClick={() =>
                        setCarrierFilter((prev) => (prev === row.carrier ? "all" : row.carrier))
                      }
                      className={cn(
                        "cursor-pointer transition hover:bg-sky-50/50",
                        carrierFilter === row.carrier && "bg-sky-50",
                      )}
                    >
                      <td className="px-3.5 py-2.5 font-bold text-slate-800">
                        <span className="inline-flex items-center gap-1.5">
                          <BuildingOffice2Icon className="h-4 w-4 text-sky-600" />
                          {row.carrier}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-center font-mono text-xs font-bold text-slate-600">
                        <BdiValue mono>{row.count}</BdiValue>
                      </td>
                      <td className="px-3.5 py-2.5 text-end font-semibold text-slate-700">
                        <BdiValue mono>{fmtMoney(row.claimed, lang)}</BdiValue>
                      </td>
                      <td className="px-3.5 py-2.5 text-end font-semibold text-violet-700">
                        <BdiValue mono>{fmtMoney(row.approved, lang)}</BdiValue>
                      </td>
                      <td className="px-3.5 py-2.5 text-end font-semibold text-emerald-700">
                        <BdiValue mono>{fmtMoney(row.paid, lang)}</BdiValue>
                      </td>
                      <td className="px-3.5 py-2.5 text-end font-black text-amber-700">
                        <BdiValue mono>{fmtMoney(row.outstanding, lang)}</BdiValue>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </AdminSectionCard>
        )}

        <AdminSectionCard
          eyebrow={isAr ? "مطالبة جديدة" : "New claim"}
          title={isAr ? "تسجيل مطالبة تأمين" : "Record an insurance claim"}
          accent="violet"
        >
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-slate-400">
              {isAr ? "اختيار سريع للشركة:" : "Quick carrier select:"}
            </span>
            {COMMON_CARRIERS.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setCarrier(name)}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-[11px] font-bold transition",
                  carrier === name
                    ? "border-violet-600 bg-violet-600 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100",
                )}
              >
                {name}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <AdminFormField
              label={isAr ? "شركة التأمين" : "Carrier"}
              value={carrier}
              onChange={setCarrier}
              required
            />
            <AdminFormField
              label={isAr ? "المبلغ المطالب به" : "Claimed amount (EGP)"}
              value={claimedAmount}
              onChange={setClaimedAmount}
              type="number"
              required
            />
            <AdminFormField
              label={isAr ? "رقم المطالبة / البوليصة" : "Claim / policy reference"}
              value={claimRef}
              onChange={setClaimRef}
            />
            <AdminFormField
              label={isAr ? "ملاحظة (اسم المريض / نسبة التحمل)" : "Note (patient / co-pay %)"}
              value={claimNote}
              onChange={setClaimNote}
            />
          </div>
          <button
            type="button"
            onClick={submitClaim}
            disabled={busy}
            className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-violet-700 px-4 text-sm font-bold text-white transition hover:bg-violet-800 disabled:opacity-50"
          >
            <PlusIcon className="h-4 w-4" />
            {isAr ? "تسجيل المطالبة" : "Record claim"}
          </button>
        </AdminSectionCard>

        <AdminSectionCard
          eyebrow={isAr ? "سجل المطالبات والتسويات" : "Claim ledger & settlements"}
          title={isAr ? "المطالبات" : "Claims"}
          accent="teal"
        >
          {/* Filter & Search Bar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: "all", ar: "الكل", en: "All" },
                { key: "submitted", ar: "مُرسلة", en: "Submitted" },
                { key: "approved", ar: "معتمدة", en: "Approved" },
                { key: "partially_paid", ar: "مسددة جزئياً", en: "Partially Paid" },
                { key: "paid", ar: "مسددة بالكامل", en: "Paid" },
                { key: "rejected", ar: "مرفوضة", en: "Rejected" },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-xs font-bold transition",
                    statusFilter === tab.key
                      ? "border-teal-700 bg-teal-700 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {isAr ? tab.ar : tab.en}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {carrierFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setCarrierFilter("all")}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-800"
                >
                  {carrierFilter} ✕
                </button>
              )}
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isAr ? "بحث برقم المطالبة أو الشركة..." : "Search carrier or ref..."}
                className="h-9 w-56 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 outline-none focus:border-teal-500"
              />
            </div>
          </div>

          {loading ? (
            <p className="text-sm text-slate-400">{isAr ? "جارٍ التحميل…" : "Loading…"}</p>
          ) : filteredClaims.length === 0 ? (
            <AdminEmptyState
              title={isAr ? "لا توجد مطالبات مطابقة" : "No matching claims"}
              description={
                isAr
                  ? "المطالبات المسجّلة تظهر هنا مع مراحل الاعتماد والسداد."
                  : "Recorded claims appear here with their approval and settlement steps."
              }
            />
          ) : (
            <div className="space-y-3">
              {filteredClaims.map((c) => {
                const effectiveApproved = c.approved_amount ?? c.claimed_amount;
                const outstanding = Math.max(0, effectiveApproved - c.paid_amount);
                return (
                  <div key={c.id} className="rounded-xl border border-slate-200 p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black text-slate-900">
                          {c.carrier}
                          {c.claim_ref ? (
                            <span className="ms-2 font-mono text-xs font-bold text-teal-700">
                              #{c.claim_ref}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {isAr ? "مطالب به" : "Claimed"} {fmtMoney(c.claimed_amount, lang)}
                          {c.approved_amount !== null
                            ? ` · ${isAr ? "معتمد" : "Approved"} ${fmtMoney(c.approved_amount, lang)}`
                            : ""}
                          {` · ${isAr ? "مدفوع" : "Paid"} ${fmtMoney(c.paid_amount, lang)}`}
                          {c.note ? ` · ${c.note}` : ""}
                        </p>
                        {c.rejection_reason && (
                          <p className="mt-1 text-[11px] font-semibold text-rose-600">
                            {isAr ? "سبب الرفض" : "Rejected"}: {c.rejection_reason}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "rounded-md px-2 py-0.5 text-[10px] font-black uppercase tracking-wide",
                            STATUS_TONE[c.status] ?? STATUS_TONE.draft,
                          )}
                        >
                          {c.status}
                        </span>
                        {outstanding > 0 && c.status !== "rejected" && c.status !== "void" && (
                          <span className="text-[11px] font-bold text-amber-700">
                            {isAr ? "متبقٍ" : "outstanding"} {fmtMoney(outstanding, lang)}
                          </span>
                        )}
                      </div>
                    </div>

                    {(c.status === "submitted" ||
                      c.status === "approved" ||
                      c.status === "partially_paid") && (
                      <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
                        {/* Quick Full Approval */}
                        {c.status === "submitted" && (
                          <button
                            type="button"
                            onClick={() =>
                              void decide(c, "approved", { approved: c.claimed_amount })
                            }
                            disabled={busy}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 px-3 text-xs font-bold text-violet-800 transition hover:bg-violet-100 disabled:opacity-50"
                          >
                            <ShieldCheckIcon className="h-4 w-4" />
                            {isAr
                              ? `اعتماد كامل (${fmtMoney(c.claimed_amount, lang)})`
                              : `Approve Full (${fmtMoney(c.claimed_amount, lang)})`}
                          </button>
                        )}

                        <label className="grid gap-1">
                          <span className="text-[11px] font-semibold text-slate-600">
                            {isAr ? "المبلغ المعتمد" : "Approved amount"}
                          </span>
                          <input
                            type="number"
                            value={approved[c.id] ?? ""}
                            onChange={(e) =>
                              setApproved((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                            placeholder={String(c.claimed_amount)}
                            className="h-9 w-28 rounded-lg border border-slate-200 px-2.5 text-sm outline-none focus:border-teal-400"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            void decide(c, "approved", {
                              approved: Number(approved[c.id] || c.claimed_amount),
                            })
                          }
                          disabled={busy}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-violet-700 px-3 text-xs font-bold text-white transition hover:bg-violet-800 disabled:opacity-50"
                        >
                          <ShieldCheckIcon className="h-4 w-4" />
                          {isAr ? "اعتماد" : "Approve"}
                        </button>

                        {/* Quick Full Settlement */}
                        {outstanding > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              void decide(c, "paid", {
                                approved: effectiveApproved,
                                paid: effectiveApproved,
                              })
                            }
                            disabled={busy}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50"
                          >
                            <BanknotesIcon className="h-4 w-4" />
                            {isAr
                              ? `تسديد كامل (${fmtMoney(effectiveApproved, lang)})`
                              : `Settle Full (${fmtMoney(effectiveApproved, lang)})`}
                          </button>
                        )}

                        <label className="grid gap-1">
                          <span className="text-[11px] font-semibold text-slate-600">
                            {isAr ? "تسديد جزئي" : "Partial payment"}
                          </span>
                          <input
                            type="number"
                            value={paid[c.id] ?? ""}
                            onChange={(e) =>
                              setPaid((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                            className="h-9 w-28 rounded-lg border border-slate-200 px-2.5 text-sm outline-none focus:border-teal-400"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            void decide(c, "partially_paid", { paid: Number(paid[c.id] ?? 0) })
                          }
                          disabled={busy}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50"
                        >
                          <CheckCircleIcon className="h-4 w-4" />
                          {isAr ? "دفعة جزئية" : "Partial pay"}
                        </button>

                        <label className="grid gap-1">
                          <span className="text-[11px] font-semibold text-slate-600">
                            {isAr ? "سبب الرفض" : "Rejection reason"}
                          </span>
                          <input
                            value={rejectReason[c.id] ?? ""}
                            onChange={(e) =>
                              setRejectReason((prev) => ({ ...prev, [c.id]: e.target.value }))
                            }
                            className="h-9 w-40 rounded-lg border border-slate-200 px-2.5 text-sm outline-none focus:border-rose-400"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            void decide(c, "rejected", { reason: rejectReason[c.id] ?? "" })
                          }
                          disabled={busy}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 text-xs font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50"
                        >
                          <XCircleIcon className="h-4 w-4" />
                          {isAr ? "رفض" : "Reject"}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </AdminSectionCard>
      </div>
    </AdminPageShell>
  );
}
