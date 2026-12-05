import {
  type ChangeEvent,
  type ClipboardEvent as ReactClipboardEvent,
  type FormEvent,
  type JSX,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  AudioLines,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  Search,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import {
  type AttachedVibeImage,
  prepareImageBlobForVibe,
  prepareLoadedImageForVibe,
} from "@/lib/image";
import { loadVibeImage, onFocusVibeSearch, translateVibe } from "@/lib/tauri";
import {
  DEFAULT_VIBE_FILTER,
  type VibeFilter,
  type VibeHistoryEntry,
  type VibeLayers,
  type VibePass,
  type VibeResult,
} from "@/types/cue";
import type { ToastVariant } from "@/components/Toast";

export interface VibeSearchBarProps {
  restoredVibe?: { entry: VibeHistoryEntry; nonce: number } | null;
  droppedImage?: { path: string; nonce: number } | null;
  dropHover?: boolean;
  pasteBlocked?: boolean;
  onSelectQuery: (query: string) => Promise<void>;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

function extractClipboardImage(data: DataTransfer | null): File | null {
  if (!data) {
    return null;
  }
  for (const item of Array.from(data.items)) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) {
        return file;
      }
    }
  }
  for (const file of Array.from(data.files)) {
    if (file.type.startsWith("image/")) {
      return file;
    }
  }
  return null;
}

interface VibePassOption {
  key: VibePass;
  label: string;
  description: string;
  badgeClass: string;
}

const VIBE_PASS_OPTIONS: readonly VibePassOption[] = [
  {
    key: "sfx",
    label: "SFX",
    description: "Hard impacts, mechanicals, vehicles, whooshes, and hits",
    badgeClass: "bg-layer-hit/15 text-layer-hit",
  },
  {
    key: "foley",
    label: "Foley",
    description: "Footsteps, cloth movement, prop handling, and human effort",
    badgeClass: "bg-layer-body/15 text-layer-body",
  },
  {
    key: "bg",
    label: "BG",
    description: "Room tones, atmospheres, weather beds, walla, and hums",
    badgeClass: "bg-layer-move/15 text-layer-move",
  },
];

