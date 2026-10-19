import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  FileText,
  ImageIcon,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { PageHero } from "../components/BrandPrimitives";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { getMerchantConfig } from "../../config/merchantConfig";
import { getSupabaseClient } from "../../lib/supabaseClient";
import {
  PRESCRIPTION_MAX_UPLOAD_BYTES,
  formatPrescriptionReference,
  validatePrescriptionUpload,
  type PrescriptionUploadRejectionCode,
} from "@pharmacy/domain-prescriptions";
import {
  deletePrescription,
  getPrescriptionImageSignedUrl,
  listMyPrescriptions,
  submitPrescriptionWithImage,
  PrescriptionUploadError,
  type CustomerPrescription,
  type PrescriptionUploadErrorCode,
} from "../../services/prescriptionsApi";

// ─── Copy (bilingual, inline — same pattern as other shopper pages) ─────────

function uploadErrorMessage(code: PrescriptionUploadErrorCode | PrescriptionUploadRejectionCode, isArabic: boolean): string {
  const map: Record<string, [string, string]> = {
    empty: ["الملف فارغ — اختر صورة وصفة صحيحة.", "The file is empty — choose a valid prescription image."],
    unsupported_type: ["الصيغ المدعومة: JPG أو PNG أو WebP أو HEIC.", "Supported formats: JPG, PNG, WebP, or HEIC."],
    too_large: ["حجم الصورة يتجاوز 10 ميجابايت.", "The image exceeds the 10 MB limit."],
    consent_required: ["يجب الموافقة على رفع الوصفة قبل الإرسال.", "Consent is required before submitting."],
    not_signed_in: ["يرجى تسجيل الدخول أولاً.", "Please sign in first."],
    upload_failed: ["تعذّر رفع الصورة — تحقق من الاتصال وأعد المحاولة.", "The image could not be uploaded — check your connection and retry."],
  };
  return map[code]?.[isArabic ? 0 : 1] ?? (isArabic ? "تعذّر إكمال الإرسال." : "The submission could not be completed.");
}

function reviewStatusCopy(status: CustomerPrescription["reviewStatus"], isArabic: boolean): { label: string; cls: string } {
  const map: Record<CustomerPrescription["reviewStatus"], [string, string, string]> = {
    pending_review: ["قيد مراجعة الصيدلي", "With the pharmacist", "border-amber-200 bg-amber-50 text-amber-800"],
    approved: ["معتمدة", "Approved", "border-emerald-200 bg-emerald-50 text-emerald-800"],
    rejected: ["غير مقبولة", "Not accepted", "border-rose-200 bg-rose-50 text-rose-800"],
  };
  const [ar, en, cls] = map[status] ?? map.pending_review;
  return { label: isArabic ? ar : en, cls };
}

const MAX_MB = Math.floor(PRESCRIPTION_MAX_UPLOAD_BYTES / (1024 * 1024));

