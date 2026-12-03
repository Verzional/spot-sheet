import {
  type FormEvent,
  type JSX,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Search,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { onFocusVibeSearch, translateVibe } from "@/lib/tauri";
import {
  DEFAULT_VIBE_MODE,
  type VibeLayers,
  type VibeMode,
} from "@/types/cue";

export interface VibeSearchBarProps {
  hasApiKey: boolean;
  onSelectQuery: (query: string) => Promise<void>;
  onOpenSettings: () => void;
}

interface VibeModeOption {
  key: VibeMode;
  label: string;
  description: string;
  placeholder: string;
}

const VIBE_MODE_OPTIONS: readonly VibeModeOption[] = [
  {
    key: "sfx",
    label: "SFX",
    description: "Designed impacts, mechanicals, vehicles, whooshes, and hits",
    placeholder: "Describe a sound (EN / ID)...",
  },
  {
    key: "foley",
    label: "Foley",
    description: "Footsteps, cloth movement, prop handling, and human effort",
    placeholder: "Describe foley / movement (EN / ID)...",
  },
  {
    key: "bg",
    label: "BG",
    description: "Room tones, atmospheres, weather beds, walla, and hums",
    placeholder: "Describe an ambience / room tone (EN / ID)...",
  },
];

const VIBE_LAYER_LABELS: Record<VibeMode, Record<keyof VibeLayers, string>> = {
  sfx: {
    transient: "TRANSIENT / HIT",
    body: "BODY / TEXTURE",
    low_end: "LOW-END / IMPACT",
  },
  foley: {
    transient: "CONTACT / ATTACK",
    body: "MATERIAL / BODY",
    low_end: "MOVEMENT / TAIL",
  },
  bg: {
    transient: "AIR / DETAIL",
    body: "BED / ROOM TONE",
    low_end: "LOW / DRONE",
  },
};

interface LayerGroupConfig {
  key: keyof VibeLayers;
  labelClass: string;
  pillClass: string;
  activePillClass: string;
}

const LAYER_GROUPS: readonly LayerGroupConfig[] = [
  {
    key: "transient",
    labelClass: "text-layer-hit",
    pillClass:
      "border-layer-hit/30 bg-layer-hit/10 text-amber-100 hover:border-layer-hit/60 hover:bg-layer-hit/20",
    activePillClass:
      "border-layer-hit bg-layer-hit/30 text-white",
  },
  {
    key: "body",
    labelClass: "text-layer-body",
    pillClass:
      "border-layer-body/30 bg-layer-body/10 text-sky-100 hover:border-layer-body/60 hover:bg-layer-body/20",
    activePillClass:
      "border-layer-body bg-layer-body/30 text-white",
  },
  {
    key: "low_end",
    labelClass: "text-layer-move",
    pillClass:
      "border-layer-move/30 bg-layer-move/10 text-violet-100 hover:border-layer-move/60 hover:bg-layer-move/20",
    activePillClass:
      "border-layer-move bg-layer-move/30 text-white",
  },
];

export function VibeSearchBar({
  hasApiKey,
  onSelectQuery,
  onOpenSettings,
}: VibeSearchBarProps): JSX.Element {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<VibeMode>(DEFAULT_VIBE_MODE);
  const [resultMode, setResultMode] = useState<VibeMode>(DEFAULT_VIBE_MODE);
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<VibeLayers | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [activePill, setActivePill] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;

    void onFocusVibeSearch(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }).then((fn) => {
      if (mounted) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    return () => {
      mounted = false;
      unlisten?.();
    };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || loading) {
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const translated = await translateVibe(trimmed, mode);
      setResults(translated);
      setResultMode(mode);
      setCollapsed(false);
      setActivePill(null);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Failed to translate sound vibe.";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const handleClear = (): void => {
    setPrompt("");
    setResults(null);
    setError(null);
    setActivePill(null);
    inputRef.current?.focus();
  };

  const handlePillClick = async (query: string): Promise<void> => {
    setActivePill(query);
    await onSelectQuery(query);
  };

  const showSettingsCta =
    !hasApiKey || (error !== null && error.toLowerCase().includes("settings"));
  const activeModeMeta =
    VIBE_MODE_OPTIONS.find((option) => option.key === mode) ??
    VIBE_MODE_OPTIONS[0];
  const resultLayerLabels = VIBE_LAYER_LABELS[resultMode];

  return (
    <section
      aria-label="Vibe search"
      className="shrink-0 rounded-xl border border-studio-border bg-studio-surface p-2.5"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium text-studio-subtle">
          Mode
        </span>
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label="Vibe search pass mode"
        >
          {VIBE_MODE_OPTIONS.map((option) => {
            const active = mode === option.key;
            return (
              <button
                key={option.key}
                type="button"
                disabled={loading}
                aria-pressed={active}
                onClick={() => setMode(option.key)}
                title={`${option.label}: ${option.description}`}
                className={`inline-flex h-6 items-center rounded-md px-2 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-layer-body ${
                  active
                    ? "bg-layer-body/15 text-layer-body"
                    : "text-studio-subtle hover:bg-studio-elevated hover:text-studio-muted"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
        <div className="relative flex min-w-0 flex-1 items-center">
          {loading ? (
            <Loader2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 animate-spin text-layer-body" />
          ) : (
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-studio-muted" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={prompt}
            onChange={(event) => {
              setPrompt(event.target.value);
              if (error) {
                setError(null);
              }
            }}
            placeholder={activeModeMeta.placeholder}
            aria-label="Describe a sound in English or Indonesian"
            disabled={loading}
            className="h-8 w-full rounded-lg border border-studio-border-strong bg-studio-canvas pr-7 pl-8 text-xs text-studio-text placeholder:text-studio-subtle focus:border-layer-body focus:outline-none disabled:opacity-60"
          />
          {(prompt.length > 0 || results !== null) && !loading && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear vibe search"
              className="absolute right-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-layer-body"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={loading || prompt.trim().length === 0}
          aria-label="Translate vibe to UCS Soundly tags"
          title="Translate to Soundly UCS pills (Enter)"
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg bg-layer-body px-2.5 text-xs font-semibold text-studio-canvas transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>Vibe</span>
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-status-error/30 bg-status-error/10 px-2.5 py-1.5 text-[11px] text-status-error"
        >
          <span className="min-w-0 leading-snug">{error}</span>
          {showSettingsCta && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="shrink-0 rounded border border-status-error/40 bg-studio-canvas px-2 py-0.5 text-[10px] font-medium text-studio-text transition-colors hover:bg-studio-elevated"
            >
              Settings
            </button>
          )}
        </div>
      )}

      {results && (
        <div className="mt-2.5 border-t border-studio-border pt-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-wider text-studio-muted uppercase">
              UCS Soundly Layers
            </span>
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-label={collapsed ? "Expand vibe layers" : "Collapse vibe layers"}
              className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10px] text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text"
            >
              <span>{collapsed ? "Show" : "Hide"}</span>
              {collapsed ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronUp className="h-3 w-3" />
              )}
            </button>
          </div>

          {!collapsed && (
            <div className="space-y-2">
              {LAYER_GROUPS.map((group) => {
                const pills = results[group.key];
                if (pills.length === 0) {
                  return null;
                }
                return (
                  <div key={group.key} className="space-y-1">
                    <p
                      className={`text-[10px] font-semibold tracking-wider uppercase ${group.labelClass}`}
                    >
                      {resultLayerLabels[group.key]}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {pills.map((pill) => {
                        const isActive = activePill === pill;
                        return (
                          <button
                            key={pill}
                            type="button"
                            onClick={() => {
                              void handlePillClick(pill);
                            }}
                            title={`Send "${pill}" to Soundly`}
                            className={`inline-flex min-h-6 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body ${
                              isActive ? group.activePillClass : group.pillClass
                            }`}
                          >
                            <Send className="h-2.5 w-2.5 shrink-0 opacity-75" />
                            <span>{pill}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
