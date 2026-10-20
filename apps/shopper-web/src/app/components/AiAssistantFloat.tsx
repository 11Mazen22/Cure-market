/**
 * AiAssistantFloat — the shopper-facing AI assistant entry point.
 *
 * A floating button (bottom corner, opposite the mobile cart bubble) that
 * opens a compact chat panel. Every turn is answered by the `ai-gateway`
 * Edge Function in Auto mode: the shopper never picks a model, and the
 * browser never touches the AI provider or its key.
 *
 * Safety-by-design (mirrors the server prompts):
 *   • No medical advice, dosages or prescription decisions — the panel
 *     states this up front and the server prompt enforces it.
 *   • Prices/stock/order status can only come from server-side retrieval,
 *     never from the model's imagination.
 *   • Errors are honest and localized; retry restores the message.
 */

import { useEffect, useRef, useState } from "react";
import { Loader2, SendHorizonal, Sparkles, X } from "lucide-react";
import {
  AiAssistantError,
  describeAiError,
  sendAiAssistantMessage,
  type AiChatMessage,
} from "../../services/aiAssistantApi";
import { cn } from "./UI";

const MAX_INPUT_CHARS = 800;

interface AiAssistantFloatProps {
  isArabic: boolean;
  hidden?: boolean;
  /** Merchant display name used in the panel header. */
  merchantName: string;
  /** Optional positioning override for shells with a fixed bottom navigation bar. */
  launcherBottom?: string;
  /** Optional positioning override for the open panel in the same shell. */
  panelBottom?: string;
}

const SUGGESTIONS: { ar: string; en: string }[] = [
  { ar: "إيه مواعيد العمل؟", en: "What are your working hours?" },
  { ar: "عايز أعرف حالة طلبي", en: "Where is my order?" },
  { ar: "عندكم فيتامين سي؟", en: "Do you have vitamin C?" },
];

