import type { JSX } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Send,
  Sparkles,
} from "lucide-react";
import { formatTimecode } from "@/hooks/useCueAudio";
import type { Cue, CueLayers, ProjectData } from "@/types/cue";

export interface CueListProps {
  project: ProjectData | null;
  activeCueId: string | null;
  isPlaying: boolean;
  spotting: boolean;
  hasApiKey: boolean;
  onSelectCue: (cueId: string) => void;
  onPlayCue: (cueId: string) => void;
  onToggleCueDone: (cueId: string, completed: boolean) => void;
  onSelectQuery: (query: string) => Promise<void>;
  onSpotCues: () => Promise<void>;
  onOpenSettings: () => void;
}

interface CueLayerMeta {
  key: keyof CueLayers;
  badge: string;
  badgeClass: string;
  pillClass: string;
}

const CUE_LAYER_META: readonly CueLayerMeta[] = [
  {
    key: "hit",
    badge: "HIT",
    badgeClass: "text-layer-hit",
    pillClass:
      "border-layer-hit/30 bg-layer-hit/10 text-amber-100 hover:border-layer-hit/60 hover:bg-layer-hit/20",
  },
  {
    key: "body",
    badge: "BODY",
    badgeClass: "text-layer-body",
    pillClass:
      "border-layer-body/30 bg-layer-body/10 text-sky-100 hover:border-layer-body/60 hover:bg-layer-body/20",
  },
  {
    key: "move",
    badge: "MOVE",
    badgeClass: "text-layer-move",
    pillClass:
      "border-layer-move/30 bg-layer-move/10 text-violet-100 hover:border-layer-move/60 hover:bg-layer-move/20",
  },
];

