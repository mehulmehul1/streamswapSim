/**
 * StreamSwap Core Math Engine
 * 
 * EXACT port from Rust source files:
 * - contracts/stream/src/stream.rs     → syncStream, syncStreamStatus, computeSharesAmount, calculateDiff
 * - contracts/stream/src/contract.rs   → syncPosition
 * - contracts/stream/src/helpers.rs    → getDecimals
 * - packages/types/src/stream/stream.rs → StreamState, StatusInfo
 * - packages/types/src/stream/position.rs → Position
 * 
 * Every function has a comment referencing the exact Rust source line.
 */

import { Uint256, Decimal256 } from './big-decimal.js';

// ─── Status Enum (packages/types/src/stream/stream.rs:136-153) ───
export const Status = {
  WAITING: 'Waiting',
  BOOTSTRAPPING: 'Bootstrapping',
  ACTIVE: 'Active',
  ENDED: 'Ended',
  FINALIZED_THRESHOLD_REACHED: 'Finalized(ThresholdReached)',
  FINALIZED_THRESHOLD_NOT_REACHED: 'Finalized(ThresholdNotReached)',
  CANCELLED: 'Cancelled',
};

// ─── StreamState (packages/types/src/stream/stream.rs:8-30) ───
export class StreamState {
  constructor({
    outAssetAmount,    // Total out tokens (Uint256)
    outAssetDenom = 'OUT',
    inDenom = 'IN',
    bootstrappingStartTime, // seconds
    startTime,              // seconds
    endTime,                // seconds
    threshold = null,       // Optional Uint256
    createdAt,              // seconds (now at creation)
  }) {
    // packages/types/src/stream/stream.rs:42-54
    this.distIndex = Decimal256.zero();
    this.outAssetAmount = outAssetAmount instanceof Uint256 ? outAssetAmount : Uint256.from(outAssetAmount);
    this.outRemaining = Uint256.from(this.outAssetAmount.value);
    this.outAssetDenom = outAssetDenom;
    this.inDenom = inDenom;
    this.inSupply = Uint256.zero();
    this.spentIn = Uint256.zero();
    this.shares = Uint256.zero();
    this.currentStreamedPrice = Decimal256.zero();
    this.threshold = threshold ? (threshold instanceof Uint256 ? threshold : Uint256.from(threshold)) : null;

    // StatusInfo (packages/types/src/stream/stream.rs:200-214)
    this.status = Status.WAITING;
    this.bootstrappingStartTime = BigInt(bootstrappingStartTime);
    this.startTime = BigInt(startTime);
    this.endTime = BigInt(endTime);
    // Convert BEFORE arithmetic to avoid BigInt/Number mixing
    const bsTime = BigInt(bootstrappingStartTime);
    this.lastUpdated = createdAt != null ? BigInt(createdAt) : (bsTime - 100n);
  }

  isActive() { return this.status === Status.ACTIVE; }
  isBootstrapping() { return this.status === Status.BOOTSTRAPPING; }
  isEnded() { return this.status === Status.ENDED; }
  isCancelled() { return this.status === Status.CANCELLED; }
  isFinalized() {
    return this.status === Status.FINALIZED_THRESHOLD_REACHED ||
           this.status === Status.FINALIZED_THRESHOLD_NOT_REACHED;
  }

  // packages/types/src/stream/stream.rs:80-85
  checkThreshold() {
    if (this.threshold === null) return true;
    return this.spentIn.gte(this.threshold);
  }

  clone() {
    const s = new StreamState({
      outAssetAmount: Uint256.from(this.outAssetAmount.value),
      outAssetDenom: this.outAssetDenom,
      inDenom: this.inDenom,
      bootstrappingStartTime: this.bootstrappingStartTime,
      startTime: this.startTime,
      endTime: this.endTime,
      threshold: this.threshold ? Uint256.from(this.threshold.value) : null,
      createdAt: this.lastUpdated,
    });
    s.distIndex = new Decimal256(this.distIndex.atomics);
    s.outRemaining = Uint256.from(this.outRemaining.value);
    s.inSupply = Uint256.from(this.inSupply.value);
    s.spentIn = Uint256.from(this.spentIn.value);
    s.shares = Uint256.from(this.shares.value);
    s.currentStreamedPrice = new Decimal256(this.currentStreamedPrice.atomics);
    s.status = this.status;
    s.lastUpdated = this.lastUpdated;
    return s;
  }
}

