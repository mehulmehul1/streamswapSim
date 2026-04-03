/**
 * Monte Carlo Engine
 * 
 * Runs N simulations with randomized subscriber behavior
 * and aggregates results into statistical distributions.
 */

import { StreamSimulator } from './stream-simulator.js';
import { SubscriberModel } from './subscriber-model.js';

/**
 * Compute percentile from sorted array
 */
function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (idx - lower);
}

function mean(arr) {
  if (arr.length === 0) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stddev(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((sum, x) => sum + (x - m) ** 2, 0) / (arr.length - 1));
}

/**
 * Compute summary statistics for an array of values
 */
function computeStats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    min: sorted[0] ?? 0,
    p5: percentile(sorted, 5),
    p25: percentile(sorted, 25),
    median: percentile(sorted, 50),
    p75: percentile(sorted, 75),
    p95: percentile(sorted, 95),
    max: sorted[sorted.length - 1] ?? 0,
    mean: mean(sorted),
    stddev: stddev(sorted),
    values: sorted,
  };
}

export class MonteCarloEngine {
  /**
   * @param {Object} streamConfig - StreamSimulator config
   * @param {Object} subscriberConfig - SubscriberModel config
   * @param {Object} options
   * @param {number} options.numRuns - Number of simulations (default 1000)
   * @param {Function} options.onProgress - Progress callback (runIndex, numRuns)
   */
  async run(streamConfig, subscriberConfig, options = {}) {
    const numRuns = options.numRuns || 1000;
    const onProgress = options.onProgress || (() => {});
    
    const model = new SubscriberModel(subscriberConfig);
    const results = [];
    
    const batchSize = 50;
    
    for (let i = 0; i < numRuns; i++) {
      const seed = 42 + i * 7919; // Deterministic seeds for reproducibility
      const events = model.generate(
        streamConfig.bootstrapDuration,
        streamConfig.streamDuration,
        seed
      );
      
      const sim = new StreamSimulator(streamConfig);
      const result = sim.run(events);
      results.push(result);
      
      // Yield to UI every batch
      if (i % batchSize === 0) {
        onProgress(i, numRuns);
        await new Promise(r => setTimeout(r, 0));
      }
    }
    
    onProgress(numRuns, numRuns);
    return MonteCarloResults.fromRuns(results, streamConfig);
  }
}

export class MonteCarloResults {
  static fromRuns(results, streamConfig) {
    const r = new MonteCarloResults();
    r.numRuns = results.length;
    r.streamConfig = streamConfig;
    r.rawResults = results;

    // Extract metric arrays
    const revenues = results.map(r => r.creatorRevenue);
    const inflows = results.map(r => r.totalInflow);
    const tokensDistributed = results.map(r => r.tokensDistributed);
    const avgPrices = results.map(r => r.finalAveragePrice);
    const lastPrices = results.map(r => r.finalStreamedPrice);
    const subscriberCounts = results.map(r => r.subscriberCount);
    const protocolFees = results.map(r => r.protocolFees);
    const thresholdPasses = results.filter(r => r.thresholdReached);

    // Compute stats
    r.revenue = computeStats(revenues);
    r.totalInflow = computeStats(inflows);
    r.tokensDistributed = computeStats(tokensDistributed);
    r.averagePrice = computeStats(avgPrices);
    r.lastStreamedPrice = computeStats(lastPrices);
    r.subscriberCount = computeStats(subscriberCounts);
    r.protocolFees = computeStats(protocolFees);
    r.thresholdPassRate = thresholdPasses.length / results.length;

    // Aggregate snapshots (compute bands across runs at each time step)
    r.snapshotBands = MonteCarloResults._computeSnapshotBands(results);

    return r;
  }

  /**
   * For each time step, compute percentile bands across all runs
   */
  static _computeSnapshotBands(results) {
    if (results.length === 0) return [];
    
    const numSteps = results[0].snapshots.length;
    const bands = [];

    for (let step = 0; step < numSteps; step++) {
      const prices = [];
      const inflows = [];
      const outRemaining = [];
      const times = [];

      for (const result of results) {
        if (result.snapshots[step]) {
          const snap = result.snapshots[step];
          prices.push(snap.averagePrice);
          inflows.push(snap.spentIn);
          outRemaining.push(snap.outRemaining);
          if (times.length === 0) times.push(snap.time);
        }
      }

      bands.push({
        time: times[0] ?? step,
        price: {
          p5: percentile([...prices].sort((a,b) => a-b), 5),
          p25: percentile([...prices].sort((a,b) => a-b), 25),
          median: percentile([...prices].sort((a,b) => a-b), 50),
          p75: percentile([...prices].sort((a,b) => a-b), 75),
          p95: percentile([...prices].sort((a,b) => a-b), 95),
        },
        inflow: {
          p5: percentile([...inflows].sort((a,b) => a-b), 5),
          median: percentile([...inflows].sort((a,b) => a-b), 50),
          p95: percentile([...inflows].sort((a,b) => a-b), 95),
        },
        outRemaining: {
          median: percentile([...outRemaining].sort((a,b) => a-b), 50),
        },
      });
    }

    return bands;
  }
}
