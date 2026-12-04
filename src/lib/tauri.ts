import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  DEFAULT_GEMINI_MODEL,
  type GeminiModelOption,
  type PrepProgress,
  type ProjectData,
  type ProjectHistoryItem,
  type SoundlyDispatchResult,
  type VibeHistoryEntry,
  type VibeLayers,
  type VibeMode,
} from "@/types/cue";

// Minimal 1x1 transparent PNG data URI so native OLE/OS drag never fails due to missing icon paths.
const DRAG_PREVIEW_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

export interface FileDropHandlers {
  onHoverChange?: (hovering: boolean) => void;
  onDrop: (paths: string[]) => void;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function checkSoundlyStatus(): Promise<boolean> {
  if (!isTauriRuntime()) {
    return false;
  }
  return invoke<boolean>("check_soundly_status");
}

export async function sendToSoundly(
  query: string,
): Promise<SoundlyDispatchResult> {
  return invoke<SoundlyDispatchResult>("send_to_soundly", { query });
}

export async function translateVibe(
  prompt: string,
  mode?: VibeMode,
): Promise<VibeLayers> {
  return invoke<VibeLayers>("translate_vibe", {
    prompt,
    mode: mode ?? null,
  });
}

export async function prepYoutubeClip(url: string): Promise<ProjectData> {
  return invoke<ProjectData>("prep_youtube_clip", { url });
}

export async function prepLocalFile(filePath: string): Promise<ProjectData> {
  return invoke<ProjectData>("prep_local_file", { filePath });
}

export async function getLatestProject(): Promise<ProjectData | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<ProjectData | null>("get_latest_project");
}

export async function listProjects(): Promise<ProjectHistoryItem[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<ProjectHistoryItem[]>("list_projects");
}

export async function openProject(projectId: string): Promise<ProjectData> {
  if (!isTauriRuntime()) {
    throw new Error("Project history requires the SpotSheet desktop runtime.");
  }
  return invoke<ProjectData>("open_project", { projectId });
}

export async function deleteProject(projectId: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("Deleting projects requires the SpotSheet desktop runtime.");
  }
  return invoke<void>("delete_project", { projectId });
}

export async function listVibeHistory(): Promise<VibeHistoryEntry[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<VibeHistoryEntry[]>("list_vibe_history");
}

export async function deleteVibeHistoryEntry(entryId: number): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("Vibe history requires the SpotSheet desktop runtime.");
  }
  return invoke<void>("delete_vibe_history_entry", { entryId });
}

export async function clearVibeHistory(): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("Vibe history requires the SpotSheet desktop runtime.");
  }
  return invoke<void>("clear_vibe_history");
}

export async function toggleCueDone(
  projectId: string,
  cueId: string,
  completed: boolean,
): Promise<void> {
  return invoke<void>("toggle_cue_done", { projectId, cueId, completed });
}

export async function spotProjectCues(
  projectId: string,
): Promise<ProjectData> {
  return invoke<ProjectData>("spot_project_cues", { projectId });
}

export function resolveAudioAssetUrl(filePath: string): string {
  if (!isTauriRuntime()) {
    return filePath;
  }
  return convertFileSrc(filePath);
}

export async function saveApiKey(apiKey: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("API key storage requires the SpotSheet desktop runtime.");
  }
  return invoke<void>("save_api_key", { apiKey });
}

export async function getApiKey(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>("get_api_key");
}

export async function getGeminiModel(): Promise<string> {
  if (!isTauriRuntime()) {
    return DEFAULT_GEMINI_MODEL;
  }
  return invoke<string>("get_gemini_model");
}

export async function saveGeminiModel(model: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("Model configuration requires the SpotSheet desktop runtime.");
  }
  return invoke<string>("save_gemini_model", { model });
}

export async function listGeminiModels(
  apiKeyOverride?: string,
): Promise<GeminiModelOption[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<GeminiModelOption[]>("list_gemini_models", {
    apiKeyOverride: apiKeyOverride?.trim() || null,
  });
}

export async function setWindowAlwaysOnTop(
  alwaysOnTop: boolean,
): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await getCurrentWindow().setAlwaysOnTop(alwaysOnTop);
}

export async function hideMainWindow(): Promise<void> {
  if (!isTauriRuntime()) {
    return;
  }
  await getCurrentWindow().hide();
}

export async function startNativeFileDrag(filePaths: string[]): Promise<void> {
  if (!isTauriRuntime() || filePaths.length === 0) {
    return;
  }
  await startDrag({
    item: filePaths,
    icon: DRAG_PREVIEW_PNG_DATA_URI,
    mode: "copy",
  });
}

export async function onFileDrop(
  handlers: FileDropHandlers,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === "enter" || payload.type === "over") {
      handlers.onHoverChange?.(true);
    } else if (payload.type === "drop") {
      handlers.onHoverChange?.(false);
      handlers.onDrop(payload.paths);
    } else {
      handlers.onHoverChange?.(false);
    }
  });
}

export async function onFocusVibeSearch(
  handler: () => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<void>("focus-vibe-search", () => {
    handler();
  });
}

export async function onPrepProgress(
  handler: (progress: PrepProgress) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<PrepProgress>("prep-progress", (event) => {
    handler(event.payload);
  });
}
