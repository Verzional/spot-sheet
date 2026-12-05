import { type JSX, useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDownCircle, Loader2, X } from "lucide-react";
import { AudioScrubber } from "@/components/AudioScrubber";
import { CueList } from "@/components/CueList";
import { HeaderBar } from "@/components/HeaderBar";
import { HistoryModal } from "@/components/HistoryModal";
import { MediaPrepCard } from "@/components/MediaPrepCard";
import { SettingsModal } from "@/components/SettingsModal";
import { Toast, type ToastMessage, type ToastVariant } from "@/components/Toast";
import { VibeSearchBar } from "@/components/VibeSearchBar";
import {
  checkForAppUpdate,
  getApiKey,
  getAppVersion,
  getGeminiModel,
  getLatestProject,
  hideMainWindow,
  installPendingAppUpdate,
  onFileDrop,
  saveApiKey,
  saveGeminiModel,
  sendToSoundly,
  setWindowAlwaysOnTop,
  spotProjectCues,
  toggleCueDone,
} from "@/lib/tauri";
import {
  DEFAULT_GEMINI_MODEL,
  type AppUpdateInfo,
  type Cue,
  type ProjectData,
  type VibeHistoryEntry,
} from "@/types/cue";
import "./App.css";

const SUPPORTED_IMAGE_RE = /\.(png|jpe?g|webp)$/i;
const SUPPORTED_MEDIA_RE = /\.(mp4|mov|mkv|webm|m4v|avi|wav|mp3|m4a|flac|ogg|aac)$/i;

