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
  ArrowDownCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import { listGeminiModels } from "@/lib/tauri";
import {
  DEFAULT_GEMINI_MODEL,
  type AppUpdateInfo,
  type GeminiModelOption,
} from "@/types/cue";

const CUSTOM_MODEL_OPTION = "__custom__";

const OFFICIAL_MODEL_NAMES: Readonly<Record<string, string>> = {
  "gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
  "gemini-4-carbon": "Gemini 4 Carbon",
  "gemini-4-neon": "Gemini 4 Neon",
  "gemini-4-hydrogen": "Gemini 4 Hydrogen",
  "gemini-3.8-flash": "Gemini 3.8 Flash",
  "gemini-3.6-flash": "Gemini 3.6 Flash",
  "gemini-3.1-flash-lite": "Gemini 3.1 Flash-Lite",
  "gemini-3.1-pro-preview": "Gemini 3.1 Pro",
  "gemini-3.1-pro": "Gemini 3.1 Pro",
  "gemini-3-flash-preview": "Gemini 3 Flash",
  "gemini-3-flash": "Gemini 3 Flash",
};

export interface SettingsModalProps {
  isOpen: boolean;
  initialKey: string | null;
  initialModel: string;
  appVersion?: string;
  availableUpdate?: AppUpdateInfo | null;
  checkingUpdate?: boolean;
  installingUpdate?: boolean;
  updateProgress?: number | null;
  onCheckForUpdates?: () => Promise<void>;
  onInstallUpdate?: () => Promise<void>;
  onSave: (settings: { apiKey: string; model: string }) => Promise<void>;
  onClose: () => void;
}

type SettingsTab = "api" | "updates";

export function SettingsModal({
  isOpen,
  initialKey,
  initialModel,
  appVersion = "0.5.0",
  availableUpdate = null,
  checkingUpdate = false,
  installingUpdate = false,
  updateProgress = null,
  onCheckForUpdates,
  onInstallUpdate,
  onSave,
  onClose,
}: SettingsModalProps): JSX.Element | null {
  const [activeTab, setActiveTab] = useState<SettingsTab>("api");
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
            : "Couldn't load models.";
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
    setActiveTab("api");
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
      byId.set(active, {
        id: active,
        display_name: OFFICIAL_MODEL_NAMES[active] ?? active,
      });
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
      setError("Please enter your Gemini API key.");
      return;
    }

    const resolvedModel = (isCustomMode ? customModel : selectedOption).trim();
    if (!resolvedModel) {
      setError("Please choose or enter a model.");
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
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
    >
      <div className="studio-scroll max-h-[90vh] w-full max-w-[336px] overflow-y-auto rounded-xl border border-studio-border-strong bg-studio-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-studio-border px-4 py-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-layer-body" />
            <h2
              id="settings-modal-title"
              className="text-xs font-semibold tracking-wide text-studio-text uppercase"
            >
              Settings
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

        {(onCheckForUpdates || availableUpdate) && (
          <div
            className="flex items-center gap-1 border-b border-studio-border px-4 py-2"
            role="tablist"
            aria-label="Settings sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "api"}
              onClick={() => setActiveTab("api")}
              className={`inline-flex h-7 items-center rounded-md px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-layer-body ${
                activeTab === "api"
                  ? "bg-layer-body/15 text-layer-body"
                  : "text-studio-muted hover:bg-studio-elevated hover:text-studio-text"
              }`}
            >
              Gemini API
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "updates"}
              onClick={() => setActiveTab("updates")}
              className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-layer-body ${
                activeTab === "updates"
                  ? "bg-layer-body/15 text-layer-body"
                  : "text-studio-muted hover:bg-studio-elevated hover:text-studio-text"
              }`}
            >
              <span>Updates</span>
              {availableUpdate && (
                <span
                  aria-label="Update available"
                  className="h-1.5 w-1.5 rounded-full bg-layer-body"
                />
              )}
            </button>
          </div>
        )}

        {activeTab === "api" ? (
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
              <option value={CUSTOM_MODEL_OPTION}>Custom model...</option>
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
                aria-label="Custom Gemini model"
                autoComplete="off"
                spellCheck={false}
                className="h-9 w-full rounded-lg border border-studio-border-strong bg-studio-canvas px-3 font-mono text-xs text-studio-text placeholder:text-studio-subtle focus:border-layer-body focus:outline-none"
              />
            )}

            {modelsError && (
              <p className="text-[11px] leading-snug text-status-error">{modelsError}</p>
            )}

            <p className="text-[11px] leading-relaxed text-studio-subtle">
              Used for Vibe Search and Cue Sheet.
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

          <div className="flex items-center justify-end gap-2 border-t border-studio-border pt-3">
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
        ) : (
          <div className="space-y-3 p-4">
            <div className="space-y-2 rounded-lg border border-studio-border bg-studio-canvas/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-studio-text">
                  SpotSheet
                </span>
                <span className="rounded bg-studio-surface px-1.5 py-0.5 font-mono text-[10px] text-studio-muted">
                  v{appVersion}
                </span>
              </div>
              {availableUpdate ? (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-layer-body">
                    Version {availableUpdate.version} is ready.
                  </p>
                  {availableUpdate.notes && (
                    <p className="studio-scroll max-h-24 overflow-y-auto text-[11px] leading-relaxed whitespace-pre-line text-studio-muted">
                      {availableUpdate.notes}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] leading-relaxed text-studio-subtle">
                  Check if a newer version of SpotSheet is available.
                </p>
              )}
            </div>

            {availableUpdate && onInstallUpdate ? (
              <button
                type="button"
                disabled={installingUpdate}
                onClick={() => {
                  void onInstallUpdate();
                }}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-layer-body px-3 text-xs font-semibold text-studio-canvas transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
              >
                {installingUpdate ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowDownCircle className="h-3.5 w-3.5" />
                )}
                <span>
                  {installingUpdate
                    ? updateProgress !== null
                      ? `Updating ${updateProgress}%...`
                      : "Updating..."
                    : "Update & Restart"}
                </span>
              </button>
            ) : (
              onCheckForUpdates && (
                <button
                  type="button"
                  disabled={checkingUpdate || installingUpdate}
                  onClick={() => {
                    void onCheckForUpdates();
                  }}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-studio-border-strong bg-studio-canvas px-3 text-xs font-medium text-studio-text transition-colors hover:bg-studio-elevated disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-layer-body"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-studio-muted ${checkingUpdate ? "animate-spin text-layer-body" : ""}`}
                  />
                  <span>
                    {checkingUpdate ? "Checking for updates..." : "Check for updates"}
                  </span>
                </button>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}
