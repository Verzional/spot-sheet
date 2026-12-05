import {
  type JSX,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  AlertTriangle,
  Film,
  History,
  Link2,
  Loader2,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  clearVibeHistory,
  deleteProject,
  deleteVibeHistoryEntry,
  listProjects,
  listVibeHistory,
  openProject,
} from "@/lib/tauri";
import type {
  ProjectData,
  ProjectHistoryItem,
  VibeHistoryEntry,
  VibeLayers,
  VibePass,
  VibeResult,
} from "@/types/cue";
import type { ToastVariant } from "@/components/Toast";

type HistoryTab = "projects" | "vibes";

export interface HistoryModalProps {
  isOpen: boolean;
  activeProjectId: string | null;
  onSelectProject: (project: ProjectData) => void;
  onProjectDeleted: (projectId: string) => void;
  onSelectVibe: (entry: VibeHistoryEntry) => void;
  onNotify: (message: string, variant?: ToastVariant) => void;
  onClose: () => void;
}

const VIBE_PASS_META: readonly {
  key: VibePass;
  label: string;
  badgeClass: string;
}[] = [
  {
    key: "sfx",
    label: "SFX",
    badgeClass: "bg-layer-hit/15 text-layer-hit",
  },
  {
    key: "foley",
    label: "Foley",
    badgeClass: "bg-layer-body/15 text-layer-body",
  },
  {
    key: "bg",
    label: "BG",
    badgeClass: "bg-layer-move/15 text-layer-move",
  },
];

function formatRelativeTime(unixSeconds: number): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) {
    return "Just now";
  }
  const diffSecs = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diffSecs < 60) {
    return "Just now";
  }
  const diffMins = Math.floor(diffSecs / 60);
  if (diffMins < 60) {
    return `${diffMins}m ago`;
  }
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return `${diffDays}d ago`;
  }
  return new Date(unixSeconds * 1000).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function countLayersTags(layers: VibeLayers): number {
  return layers.transient.length + layers.body.length + layers.low_end.length;
}

function collectResultPills(results: VibeResult): string[] {
  return [
    ...results.sfx.transient,
    ...results.sfx.body,
    ...results.sfx.low_end,
    ...results.foley.transient,
    ...results.foley.body,
    ...results.foley.low_end,
    ...results.bg.transient,
    ...results.bg.body,
    ...results.bg.low_end,
  ];
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    return err.message;
  }
  if (typeof err === "string") {
    return err;
  }
  return fallback;
}

