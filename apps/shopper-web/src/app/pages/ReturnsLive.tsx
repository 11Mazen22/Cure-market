import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, CheckCircle2, RefreshCcw, ShieldCheck } from "lucide-react";
import { PageHero } from "../components/BrandPrimitives";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { getSupabaseClient } from "../../lib/supabaseClient";
import {
  getReturnEligibility, listMyReturns, listReturnableOrders, submitReturnRequest,
  type ReturnEligibility, type ReturnRecord, type ReturnableOrder,
} from "../../services/returnsApi";

const reasons = [
  { code: "DAMAGED", ar: "منتج تالف أو عبوة متضررة", en: "Damaged product or package" },
  { code: "WRONG_ITEM", ar: "وصل منتج غير المطلوب", en: "Wrong item received" },
  { code: "EXPIRY", ar: "مشكلة في تاريخ الصلاحية", en: "Expiry concern" },
  { code: "QUALITY", ar: "مشكلة في جودة المنتج", en: "Product quality concern" },
  { code: "OTHER", ar: "سبب آخر", en: "Other reason" },
];

const returnStates: Record<string, [string, string]> = {
  REQUESTED: ["تم إرسال الطلب", "Requested"], UNDER_REVIEW: ["قيد المراجعة", "Under review"],
  APPROVED: ["تمت الموافقة", "Approved"], REJECTED: ["مرفوض", "Rejected"],
  AWAITING_PICKUP: ["بانتظار الاستلام", "Awaiting pickup"], DRIVER_ASSIGNED: ["تم تعيين السائق", "Driver assigned"],
  PICKUP_IN_PROGRESS: ["جارٍ الاستلام", "Pickup in progress"], PICKUP_FAILED: ["تعذّر الاستلام", "Pickup failed"],
  PICKED_UP: ["تم الاستلام", "Picked up"], RETURN_IN_TRANSIT: ["في طريق العودة", "In transit"],
  RECEIVED: ["وصل إلى الصيدلية", "Received"], INSPECTION: ["قيد الفحص", "Under inspection"],
  RETURN_REJECTED: ["رُفض بعد الفحص", "Rejected after inspection"],
  APPROVED_FOR_REFUND: ["تمت الموافقة على الاسترداد", "Approved for refund"],
  REFUND_PENDING: ["الاسترداد قيد المعالجة", "Refund pending"], COMPLETED: ["مكتمل", "Completed"],
};

function eligibilityText(reason: string | null, isArabic: boolean): string {
  const legacyReasons: Record<string, string> = {
    "Order must be delivered to be returned": "ORDER_NOT_DELIVERED",
    "Delivery timestamp is missing": "DELIVERY_TIME_MISSING",
    "Order not found": "ORDER_NOT_FOUND",
    "Fully returned or requested": "QUANTITY_ALREADY_REQUESTED",
    "Prescription items cannot be returned (requires support review)": "PRESCRIPTION_REVIEW_REQUIRED",
  };
  const key = reason?.startsWith("Return window") ? "RETURN_WINDOW_EXPIRED" : legacyReasons[reason ?? ""] ?? reason;
  const map: Record<string, [string, string]> = {
    ORDER_NOT_DELIVERED: ["يتاح الإرجاع بعد تسليم الطلب.", "Returns are available after delivery."],
    DELIVERY_TIME_MISSING: ["وقت التسليم غير مسجل؛ تواصل مع الدعم.", "Delivery time is missing; contact support."],
    RETURN_WINDOW_EXPIRED: ["انتهت مهلة الإرجاع البالغة 14 يوماً.", "The 14-day return window has expired."],
    NO_RETURNABLE_ITEMS: ["لا توجد أصناف متاحة للإرجاع في هذا الطلب.", "No items in this order can be returned."],
    QUANTITY_ALREADY_REQUESTED: ["تم طلب إرجاع الكمية المتاحة مسبقاً.", "The available quantity was already requested."],
    PRESCRIPTION_REVIEW_REQUIRED: ["يتطلب هذا المنتج مراجعة خاصة من الدعم.", "This item requires a separate support review."],
    ORDER_NOT_FOUND: ["الطلب غير متاح لهذا الحساب.", "This order is unavailable to this account."],
  };
  return map[key ?? ""]?.[isArabic ? 0 : 1] ?? (isArabic ? "لا يمكن تقديم طلب إرجاع الآن." : "A return cannot be requested now.");
}

