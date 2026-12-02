import type { JSX } from "react";
import { Minus, Pin, PinOff, Settings } from "lucide-react";

export interface HeaderBarProps {
  soundlyOnline: boolean;
  alwaysOnTop: boolean;
  hasApiKey: boolean;
  onTogglePin: () => void;
  onOpenSettings: () => void;
  onHide: () => void;
}

export function HeaderBar({
  soundlyOnline,
  alwaysOnTop,
  hasApiKey,
  onTogglePin,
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
          SpotDeck
        </span>
        <span
          data-tauri-drag-region
          title={
            soundlyOnline
              ? "Soundly.exe detected — pills auto-paste"
              : "Soundly standby — pills copy to clipboard"
          }
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
            soundlyOnline
              ? "border-status-online/35 bg-status-online/15 text-status-online"
              : "border-studio-border-strong bg-studio-elevated text-studio-muted"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              soundlyOnline ? "bg-status-online" : "bg-status-standby"
            }`}
          />
          {soundlyOnline ? "Soundly" : "Standby"}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <kbd
          title="Global toggle hotkey"
          className="mr-0.5 hidden rounded border border-studio-border-strong bg-studio-canvas px-1.5 py-0.5 font-mono text-[10px] text-studio-muted min-[370px]:inline-block"
        >
          Alt+Space
        </kbd>

        <button
          type="button"
          onClick={onTogglePin}
          aria-label={alwaysOnTop ? "Unpin window from top" : "Pin window on top"}
          aria-pressed={alwaysOnTop}
          title={alwaysOnTop ? "Pinned always-on-top" : "Pin always-on-top"}
          className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body ${
            alwaysOnTop
              ? "border-layer-hit/40 bg-layer-hit/15 text-layer-hit hover:bg-layer-hit/25"
              : "border-transparent text-studio-muted hover:bg-studio-elevated hover:text-studio-text"
          }`}
        >
          {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Gemini API settings"
          title={hasApiKey ? "Settings" : "Settings — Gemini API key required"}
          className="relative inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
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
          aria-label="Hide SpotDeck to system tray"
          title="Hide to tray (Alt+Space to restore)"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-layer-body"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
