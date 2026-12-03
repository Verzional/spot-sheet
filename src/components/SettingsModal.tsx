import {
  type FormEvent,
  type JSX,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  X,
} from "lucide-react";
import { listGeminiModels } from "@/lib/tauri";
import {
  DEFAULT_GEMINI_MODEL,
  type GeminiModelOption,
} from "@/types/cue";

const CUSTOM_MODEL_OPTION = "__custom__";

export interface SettingsModalProps {
  isOpen: boolean;
  initialKey: string | null;
  initialModel: string;
  onSave: (settings: { apiKey: string; model: string }) => Promise<void>;
  onClose: () => void;
}

export function SettingsModal({
  isOpen,
  initialKey,
  initialModel,
  onSave,
  onClose,
}: SettingsModalProps): JSX.Element | null {
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [selectedOption, setSelectedOption] = useState(DEFAULT_GEMINI_MODEL);
  const [customModel, setCustomModel] = useState("");
  const [fetchedModels, setFetchedModels] = useState<GeminiModelOption[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastFetchedKeyRef = useRef("");

  const loadModels = useCallback(async (keyCandidate: string | null): Promise<void> => {
    const trimmedKey = keyCandidate?.trim() ?? "";
    if (!trimmedKey) {
      return;
    }

    setLoadingModels(true);
    setModelsError(null);
    try {
      const models = await listGeminiModels(trimmedKey);
      setFetchedModels(models);
      lastFetchedKeyRef.current = trimmedKey;
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Could not fetch Gemini models.";
      setModelsError(message);
    } finally {
      setLoadingModels(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const normalizedInitialModel = initialModel.trim() || DEFAULT_GEMINI_MODEL;
    setApiKeyInput(initialKey ?? "");
    setShowKey(false);
    setSelectedOption(normalizedInitialModel);
    setCustomModel(normalizedInitialModel);
    setModelsError(null);
    setError(null);
    lastFetchedKeyRef.current = "";

    if (initialKey && initialKey.trim().length > 0) {
      void loadModels(initialKey);
    }
  }, [isOpen, initialKey, initialModel, loadModels]);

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

  const modelOptions = useMemo<GeminiModelOption[]>(() => {
    const byId = new Map<string, GeminiModelOption>();
    byId.set(DEFAULT_GEMINI_MODEL, {
      id: DEFAULT_GEMINI_MODEL,
      display_name: "Gemini 3.5 Flash-Lite",
    });

    for (const option of fetchedModels) {
      byId.set(option.id, option);
    }

    const active = initialModel.trim();
    if (active && !byId.has(active)) {
      byId.set(active, { id: active, display_name: active });
    }

    return Array.from(byId.values());
  }, [fetchedModels, initialModel]);

  if (!isOpen) {
    return null;
  }

  const hasSavedKey = Boolean(initialKey && initialKey.trim().length > 0);
  const isCustomMode = selectedOption === CUSTOM_MODEL_OPTION;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmedKey = apiKeyInput.trim();
    if (!trimmedKey) {
      setError("Please enter a valid Gemini API key.");
      return;
    }

    const resolvedModel = (isCustomMode ? customModel : selectedOption).trim();
    if (!resolvedModel) {
      setError("Please select or enter a Gemini model ID.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({ apiKey: trimmedKey, model: resolvedModel });
      onClose();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : typeof err === "string" ? err : "Failed to save settings.";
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
      <div className="studio-scroll max-h-[90vh] w-full max-w-[336px] overflow-y-auto rounded-xl border border-studio-border-strong bg-studio-surface shadow-2xl">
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
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="gemini-api-key-input"
                className="block text-[11px] font-medium text-studio-muted"
              >
                API Key
              </label>
              {hasSavedKey ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-status-online">
                  <CheckCircle2 className="h-3 w-3" />
                  Configured
                </span>
              ) : (
                <span className="text-[10px] font-medium text-layer-hit">
                  Not configured
                </span>
              )}
            </div>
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
                onBlur={() => {
                  const trimmed = apiKeyInput.trim();
                  if (trimmed && trimmed !== lastFetchedKeyRef.current) {
                    void loadModels(trimmed);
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
                className="absolute right-1 inline-flex h-7 w-7 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-layer-body"
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="gemini-model-select"
                className="block text-[11px] font-medium text-studio-muted"
              >
                Model
              </label>
              {loadingModels ? (
                <span className="inline-flex items-center gap-1 text-[10px] text-studio-muted">
                  <Loader2 className="h-3 w-3 animate-spin text-layer-body" />
                  Loading...
                </span>
              ) : (
                modelsError && (
                  <button
                    type="button"
                    onClick={() => {
                      void loadModels(apiKeyInput);
                    }}
                    className="text-[10px] font-medium text-layer-body hover:underline"
                  >
                    Retry
                  </button>
                )
              )}
            </div>

            <select
              id="gemini-model-select"
              value={selectedOption}
              onChange={(event) => {
                const next = event.target.value;
                setSelectedOption(next);
                if (next !== CUSTOM_MODEL_OPTION) {
                  setCustomModel(next);
                }
                if (error) {
                  setError(null);
                }
              }}
              className="h-9 w-full rounded-lg border border-studio-border-strong bg-studio-canvas px-2.5 text-xs text-studio-text focus:border-layer-body focus:outline-none"
            >
              {modelOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.display_name}
                </option>
              ))}
              <option value={CUSTOM_MODEL_OPTION}>Custom model ID...</option>
            </select>

            {isCustomMode && (
              <input
                id="gemini-custom-model-input"
                type="text"
                value={customModel}
                onChange={(event) => {
                  setCustomModel(event.target.value);
                  if (error) {
                    setError(null);
                  }
                }}
                placeholder="e.g. gemini-3.8-flash"
                aria-label="Custom Gemini model ID"
                autoComplete="off"
                spellCheck={false}
                className="h-9 w-full rounded-lg border border-studio-border-strong bg-studio-canvas px-3 font-mono text-xs text-studio-text placeholder:text-studio-subtle focus:border-layer-body focus:outline-none"
              />
            )}

            {modelsError && (
              <p className="text-[11px] leading-snug text-status-error">{modelsError}</p>
            )}

            <p className="text-[11px] leading-relaxed text-studio-subtle">
              Saved locally for Vibe Search and Cue Spotting.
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
              className="h-8 rounded-lg px-3 text-xs font-medium text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-layer-body"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-8 rounded-lg bg-layer-body px-3.5 text-xs font-semibold text-studio-canvas transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
            >
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
