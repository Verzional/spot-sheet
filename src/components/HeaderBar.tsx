import type { JSX } from "react";
import { History, Minus, Pin, PinOff, Settings } from "lucide-react";

export interface HeaderBarProps {
  alwaysOnTop: boolean;
  hasApiKey: boolean;
  onTogglePin: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onHide: () => void;
}

export function HeaderBar({
  alwaysOnTop,
  hasApiKey,
  onTogglePin,
  onOpenHistory,
  onOpenSettings,
  onHide,
}: HeaderBarProps): JSX.Element {
  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-studio-border bg-studio-surface px-3">
      <div
        data-tauri-drag-region
        className="flex min-w-0 flex-1 items-center gap-2 py-2"
      >
        <span
          data-tauri-drag-region
          className="truncate text-xs font-semibold tracking-[0.14em] text-studio-text uppercase"
        >
          SpotSheet
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onTogglePin}
          aria-label={alwaysOnTop ? "Unpin window from top" : "Pin window on top"}
          aria-pressed={alwaysOnTop}
          title={alwaysOnTop ? "Pinned always-on-top" : "Pin always-on-top"}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-studio-elevated focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body ${
            alwaysOnTop
              ? "text-layer-hit"
              : "text-studio-muted hover:text-studio-text"
          }`}
        >
          {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={onOpenHistory}
          aria-label="Open project and vibe history"
          title="History"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
        >
          <History className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Gemini API settings"
          title={hasApiKey ? "Settings" : "Settings — Gemini API key required"}
          className="relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
        >
          <Settings className="h-3.5 w-3.5" />
          {!hasApiKey && (
            <span
              aria-hidden="true"
              className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-layer-hit"
            />
          )}
        </button>

        <button
          type="button"
          onClick={onHide}
          aria-label="Hide SpotSheet to system tray"
          title="Hide to tray (Alt+Space to restore)"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
