import { logger } from "../../lib/logger";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  Home,
  LayoutGrid,
  Loader2,
  Pill,
  Phone,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  User,
  MessageSquare,
} from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useCatalog } from "../../contexts/CatalogContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { normalizeEgyptianPhone } from "../config";
import { getMerchantBrandName } from "../../config/merchantConfig";
import {
  fetchMySpecialOrderRequests,
  submitSpecialOrder,
  type SpecialOrderRequest,
  type SpecialOrderStatus,
} from "../../services/specialOrdersApi";
import { ActionBand, BrandActionGroup, PageHero } from "../components/BrandPrimitives";
import { cn } from "../components/UI";
import { useIsShopperShell } from "../components/ui/use-mobile";
import {
  ShopperActionCluster,
  ShopperPage,
  ShopperSectionHeader,
  ShopperStatusBanner,
  ShopperSurface,
} from "../components/ShopperPrimitives";

// Optional Web3Forms access key from environment (secondary email notification when configured)
const WEB3FORMS_ACCESS_KEY = (import.meta.env.VITE_WEB3FORMS_ACCESS_KEY ?? "").trim();

type FormData = {
  patientName: string;
  phone: string;
  medicationName: string;
  strengthForm: string;
  quantity: string;
  notes: string;
};

type FormErrors = Partial<Record<keyof FormData, string>>;

const STATUS_BADGE_CFG: Record<
  SpecialOrderStatus,
  { ar: string; en: string; cls: string }
