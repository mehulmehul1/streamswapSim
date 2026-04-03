/**
 * Stream Simulator — runs a single complete stream simulation
 * 
 * Takes a stream config and a list of subscriber events,
 * steps through the timeline, and returns full results.
 */

import { Uint256, Decimal256 } from './big-decimal.js';
import {
  StreamState, Position, Status,
  syncStreamStatus, syncStream, syncPosition,
  computeSharesAmount, executeSubscribe, executeWithdraw,
  calculateFinalization, calculateExitResults,
  queryAveragePrice, queryLastStreamedPrice,
} from './streamswap-math.js';

/**
 * @typedef {Object} SimulationConfig
 * @property {number} outSupply - Total tokens being sold
 * @property {number} bootstrapDuration - Seconds before start
 * @property {number} streamDuration - Active stream duration in seconds
 * @property {number} exitFeePercent - Protocol fee (e.g., 0.01 = 1%)
 * @property {number|null} threshold - Minimum spend for success (null = no threshold)
 * @property {number} creationFee - Anti-spam fee amount
 * @property {number} poolAllocationPercent - % of out tokens for CLP pool
 * @property {string} outDenom - Token being sold name
 * @property {string} inDenom - Subscription currency (USDC/ETH/SOL)
 * @property {number} timeSteps - Number of snapshots to record (default 200)
 */

/**
 * @typedef {Object} SimSnapshot
 * @property {number} time - Seconds from stream start
 * @property {number} phase - 'bootstrap' | 'active' | 'ended'
 * @property {number} outRemaining
 * @property {number} inSupply
 * @property {number} spentIn
 * @property {number} shares
 * @property {number} distIndex
 * @property {number} currentPrice
 * @property {number} averagePrice
 * @property {number} subscriberCount
 */

export class StreamSimulator {
  constructor(config) {
    this.config = config;
    this.timeSteps = config.timeSteps || 200;
  }

