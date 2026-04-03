import { MonteCarloEngine } from './src/engine/monte-carlo.js';

const streamConfig = {
  outSupply: 1000000,
  outDenom: 'TOKEN',
  inDenom: 'USDC',
  inPrice: 1.0,
  targetPrice: 0.1,
  bootstrapDuration: 2 * 86400,
  streamDuration: 7 * 86400,
  exitFeePercent: 0.01,
  threshold: 0,
  creationFee: 100,
  poolAllocationPercent: 0,
  timeSteps: 50,
};

const subscriberConfig = {
  totalRaiseTarget: 500000,
  raiseUncertainty: 0.3,
  inflowPattern: 'front-loaded',
  avgSubscription: 2500,
  whaleFactor: 2,
  withdrawalRate: 0.1,
  withdrawalTiming: 'late',
  withdrawalAmount: 'full',
  bootstrapSubscriptionRate: 0.3,
};

async function test() {
  console.log("Starting simulation check...");
  try {
    const engine = new MonteCarloEngine();
    const results = await engine.run(streamConfig, subscriberConfig, {
      numRuns: 10,
      onProgress: (current, total) => {
        console.log(`Progress: ${current}/${total}`);
      }
    });

    console.log("Simulation complete!");
    console.log(`Median Revenue: $${results.revenue.median}`);
    console.log(`Median Price: $${results.averagePrice.median}`);
    console.log(`Median Tokens Distributed: ${results.tokensDistributed.median}`);
  } catch (error) {
    console.error("Simulation failed:", error);
  }
}

test();