export default function ReturnsLive() {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const isArabic = lang === "ar";
  const [searchParams] = useSearchParams();
  const [orders, setOrders] = useState<ReturnableOrder[]>([]);
  const [requests, setRequests] = useState<ReturnRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [eligibility, setEligibility] = useState<ReturnEligibility | null>(null);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [reason, setReason] = useState(reasons[0].code);
  const [details, setDetails] = useState("");
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [successId, setSuccessId] = useState("");
  const requestKey = useRef(crypto.randomUUID());

  const refresh = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const [nextOrders, nextRequests] = await Promise.all([listReturnableOrders(), listMyReturns()]);
      setOrders(nextOrders);
      setRequests(nextRequests);
      setSelectedOrderId((current) => {
        if (current && nextOrders.some((order) => order.id === current)) return current;
        const requested = searchParams.get("orderId");
        return nextOrders.find((order) => order.id === requested)?.id
          ?? nextOrders.find((order) => order.status === "delivered")?.id
          ?? nextOrders[0]?.id ?? "";
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load return information.");
    } finally {
      setLoading(false);
    }
  }, [user, searchParams]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!selectedOrderId) { setEligibility(null); return; }
    let active = true;
    setChecking(true);
    setEligibility(null);
    setQuantities({});
    setError("");
    void getReturnEligibility(selectedOrderId).then((result) => {
      if (active) setEligibility(result);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "Could not check return eligibility.");
    }).finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [selectedOrderId]);

  useEffect(() => {
    if (!user) return;
    const channel = getSupabaseClient().channel(`customer-returns-${user.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "orders", filter: `user_id=eq.${user.id}` }, () => { void refresh(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "return_requests", filter: `user_id=eq.${user.id}` }, () => { void refresh(); })
      .subscribe((status) => { if (status === "SUBSCRIBED") void refresh(); });
    return () => { void getSupabaseClient().removeChannel(channel); };
  }, [user, refresh]);

  const selectedOrder = orders.find((order) => order.id === selectedOrderId);
  const selectedItems = useMemo(() => Object.entries(quantities).filter(([, quantity]) => quantity > 0)
    .map(([id, quantity]) => ({ order_item_id: Number(id), quantity })), [quantities]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedOrder || !eligibility?.eligible || selectedItems.length === 0 || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const selectedReason = reasons.find((item) => item.code === reason)!;
      const reasonText = `${isArabic ? selectedReason.ar : selectedReason.en}${details.trim() ? `: ${details.trim()}` : ""}`;
      const id = await submitReturnRequest({ orderId: selectedOrder.id, reason: reasonText,
        items: selectedItems, idempotencyKey: requestKey.current });
      setSuccessId(id);
      requestKey.current = crypto.randomUUID();
      setQuantities({});
      setDetails("");
      await refresh();
      setEligibility(await getReturnEligibility(selectedOrder.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit the return request.");
    } finally {
      setSubmitting(false);
    }
  }

  return <main className="min-h-screen bg-gradient-to-b from-teal-50/60 via-white to-slate-50" dir={isArabic ? "rtl" : "ltr"}>
    <PageHero lang={lang} crumbs={[{ label: isArabic ? "الرئيسية" : "Home", to: "/" }, { label: isArabic ? "الإرجاع" : "Returns" }]}
      eyebrow={<span className="badge-teal border-0 bg-white text-teal-700"><RefreshCcw className="h-4 w-4" />{isArabic ? "متابعة الإرجاع" : "Return care"}</span>}
      title={isArabic ? "طلبات الإرجاع" : "Returns"}
      description={isArabic ? "قدّم طلباً للأصناف المؤهلة وتابع مراجعة الصيدلية له من هنا." : "Request a return for eligible items and follow the pharmacy's review here."} />
    <div className="page-section grid gap-6 pb-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.8fr)]">
      <section className="rounded-[1.8rem] border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="text-xl font-black text-slate-950">{isArabic ? "طلب إرجاع جديد" : "New return request"}</h2>
        <p className="mt-2 text-sm leading-7 text-slate-600">{isArabic ? "الأهلية والكمية المتاحة تأتيان من الطلب الفعلي، وليستا تقديراً محلياً." : "Eligibility and available quantities come from your actual order."}</p>
        {!user ? <Link to="/login" className="mt-6 inline-flex rounded-xl bg-teal-700 px-5 py-3 font-bold text-white">{isArabic ? "تسجيل الدخول" : "Sign in"}</Link> : null}
        {error ? <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div> : null}
        {successId ? <div role="status" className="mt-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-bold text-emerald-800"><CheckCircle2 className="h-5 w-5" />{isArabic ? "تم تسجيل الطلب لدى الصيدلية" : "Your request reached the pharmacy"}<span dir="ltr">#{successId.slice(0, 8)}</span></div> : null}
        {user && loading && orders.length === 0 ? <div className="mt-6 animate-pulse rounded-xl bg-slate-100 p-8" /> : null}
        {user && !loading && orders.length === 0 ? <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5 text-sm text-slate-700">{isArabic ? "لا توجد طلبات لهذا الحساب بعد. ستظهر هنا لتتمكن من فحص أهليتها للإرجاع." : "No orders are available for this account yet. They will appear here for an eligibility check."}</div> : null}
        {user && orders.length > 0 ? <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-6">
          <label className="block text-sm font-bold text-slate-800">{isArabic ? "الطلب" : "Order"}
            <select value={selectedOrderId} onChange={(event) => { setSelectedOrderId(event.target.value); setSuccessId(""); requestKey.current = crypto.randomUUID(); }} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900">
              {orders.map((order) => <option key={order.id} value={order.id}>#{order.id.slice(0, 8)} · {new Date(order.createdAt).toLocaleDateString(isArabic ? "ar-EG" : "en-GB")}</option>)}
            </select>
          </label>
          {checking ? <p className="text-sm text-slate-500">{isArabic ? "جارٍ فحص الأهلية…" : "Checking eligibility…"}</p> : null}
          {eligibility && !eligibility.eligible ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{eligibilityText(eligibility.reason, isArabic)}</div> : null}
          {eligibility?.eligible ? <>
            <div>
              <h3 className="text-sm font-black text-slate-900">{isArabic ? "اختر الأصناف والكمية" : "Choose items and quantities"}</h3>
              <div className="mt-3 space-y-3">{eligibility.items.map((item) => {
                const name = selectedOrder?.items.find((candidate) => candidate.id === item.order_item_id)?.name || item.product_id;
                return <div key={item.order_item_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-4">
                  <div className="min-w-0 flex-1"><p className="font-bold text-slate-900" dir="auto">{name}</p><p className="mt-1 text-xs text-slate-500">{item.eligible ? `${isArabic ? "المتاح" : "Available"}: ${item.available_quantity}` : eligibilityText(item.reason, isArabic)}</p></div>
                  {item.eligible && item.available_quantity > 0 ? <input type="number" inputMode="numeric" min={0} max={Math.floor(item.available_quantity)} step={1} aria-label={`${name} quantity`} value={quantities[item.order_item_id] ?? 0} onChange={(event) => {
                    const entered = Number(event.target.value);
                    const quantity = Number.isFinite(entered) ? Math.max(0, Math.min(Math.floor(item.available_quantity), Math.floor(entered))) : 0;
                    setQuantities((current) => ({ ...current, [item.order_item_id]: quantity }));
                  }} className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-2 text-center" /> : null}
                </div>;
              })}</div>
            </div>
            <label className="block text-sm font-bold text-slate-800">{isArabic ? "سبب الإرجاع" : "Reason"}<select value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3">{reasons.map((item) => <option key={item.code} value={item.code}>{isArabic ? item.ar : item.en}</option>)}</select></label>
            <label className="block text-sm font-bold text-slate-800">{isArabic ? "تفاصيل إضافية (اختياري)" : "Additional details (optional)"}<textarea value={details} onChange={(event) => setDetails(event.target.value)} maxLength={1000} rows={3} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3" /></label>
            <button type="submit" disabled={submitting || selectedItems.length === 0} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3.5 font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"><ArrowRight className="h-4 w-4" />{submitting ? isArabic ? "جارٍ الإرسال…" : "Submitting…" : isArabic ? "إرسال طلب الإرجاع" : "Submit return request"}</button>
          </> : null}
        </form> : null}
      </section>
      <aside className="space-y-5">
        <section className="rounded-[1.8rem] border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><h2 className="text-lg font-black text-slate-950">{isArabic ? "متابعة الطلبات" : "Your return requests"}</h2>
          {requests.length === 0 ? <p className="mt-4 text-sm leading-7 text-slate-600">{isArabic ? "لم تقدّم طلب إرجاع بعد." : "You have not submitted a return request yet."}</p> : <div className="mt-4 space-y-3">{requests.map((request) => <div key={request.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4"><div className="flex items-center justify-between gap-3"><span className="font-bold text-slate-900" dir="ltr">#{request.order_id.slice(0, 8)}</span><span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">{returnStates[request.status]?.[isArabic ? 0 : 1] ?? request.status}</span></div><p className="mt-2 text-xs text-slate-500">{new Date(request.created_at).toLocaleDateString(isArabic ? "ar-EG" : "en-GB")}</p><p className="mt-2 text-sm text-slate-700" dir="auto">{request.reason}</p></div>)}</div>}
        </section>
        <section className="rounded-[1.8rem] border border-teal-100 bg-teal-50/70 p-5 sm:p-6"><ShieldCheck className="h-6 w-6 text-teal-700" /><h2 className="mt-3 font-black text-slate-900">{isArabic ? "كيف تعمل المراجعة؟" : "How review works"}</h2><p className="mt-2 text-sm leading-7 text-slate-700">{isArabic ? "يُقدّم الطلب خلال 14 يوماً من التسليم، وتُراجع الصيدلية أهلية كل صنف وكميته قبل اتخاذ القرار. الأدوية التي تتطلب وصفة تحتاج إلى مراجعة منفصلة من الدعم." : "Requests can be made within 14 days of delivery. The pharmacy reviews each item's eligibility and quantity before deciding. Prescription items require a separate support review."}</p></section>
      </aside>
    </div>
  </main>;
}
