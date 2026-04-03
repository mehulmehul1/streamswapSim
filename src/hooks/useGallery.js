import { useState, useCallback, useEffect } from 'react';

const STORAGE_KEY = 'streamswap_saved_runs';

export function useGallery() {
  const [savedRuns, setSavedRuns] = useState([]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        setSavedRuns(JSON.parse(stored));
      }
    } catch (e) {
      console.error('Failed to load gallery', e);
    }
  }, []);

  const saveRun = useCallback((run) => {
    try {
      const updated = [run, ...savedRuns].slice(0, 50); // Keep latest 50
      setSavedRuns(updated);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to save run', e);
    }
  }, [savedRuns]);

  const deleteRun = useCallback((id) => {
    try {
      const updated = savedRuns.filter(r => r.id !== id);
      setSavedRuns(updated);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
      console.error('Failed to delete run', e);
    }
  }, [savedRuns]);

  return { savedRuns, saveRun, deleteRun };
}