export default function Prescriptions() {
  const { user } = useAuth();
  const { lang } = useLanguage();
  const isArabic = lang === "ar";
  const enabled = getMerchantConfig().features?.enablePrescriptions !== false;

  const [items, setItems] = useState<CustomerPrescription[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [dose, setDose] = useState("");
  const [doctor, setDoctor] = useState("");
  const [rxNumber, setRxNumber] = useState("");
  const [consent, setConsent] = useState(false);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [successReference, setSuccessReference] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [previewLoadingId, setPreviewLoadingId] = useState("");
  const [confirmingDeleteId, setConfirmingDeleteId] = useState("");
  const [deletingId, setDeletingId] = useState("");

  const refresh = useCallback(async () => {
    if (!user) { setItems([]); setLoading(false); return; }
    setLoading(true);
    setLoadError("");
    try {
      setItems(await listMyPrescriptions());
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Could not load your prescriptions.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    if (!user) return;
    const channel = getSupabaseClient().channel(`customer-prescriptions-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "prescriptions", filter: `user_id=eq.${user.id}` }, () => { void refresh(); })
      .subscribe();
    return () => { void getSupabaseClient().removeChannel(channel); };
  }, [user, refresh]);

  function resetForm() {
    setFile(null);
    setName("");
    setDose("");
    setDoctor("");
    setRxNumber("");
    setConsent(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || submitting) return;
    setFormError("");
    setSuccessReference("");

    if (!name.trim()) { setFormError(isArabic ? "أدخل اسم الدواء أو الوصفة." : "Enter the medicine or prescription name."); return; }
    if (!file) { setFormError(isArabic ? "أرفق صورة الوصفة أولاً." : "Attach a prescription image first."); return; }
    if (!consent) { setFormError(uploadErrorMessage("consent_required", isArabic)); return; }

    const validation = validatePrescriptionUpload({ mime: file.type, sizeBytes: file.size });
    if (!validation.ok) { setFormError(uploadErrorMessage(validation.code, isArabic)); return; }

    setSubmitting(true);
    try {
      const created = await submitPrescriptionWithImage({
        userId: user.id, consent, file, name, dose, doctor, rxNumber,
      });
      setSuccessReference(formatPrescriptionReference(created.id));
      resetForm();
      await refresh();
    } catch (cause) {
      setFormError(
        cause instanceof PrescriptionUploadError
          ? uploadErrorMessage(cause.code, isArabic)
          : cause instanceof Error ? cause.message : "Could not submit the prescription.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function togglePreview(prescription: CustomerPrescription) {
    if (!prescription.imagePath) return;
    if (previewUrls[prescription.id]) {
      setPreviewUrls((current) => { const next = { ...current }; delete next[prescription.id]; return next; });
      return;
    }
    setPreviewLoadingId(prescription.id);
    const url = await getPrescriptionImageSignedUrl(prescription.imagePath);
    setPreviewLoadingId("");
    if (url) setPreviewUrls((current) => ({ ...current, [prescription.id]: url }));
  }

  async function remove(prescription: CustomerPrescription) {
    if (!user) return;
    setDeletingId(prescription.id);
    try {
      await deletePrescription(prescription.id, user.id);
      setConfirmingDeleteId("");
      await refresh();
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Could not delete the prescription.");
    } finally {
      setDeletingId("");
    }
  }

  if (!enabled) {
    return <main className="min-h-screen bg-gradient-to-b from-teal-50/60 via-white to-slate-50" dir={isArabic ? "rtl" : "ltr"}>
      <PageHero lang={lang} crumbs={[{ label: isArabic ? "الرئيسية" : "Home", to: "/" }, { label: isArabic ? "الوصفات" : "Prescriptions" }]}
        eyebrow={<span className="badge-teal border-0 bg-white text-teal-700"><FileText className="h-4 w-4" />{isArabic ? "وصفاتي" : "My prescriptions"}</span>}
        title={isArabic ? "الوصفات الطبية" : "Prescriptions"}
        description={isArabic ? "هذه الخدمة غير مفعّلة في هذا المتجر." : "This service is not enabled for this store."} />
      <div className="page-section pb-12">
        <div className="rounded-[1.8rem] border border-slate-200 bg-white p-6 text-sm text-slate-700">
          {isArabic ? "رفع الوصفات غير متاح حالياً. يمكنك تصفح المنتجات أو التواصل مع الدعم." : "Prescription upload is currently unavailable. You can browse products or contact support."}
          <div className="mt-4"><Link to="/" className="inline-flex rounded-xl bg-teal-700 px-5 py-3 font-bold text-white">{isArabic ? "العودة للرئيسية" : "Back to home"}</Link></div>
        </div>
      </div>
    </main>;
  }

  return <main className="min-h-screen bg-gradient-to-b from-teal-50/60 via-white to-slate-50" dir={isArabic ? "rtl" : "ltr"}>
    <PageHero lang={lang} crumbs={[{ label: isArabic ? "الرئيسية" : "Home", to: "/" }, { label: isArabic ? "الوصفات" : "Prescriptions" }]}
      eyebrow={<span className="badge-teal border-0 bg-white text-teal-700"><FileText className="h-4 w-4" />{isArabic ? "وصفاتي" : "My prescriptions"}</span>}
      title={isArabic ? "الوصفات الطبية" : "Prescriptions"}
      description={isArabic ? "ارفع صورة الوصفة ليراجعها صيدلي معتمد، وتابع حالة المراجعة من هنا." : "Upload your prescription for a licensed pharmacist's review and follow its status here."} />
    <div className="page-section grid gap-6 pb-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.8fr)]">
      <section className="rounded-[1.8rem] border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="text-xl font-black text-slate-950">{isArabic ? "رفع وصفة جديدة" : "Upload a new prescription"}</h2>
        <p className="mt-2 text-sm leading-7 text-slate-600">
          {isArabic ? `الصيغ المدعومة: JPG، PNG، WebP، HEIC — حتى ${MAX_MB} ميجابايت. تبقى الصورة في مساحة خاصة لا يصل إليها إلا الصيدلي المخوّل.` : `Supported formats: JPG, PNG, WebP, HEIC — up to ${MAX_MB} MB. The image is stored privately and only the authorized pharmacist can access it.`}
        </p>

        {!user ? <Link to="/login" className="mt-6 inline-flex rounded-xl bg-teal-700 px-5 py-3 font-bold text-white">{isArabic ? "تسجيل الدخول للرفع" : "Sign in to upload"}</Link> : null}
        {formError ? <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{formError}</div> : null}
        {successReference ? <div role="status" className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="h-5 w-5" />{isArabic ? "تم إرسال الوصفة إلى الصيدلية" : "Your prescription reached the pharmacy"}</p>
          <p className="mt-1">{isArabic ? "رقم مرجع الإرسال:" : "Submission reference:"} <span className="font-black" dir="ltr">{successReference}</span> — {isArabic ? "الحالة الآن: قيد مراجعة الصيدلي." : "status: with the pharmacist."}</p>
        </div> : null}

        {user ? <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-5">
          <label className="block text-sm font-bold text-slate-800">{isArabic ? "صورة الوصفة" : "Prescription image"}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif"
              onChange={(event) => {
                const next = event.target.files?.[0] ?? null;
                setFile(next);
                setFormError("");
                if (next) {
                  const validation = validatePrescriptionUpload({ mime: next.type, sizeBytes: next.size });
                  if (!validation.ok) setFormError(uploadErrorMessage(validation.code, isArabic));
                }
              }}
              className="mt-2 block w-full cursor-pointer rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-slate-700 file:me-3 file:rounded-lg file:border-0 file:bg-teal-700 file:px-4 file:py-2 file:font-bold file:text-white"
            />
            {file ? <span className="mt-2 block text-xs text-slate-500" dir="ltr">{file.name} · {(file.size / (1024 * 1024)).toFixed(2)} MB</span> : null}
          </label>

          <label className="block text-sm font-bold text-slate-800">{isArabic ? "اسم الدواء أو الوصفة" : "Medicine or prescription name"}
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900" />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-bold text-slate-800">{isArabic ? "الجرعة (اختياري)" : "Dose (optional)"}
              <input value={dose} onChange={(event) => setDose(event.target.value)} maxLength={80} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900" />
            </label>
            <label className="block text-sm font-bold text-slate-800">{isArabic ? "الطبيب (اختياري)" : "Doctor (optional)"}
              <input value={doctor} onChange={(event) => setDoctor(event.target.value)} maxLength={120} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900" />
            </label>
          </div>
          <label className="block text-sm font-bold text-slate-800">{isArabic ? "رقم الوصفة إن وُجد (اختياري)" : "Prescription number, if any (optional)"}
            <input value={rxNumber} onChange={(event) => setRxNumber(event.target.value)} maxLength={60} dir="ltr" className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900" />
          </label>

          <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5 h-4 w-4 accent-teal-700" />
            <span>{isArabic ? "أوافق على رفع الوصفة لمراجعتها من صيدلي معتمد، وأعلم أن هذه الخدمة لا تقدّم تشخيصاً طبياً ولا تغني عن استشارة الطبيب. تُستخدم الصورة لأغراض الصرف والمراجعة فقط." : "I consent to uploading this prescription for review by a licensed pharmacist. I understand this service does not provide a medical diagnosis and does not replace medical advice. The image is used only for review and dispensing."}</span>
          </label>

          <button type="submit" disabled={submitting} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3.5 font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50">
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {submitting ? (isArabic ? "جارٍ الرفع والإرسال…" : "Uploading and submitting…") : (isArabic ? "إرسال الوصفة للمراجعة" : "Submit prescription for review")}
          </button>
        </form> : null}
      </section>

      <aside className="space-y-5">
        <section className="rounded-[1.8rem] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-lg font-black text-slate-950">{isArabic ? "وصفاتي" : "Your prescriptions"}</h2>
          {loadError ? <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{loadError}</div> : null}
          {user && loading && items.length === 0 ? <div className="mt-4 animate-pulse rounded-xl bg-slate-100 p-8" /> : null}
          {user && !loading && items.length === 0 ? <p className="mt-4 text-sm leading-7 text-slate-600">{isArabic ? "لم ترفع أي وصفة بعد. ستظهر هنا مع حالة المراجعة ورقم الإرسال." : "You have not uploaded a prescription yet. It will appear here with its review status and reference."}</p> : null}
          {items.length > 0 ? <div className="mt-4 space-y-4">{items.map((prescription) => {
            const status = reviewStatusCopy(prescription.reviewStatus, isArabic);
            return <div key={prescription.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-slate-900" dir="auto">{prescription.name}</p>
                <span className={`rounded-full border px-3 py-1 text-xs font-bold ${status.cls}`}>{status.label}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {isArabic ? "مرجع الإرسال" : "Reference"}: <span className="font-bold" dir="ltr">{formatPrescriptionReference(prescription.id)}</span>
                {" · "}{new Date(prescription.addedAt).toLocaleDateString(isArabic ? "ar-EG" : "en-GB")}
              </p>
              {prescription.dose || prescription.doctor ? <p className="mt-2 text-sm text-slate-700" dir="auto">{[prescription.dose, prescription.doctor].filter(Boolean).join(" · ")}</p> : null}
              {prescription.rxNumber ? <p className="mt-1 text-xs text-slate-500">{isArabic ? "رقم الوصفة" : "Rx number"}: <span dir="ltr">{prescription.rxNumber}</span></p> : null}
              {prescription.reviewStatus === "rejected" && prescription.rejectionReason ? <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800">{isArabic ? "سبب عدم القبول: " : "Reason: "}{prescription.rejectionReason}</p> : null}
              {previewUrls[prescription.id] ? <img src={previewUrls[prescription.id]} alt={prescription.name} className="mt-3 max-h-64 w-full rounded-xl border border-slate-200 object-contain" /> : null}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {prescription.imagePath ? <button type="button" onClick={() => void togglePreview(prescription)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100">
                  {previewLoadingId === prescription.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageIcon className="h-3.5 w-3.5" />}
                  {previewUrls[prescription.id] ? (isArabic ? "إخفاء الصورة" : "Hide image") : (isArabic ? "عرض الصورة" : "View image")}
                </button> : null}
                {prescription.reviewStatus === "pending_review" ? (confirmingDeleteId === prescription.id
                  ? <>
                      <span className="text-xs font-bold text-rose-700">{isArabic ? "تأكيد الحذف؟" : "Delete this?"}</span>
                      <button type="button" disabled={deletingId === prescription.id} onClick={() => void remove(prescription)} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50">
                        {deletingId === prescription.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}{isArabic ? "نعم، احذف" : "Yes, delete"}
                      </button>
                      <button type="button" onClick={() => setConfirmingDeleteId("")} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700">{isArabic ? "إلغاء" : "Cancel"}</button>
                    </>
                  : <button type="button" onClick={() => setConfirmingDeleteId(prescription.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100">
                      <Trash2 className="h-3.5 w-3.5" />{isArabic ? "حذف الطلب" : "Delete"}
                    </button>) : null}
              </div>
            </div>;
          })}</div> : null}
        </section>

        <section className="rounded-[1.8rem] border border-teal-100 bg-teal-50/70 p-5 sm:p-6">
          <ShieldCheck className="h-6 w-6 text-teal-700" />
          <h2 className="mt-3 font-black text-slate-900">{isArabic ? "كيف تتم المراجعة؟" : "How review works"}</h2>
          <p className="mt-2 text-sm leading-7 text-slate-700">
            {isArabic ? "يراجع صيدلي معتمد كل وصفة ويقرر: الاعتماد أو طلب معلومات إضافية أو عدم القبول مع ذكر السبب. لا يتم صرف أي دواء قبل اعتماد الصيدلي، ولا يغني هذا الإجراء عن مراجعة الطبيب." : "A licensed pharmacist reviews every prescription and decides to approve it, request more information, or decline it with a stated reason. No medication is dispensed before that review, and this does not replace medical advice."}
          </p>
        </section>
      </aside>
    </div>
  </main>;
}