> = {
  submitted: {
    ar: "قيد المراجعة",
    en: "Submitted",
    cls: "border-amber-200 bg-amber-50 text-amber-800",
  },
  reviewing: {
    ar: "جارٍ البحث والتوفير",
    en: "Sourcing in Progress",
    cls: "border-sky-200 bg-sky-50 text-sky-800",
  },
  fulfilled: {
    ar: "تم التوفير",
    en: "Fulfilled",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  cancelled: {
    ar: "ملغى",
    en: "Cancelled",
    cls: "border-rose-200 bg-rose-50 text-rose-800",
  },
};

export default function SpecialOrders() {
  const isShopperShell = useIsShopperShell();
  const { lang, t } = useLanguage();
  const { user } = useAuth();
  const { products } = useCatalog();
  const isAr = lang === "ar";

  const [form, setForm] = useState<FormData>({
    patientName: "",
    phone: "",
    medicationName: "",
    strengthForm: "",
    quantity: "",
    notes: "",
  });

  const [errors, setErrors] = useState<FormErrors>({});
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  // Customer's own medicine requests history
  const [myRequests, setMyRequests] = useState<SpecialOrderRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);

  const loadMyRequests = useCallback(async () => {
    if (!user?.id) {
      setMyRequests([]);
      return;
    }
    setLoadingRequests(true);
    try {
      const rows = await fetchMySpecialOrderRequests(user.id);
      setMyRequests(rows);
    } catch (err) {
      logger.warn("Could not load customer special order requests:", err);
    } finally {
      setLoadingRequests(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadMyRequests();
  }, [loadMyRequests]);

  // Instant catalog stock match while typing medicationName
  const liveCatalogMatches = useMemo(() => {
    const needle = form.medicationName.trim().toLowerCase();
    if (needle.length < 2) return [];
    return products
      .filter((p) => {
        if ((p.stock ?? 0) <= 0 || !p.inStock) return false;
        const nameAr = (p.name ?? "").toLowerCase();
        const nameEn = (p.nameEn ?? "").toLowerCase();
        return nameAr.includes(needle) || nameEn.includes(needle);
      })
      .slice(0, 3);
  }, [form.medicationName, products]);

  // Match helper for historical requests
  const findInStockMatch = useCallback(
    (productName: string) => {
      const needle = productName.trim().toLowerCase();
      if (needle.length < 2) return null;
      return (
        products.find((p) => {
          if ((p.stock ?? 0) <= 0 || !p.inStock) return false;
          const nameAr = (p.name ?? "").toLowerCase();
          const nameEn = (p.nameEn ?? "").toLowerCase();
          return (
            nameAr.includes(needle) ||
            nameEn.includes(needle) ||
            needle.includes(nameAr) ||
            (nameEn.length >= 3 && needle.includes(nameEn))
          );
        }) ?? null
      );
    },
    [products],
  );

  const followUpActions = [
    {
      to: "/products",
      label: t("browse_products"),
      icon: ShoppingBag,
      variant: "primary" as const,
    },
    {
      to: "/categories",
      label: t("browse_categories_short"),
      icon: LayoutGrid,
      variant: "secondary" as const,
    },
    {
      to: "/orders",
      label: t("back_to_orders"),
      icon: ClipboardList,
      variant: "secondary" as const,
    },
    {
      to: "/",
      label: t("browse_home"),
      icon: Home,
      variant: "ghost" as const,
    },
  ];

  // Prefill phone and name from authenticated user
  useEffect(() => {
    if (user) {
      setForm((prev) => ({
        ...prev,
        patientName: prev.patientName || user.fullName?.trim() || "",
        phone: prev.phone || normalizeEgyptianPhone(user.phone || ""),
      }));
    }
  }, [user]);

  const validateForm = (): FormErrors => {
    const errs: FormErrors = {};

    if (!form.patientName.trim()) {
      errs.patientName = isAr ? "الاسم مطلوب" : "Patient name is required";
    }

    if (!/^01[0125]\d{8}$/.test(normalizeEgyptianPhone(form.phone))) {
      errs.phone = isAr
        ? "رقم هاتف مصري صحيح مطلوب (يبدأ بـ 01)"
        : "Valid Egyptian mobile number required (starts with 01)";
    }

    if (!form.medicationName.trim() || form.medicationName.trim().length < 2) {
      errs.medicationName = isAr
        ? "يرجى إدخال اسم الدواء بشكل واضح"
        : "Please enter a clear medication name";
    }

    if (form.quantity && !/^\d+$/.test(form.quantity)) {
      errs.quantity = isAr ? "الكمية يجب أن تكون رقماً صحيحاً" : "Quantity must be a whole number";
    }

    return errs;
  };

  const canSubmit = Boolean(user?.id || WEB3FORMS_ACCESS_KEY);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateForm();
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    if (!canSubmit) {
      setStatus("error");
      setErrorMessage(
        isAr
          ? "يرجى تسجيل الدخول لإرسال طلب توفير الدواء وحفظه في دفتر النواقص بالصيدلية."
          : "Please sign in to submit your medication request and save it to the pharmacy shortage notebook.",
      );
      setTimeout(() => setStatus("idle"), 6000);
      return;
    }

    setStatus("loading");
    setErrorMessage("");

    try {
      const normalizedPhone = normalizeEgyptianPhone(form.phone);
      const combinedNotes = [
        form.strengthForm.trim()
          ? `${isAr ? "التركيز/الشكل" : "Strength/Form"}: ${form.strengthForm.trim()}`
          : "",
        form.notes.trim(),
      ]
        .filter(Boolean)
        .join(" | ");

      let persistedToDb = false;

      if (user?.id) {
        const created = await submitSpecialOrder({
          userId: user.id,
          productName: form.medicationName.trim(),
          notes: combinedNotes,
          quantity: form.quantity.trim() ? Number(form.quantity.trim()) : null,
          requesterName: form.patientName.trim(),
          requesterPhone: normalizedPhone,
          requesterEmail: user.email?.trim() || "",
        });
        persistedToDb = true;
        setMyRequests((prev) => [created, ...prev]);
      }

      if (WEB3FORMS_ACCESS_KEY) {
        try {
          const formData = new FormData();
          formData.append("access_key", WEB3FORMS_ACCESS_KEY);
          formData.append("subject", `طلب توفير دواء: ${form.medicationName}`);
          formData.append("from_name", `${getMerchantBrandName("en")} Shortages`);
          formData.append("Patient Name", form.patientName);
          formData.append("Phone", normalizedPhone);
          formData.append("Medication Name", form.medicationName);
          if (form.strengthForm) formData.append("Strength / Form", form.strengthForm);
          if (form.quantity) formData.append("Quantity", form.quantity);
          if (form.notes) formData.append("Notes", form.notes);
          formData.append("_subject", `New Shortage Request: ${form.medicationName} from ${form.patientName}`);
          formData.append("_template", "box");

          const response = await fetch("https://api.web3forms.com/submit", {
            method: "POST",
            body: formData,
          });
          const data = await response.json();
          if (!data.success && !persistedToDb) {
            throw new Error(data.message || "Submission failed");
          }
        } catch (web3Error) {
          if (!persistedToDb) throw web3Error;
          logger.warn("Web3Forms secondary notification failed after DB save:", web3Error);
        }
      }

      setStatus("success");
      setForm({
        patientName: user?.fullName?.trim() || "",
        phone: user?.phone ? normalizeEgyptianPhone(user.phone) : "",
        medicationName: "",
        strengthForm: "",
        quantity: "",
        notes: "",
      });
      setErrors({});
      setTimeout(() => setStatus("idle"), 6000);
    } catch (error) {
      logger.error("Shortage request error:", error);
      setStatus("error");
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isAr
            ? "تعذر إرسال الطلب. حاول مرة أخرى."
            : "Could not send request. Please try again.",
      );
      setTimeout(() => setStatus("idle"), 6000);
    }
  };

  const handleChange = (field: keyof FormData, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const myRequestsSection = user?.id ? (
    <div className="mt-8 rounded-[2rem] border border-slate-200 bg-white p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)] md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.18em] text-teal-700">
            <Clock className="h-3.5 w-3.5" />
            {isAr ? "متابعة دفتر النواقص" : "Shortage Notebook Tracker"}
          </span>
          <h2 className="mt-1 text-lg font-black text-slate-900">
            {isAr ? "طلباتي الخاصة لتوفير الأدوية" : "My Medication Availability Requests"}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => void loadMyRequests()}
          disabled={loadingRequests}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loadingRequests && "animate-spin")} />
          {isAr ? "تحديث الحالة" : "Refresh"}
        </button>
      </div>

      {loadingRequests && myRequests.length === 0 ? (
        <div className="py-8 text-center text-sm font-semibold text-slate-400">
          {isAr ? "جارٍ تحميل طلباتك..." : "Loading your requests..."}
        </div>
      ) : myRequests.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-sm font-bold text-slate-600">
            {isAr
              ? "لا توجد طلبات توفير مسجلة باسمك حتى الآن."
              : "You have no medication shortage requests recorded yet."}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {isAr
              ? "أي دواء تطلبه عبر النموذج أعلاه يظهر هنا مع إشعار فوري عند توفره بالمخزون."
              : "Any medication you request above appears here with live stock availability matching."}
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {myRequests.map((req) => {
            const badge = STATUS_BADGE_CFG[req.status] ?? STATUS_BADGE_CFG.submitted;
            const stockMatch = findInStockMatch(req.productName);
            return (
              <div
                key={req.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/90 bg-slate-50/60 p-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-black text-slate-900">{req.productName}</p>
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
                        badge.cls,
                      )}
                    >
                      {isAr ? badge.ar : badge.en}
                    </span>
                    {req.quantity ? (
                      <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                        {isAr ? `الكمية: ${req.quantity}` : `Qty: ${req.quantity}`}
                      </span>
                    ) : null}
                  </div>
                  {req.notes ? (
                    <p className="text-xs font-medium text-slate-500">{req.notes}</p>
                  ) : null}
                  <p className="text-[11px] font-semibold text-slate-400">
                    {new Date(req.createdAt).toLocaleDateString(isAr ? "ar-EG" : "en-GB", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </p>
                </div>

                {stockMatch && req.status !== "cancelled" ? (
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-black text-emerald-800">
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                      {isAr ? "متوفر الآن بالمخزون!" : "In Stock Now!"}
                    </span>
                    <Link
                      to={`/products/${stockMatch.id}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-700 px-3.5 text-xs font-black text-white transition hover:bg-teal-800"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      {isAr ? "اطلبه الآن" : "Order Now"}
                    </Link>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  ) : null;

  const formContent = (
    <div className="relative overflow-hidden rounded-[2rem] border border-slate-200 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.08)] md:p-8">
      {/* Decorative gradient */}
      <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-teal-100/40 blur-3xl" />

      {status === "success" && (
        <div className="relative mb-6 rounded-2xl border border-emerald-200 bg-emerald-50/90 p-4 text-sm font-bold text-emerald-800">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-emerald-600" />
            <div>
              <p className="font-black">
                {isAr ? "تم استلام طلبك وحفظه في دفتر النواقص بنجاح!" : "Request received and saved to the Shortage Notebook!"}
              </p>
              <p className="mt-1 text-xs font-medium">
                {isAr
                  ? "سيتواصل معك فريق الصيدلية خلال 1 إلى 24 ساعة لتأكيد التوافر، ويمكنك متابعة حالة الطلب أدناه."
                  : "Our pharmacy team will contact you within 1–24 hours to confirm availability, and you can track its status below."}
              </p>
            </div>
          </div>
          <div className="mt-4">
            {isShopperShell ? (
              <ShopperActionCluster actions={followUpActions} />
            ) : (
              <BrandActionGroup actions={followUpActions} />
            )}
          </div>
        </div>
      )}

      {status === "error" && (
        <div className="relative mb-6 flex items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-800">
          <AlertTriangle className="h-5 w-5 flex-shrink-0" />
          {errorMessage}
        </div>
      )}

      {!canSubmit && status !== "error" && (
        <div className="relative mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800">
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 flex-shrink-0" />
            <span>
              {isAr
                ? "يرجى تسجيل الدخول لإرسال طلب توفير الدواء وحفظه مباشرة في دفتر نواقص الصيدلية."
                : "Please sign in to submit your medication request directly into the pharmacy shortage notebook."}
            </span>
          </div>
          <Link
            to="/login"
            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2 text-xs font-black text-white transition-colors hover:bg-teal-800"
          >
            {isAr ? "تسجيل الدخول" : "Sign In"}
          </Link>
        </div>
      )}

      <form onSubmit={handleSubmit} className="relative space-y-5">
        <div className="grid gap-4 md:grid-cols-2">
          {/* Patient Name */}
          <div>
            <label className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-700">
              <User className="h-3.5 w-3.5 text-teal-600" />
              {isAr ? "اسم المريض" : "Patient Name"}
            </label>
            <input
              value={form.patientName}
              onChange={(e) => handleChange("patientName", e.target.value)}
              placeholder={isAr ? "الاسم الكامل" : "Full name"}
              className={cn(
                "h-12 w-full rounded-2xl border bg-slate-50 px-4 text-sm font-semibold text-slate-700 outline-none transition-colors focus:bg-white focus:ring-2 focus:ring-teal-500/15",
                errors.patientName ? "border-rose-300" : "border-slate-200 focus:border-teal-400",
              )}
            />
            {errors.patientName && (
              <p className="mt-1.5 text-xs font-bold text-rose-500">{errors.patientName}</p>
            )}
          </div>

          {/* Phone */}
          <div>
            <label className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-700">
              <Phone className="h-3.5 w-3.5 text-teal-600" />
              {isAr ? "رقم الهاتف" : "Phone Number"}
            </label>
            <input
              value={form.phone}
              onChange={(e) => handleChange("phone", normalizeEgyptianPhone(e.target.value))}
              placeholder="010XXXXXXXX"
              dir="ltr"
              className={cn(
                "h-12 w-full rounded-2xl border bg-slate-50 px-4 text-sm font-semibold text-slate-700 outline-none transition-colors focus:bg-white focus:ring-2 focus:ring-teal-500/15",
                errors.phone ? "border-rose-300" : "border-slate-200 focus:border-teal-400",
              )}
            />
            {errors.phone && <p className="mt-1.5 text-xs font-bold text-rose-500">{errors.phone}</p>}
          </div>

          {/* Medication Name (full width on mobile) */}
          <div className="md:col-span-2">
            <label className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-700">
              <Pill className="h-3.5 w-3.5 text-teal-600" />
              {isAr ? "اسم الدواء المطلوب" : "Medication Name"} <span className="text-rose-500">*</span>
            </label>
            <input
              value={form.medicationName}
              onChange={(e) => handleChange("medicationName", e.target.value)}
              placeholder={isAr ? "مثال: باراسيتامول" : "e.g., Paracetamol"}
              className={cn(
                "h-12 w-full rounded-2xl border bg-slate-50 px-4 text-sm font-semibold text-slate-700 outline-none transition-colors focus:bg-white focus:ring-2 focus:ring-teal-500/15",
                errors.medicationName ? "border-rose-300" : "border-slate-200 focus:border-teal-400",
              )}
            />
            {errors.medicationName && (
              <p className="mt-1.5 text-xs font-bold text-rose-500">{errors.medicationName}</p>
            )}

            {/* Instant Catalog Match Suggestion */}
            {liveCatalogMatches.length > 0 && (
              <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-black text-emerald-800">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                  {isAr
                    ? "وجدنا أصنافاً مطابقة متوفرة حالياً في مخزون الصيدلية:"
                    : "Matching items currently in stock at the pharmacy:"}
                </p>
                <div className="mt-2 space-y-2">
                  {liveCatalogMatches.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-white px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-black text-slate-900">
                          {isAr ? item.name : item.nameEn || item.name}
                        </span>
                        <span className="ms-2 font-bold text-teal-700">
                          {item.price} {isAr ? "ج.م" : "EGP"}
                        </span>
                      </div>
                      <Link
                        to={`/products/${item.id}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-black text-white transition hover:bg-emerald-800"
                      >
                        <ShoppingBag className="h-3 w-3" />
                        {isAr ? "متوفر الآن — عرض المنتج" : "Available Now — View"}
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Strength / Form */}
          <div>
            <label className="mb-2 block text-sm font-black text-slate-700">
              {isAr ? "التركيز / الشكل" : "Strength / Form"}
              <span className="ml-1 text-xs font-medium text-slate-400">
                ({isAr ? "اختياري" : "optional"})
              </span>
            </label>
            <input
              value={form.strengthForm}
              onChange={(e) => handleChange("strengthForm", e.target.value)}
              placeholder={isAr ? "مثال: 500 مجم أقراص" : "e.g., 500mg tablets"}
              className="h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 text-sm font-semibold text-slate-700 outline-none transition-colors focus:border-teal-400 focus:bg-white focus:ring-2 focus:ring-teal-500/15"
            />
          </div>

          {/* Quantity */}
          <div>
            <label className="mb-2 block text-sm font-black text-slate-700">
              {isAr ? "الكمية المطلوبة" : "Quantity Needed"}
              <span className="ml-1 text-xs font-medium text-slate-400">
                ({isAr ? "اختياري" : "optional"})
              </span>
            </label>
            <input
              value={form.quantity}
              onChange={(e) => handleChange("quantity", e.target.value.replace(/\D/g, ""))}
              placeholder={isAr ? "مثال: 2" : "e.g., 2"}
              dir="ltr"
              className={cn(
                "h-12 w-full rounded-2xl border bg-slate-50 px-4 text-sm font-semibold text-slate-700 outline-none transition-colors focus:bg-white focus:ring-2 focus:ring-teal-500/15",
                errors.quantity ? "border-rose-300" : "border-slate-200 focus:border-teal-400",
              )}
            />
            {errors.quantity && <p className="mt-1.5 text-xs font-bold text-rose-500">{errors.quantity}</p>}
          </div>

          {/* Notes */}
          <div className="md:col-span-2">
            <label className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-700">
              <MessageSquare className="h-3.5 w-3.5 text-teal-600" />
              {isAr ? "ملاحظات أو بدائل مقترحة" : "Additional Notes / Alternatives"}
              <span className="ml-1 text-xs font-medium text-slate-400">
                ({isAr ? "اختياري" : "optional"})
              </span>
            </label>
            <textarea
              value={form.notes}
              onChange={(e) => handleChange("notes", e.target.value)}
              rows={3}
              placeholder={
                isAr
                  ? "أي تفاصيل إضافية أو بدائل تفضلها..."
                  : "Any extra details or preferred alternatives..."
              }
              className="w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700 outline-none transition-colors focus:border-teal-400 focus:bg-white focus:ring-2 focus:ring-teal-500/15"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={status === "loading" || !canSubmit}
          className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 px-6 text-sm font-black text-white transition-all hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
          style={{ height: "3.25rem" }}
        >
          {status === "loading" ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {isAr ? "جارٍ إرسال الطلب..." : "Submitting request..."}
            </>
          ) : (
            <>
              <Pill className="h-4 w-4" />
              {isAr ? "إرسال طلب التوفير" : "Submit Request"}
            </>
          )}
        </button>

        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-sm font-medium leading-6 text-amber-800">
          <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" />
          <p>
            {isAr
              ? "سيقوم فريق الصيدلية بمراجعة طلبك والتواصل معك لتأكيد التوافر خلال 1 إلى 24 ساعة."
              : "Our pharmacy team will review your request and contact you within 1–24 hours to confirm availability."}
          </p>
        </div>
      </form>
    </div>
  );

  if (isShopperShell) {
    return (
      <ShopperPage docked={false} className="pb-8 pt-4">
        <ShopperSurface className="p-5">
          <ShopperSectionHeader
            eyebrow={t("special_orders_nav")}
            title={isAr ? "طلب توفير دواء" : "Request a Medication"}
            description={
              isAr
                ? "إذا لم تجد الصنف المطلوب، اترك لنا التفاصيل وسنساعدك في المتابعة والبحث والتواصل."
                : "If you cannot find the item you need, leave the details here and we will follow up with search, sourcing, and contact."
            }
          />
          {status !== "success" ? (
            <div className="mt-4">
              <ShopperStatusBanner
                tone="info"
                title={isAr ? "ارجع بسرعة للتسوق" : "Jump Back Into Shopping"}
                description={
                  isAr
                    ? "يمكنك أيضاً العودة إلى المنتجات أو الأقسام إذا أردت متابعة التسوق الآن."
                    : "You can also head back to products or categories if you want to continue shopping now."
                }
                actions={<ShopperActionCluster actions={followUpActions} />}
              />
            </div>
          ) : null}
          <div className="mt-5">{formContent}</div>
          {myRequestsSection}
        </ShopperSurface>
      </ShopperPage>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5FDFC]">
      <PageHero
        lang={lang}
        crumbs={[{ label: t("home"), to: "/" }, { label: t("special_orders_nav") }]}
        eyebrow={
          <span className="badge-teal border-0 bg-teal-500/10 text-teal-700">
            <ClipboardList className="h-4 w-4" />
            {t("special_orders_nav")}
          </span>
        }
        title={isAr ? "مش لاقي دواك؟ هنوفرهولك" : "Can't find your medication? We'll source it for you."}
        description={
          isAr
            ? "املأ النموذج أدناه وسيبحث فريق الصيدلة لدينا عن الدواء ويتواصل معك خلال ٢٤ ساعة لتأكيد التوافر."
            : "Fill out the form below and our pharmacy team will search for your medication and contact you within 24 hours to confirm availability."
        }
      />

      <div className="page-section pb-16">
        <div className="mx-auto max-w-3xl">
          {formContent}
          {myRequestsSection}
        </div>
        <div className="mx-auto mt-8 max-w-5xl">
          <ActionBand
            eyebrow={
              <span className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-[11px] font-black uppercase tracking-[0.14em] text-teal-700">
                <ClipboardList className="h-3.5 w-3.5" />
                {t("special_orders_nav")}
              </span>
            }
            title={isAr ? "تسوّق الآن أو راجع طلباتك" : "Browse Now Or Return To Your Orders"}
            description={
              isAr
                ? "إذا كنت ما زلت تبحث عن صنف بديل أو تريد متابعة طلباتك الحالية، استخدم الروابط السريعة التالية."
                : "If you still want an alternative item or you want to check your current orders, use the quick actions below."
            }
            action={<BrandActionGroup actions={followUpActions.slice(0, 2)} />}
            secondaryAction={<BrandActionGroup actions={followUpActions.slice(2)} />}
          />
        </div>
      </div>
    </div>
  );
}
