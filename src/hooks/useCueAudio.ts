import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveAudioAssetUrl } from "@/lib/tauri";
import type { Cue } from "@/types/cue";

export interface SnippetBounds {
  start: number;
  end: number;
}

export interface UseCueAudioOptions {
  aiMp3Path: string | null;
  activeCue: Cue | null;
  playTrigger: number;
  onPlayingChange?: (playing: boolean) => void;
}

export interface CueAudioControls {
  isPlaying: boolean;
  loop: boolean;
  currentTime: number;
  windowStart: number;
  windowEnd: number;
  audioError: string | null;
  togglePlay: () => void;
  toggleLoop: () => void;
  seekTo: (timeSec: number) => void;
}

export function formatTimecode(seconds: number): string {
  const safeSeconds =
    Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalTenths = Math.floor(safeSeconds * 10 + 1e-6);
  const tenths = totalTenths % 10;
  const totalWholeSeconds = Math.floor(totalTenths / 10);
  const secs = totalWholeSeconds % 60;
  const mins = Math.floor(totalWholeSeconds / 60);

  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return `${mm}:${ss}.${tenths}`;
}

export function computeSnippetBounds(
  cue: Cue | null,
  durationSec?: number,
): SnippetBounds {
  if (!cue) {
    return { start: 0, end: 0 };
  }
  const start = Math.max(0, cue.start_sec - 0.3);
  let end = Math.max(start + 0.25, cue.end_sec + 0.5);
  if (
    durationSec !== undefined &&
    Number.isFinite(durationSec) &&
    durationSec > start
  ) {
    end = Math.min(end, durationSec);
  }
  return { start, end };
}

