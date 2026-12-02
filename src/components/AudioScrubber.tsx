import type { JSX } from "react";
import { Pause, Play, Repeat, Volume2 } from "lucide-react";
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
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-studio-border-strong bg-studio-elevated text-studio-text transition-colors hover:border-layer-body disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-layer-body"
          >
            {isPlaying ? (
              <Pause className="h-3.5 w-3.5 text-layer-body" />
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

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="font-mono text-[10px] text-studio-muted">
            {formatTimecode(clampedCurrent)} / {formatTimecode(windowEnd)}
          </span>
          <button
            type="button"
            disabled={!hasPlayableCue}
            onClick={toggleLoop}
            aria-label={loop ? "Disable snippet loop" : "Enable snippet loop"}
            aria-pressed={loop}
            title={loop ? "Loop snippet enabled" : "Loop snippet disabled"}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-layer-body ${
              loop
                ? "border-layer-body/45 bg-layer-body/15 text-layer-body"
                : "border-studio-border-strong bg-studio-canvas text-studio-muted hover:text-studio-text"
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Volume2 className="h-3 w-3 shrink-0 text-studio-subtle" />
        <input
          type="range"
          aria-label="Cue snippet timeline"
          disabled={!hasPlayableCue}
          min={windowStart}
          max={sliderMax}
          step={0.05}
          value={clampedCurrent}
          onChange={(event) => seekTo(Number(event.currentTarget.value))}
          className="h-1.5 w-full cursor-pointer accent-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
        />
      </div>
    </footer>
  );
}
