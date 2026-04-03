/**
 * Validation — test vectors extracted from the Rust integration tests 
 * Source: tests/src/tests/streamswap_tests/sync_stream.rs
 * 
 * Runs on app startup in dev mode to verify JS math matches Rust exactly.
 */

import { Uint256, Decimal256 } from './big-decimal.js';
import {
  StreamState, Position, Status,
  syncStreamStatus, syncStream, syncPosition,
  computeSharesAmount, executeSubscribe
} from './streamswap-math.js';

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ VALIDATION FAILED: ${msg}`);
    return false;
  }
  return true;
}

function assertEq(actual, expected, msg) {
  const a = actual instanceof Uint256 ? actual.toString() 
          : actual instanceof Decimal256 ? actual.toString()
          : String(actual);
  const e = String(expected);
  return assert(a === e, `${msg} — expected "${e}", got "${a}"`);
}

/**
 * Test 1: sync_stream_without_subscription (sync_stream.rs:18-244)
 * 
 * Setup:
 * - out_supply = 100, in = 0
 * - start = t+100, end = t+200, bootstrap = t+50
 * - Subscribe 100 in_denom at start+10
 * - Sync at start+20
 * 
 * Expected:
 * - diff = (20-10)/(200-110) = 10/90 = 1/9
 * - dist_index = 1/9 * 100 / 100 = 0.11 (truncated)
 * - spent_in = 1/9 * 100 = 11 (truncated)
 * - in_supply = 100 - 11 = 89
 */
function testSyncStreamBasic() {
  const t0 = 1000n; // arbitrary base time
  const stream = new StreamState({
    outAssetAmount: 100,
    bootstrappingStartTime: t0 + 50n,
    startTime: t0 + 100n,
    endTime: t0 + 200n,
    createdAt: t0,
  });

  // Status transitions
  syncStreamStatus(stream, t0);
  let pass = assertEq(stream.status, Status.WAITING, 'Status at t0');
  
  syncStreamStatus(stream, t0 + 60n);
  pass = assertEq(stream.status, Status.BOOTSTRAPPING, 'Status at bootstrap') && pass;
  
  syncStreamStatus(stream, t0 + 110n);
  pass = assertEq(stream.status, Status.ACTIVE, 'Status at active') && pass;

  // Subscribe 100 at start+10
  syncStream(stream, t0 + 110n);
  assertEq(stream.distIndex, '0', 'dist_index before subscription');
  
  const pos = executeSubscribe(stream, null, Uint256.from(100), t0 + 110n);
  
  pass = assertEq(stream.inSupply, '100', 'in_supply after subscribe') && pass;
  pass = assertEq(stream.shares, '100', 'shares after subscribe') && pass;

  // Sync at start+20 (10 seconds of active distribution)
  syncStream(stream, t0 + 120n);

  // diff = (120 - 110) / (200 - 110) = 10/90
  // new_dist = 100 * 10 / 90 = 11 (truncated)
  // spent_in = 100 * 10 / 90 = 11 (truncated)
  // dist_index = 11 / 100 = 0.11
  pass = assertEq(stream.distIndex, '0.11', 'dist_index after sync') && pass;
  pass = assertEq(stream.inSupply, '89', 'in_supply after sync') && pass;
  pass = assertEq(stream.spentIn, '11', 'spent_in after sync') && pass;

  return pass;
}

/**
 * Test 2: sync_stream_during_bootstrapping (sync_stream.rs:246-369)
 * 
 * Subscribe during bootstrapping, sync at start+10
 * Expected: out_remaining = 90, spent_in > 0
 */
function testSyncStreamBootstrapping() {
  const t0 = 1000n;
  const stream = new StreamState({
    outAssetAmount: 100,
    bootstrappingStartTime: t0 + 50n,
    startTime: t0 + 100n,
    endTime: t0 + 200n,
    createdAt: t0,
  });

  // Subscribe during bootstrapping at t0+60
  const pos = executeSubscribe(stream, null, Uint256.from(100), t0 + 60n);
  
  let pass = assertEq(stream.inSupply, '100', 'in_supply after bootstrap subscribe');
  pass = assertEq(stream.distIndex, '0', 'dist_index during bootstrap is zero') && pass;
  pass = assertEq(stream.spentIn, '0', 'spent_in during bootstrap is zero') && pass;

  // Sync at start+10
  syncStreamStatus(stream, t0 + 110n);
  syncStream(stream, t0 + 110n);

  // diff = (110 - 100) / (200 - 60->clamped to 100) = 10/100 = 1/10
  // new_dist = 100 * 10/100 = 10
  // out_remaining = 100 - 10 = 90
  pass = assertEq(stream.outRemaining, '90', 'out_remaining after active sync') && pass;
  
  // in_supply + spent_in should equal original 100
  const total = stream.inSupply.add(stream.spentIn);
  pass = assertEq(total, '100', 'in_supply + spent_in = 100') && pass;

  return pass;
}

/**
 * Test 3: price_feed (sync_stream.rs:371-516)
 * 
 * Setup: 1000 out, 1000 in, sync at 50% → price = 1.0
 * Then add 1000 more in, sync at 75% → price = 3.0
 */
function testPriceFeed() {
  const t0 = 1000n;
  const stream = new StreamState({
    outAssetAmount: 1000,
    bootstrappingStartTime: t0 + 50n,
    startTime: t0 + 100n,
    endTime: t0 + 200n,
    createdAt: t0,
  });

  // Subscribe 1000 at start_time
  const pos1 = executeSubscribe(stream, null, Uint256.from(1000), t0 + 100n);

  // Sync at start+50 (50% through)
  syncStream(stream, t0 + 150n);

  let pass = assertEq(stream.currentStreamedPrice, '1', 'price at 50% with equal in/out');

  // Subscribe 1000 more at start+50
  const pos2 = executeSubscribe(stream, null, Uint256.from(1000), t0 + 150n);

  // Sync at start+75
  syncStream(stream, t0 + 175n);
  
  // Now we have 1500 in_supply and 500 out_remaining from first sync
  // After 2nd sub: in_supply ~= 500 + 1000 = 1500 (approx), out = 500
  // At 75s: diff from 150->175 = 25 / (200-150) = 25/50 = 0.5
  // spent = 1500 * 0.5 = 750, dist = 500 * 0.5 = 250
  // price = 750 / 250 = 3.0
  pass = assertEq(stream.currentStreamedPrice, '3', 'price after 2nd subscription = 3') && pass;

  return pass;
}

/**
 * Test 4: computeSharesAmount
 * First subscriber: 1:1 shares
 * Subsequent: proportional
 */
function testComputeShares() {
  const stream = new StreamState({
    outAssetAmount: 1000,
    bootstrappingStartTime: 50n,
    startTime: 100n,
    endTime: 200n,
    createdAt: 0n,
  });

  // First subscriber — 1:1
  const shares1 = computeSharesAmount(stream, Uint256.from(500), false);
  let pass = assertEq(shares1, '500', 'First subscriber shares = amount');

  // After first subscriber
  stream.shares = Uint256.from(500);
  stream.inSupply = Uint256.from(500);

  // Second subscriber with same amount → same shares
  const shares2 = computeSharesAmount(stream, Uint256.from(500), false);
  pass = assertEq(shares2, '500', 'Equal second subscriber shares') && pass;

  // Round up for withdrawal
  const shares3 = computeSharesAmount(stream, Uint256.from(250), true);
  pass = assertEq(shares3, '250', 'Withdrawal shares rounded up') && pass;

  return pass;
}

/**
 * Test 5: syncPosition basic
 */
function testSyncPosition() {
  const stream = new StreamState({
    outAssetAmount: 1000,
    bootstrappingStartTime: 50n,
    startTime: 100n,
    endTime: 200n,
    createdAt: 0n,
  });

  // Start with 100 subscribers shares, subscribe at start
  const pos = executeSubscribe(stream, null, Uint256.from(100), 100n);

  // Advance to halfway
  syncStreamStatus(stream, 150n);
  syncStream(stream, 150n);

  // Now sync position
  const result = syncPosition(
    stream.distIndex,
    stream.shares,
    stream.lastUpdated,
    stream.inSupply,
    pos
  );

  let pass = assert(!result.purchased.isZero(), 'Position purchased > 0 after sync');
  pass = assert(!result.spent.isZero(), 'Position spent > 0 after sync') && pass;
  
  // Total should be consistent
  const totalInCheck = pos.inBalance.add(pos.spent);
  pass = assertEq(totalInCheck, '100', 'Position in_balance + spent = original deposit') && pass;

  return pass;
}

export function runValidation() {
  console.log('🔬 Running StreamSwap Math Validation...');
  const tests = [
    { name: 'Basic sync_stream', fn: testSyncStreamBasic },
    { name: 'Bootstrapping sync', fn: testSyncStreamBootstrapping },
    { name: 'Price feed', fn: testPriceFeed },
    { name: 'Compute shares', fn: testComputeShares },
    { name: 'Sync position', fn: testSyncPosition },
  ];

  let allPass = true;
  for (const test of tests) {
    try {
      const pass = test.fn();
      if (pass) {
        console.log(`  ✅ ${test.name}`);
      } else {
        allPass = false;
      }
    } catch (e) {
      console.error(`  ❌ ${test.name}: ${e.message}`);
      allPass = false;
    }
  }

  if (allPass) {
    console.log('✅ All StreamSwap math validations PASSED');
  } else {
    console.error('⚠️ Some validations FAILED — check output above');
  }
  
  return allPass;
}
