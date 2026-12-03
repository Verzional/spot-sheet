import { type JSX, useCallback, useEffect, useMemo, useState } from "react";
import { AudioScrubber } from "@/components/AudioScrubber";
import { CueList } from "@/components/CueList";
import { HeaderBar } from "@/components/HeaderBar";
import { MediaPrepCard } from "@/components/MediaPrepCard";
import { SettingsModal } from "@/components/SettingsModal";
import { Toast, type ToastMessage, type ToastVariant } from "@/components/Toast";
import { VibeSearchBar } from "@/components/VibeSearchBar";
import {
  getApiKey,
  getGeminiModel,
  getLatestProject,
  hideMainWindow,
  saveApiKey,
  saveGeminiModel,
  sendToSoundly,
  setWindowAlwaysOnTop,
  spotProjectCues,
  toggleCueDone,
} from "@/lib/tauri";
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_SPOTTING_CATEGORIES,
  type Cue,
  type ProjectData,
  type SpottingCategories,
} from "@/types/cue";
import "./App.css";

function App(): JSX.Element {
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [geminiModel, setGeminiModel] = useState<string>(DEFAULT_GEMINI_MODEL);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [activeCueId, setActiveCueId] = useState<string | null>(null);
  const [playTrigger, setPlayTrigger] = useState(0);
  const [isCuePlaying, setIsCuePlaying] = useState(false);
  const [spotting, setSpotting] = useState(false);
  const [spottingCategories, setSpottingCategories] = useState<SpottingCategories>(
    DEFAULT_SPOTTING_CATEGORIES,
  );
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

    return () => {
      active = false;
    };
  }, [applyProject, showToast]);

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
    showToast(`Saved settings (${savedModel})`, "success");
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
        showToast("Failed to save cue completion state.", "error");
      });
    },
    [project, showToast],
  );

  const handleToggleSpottingCategory = useCallback(
    (category: keyof SpottingCategories): void => {
      setSpottingCategories((prev) => {
        const enabledCount =
          Number(prev.sfx) + Number(prev.foley) + Number(prev.bg);
        if (prev[category] && enabledCount <= 1) {
          return prev;
        }
        return { ...prev, [category]: !prev[category] };
      });
    },
    [],
  );

  const handleSpotCues = useCallback(async (): Promise<void> => {
    if (!project || spotting) {
      return;
    }
    setSpotting(true);
    try {
      const spottedProject = await spotProjectCues(project.id, spottingCategories);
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
  }, [applyProject, project, showToast, spotting, spottingCategories]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-studio-canvas text-studio-text">
      <HeaderBar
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

        <MediaPrepCard
          project={project}
          spottingCategories={spottingCategories}
          onProjectReady={applyProject}
          onNotify={showToast}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <CueList
          project={project}
          activeCueId={activeCueId}
          isPlaying={isCuePlaying}
          spotting={spotting}
          spottingCategories={spottingCategories}
          hasApiKey={Boolean(apiKey)}
          geminiModel={geminiModel}
          onSelectCue={handleSelectCue}
          onPlayCue={handlePlayCue}
          onToggleCueDone={handleToggleCueDone}
          onToggleSpottingCategory={handleToggleSpottingCategory}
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

      <SettingsModal
        isOpen={settingsOpen}
        initialKey={apiKey}
        initialModel={geminiModel}
        onSave={handleSaveSettings}
        onClose={() => setSettingsOpen(false)}
      />

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