function renderEmptyOrUnspotted(
  project: ProjectData | null,
  spotting: boolean,
  hasApiKey: boolean,
  onSpotCues: () => Promise<void>,
  onOpenSettings: () => void,
): JSX.Element {
  if (!project) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
        <div className="flex h-9 w-9 items-center justify-center rounded-full border border-studio-border-strong bg-studio-elevated text-studio-muted">
          <ListMusic className="h-4 w-4" />
        </div>
        <p className="text-xs font-medium text-studio-text">No reference loaded</p>
        <p className="max-w-[240px] text-[11px] leading-relaxed text-studio-subtle">
          Spotted cues with Soundly UCS pills will appear here once a reference clip is prepped.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2.5 py-6 text-center">
      <div className="flex h-9 w-9 items-center justify-center rounded-full border border-studio-border-strong bg-studio-elevated text-layer-body">
        {spotting ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
      </div>
      <p className="max-w-[260px] truncate text-xs font-medium text-studio-text">
        {project.title}
      </p>
      <p className="max-w-[250px] text-[11px] leading-relaxed text-studio-subtle">
        {hasApiKey
          ? "Audio is normalized. Run Gemini 3.5 Flash Lite spotting to generate timestamped Soundly cue cards."
          : "Add your Gemini API key in Settings to automatically spot cues from this reference audio."}
      </p>
      {hasApiKey ? (
        <button
          type="button"
          disabled={spotting}
          onClick={() => {
            void onSpotCues();
          }}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-layer-body px-3 text-xs font-semibold text-studio-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {spotting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>{spotting ? "Spotting Cues..." : "Spot Cues with AI"}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-layer-hit/40 bg-layer-hit/15 px-3 text-xs font-semibold text-amber-100 transition-colors hover:bg-layer-hit/25"
        >
          Open Settings
        </button>
      )}
    </div>
  );
}

export function CueList({
  project,
  activeCueId,
  isPlaying,
  spotting,
  hasApiKey,
  onSelectCue,
  onPlayCue,
  onToggleCueDone,
  onSelectQuery,
  onSpotCues,
  onOpenSettings,
}: CueListProps): JSX.Element {
  const cues: readonly Cue[] = project?.cues ?? [];
  const completedCount = cues.filter((cue) => cue.completed).length;

  return (
    <section
      aria-label="Cue sheet"
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-studio-border bg-studio-surface/70"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-studio-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <ListMusic className="h-3.5 w-3.5 shrink-0 text-layer-body" />
          <span className="truncate text-[11px] font-semibold tracking-wider text-studio-muted uppercase">
            Cue Sheet
          </span>
        </div>
        {cues.length > 0 && (
          <span className="shrink-0 rounded-full border border-studio-border-strong bg-studio-canvas px-2 py-0.5 font-mono text-[10px] text-studio-muted">
            {completedCount}/{cues.length} done
          </span>
        )}
      </div>

      <div className="studio-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-2">
        {cues.length === 0
          ? renderEmptyOrUnspotted(
              project,
              spotting,
              hasApiKey,
              onSpotCues,
              onOpenSettings,
            )
          : cues.map((cue) => {
              const isSelected = cue.id === activeCueId;
              const isCuePlaying = isSelected && isPlaying;

              return (
                <article
                  key={cue.id}
                  className={`rounded-lg border transition-colors ${
                    isSelected
                      ? "border-layer-body/45 bg-studio-elevated/90"
                      : "border-studio-border bg-studio-canvas/70 hover:border-studio-border-strong"
                  }`}
                >
                  <div className="flex items-start gap-2 p-2">
                    <button
                      type="button"
                      onClick={() => onToggleCueDone(cue.id, !cue.completed)}
                      aria-label={
                        cue.completed
                          ? `Mark cue "${cue.title}" as incomplete`
                          : `Mark cue "${cue.title}" as done`
                      }
                      aria-pressed={cue.completed}
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors focus-visible:outline-2 focus-visible:outline-layer-body ${
                        cue.completed
                          ? "border-status-online bg-status-online/20 text-status-online"
                          : "border-studio-border-strong bg-studio-surface text-transparent hover:border-studio-muted"
                      }`}
                    >
                      <Check className="h-3 w-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectCue(cue.id)}
                      aria-expanded={isSelected}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left focus-visible:outline-2 focus-visible:outline-layer-body"
                    >
                      <span className="mt-0.5 shrink-0 rounded bg-studio-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-layer-body">
                        {formatTimecode(cue.start_sec)}
                      </span>
                      <span
                        className={`line-clamp-2 min-w-0 flex-1 text-xs leading-snug ${
                          cue.completed
                            ? "text-studio-subtle line-through"
                            : "text-studio-text"
                        }`}
                      >
                        {cue.title}
                      </span>
                      <span className="mt-0.5 shrink-0 text-studio-subtle">
                        {isSelected ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlayCue(cue.id)}
                      aria-label={
                        isCuePlaying
                          ? `Pause cue "${cue.title}"`
                          : `Play cue "${cue.title}"`
                      }
                      title={isCuePlaying ? "Pause snippet" : "Loop snippet"}
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-layer-body ${
                        isCuePlaying
                          ? "border-layer-body bg-layer-body text-studio-canvas"
                          : "border-studio-border-strong bg-studio-surface text-studio-muted hover:text-studio-text"
                      }`}
                    >
                      {isCuePlaying ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {isSelected && (
                    <div className="space-y-1.5 border-t border-studio-border/80 px-2.5 pt-2 pb-2.5">
                      {CUE_LAYER_META.map((layer) => {
                        const pills = cue.layers[layer.key];
                        if (pills.length === 0) {
                          return null;
                        }
                        return (
                          <div key={layer.key} className="flex items-start gap-2">
                            <span
                              className={`mt-1 w-9 shrink-0 font-mono text-[9px] font-bold tracking-wider uppercase ${layer.badgeClass}`}
                            >
                              {layer.badge}
                            </span>
                            <div className="flex min-w-0 flex-1 flex-wrap gap-1">
                              {pills.map((pill) => (
                                <button
                                  key={pill}
                                  type="button"
                                  onClick={() => {
                                    void onSelectQuery(pill);
                                  }}
                                  title={`Send "${pill}" to Soundly`}
                                  className={`inline-flex min-h-6 items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-layer-body ${layer.pillClass}`}
                                >
                                  <Send className="h-2.5 w-2.5 shrink-0 opacity-70" />
                                  <span>{pill}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
      </div>
    </section>
  );
}
