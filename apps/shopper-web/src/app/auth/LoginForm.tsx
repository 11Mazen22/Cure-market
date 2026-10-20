import { zodResolver } from "@hookform/resolvers/zod";
import { motion } from "framer-motion";
import { Eye, EyeOff, Loader2, LockKeyhole, LogIn, Mail } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "../../hooks/useAuth";
import { useLanguage } from "../../contexts/LanguageContext";
import { AccountInactiveError, AccountSuspendedError, EmailNotConfirmedError } from "../../contexts/AuthContext";
import { cn } from "../components/UI";
import { createLoginSchema, type LoginFormValues } from "./authSchemas";
import { AuthDivider, GoogleButton } from "./GoogleButton";

const TEAL = "#0E7E74";

type LoginFormProps = {
  defaultEmail?: string;
  from?: string;
  registrationComplete?: boolean;
};

export default function LoginForm({
  defaultEmail = "",
  from = "",
  registrationComplete = false,
}: LoginFormProps) {
  const { login, resendConfirmation } = useAuth();
  const { lang }      = useLanguage();
  const navigate      = useNavigate();
  const isArabic      = lang === "ar";
  const schema        = useMemo(() => createLoginSchema(lang), [lang]);
  const [showPwd, setShowPwd] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [resendBusy, setResendBusy] = useState(false);
  const [credentialHint, setCredentialHint] = useState(false);

  const form = useForm<LoginFormValues>({
    resolver:      zodResolver(schema),
    defaultValues: { email: defaultEmail, password: "" },
  });

  useEffect(() => {
    form.reset({ email: defaultEmail, password: "" });
  }, [defaultEmail, form]);

  const isSubmitting = form.formState.isSubmitting;
  const rootError    = form.formState.errors.root?.message;

  const handleResend = async (email: string) => {
    if (!email.trim()) return;
    setResendBusy(true);
    try {
      await resendConfirmation(email);
      toast.success(
        isArabic
          ? "أُعيد إرسال رسالة التأكيد. راجع بريدك (ومجلد الرسائل غير المرغوب فيها)."
          : "Confirmation email sent again. Check your inbox and spam folder.",
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : "";
      toast.error(
        /rate limit|too many/i.test(msg)
          ? (isArabic
              ? "تم إرسال رسائل كثيرة مؤخرًا. انتظر قليلًا ثم حاول مجددًا."
              : "Too many emails were sent recently. Please wait a moment and try again.")
          : (isArabic
              ? "تعذّر إرسال رسالة التأكيد الآن. حاول بعد قليل."
              : "Couldn't send the confirmation email right now. Please try again shortly."),
      );
    } finally {
      setResendBusy(false);
    }
  };

  const onSubmit = form.handleSubmit(async (values) => {
    setCredentialHint(false);
    setConfirmationEmail("");
    try {
      const result = await login({ email: values.email, password: values.password });
      toast.success(isArabic ? "تم تسجيل الدخول بنجاح." : "Signed in successfully.");
      const role = result.user?.role;
      const dest =
        role === "admin" || role === "manager" || role === "pharmacist" ? "/admin" :
        role === "driver" ? "/driver" : "/";
      navigate(from.trim() || dest, { replace: true });
    } catch (error) {
      if (error instanceof EmailNotConfirmedError) {
        setConfirmationEmail(error.email || values.email);
        const msg = isArabic
          ? "يجب تأكيد بريدك الإلكتروني قبل تسجيل الدخول."
          : "Please confirm your email address before signing in.";
        form.setError("root", { message: msg });
        return;
      }
      if (error instanceof AccountSuspendedError) {
        navigate("/suspended", { state: error.suspensionData, replace: true });
        return;
      }
      if (error instanceof AccountInactiveError) {
        const msg = isArabic
          ? "هذا الحساب غير نشط. تواصل مع الدعم إذا كنت تعتقد أن هذا خطأ."
          : "This account has been deactivated. Contact support if you think this is a mistake.";
        form.setError("root", { message: msg });
        return;
      }
      const message = error instanceof Error
        ? error.message
        : isArabic ? "تعذر تسجيل الدخول الآن." : "Unable to sign in right now.";
      setCredentialHint(/invalid email or password/i.test(message));
      form.setError("root", { message });
      toast.error(message);
    }
  });

  return (
    <form onSubmit={onSubmit} className="space-y-4">

      {/* Google sign-in */}
      <GoogleButton label={isArabic ? "المتابعة باستخدام Google" : "Continue with Google"} />
      <AuthDivider label={isArabic ? "أو بالبريد الإلكتروني" : "or with email"} />

      {/* Registration-complete banner */}
      {registrationComplete && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          <p>
            {isArabic
              ? "تم إنشاء الحساب — راجع بريدك الإلكتروني ثم سجل الدخول."
              : "Account created — check your email, then sign in below."}
          </p>
          {defaultEmail ? (
            <button
              type="button"
              onClick={() => handleResend(defaultEmail)}
              disabled={resendBusy}
              className="mt-2 text-xs font-bold text-emerald-900 underline decoration-emerald-400 underline-offset-2 disabled:opacity-50"
            >
              {resendBusy
                ? (isArabic ? "جارٍ الإرسال…" : "Sending…")
                : (isArabic ? "لم تصلك الرسالة؟ أعد إرسالها" : "Didn't get it? Resend the email")}
            </button>
          ) : null}
        </div>
      )}

      {/* Email-prefill note (no registration) */}
      {defaultEmail && !registrationComplete && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-semibold text-slate-700">
          {isArabic
            ? "إذا أكدت بريدك للتو، يمكنك المتابعة بنفس البريد هنا."
            : "If you just confirmed your email, continue with the same address."}
        </div>
      )}

      {/* Root error */}
      {rootError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          {rootError}
        </div>
      )}

      {/* Invalid-credentials hint: Google-only accounts and forgotten passwords
          are by far the most common causes, and the generic Supabase error
          gives the user no way to tell them apart. */}
      {credentialHint && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium leading-6 text-amber-900">
          {isArabic
            ? "إذا أنشأت هذا الحساب عبر Google، فاستخدم زر «المتابعة باستخدام Google» بالأعلى. وإذا كان لديك حساب بكلمة مرور، فاستخدم «نسيت كلمة المرور؟»."
            : "If you created this account with Google, use “Continue with Google” above. If you have a password account, use “Forgot password?” to reset it."}
        </div>
      )}

      {/* Email-not-confirmed: resend without leaving the page */}
      {confirmationEmail && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-900">
          <p>
            {isArabic
              ? "لم يصلك رابط التأكيد؟ يمكنك إعادة إرساله الآن."
              : "Didn't receive the confirmation link? You can resend it now."}
          </p>
          <button
            type="button"
            onClick={() => handleResend(confirmationEmail)}
            disabled={resendBusy}
            className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold underline decoration-teal-400 underline-offset-2 disabled:opacity-50"
          >
            {resendBusy
              ? (isArabic ? "جارٍ الإرسال…" : "Sending…")
              : (isArabic ? "إعادة إرسال رسالة التأكيد" : "Resend confirmation email")}
          </button>
        </div>
      )}

      {/* Email field */}
      <AuthField
        error={form.formState.errors.email?.message}
        icon={Mail}
        isArabic={isArabic}
        label={isArabic ? "البريد الإلكتروني" : "Email"}
      >
        <input
          type="email"
          autoComplete="email"
          dir="ltr"
          placeholder="name@example.com"
          className={inputClass(Boolean(form.formState.errors.email))}
          {...form.register("email")}
        />
      </AuthField>

      {/* Password field */}
      <AuthField
        error={form.formState.errors.password?.message}
        icon={LockKeyhole}
        isArabic={isArabic}
        label={isArabic ? "كلمة المرور" : "Password"}
        labelEnd={
          <Link
            to="/forgot-password"
            tabIndex={-1}
            className="text-xs font-bold transition-colors hover:underline"
            style={{ color: TEAL }}
          >
            {isArabic ? "نسيت كلمة المرور؟" : "Forgot password?"}
          </Link>
        }
        end={
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShowPwd((v) => !v)}
            className="text-slate-400 transition-colors hover:text-slate-700"
            aria-label={showPwd ? (isArabic ? "إخفاء" : "Hide password") : (isArabic ? "إظهار" : "Show password")}
          >
            {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        }
      >
        <input
          type={showPwd ? "text" : "password"}
          autoComplete="current-password"
          dir="ltr"
          placeholder="••••••••"
          className={inputClass(Boolean(form.formState.errors.password), true)}
          {...form.register("password")}
        />
      </AuthField>

      {/* Submit */}
      <motion.button
        type="submit"
        whileTap={{ scale: 0.98 }}
        disabled={isSubmitting}
        className="mt-2 inline-flex h-[52px] w-full items-center justify-center gap-2.5 rounded-xl text-[15px] font-bold text-white shadow-[0_6px_20px_rgba(14,126,116,0.35)] transition-all hover:shadow-[0_8px_24px_rgba(14,126,116,0.45)] hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-55"
        style={{ background: "linear-gradient(135deg, #0E7E74 0%, #0d6b62 100%)" }}
      >
        {isSubmitting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <>
            <LogIn className="h-4 w-4" />
            {isArabic ? "تسجيل الدخول" : "Sign in"}
          </>
        )}
      </motion.button>

      {/* Link to register */}
      <p className="text-center text-sm font-semibold text-slate-500">
        {isArabic ? "ليس لديك حساب؟" : "No account yet?"}{" "}
        <Link
          to="/login?tab=register"
          state={from ? { from } : undefined}
          className="font-bold transition-colors hover:underline"
          style={{ color: TEAL }}
        >
          {isArabic ? "إنشاء حساب" : "Create one"}
        </Link>
      </p>
    </form>
  );
}

