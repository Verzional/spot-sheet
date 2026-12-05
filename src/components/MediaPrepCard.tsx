import {
  type FormEvent,
  type JSX,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  CheckCircle2,
  Download,
  Film,
  Link2,
  Loader2,
  Upload,
} from "lucide-react";
import {
  getLatestProject,
  onPrepProgress,
  prepLocalFile,
  prepYoutubeClip,
} from "@/lib/tauri";
import type { PrepProgress, ProjectData } from "@/types/cue";
import type { ToastVariant } from "@/components/Toast";

export interface MediaPrepCardProps {
  project: ProjectData | null;
  droppedMedia?: { path: string; nonce: number } | null;
  dropHover?: boolean;
  onProjectReady: (project: ProjectData) => void;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

export function MediaPrepCard({
  project,
  droppedMedia = null,
  dropHover = false,
  onProjectReady,
  onNotify,
}: MediaPrepCardProps): JSX.Element {
  const [urlInput, setUrlInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<PrepProgress | null>(null);
  const busyRef = useRef(false);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;

    void onPrepProgress((update) => {
      if (!mounted) {
        return;
      }
      setProgress(update);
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
      setProgress({
        stage: "probing",
        message: "Checking video file...",
        percent: 20,
      });

      try {
        const prepped = await prepLocalFile(filePath);
        onProjectReady(prepped);
        onNotify(`Ready: '${prepped.title}'`, "success");
      } catch (err: unknown) {
        await syncTranscodedFallback();
        const message =
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err
              : "Failed to prep local file.";
        onNotify(message, "error");
      } finally {
        setBusy(false);
      }
    },
    [onNotify, onProjectReady, syncTranscodedFallback],
  );

  useEffect(() => {
    if (!droppedMedia) {
      return;
    }
    void runLocalPrep(droppedMedia.path);
  }, [droppedMedia, runLocalPrep]);

  const handleYoutubeSubmit = async (
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> => {
    event.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed || busy) {
      return;
    }

    setBusy(true);
    setProgress({
      stage: "downloading",
      message: "Downloading from YouTube...",
      percent: 10,
    });

    try {
      const prepped = await prepYoutubeClip(trimmed);
      onProjectReady(prepped);
      setUrlInput("");
      onNotify(`Ready: '${prepped.title}'`, "success");
    } catch (err: unknown) {
      await syncTranscodedFallback();
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Failed to prep YouTube clip.";
      onNotify(message, "error");
    } finally {
      setBusy(false);
    }
  };

  const progressPercent = progress?.percent ?? (busy ? 35 : 0);

  return (
    <section
      aria-label="Media prep"
      className={`shrink-0 rounded-xl border px-3 pt-2 pb-2.5 transition-colors ${
        dropHover
          ? "border-layer-hit bg-layer-hit/10"
          : "border-studio-border bg-studio-surface"
      }`}
    >
      <div className="mb-2 flex h-6 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Film className="h-3.5 w-3.5 shrink-0 text-layer-hit" />
          <span className="truncate text-[11px] font-semibold tracking-wider text-studio-muted uppercase">
            Media Prep
          </span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-studio-subtle">
          <Upload className="h-3 w-3" />
          Drop video/audio
        </span>
      </div>

      <form onSubmit={handleYoutubeSubmit} className="flex items-center gap-1.5">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Link2 className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-studio-muted" />
          <input
            type="text"
            value={urlInput}
            onChange={(event) => setUrlInput(event.target.value)}
            placeholder="Paste YouTube URL..."
            aria-label="YouTube video URL"
            disabled={busy}
            className="h-8 w-full rounded-lg border border-studio-border-strong bg-studio-canvas pr-2.5 pl-8 text-xs text-studio-text placeholder:text-studio-subtle focus:border-layer-hit focus:outline-none disabled:opacity-60"
          />
        </div>
        <button
          type="submit"
          disabled={busy || urlInput.trim().length === 0}
          aria-label="Prep YouTube clip"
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

      {project && (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-studio-border pt-2">
          <span
            title={project.title}
            className="truncate text-[11px] font-medium text-studio-text"
          >
            {project.title}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-medium text-status-online">
            <CheckCircle2 className="h-3 w-3" />
            Ready
          </span>
        </div>
      )}
    </section>
  );
}
