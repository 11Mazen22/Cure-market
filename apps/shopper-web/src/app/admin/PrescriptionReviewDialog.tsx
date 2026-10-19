import { useEffect, useState } from "react";
import { CheckCircle2, FileText, Loader2, ShieldAlert, Upload, X, XCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { cn } from "../components/UI";
import { toast } from "sonner";

export interface ReviewDialogDetailRow {
  label: string;
  value: string;
}

export interface ReviewDialogEditableField {
  key: string;
  label: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}

export interface ReviewDialogTarget {
  title: string;
  subtitle: string;
  detailRows: ReviewDialogDetailRow[];
  /** Editable in-dialog inputs, shown above the read-only detail rows —
   *  used for scanned prescriptions, which have no OCR: the reviewer reads
   *  the image and types in what they see rather than just confirming
   *  data that was never extracted in the first place. */
  editableFields?: ReviewDialogEditableField[];
  /** Extra warning shown for controlled substances / WhatsApp-source rows. */
  warning?: string;
  /** Signed URL for the private prescription image bucket */
  imageUrl?: string | null;
  imageLoading?: boolean;
  imageError?: string;
  imageMetadata?: string;
  onImageError?: () => void;
  onImageRetry?: () => void;
  onImageReplace?: (file: File) => Promise<void>;
}

interface PrescriptionReviewDialogProps {
  open: boolean;
  onClose: () => void;
  target: ReviewDialogTarget | null;
  onApprove: (adminNotes?: string) => Promise<void>;
  onReject: (rejectionReason: string, adminNotes?: string) => Promise<void>;
  lang: "ar" | "en";
}

export default function PrescriptionReviewDialog({
  open,
  onClose,
  target,
  onApprove,
  onReject,
  lang,
}: PrescriptionReviewDialogProps) {
  const isArabic = lang === "ar";
  const [mode, setMode] = useState<"idle" | "rejecting">("idle");
  const [adminNotes, setAdminNotes] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [rejectionReasonError, setRejectionReasonError] = useState("");
  const [loading, setLoading] = useState(false);
  const [replacingImage, setReplacingImage] = useState(false);

  useEffect(() => {
    if (!open) {
      setMode("idle");
      setAdminNotes("");
      setRejectionReason("");
      setRejectionReasonError("");
    }
  }, [open]);

  if (!target) return null;

  const handleApprove = async () => {
    setLoading(true);
    try {
      await onApprove(adminNotes.trim() || undefined);
      toast.success(isArabic ? "تمت الموافقة بنجاح" : "Approved successfully");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to approve");
    } finally {
      setLoading(false);
    }
  };

  const handleReject = async () => {
    if (!rejectionReason.trim()) {
      setRejectionReasonError(isArabic ? "يرجى كتابة سبب الرفض" : "Please provide a rejection reason");
      toast.error(isArabic ? "يرجى كتابة سبب الرفض" : "Please provide a rejection reason");
      return;
    }
    setRejectionReasonError("");
    setLoading(true);
    try {
      await onReject(rejectionReason.trim(), adminNotes.trim() || undefined);
      toast.success(isArabic ? "تم الرفض" : "Rejected");
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reject");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-100">
              <FileText className="h-5 w-5 text-teal-700" />
            </span>
            <div className="min-w-0">
              <DialogTitle className="truncate text-lg font-black text-slate-900">
                {target.title}
              </DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-sm text-slate-500">
                {target.subtitle}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-5 pt-2">
          {target.warning && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <p className="text-sm font-medium text-amber-800">{target.warning}</p>
            </div>
          )}

          {/* Prescription Image */}
          {(target.imageUrl || target.imageLoading || target.imageError) && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 flex min-h-[220px] items-center justify-center">
              {target.imageLoading ? (
                <div className="flex flex-col items-center gap-2 py-10 text-slate-500">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <p className="text-sm font-medium">{isArabic ? "جاري تحميل صورة الوصفة…" : "Loading prescription image…"}</p>
                </div>
              ) : target.imageError ? (
                <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
                  <FileText className="h-8 w-8 text-rose-500" />
                  <p className="text-sm font-bold text-rose-700">
                    {isArabic ? "صورة الوصفة غير متاحة" : "Prescription image unavailable"}
                  </p>
                  <p className="max-w-sm text-xs font-medium text-slate-600">{target.imageError}</p>
                  {target.imageMetadata && <p className="max-w-sm break-all text-[11px] text-slate-500">{target.imageMetadata}</p>}
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {target.onImageRetry && (
                      <button
                        type="button"
                        onClick={target.onImageRetry}
                        className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                      >
                        {isArabic ? "إعادة الفحص" : "Check again"}
                      </button>
                    )}
                    {target.onImageReplace && (
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-teal-700 px-3 py-2 text-xs font-bold text-white hover:bg-teal-800">
                        {replacingImage ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                        {isArabic ? "رفع نسخة بديلة" : "Upload replacement"}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                          className="sr-only"
                          disabled={replacingImage}
                          onChange={async (event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (!file) return;
                            setReplacingImage(true);
                            try {
                              await target.onImageReplace?.(file);
                              toast.success(isArabic ? "تم استبدال صورة الوصفة" : "Prescription image replaced");
                            } catch (error) {
                              toast.error(error instanceof Error ? error.message : "Image replacement failed");
                            } finally {
                              setReplacingImage(false);
                            }
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
              ) : target.imageUrl ? (
                <img
                  src={target.imageUrl}
                  alt="Prescription"
                  className="max-h-[400px] w-full object-contain"
                  onError={target.onImageError}
                />
              ) : null}
            </div>
          )}

          {/* Editable fields — read the image, record what it actually says */}
          {target.editableFields && target.editableFields.length > 0 && (
            <div className="grid gap-3 rounded-xl border border-teal-200 bg-teal-50/40 p-4">
              {target.editableFields.map((field) => (
                <div key={field.key}>
                  <label className="mb-1 block text-xs font-bold text-slate-600">
                    {field.label}
                  </label>
                  <input
                    type="text"
                    value={field.value}
                    onChange={(e) => field.onChange(e.target.value)}
                    placeholder={field.placeholder}
                    dir="auto"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
                  />
                </div>
              ))}
            </div>
          )}

          {/* Detail rows */}
          <div className="grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            {target.detailRows.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-slate-500">{row.label}</span>
                <span className="truncate font-bold text-slate-800" dir="auto">{row.value}</span>
              </div>
            ))}
          </div>

          {/* Admin notes — always available */}
          <div>
            <label className="mb-1.5 block text-sm font-bold text-slate-800">
              {isArabic ? "ملاحظات داخلية (اختياري)" : "Internal Notes (optional)"}
            </label>
            <textarea
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              rows={2}
              placeholder={isArabic ? "ملاحظات للفريق فقط…" : "Notes for the team only…"}
              className="w-full resize-none rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-teal-400 focus:ring-2 focus:ring-teal-100"
            />
          </div>

          {/* Rejection reason — only when rejecting */}
          {mode === "rejecting" && (
            <div>
              <label className="mb-1.5 block text-sm font-bold text-slate-800">
                {isArabic ? "* سبب الرفض (يظهر للعميل)" : "* Rejection Reason (shown to customer)"}
              </label>
              <textarea
                value={rejectionReason}
                onChange={(e) => {
                  setRejectionReason(e.target.value);
                  if (rejectionReasonError && e.target.value.trim()) setRejectionReasonError("");
                }}
                rows={2}
                placeholder={isArabic ? "مثال: رقم الوصفة غير صحيح…" : "e.g., The Rx number couldn't be verified…"}
                aria-invalid={!!rejectionReasonError}
                className={cn(
                  "w-full resize-none rounded-xl border bg-white p-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:ring-2",
                  rejectionReasonError
                    ? "border-rose-400 focus:border-rose-500 focus:ring-rose-200"
                    : "border-rose-200 focus:border-rose-400 focus:ring-rose-100",
                )}
                autoFocus
              />
              {rejectionReasonError && (
                <p className="mt-1.5 text-xs font-semibold text-rose-600">{rejectionReasonError}</p>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={mode === "rejecting" ? () => setMode("idle") : onClose}
              disabled={loading}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-55"
            >
              <X className="h-4 w-4" />
              {mode === "rejecting" ? (isArabic ? "رجوع" : "Back") : (isArabic ? "إغلاق" : "Close")}
            </button>

            {mode === "idle" && (
              <button
                type="button"
                onClick={() => setMode("rejecting")}
                disabled={loading}
                className={cn(
                  "inline-flex h-10 items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 text-sm font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-55",
                )}
              >
                <XCircle className="h-4 w-4" />
                {isArabic ? "رفض" : "Reject"}
              </button>
            )}

            <button
              type="button"
              onClick={mode === "rejecting" ? handleReject : handleApprove}
              disabled={loading}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-bold text-white shadow-sm transition disabled:opacity-55",
                mode === "rejecting" ? "bg-rose-600 hover:bg-rose-700" : "bg-teal-600 hover:bg-teal-700",
              )}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : mode === "rejecting" ? (
                <XCircle className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {mode === "rejecting" ? (isArabic ? "تأكيد الرفض" : "Confirm Rejection") : (isArabic ? "موافقة" : "Approve")}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