const VIBE_LAYER_LABELS: Record<VibePass, Record<keyof VibeLayers, string>> = {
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

function hasPassTags(layers: VibeLayers): boolean {
  return (
    layers.transient.length > 0 ||
    layers.body.length > 0 ||
    layers.low_end.length > 0
  );
}

export function VibeSearchBar({
  restoredVibe = null,
  droppedImage = null,
  dropHover = false,
  pasteBlocked = false,
  onSelectQuery,
  onNotify,
}: VibeSearchBarProps): JSX.Element {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [filter, setFilter] = useState<VibeFilter>(DEFAULT_VIBE_FILTER);
  const [prompt, setPrompt] = useState("");
  const [attachedImage, setAttachedImage] = useState<AttachedVibeImage | null>(null);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<VibeResult | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [activePill, setActivePill] = useState<string | null>(null);

  const attachImageBlob = useCallback(
    async (blob: Blob, name: string): Promise<void> => {
      try {
        const prepared = await prepareImageBlobForVibe(blob, name);
        setAttachedImage(prepared);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Couldn't load picture.";
        onNotify(message, "error");
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (!restoredVibe) {
      return;
    }
    const { entry } = restoredVibe;
    setPrompt(entry.prompt);
    setAttachedImage(null);
    setResults(entry.results);
    setCollapsed(false);
    setActivePill(null);
    setFilter((prev) => {
      const visibleInCurrent = VIBE_PASS_OPTIONS.some(
        (opt) => prev[opt.key] && hasPassTags(entry.results[opt.key]),
      );
      if (visibleInCurrent) {
        return prev;
      }
      const next: VibeFilter = {
        sfx: hasPassTags(entry.results.sfx),
        foley: hasPassTags(entry.results.foley),
        bg: hasPassTags(entry.results.bg),
      };
      return next.sfx || next.foley || next.bg ? next : DEFAULT_VIBE_FILTER;
    });
  }, [restoredVibe]);

  useEffect(() => {
    if (!droppedImage) {
      return;
    }
    let active = true;
    void loadVibeImage(droppedImage.path)
      .then((loaded) => prepareLoadedImageForVibe(loaded))
      .then((prepared) => {
        if (active) {
          setAttachedImage(prepared);
          inputRef.current?.focus();
        }
      })
      .catch((err: unknown) => {
        if (active) {
          const message =
            err instanceof Error
              ? err.message
              : typeof err === "string"
                ? err
                : "Couldn't load picture.";
          onNotify(message, "error");
        }
      });

    return () => {
      active = false;
    };
  }, [droppedImage, onNotify]);

  useEffect(() => {
    const handleWindowPaste = (event: ClipboardEvent): void => {
      if (pasteBlocked || loading) {
        return;
      }
      const imageFile = extractClipboardImage(event.clipboardData);
      if (!imageFile) {
        return;
      }
      event.preventDefault();
      void attachImageBlob(imageFile, imageFile.name || "Pasted image");
    };

    window.addEventListener("paste", handleWindowPaste);
    return () => {
      window.removeEventListener("paste", handleWindowPaste);
    };
  }, [attachImageBlob, loading, pasteBlocked]);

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
    if ((!trimmed && !attachedImage) || loading) {
      return;
    }

    setLoading(true);
    try {
      const imagePayload = attachedImage
        ? {
            mime_type: attachedImage.mimeType,
            data_base64: attachedImage.dataBase64,
          }
        : null;
      const translated = await translateVibe(trimmed, imagePayload);
      setResults(translated);
      setCollapsed(false);
      setActivePill(null);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Couldn't generate Soundly tags.";
      onNotify(message, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleClear = (): void => {
    setPrompt("");
    setAttachedImage(null);
    setResults(null);
    setActivePill(null);
    inputRef.current?.focus();
  };

  const handleFilePicked = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) {
      return;
    }
    void attachImageBlob(file, file.name || "Picture");
  };

  const handleInputPaste = (
    event: ReactClipboardEvent<HTMLInputElement>,
  ): void => {
    if (loading) {
      return;
    }
    const imageFile = extractClipboardImage(event.clipboardData);
    if (!imageFile) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void attachImageBlob(imageFile, imageFile.name || "Pasted image");
  };

  const handlePillClick = async (pass: VibePass, query: string): Promise<void> => {
    setActivePill(`${pass}:${query}`);
    await onSelectQuery(query);
  };

  const handleToggleFilter = (pass: VibePass): void => {
    setFilter((prev) => {
      const activeCount = Number(prev.sfx) + Number(prev.foley) + Number(prev.bg);
      if (prev[pass] && activeCount <= 1) {
        return prev;
      }
      return { ...prev, [pass]: !prev[pass] };
    });
  };

  const enabledFilterCount =
    Number(filter.sfx) + Number(filter.foley) + Number(filter.bg);
  const visiblePasses = results
    ? VIBE_PASS_OPTIONS.filter(
        (opt) => filter[opt.key] && hasPassTags(results[opt.key]),
      )
    : [];
  const hasClearableContent =
    (prompt.length > 0 || results !== null || attachedImage !== null) && !loading;
  const canSubmit = !loading && (prompt.trim().length > 0 || attachedImage !== null);

  return (
    <section
      aria-label="Vibe search"
      className={`shrink-0 rounded-xl border px-3 pt-2 pb-2.5 transition-colors ${
        dropHover
          ? "border-layer-move bg-layer-move/10"
          : "border-studio-border bg-studio-surface"
      }`}
    >
      <div className="mb-2 flex h-6 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <AudioLines className="h-3.5 w-3.5 shrink-0 text-layer-move" />
          <span className="truncate text-[11px] font-semibold tracking-wider text-studio-muted uppercase">
            Vibe Search
          </span>
        </div>
        <div
          className="flex items-center gap-1"
          role="group"
          aria-label="Vibe search pass filters"
        >
          {VIBE_PASS_OPTIONS.map((option) => {
            const active = filter[option.key];
            const isSoleActive = active && enabledFilterCount <= 1;
            return (
              <button
                key={option.key}
                type="button"
                aria-pressed={active}
                onClick={() => handleToggleFilter(option.key)}
                title={
                  isSoleActive
                    ? "At least one filter must stay active"
                    : `${option.label}: ${option.description}`
                }
                className={`inline-flex h-6 items-center rounded-md px-2 text-[10px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-layer-body ${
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

      <form onSubmit={handleSubmit} className="space-y-2">
        {attachedImage && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-studio-border bg-studio-canvas/70 p-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <img
                src={attachedImage.previewUrl}
                alt={attachedImage.name}
                className="h-9 w-9 shrink-0 rounded object-cover"
              />
              <div className="min-w-0">
                <p className="truncate text-[11px] font-medium text-studio-text">
                  {attachedImage.name}
                </p>
                <p className="truncate text-[10px] text-studio-subtle">
                  Add a hint or click Vibe
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => setAttachedImage(null)}
              aria-label="Remove attached picture"
              title="Remove picture"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-layer-body"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5">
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
              onChange={(event) => setPrompt(event.target.value)}
              onPaste={handleInputPaste}
              placeholder={
                attachedImage
                  ? "Add a hint (optional)..."
                  : "Describe a sound (EN / ID)..."
              }
              aria-label="Describe a sound or attach a picture"
              disabled={loading}
              className={`h-8 w-full rounded-lg border border-studio-border-strong bg-studio-canvas pl-8 text-xs text-studio-text placeholder:text-studio-subtle focus:border-layer-body focus:outline-none disabled:opacity-60 ${
                hasClearableContent ? "pr-14" : "pr-8"
              }`}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFilePicked}
              className="hidden"
            />
            <div className="absolute right-1 flex items-center gap-0.5">
              <button
                type="button"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach a picture"
                title="Attach or paste a picture (Ctrl+V)"
                className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-studio-elevated disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-layer-body ${
                  attachedImage
                    ? "text-layer-move"
                    : "text-studio-muted hover:text-studio-text"
                }`}
              >
                <ImagePlus className="h-3.5 w-3.5" />
              </button>
              {hasClearableContent && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Clear vibe search"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-layer-body"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={!canSubmit}
            aria-label="Find Soundly tags"
            title="Find Soundly tags (Enter)"
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg bg-layer-body px-2.5 text-xs font-semibold text-studio-canvas transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Vibe</span>
          </button>
        </div>
      </form>

      {results && (
        <div className="mt-2.5 border-t border-studio-border pt-2">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-wider text-studio-muted uppercase">
              Soundly Tags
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
            <div className="studio-scroll max-h-[240px] space-y-3 overflow-y-auto pr-0.5">
              {visiblePasses.length === 0 ? (
                <div className="flex items-center justify-between gap-2 py-2 text-[11px] text-studio-subtle">
                  <span>No Soundly tags match your selected passes.</span>
                  <button
                    type="button"
                    onClick={() => setFilter(DEFAULT_VIBE_FILTER)}
                    className="shrink-0 font-medium text-layer-body hover:underline"
                  >
                    Show all
                  </button>
                </div>
              ) : (
                visiblePasses.map((passOption, passIdx) => {
                  const passLayers = results[passOption.key];
                  const layerLabels = VIBE_LAYER_LABELS[passOption.key];
                  return (
                    <div
                      key={passOption.key}
                      className={`space-y-1.5 ${
                        passIdx > 0
                          ? "border-t border-studio-border/60 pt-2.5"
                          : ""
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${passOption.badgeClass}`}
                        >
                          {passOption.label}
                        </span>
                      </div>

                      <div className="space-y-2">
                        {LAYER_GROUPS.map((group) => {
                          const pills = passLayers[group.key];
                          if (pills.length === 0) {
                            return null;
                          }
                          return (
                            <div key={group.key} className="space-y-1">
                              <p
                                className={`text-[10px] font-semibold tracking-wider uppercase ${group.labelClass}`}
                              >
                                {layerLabels[group.key]}
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {pills.map((pill) => {
                                  const isActive =
                                    activePill === `${passOption.key}:${pill}`;
                                  return (
                                    <button
                                      key={`${passOption.key}-${group.key}-${pill}`}
                                      type="button"
                                      onClick={() => {
                                        void handlePillClick(
                                          passOption.key,
                                          pill,
                                        );
                                      }}
                                      title={`Send "${pill}" to Soundly`}
                                      className={`inline-flex min-h-6 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body ${
                                        isActive
                                          ? group.activePillClass
                                          : group.pillClass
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
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
