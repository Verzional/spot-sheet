import { type JSX, useEffect } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";

export type ToastVariant = "success" | "info" | "error";

export interface ToastMessage {
  id: number;
  message: string;
  variant: ToastVariant;
}

export interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
  durationMs?: number;
}

export function Toast({
  toast,
  onDismiss,
  durationMs = 2600,
}: ToastProps): JSX.Element | null {
  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = window.setTimeout(() => {
      onDismiss();
    }, durationMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [toast, durationMs, onDismiss]);

  if (!toast) {
    return null;
  }

  const toneClasses =
    toast.variant === "success"
      ? "border-status-online/40 bg-studio-elevated text-studio-text"
      : toast.variant === "error"
        ? "border-status-error/45 bg-studio-elevated text-status-error"
        : "border-layer-body/40 bg-studio-elevated text-studio-text";

  const Icon =
    toast.variant === "success"
      ? CheckCircle2
      : toast.variant === "error"
        ? AlertCircle
        : Info;

  const iconTone =
    toast.variant === "success"
      ? "text-status-online"
      : toast.variant === "error"
        ? "text-status-error"
        : "text-layer-body";

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed right-3 bottom-14 left-3 z-50 flex justify-center"
    >
      <div
        className={`pointer-events-auto flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-xs shadow-lg ${toneClasses}`}
      >
        <Icon className={`h-3.5 w-3.5 shrink-0 ${iconTone}`} />
        <span className="truncate">{toast.message}</span>
      </div>
    </div>
  );
}
