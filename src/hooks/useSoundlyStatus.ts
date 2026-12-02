import { useEffect, useRef, useState } from "react";
import { checkSoundlyStatus } from "@/lib/tauri";

const DEFAULT_POLL_INTERVAL_MS = 3000;

export function useSoundlyStatus(
  pollIntervalMs: number = DEFAULT_POLL_INTERVAL_MS,
): boolean {
  const [online, setOnline] = useState(false);
  const inFlightRef = useRef(false);

  useEffect(() => {
    let active = true;

    const poll = async (): Promise<void> => {
      if (inFlightRef.current) {
        return;
      }
      inFlightRef.current = true;
      try {
        const running = await checkSoundlyStatus();
        if (active) {
          setOnline(running);
        }
      } catch {
        if (active) {
          setOnline(false);
        }
      } finally {
        inFlightRef.current = false;
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, pollIntervalMs);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [pollIntervalMs]);

  return online;
}
