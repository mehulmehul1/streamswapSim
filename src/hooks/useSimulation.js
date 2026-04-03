import { useState, useCallback } from 'react';
import { MonteCarloEngine } from '../engine/monte-carlo.js';

export function useSimulation() {
  const [isSimulating, setIsSimulating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [statusText, setStatusText] = useState("");

  const runSimulation = useCallback(async (streamConfig, subscriberConfig, numRuns = 1000) => {
    setIsSimulating(true);
    setProgress(0);
    setError(null);
    setStatusText("Running simulation...");
    const startTime = performance.now();

    try {
      // Small timeout to allow UI to render loading state
      await new Promise(resolve => setTimeout(resolve, 50));
      
      const engine = new MonteCarloEngine();
      const res = await engine.run(streamConfig, subscriberConfig, {
        numRuns,
        onProgress: (current, total) => {
          setProgress(Math.round((current / total) * 100));
          setStatusText(`Simulating: ${current} / ${total}`);
          
          // Yield to main thread every 50 runs to update UI
          if (current % 50 === 0) {
            return new Promise(resolve => setTimeout(resolve, 0));
          }
        },
      });

      const elapsed = ((performance.now() - startTime) / 1000).toFixed(1);
      setStatusText(`✅ ${numRuns} runs completed in ${elapsed}s`);
      setResults(res);
    } catch (err) {
      console.error(err);
      setError(err.message);
      setStatusText(`❌ Error: ${err.message}`);
    } finally {
      setIsSimulating(false);
    }
  }, []);

  const reset = useCallback(() => {
    setResults(null);
    setError(null);
    setProgress(0);
    setStatusText("");
  }, []);

  return { runSimulation, reset, isSimulating, progress, results, error, statusText };
}
