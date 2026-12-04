import { type JSX, useEffect } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export type ToastVariant = "success" | "info" | "error";

export interface ToastMessage {
  id: number;
  message: string;
  variant: ToastVariant;
}

export interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
  onOpenSettings?: () => void;
  durationMs?: number;
}

export function Toast({
  toast,
  onDismiss,
  onOpenSettings,
  durationMs,
}: ToastProps): JSX.Element | null {
  const effectiveDurationMs =
    durationMs ?? (toast?.variant === "error" ? 5000 : 2600);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = window.setTimeout(() => {
      onDismiss();
    }, effectiveDurationMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [toast, effectiveDurationMs, onDismiss]);

  if (!toast) {
    return null;
  }

  const isError = toast.variant === "error";
  const showSettingsCta =
    isError &&
    Boolean(onOpenSettings) &&
    toast.message.toLowerCase().includes("settings");

  const toneClasses =
    toast.variant === "success"
      ? "border-status-online/40 bg-studio-elevated text-studio-text"
      : isError
        ? "border-status-error/45 bg-studio-elevated text-status-error"
        : "border-layer-body/40 bg-studio-elevated text-studio-text";

  const Icon =
    toast.variant === "success"
      ? CheckCircle2
      : isError
        ? AlertCircle
        : Info;

  const iconTone =
    toast.variant === "success"
      ? "text-status-online"
      : isError
        ? "text-status-error"
        : "text-layer-body";

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      className="pointer-events-none fixed right-3 bottom-14 left-3 z-50 flex justify-center"
    >
      <div
        className={`pointer-events-auto flex max-w-full shadow-lg ${toneClasses} ${
          isError
            ? "w-full items-start gap-2 rounded-xl border px-3 py-2"
            : "items-center gap-2 rounded-full border py-1.5 pr-1.5 pl-3 text-xs"
        }`}
      >
        <Icon
          className={`h-3.5 w-3.5 shrink-0 ${isError ? "mt-0.5" : ""} ${iconTone}`}
        />
        <span
          className={
            isError
              ? "line-clamp-3 min-w-0 flex-1 text-[11px] leading-snug"
              : "min-w-0 truncate"
          }
        >
          {toast.message}
        </span>
        {showSettingsCta && onOpenSettings && (
          <button
            type="button"
            onClick={() => {
              onDismiss();
              onOpenSettings();
            }}
            className="shrink-0 rounded border border-status-error/40 bg-studio-canvas px-2 py-0.5 text-[10px] font-medium text-studio-text transition-colors hover:bg-studio-surface focus-visible:outline-2 focus-visible:outline-layer-body"
          >
            Settings
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          title="Dismiss"
          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-studio-muted transition-colors hover:bg-studio-canvas/60 hover:text-studio-text focus-visible:outline-2 focus-visible:outline-layer-body"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
