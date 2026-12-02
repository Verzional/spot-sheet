import { type JSX, useCallback, useEffect, useState } from "react";
import { Film, ListMusic, Volume2 } from "lucide-react";
import { HeaderBar } from "@/components/HeaderBar";
import { SettingsModal } from "@/components/SettingsModal";
import { Toast, type ToastMessage, type ToastVariant } from "@/components/Toast";
import { VibeSearchBar } from "@/components/VibeSearchBar";
import { useSoundlyStatus } from "@/hooks/useSoundlyStatus";
import {
  getApiKey,
  hideMainWindow,
  saveApiKey,
  sendToSoundly,
  setWindowAlwaysOnTop,
} from "@/lib/tauri";
import "./App.css";

function App(): JSX.Element {
  const soundlyOnline = useSoundlyStatus();
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((message: string, variant: ToastVariant = "info"): void => {
    setToast({ id: Date.now(), message, variant });
  }, []);

  const dismissToast = useCallback((): void => {
    setToast(null);
  }, []);

  useEffect(() => {
    let active = true;
    void getApiKey()
      .then((stored) => {
        if (active) {
          setApiKey(stored);
        }
      })
      .catch(() => {
        if (active) {
          showToast("Unable to load saved settings.", "error");
        }
      });
    return () => {
      active = false;
    };
  }, [showToast]);

  const handleTogglePin = async (): Promise<void> => {
    const nextPinned = !alwaysOnTop;
    setAlwaysOnTop(nextPinned);
    try {
      await setWindowAlwaysOnTop(nextPinned);
      showToast(nextPinned ? "Pinned always-on-top" : "Unpinned window", "info");
    } catch {
      setAlwaysOnTop(!nextPinned);
      showToast("Failed to update window pin state.", "error");
    }
  };

  const handleHideWindow = async (): Promise<void> => {
    try {
      await hideMainWindow();
    } catch {
      showToast("Failed to hide window.", "error");
    }
  };

  const handleSaveApiKey = async (nextKey: string): Promise<void> => {
    await saveApiKey(nextKey);
    setApiKey(nextKey);
    showToast("Gemini API key saved", "success");
  };

  const handleDispatchSoundly = useCallback(
    async (query: string): Promise<void> => {
      try {
        const result = await sendToSoundly(query);
        if (result.status === "sent") {
          showToast(`Sent '${result.query}' to Soundly`, "success");
        } else {
          showToast(`Copied '${result.query}' to clipboard`, "info");
        }
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : typeof err === "string"
              ? err
              : "Failed to dispatch query to Soundly.";
        showToast(message, "error");
      }
    },
    [showToast],
  );

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-studio-canvas text-studio-text">
      <HeaderBar
        soundlyOnline={soundlyOnline}
        alwaysOnTop={alwaysOnTop}
        hasApiKey={Boolean(apiKey)}
        onTogglePin={() => {
          void handleTogglePin();
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        onHide={() => {
          void handleHideWindow();
        }}
      />

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden px-3 pt-2.5">
        <VibeSearchBar
          hasApiKey={Boolean(apiKey)}
          onSelectQuery={handleDispatchSoundly}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        {/* Phase 4 slot: MediaPrepCard */}
        <section
          aria-label="Media prep"
          className="shrink-0 rounded-xl border border-studio-border bg-studio-surface p-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex min-w-0 items-center gap-2 text-studio-muted">
              <Film className="h-3.5 w-3.5 shrink-0 text-layer-hit" />
              <span className="truncate font-medium text-studio-text">
                Media Intake &amp; CFR Prep
              </span>
            </div>
            <span className="shrink-0 rounded bg-studio-elevated px-1.5 py-0.5 font-mono text-[10px] text-studio-muted">
              DNxHR + 48k
            </span>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-studio-subtle">
            Paste a YouTube link or drop a local clip to generate Pro Tools assets.
          </p>
        </section>

        {/* Phase 5 slot: Scrollable CueList */}
        <section
          aria-label="Cue sheet"
          className="studio-scroll flex min-h-0 flex-1 flex-col overflow-y-auto rounded-xl border border-studio-border bg-studio-surface/60 p-3"
        >
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-studio-border-strong bg-studio-elevated text-studio-muted">
              <ListMusic className="h-4 w-4" />
            </div>
            <p className="text-xs font-medium text-studio-text">No reference loaded</p>
            <p className="max-w-[240px] text-[11px] leading-relaxed text-studio-subtle">
              Spotted cues with Soundly UCS pills will appear here once a reference clip is prepped.
            </p>
          </div>
        </section>
      </main>

      {/* Phase 5 slot: Anchored AudioScrubber */}
      <footer
        aria-label="Audio scrubber"
        className="mt-2.5 flex h-12 shrink-0 items-center justify-between gap-2 border-t border-studio-border bg-studio-surface px-3 text-[11px] text-studio-subtle"
      >
        <div className="flex min-w-0 items-center gap-2">
          <Volume2 className="h-3.5 w-3.5 shrink-0 text-studio-muted" />
          <span className="truncate">No cue selected</span>
        </div>
        <span className="shrink-0 font-mono text-[10px] text-studio-muted">00:00.0</span>
      </footer>

      <SettingsModal
        isOpen={settingsOpen}
        initialKey={apiKey}
        onSave={handleSaveApiKey}
        onClose={() => setSettingsOpen(false)}
      />

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
