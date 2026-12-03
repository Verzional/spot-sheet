import {
  type FormEvent,
  type JSX,
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  CheckCircle2,
  Download,
  Film,
  GripVertical,
  Link2,
  Loader2,
  Upload,
} from "lucide-react";
import {
  getLatestProject,
  onFileDrop,
  onPrepProgress,
  prepLocalFile,
  prepYoutubeClip,
  startNativeFileDrag,
} from "@/lib/tauri";
import type { PrepProgress, ProjectData, SpottingCategories } from "@/types/cue";
import type { ToastVariant } from "@/components/Toast";

export interface MediaPrepCardProps {
  project: ProjectData | null;
  spottingCategories: SpottingCategories;
  onProjectReady: (project: ProjectData) => void;
  onNotify: (message: string, variant?: ToastVariant) => void;
  onOpenSettings: () => void;
}

const SUPPORTED_VIDEO_RE = /\.(mp4|mov|mkv|webm|m4v|avi)$/i;

export function MediaPrepCard({
  project,
  spottingCategories,
  onProjectReady,
  onNotify,
  onOpenSettings,
}: MediaPrepCardProps): JSX.Element {
  const [urlInput, setUrlInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragHover, setDragHover] = useState(false);
  const [progress, setProgress] = useState<PrepProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const internalDragRef = useRef(false);
  const dragResetTimerRef = useRef<number | null>(null);
  const activeProjectPathsRef = useRef<Set<string>>(new Set());
  const spottingCategoriesRef = useRef<SpottingCategories>(spottingCategories);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    spottingCategoriesRef.current = spottingCategories;
  }, [spottingCategories]);

  useEffect(() => {
    activeProjectPathsRef.current = project
      ? new Set([project.video_pt_path, project.ref_wav_path, project.ai_mp3_path])
      : new Set();
  }, [project]);

  useEffect(() => {
    return () => {
      if (dragResetTimerRef.current !== null) {
        window.clearTimeout(dragResetTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;

    void onPrepProgress((update) => {
      if (!mounted) {
        return;
      }
      setProgress(update);
      if (update.stage === "error") {
        setError(update.message);
      }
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

  const syncTranscodedFallback = useCallback(async (): Promise<void> => {
    try {
      const latest = await getLatestProject();
      if (latest) {
        onProjectReady(latest);
      }
    } catch {
      // Ignore secondary sync error; primary error message already surfaced.
    }
  }, [onProjectReady]);

  const runLocalPrep = useCallback(
    async (filePath: string): Promise<void> => {
      if (busyRef.current) {
        return;
      }
      setBusy(true);
      setError(null);
      setProgress({
        stage: "probing",
        message: "Inspecting local media file...",
        percent: 20,
      });

      try {
        const prepped = await prepLocalFile(
          filePath,
          spottingCategoriesRef.current,
        );
        onProjectReady(prepped);
        onNotify(`Prepped '${prepped.title}' for Pro Tools`, "success");
      } catch (err: unknown) {
        await syncTranscodedFallback();
        const message =
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err
              : "Failed to prep local file.";
        setError(message);
        onNotify(message, "error");
      } finally {
        setBusy(false);
      }
    },
    [onNotify, onProjectReady, syncTranscodedFallback],
  );

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;

    void onFileDrop({
      onHoverChange: (hovering) => {
        if (!mounted) {
          return;
        }
        setDragHover(internalDragRef.current ? false : hovering);
      },
      onDrop: (paths) => {
        if (!mounted || busyRef.current) {
          return;
        }
        if (
          internalDragRef.current ||
          (paths.length > 0 &&
            paths.every((candidate) => activeProjectPathsRef.current.has(candidate)))
        ) {
          return;
        }
        const mediaFile = paths.find((candidate) => SUPPORTED_VIDEO_RE.test(candidate));
        if (!mediaFile) {
          onNotify("Drop a video file (.mp4, .mov, .mkv, .webm).", "error");
          return;
        }
        void runLocalPrep(mediaFile);
      },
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
  }, [onNotify, runLocalPrep]);

  const handleYoutubeSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed || busy) {
      return;
    }

    setBusy(true);
    setError(null);
    setProgress({
      stage: "downloading",
      message: "Preparing YouTube download...",
      percent: 10,
    });

    try {
      const prepped = await prepYoutubeClip(trimmed, spottingCategories);
      onProjectReady(prepped);
      setUrlInput("");
      onNotify(`Prepped '${prepped.title}' for Pro Tools`, "success");
    } catch (err: unknown) {
      await syncTranscodedFallback();
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Failed to prep YouTube clip.";
      setError(message);
      onNotify(message, "error");
    } finally {
      setBusy(false);
    }
  };

  const handleStartDrag = (event: MouseEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || busy || !project) {
      return;
    }
    event.preventDefault();
    if (dragResetTimerRef.current !== null) {
      window.clearTimeout(dragResetTimerRef.current);
      dragResetTimerRef.current = null;
    }
    internalDragRef.current = true;
    setDragHover(false);

    void startNativeFileDrag([project.video_pt_path, project.ref_wav_path])
      .catch(() => {
        onNotify("Unable to start native file drag.", "error");
      })
      .finally(() => {
        dragResetTimerRef.current = window.setTimeout(() => {
          internalDragRef.current = false;
          dragResetTimerRef.current = null;
        }, 150);
      });
  };

  const progressPercent = progress?.percent ?? (busy ? 35 : 0);

  return (
    <section
      aria-label="Media prep"
      className={`shrink-0 rounded-xl border p-2.5 transition-colors ${
        dragHover
          ? "border-layer-hit bg-layer-hit/10"
          : "border-studio-border bg-studio-surface"
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Film className="h-3.5 w-3.5 shrink-0 text-layer-hit" />
          <span className="truncate text-[11px] font-semibold tracking-wider text-studio-muted uppercase">
            Media Prep
          </span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-studio-subtle">
          <Upload className="h-3 w-3" />
          Drop MP4/MOV
        </span>
      </div>

      <form onSubmit={handleYoutubeSubmit} className="flex items-center gap-1.5">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Link2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-studio-muted" />
          <input
            type="text"
            value={urlInput}
            onChange={(event) => {
              setUrlInput(event.target.value);
              if (error) {
                setError(null);
              }
            }}
            placeholder="Paste YouTube URL..."
            aria-label="YouTube video URL"
            disabled={busy}
            className="h-8 w-full rounded-lg border border-studio-border-strong bg-studio-canvas pr-2.5 pl-8 text-xs text-studio-text placeholder:text-studio-subtle focus:border-layer-hit focus:outline-none disabled:opacity-60"
          />
        </div>
        <button
          type="submit"
          disabled={busy || urlInput.trim().length === 0}
          aria-label="Prep YouTube clip for Pro Tools"
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg bg-layer-hit px-2.5 text-xs font-semibold text-studio-canvas transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-hit"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          <span>{busy ? "Prep..." : "Prep"}</span>
        </button>
      </form>

      {busy && progress && (
        <div className="mt-2 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate text-studio-muted">{progress.message}</span>
            <span className="shrink-0 font-mono text-[10px] text-layer-hit">
              {progressPercent}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-studio-canvas">
            <div
              className="h-full rounded-full bg-layer-hit transition-[width] duration-300"
              style={{ width: `${Math.min(100, Math.max(8, progressPercent))}%` }}
            />
          </div>
        </div>
      )}

      {error && !busy && (
        <div
          role="alert"
          className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-status-error/30 bg-status-error/10 px-2.5 py-1.5 text-[11px] leading-snug text-status-error"
        >
          <span className="min-w-0">{error}</span>
          {error.toLowerCase().includes("settings") && (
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

      {project && (
        <div className="mt-2.5 border-t border-studio-border pt-2">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span
              title={project.title}
              className="truncate text-[11px] font-medium text-studio-text"
            >
              {project.title}
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-status-online">
              <CheckCircle2 className="h-3 w-3" />
              CFR Ready
            </span>
          </div>

          <div
            role="button"
            tabIndex={busy ? -1 : 0}
            aria-disabled={busy}
            aria-label="Drag DNxHR MOV and 48k WAV onto Pro Tools timeline"
            onMouseDown={handleStartDrag}
            title="Click and drag directly onto Avid Pro Tools timeline"
            className={`flex items-center justify-between gap-2 rounded-lg border border-dashed px-2.5 py-2 transition-colors ${
              busy
                ? "cursor-not-allowed border-studio-border bg-studio-canvas/50 opacity-50"
                : "cursor-grab border-layer-hit/45 bg-studio-canvas hover:border-layer-hit hover:bg-studio-elevated active:cursor-grabbing"
            }`}
          >
            <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-studio-text">
              <GripVertical className="h-3.5 w-3.5 shrink-0 text-layer-hit" />
              <span className="truncate">Drag to Pro Tools</span>
            </div>
            <div className="flex shrink-0 items-center gap-1 font-mono text-[10px]">
              <span className="rounded bg-layer-hit/15 px-1.5 py-0.5 text-layer-hit">
                MOV
              </span>
              <span className="rounded bg-layer-body/15 px-1.5 py-0.5 text-layer-body">
                WAV
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
