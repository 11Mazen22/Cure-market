import { useRef, useState } from "react";
import { XCircle } from "lucide-react";
import { getSupabaseClient } from "../../lib/supabaseClient";

const labels: Record<string, [string, string]> = {
  CHANGED_MIND: ["تغيّرت رغبتي", "Changed my mind"],
  ORDERED_BY_MISTAKE: ["طلبت بالخطأ", "Ordered by mistake"],
  WRONG_ADDRESS: ["عنوان غير صحيح", "Wrong address"],
  DUPLICATE_ORDER: ["طلب مكرر", "Duplicate order"],
  PAYMENT_PROBLEM: ["مشكلة في الدفع", "Payment problem"],
  DELIVERY_DELAY: ["تأخر التوصيل", "Delivery delay"],
  FOUND_ELSEWHERE: ["وجدته في مكان آخر", "Found elsewhere"],
  OTHER: ["سبب آخر", "Other reason"],
};

interface CancelAction {
  allowed: boolean;
  reason: string | null;
  reasons: string[];
}

export function CustomerCancelAction({ orderId, lang, onCancelled }: {
  orderId: string;
  lang: "ar" | "en";
  onCancelled: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [action, setAction] = useState<CancelAction | null>(null);
  const [selected, setSelected] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const key = useRef(`cancel-web-${orderId}-${crypto.randomUUID()}`);

  async function show() {
    setOpen(true);
    setLoading(true);
    setError("");
    try {
      const { data, error: rpcError } = await getSupabaseClient().rpc("get_order_actions", { p_order_id: orderId });
      if (rpcError) throw rpcError;
      setAction((data as { cancel: CancelAction }).cancel);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check cancellation availability.");
    } finally {
      setLoading(false);
    }
  }

  async function confirm() {
    if (!selected || submitting || !action?.allowed) return;
    setSubmitting(true);
    setError("");
    try {
      const { data, error: invokeError } = await getSupabaseClient().functions.invoke("cancel-order", {
        body: { orderId, reason: selected, note: selected === "OTHER" ? note.trim() : "", idempotencyKey: key.current },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(String(data.error));
      setOpen(false);
      onCancelled();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Cancellation failed. Please retry.");
    } finally {
      setSubmitting(false);
    }
  }

  return <>
    <button type="button" onClick={() => void show()} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 text-[12px] font-black text-rose-800 hover:bg-rose-100">
      <XCircle className="h-3.5 w-3.5" />{lang === "ar" ? "إلغاء الطلب" : "Cancel order"}
    </button>
    {open ? <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) setOpen(false); }}>
      <div role="dialog" aria-modal="true" aria-label={lang === "ar" ? "إلغاء الطلب" : "Cancel order"} dir={lang === "ar" ? "rtl" : "ltr"} className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[1.8rem] bg-white p-5 shadow-2xl sm:rounded-[1.8rem] sm:p-7">
        <div className="flex items-start justify-between gap-3"><div><h2 className="text-xl font-black text-slate-950">{lang === "ar" ? "إلغاء هذا الطلب" : "Cancel this order"}</h2><p className="mt-1 text-sm text-slate-600">{lang === "ar" ? "اختر السبب قبل تأكيد الإلغاء." : "Choose a reason before confirming."}</p></div><button type="button" onClick={() => setOpen(false)} disabled={submitting} aria-label={lang === "ar" ? "إغلاق" : "Close"} className="rounded-full p-2 text-slate-600 hover:bg-slate-100">×</button></div>
        {loading ? <p className="mt-6 text-sm text-slate-600">{lang === "ar" ? "جارٍ فحص إمكانية الإلغاء…" : "Checking cancellation eligibility…"}</p> : null}
        {action && !action.allowed ? <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{action.reason || (lang === "ar" ? "لا يمكن إلغاء هذا الطلب الآن." : "This order cannot be cancelled now.")}</div> : null}
        {action?.allowed ? <>
          <div className="mt-6 grid gap-2 sm:grid-cols-2">{action.reasons.map((reason) => <button type="button" key={reason} onClick={() => setSelected(reason)} aria-pressed={selected === reason} className={`rounded-xl border px-4 py-3 text-start text-sm font-bold ${selected === reason ? "border-teal-500 bg-teal-50 text-teal-900" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>{labels[reason]?.[lang === "ar" ? 0 : 1] ?? reason}</button>)}</div>
          {selected === "OTHER" ? <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={3} placeholder={lang === "ar" ? "تفاصيل إضافية (اختياري)" : "Additional details (optional)"} className="mt-4 w-full rounded-xl border border-slate-300 p-3 text-sm" /> : null}
          <div className="mt-6 flex flex-col gap-2 sm:flex-row"><button type="button" disabled={!selected || submitting} onClick={() => void confirm()} className="rounded-xl bg-rose-700 px-5 py-3 text-sm font-black text-white hover:bg-rose-800 disabled:opacity-50">{submitting ? (lang === "ar" ? "جارٍ الإلغاء…" : "Cancelling…") : (lang === "ar" ? "تأكيد الإلغاء" : "Confirm cancellation")}</button><button type="button" disabled={submitting} onClick={() => setOpen(false)} className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-700">{lang === "ar" ? "الاحتفاظ بالطلب" : "Keep order"}</button></div>
        </> : null}
        {error ? <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
      </div>
    </div> : null}
  </>;
}
