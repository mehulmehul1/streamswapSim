/**
 * Subscriber Behavior Model
 * 
 * Generates randomized subscriber events for Monte Carlo simulation.
 * Uses configurable distributions for arrival timing, amounts, and withdrawals.
 */

import { Uint256 } from './big-decimal.js';
import { SeededRandom, poissonArrivals } from '../utils/distributions.js';

/**
 * @typedef {Object} SubscriberEvent
 * @property {number} time - Seconds offset from stream start
 * @property {'subscribe'|'withdraw'} type
 * @property {number} amount - Amount in smallest denomination units
 * @property {string} subscriberId - Unique identifier
 */

export class SubscriberModel {
  /**
   * @param {Object} config
   * @param {number} config.totalRaiseTarget - Target total raise in base units (e.g., $500,000 → 500000)
   * @param {number} config.raiseUncertainty - ±% variation (e.g., 0.3 = ±30%)
   * @param {string} config.inflowPattern - 'front-loaded' | 'uniform' | 'back-loaded' | 'bell-curve'
   * @param {number} config.avgSubscription - Average individual subscription amount
   * @param {number} config.whaleFactor - Log-normal spread (1.5-3.0, higher = more whale variance)
   * @param {number} config.withdrawalRate - Fraction of subscribers who withdraw (0-1)
   * @param {string} config.withdrawalTiming - 'early' | 'mid' | 'late' | 'uniform'
   * @param {string} config.withdrawalAmount - 'full' | 'half' | 'random'
   * @param {number} config.bootstrapSubscriptionRate - Fraction of total that subscribes during bootstrap (0-1)
   */
  constructor(config) {
    this.totalRaiseTarget = config.totalRaiseTarget || 500000;
    this.raiseUncertainty = config.raiseUncertainty ?? 0.3;
    this.inflowPattern = config.inflowPattern || 'front-loaded';
    this.avgSubscription = config.avgSubscription || 2500;
    this.whaleFactor = config.whaleFactor ?? 2.0;
    this.withdrawalRate = config.withdrawalRate ?? 0.1;
    this.withdrawalTiming = config.withdrawalTiming || 'late';
    this.withdrawalAmount = config.withdrawalAmount || 'full';
    this.bootstrapSubscriptionRate = config.bootstrapSubscriptionRate ?? 0.3;
  }

  /**
   * Generate subscriber events for one simulation run
   * @param {number} bootstrapDuration - Duration of bootstrapping phase (seconds)
   * @param {number} streamDuration - Duration of active phase (seconds)
   * @param {number} seed - Random seed for this run
   * @returns {SubscriberEvent[]}
   */
  generate(bootstrapDuration, streamDuration, seed) {
    const rng = new SeededRandom(seed);
    const events = [];

    // Randomize total raise for this run
    const uncertaintyMultiplier = 1 + rng.uniform(-this.raiseUncertainty, this.raiseUncertainty);
    const totalRaise = this.totalRaiseTarget * uncertaintyMultiplier;

    // Split between bootstrap and active phases
    const bootstrapRaise = totalRaise * this.bootstrapSubscriptionRate;
    const activeRaise = totalRaise * (1 - this.bootstrapSubscriptionRate);

    // Generate bootstrap subscriptions (all arrive during bootstrap, no distribution yet)
    const bootstrapCount = Math.max(1, Math.round(bootstrapRaise / this.avgSubscription));
    for (let i = 0; i < bootstrapCount; i++) {
      const amount = Math.max(1, Math.round(rng.logNormalFromMedian(this.avgSubscription, this.whaleFactor)));
      const time = -bootstrapDuration + rng.uniform(0, bootstrapDuration); // negative = before start
      events.push({
        time,
        type: 'subscribe',
        amount,
        subscriberId: `bs_${i}`,
      });
    }

    // Generate active-phase subscriptions
    const activeCount = Math.max(1, Math.round(activeRaise / this.avgSubscription));
    const arrivalTimes = poissonArrivals(activeCount, streamDuration, rng, this.inflowPattern);
    
    for (let i = 0; i < arrivalTimes.length; i++) {
      const amount = Math.max(1, Math.round(rng.logNormalFromMedian(this.avgSubscription, this.whaleFactor)));
      events.push({
        time: arrivalTimes[i],
        type: 'subscribe',
        amount,
        subscriberId: `ac_${i}`,
      });
    }

    // Generate withdrawals
    const allSubscribers = events.filter(e => e.type === 'subscribe');
    const numWithdrawals = Math.round(allSubscribers.length * this.withdrawalRate);
    
    // Pick random subscribers to withdraw
    const withdrawers = [];
    const indices = allSubscribers.map((_, i) => i);
    for (let i = 0; i < numWithdrawals && indices.length > 0; i++) {
      const idx = Math.floor(rng.random() * indices.length);
      withdrawers.push(allSubscribers[indices[idx]]);
      indices.splice(idx, 1);
    }

    for (const sub of withdrawers) {
      let withdrawTime;
      const subActiveTime = Math.max(0, sub.time); // when they entered active phase
      
      switch (this.withdrawalTiming) {
        case 'early':
          withdrawTime = subActiveTime + rng.uniform(0, streamDuration * 0.3);
          break;
        case 'mid':
          withdrawTime = subActiveTime + rng.uniform(streamDuration * 0.3, streamDuration * 0.7);
          break;
        case 'late':
          withdrawTime = subActiveTime + rng.uniform(streamDuration * 0.6, streamDuration * 0.95);
          break;
        default: // uniform
          withdrawTime = subActiveTime + rng.uniform(0, streamDuration * 0.95);
      }
      
      // Clamp to stream duration
      withdrawTime = Math.min(withdrawTime, streamDuration - 1);
      // Must be after subscription time
      withdrawTime = Math.max(withdrawTime, subActiveTime + 1);

      let withdrawAmount;
      switch (this.withdrawalAmount) {
        case 'full':
          withdrawAmount = -1; // sentinel for "all remaining"
          break;
        case 'half':
          withdrawAmount = Math.round(sub.amount * 0.5);
          break;
        default: // random
          withdrawAmount = Math.round(sub.amount * rng.uniform(0.2, 0.9));
      }

      events.push({
        time: withdrawTime,
        type: 'withdraw',
        amount: withdrawAmount,
        subscriberId: sub.subscriberId,
      });
    }

    // Sort by time
    events.sort((a, b) => a.time - b.time);
    return events;
  }
}
