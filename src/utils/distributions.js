/**
 * Statistical distribution generators for Monte Carlo simulation
 * Uses a seeded PRNG for reproducibility
 */

// Mulberry32 — fast, seedable 32-bit PRNG
function mulberry32(seed) {
  return function() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export class SeededRandom {
  constructor(seed = Date.now()) {
    this.seed = seed;
    this.rng = mulberry32(seed);
  }

  /** Uniform [0, 1) */
  random() { return this.rng(); }

  /** Uniform [min, max) */
  uniform(min, max) { return min + this.rng() * (max - min); }

  /** Normal distribution via Box-Muller transform */
  normal(mean = 0, stddev = 1) {
    const u1 = this.rng();
    const u2 = this.rng();
    const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return mean + z0 * stddev;
  }

  /** Log-normal distribution — great for financial amounts (creates whale/retail spread) */
  logNormal(mean, sigma) {
    // mean and sigma are of the underlying normal distribution
    // For target mean M and variance V:
    // mu = ln(M^2 / sqrt(V + M^2))
    // sigma = sqrt(ln(1 + V/M^2))
    return Math.exp(this.normal(mean, sigma));
  }

  /** Log-normal from desired median and spread factor */
  logNormalFromMedian(median, spread) {
    // median of log-normal = exp(mu), so mu = ln(median)
    const mu = Math.log(median);
    const sigma = Math.log(spread); // spread factor ~1.5-3x
    return Math.exp(this.normal(mu, sigma));
  }

  /** Poisson distribution (for arrival counts) */
  poisson(lambda) {
    let L = Math.exp(-lambda);
    let k = 0;
    let p = 1;
    do {
      k++;
      p *= this.rng();
    } while (p > L);
    return k - 1;
  }

  /** Exponential distribution (for inter-arrival times) */
  exponential(rate) {
    return -Math.log(1 - this.rng()) / rate;
  }

  /** Pick from array */
  pick(arr) {
    return arr[Math.floor(this.rng() * arr.length)];
  }

  /** Weighted pick */
  weightedPick(items, weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.rng() * total;
    for (let i = 0; i < items.length; i++) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }
}

/**
 * Generate Poisson process arrival times
 * @param {number} totalExpected - Expected number of arrivals
 * @param {number} duration - Total time window (seconds)
 * @param {SeededRandom} rng
 * @param {string} pattern - 'uniform' | 'front-loaded' | 'back-loaded' | 'bell-curve'
 * @returns {number[]} Array of arrival times in seconds
 */
export function poissonArrivals(totalExpected, duration, rng, pattern = 'uniform') {
  const arrivals = [];
  
  if (pattern === 'uniform') {
    const rate = totalExpected / duration;
    let t = 0;
    while (t < duration) {
      t += rng.exponential(rate);
      if (t < duration) arrivals.push(t);
    }
  } else if (pattern === 'front-loaded') {
    // 60% in first 25%, 25% in middle 50%, 15% in last 25%
    const segments = [
      { frac: 0.25, weight: 0.60 },
      { frac: 0.50, weight: 0.25 },
      { frac: 0.25, weight: 0.15 },
    ];
    let tStart = 0;
    for (const seg of segments) {
      const segDuration = duration * seg.frac;
      const segCount = totalExpected * seg.weight;
      const rate = segCount / segDuration;
      let t = 0;
      while (t < segDuration) {
        t += rng.exponential(rate);
        if (t < segDuration) arrivals.push(tStart + t);
      }
      tStart += segDuration;
    }
  } else if (pattern === 'back-loaded') {
    const segments = [
      { frac: 0.25, weight: 0.15 },
      { frac: 0.50, weight: 0.25 },
      { frac: 0.25, weight: 0.60 },
    ];
    let tStart = 0;
    for (const seg of segments) {
      const segDuration = duration * seg.frac;
      const segCount = totalExpected * seg.weight;
      const rate = segCount / segDuration;
      let t = 0;
      while (t < segDuration) {
        t += rng.exponential(rate);
        if (t < segDuration) arrivals.push(tStart + t);
      }
      tStart += segDuration;
    }
  } else if (pattern === 'bell-curve') {
    // Use rejection sampling with a bell curve envelope
    const count = rng.poisson(totalExpected);
    for (let i = 0; i < count; i++) {
      // Normal centered at duration/2
      let t = rng.normal(duration / 2, duration / 5);
      t = Math.max(0, Math.min(duration - 1, t));
      arrivals.push(t);
    }
    arrivals.sort((a, b) => a - b);
  }

  return arrivals.sort((a, b) => a - b);
}