// ─── Position (packages/types/src/stream/position.rs:5-45) ───
export class Position {
  constructor({
    owner = 'subscriber',
    inBalance,   // Uint256
    shares,      // Uint256
    index = null,      // Optional Decimal256
    lastUpdated, // seconds bigint
  }) {
    this.owner = owner;
    this.inBalance = inBalance instanceof Uint256 ? inBalance : Uint256.from(inBalance);
    this.shares = shares instanceof Uint256 ? shares : Uint256.from(shares);
    this.index = index ? (index instanceof Decimal256 ? index : new Decimal256(index)) : Decimal256.zero();
    this.lastUpdated = BigInt(lastUpdated || 0);
    this.purchased = Uint256.zero();
    this.pendingPurchase = Decimal256.zero();
    this.spent = Uint256.zero();
    this.exitDate = 0n;
  }

  clone() {
    const p = new Position({
      owner: this.owner,
      inBalance: Uint256.from(this.inBalance.value),
      shares: Uint256.from(this.shares.value),
      index: new Decimal256(this.index.atomics),
      lastUpdated: this.lastUpdated,
    });
    p.purchased = Uint256.from(this.purchased.value);
    p.pendingPurchase = new Decimal256(this.pendingPurchase.atomics);
    p.spent = Uint256.from(this.spent.value);
    p.exitDate = this.exitDate;
    return p;
  }
}

// ─── syncStreamStatus (contracts/stream/src/stream.rs:5-27) ───
export function syncStreamStatus(stream, now) {
  now = BigInt(now);
  
  // Lines 6-13: Terminal states don't change
  if (stream.status === Status.CANCELLED ||
      stream.status === Status.FINALIZED_THRESHOLD_REACHED ||
      stream.status === Status.FINALIZED_THRESHOLD_NOT_REACHED) {
    return;
  }

  // Lines 14-26: Time-based status transitions
  if (now < stream.bootstrappingStartTime) {
    stream.status = Status.WAITING;
  } else if (now >= stream.bootstrappingStartTime && now < stream.startTime) {
    stream.status = Status.BOOTSTRAPPING;
  } else if (now >= stream.startTime && now < stream.endTime) {
    stream.status = Status.ACTIVE;
  } else if (now >= stream.endTime) {
    stream.status = Status.ENDED;
  }
}

// ─── computeSharesAmount (contracts/stream/src/stream.rs:29-39) ───
export function computeSharesAmount(stream, amountIn, roundUp = false) {
  amountIn = amountIn instanceof Uint256 ? amountIn : Uint256.from(amountIn);
  
  // Line 30-31: First subscriber or zero amount → 1:1
  if (stream.shares.isZero() || amountIn.isZero()) {
    return Uint256.from(amountIn.value);
  }

  // Line 33: shares = total_shares * amount_in
  const shares = stream.shares.mul(amountIn);
  
  // Lines 34-38: Round up for withdrawals, down for subscriptions
  if (roundUp) {
    return shares.add(stream.inSupply).sub(Uint256.one()).div(stream.inSupply);
  } else {
    return shares.div(stream.inSupply);
  }
}

// ─── calculateDiff (contracts/stream/src/stream.rs:70-102) ───
function calculateDiff(startTime, endTime, lastUpdated, now) {
  startTime = BigInt(startTime);
  endTime = BigInt(endTime);
  lastUpdated = BigInt(lastUpdated);
  now = BigInt(now);

  // Line 77: Not started or already ended → 0
  if (now < startTime || lastUpdated >= endTime) {
    return { numerator: 0n, denominator: 1n, isZero: true };
  }

  // Line 85-87: Clamp last_updated to start_time
  if (lastUpdated < startTime) {
    lastUpdated = startTime;
  }

  // Line 92: Clamp now to end_time
  if (now > endTime) {
    now = endTime;
  }

  // Lines 94-95: Calculate fraction (using nanos in Rust, we use seconds)
  const numerator = now - lastUpdated;
  const denominator = endTime - lastUpdated;

  // Lines 97-101
  if (denominator === 0n || numerator === 0n) {
    return { numerator: 0n, denominator: 1n, isZero: true };
  }

  return { numerator, denominator, isZero: false };
}

