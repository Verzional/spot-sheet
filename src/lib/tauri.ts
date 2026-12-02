import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  PrepProgress,
  ProjectData,
  SoundlyDispatchResult,
  VibeLayers,
} from "@/types/cue";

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

export async function translateVibe(prompt: string): Promise<VibeLayers> {
  return invoke<VibeLayers>("translate_vibe", { prompt });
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

export async function toggleCueDone(
  projectId: string,
  cueId: string,
  completed: boolean,
): Promise<void> {
  return invoke<void>("toggle_cue_done", { projectId, cueId, completed });
}

export async function saveApiKey(apiKey: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error("API key storage requires the SpotDeck desktop runtime.");
  }
  return invoke<void>("save_api_key", { apiKey });
}

export async function getApiKey(): Promise<string | null> {
  if (!isTauriRuntime()) {
    return null;
  }
  return invoke<string | null>("get_api_key");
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
