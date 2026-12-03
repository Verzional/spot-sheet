import type { JSX } from "react";
import { Pause, Play, Repeat } from "lucide-react";
import { formatTimecode, useCueAudio } from "@/hooks/useCueAudio";
import type { Cue } from "@/types/cue";

export interface AudioScrubberProps {
  aiMp3Path: string | null;
  activeCue: Cue | null;
  playTrigger: number;
  onPlayingChange: (playing: boolean) => void;
}

export function AudioScrubber({
  aiMp3Path,
  activeCue,
  playTrigger,
  onPlayingChange,
}: AudioScrubberProps): JSX.Element {
  const {
    isPlaying,
    loop,
    currentTime,
    windowStart,
    windowEnd,
    audioError,
    togglePlay,
    toggleLoop,
    seekTo,
  } = useCueAudio({
    aiMp3Path,
    activeCue,
    playTrigger,
    onPlayingChange,
  });

  const hasPlayableCue = Boolean(activeCue && aiMp3Path);
  const sliderMax = windowEnd > windowStart ? windowEnd : windowStart + 1;
  const clampedCurrent = Math.min(sliderMax, Math.max(windowStart, currentTime));
  const duration = sliderMax - windowStart;
  const progressPercent =
    hasPlayableCue && duration > 0
      ? Math.min(100, Math.max(0, ((clampedCurrent - windowStart) / duration) * 100))
      : 0;

  return (
    <footer
      aria-label="Audio scrubber"
      className="mt-2.5 flex shrink-0 flex-col gap-1.5 border-t border-studio-border bg-studio-surface px-3 py-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            disabled={!hasPlayableCue}
            onClick={togglePlay}
            aria-label={isPlaying ? "Pause snippet" : "Play snippet"}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-studio-elevated disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-layer-body ${
              isPlaying ? "text-layer-body" : "text-studio-text"
            }`}
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
          </button>

          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-medium text-studio-text">
              {activeCue ? activeCue.title : "No cue selected"}
            </p>
            {audioError && (
              <p className="truncate text-[10px] text-status-error">{audioError}</p>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={!hasPlayableCue}
          onClick={toggleLoop}
          aria-label={loop ? "Disable snippet loop" : "Enable snippet loop"}
          aria-pressed={loop}
          title={loop ? "Loop snippet enabled" : "Loop snippet disabled"}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-studio-elevated disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-layer-body ${
            loop
              ? "text-layer-body"
              : "text-studio-subtle hover:text-studio-text"
          }`}
        >
          <Repeat className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-studio-muted">
          {formatTimecode(clampedCurrent)}
        </span>

        <div
          className={`group relative flex h-4 min-w-0 flex-1 items-center rounded-full focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-layer-body ${
            hasPlayableCue ? "" : "opacity-40"
          }`}
        >
          <div className="h-1 w-full overflow-hidden rounded-full bg-studio-border-strong">
            <div
              className="h-full rounded-full bg-layer-body"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          {hasPlayableCue && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-layer-body shadow-sm ring-2 ring-studio-surface transition-transform group-hover:scale-125"
              style={{ left: `${progressPercent}%` }}
            />
          )}
          <input
            type="range"
            aria-label="Cue snippet timeline"
            disabled={!hasPlayableCue}
            min={windowStart}
            max={sliderMax}
            step={0.05}
            value={clampedCurrent}
            onChange={(event) => seekTo(Number(event.currentTarget.value))}
            className="absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          />
        </div>

        <span className="shrink-0 font-mono text-[10px] tabular-nums text-studio-subtle">
          {formatTimecode(windowEnd)}
        </span>
      </div>
    </footer>
  );
}