/* ── Shared field wrapper ──────────────────────────────────────────────── */

function AuthField({
  children,
  className,
  end,
  error,
  icon: Icon,
  isArabic,
  label,
  labelEnd,
}: {
  children: ReactNode;
  className?: string;
  end?: ReactNode;
  error?: string;
  icon: typeof Mail;
  isArabic: boolean;
  label: string;
  labelEnd?: ReactNode;
}) {
  return (
    <label className={cn("grid gap-1.5", className)}>
      <span className="flex items-center justify-between">
        <span className="text-sm font-bold text-slate-700">{label}</span>
        {labelEnd}
      </span>
      <div className="relative">
        <Icon
          className={cn(
            "pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400",
            isArabic ? "right-3.5" : "left-3.5",
          )}
        />
        {children}
        {end ? (
          <div
            className={cn(
              "absolute top-1/2 -translate-y-1/2",
              isArabic ? "left-3.5" : "right-3.5",
            )}
          >
            {end}
          </div>
        ) : null}
      </div>
      {error ? (
        <span className="text-xs font-semibold text-rose-600">{error}</span>
      ) : null}
    </label>
  );
}

/* ── Input class helper ────────────────────────────────────────────────── */

function inputClass(hasError: boolean, hasEnd = false): string {
  return cn(
    "h-12 w-full rounded-xl border bg-slate-50/60 ps-11 text-sm font-semibold text-slate-900 outline-none transition-all",
    "shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)] placeholder:text-slate-400",
    "focus:bg-white focus:shadow-[0_0_0_0px_transparent]",
    hasEnd ? "pe-11" : "pe-4",
    hasError
      ? "border-rose-300 focus:border-rose-400 focus:ring-4 focus:ring-rose-50/70"
      : "border-slate-200 focus:border-teal-400 focus:ring-4 focus:ring-teal-50",
  );
}