export function AiAssistantFloat({
  isArabic,
  hidden = false,
  merchantName,
  launcherBottom,
  panelBottom,
}: AiAssistantFloatProps) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const t = (ar: string, en: string) => (isArabic ? ar : en);

  useEffect(() => {
    if (!open) return;
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, busy, open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    const nextMessages: AiChatMessage[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setInput("");
    setBusy(true);
    setError(null);

    try {
      const result = await sendAiAssistantMessage({
        messages: nextMessages.slice(-10),
        locale: isArabic ? "ar" : "en",
        surface: "storefront",
      });
      setMessages((current) => [...current, { role: "assistant", content: result.reply }]);
    } catch (thrown) {
      // Keep the conversation honest: withdraw the un-answered turn and put
      // the text back so retry is a single tap, never a retype.
      setMessages((current) => current.slice(0, -1));
      setInput(trimmed);
      const retryAfter = thrown instanceof AiAssistantError ? thrown.retryAfterMs : null;
      const base = describeAiError(thrown, isArabic ? "ar" : "en");
      const seconds = retryAfter && retryAfter > 1000 ? Math.ceil(retryAfter / 1000) : null;
      setError(seconds ? t(`${base} (بعد ${seconds} ثانية)`, `${base} (${seconds}s)`) : base);
    } finally {
      setBusy(false);
    }
  }

  if (hidden) return null;

  return (
    <>
      {/* ── Floating launcher ─────────────────────────────────────────────── */}
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={t("المساعد الذكي", "AI assistant")}
        aria-expanded={open}
        className={cn(
          "fixed bottom-4 z-[75] inline-flex h-12 items-center gap-2 rounded-full px-4 text-white shadow-[0_16px_36px_rgba(14,126,116,0.38)] transition-all hover:shadow-[0_20px_44px_rgba(14,126,116,0.5)] active:scale-95 md:bottom-6",
          isArabic ? "left-4 md:left-6" : "right-4 md:right-6",
        )}
        style={{
          background: "linear-gradient(135deg,#0E7E74 0%,#0a5f58 100%)",
          bottom: launcherBottom,
        }}
      >
        {open ? <X className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
        <span className="hidden text-xs font-black sm:inline">
          {t("المساعد الذكي", "AI assistant")}
        </span>
      </button>

      {/* ── Chat panel ────────────────────────────────────────────────────── */}
      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={t("المساعد الذكي", "AI assistant")}
          dir={isArabic ? "rtl" : "ltr"}
          className={cn(
            "fixed bottom-[4.6rem] z-[75] flex w-[min(22.5rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_28px_70px_rgba(2,44,34,0.28)] md:bottom-[5.5rem]",
            isArabic ? "left-4 md:left-6" : "right-4 md:right-6",
          )}
          style={{ height: "min(60vh, 30rem)", bottom: panelBottom }}
        >
          {/* Header */}
          <div
            className="flex items-center gap-3 px-4 py-3 text-white"
            style={{ background: "linear-gradient(135deg,#0E7E74 0%,#0b6a62 55%,#0a5f58 100%)" }}
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/10">
              <Sparkles className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-black">
                {t("المساعد الذكي", "AI assistant")}
              </p>
              <p className="truncate text-[10px] font-semibold text-white/75">
                {merchantName} · {t("تلقائي — أفضل نموذج متاح", "Auto — best available model")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t("إغلاق", "Close")}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-[#f6faf9] px-3.5 py-4">
            {messages.length === 0 && !error && (
              <div className="space-y-3">
                <p className="rounded-xl border border-teal-100 bg-white px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-slate-600">
                  {t(
                    "أهلًا بك! اسألني عن المنتجات، الأسعار، حالة الطلب أو فروع المتجر.",
                    "Welcome! Ask me about products, prices, order status or store branches.",
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion.en}
                      type="button"
                      onClick={() => void send(isArabic ? suggestion.ar : suggestion.en)}
                      className="rounded-full border border-teal-200 bg-white px-3 py-1.5 text-[11.5px] font-bold text-teal-800 transition hover:bg-teal-50"
                    >
                      {isArabic ? suggestion.ar : suggestion.en}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message, index) => (
              <div
                key={`${index}-${message.role}`}
                className={cn("flex", message.role === "user" ? "justify-end" : "justify-start")}
              >
                <p
                  className={cn(
                    "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-[12.5px] font-medium leading-relaxed shadow-sm",
                    message.role === "user"
                      ? "rounded-br-md bg-[#0E7E74] text-white"
                      : "rounded-bl-md border border-slate-200 bg-white text-slate-700",
                  )}
                >
                  {message.content}
                </p>
              </div>
            ))}

            {busy && (
              <div className="flex items-center gap-2 text-[11.5px] font-bold text-teal-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t("جارٍ البحث في بيانات المتجر…", "Searching store data…")}
              </div>
            )}

            {error && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11.5px] font-bold text-amber-800">
                {error}
              </p>
            )}
          </div>

          {/* Composer */}
          <form
            className="border-t border-slate-200 bg-white px-3 pb-2.5 pt-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              void send(input);
            }}
          >
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value.slice(0, MAX_INPUT_CHARS))}
                placeholder={t("اكتب سؤالك هنا…", "Type your question…")}
                aria-label={t("رسالة إلى المساعد", "Message to the assistant")}
                className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-[13px] font-medium text-slate-700 outline-none transition focus:border-teal-400 focus:bg-white focus:ring-2 focus:ring-teal-500/10"
              />
              <button
                type="submit"
                disabled={busy || input.trim().length === 0}
                aria-label={t("إرسال", "Send")}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0E7E74] text-white transition hover:bg-[#0a6b62] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <SendHorizonal className={cn("h-4 w-4", isArabic && "scale-x-[-1]")} />
              </button>
            </div>
            <p className="mt-1.5 text-center text-[9.5px] font-semibold leading-snug text-slate-400">
              {t(
                "بدون تشخيص طبي أو جرعات — أي أمر دوائي تتم مراجعته بواسطة الصيدلي.",
                "No medical advice or dosages — anything medication-related is reviewed by the pharmacist.",
              )}
            </p>
          </form>
        </div>
      )}
    </>
  );
}
