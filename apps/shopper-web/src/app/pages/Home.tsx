// Home.tsx — luxury editorial redesign with animations
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity, Apple, ArrowRight, Baby, Brain,
  ChevronLeft, ChevronRight,
  Clock3, Crown, Dumbbell, Eye, Flame, FlaskConical, Heart,
  Leaf, MapPin, PackageSearch, Pill, ShieldCheck,
  ShoppingBag, Sparkles, Star, Stethoscope,
  Thermometer, TrendingUp, Truck, Zap,
} from "lucide-react";
import { cn } from "../components/UI";
import { DailyPicksSection } from "../components/DailyPicksSection";
import { Reveal } from "../components/Reveal";
import { SearchBar } from "../components/SearchBar";
import { useIsShopperShell } from "../components/ui/use-mobile";
import { useCatalog } from "../../contexts/CatalogContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { useSearch } from "../../contexts/SearchContext";
import { getMerchantBrandName } from "../../config/merchantConfig";
import { locations } from "../data";
import { useCatalogCategorySearch } from "../hooks/useCatalogCategorySearch";
import { getCatalogProductImage }  from "../catalog";
import { getLocalizedProductName } from "../localization";
import { getServiceHoursSentence } from "../config";
import { HomeMobile } from "./HomeMobile";

/* ─── icon pool ───────────────────────────────────────── */
const CAT_ICONS = [
  Pill, Activity, Baby, Sparkles, Stethoscope,
  FlaskConical, Thermometer, Eye, Leaf, Apple,
  Dumbbell, Brain, ShieldCheck, Star, Zap, Heart,
];

/* ─── skeleton ────────────────────────────────────────── */
function HomeSkeleton() {
  return (
    <div className="min-h-screen bg-[#0A1220]">
      <div className="page-section flex min-h-[80vh] flex-col items-center justify-center gap-6 py-20 text-center">
        <div className="h-5 w-44 animate-pulse rounded-full bg-white/10" />
        <div className="h-20 w-3/4 max-w-2xl animate-pulse rounded-2xl bg-white/10" />
        <div className="h-14 w-full max-w-xl animate-pulse rounded-2xl bg-white/10" />
      </div>
    </div>
  );
}

/* ─── main ────────────────────────────────────────────── */
export default function Home() {
  const isShopperShell = useIsShopperShell();
  if (isShopperShell) return <HomeMobile />;
  return <HomeDesktop />;
}