  /**
   * Run a complete simulation with given subscriber events
   * @param {Array} events - From SubscriberModel.generate()
   * @returns {SimulationResult}
   */
  run(events) {
    const config = this.config;
    
    // Create stream state
    // We use seconds as time unit (Rust uses nanos, but ratio math is the same)
    const bootstrapStart = 0;
    const startTime = config.bootstrapDuration;
    const endTime = config.bootstrapDuration + config.streamDuration;
    const createdAt = 0; // stream created right before bootstrap

    const stream = new StreamState({
      outAssetAmount: config.outSupply,
      outAssetDenom: config.outDenom || 'OUT',
      inDenom: config.inDenom || 'IN',
      bootstrappingStartTime: bootstrapStart,
      startTime,
      endTime,
      threshold: config.threshold ? Math.round(config.threshold) : null,
      createdAt: 0,
    });

    // Track positions by subscriber ID
    const positions = new Map();
    const snapshots = [];

    // Normalize event times: events have time relative to stream START
    // Bootstrap events have negative times (before start)
    // Convert to absolute: event.time + startTime
    const absEvents = events.map(e => ({
      ...e,
      absTime: Math.round(startTime + e.time),
    })).sort((a, b) => a.absTime - b.absTime);

    // Generate snapshot times (throughout the full lifecycle)
    const snapshotInterval = (endTime - bootstrapStart) / this.timeSteps;
    const snapshotTimes = [];
    for (let i = 0; i <= this.timeSteps; i++) {
      snapshotTimes.push(Math.round(bootstrapStart + i * snapshotInterval));
    }

    let eventIdx = 0;
    
    for (const snapTime of snapshotTimes) {
      // Process all events up to this snapshot time
      while (eventIdx < absEvents.length && absEvents[eventIdx].absTime <= snapTime) {
        const event = absEvents[eventIdx];
        
        try {
          if (event.type === 'subscribe') {
            const existing = positions.get(event.subscriberId) || null;
            const pos = executeSubscribe(
              stream,
              existing,
              Uint256.from(BigInt(event.amount)),
              BigInt(event.absTime)
            );
            positions.set(event.subscriberId, pos);
          } else if (event.type === 'withdraw') {
            const pos = positions.get(event.subscriberId);
            if (pos && !pos.inBalance.isZero()) {
              const cap = event.amount === -1 ? null : Uint256.from(BigInt(Math.min(event.amount, Number(pos.inBalance.value))));
              try {
                executeWithdraw(stream, pos, cap, BigInt(event.absTime));
              } catch (e) {
                // Withdraw may fail if balance was spent — normal
              }
            }
          }
        } catch (e) {
          // Skip invalid events (e.g., subscribing after stream ended)
        }
        
        eventIdx++;
      }

      // Sync stream to snapshot time
      syncStreamStatus(stream, BigInt(snapTime));
      if (!stream.isCancelled() && !stream.isFinalized()) {
        syncStream(stream, BigInt(snapTime));
      }

      // Record snapshot
      const avgPrice = queryAveragePrice(stream);
      snapshots.push({
        time: snapTime - startTime, // relative to stream start
        absTime: snapTime,
        phase: snapTime < startTime ? 'bootstrap' 
             : snapTime < endTime ? 'active' 
             : 'ended',
        outRemaining: stream.outRemaining.toNumber(),
        inSupply: stream.inSupply.toNumber(),
        spentIn: stream.spentIn.toNumber(),
        shares: stream.shares.toNumber(),
        distIndex: stream.distIndex.toNumber(),
        currentPrice: stream.currentStreamedPrice.toNumber(),
        averagePrice: avgPrice.toNumber(),
        subscriberCount: positions.size,
      });
    }

    // Process any remaining events after last snapshot
    while (eventIdx < absEvents.length) {
      const event = absEvents[eventIdx];
      try {
        if (event.type === 'subscribe') {
          const existing = positions.get(event.subscriberId) || null;
          const pos = executeSubscribe(stream, existing, Uint256.from(BigInt(event.amount)), BigInt(event.absTime));
          positions.set(event.subscriberId, pos);
        }
      } catch (e) { /* skip */ }
      eventIdx++;
    }

    // Final sync at end time
    syncStreamStatus(stream, BigInt(endTime));
    syncStream(stream, BigInt(endTime));

    // Sync all positions to final state
    for (const [id, pos] of positions) {
      try {
        syncPosition(stream.distIndex, stream.shares, stream.lastUpdated, stream.inSupply, pos);
      } catch (e) { /* skip */ }
    }

    // Calculate finalization
    const exitFeeDecimal = new Decimal256(this.config.exitFeePercent.toString());
    const finalization = calculateFinalization(stream, exitFeeDecimal);

    // Calculate total subscriber-paid fees
    let totalSubscriberFees = 0;
    for (const [id, pos] of positions) {
      if (!pos.spent.isZero()) {
        const exitResult = calculateExitResults(pos, exitFeeDecimal);
        totalSubscriberFees += exitResult.swapFee.toNumber();
      }
    }

    const totalInflow = stream.spentIn.toNumber() + stream.inSupply.toNumber();
    const tokensDistributed = stream.outAssetAmount.toNumber() - stream.outRemaining.toNumber();

    return {
      // Key metrics
      creatorRevenue: finalization.creatorRevenue.toNumber(),
      totalInflow,
      tokensDistributed,
      tokensUnsold: stream.outRemaining.toNumber(),
      thresholdReached: finalization.thresholdReached,
      protocolFees: finalization.swapFee.toNumber(),
      creationFee: this.config.creationFee || 0,
      
      // Price data
      finalAveragePrice: queryAveragePrice(stream).toNumber(),
      finalStreamedPrice: stream.currentStreamedPrice.toNumber(),
      
      // Position summary
      subscriberCount: positions.size,
      avgSubscriberSpent: positions.size > 0 ? totalInflow / positions.size : 0,
      
      // Time series
      snapshots,

      // Pool
      poolAllocation: this.config.poolAllocationPercent > 0
        ? {
            outAmount: Math.round(this.config.outSupply * this.config.poolAllocationPercent / 100),
            inAmount: Math.round(finalization.creatorRevenue.toNumber() * this.config.poolAllocationPercent / 100),
          }
        : null,
    };
  }
}