// ─── syncStream (contracts/stream/src/stream.rs:40-68) ───
export function syncStream(stream, now) {
  now = BigInt(now);
  
  const diff = calculateDiff(
    stream.startTime,
    stream.endTime,
    stream.lastUpdated,
    now
  );

  // Line 48: Only distribute if there are shares and time has passed
  if (!stream.shares.isZero() && !diff.isZero) {
    // Line 49-51: new_distribution = out_remaining * (numerator / denominator)
    const newDistributionBalance = stream.outRemaining.mulRatio(diff.numerator, diff.denominator);
    
    // Line 52-54: spent_in = in_supply * (numerator / denominator)
    const spentIn = stream.inSupply.mulRatio(diff.numerator, diff.denominator);

    // Lines 56-57
    stream.spentIn = stream.spentIn.add(spentIn);
    stream.inSupply = stream.inSupply.sub(spentIn);

    // Lines 59-64
    if (!newDistributionBalance.isZero()) {
      stream.outRemaining = stream.outRemaining.sub(newDistributionBalance);
      // dist_index += new_distribution_balance / shares
      stream.distIndex = stream.distIndex.add(
        Decimal256.fromRatio(newDistributionBalance, stream.shares)
      );
      // current_streamed_price = spent_in / new_distribution_balance
      stream.currentStreamedPrice = Decimal256.fromRatio(spentIn, newDistributionBalance);
    }
  }

  // Line 67
  stream.lastUpdated = now;
}

// ─── syncPosition (contracts/stream/src/contract.rs:247-293) ───
export function syncPosition(streamDistIndex, streamShares, streamLastUpdatedTime, streamInSupply, position) {
  // Line 255: index_diff = stream_dist_index - position.index
  const indexDiff = streamDistIndex.sub(position.index);

  let spent = Uint256.zero();
  let uint256Purchased = Uint256.zero();

  // Line 261: Only compute if there are shares
  if (!streamShares.isZero()) {
    // Lines 263-265: purchased = (position.shares / 1) * index_diff + pending_purchase
    const posSharesDecimal = Decimal256.fromRatio(position.shares, Uint256.one());
    const purchased = posSharesDecimal.mul(indexDiff).add(position.pendingPurchase);

    // Line 268: Get fractional part to preserve for next distribution
    const decimals = purchased.getDecimals();

    // Lines 271-273: in_remaining = stream_in_supply * position.shares / stream_shares
    const inRemaining = streamInSupply.mul(position.shares).div(streamShares);

    // Lines 276-278: spent = position.in_balance - in_remaining
    spent = position.inBalance.sub(inRemaining);
    position.spent = position.spent.add(spent);
    position.inBalance = inRemaining;
    position.pendingPurchase = decimals;

    // Lines 282-283: floor the purchased amount
    uint256Purchased = purchased.floor();
    position.purchased = position.purchased.add(uint256Purchased);
  }

  // Lines 286-287
  position.index = new Decimal256(streamDistIndex.atomics);
  position.lastUpdated = streamLastUpdatedTime;

  return { purchased: uint256Purchased, spent };
}

// ─── Helper: Subscribe (contract.rs:292-367) ───
export function executeSubscribe(stream, position, amountIn, now) {
  amountIn = amountIn instanceof Uint256 ? amountIn : Uint256.from(amountIn);
  now = BigInt(now);

  syncStreamStatus(stream, now);
  
  if (!(stream.isActive() || stream.isBootstrapping())) {
    throw new Error(`Cannot subscribe: stream is ${stream.status}`);
  }

  syncStream(stream, now);
  const newShares = computeSharesAmount(stream, amountIn, false);

  if (position) {
    // Existing position — sync first, then add
    syncPosition(stream.distIndex, stream.shares, stream.lastUpdated, stream.inSupply, position);
    position.inBalance = position.inBalance.add(amountIn);
    position.shares = position.shares.add(newShares);
  } else {
    // New position
    position = new Position({
      owner: `subscriber_${Date.now()}`,
      inBalance: amountIn,
      shares: newShares,
      index: stream.distIndex,
      lastUpdated: now,
    });
  }

  // Update stream totals
  stream.inSupply = stream.inSupply.add(amountIn);
  stream.shares = stream.shares.add(newShares);

  return position;
}