export function HistoryModal({
  isOpen,
  activeProjectId,
  onSelectProject,
  onProjectDeleted,
  onSelectVibe,
  onNotify,
  onClose,
}: HistoryModalProps): JSX.Element | null {
  const [activeTab, setActiveTab] = useState<HistoryTab>("projects");
  const [searchQuery, setSearchQuery] = useState("");
  const [projects, setProjects] = useState<ProjectHistoryItem[]>([]);
  const [vibes, setVibes] = useState<VibeHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openingProjectId, setOpeningProjectId] = useState<string | null>(null);
  const [confirmDeleteProjectId, setConfirmDeleteProjectId] = useState<string | null>(null);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const [deletingVibeId, setDeletingVibeId] = useState<number | null>(null);
  const [confirmClearVibes, setConfirmClearVibes] = useState(false);
  const [clearingVibes, setClearingVibes] = useState(false);

  const loadHistory = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [projectItems, vibeItems] = await Promise.all([
        listProjects(),
        listVibeHistory(),
      ]);
      setProjects(projectItems);
      setVibes(vibeItems);
    } catch (err: unknown) {
      setError(extractErrorMessage(err, "Failed to load SpotSheet history."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setSearchQuery("");
    setConfirmDeleteProjectId(null);
    setConfirmClearVibes(false);
    setOpeningProjectId(null);
    void loadHistory();
  }, [isOpen, loadHistory]);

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

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredProjects = useMemo(() => {
    if (!normalizedQuery) {
      return projects;
    }
    return projects.filter(
      (item) =>
        item.title.toLowerCase().includes(normalizedQuery) ||
        item.source_key.toLowerCase().includes(normalizedQuery) ||
        item.source_kind.toLowerCase().includes(normalizedQuery),
    );
  }, [normalizedQuery, projects]);

  const filteredVibes = useMemo(() => {
    if (!normalizedQuery) {
      return vibes;
    }
    return vibes.filter((entry) => {
      if (entry.prompt.toLowerCase().includes(normalizedQuery)) {
        return true;
      }
      const matchesPass = VIBE_PASS_META.some(
        (pass) =>
          countLayersTags(entry.results[pass.key]) > 0 &&
          pass.key.includes(normalizedQuery),
      );
      if (matchesPass) {
        return true;
      }
      return collectResultPills(entry.results).some((pill) =>
        pill.toLowerCase().includes(normalizedQuery),
      );
    });
  }, [normalizedQuery, vibes]);

  if (!isOpen) {
    return null;
  }

  const handleOpenProject = async (item: ProjectHistoryItem): Promise<void> => {
    if (!item.files_available || openingProjectId || deletingProjectId) {
      return;
    }
    setOpeningProjectId(item.id);
    try {
      const loaded = await openProject(item.id);
      onSelectProject(loaded);
      onNotify(`Loaded '${loaded.title}'`, "success");
      onClose();
    } catch (err: unknown) {
      const message = extractErrorMessage(err, "Failed to open project.");
      onNotify(message, "error");
      void loadHistory();
    } finally {
      setOpeningProjectId(null);
    }
  };

  const handleConfirmDeleteProject = async (
    item: ProjectHistoryItem,
  ): Promise<void> => {
    if (deletingProjectId) {
      return;
    }
    setDeletingProjectId(item.id);
    try {
      await deleteProject(item.id);
      setProjects((prev) => prev.filter((candidate) => candidate.id !== item.id));
      setConfirmDeleteProjectId(null);
      onProjectDeleted(item.id);
      onNotify(`Deleted '${item.title}'`, "info");
    } catch (err: unknown) {
      onNotify(extractErrorMessage(err, "Failed to delete project."), "error");
    } finally {
      setDeletingProjectId(null);
    }
  };

  const handleDeleteVibe = async (entry: VibeHistoryEntry): Promise<void> => {
    if (deletingVibeId !== null || clearingVibes) {
      return;
    }
    setDeletingVibeId(entry.id);
    try {
      await deleteVibeHistoryEntry(entry.id);
      setVibes((prev) => prev.filter((candidate) => candidate.id !== entry.id));
    } catch (err: unknown) {
      onNotify(
        extractErrorMessage(err, "Failed to delete vibe search entry."),
        "error",
      );
    } finally {
      setDeletingVibeId(null);
    }
  };

  const handleClearVibes = async (): Promise<void> => {
    if (clearingVibes) {
      return;
    }
    setClearingVibes(true);
    try {
      await clearVibeHistory();
      setVibes([]);
      setConfirmClearVibes(false);
      onNotify("Cleared Vibe Search history", "info");
    } catch (err: unknown) {
      onNotify(
        extractErrorMessage(err, "Failed to clear Vibe Search history."),
        "error",
      );
    } finally {
      setClearingVibes(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-3 backdrop-blur-[2px]"
    >
      <div className="flex max-h-[85vh] w-full max-w-[340px] flex-col overflow-hidden rounded-xl border border-studio-border-strong bg-studio-surface shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-studio-border px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <History className="h-4 w-4 shrink-0 text-layer-body" />
            <h2
              id="history-modal-title"
              className="truncate text-xs font-semibold tracking-wide text-studio-text uppercase"
            >
              History
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close history"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="shrink-0 space-y-2 border-b border-studio-border px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div
              className="flex items-center gap-1"
              role="tablist"
              aria-label="History categories"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "projects"}
                onClick={() => {
                  setActiveTab("projects");
                  setConfirmClearVibes(false);
                }}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-layer-body ${
                  activeTab === "projects"
                    ? "bg-layer-body/15 text-layer-body"
                    : "text-studio-muted hover:bg-studio-elevated hover:text-studio-text"
                }`}
              >
                <span>Projects</span>
                <span className="font-mono text-[10px] opacity-80">
                  {projects.length}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "vibes"}
                onClick={() => {
                  setActiveTab("vibes");
                  setConfirmDeleteProjectId(null);
                }}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-layer-body ${
                  activeTab === "vibes"
                    ? "bg-layer-body/15 text-layer-body"
                    : "text-studio-muted hover:bg-studio-elevated hover:text-studio-text"
                }`}
              >
                <span>Vibes</span>
                <span className="font-mono text-[10px] opacity-80">
                  {vibes.length}
                </span>
              </button>
            </div>

            {activeTab === "vibes" && vibes.length > 0 && (
              confirmClearVibes ? (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={clearingVibes}
                    onClick={() => {
                      void handleClearVibes();
                    }}
                    className="h-6 rounded bg-status-error/20 px-2 text-[10px] font-semibold text-status-error transition-colors hover:bg-status-error/30 disabled:opacity-50"
                  >
                    {clearingVibes ? "..." : "Clear"}
                  </button>
                  <button
                    type="button"
                    disabled={clearingVibes}
                    onClick={() => setConfirmClearVibes(false)}
                    className="h-6 rounded px-1.5 text-[10px] text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearVibes(true)}
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium text-studio-subtle transition-colors hover:bg-studio-elevated hover:text-status-error focus-visible:outline-2 focus-visible:outline-layer-body"
                >
                  Clear all
                </button>
              )
            )}
          </div>

          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-studio-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={
                activeTab === "projects"
                  ? "Search projects..."
                  : "Search prompts or tags..."
              }
              aria-label={
                activeTab === "projects"
                  ? "Filter project history"
                  : "Filter vibe search history"
              }
              className="h-8 w-full rounded-lg border border-studio-border-strong bg-studio-canvas pr-7 pl-8 text-xs text-studio-text placeholder:text-studio-subtle focus:border-layer-body focus:outline-none"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear history search"
                className="absolute right-1 inline-flex h-6 w-6 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="studio-scroll min-h-[200px] flex-1 space-y-1.5 overflow-y-auto p-2.5">
          {loading ? (
            <div className="flex h-44 flex-col items-center justify-center gap-2 text-studio-muted">
              <Loader2 className="h-5 w-5 animate-spin text-layer-body" />
              <span className="text-xs">Loading history...</span>
            </div>
          ) : error ? (
            <div className="flex h-44 flex-col items-center justify-center gap-2 px-4 text-center">
              <p className="text-xs text-status-error">{error}</p>
              <button
                type="button"
                onClick={() => {
                  void loadHistory();
                }}
                className="h-7 rounded-md border border-studio-border-strong bg-studio-canvas px-2.5 text-[11px] font-medium text-studio-text hover:bg-studio-elevated"
              >
                Retry
              </button>
            </div>
          ) : activeTab === "projects" ? (
            projects.length === 0 ? (
              <div className="flex h-44 flex-col items-center justify-center gap-1.5 px-4 text-center">
                <Film className="h-5 w-5 text-studio-subtle" />
                <p className="text-xs font-medium text-studio-text">
                  No projects yet
                </p>
                <p className="text-[11px] leading-relaxed text-studio-subtle">
                  Videos you load from YouTube or your computer will show up here.
                </p>
              </div>
            ) : filteredProjects.length === 0 ? (
              <div className="flex h-44 flex-col items-center justify-center gap-1.5 px-4 text-center">
                <p className="text-xs text-studio-subtle">
                  No projects match &ldquo;{searchQuery.trim()}&rdquo;.
                </p>
              </div>
            ) : (
              filteredProjects.map((item) => {
                const isActive = item.id === activeProjectId;
                const isConfirming = confirmDeleteProjectId === item.id;
                const isOpening = openingProjectId === item.id;
                const isDeleting = deletingProjectId === item.id;

                return (
                  <article
                    key={item.id}
                    className={`rounded-lg border p-2 transition-colors ${
                      !item.files_available
                        ? "border-studio-border/60 bg-studio-canvas/40 opacity-75"
                        : isActive
                          ? "border-layer-body/50 bg-studio-elevated/85"
                          : "border-studio-border bg-studio-canvas/70 hover:border-studio-border-strong"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        disabled={!item.files_available || isOpening || isDeleting}
                        onClick={() => {
                          void handleOpenProject(item);
                        }}
                        title={
                          item.files_available
                            ? `Open "${item.title}"`
                            : "Project files were moved or deleted"
                        }
                        className="min-w-0 flex-1 text-left disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-layer-body"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="line-clamp-2 min-w-0 flex-1 text-xs font-medium leading-snug text-studio-text">
                            {item.title}
                          </span>
                          {isOpening && (
                            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-layer-body" />
                          )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="inline-flex items-center gap-1 rounded bg-studio-surface px-1.5 py-0.5 font-medium text-studio-muted">
                            {item.source_kind === "youtube" ? (
                              <Link2 className="h-2.5 w-2.5 text-layer-hit" />
                            ) : (
                              <Film className="h-2.5 w-2.5 text-layer-body" />
                            )}
                            <span>
                              {item.source_kind === "youtube" ? "YouTube" : "Local"}
                            </span>
                          </span>

                          <span className="font-mono text-studio-subtle">
                            {item.cue_count > 0
                              ? `${item.completed_cue_count}/${item.cue_count} cues`
                              : "Not spotted"}
                          </span>

                          <span className="text-studio-subtle">
                            · {formatRelativeTime(item.last_opened_at)}
                          </span>

                          {isActive && (
                            <span className="rounded bg-layer-body/15 px-1.5 py-0.5 font-semibold text-layer-body">
                              Active
                            </span>
                          )}

                          {!item.files_available && (
                            <span className="inline-flex items-center gap-1 rounded bg-status-error/15 px-1.5 py-0.5 font-medium text-status-error">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              Files missing
                            </span>
                          )}
                        </div>
                      </button>

                      {!isConfirming && (
                        <button
                          type="button"
                          disabled={isDeleting || isOpening}
                          onClick={() => setConfirmDeleteProjectId(item.id)}
                          aria-label={`Delete project "${item.title}"`}
                          title="Delete project and files"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-studio-subtle transition-colors hover:bg-studio-elevated hover:text-status-error disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-layer-body"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {isConfirming && (
                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-studio-border/70 pt-2 text-[10px]">
                        <span className="min-w-0 truncate text-status-error">
                          Delete project and saved files?
                        </span>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => {
                              void handleConfirmDeleteProject(item);
                            }}
                            className="inline-flex h-6 items-center rounded bg-status-error/20 px-2 font-semibold text-status-error transition-colors hover:bg-status-error/30 disabled:opacity-50"
                          >
                            {isDeleting ? "Deleting..." : "Confirm"}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteProjectId(null)}
                            className="inline-flex h-6 items-center rounded px-2 text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )
          ) : vibes.length === 0 ? (
            <div className="flex h-44 flex-col items-center justify-center gap-1.5 px-4 text-center">
              <Sparkles className="h-5 w-5 text-studio-subtle" />
              <p className="text-xs font-medium text-studio-text">
                No vibe searches yet
              </p>
              <p className="text-[11px] leading-relaxed text-studio-subtle">
                Your past Vibe Searches will show up here for quick reuse.
              </p>
            </div>
          ) : filteredVibes.length === 0 ? (
            <div className="flex h-44 flex-col items-center justify-center gap-1.5 px-4 text-center">
              <p className="text-xs text-studio-subtle">
                No vibe searches match &ldquo;{searchQuery.trim()}&rdquo;.
              </p>
            </div>
          ) : (
            filteredVibes.map((entry) => {
              const activePasses = VIBE_PASS_META.filter(
                (pass) => countLayersTags(entry.results[pass.key]) > 0,
              );
              const totalTags = collectResultPills(entry.results).length;
              const isDeleting = deletingVibeId === entry.id;

              return (
                <article
                  key={entry.id}
                  className="rounded-lg border border-studio-border bg-studio-canvas/70 p-2 transition-colors hover:border-studio-border-strong"
                >
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => {
                        onSelectVibe(entry);
                        onClose();
                      }}
                      title={`Restore "${entry.prompt}"`}
                      className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-layer-body"
                    >
                      <p className="line-clamp-2 text-xs font-medium leading-snug text-studio-text">
                        {entry.prompt}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                        {activePasses.map((pass) => (
                          <span
                            key={pass.key}
                            className={`rounded px-1.5 py-0.5 font-semibold ${pass.badgeClass}`}
                          >
                            {pass.label}
                          </span>
                        ))}

                        <span className="font-mono text-studio-subtle">
                          {totalTags} {totalTags === 1 ? "tag" : "tags"}
                        </span>

                        <span className="text-studio-subtle">
                          · {formatRelativeTime(entry.created_at)}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={isDeleting || clearingVibes}
                      onClick={() => {
                        void handleDeleteVibe(entry);
                      }}
                      aria-label={`Delete vibe search "${entry.prompt}"`}
                      title="Delete entry"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-studio-subtle transition-colors hover:bg-studio-elevated hover:text-status-error disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-layer-body"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
