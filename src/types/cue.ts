export type CueCategory = "sfx" | "foley" | "bg";

export interface CueLayers {
  hit: string[];
  body: string[];
  move: string[];
}

export interface Cue {
  id: string;
  start_sec: number;
  end_sec: number;
  title: string;
  category?: CueCategory;
  layers: CueLayers;
  completed: boolean;
}

export interface VibeLayers {
  transient: string[];
  body: string[];
  low_end: string[];
}

export interface ProjectData {
  id: string;
  source_key: string;
  title: string;
  video_pt_path: string;
  ref_wav_path: string;
  ai_mp3_path: string;
  cues: Cue[];
  created_at: number;
}

export type SoundlyDispatchStatus = "sent" | "copied";

export interface SoundlyDispatchResult {
  status: SoundlyDispatchStatus;
  query: string;
}

export type PrepStage =
  | "downloading"
  | "probing"
  | "transcoding"
  | "spotting"
  | "ready"
  | "error";

export interface PrepProgress {
  stage: PrepStage;
  message: string;
  percent?: number;
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export interface GeminiModelOption {
  id: string;
  display_name: string;
}

export interface CueFilter {
  sfx: boolean;
  foley: boolean;
  bg: boolean;
}

export const DEFAULT_CUE_FILTER: CueFilter = {
  sfx: true,
  foley: true,
  bg: true,
};

export type VibePass = "sfx" | "foley" | "bg";

export type VibeFilter = Record<VibePass, boolean>;

export const DEFAULT_VIBE_FILTER: VibeFilter = {
  sfx: true,
  foley: true,
  bg: true,
};

export interface VibeResult {
  sfx: VibeLayers;
  foley: VibeLayers;
  bg: VibeLayers;
}

export type ProjectSourceKind = "youtube" | "local";

export interface ProjectHistoryItem {
  id: string;
  source_key: string;
  source_kind: ProjectSourceKind;
  title: string;
  cue_count: number;
  completed_cue_count: number;
  created_at: number;
  last_opened_at: number;
  files_available: boolean;
}

export interface VibeHistoryEntry {
  id: number;
  prompt: string;
  results: VibeResult;
  created_at: number;
}

export interface AppUpdateInfo {
  version: string;
  currentVersion: string;
  notes: string | null;
}

export interface UpdateDownloadProgress {
  downloaded: number;
  total: number | null;
}

export interface VibeImageInput {
  mime_type: string;
  data_base64: string;
}

export interface LoadedVibeImage {
  name: string;
  mime_type: string;
  data_base64: string;
}