export function useCueAudio({
  aiMp3Path,
  activeCue,
  playTrigger,
  onPlayingChange,
}: UseCueAudioOptions): CueAudioControls {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const loopRef = useRef(true);
  const loadedSrcRef = useRef<string>("");
  const lastCueIdRef = useRef<string | null>(null);
  const lastTriggerRef = useRef<number>(0);
  const lastTriggeredCueIdRef = useRef<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [duration, setDuration] = useState<number | undefined>(undefined);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioError, setAudioError] = useState<string | null>(null);

  const bounds = useMemo(
    () => computeSnippetBounds(activeCue, duration),
    [activeCue, duration],
  );
  const boundsRef = useRef<SnippetBounds>(bounds);
  boundsRef.current = bounds;

  const updatePlayingState = useCallback(
    (nextPlaying: boolean): void => {
      setIsPlaying(nextPlaying);
      onPlayingChange?.(nextPlaying);
    },
    [onPlayingChange],
  );

  const stopAnimationLoop = useCallback((): void => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const ensureAudioElement = useCallback((): HTMLAudioElement | null => {
    if (typeof window === "undefined") {
      return null;
    }
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = "auto";
      audioRef.current = audio;
    }
    return audioRef.current;
  }, []);

  const startPlayback = useCallback(
    (seekTarget?: number): void => {
      const audio = ensureAudioElement();
      if (!audio || !aiMp3Path) {
        return;
      }
      const { start, end } = boundsRef.current;
      const clampedTarget =
        seekTarget !== undefined
          ? Math.min(end, Math.max(start, seekTarget))
          : audio.currentTime < start || audio.currentTime >= end
            ? start
            : audio.currentTime;

      audio.currentTime = clampedTarget;
      setCurrentTime(clampedTarget);
      setAudioError(null);

      void audio
        .play()
        .then(() => {
          updatePlayingState(true);
        })
        .catch(() => {
          updatePlayingState(false);
          setAudioError("Unable to play snippet audio.");
        });
    },
    [aiMp3Path, ensureAudioElement, updatePlayingState],
  );

  const pausePlayback = useCallback((): void => {
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      audio.pause();
    }
    stopAnimationLoop();
    updatePlayingState(false);
  }, [stopAnimationLoop, updatePlayingState]);

  useEffect(() => {
    loopRef.current = loop;
  }, [loop]);

  useEffect(() => {
    const audio = ensureAudioElement();
    if (!audio) {
      return;
    }

    const handleLoadedMetadata = (): void => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
      setAudioError(null);
    };

    const handleAudioError = (): void => {
      stopAnimationLoop();
      updatePlayingState(false);
      setAudioError("Could not load reference audio file.");
    };

    const handleEnded = (): void => {
      const { start } = boundsRef.current;
      if (loopRef.current) {
        audio.currentTime = start;
        setCurrentTime(start);
        void audio.play().catch(() => {
          updatePlayingState(false);
        });
      } else {
        audio.currentTime = start;
        setCurrentTime(start);
        stopAnimationLoop();
        updatePlayingState(false);
      }
    };

    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("error", handleAudioError);
    audio.addEventListener("ended", handleEnded);

    return () => {
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("error", handleAudioError);
      audio.removeEventListener("ended", handleEnded);
    };
  }, [ensureAudioElement, stopAnimationLoop, updatePlayingState]);

  useEffect(() => {
    const audio = ensureAudioElement();
    if (!audio) {
      return;
    }

    const nextSrc = aiMp3Path ? resolveAudioAssetUrl(aiMp3Path) : "";
    if (loadedSrcRef.current === nextSrc) {
      return;
    }

    pausePlayback();
    loadedSrcRef.current = nextSrc;
    setDuration(undefined);
    setAudioError(null);

    if (nextSrc) {
      audio.src = nextSrc;
      audio.load();
    } else {
      audio.removeAttribute("src");
      audio.load();
      setCurrentTime(0);
    }
  }, [aiMp3Path, ensureAudioElement, pausePlayback]);

  useEffect(() => {
    const nextId = activeCue?.id ?? null;
    if (lastCueIdRef.current !== nextId) {
      lastCueIdRef.current = nextId;
      const start = computeSnippetBounds(activeCue, duration).start;
      setCurrentTime(start);
      const audio = audioRef.current;
      if (audio && loadedSrcRef.current) {
        audio.currentTime = start;
      }
      if (!activeCue) {
        pausePlayback();
      }
    }
  }, [activeCue, duration, pausePlayback]);

  useEffect(() => {
    if (playTrigger === 0 || playTrigger === lastTriggerRef.current) {
      return;
    }
    lastTriggerRef.current = playTrigger;
    if (!activeCue || !aiMp3Path) {
      return;
    }

    const isSameCueAlreadyPlaying =
      isPlaying && lastTriggeredCueIdRef.current === activeCue.id;
    if (isSameCueAlreadyPlaying) {
      pausePlayback();
    } else {
      lastTriggeredCueIdRef.current = activeCue.id;
      startPlayback(boundsRef.current.start);
    }
  }, [
    activeCue,
    aiMp3Path,
    isPlaying,
    pausePlayback,
    playTrigger,
    startPlayback,
  ]);

  useEffect(() => {
    if (!isPlaying) {
      stopAnimationLoop();
      return;
    }

    const tick = (): void => {
      const audio = audioRef.current;
      if (!audio) {
        return;
      }

      const { start, end } = boundsRef.current;
      const now = audio.currentTime;

      if (end > start && now >= end) {
        if (loopRef.current) {
          audio.currentTime = start;
          setCurrentTime(start);
        } else {
          audio.pause();
          audio.currentTime = start;
          setCurrentTime(start);
          updatePlayingState(false);
          return;
        }
      } else {
        setCurrentTime(now);
      }

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      stopAnimationLoop();
    };
  }, [isPlaying, stopAnimationLoop, updatePlayingState]);

  useEffect(() => {
    return () => {
      stopAnimationLoop();
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
    };
  }, [stopAnimationLoop]);

  const togglePlay = useCallback((): void => {
    if (!activeCue || !aiMp3Path) {
      return;
    }
    if (isPlaying) {
      pausePlayback();
    } else {
      lastTriggeredCueIdRef.current = activeCue.id;
      startPlayback();
    }
  }, [activeCue, aiMp3Path, isPlaying, pausePlayback, startPlayback]);

  const toggleLoop = useCallback((): void => {
    setLoop((prev) => !prev);
  }, []);

  const seekTo = useCallback(
    (timeSec: number): void => {
      if (!activeCue || !aiMp3Path) {
        return;
      }
      const { start, end } = boundsRef.current;
      const clamped = Math.min(end, Math.max(start, timeSec));
      setCurrentTime(clamped);
      const audio = audioRef.current;
      if (audio && loadedSrcRef.current) {
        audio.currentTime = clamped;
      }
    },
    [activeCue, aiMp3Path],
  );

  return {
    isPlaying,
    loop,
    currentTime,
    windowStart: bounds.start,
    windowEnd: bounds.end,
    audioError,
    togglePlay,
    toggleLoop,
    seekTo,
  };
}
