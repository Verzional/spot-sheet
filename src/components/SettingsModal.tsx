import { type FormEvent, type JSX, useEffect, useState } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound, X } from "lucide-react";

export interface SettingsModalProps {
  isOpen: boolean;
  initialKey: string | null;
  onSave: (apiKey: string) => Promise<void>;
  onClose: () => void;
}

export function SettingsModal({
  isOpen,
  initialKey,
  onSave,
  onClose,
}: SettingsModalProps): JSX.Element | null {
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setApiKeyInput(initialKey ?? "");
      setShowKey(false);
      setError(null);
    }
  }, [isOpen, initialKey]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const hasSavedKey = Boolean(initialKey && initialKey.trim().length > 0);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setError("Please enter a valid Gemini API key.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(trimmed);
      onClose();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : typeof err === "string" ? err : "Failed to save API key.";
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-[336px] rounded-xl border border-studio-border-strong bg-studio-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-studio-border px-4 py-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-layer-body" />
            <h2
              id="settings-modal-title"
              className="text-xs font-semibold tracking-wide text-studio-text uppercase"
            >
              Gemini API Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          <div className="flex items-center justify-between rounded-lg border border-studio-border bg-studio-canvas px-3 py-2 text-[11px]">
            <span className="text-studio-muted">Gemini 3.5 Flash Lite Key</span>
            {hasSavedKey ? (
              <span className="inline-flex items-center gap-1 font-medium text-status-online">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Configured
              </span>
            ) : (
              <span className="font-medium text-layer-hit">Not configured</span>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="gemini-api-key-input"
              className="block text-[11px] font-medium text-studio-muted"
            >
              API Key
            </label>
            <div className="relative flex items-center">
              <input
                id="gemini-api-key-input"
                type={showKey ? "text" : "password"}
                value={apiKeyInput}
                onChange={(event) => {
                  setApiKeyInput(event.target.value);
                  if (error) {
                    setError(null);
                  }
                }}
                placeholder="AIza..."
                autoComplete="off"
                spellCheck={false}
                className="h-9 w-full rounded-lg border border-studio-border-strong bg-studio-canvas pr-9 pl-3 font-mono text-xs text-studio-text placeholder:text-studio-subtle focus:border-layer-body focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label={showKey ? "Hide API key" : "Show API key"}
                className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-studio-muted transition-colors hover:text-studio-text focus-visible:outline-2 focus-visible:outline-layer-body"
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <p className="text-[11px] leading-relaxed text-studio-subtle">
              Stored locally in SQLite (<code className="font-mono text-studio-muted">spotdeck.db</code>)
              for Vibe translation and audio spotting.
            </p>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-status-error/30 bg-status-error/10 px-2.5 py-2 text-[11px] text-status-error"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border border-studio-border-strong bg-studio-elevated px-3 text-xs font-medium text-studio-muted transition-colors hover:text-studio-text focus-visible:outline-2 focus-visible:outline-layer-body"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-8 rounded-lg bg-layer-body px-3.5 text-xs font-semibold text-studio-canvas transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
            >
              {saving ? "Saving..." : "Save Key"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