function App(): JSX.Element {
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [geminiModel, setGeminiModel] = useState<string>(DEFAULT_GEMINI_MODEL);
  const [appVersion, setAppVersion] = useState<string>("0.4.0");
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [fileDropHover, setFileDropHover] = useState(false);
  const [droppedImage, setDroppedImage] = useState<{
    path: string;
    nonce: number;
  } | null>(null);
  const [droppedMedia, setDroppedMedia] = useState<{
    path: string;
    nonce: number;
  } | null>(null);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [activeCueId, setActiveCueId] = useState<string | null>(null);
  const [playTrigger, setPlayTrigger] = useState(0);
  const [isCuePlaying, setIsCuePlaying] = useState(false);
  const [spotting, setSpotting] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [restoredVibe, setRestoredVibe] = useState<{
    entry: VibeHistoryEntry;
    nonce: number;
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((message: string, variant: ToastVariant = "info"): void => {
    setToast({ id: Date.now(), message, variant });
  }, []);

  const dismissToast = useCallback((): void => {
    setToast(null);
  }, []);

  const applyProject = useCallback((nextProject: ProjectData): void => {
    setProject(nextProject);
    setActiveCueId(nextProject.cues[0]?.id ?? null);
    setIsCuePlaying(false);
  }, []);

  const handleProjectDeleted = useCallback((deletedId: string): void => {
    setProject((prev) => {
      if (!prev || prev.id !== deletedId) {
        return prev;
      }
      setActiveCueId(null);
      setIsCuePlaying(false);
      return null;
    });
  }, []);

  const handleRestoreVibe = useCallback(
    (entry: VibeHistoryEntry): void => {
      setRestoredVibe({ entry, nonce: Date.now() });
      showToast(`Restored '${entry.prompt}'`, "info");
    },
    [showToast],
  );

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
          showToast("Couldn't load settings.", "error");
        }
      });

    void getGeminiModel()
      .then((storedModel) => {
        if (active) {
          setGeminiModel(storedModel);
        }
      })
      .catch(() => {
        // Non-fatal: defaults to DEFAULT_GEMINI_MODEL.
      });

    void getLatestProject()
      .then((latest) => {
        if (active && latest) {
          applyProject(latest);
        }
      })
      .catch(() => {
        // Non-fatal: startup continues cleanly without a restored project.
      });

    void getAppVersion()
      .then((ver) => {
        if (active) {
          setAppVersion(ver);
        }
      })
      .catch(() => {});

    void checkForAppUpdate()
      .then((info) => {
        if (active && info) {
          setAvailableUpdate(info);
          setUpdateDismissed(false);
        }
      })
      .catch(() => {
        // Silent background check: ignore offline or rate-limit failures on launch.
      });

    return () => {
      active = false;
    };
  }, [applyProject, showToast]);

  useEffect(() => {
    let mounted = true;
    let unlisten: (() => void) | null = null;

    void onFileDrop({
      onHoverChange: (hovering) => {
        if (mounted) {
          setFileDropHover(hovering);
        }
      },
      onDrop: (paths) => {
        if (!mounted || paths.length === 0) {
          return;
        }
        const imagePath = paths.find((candidate) =>
          SUPPORTED_IMAGE_RE.test(candidate),
        );
        if (imagePath) {
          setDroppedImage({ path: imagePath, nonce: Date.now() });
          return;
        }
        const mediaPath = paths.find((candidate) =>
          SUPPORTED_MEDIA_RE.test(candidate),
        );
        if (mediaPath) {
          setDroppedMedia({ path: mediaPath, nonce: Date.now() });
          return;
        }
        showToast("Drop a video, audio, or image file.", "error");
      },
    }).then((fn) => {
      if (mounted) {
        unlisten = fn;
      } else {
        fn();
      }
    });

    return () => {
      mounted = false;
      unlisten?.();
    };
  }, [showToast]);

  const activeCue: Cue | null = useMemo(() => {
    if (!project || !activeCueId) {
      return null;
    }
    return project.cues.find((cue) => cue.id === activeCueId) ?? null;
  }, [activeCueId, project]);

  const handleTogglePin = async (): Promise<void> => {
    const nextPinned = !alwaysOnTop;
    setAlwaysOnTop(nextPinned);
    try {
      await setWindowAlwaysOnTop(nextPinned);
      showToast(nextPinned ? "Pinned on top" : "Unpinned", "info");
    } catch {
      setAlwaysOnTop(!nextPinned);
      showToast("Couldn't update pin setting.", "error");
    }
  };

  const handleHideWindow = async (): Promise<void> => {
    try {
      await hideMainWindow();
    } catch {
      showToast("Failed to hide window.", "error");
    }
  };

  const handleSaveSettings = async ({
    apiKey: nextKey,
    model: nextModel,
  }: {
    apiKey: string;
    model: string;
  }): Promise<void> => {
    await saveApiKey(nextKey);
    const savedModel = await saveGeminiModel(nextModel);
    setApiKey(nextKey);
    setGeminiModel(savedModel);
    showToast("Settings saved", "success");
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
              : "Couldn't send to Soundly.";
        showToast(message, "error");
      }
    },
    [showToast],
  );

  const handleSelectCue = useCallback((cueId: string): void => {
    setActiveCueId((prev) => (prev === cueId ? null : cueId));
  }, []);

  const handlePlayCue = useCallback((cueId: string): void => {
    setActiveCueId(cueId);
    setPlayTrigger((prev) => prev + 1);
  }, []);

  const handleToggleCueDone = useCallback(
    (cueId: string, completed: boolean): void => {
      if (!project) {
        return;
      }
      const targetProjectId = project.id;

      setProject((prev) => {
        if (!prev || prev.id !== targetProjectId) {
          return prev;
        }
        return {
          ...prev,
          cues: prev.cues.map((cue) =>
            cue.id === cueId ? { ...cue, completed } : cue,
          ),
        };
      });

      void toggleCueDone(targetProjectId, cueId, completed).catch(() => {
        setProject((prev) => {
          if (!prev || prev.id !== targetProjectId) {
            return prev;
          }
          return {
            ...prev,
            cues: prev.cues.map((cue) =>
              cue.id === cueId ? { ...cue, completed: !completed } : cue,
            ),
          };
        });
        showToast("Couldn't save cue state.", "error");
      });
    },
    [project, showToast],
  );

  const handleCheckForUpdates = useCallback(async (): Promise<void> => {
    if (checkingUpdate || installingUpdate) {
      return;
    }
    setCheckingUpdate(true);
    try {
      const info = await checkForAppUpdate();
      if (info) {
        setAvailableUpdate(info);
        setUpdateDismissed(false);
        showToast(`Update v${info.version} available`, "info");
      } else {
        setAvailableUpdate(null);
        showToast("SpotSheet is up to date", "success");
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Failed to check for updates.";
      showToast(message, "error");
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate, installingUpdate, showToast]);

  const handleInstallUpdate = useCallback(async (): Promise<void> => {
    if (installingUpdate) {
      return;
    }
    setInstallingUpdate(true);
    setUpdateProgress(null);
    try {
      await installPendingAppUpdate(({ downloaded, total }) => {
        if (total && total > 0) {
          setUpdateProgress(Math.min(100, Math.round((downloaded / total) * 100)));
        }
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Failed to install update.";
      showToast(message, "error");
      setInstallingUpdate(false);
      setUpdateProgress(null);
    }
  }, [installingUpdate, showToast]);

  const handleSpotCues = useCallback(async (): Promise<void> => {
    if (!project || spotting) {
      return;
    }
    setSpotting(true);
    try {
      const spottedProject = await spotProjectCues(project.id);
      applyProject(spottedProject);
      showToast(`Spotted ${spottedProject.cues.length} cues`, "success");
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === "string"
            ? err
            : "Failed to spot reference audio.";
      showToast(message, "error");
    } finally {
      setSpotting(false);
    }
  }, [applyProject, project, showToast, spotting]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-studio-canvas text-studio-text">
      <HeaderBar
        alwaysOnTop={alwaysOnTop}
        hasApiKey={Boolean(apiKey)}
        onTogglePin={() => {
          void handleTogglePin();
        }}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onHide={() => {
          void handleHideWindow();
        }}
      />

      {availableUpdate && !updateDismissed && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-layer-body/30 bg-layer-body/10 px-3 py-1.5 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5 text-studio-text">
            <ArrowDownCircle className="h-3.5 w-3.5 shrink-0 text-layer-body" />
            <span className="truncate font-medium">
              v{availableUpdate.version} available
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={installingUpdate}
              onClick={() => {
                void handleInstallUpdate();
              }}
              className="inline-flex h-6 items-center gap-1 rounded-md bg-layer-body px-2 text-[10px] font-semibold text-studio-canvas transition-opacity hover:opacity-90 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-layer-body"
            >
              {installingUpdate && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>
                {installingUpdate
                  ? updateProgress !== null
                    ? `${updateProgress}%`
                    : "Installing..."
                  : "Update"}
              </span>
            </button>
            {!installingUpdate && (
              <button
                type="button"
                onClick={() => setUpdateDismissed(true)}
                aria-label="Dismiss update banner"
                title="Dismiss"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-studio-muted transition-colors hover:bg-studio-elevated hover:text-studio-text focus-visible:outline-2 focus-visible:outline-layer-body"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      )}

      <main className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden px-3 pt-2.5">
        <VibeSearchBar
          restoredVibe={restoredVibe}
          droppedImage={droppedImage}
          dropHover={fileDropHover}
          pasteBlocked={settingsOpen || historyOpen}
          onSelectQuery={handleDispatchSoundly}
          onNotify={showToast}
        />

        <MediaPrepCard
          project={project}
          droppedMedia={droppedMedia}
          dropHover={fileDropHover}
          onProjectReady={applyProject}
          onNotify={showToast}
        />

        <CueList
          project={project}
          activeCueId={activeCueId}
          isPlaying={isCuePlaying}
          spotting={spotting}
          hasApiKey={Boolean(apiKey)}
          onSelectCue={handleSelectCue}
          onPlayCue={handlePlayCue}
          onToggleCueDone={handleToggleCueDone}
          onSelectQuery={handleDispatchSoundly}
          onSpotCues={handleSpotCues}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      </main>

      <AudioScrubber
        aiMp3Path={project?.ai_mp3_path ?? null}
        activeCue={activeCue}
        playTrigger={playTrigger}
        onPlayingChange={setIsCuePlaying}
      />

      <HistoryModal
        isOpen={historyOpen}
        activeProjectId={project?.id ?? null}
        onSelectProject={applyProject}
        onProjectDeleted={handleProjectDeleted}
        onSelectVibe={handleRestoreVibe}
        onNotify={showToast}
        onClose={() => setHistoryOpen(false)}
      />

      <SettingsModal
        isOpen={settingsOpen}
        initialKey={apiKey}
        initialModel={geminiModel}
        appVersion={appVersion}
        availableUpdate={availableUpdate}
        checkingUpdate={checkingUpdate}
        installingUpdate={installingUpdate}
        updateProgress={updateProgress}
        onCheckForUpdates={handleCheckForUpdates}
        onInstallUpdate={handleInstallUpdate}
        onSave={handleSaveSettings}
        onClose={() => setSettingsOpen(false)}
      />

      <Toast
        toast={toast}
        onDismiss={dismissToast}
        onOpenSettings={() => setSettingsOpen(true)}
      />
    </div>
  );
}

export default App;
