/**
 * PharmacySolutions.tsx — Pharmacy Solutions & Operating Capabilities (`/solutions`).
 *
 * Distinct business-capabilities overview page required by the Master Directive (§2.1, §9.2).
 * Presents only verified Cure Market platform capabilities without mixing into
 * consumer medication shopping flows or fabricating unverified metrics.
 */

import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Bot,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileCheck2,
  QrCode,
  ShieldCheck,
  Store,
  Truck,
} from "lucide-react";
import { useLanguage } from "../../contexts/LanguageContext";
import { getMerchantBrandName } from "../../config/merchantConfig";
import { PageHero } from "../components/BrandPrimitives";

export default function PharmacySolutions() {
  const { lang, t } = useLanguage();
  const isAr = lang === "ar";
  const brandName = getMerchantBrandName(lang);

  const pillars = [
    {
      icon: Store,
      title: isAr ? "المتجر الإلكتروني وتطبيق الهاتف" : "Omnichannel Storefront & Mobile App",
      description: isAr
        ? "تجربة طلب دواء سلسة للعملاء عبر الويب وتطبيق الهاتف، مع البحث الفوري بالاسم أو المادة الفعالة، حجز المخزون اللحظي، وتتبع المندوب."
        : "Customer-facing web and mobile ordering with fast Arabic/English catalog search, atomic stock reservation, and real-time delivery tracking.",
      badges: isAr
        ? ["حجز مخزني ذري", "تتبع الطلبات", "دعم اللغتين العربية والإنجليزية"]
        : ["Atomic Stock Reservation", "Live Order Tracking", "Bilingual RTL/LTR"],
    },
    {
      icon: FileCheck2,
      title: isAr ? "بوابة أمان الوصفات الطبية (Rx Gate)" : "Prescription Safety Gate (Rx Gate)",
      description: isAr
        ? "حماية إلزامية على مستوى الخادم وقاعدة البيانات تمنع صرف الأدوية المقيدة بدون وصفة طبية معتمدة من صيدلي مرخص."
        : "Server-enforced clinical safety gate ensuring prescription-required medications are linked to pharmacist-approved prescriptions.",
      badges: isAr
        ? ["تحقق إلزامي على الخادم", "روابط موقعة خاصة", "سجل مراجعة الصيدلي"]
        : ["Server-Authoritative Gate", "Private Signed Storage", "Pharmacist Audit Trail"],
    },
    {
      icon: QrCode,
      title: isAr ? "نقطة البيع والكاشير وطباعة الباركود (POS)" : "POS Counter, Cashier Shifts & Barcode Labels",
      description: isAr
        ? "شاشة كاشير سريعة للبيع المباشر بالباركود، دعم العبوة والشريط، معاينة تشغيلة FEFO، تعليق واستئناف الفواتير، وطباعة ملصقات الباركود."
        : "Counter POS with barcode scan, pack/strip unit pricing, FEFO lot preview, hold/resume baskets, receipt printing, and shelf barcode labels.",
      badges: isAr
        ? ["حماية السلة الفارغة POS-GUARD-01", "دعم العبوة والشريط", "ملصقات باركود متعددة المقاسات"]
        : ["Empty-Basket Guard", "Pack & Strip Pricing", "Multi-Size Barcode Labels"],
    },
    {
      icon: Boxes,
      title: isAr ? "إدارة التشغيلات والصلاحية وFEFO والنواقص" : "Batch Inventory, Expiry, FEFO & Shortage Notebook",
      description: isAr
        ? "تتبع المخزون بالتشغيلة وتاريخ الصلاحية، الصرف التلقائي للأقرب انتهاءً (FEFO) مع استبعاد المنتهي، ودفتر نواقص ذكي لاستعادة الطلبات."
        : "Lot-level inventory tracking, FEFO pick allocation that excludes expired batches, audited shelf adjustments, and a live shortage notebook.",
      badges: isAr
        ? ["تخصيص FEFO تلقائي", "شطب التالف بسجل مدقق", "دفتر النواقص ومطابقة الرصيد"]
        : ["FEFO Pick Allocation", "Audited Batch Write-Off", "Shortage Demand Recovery"],
    },
    {
      icon: BarChart3,
      title: isAr ? "محرك الربح الفعلي والخزينة والتقارير" : "Actual-Profit Financial Engine & Treasury",
      description: isAr
        ? "محرك محاسبي يفصل بين الإيراد المحقق والطلبات قيد التنفيذ والملغاة، ويحسب مجمل الربح الفعلي مع إظهار نواقص التكلفة بشفافية تامة."
        : "Database-enforced financial engine separating realized revenue from pipeline/cancelled orders, with explicit data-gap reporting and CSV/JSON exports.",
      badges: isAr
        ? ["إفصاح صريح عن نواقص البيانات", "تسوية ورديات الكاشير", "تصدير CSV و JSON"]
        : ["Explicit Accounting Data Gaps", "Cashier Shift Reconciliation", "CSV & JSON Report Export"],
    },
    {
      icon: Truck,
      title: isAr ? "المشتريات والموردون ومطالبات التأمين" : "Supplier Procurement & Insurance Receivables",
      description: isAr
        ? "إدارة الموردين وفواتير الشراء وسداد المستحقات واستلام البضاعة، إلى جانب متابعة مطالبات شركات التأمين وحساب تحمل المريض."
        : "Audited supplier directory, purchase invoices, payable settlements, goods receiving, and insurance carrier claims/co-pay management.",
      badges: isAr
        ? ["استلام مخزني غير مكرر", "مستحقات الموردين", "مطالبات وتحمّل التأمين"]
        : ["Idempotent Stock Receiving", "Supplier Payables", "Insurance Co-Pay Split"],
    },
    {
      icon: Bot,
      title: isAr ? "المشغل الذكي للأعمال (AI Business Operator)" : "Audited AI Business Operator",
      description: isAr
        ? "مساعد تشغيلي ومالي مدمج في كافة شاشات الإدارة، يعمل ضمن صلاحيات المستخدم الفعلية (RLS) مع بوابة موافقة إلزامية وسجل تدقيق كامل."
        : "Context-aware AI operator across admin screens, executing typed tools under caller RLS with mandatory approval gates and audit logging.",
      badges: isAr
        ? ["5 أوضاع تشغيل (اسأل/حلل/جهز/نفذ/تقرير)", "بوابة تأكيد للعمليات المالية", "سجل تدقيق غير قابل للتعديل"]
        : ["5 Operating Modes", "Confirmation-Gated Writes", "Immutable Audit Trail"],
    },
  ];

  return (
    <div className="min-h-screen bg-[#F5FDFC]">
      <PageHero
        lang={lang}
        crumbs={[
          { label: t("home"), to: "/" },
          { label: isAr ? "حلول ومنظومة الصيدلية" : "Pharmacy Solutions" },
        ]}
        eyebrow={
          <span className="badge-teal border-0 bg-teal-500/10 text-teal-700">
            <Activity className="h-4 w-4" />
            {isAr ? "منظومة التشغيل المتكاملة" : "Unified Pharmacy Operating Platform"}
          </span>
        }
        title={
          isAr
            ? `منظومة ${brandName} لتشغيل الصيدليات والتجارة الطبية`
            : `${brandName} Pharmacy ERP, POS & Omnichannel Commerce`
        }
        description={
          isAr
            ? "منصة موحّدة تجمع بين متجر العملاء وتطبيق الهاتف، ونظام تخطيط موارد الصيدلية (ERP)، ونقطة البيع (POS)، ومحرك الربح الفعلي، والمشغل الذكي المدقق."
            : "An integrated platform uniting customer digital commerce, counter POS, batch/FEFO inventory, actual-profit accounting, insurance/supplier ERP, and an audited AI Business Operator."
        }
      />

      <div className="page-section space-y-10 pb-20">
        {/* Core architectural guarantees */}
        <div className="grid gap-4 md:grid-cols-3">
          {[
            {
              icon: ShieldCheck,
              title: isAr ? "أمان دوائي ومحاسبي صارم" : "Clinical & Accounting Integrity",
              text: isAr
                ? "جميع العمليات الحرجة (صرف الوصفات، خصم المخزون، تسعير التكلفة، وتسوية الورديات) محكومة بدوال قاعدة بيانات مدققة."
                : "All critical mutations (Rx gating, stock reservations, cost master, and shift close) are enforced by audited database functions.",
            },
            {
              icon: ClipboardCheck,
              title: isAr ? "شفافية البيانات دون تقديرات مضللة" : "Honest Data-Gap Reporting",
              text: isAr
                ? "لا يتم افتراض التكلفة بصفر عند غيابها؛ يعرض النظام حالة «غير متاح» مع قائمة واضحة بنواقص البيانات لمعالجتها."
                : "Missing unit costs or expenses are reported as null with explicit data_gaps — never fabricated as zero.",
            },
            {
              icon: CreditCard,
              title: isAr ? "تجربة متسقة عبر الويب والهاتف والكاونتر" : "Unified Web, Mobile & Counter",
              text: isAr
                ? "كتالوج ومخزون موحّد يربط طلبات التوصيل المنزلية بمبيعات الكاونتر وحركات التشغيلات في الوقت الفعلي."
                : "A single source of truth connecting online orders, native mobile shoppers, and walk-in POS counter sales.",
            },
          ].map((item, i) => (
            <div
              key={i}
              className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
                <item.icon className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-base font-black text-slate-900">{item.title}</h2>
              <p className="mt-2 text-sm font-medium leading-relaxed text-slate-600">{item.text}</p>
            </div>
          ))}
        </div>

        {/* Capability pillars */}
        <div className="grid gap-6 lg:grid-cols-2">
          {pillars.map((pillar, idx) => (
            <article
              key={idx}
              className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-6 shadow-sm transition-shadow hover:shadow-md"
            >
              <div>
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-teal-300">
                    <pillar.icon className="h-6 w-6" />
                  </span>
                  <h3 className="text-lg font-black text-slate-900">{pillar.title}</h3>
                </div>
                <p className="mt-3 text-sm font-medium leading-relaxed text-slate-600">
                  {pillar.description}
                </p>
              </div>

              <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                {pillar.badges.map((badge, bIdx) => (
                  <span
                    key={bIdx}
                    className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50/70 px-3 py-1 text-xs font-bold text-teal-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-teal-600" />
                    {badge}
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>

        {/* Navigation band */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200 bg-slate-900 p-8 text-white">
          <div>
            <h2 className="text-xl font-black">
              {isAr ? "انتقل إلى المتجر أو بوابة الإدارة" : "Explore the Storefront or Admin Workspace"}
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              {isAr
                ? "تصفح كتالوج الأدوية والعناية اليومية للعملاء، أو ادخل إلى لوحة إدارة الصيدلية بحساب الموظفين."
                : "Browse the customer medication catalog or sign in to the staff ERP & POS console."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/products"
              className="inline-flex items-center gap-2 rounded-2xl bg-teal-500 px-5 py-3 text-sm font-black text-slate-950 transition-colors hover:bg-teal-400"
            >
              <span>{isAr ? "تصفح المنتجات" : "Browse Products"}</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/admin"
              className="inline-flex items-center gap-2 rounded-2xl border border-slate-700 bg-slate-800 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-slate-700"
            >
              <span>{isAr ? "لوحة إدارة الصيدلية" : "Pharmacy Admin Console"}</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