// ─── Helper: Withdraw (contract.rs:369-436) ───
export function executeWithdraw(stream, position, cap, now) {
  now = BigInt(now);
  
  syncStreamStatus(stream, now);
  if (!(stream.isActive() || stream.isBootstrapping())) {
    throw new Error(`Cannot withdraw: stream is ${stream.status}`);
  }

  syncStream(stream, now);
  syncPosition(stream.distIndex, stream.shares, stream.lastUpdated, stream.inSupply, position);

  const withdrawAmount = cap 
    ? (cap instanceof Uint256 ? cap : Uint256.from(cap)) 
    : Uint256.from(position.inBalance.value);

  if (withdrawAmount.gt(position.inBalance)) {
    throw new Error('Withdraw amount exceeds balance');
  }
  if (withdrawAmount.isZero()) {
    throw new Error('Invalid withdraw amount');
  }

  // Compute shares to burn
  let sharesAmount;
  if (withdrawAmount.eq(position.inBalance)) {
    sharesAmount = Uint256.from(position.shares.value);
  } else {
    sharesAmount = computeSharesAmount(stream, withdrawAmount, true);
  }

  stream.inSupply = stream.inSupply.sub(withdrawAmount);
  stream.shares = stream.shares.sub(sharesAmount);
  position.inBalance = position.inBalance.sub(withdrawAmount);
  position.shares = position.shares.sub(sharesAmount);

  return { withdrawAmount, sharesAmount };
}

// ─── Calculate finalization results (contract.rs:441-638) ───
export function calculateFinalization(stream, exitFeePercent) {
  const exitFeeDecimal = exitFeePercent instanceof Decimal256 
    ? exitFeePercent 
    : new Decimal256(exitFeePercent.toString());

  const thresholdReached = stream.checkThreshold();
  
  if (!thresholdReached) {
    return {
      thresholdReached: false,
      creatorRevenue: Uint256.zero(),
      swapFee: Uint256.zero(),
      tokensDistributed: Uint256.zero(),
      tokensUnsold: stream.outRemaining,
    };
  }

  // swap_fee = spent_in * exit_fee_percent (line 469-471)
  const swapFee = Decimal256.fromRatio(stream.spentIn, Uint256.one())
    .mul(exitFeeDecimal)
    .floor();

  // creator_revenue = spent_in - swap_fee (line 474)
  const creatorRevenue = stream.spentIn.sub(swapFee);

  const tokensDistributed = stream.outAssetAmount.sub(stream.outRemaining);

  return {
    thresholdReached: true,
    creatorRevenue,
    swapFee,
    tokensDistributed,
    tokensUnsold: stream.outRemaining,
  };
}

// ─── Calculate subscriber exit results (contract.rs:700-791) ───
export function calculateExitResults(position, exitFeePercent) {
  const exitFeeDecimal = exitFeePercent instanceof Decimal256 
    ? exitFeePercent 
    : new Decimal256(exitFeePercent.toString());

  const swapFee = Decimal256.fromRatio(position.spent, Uint256.one())
    .mul(exitFeeDecimal)
    .floor();

  return {
    purchased: position.purchased,
    spent: position.spent,
    unspent: position.inBalance,
    swapFee,
    netSpent: position.spent.sub(swapFee),
  };
}

// ─── Query helpers (contract.rs:945-957) ───
export function queryAveragePrice(stream) {
  const totalPurchased = stream.outAssetAmount.sub(stream.outRemaining);
  if (totalPurchased.isZero()) return Decimal256.zero();
  return Decimal256.fromRatio(stream.spentIn, totalPurchased);
}

export function queryLastStreamedPrice(stream) {
  return stream.currentStreamedPrice;
}
