/**
 * InsuranceManager.tsx — insurance claims and receivables.
 *
 * The claim lifecycle is enforced in the database (record_insurance_claim /
 * update_insurance_claim): a rejection needs a reason, an approval cannot
 * exceed the claimed amount, a payment cannot exceed the approved amount, and
 * every transition is written to the admin audit log. The outstanding
 * receivable is what the financial engine reports — this screen only shows
 * and drives it.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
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
  type AdminRole,
} from "./adminShared";

function fmtMoney(value: number | null, lang: "ar" | "en"): string {
  if (value === null) return "—";
  return new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 2,
  }).format(value);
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

export default function InsuranceManager() {
  const { lang } = useLanguage();
  const { user } = useAuth();
  const isAr = lang === "ar";

  const [claims, setClaims] = useState<InsuranceClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    let outstanding = 0;
    let settled = 0;
    let claimed = 0;
    for (const c of claims) {
      claimed += c.claimed_amount;
      if (c.status === "paid") settled += c.paid_amount;
      else if (c.status === "submitted" || c.status === "approved" || c.status === "partially_paid") {
        outstanding += (c.approved_amount ?? c.claimed_amount) - c.paid_amount;
      }
    }
    return { outstanding, settled, claimed };
  }, [claims]);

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
    <AdminPageShell userRole={user?.role as AdminRole | undefined} allowedRoles={["admin", "manager"]} lang={lang}>
      <div className="space-y-5">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-teal-600">
            {isAr ? "التأمين" : "Insurance"}
          </p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">
            {isAr ? "المطالبات والمستحقات" : "Claims & receivables"}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            {isAr
              ? "المطالبة المُعتمدة والمُسدَّدة هي ما يظهر في المستحقات داخل غرفة المالية."
              : "Approved, unpaid claims are exactly what the finance cockpit reports as insurance receivables."}
          </p>
        </div>

        {error && <AdminErrorBanner message={error} />}

        <div className="grid gap-4 sm:grid-cols-3">
          {[
            { label: isAr ? "إجمالي المطالبات" : "Total claimed", value: fmtMoney(totals.claimed, lang), cls: "text-slate-900" },
            { label: isAr ? "مستحقات قائمة" : "Outstanding receivable", value: fmtMoney(totals.outstanding, lang), cls: "text-amber-600" },
            { label: isAr ? "تم سدادها" : "Settled", value: fmtMoney(totals.settled, lang), cls: "text-emerald-600" },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-400">{c.label}</p>
              <p className={cn("mt-2 text-2xl font-black", c.cls)}>{c.value}</p>
            </div>
          ))}
        </div>

        <AdminSectionCard
          eyebrow={isAr ? "مطالبة جديدة" : "New claim"}
          title={isAr ? "تسجيل مطالبة تأمين" : "Record an insurance claim"}
          accent="violet"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <AdminFormField label={isAr ? "شركة التأمين" : "Carrier"} value={carrier} onChange={setCarrier} required />
            <AdminFormField label={isAr ? "المبلغ المطالب به" : "Claimed amount (EGP)"} value={claimedAmount} onChange={setClaimedAmount} type="number" required />
            <AdminFormField label={isAr ? "رقم المطالبة" : "Claim reference"} value={claimRef} onChange={setClaimRef} />
            <AdminFormField label={isAr ? "ملاحظة" : "Note"} value={claimNote} onChange={setClaimNote} />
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
          eyebrow={isAr ? "سجل المطالبات" : "Claim ledger"}
          title={isAr ? "المطالبات" : "Claims"}
          accent="teal"
        >
          {loading ? (
            <p className="text-sm text-slate-400">{isAr ? "جارٍ التحميل…" : "Loading…"}</p>
          ) : claims.length === 0 ? (
            <AdminEmptyState
              title={isAr ? "لا توجد مطالبات" : "No claims yet"}
              description={
                isAr
                  ? "المطالبات المسجّلة تظهر هنا مع مراحل الاعتماد والسداد."
                  : "Recorded claims appear here with their approval and settlement steps."
              }
            />
          ) : (
            <div className="space-y-3">
              {claims.map((c) => {
                const outstanding = (c.approved_amount ?? c.claimed_amount) - c.paid_amount;
                return (
                  <div key={c.id} className="rounded-xl border border-slate-200 p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-black text-slate-900">{c.carrier}</p>
                        <p className="text-[11px] text-slate-500">
                          {isAr ? "مطالب به" : "claimed"} {fmtMoney(c.claimed_amount, lang)}
                          {c.approved_amount !== null ? ` · ${isAr ? "معتمد" : "approved"} ${fmtMoney(c.approved_amount, lang)}` : ""}
                          {` · ${isAr ? "مدفوع" : "paid"} ${fmtMoney(c.paid_amount, lang)}`}
                          {c.claim_ref ? ` · ${c.claim_ref}` : ""}
                        </p>
                        {c.rejection_reason && (
                          <p className="mt-1 text-[11px] font-semibold text-rose-600">
                            {isAr ? "سبب الرفض" : "Rejected"}: {c.rejection_reason}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={cn("rounded-md px-2 py-0.5 text-[10px] font-black uppercase tracking-wide", STATUS_TONE[c.status] ?? STATUS_TONE.draft)}>
                          {c.status}
                        </span>
                        {outstanding > 0 && c.status !== "rejected" && (
                          <span className="text-[11px] font-bold text-amber-700">
                            {isAr ? "متبقٍ" : "outstanding"} {fmtMoney(outstanding, lang)}
                          </span>
                        )}
                      </div>
                    </div>

                    {(c.status === "submitted" || c.status === "approved" || c.status === "partially_paid") && (
                      <div className="mt-3 flex flex-wrap items-end gap-2">
                        <label className="grid gap-1">
                          <span className="text-[11px] font-semibold text-slate-600">{isAr ? "المبلغ المعتمد" : "Approved amount"}</span>
                          <input
                            type="number"
                            value={approved[c.id] ?? ""}
                            onChange={(e) => setApproved((prev) => ({ ...prev, [c.id]: e.target.value }))}
                            className="h-9 w-32 rounded-lg border border-slate-200 px-2.5 text-sm outline-none focus:border-teal-400"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void decide(c, "approved", { approved: Number(approved[c.id] ?? 0) })}
                          disabled={busy}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-violet-700 px-3 text-xs font-bold text-white transition hover:bg-violet-800 disabled:opacity-50"
                        >
                          <ShieldCheckIcon className="h-4 w-4" />
                          {isAr ? "اعتماد" : "Approve"}
                        </button>

                        <label className="grid gap-1">
                          <span className="text-[11px] font-semibold text-slate-600">{isAr ? "المبلغ المسدَّد" : "Payment amount"}</span>
                          <input
                            type="number"
                            value={paid[c.id] ?? ""}
                            onChange={(e) => setPaid((prev) => ({ ...prev, [c.id]: e.target.value }))}
                            className="h-9 w-32 rounded-lg border border-slate-200 px-2.5 text-sm outline-none focus:border-teal-400"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void decide(c, "partially_paid", { paid: Number(paid[c.id] ?? 0) })}
                          disabled={busy}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:opacity-50"
                        >
                          <CheckCircleIcon className="h-4 w-4" />
                          {isAr ? "تسديد جزئي" : "Partial payment"}
                        </button>

                        <label className="grid gap-1">
                          <span className="text-[11px] font-semibold text-slate-600">{isAr ? "سبب الرفض" : "Rejection reason"}</span>
                          <input
                            value={rejectReason[c.id] ?? ""}
                            onChange={(e) => setRejectReason((prev) => ({ ...prev, [c.id]: e.target.value }))}
                            className="h-9 w-44 rounded-lg border border-slate-200 px-2.5 text-sm outline-none focus:border-rose-400"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => void decide(c, "rejected", { reason: rejectReason[c.id] ?? "" })}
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
