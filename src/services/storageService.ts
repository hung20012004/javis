import type { Layer, SavedProject, SceneObject, WorkspaceMode } from '../types/scene';
import { DEFAULT_SETTINGS, type AppSettings } from '../types/settings';

const PROJECTS_KEY = 'jarvis_holo_projects_v1';
const AUTOSAVE_KEY = 'jarvis_holo_autosave_v1';
const SETTINGS_KEY = 'jarvis_holo_settings_v1';

export interface WorkspaceSnapshot {
  mode: WorkspaceMode;
  objects: SceneObject[];
  layers: Layer[];
  projectName: string;
}

export const storageService = {
  loadProjects(): SavedProject[] {
    try {
      const raw = localStorage.getItem(PROJECTS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveProjects(projects: SavedProject[]): void {
    try {
      localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
    } catch {
      // Ignore quota errors gracefully
    }
  },

  loadAutosave(): WorkspaceSnapshot | null {
    try {
      const raw = localStorage.getItem(AUTOSAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.objects) && Array.isArray(parsed.layers)) {
        return parsed as WorkspaceSnapshot;
      }
      return null;
    } catch {
      return null;
    }
  },

  saveAutosave(snapshot: WorkspaceSnapshot): void {
    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors
    }
  },

  loadSettings(): AppSettings {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  },

  saveSettings(settings: AppSettings): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
  },
};