/* ─── daily shuffle helpers ───────────────────────────── */
function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}
function seededShuffle<T>(arr: T[], seed: number): T[] {
  const a = [...arr];
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ─── desktop ─────────────────────────────────────────── */
function HomeDesktop() {
  const navigate = useNavigate();
  const { lang } = useLanguage();
  const { searchQuery, setSearchQuery, commitQuery, suggestions } = useSearch();
  const { categories, featuredProducts, isLoading, error } = useCatalog();
  const isRtl = lang === "ar";

  const [catSlide, setCatSlide]   = useState(0);
  const [animKey,  setAnimKey]    = useState(0);
  const [slideDir, setSlideDir]   = useState<"fwd" | "back">("fwd");

  /* Featured leaderboard carousel state */
  const [picksSlide,  setPicksSlide]  = useState(0);
  const [picksKey,    setPicksKey]    = useState(0);
  const [picksDir,    setPicksDir]    = useState<"fwd" | "back">("fwd");
  const [picksPaused, setPicksPaused] = useState(false);

  /* Hero kinetic morphing phrase state (cycles every 3.2s in both EN & AR) */
  const [heroPhraseIdx, setHeroPhraseIdx] = useState(0);
  const heroPhrasesEn = useMemo(
    () => [
      "your medicine?",
      "a rare prescription?",
      "a trusted alternative?",
      "daily wellness care?",
    ],
    [],
  );
  const heroPhrasesAr = useMemo(
    () => [
      "دواك الناقص؟",
      "روشتتك الكاملة؟",
      "بديلك الآمن والمعتمد؟",
      "عنايتك الصحية اليومية؟",
    ],
    [],
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setHeroPhraseIdx((prev) => (prev + 1) % 4);
    }, 3200);
    return () => window.clearInterval(timer);
  }, []);

  const isInitialLoading = isLoading && featuredProducts.length === 0;

  const categoryResults = useCatalogCategorySearch(categories, searchQuery);
  const catSuggestions  = searchQuery.trim().length >= 2 ? categoryResults.slice(0, 3) : [];
  const prodSuggestions = searchQuery.trim().length >= 2 ? suggestions.slice(0, 5) : [];

  const primaryLocation = locations.find((l) => l.isPrimary) ?? locations[0];
  const categoryChips   = categories.slice(0, 14);
  const serviceHours    = getServiceHoursSentence(lang);

  /* Featured leaderboard — paginated 4 per page (1 hero + 3 ranked), infinite wrap */
  const PICKS_PER_PAGE = 4;
  const dailySeed  = hashStr(new Date().toDateString());
  const picksPool  = useMemo(
    () => seededShuffle(featuredProducts, dailySeed).slice(0, 32),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [featuredProducts, dailySeed],
  );
  const picksPages     = Math.max(1, Math.ceil(picksPool.length / PICKS_PER_PAGE));
  const picksClamped   = picksPages > 0 ? picksSlide % picksPages : 0;
  const picksStart     = picksClamped * PICKS_PER_PAGE;
  const pageItems      = picksPool.slice(picksStart, picksStart + PICKS_PER_PAGE);

  const picksPrev = () => {
    setPicksDir(isRtl ? "fwd" : "back");
    setPicksSlide((s) => (s - 1 + picksPages) % picksPages);
    setPicksKey((k) => k + 1);
  };
  const picksNext = () => {
    setPicksDir(isRtl ? "back" : "fwd");
    setPicksSlide((s) => (s + 1) % picksPages);
    setPicksKey((k) => k + 1);
  };
  const picksGoTo = (i: number) => {
    setPicksDir(i > picksClamped ? (isRtl ? "back" : "fwd") : (isRtl ? "fwd" : "back"));
    setPicksSlide(i);
    setPicksKey((k) => k + 1);
  };

  /* Auto-advance every 5.5s; pauses on hover; restarts on any navigation */
  useEffect(() => {
    if (picksPaused || picksPages <= 1) return;
    const t = window.setInterval(() => {
      setPicksDir(isRtl ? "back" : "fwd");
      setPicksSlide((s) => (s + 1) % picksPages);
      setPicksKey((k) => k + 1);
    }, 5500);
    return () => window.clearInterval(t);
  }, [picksPaused, picksPages, picksKey, isRtl]);

  /* carousel — "All" slot + categories, 3 per page, infinite wrap */
  const carouselItems = [null, ...categoryChips] as (typeof categoryChips[number] | null)[];
  const totalSlides   = Math.ceil(carouselItems.length / 3);

  const goPrev = () => {
    setSlideDir(isRtl ? "fwd" : "back");
    setCatSlide((s) => (s - 1 + totalSlides) % totalSlides);
    setAnimKey((k) => k + 1);
  };
  const goNext = () => {
    setSlideDir(isRtl ? "back" : "fwd");
    setCatSlide((s) => (s + 1) % totalSlides);
    setAnimKey((k) => k + 1);
  };
  const visible = [0, 1, 2].map((i) => carouselItems[(catSlide * 3 + i) % carouselItems.length]);

  const handleSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) { navigate("/products"); return; }
    commitQuery(q);
    navigate(`/products?search=${encodeURIComponent(q)}`);
  };

  const handleQuickTerm = (term: string) => {
    setSearchQuery(term);
    commitQuery(term);
    navigate(`/products?search=${encodeURIComponent(term)}`);
  };

  if (isInitialLoading) return <HomeSkeleton />;

  /* ── Suggestion dropdown ── */
  const searchDropdown =
    prodSuggestions.length > 0 || catSuggestions.length > 0 ? (
      <div className="absolute inset-x-0 top-[calc(100%+0.6rem)] z-30 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_56px_rgba(15,23,42,0.18)] text-start">
        {prodSuggestions.length > 0 && (
          <div className="p-2">
            <p className="px-3 pb-1.5 pt-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
              {isRtl ? "منتجات" : "Products"}
            </p>
            {prodSuggestions.map((p) => (
              <Link key={p.id} to={`/products/${p.id}`}
                className={cn("flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-slate-50", isRtl && "flex-row-reverse")}>
                <div className="min-w-0">
                  <p className="truncate text-sm font-black text-slate-900">{getLocalizedProductName(p, lang)}</p>
                  <p className="text-xs font-semibold text-slate-400">{lang === "ar" ? p.categoryName : p.categoryNameEn}</p>
                </div>
                <span className="shrink-0 text-xs font-black text-slate-400">{p.price.toFixed(2)} {isRtl ? "ج.م" : "EGP"}</span>
              </Link>
            ))}
          </div>
        )}
        {catSuggestions.length > 0 && (
          <div className={cn("p-2", prodSuggestions.length > 0 && "border-t border-slate-100")}>
            <p className="px-3 pb-1.5 pt-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
              {isRtl ? "أقسام" : "Categories"}
            </p>
            {catSuggestions.map((c) => (
              <Link key={c.id}
                to={`/products?category=${encodeURIComponent(c.id)}${searchQuery.trim() ? `&search=${encodeURIComponent(searchQuery.trim())}` : ""}`}
                className={cn("flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-slate-50", isRtl && "flex-row-reverse")}>
                <div>
                  <p className="text-sm font-black text-slate-900">{isRtl ? c.name : c.nameEn}</p>
                  <p className="text-xs font-semibold text-slate-400">{isRtl ? "قسم" : "Category"}</p>
                </div>
                <ArrowRight className={cn("h-4 w-4 text-slate-300", isRtl && "rotate-180")} />
              </Link>
            ))}
          </div>
        )}
      </div>
    ) : null;

  return (
    <div className="home-page overflow-x-hidden">

      {/* ══════════════════════════════════════════
          1. HERO — kinetic bilingual editorial flagship
      ══════════════════════════════════════════ */}
      {/* NO overflow-hidden on section — keeps search dropdown visible above stats */}
      <section className="relative flex min-h-[94vh] flex-col items-center justify-center bg-gradient-to-b from-[#F8FCFB] via-white to-white">

        {/* Decorative & ambient living layer — static & GPU-accelerated (zero lag) */}
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          {/* Masked architectural dot-grid texture */}
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: "radial-gradient(circle, rgba(14,126,116,0.08) 1.25px, transparent 1.25px)",
              backgroundSize: "28px 28px",
              maskImage: "radial-gradient(ellipse 75% 65% at 50% 42%, black 25%, transparent 100%)",
              WebkitMaskImage: "radial-gradient(ellipse 75% 65% at 50% 42%, black 25%, transparent 100%)",
            }}
          />
          {/* Static smooth ambient blooms (Zero layout thrash / buttery 60fps) */}
          <div className="absolute -top-32 -right-32 h-[520px] w-[520px] rounded-full bg-[#0E7E74]/[0.08] blur-2xl" />
          <div className="absolute -bottom-24 -left-24 h-[420px] w-[420px] rounded-full bg-gradient-to-tr from-[#0E7E74]/[0.07] to-[#D97706]/[0.06] blur-2xl" />
          <div className="absolute left-1/2 top-[42%] h-[600px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#0E7E74]/[0.03] blur-3xl" />
        </div>

        {/* Content — z-20 so search dropdown stacks above stats */}
        <div className="page-section relative z-20 w-full py-16 sm:py-24">
          <div className="mx-auto max-w-4xl text-center">

            {/* Eyebrow pill with live dual-ring radar beacon */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: "easeOut" }}
            >
              <span className={cn(
                "inline-flex items-center gap-2.5 rounded-full border border-[#0E7E74]/25 bg-gradient-to-r from-[#0E7E74]/[0.08] via-white to-[#D97706]/[0.08] px-5 py-2 shadow-[0_4px_20px_rgba(14,126,116,0.08)]",
                isRtl && "flex-row-reverse",
              )}>
                <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0E7E74] opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#0E7E74] shadow-[0_0_10px_rgba(14,126,116,0.85)]" />
                </span>
                <span className={cn(
                  "text-[11px] font-black text-[#0E7E74]",
                  isRtl ? "tracking-normal text-[12px]" : "uppercase tracking-[0.20em]",
                )}>
                  {isRtl
                    ? `لكل داءٍ دواء، ولكل خطوة شفاء — ${getMerchantBrandName("ar")}`
                    : `For Every Condition, A Trusted Cure — ${getMerchantBrandName("en")}`}
                </span>
                <Sparkles className="h-3.5 w-3.5 text-[#D97706]" aria-hidden />
              </span>
            </motion.div>

            {/* ── Kinetic Bilingual Headline ── */}
            {isRtl ? (
              <motion.h1
                initial={{ opacity: 0, y: 22 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.06, ease: "easeOut" }}
                className="mt-7 font-black text-[#0A1220]"
                style={{
                  fontSize: "clamp(2.35rem, 5.4vw, 4.35rem)",
                  lineHeight: 1.32,
                  direction: "rtl",
                }}
              >
                {/* Line 1: Question prompt on its OWN line */}
                <span className="block text-[#0A1220]">
                  بتدور على
                </span>

                {/* Line 2: 3D Morphing Capsule on its OWN line with generous padding */}
                <span className="mt-2.5 flex items-center justify-center">
                  <span className="relative inline-flex items-center justify-center rounded-2xl border border-[#0E7E74]/25 bg-gradient-to-r from-[#0E7E74]/[0.08] via-[#E8F6F4]/90 to-[#FEF3C7]/60 px-8 py-2 sm:px-11 sm:py-2.5 shadow-[0_4px_20px_rgba(14,126,116,0.08)]">
                    <AnimatePresence mode="wait">
                      <motion.span
                        key={heroPhrasesAr[heroPhraseIdx]}
                        initial={{ y: 18, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: -18, opacity: 0 }}
                        transition={{ duration: 0.32, ease: "easeInOut" }}
                        className="inline-block bg-gradient-to-l from-[#085B54] via-[#0E7E74] to-[#0D9488] bg-clip-text text-transparent"
                      >
                        {heroPhrasesAr[heroPhraseIdx]}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </span>

                {/* Line 3: Power Resolution + Self-Drawing Calligraphy SVG Wave */}
                <span className="mt-3.5 block">
                  <span className="text-[#0A1220]">اطمّن.. </span>
                  <span className="relative inline-block">
                    <span className="animate-hero-shimmer bg-gradient-to-l from-[#085B54] via-[#0E7E74] to-[#D97706] bg-clip-text text-transparent">
                      علاجك عندنا لحد باب بيتك!
                    </span>
                    <svg
                      aria-hidden
                      viewBox="0 0 320 18"
                      fill="none"
                      className="pointer-events-none absolute -bottom-2.5 inset-x-0 h-3.5 w-full overflow-visible"
                    >
                      <motion.path
                        d="M6 12 C85 3, 235 3, 314 11"
                        stroke="url(#heroWaveGradAr)"
                        strokeWidth="4"
                        strokeLinecap="round"
                        initial={{ pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 1.0, delay: 0.35, ease: "easeOut" }}
                      />
                      <defs>
                        <linearGradient id="heroWaveGradAr" x1="314" y1="0" x2="6" y2="0" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#0E7E74" />
                          <stop offset="65%" stopColor="#14B8A6" />
                          <stop offset="100%" stopColor="#D97706" />
                        </linearGradient>
                      </defs>
                    </svg>
                  </span>
                </span>
              </motion.h1>
            ) : (
              <motion.h1
                initial={{ opacity: 0, y: 22 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.06, ease: "easeOut" }}
                className="font-editorial-serif mt-7 font-bold text-[#0A1220]"
                style={{
                  fontSize: "clamp(2.85rem, 6.2vw, 5.35rem)",
                  lineHeight: 1.15,
                }}
              >
                {/* Line 1: "Can't find" in clean editorial serif */}
                <span className="block font-editorial-serif tracking-normal text-[#0A1220]">
                  Can’t find
                </span>

                {/* Line 2: 3D Kinetic Morphing Target Phrase with generous padding and NO overflow clipping */}
                <span className="mt-2 flex items-center justify-center">
                  <span className="relative inline-flex items-center justify-center overflow-visible rounded-2xl border border-[#0E7E74]/25 bg-gradient-to-r from-[#0E7E74]/[0.08] via-[#E8F6F4]/85 to-[#FEF3C7]/55 px-10 py-2 sm:px-14 sm:py-2.5 shadow-[0_4px_20px_rgba(14,126,116,0.08)]">
                    <AnimatePresence mode="wait">
                      <motion.span
                        key={heroPhrasesEn[heroPhraseIdx]}
                        initial={{ y: 20, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: -20, opacity: 0 }}
                        transition={{ duration: 0.32, ease: "easeInOut" }}
                        className="inline-block font-editorial-serif italic text-[#0A1220] tracking-normal pe-1.5"
                      >
                        {heroPhrasesEn[heroPhraseIdx]}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </span>

                {/* Line 3: Power Resolution + Self-Drawing SVG Brush Wave */}
                <span className="mt-3.5 block font-editorial-serif">
                  <span className="relative inline-block">
                    <em className="not-italic animate-hero-shimmer bg-gradient-to-r from-[#085B54] via-[#0E7E74] to-[#D97706] bg-clip-text text-transparent">
                      We’ve got your cure.
                    </em>
                    <svg
                      aria-hidden
                      viewBox="0 0 340 18"
                      fill="none"
                      className="pointer-events-none absolute -bottom-2 inset-x-0 h-3.5 w-full overflow-visible"
                    >
                      <motion.path
                        d="M6 13 C95 3, 245 3, 334 11"
                        stroke="url(#heroWaveGradEn)"
                        strokeWidth="4"
                        strokeLinecap="round"
                        initial={{ pathLength: 0, opacity: 0 }}
                        animate={{ pathLength: 1, opacity: 1 }}
                        transition={{ duration: 1.0, delay: 0.35, ease: "easeOut" }}
                      />
                      <defs>
                        <linearGradient id="heroWaveGradEn" x1="6" y1="0" x2="334" y2="0" gradientUnits="userSpaceOnUse">
                          <stop offset="0%" stopColor="#0E7E74" />
                          <stop offset="65%" stopColor="#14B8A6" />
                          <stop offset="100%" stopColor="#D97706" />
                        </linearGradient>
                      </defs>
                    </svg>
                  </span>
                </span>
              </motion.h1>
            )}

            {/* Subtext */}
            <motion.p
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="mx-auto mt-6 text-[15.5px] font-medium leading-[1.85] text-[#0A1220]/65"
              style={{ maxWidth: "40rem" }}
            >
              {isRtl
                ? "منصتك الدوائية والصحية المتكاملة بأكثر من ٨,٠٠٠ دواء ومنتج أصلي ١٠٠٪ — ابحث بالاسم التجاري أو المادة الفعالة، أو اطلب نواقص الأدوية لنوفرها لك في أسرع وقت."
                : "Over 8,000+ authentic medications, rare prescriptions, and daily health essentials — search by brand, active ingredient, or request hard-to-find medicines delivered straight to your door."}
            </motion.p>

            {/* Error banner */}
            {error && (
              <div className="animate-hero-text mx-auto mt-4 max-w-lg rounded-xl border border-amber-400/40 bg-amber-50 px-4 py-2.5 text-sm font-bold text-amber-700"
                style={{ animationDelay: "280ms" }}>
                {isRtl ? "تعذر تحديث الكتالوج — تُعرض آخر البيانات المتاحة." : "Catalog refresh issue — showing last available data."}
              </div>
            )}

            {/* Search — z-30 so dropdown floats above everything below */}
            <form
              className="animate-hero-text relative z-30 mx-auto mt-8 max-w-2xl"
              style={{ animationDelay: "280ms" }}
              onSubmit={handleSearch}
            >
              {/* Ambient glowing halo behind search bar */}
              <div
                aria-hidden
                className="pointer-events-none absolute -inset-1.5 rounded-3xl bg-gradient-to-r from-[#0E7E74]/20 via-[#14B8A6]/15 to-[#D97706]/20 blur-xl opacity-80"
              />
              <SearchBar
                value={searchQuery}
                onChange={(v) => { setSearchQuery(v); commitQuery(v); }}
                onClear={() => { setSearchQuery(""); commitQuery(""); }}
                placeholder={isRtl ? "ابحث باسم الدواء، المادة الفعالة، الكود، أو القسم…" : "Search by medicine name, active ingredient, code, or category…"}
                lang={lang}
                shellClassName="relative h-14 rounded-2xl border-[#0E7E74]/25 bg-white/95 shadow-[0_0_0_3px_rgba(14,126,116,0.14),0_22px_54px_rgba(10,18,32,0.12)]"
                suggestions={searchDropdown}
              />
            </form>

            {/* Quick Interactive Discovery & Shortage Sourcing Pills */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.34 }}
              className={cn(
                "relative z-10 mt-4 flex flex-wrap items-center justify-center gap-2",
                isRtl && "flex-row-reverse",
              )}
            >
              <Link
                to="/special-orders"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border border-[#D97706]/35 bg-gradient-to-r from-[#FEF3C7]/80 to-[#FFFBEB] px-3.5 py-1.5 text-[11.5px] font-extrabold text-[#B45309] shadow-sm transition-all hover:-translate-y-0.5 hover:border-[#D97706] hover:shadow-md",
                  isRtl && "flex-row-reverse",
                )}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#D97706]" />
                <span>{isRtl ? "مش لاقي دواك؟ اطلبه من النواقص" : "Missing a medicine? Request it here"}</span>
              </Link>

              {[
                { labelAr: "مسكنات ونزلات البرد", labelEn: "Pain & Cold", queryAr: "بنادول", queryEn: "Panadol" },
                { labelAr: "فيتامينات ومناعة", labelEn: "Vitamins & Immunity", queryAr: "فيتامين", queryEn: "Vitamin" },
                { labelAr: "العناية بالبشرة", labelEn: "Skincare", queryAr: "بشرة", queryEn: "CeraVe" },
              ].map((chip) => (
                <button
                  key={chip.labelEn}
                  type="button"
                  onClick={() => handleQuickTerm(isRtl ? chip.queryAr : chip.queryEn)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white/90 px-3.5 py-1.5 text-[11.5px] font-bold text-slate-600 transition-all hover:-translate-y-0.5 hover:border-[#0E7E74]/40 hover:bg-[#E8F6F4]/50 hover:text-[#0E7E74]"
                >
                  <span>{isRtl ? chip.labelAr : chip.labelEn}</span>
                </button>
              ))}
            </motion.div>

            {/* CTAs */}
            <div
              className="animate-hero-text mt-7 flex flex-wrap items-center justify-center gap-3.5"
              style={{ animationDelay: "400ms" }}
            >
              <Link to="/products"
                className={cn(
                  "group inline-flex h-12 items-center gap-2.5 rounded-2xl bg-[#0A1220] px-8 text-[13.5px] font-extrabold tracking-wide text-white shadow-[0_10px_30px_rgba(10,18,32,0.28)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#0E7E74] hover:shadow-[0_14px_36px_rgba(14,126,116,0.38)]",
                  isRtl && "flex-row-reverse tracking-normal",
                )}>
                <span>{isRtl ? "تصفح الكتالوج الكامل" : "Browse Full Catalog"}</span>
                <ArrowRight className={cn("h-4 w-4 transition-transform group-hover:translate-x-1", isRtl && "rotate-180 group-hover:-translate-x-1")} />
              </Link>
              <Link to="/offers"
                className={cn(
                  "group inline-flex h-12 items-center gap-2 rounded-2xl border-2 border-[#0A1220]/15 bg-white px-7 text-[13.5px] font-extrabold tracking-wide transition-all duration-200 hover:border-[#0A1220] hover:bg-[#0A1220] hover:-translate-y-0.5 shadow-sm",
                  isRtl && "flex-row-reverse tracking-normal",
                )}>
                <span className="text-[#0A1220] transition-colors duration-200 group-hover:text-white">
                  {isRtl ? "العروض والخصومات" : "Current Offers"}
                </span>
                <Sparkles className="h-4 w-4 text-[#0E7E74] transition-colors duration-200 group-hover:text-[#FBBF24]" />
              </Link>
            </div>

            {/* Stats row — upgraded interactive glassmorphic cards */}
            <div
              className="animate-hero-text relative z-10 mt-12 pt-4"
              style={{ animationDelay: "500ms" }}
            >
              <div className={cn(
                "grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4",
                isRtl && "direction-rtl",
              )}>
                {[
                  { value: "8,000+", labelAr: "منتج ودواء متاح", labelEn: "Authentic Products", icon: PackageSearch },
                  { value: "6",      labelAr: "فروع تخدمك",      labelEn: "Active Branches",    icon: MapPin        },
                  { value: "100%",   labelAr: "أدوية أصلية",     labelEn: "MOH Genuine",        icon: ShieldCheck   },
                  { value: "24h",    labelAr: "توصيل سريع",      labelEn: "Express Dispatch",   icon: Clock3        },
                ].map(({ value, labelAr, labelEn, icon: StatIcon }) => (
                  <motion.div
                    key={labelEn}
                    whileHover={{ y: -4 }}
                    transition={{ type: "spring", stiffness: 380, damping: 22 }}
                    className="group flex flex-col items-center justify-center rounded-2xl border border-[#0E7E74]/12 bg-white/85 px-4 py-4 shadow-[0_8px_28px_rgba(10,18,32,0.04)] backdrop-blur-sm transition-colors hover:border-[#0E7E74]/35 hover:bg-[#F8FCFB]"
                  >
                    <span className="mb-2 flex h-8 w-8 items-center justify-center rounded-xl bg-[#0E7E74]/10 text-[#0E7E74] transition-transform duration-200 group-hover:scale-110">
                      <StatIcon className="h-4 w-4" />
                    </span>
                    <span
                      className="font-editorial-serif text-[1.75rem] font-bold leading-none text-[#0A1220] sm:text-[2.15rem]"
                    >
                      {value}
                    </span>
                    <span className={cn(
                      "mt-1.5 text-[10px] font-black text-[#0A1220]/50",
                      isRtl ? "tracking-normal text-[11px]" : "uppercase tracking-[0.14em]",
                    )}>
                      {isRtl ? labelAr : labelEn}
                    </span>
                  </motion.div>
                ))}
              </div>
            </div>

          </div>
        </div>
      </section>


      {/* ══════════════════════════════════════════
          2. CATEGORY CAROUSEL
      ══════════════════════════════════════════ */}
      {categoryChips.length > 0 && (
        <section className="bg-white py-16 sm:py-20">
          <div className="page-section">

            {/* Header row */}
            <Reveal direction="up">
              <div className={cn("mb-10 flex items-end justify-between gap-4", isRtl && "flex-row-reverse")}>
                <div className={isRtl ? "text-right" : "text-left"}>
                  <p className="text-[10.5px] font-black uppercase tracking-[0.22em] text-[#0E7E74]">
                    {isRtl ? "كتالوج المنتجات" : "Product Catalog"}
                  </p>
                  <h2
                    className="mt-2 font-bold text-[#0A1220]"
                    style={{
                      fontSize: "clamp(1.7rem, 3.5vw, 2.8rem)",
                      lineHeight: 1.1,
                      ...(isRtl ? {} : { fontFamily: "var(--font-serif)" }),
                    }}
                  >
                    {isRtl ? "تسوق حسب القسم" : "Shop by Category"}
                  </h2>
                </div>

                {/* Controls */}
                <div className={cn("flex shrink-0 items-center gap-3", isRtl && "flex-row-reverse")}>
                  <span className="text-[12px] font-black tabular-nums text-slate-400">
                    {catSlide + 1} <span className="text-slate-200">/</span> {totalSlides}
                  </span>
                  <motion.button
                    type="button" onClick={isRtl ? goNext : goPrev} aria-label={isRtl ? "التالي" : "Previous"}
                    whileHover={{ scale: 1.08, boxShadow: "0 8px 24px rgba(14,126,116,0.45)" }}
                    whileTap={{ scale: 0.84 }}
                    transition={{ type: "spring", stiffness: 420, damping: 18 }}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#0E7E74] bg-[#0E7E74] text-white shadow-[0_4px_14px_rgba(14,126,116,0.30)]">
                    <ChevronLeft className="h-4 w-4" />
                  </motion.button>
                  <motion.button
                    type="button" onClick={isRtl ? goPrev : goNext} aria-label={isRtl ? "السابق" : "Next"}
                    whileHover={{ scale: 1.08, boxShadow: "0 8px 24px rgba(14,126,116,0.45)" }}
                    whileTap={{ scale: 0.84 }}
                    transition={{ type: "spring", stiffness: 420, damping: 18 }}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#0E7E74] bg-[#0E7E74] text-white shadow-[0_4px_14px_rgba(14,126,116,0.30)]">
                    <ChevronRight className="h-4 w-4" />
                  </motion.button>
                </div>
              </div>
            </Reveal>

            {/* Cards — overflow-x:clip clips the horizontal slide without touching y-axis,
                so hover:-translate-y-1 on cards is never clipped */}
            <div style={{ overflowX: "clip" }}>
              <AnimatePresence mode="popLayout" custom={slideDir}>
                <motion.div
                  key={animKey}
                  custom={slideDir}
                  variants={{
                    enter: (dir: "fwd" | "back") => ({
                      x: dir === "fwd" ? 80 : -80,
                      opacity: 0,
                    }),
                    center: {
                      x: 0,
                      opacity: 1,
                      transition: {
                        x:             { type: "spring", stiffness: 320, damping: 32 },
                        opacity:       { duration: 0.18 },
                        staggerChildren: 0.07,
                        delayChildren:   0.06,
                      },
                    },
                    exit: (dir: "fwd" | "back") => ({
                      x: dir === "fwd" ? -80 : 80,
                      opacity: 0,
                      transition: {
                        x:       { type: "spring", stiffness: 400, damping: 38 },
                        opacity: { duration: 0.14 },
                      },
                    }),
                  }}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  className="grid grid-cols-3 gap-4"
                >
                  {visible.map((cat, i) => {
                    if (cat === null) {
                      return (
                        <motion.div
                          key="all"
                          variants={{
                            enter:  { opacity: 0, y: 14, scale: 0.96 },
                            center: { opacity: 1, y: 0,  scale: 1,
                              transition: { type: "spring", stiffness: 380, damping: 26 } },
                            exit:   { opacity: 0, y: -8, scale: 0.97,
                              transition: { duration: 0.14 } },
                          }}
                        >
                          <Link to="/products"
                            className={cn(
                              "group flex h-[120px] items-center gap-5 overflow-hidden rounded-2xl border-2 border-[#0A1220] bg-[#0A1220] px-7 shadow-[0_6px_24px_rgba(10,18,32,0.18)] transition-all duration-200 hover:border-[#0E7E74] hover:-translate-y-1 hover:shadow-[0_16px_40px_rgba(10,18,32,0.28)]",
                              isRtl && "flex-row-reverse",
                            )}>
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/[0.10]">
                              <ShoppingBag className="h-5 w-5 text-white" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[16px] font-black text-white">
                                {isRtl ? "الكل" : "All"}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] font-semibold text-white/55">
                                {isRtl ? "تصفح جميع المنتجات" : "Browse everything"}
                              </p>
                            </div>
                            <ArrowRight className={cn("h-4 w-4 shrink-0 text-white/40 transition-transform group-hover:translate-x-0.5", isRtl && "rotate-180")} />
                          </Link>
                        </motion.div>
                      );
                    }

                    const catIdx = categoryChips.findIndex((c) => c.id === cat.id);
                    const Icon   = CAT_ICONS[catIdx % CAT_ICONS.length];
                    const label  = isRtl ? cat.name : (cat.nameEn ?? cat.name);

                    return (
                      <motion.div
                        key={cat.id + "-" + i}
                        variants={{
                          enter:  { opacity: 0, scale: 0.97 },
                          center: { opacity: 1, scale: 1,
                            transition: { type: "spring", stiffness: 380, damping: 26 } },
                          exit:   { opacity: 0, scale: 0.97,
                            transition: { duration: 0.14 } },
                        }}
                      >
                        <Link
                          to={`/products?category=${encodeURIComponent(cat.id)}`}
                          className={cn(
                            "group flex h-[120px] items-center gap-5 overflow-hidden rounded-2xl border-2 border-[#0A1220] bg-white px-7 shadow-[0_4px_16px_rgba(10,18,32,0.06)] transition-all duration-200 hover:bg-[#0A1220] hover:-translate-y-1 hover:shadow-[0_16px_40px_rgba(10,18,32,0.22)]",
                            isRtl && "flex-row-reverse",
                          )}
                        >
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0A1220] transition-colors duration-200 group-hover:bg-white/[0.12]">
                            <Icon className="h-5 w-5 text-white" />
                          </div>
                          <p className="min-w-0 flex-1 truncate text-[16px] font-black text-[#0A1220] transition-colors duration-200 group-hover:text-white">
                            {label}
                          </p>
                          <ArrowRight className={cn("h-4 w-4 shrink-0 text-[#0A1220]/20 transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-white/50", isRtl && "rotate-180")} />
                        </Link>
                      </motion.div>
                    );
                  })}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Dot indicators */}
            <div className="mt-7 flex items-center justify-center gap-2">
              {Array.from({ length: totalSlides }).map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setSlideDir(i > catSlide ? (isRtl ? "back" : "fwd") : (isRtl ? "fwd" : "back"));
                    setCatSlide(i);
                    setAnimKey((k) => k + 1);
                  }}
                  aria-label={`Slide ${i + 1}`}
                  className={cn(
                    "h-[5px] rounded-full transition-all duration-300",
                    i === catSlide
                      ? "w-7 bg-[#0A1220]"
                      : "w-[5px] bg-slate-200 hover:bg-slate-400",
                  )}
                />
              ))}
            </div>

            {/* View all link */}
            <div className="mt-6 flex justify-center">
              <Link to="/categories"
                className={cn("inline-flex items-center gap-1.5 text-[12px] font-black uppercase tracking-[0.16em] text-slate-400 transition-colors hover:text-[#0A1220]", isRtl && "flex-row-reverse")}>
                {isRtl ? "عرض كل الأقسام" : "View all categories"}
                <ArrowRight className={cn("h-3 w-3", isRtl && "rotate-180")} />
              </Link>
            </div>

          </div>
        </section>
      )}


      {/* ══════════════════════════════════════════
          3. FEATURED PRODUCTS — Editor's Showcase (light)
      ══════════════════════════════════════════ */}
      <section className="relative overflow-hidden bg-[#F7F9FB] py-16 sm:py-24">

        {/* Dot texture */}
        <div aria-hidden className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: "radial-gradient(circle, rgba(10,18,32,0.04) 1px, transparent 1px)",
            backgroundSize: "30px 30px",
          }} />
        {/* Teal blooms */}
        <div aria-hidden className="pointer-events-none absolute -top-40 -right-40 h-[520px] w-[520px] rounded-full bg-[#0E7E74]/[0.07] blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-32 -left-32 h-[420px] w-[420px] rounded-full bg-[#0E7E74]/[0.05] blur-3xl" />
        {/* Giant editorial watermark — current page's top rank */}
        <span aria-hidden
          className={cn("pointer-events-none absolute -top-6 select-none text-[#0A1220]/[0.025] transition-all duration-500", isRtl ? "left-0" : "right-0")}
          style={{ fontFamily: "var(--font-serif)", fontSize: "clamp(8rem, 18vw, 20rem)", fontWeight: 700, lineHeight: 0.8 }}>
          {String(picksStart + 1).padStart(2, "0")}
        </span>

        <div className="page-section relative z-10">

          {/* ── Section header ── */}
          <Reveal direction="up">
            <div className={cn("mb-10 flex flex-wrap items-end justify-between gap-4", isRtl && "flex-row-reverse")}>
              <div className={isRtl ? "text-right" : "text-left"}>
                {/* Eyebrow badge */}
                <span className={cn("inline-flex items-center gap-2 rounded-full border border-[#0E7E74]/25 bg-[#0E7E74]/[0.07] px-3 py-1", isRtl && "flex-row-reverse")}>
                  <Flame className="h-3.5 w-3.5 text-[#0E7E74]" />
                  <span className="text-[10.5px] font-black uppercase tracking-[0.22em] text-[#0E7E74]">
                    {isRtl ? "الأكثر طلباً" : "Top Picks"}
                  </span>
                </span>
                <h2
                  className="mt-3 font-bold text-[#0A1220]"
                  style={{
                    fontSize: "clamp(1.9rem, 3.6vw, 3.1rem)",
                    lineHeight: 1.06,
                    ...(isRtl ? {} : { fontFamily: "var(--font-serif)" }),
                  }}
                >
                  {isRtl ? "منتجات مميزة" : "Featured Products"}
                </h2>
                {/* Accent underline */}
                <span className={cn("mt-3 block h-1 w-16 rounded-full bg-[#0E7E74]", isRtl && "ms-auto")} aria-hidden />
              </div>
              <Link to="/products"
                className={cn(
                  "group inline-flex items-center gap-1.5 rounded-xl border-2 border-[#0A1220] bg-white px-5 py-2.5 text-[12px] font-black text-[#0A1220] transition-all duration-200 hover:bg-[#0A1220] hover:text-white",
                  isRtl && "flex-row-reverse",
                )}>
                {isRtl ? "كل المنتجات" : "All products"}
                <ArrowRight className={cn("h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5", isRtl && "rotate-180 group-hover:-translate-x-0.5")} />
              </Link>
            </div>
          </Reveal>

          {picksPool.length > 0 ? (
            <>
              {/* ════ Leaderboard carousel ════ */}
              <div
                className="relative"
                onMouseEnter={() => setPicksPaused(true)}
                onMouseLeave={() => setPicksPaused(false)}
              >
                {/* Side arrows */}
                {picksPages > 1 && (
                  <>
                    <button
                      type="button" onClick={isRtl ? picksNext : picksPrev} aria-label={isRtl ? "التالي" : "Previous"}
                      className="absolute left-0 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#0A1220] bg-white text-[#0A1220] shadow-[0_6px_20px_rgba(10,18,32,0.16)] transition-all duration-200 hover:bg-[#0A1220] hover:text-white hover:scale-105 active:scale-95">
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      type="button" onClick={isRtl ? picksPrev : picksNext} aria-label={isRtl ? "السابق" : "Next"}
                      className="absolute right-0 top-1/2 z-30 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#0A1220] bg-white text-[#0A1220] shadow-[0_6px_20px_rgba(10,18,32,0.16)] transition-all duration-200 hover:bg-[#0A1220] hover:text-white hover:scale-105 active:scale-95">
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}

                {/* Viewport — side padding leaves room for the arrows */}
                <div className="px-7 sm:px-16" style={{ overflowX: "clip" }}>
                  <AnimatePresence mode="wait" custom={picksDir}>
                    <motion.div
                      key={picksKey}
                      custom={picksDir}
                      variants={{
                        enter:  (dir: "fwd" | "back") => ({ x: dir === "fwd" ? 90 : -90, opacity: 0 }),
                        center: {
                          x: 0, opacity: 1,
                          transition: {
                            x:               { type: "spring", stiffness: 300, damping: 32 },
                            opacity:         { duration: 0.2 },
                            staggerChildren: 0.08,
                            delayChildren:   0.05,
                          },
                        },
                        exit:   (dir: "fwd" | "back") => ({
                          x: dir === "fwd" ? -90 : 90, opacity: 0,
                          transition: { x: { type: "spring", stiffness: 400, damping: 38 }, opacity: { duration: 0.14 } },
                        }),
                      }}
                      initial="enter" animate="center" exit="exit"
                      className="grid gap-4 lg:grid-cols-[1.15fr_1fr]"
                    >

                      {/* ── HERO CARD ── */}
                      {pageItems[0] && (() => {
                        const hero     = pageItems[0];
                        const heroRank = picksStart + 1;
                        const heroImg  = getCatalogProductImage(hero);
                        const heroName = getLocalizedProductName(hero, lang);
                        const heroCat  = isRtl
                          ? (hero.categoryName ?? "منتج")
                          : (hero.categoryNameEn ?? hero.categoryName ?? "Product");
                        const heroDisc = hero.hasActivePromotion && hero.basePrice && hero.basePrice > hero.price
                          ? Math.round(((hero.basePrice - hero.price) / hero.basePrice) * 100) : 0;
                        return (
                          <motion.div variants={{
                            enter: { opacity: 0, y: 18 },
                            center: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 340, damping: 26 } },
                          }}>
                            <Link to={`/products/${hero.id}`}
                              className="group relative flex h-full min-h-[420px] flex-col overflow-hidden rounded-3xl border-2 border-[#0A1220] bg-white shadow-[0_4px_18px_rgba(10,18,32,0.06)] transition-all duration-300 hover:-translate-y-1.5 hover:shadow-[0_28px_60px_rgba(10,18,32,0.20)]">

                              {/* ── Rank ribbon — top start ── */}
                              <div className={cn(
                                "absolute top-0 z-20 flex items-center gap-1.5 rounded-br-2xl bg-[#0A1220] py-2 pe-3.5 ps-3 text-white shadow-[0_6px_18px_rgba(10,18,32,0.30)]",
                                isRtl ? "right-0 rounded-bl-2xl rounded-br-none ps-3.5 pe-3" : "left-0",
                              )}>
                                {heroRank === 1 ? (
                                  <>
                                    <Crown className="h-3.5 w-3.5 text-[#FFD166]" />
                                    <span className="text-[10px] font-black uppercase tracking-[0.14em]">
                                      {isRtl ? "الاختيار الأول" : "Top Pick"}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <TrendingUp className="h-3.5 w-3.5 text-[#2DD4C0]" />
                                    <span className="text-[10px] font-black uppercase tracking-[0.14em]">
                                      {isRtl ? `المركز ${heroRank}` : `Rank #${heroRank}`}
                                    </span>
                                  </>
                                )}
                              </div>

                              {/* ── Image stage ── */}
                              <div className="relative flex flex-1 items-center justify-center overflow-hidden border-b-2 border-[#0A1220] bg-gradient-to-br from-[#F7F9FB] to-[#EAEFF4] p-8">

                                {/* Spotlight rings */}
                                <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[300px] w-[300px] -translate-x-1/2 -translate-y-1/2 rounded-full"
                                  style={{ background: "radial-gradient(circle, rgba(14,126,116,0.10) 0%, transparent 65%)" }} />
                                <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[230px] w-[230px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#0E7E74]/10" />
                                <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[170px] w-[170px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#0E7E74]/[0.14]" />

                                {/* Discount badge */}
                                {heroDisc > 0 && (
                                  <span className={cn(
                                    "absolute top-5 z-10 inline-flex items-center gap-1 rounded-full bg-rose-500 px-3 py-1.5 text-[11px] font-black text-white shadow-[0_4px_14px_rgba(244,63,94,0.45)]",
                                    isRtl ? "left-5" : "right-5",
                                  )}>
                                    <Flame className="h-3 w-3" />
                                    {isRtl ? `${heroDisc}% خصم` : `${heroDisc}% OFF`}
                                  </span>
                                )}

                                {heroImg ? (
                                  <img src={heroImg} alt={heroName}
                                    className="relative z-0 h-48 w-auto max-w-[78%] object-contain drop-shadow-[0_16px_30px_rgba(10,18,32,0.16)] transition-transform duration-500 ease-out group-hover:-translate-y-1.5 group-hover:scale-[1.07]" />
                                ) : (
                                  <PackageSearch className="relative z-0 h-14 w-14 text-slate-300" />
                                )}
                              </div>

                              {/* ── Info zone ── */}
                              <div className={cn("p-6", isRtl ? "text-right" : "text-left")}>
                                <span className={cn("inline-flex items-center gap-1.5 rounded-full bg-[#0E7E74]/[0.10] px-3 py-1 text-[10px] font-black uppercase tracking-[0.12em] text-[#0E7E74]", isRtl && "flex-row-reverse")}>
                                  <Pill className="h-3 w-3" />
                                  {heroCat}
                                </span>

                                <p className="mt-3 line-clamp-2 text-[18px] font-black leading-[1.35] text-[#0A1220] transition-colors duration-200 group-hover:text-[#0E7E74]">
                                  {heroName}
                                </p>

                                <div className={cn("mt-3 flex items-center gap-3", isRtl && "flex-row-reverse")}>
                                  <span className="tabular-nums text-[26px] font-black leading-none text-[#0A1220]">
                                    {hero.price.toFixed(2)}
                                    <span className="ms-1.5 text-[12px] font-semibold text-slate-400">{isRtl ? "ج.م" : "EGP"}</span>
                                  </span>
                                  {heroDisc > 0 && hero.basePrice && (
                                    <span className="tabular-nums text-[14px] font-bold text-slate-400 line-through">
                                      {hero.basePrice.toFixed(2)}
                                    </span>
                                  )}
                                  <span className={cn(
                                    "rounded-full px-2.5 py-0.5 text-[9.5px] font-black",
                                    hero.inStock ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-400",
                                  )}>
                                    {isRtl
                                      ? (hero.inStock ? "✓ متاح" : "نفد المخزون")
                                      : (hero.inStock ? "✓ In stock" : "Out of stock")}
                                  </span>
                                </div>

                                <div className={cn("mt-3 flex items-center gap-4 text-[10.5px] font-bold text-slate-400", isRtl && "flex-row-reverse")}>
                                  <span className={cn("inline-flex items-center gap-1.5", isRtl && "flex-row-reverse")}>
                                    <ShieldCheck className="h-3.5 w-3.5 text-[#0E7E74]" />
                                    {isRtl ? "أصلي 100%" : "100% Genuine"}
                                  </span>
                                  <span className={cn("inline-flex items-center gap-1.5", isRtl && "flex-row-reverse")}>
                                    <Truck className="h-3.5 w-3.5 text-[#0E7E74]" />
                                    {isRtl ? "توصيل سريع" : "Fast delivery"}
                                  </span>
                                </div>

                                <span className={cn(
                                  "mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#0A1220] text-[13px] font-black text-white shadow-[0_8px_22px_rgba(10,18,32,0.22)] transition-all duration-200 group-hover:bg-[#0E7E74] group-hover:shadow-[0_10px_26px_rgba(14,126,116,0.45)]",
                                  isRtl && "flex-row-reverse",
                                )}>
                                  {isRtl ? "عرض المنتج" : "View Product"}
                                  <ArrowRight className={cn("h-4 w-4 transition-transform group-hover:translate-x-0.5", isRtl && "rotate-180 group-hover:-translate-x-0.5")} />
                                </span>
                              </div>
                            </Link>
                          </motion.div>
                        );
                      })()}

                      {/* ── RANKED COLUMN ── */}
                      <motion.div
                        variants={{
                          enter: { opacity: 0, y: 18 },
                          center: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 340, damping: 26 } },
                        }}
                        className="flex h-full flex-col gap-3"
                      >
                        {pageItems.slice(1).map((product, idx) => {
                          const rank = picksStart + 2 + idx;
                          const img  = getCatalogProductImage(product);
                          const name = getLocalizedProductName(product, lang);
                          const disc = product.hasActivePromotion && product.basePrice && product.basePrice > product.price
                            ? Math.round(((product.basePrice - product.price) / product.basePrice) * 100) : 0;
                          return (
                            <Link key={product.id} to={`/products/${product.id}`}
                              className={cn(
                                "group relative flex min-h-[92px] flex-1 items-center gap-4 overflow-hidden rounded-2xl border-2 border-[#0A1220] bg-white p-3.5 ps-5 shadow-[0_2px_10px_rgba(10,18,32,0.05)] transition-all duration-200 hover:bg-[#0A1220] hover:shadow-[0_14px_32px_rgba(10,18,32,0.22)]",
                                isRtl && "flex-row-reverse pe-5 ps-3.5",
                              )}>

                              {/* Growing accent bar */}
                              <span aria-hidden className={cn(
                                "absolute inset-y-0 w-1.5 origin-center scale-y-0 bg-[#0E7E74] transition-transform duration-200 group-hover:scale-y-100",
                                isRtl ? "right-0" : "left-0",
                              )} />

                              {/* Rank */}
                              <span
                                className="w-8 shrink-0 text-center text-[24px] font-black tabular-nums leading-none text-[#0A1220]/20 transition-colors duration-200 group-hover:text-[#2DD4C0]"
                                style={{ fontFamily: "var(--font-serif)" }}
                              >
                                {String(rank).padStart(2, "0")}
                              </span>

                              {/* Thumbnail */}
                              <div className="relative h-[64px] w-[64px] shrink-0 overflow-hidden rounded-xl border border-[#0A1220]/10 bg-[#F7F9FB] transition-colors duration-200 group-hover:bg-white">
                                {img
                                  ? <img src={img} alt="" className="h-full w-full object-contain p-1.5" />
                                  : <div className="flex h-full w-full items-center justify-center"><PackageSearch className="h-5 w-5 text-slate-300" /></div>
                                }
                                {disc > 0 && (
                                  <span className={cn(
                                    "absolute top-0 rounded-br-md bg-rose-500 px-1 py-0.5 text-[8px] font-black leading-none text-white",
                                    isRtl ? "right-0 rounded-bl-md rounded-br-none" : "left-0",
                                  )}>
                                    -{disc}%
                                  </span>
                                )}
                              </div>

                              {/* Name + category */}
                              <div className={cn("min-w-0 flex-1", isRtl ? "text-right" : "text-left")}>
                                <p className="line-clamp-2 text-[13.5px] font-black leading-snug text-[#0A1220] transition-colors duration-200 group-hover:text-white">
                                  {name}
                                </p>
                                <p className={cn("mt-1 flex items-center gap-1.5 truncate text-[10.5px] font-medium text-slate-400 transition-colors duration-200 group-hover:text-white/55", isRtl && "flex-row-reverse")}>
                                  <TrendingUp className="h-3 w-3 shrink-0 text-[#0E7E74] group-hover:text-[#2DD4C0]" />
                                  <span className="truncate">{isRtl ? product.categoryName : (product.categoryNameEn ?? product.categoryName)}</span>
                                </p>
                              </div>

                              {/* Price */}
                              <div className={cn("flex shrink-0 flex-col gap-0.5", isRtl ? "items-start" : "items-end")}>
                                <span className="tabular-nums text-[15px] font-black text-[#0A1220] transition-colors duration-200 group-hover:text-white">
                                  {product.price.toFixed(2)}
                                </span>
                                <span className="text-[9.5px] font-semibold text-slate-400 transition-colors duration-200 group-hover:text-white/40">
                                  {isRtl ? "ج.م" : "EGP"}
                                </span>
                              </div>

                              <ArrowRight className={cn("h-3.5 w-3.5 shrink-0 text-[#0A1220]/20 transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-[#2DD4C0]", isRtl && "rotate-180 group-hover:-translate-x-0.5")} />
                            </Link>
                          );
                        })}
                      </motion.div>

                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>

              {/* ── Pager: dots + counter ── */}
              {picksPages > 1 && (
                <div className={cn("mt-7 flex items-center justify-center gap-4", isRtl && "flex-row-reverse")}>
                  <div className="flex items-center gap-2">
                    {Array.from({ length: picksPages }).map((_, i) => (
                      <button
                        key={i} type="button" onClick={() => picksGoTo(i)}
                        aria-label={`${isRtl ? "صفحة" : "Page"} ${i + 1}`}
                        className={cn(
                          "h-[5px] rounded-full transition-all duration-300",
                          i === picksClamped ? "w-8 bg-[#0A1220]" : "w-[5px] bg-slate-300 hover:bg-slate-400",
                        )}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-black tabular-nums text-slate-400">
                    {picksClamped + 1} <span className="text-slate-300">/</span> {picksPages}
                  </span>
                </div>
              )}

              {/* ── Quick-access strip (static) ── */}
              <Reveal direction="up" delay={120}>
                <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-3">
                  {[
                    { to: "/offers",     Icon: Star,        labelAr: "العروض",   labelEn: "Offers",     subAr: "أحدث الخصومات", subEn: "Latest deals" },
                    { to: "/categories", Icon: ShoppingBag, labelAr: "الأقسام",  labelEn: "Categories", subAr: "تصفح بالقسم",   subEn: "By category"  },
                    { to: "/products",   Icon: Zap,         labelAr: "تصفح الكل", labelEn: "Browse All", subAr: "كل المنتجات",   subEn: "Full catalog" },
                  ].map(({ to, Icon, labelAr, labelEn, subAr, subEn }) => (
                    <Link key={labelEn} to={to}
                      className={cn(
                        "group flex items-center justify-center gap-3 rounded-2xl border-2 border-[#0A1220] bg-white px-4 py-3.5 text-center shadow-[0_2px_10px_rgba(10,18,32,0.05)] transition-all duration-200 hover:bg-[#0A1220] hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(10,18,32,0.20)]",
                        isRtl && "flex-row-reverse",
                      )}>
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0A1220] transition-colors duration-200 group-hover:bg-white/[0.12]">
                        <Icon className="h-4 w-4 text-white" />
                      </div>
                      <div className={isRtl ? "text-right" : "text-left"}>
                        <p className="text-[12px] font-black text-[#0A1220] transition-colors duration-200 group-hover:text-white">
                          {isRtl ? labelAr : labelEn}
                        </p>
                        <p className="text-[9.5px] font-semibold text-slate-400 transition-colors duration-200 group-hover:text-white/45">
                          {isRtl ? subAr : subEn}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              </Reveal>
            </>
          ) : (
            <div className="flex h-48 items-center justify-center rounded-3xl border-2 border-dashed border-slate-200 bg-white">
              <PackageSearch className="h-8 w-8 text-slate-300" />
            </div>
          )}

        </div>
      </section>


      {/* ══════════════════════════════════════════
          4. CATALOG PICKS — category-filtered daily grid
      ══════════════════════════════════════════ */}
      {featuredProducts.length > 0 && (
        <section className="bg-[#F7FAFB] py-14 sm:py-20">
          <div className="page-section">
            <Reveal direction="up">
              <DailyPicksSection products={featuredProducts} lang={lang} isLoading={isLoading} />
            </Reveal>
          </div>
        </section>
      )}


      {/* ══════════════════════════════════════════
          5. STATS BAND — dark navy editorial
      ══════════════════════════════════════════ */}
      <section className="bg-[#0A1220] py-16 sm:py-24">
        <div className="page-section">

          <Reveal direction="up">
            <div className="mb-12 text-center">
              <p className="text-[10.5px] font-black uppercase tracking-[0.24em] text-[#0E7E74]">
                {isRtl ? "لماذا نحن" : `Why ${getMerchantBrandName("en")}`}
              </p>
              <h2
                className="mt-3 font-bold text-white"
                style={{
                  fontSize: "clamp(1.8rem, 3.5vw, 3rem)",
                  lineHeight: 1.1,
                  ...(isRtl ? {} : { fontFamily: "var(--font-serif)" }),
                }}
              >
                {isRtl ? "الجودة والثقة في كل خطوة" : "Quality & Trust at Every Step"}
              </h2>
            </div>
          </Reveal>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { Icon: ShoppingBag, stat: "8,000+", labelAr: "منتج متاح",      labelEn: "Products in stock",  descAr: "أدوية ومستلزمات", descEn: "Medicines & supplies" },
              { Icon: MapPin,      stat: "5",       labelAr: "فروع القاهرة",   labelEn: "Cairo branches",     descAr: "في أرجاء القاهرة",descEn: "Across Greater Cairo" },
              { Icon: ShieldCheck, stat: "100%",    labelAr: "أدوية أصلية",   labelEn: "Genuine meds",       descAr: "معتمدة ومضمونة",  descEn: "Certified & verified" },
              { Icon: Truck,       stat: "24h",     labelAr: "توصيل سريع",    labelEn: "Fast delivery",      descAr: "لباب البيت",       descEn: "Door-to-door Cairo"   },
            ].map(({ Icon, stat, labelAr, labelEn, descAr, descEn }, i) => (
              <Reveal key={labelEn} direction="up" delay={i * 90}>
                <div className="group flex flex-col items-center rounded-2xl border border-white/[0.08] bg-white/[0.04] p-8 text-center transition-all duration-300 hover:border-[#0E7E74]/40 hover:bg-white/[0.07]">
                  <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/[0.10] bg-white/[0.07] transition-colors group-hover:bg-[#0E7E74]/20">
                    <Icon className="h-5 w-5 text-[#2DD4C0]" />
                  </div>
                  <p
                    className="leading-none text-white"
                    style={{
                      fontFamily: "var(--font-serif)",
                      fontSize: "clamp(2.4rem, 5vw, 3.5rem)",
                      fontWeight: 700,
                    }}
                  >{stat}</p>
                  <p className="mt-3 text-[13px] font-black text-white/85">{isRtl ? labelAr : labelEn}</p>
                  <p className="mt-1 text-[11px] font-medium text-white/50">{isRtl ? descAr : descEn}</p>
                </div>
              </Reveal>
            ))}
          </div>

        </div>
      </section>


      {/* ══════════════════════════════════════════
          6. TRUST CARDS + CTA
      ══════════════════════════════════════════ */}
      <section className="bg-white py-16 sm:py-24">
        <div className="page-section">

          <Reveal direction="up">
            <div className="mb-10 text-center">
              <p className="text-[10.5px] font-black uppercase tracking-[0.22em] text-slate-400">
                {isRtl ? "ماذا نقدم لك" : "What we offer"}
              </p>
              <h2
                className="mt-3 font-bold text-[#0A1220]"
                style={{
                  fontSize: "clamp(1.7rem, 3.5vw, 2.8rem)",
                  lineHeight: 1.1,
                  ...(isRtl ? {} : { fontFamily: "var(--font-serif)" }),
                }}
              >
                {isRtl ? "تجربة تسوق متكاملة" : "A Complete Pharmacy Experience"}
              </h2>
            </div>
          </Reveal>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { Icon: Truck,       stat: "24h",  titleAr: "توصيل سريع",   titleEn: "Fast Delivery",     descAr: "لباب البيت في القاهرة",  descEn: "Door-to-door, Cairo"    },
              { Icon: ShieldCheck, stat: "100%", titleAr: "أدوية أصلية",  titleEn: "Genuine Meds",      descAr: "معتمدة ومضمونة",         descEn: "Certified & verified"   },
              { Icon: MapPin,      stat: "5",    titleAr: "فروع القاهرة", titleEn: "Cairo Branches",    descAr: "في أرجاء القاهرة",       descEn: "Across Cairo"           },
              { Icon: Clock3,      stat: "24/7", titleAr: "دعم متواصل",   titleEn: "Always-on Support", descAr: serviceHours,              descEn: serviceHours             },
            ].map(({ Icon, stat, titleAr, titleEn, descAr, descEn }, i) => (
              <Reveal key={titleEn} direction="up" delay={i * 70}>
                <div className="group flex flex-col items-center overflow-hidden rounded-2xl border-2 border-[#0A1220] bg-white p-7 text-center transition-all duration-200 hover:bg-[#0A1220] hover:-translate-y-1 hover:shadow-[0_16px_40px_rgba(10,18,32,0.22)]">
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#0A1220] transition-colors group-hover:bg-white/[0.12]">
                    <Icon className="h-5 w-5 text-white" />
                  </div>
                  <p
                    className="leading-none text-[#0A1220] transition-colors group-hover:text-white"
                    style={{
                      fontFamily: "var(--font-serif)",
                      fontSize: "clamp(2rem, 4vw, 2.8rem)",
                      fontWeight: 700,
                    }}
                  >{stat}</p>
                  <p className="mt-3 text-[12px] font-black text-[#0A1220] transition-colors group-hover:text-white">
                    {isRtl ? titleAr : titleEn}
                  </p>
                  <p className="mt-1 text-[10.5px] font-medium text-slate-400 transition-colors group-hover:text-white/55">
                    {isRtl ? descAr : descEn}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>

          {/* CTA Banner */}
          <Reveal direction="up" delay={200}>
            <div className="relative mt-12 overflow-hidden rounded-3xl bg-[#0A1220] p-10 sm:p-14">
              {/* dot texture */}
              <div aria-hidden className="pointer-events-none absolute inset-0"
                style={{
                  backgroundImage: "radial-gradient(circle, rgba(255,255,255,0.055) 1px, transparent 1px)",
                  backgroundSize: "26px 26px",
                }} />
              {/* teal glow right */}
              <div aria-hidden className="pointer-events-none absolute inset-0"
                style={{ background: "radial-gradient(ellipse 55% 80% at 90% 50%, rgba(14,126,116,0.20), transparent)" }} />

              <div className={cn(
                "relative z-10 flex flex-col gap-7 sm:flex-row sm:items-center sm:justify-between",
                isRtl && "sm:flex-row-reverse",
              )}>
                <div className={isRtl ? "text-right" : "text-left"}>
                  <p className="text-[11px] font-black uppercase tracking-[0.2em] text-[#2DD4C0]">
                    {isRtl ? "ابدأ الآن" : "Get started"}
                  </p>
                  <p
                    className="mt-2 font-bold text-white"
                    style={{
                      fontSize: "clamp(1.6rem, 3vw, 2.4rem)",
                      lineHeight: 1.12,
                      ...(isRtl ? {} : { fontFamily: "var(--font-serif)" }),
                    }}
                  >
                    {isRtl ? "ابدأ التسوق الآن" : "Start Shopping Today"}
                  </p>
                  <p className="mt-2 text-[13px] font-medium text-white/55">
                    {isRtl
                      ? `${primaryLocation.fullNameAr} — ${primaryLocation.hoursAr}`
                      : `${primaryLocation.fullNameEn} — ${primaryLocation.hoursEn}`}
                  </p>
                </div>
                <div className="flex shrink-0 gap-3">
                  <Link to="/products"
                    className={cn("inline-flex h-12 items-center gap-2 rounded-xl bg-white px-8 text-[13px] font-black text-[#0A1220] shadow-[0_8px_28px_rgba(255,255,255,0.15)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_36px_rgba(255,255,255,0.22)]", isRtl && "flex-row-reverse")}>
                    {isRtl ? "تسوق الآن" : "Shop now"}
                    <ArrowRight className={cn("h-4 w-4", isRtl && "rotate-180")} />
                  </Link>
                  <Link to="/contact"
                    className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/20 bg-white/[0.08] px-7 text-[13px] font-black text-white backdrop-blur-sm transition-all duration-200 hover:bg-white/[0.14] hover:-translate-y-0.5">
                    {isRtl ? "تواصل معنا" : "Contact us"}
                  </Link>
                </div>
              </div>
            </div>
          </Reveal>

        </div>
      </section>

    </div>
  );
}
