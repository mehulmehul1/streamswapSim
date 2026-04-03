/**
 * StreamSwap Simulator — Main Application
 * 
 * Wires the simulation engine to the UI, handles state management,
 * chart rendering, gallery persistence, and responsive layout.
 */

import './style.css';
import { Chart, registerables } from 'chart.js';
import { MonteCarloEngine } from './engine/monte-carlo.js';
import { runValidation } from './engine/validation.js';
import { fetchPrices, getPrice } from './engine/price-feed.js';
import { formatCurrency, formatPercent, formatTokens, formatDuration } from './utils/formatters.js';

Chart.register(...registerables);

// ─── Chart.js Global Defaults (dark theme) ───
Chart.defaults.color = '#94a3b8';
Chart.defaults.borderColor = 'rgba(255,255,255,0.06)';
Chart.defaults.font.family = "'Inter', sans-serif";
Chart.defaults.font.size = 11;
Chart.defaults.plugins.legend.display = false;
Chart.defaults.plugins.tooltip.backgroundColor = 'rgba(12, 16, 25, 0.95)';
Chart.defaults.plugins.tooltip.titleFont = { weight: '600' };
Chart.defaults.plugins.tooltip.bodyFont = { family: "'JetBrains Mono', monospace", size: 11 };
Chart.defaults.plugins.tooltip.borderColor = 'rgba(255,255,255,0.1)';
Chart.defaults.plugins.tooltip.borderWidth = 1;
Chart.defaults.plugins.tooltip.padding = 10;
Chart.defaults.plugins.tooltip.cornerRadius = 8;
Chart.defaults.elements.point.radius = 0;
Chart.defaults.elements.point.hoverRadius = 4;
Chart.defaults.elements.line.borderWidth = 2;
Chart.defaults.elements.line.tension = 0.3;
Chart.defaults.scales.linear = Chart.defaults.scales.linear || {};

// ─── State ───
let currentResults = null;
let charts = {};
let savedRuns = JSON.parse(localStorage.getItem('streamswap_saved_runs') || '[]');

// ─── Initialization ───
async function init() {
  // Run math validation
  const valid = runValidation();
  if (valid) {
    document.getElementById('validation-badge').style.display = 'flex';
  }

  // Fetch live prices
  await fetchPrices();
  updatePriceDisplay();

  // Bind events
  bindRangeSliders();
  bindTabs();
  bindButtons();
  bindKeyboardShortcuts();
  bindNavigation();
  renderGallery();
}

// ─── Read Config from UI ───
function getStreamConfig() {
  const inDenom = document.getElementById('cfg-in-denom').value;
  const inPrice = getPrice(inDenom);
  const targetPrice = parseFloat(document.getElementById('cfg-target-price').value) || 0.10;
  const outSupply = parseInt(document.getElementById('cfg-out-supply').value) || 1000000;
  
  // Convert USD threshold to in_denom units
  const thresholdUsd = parseFloat(document.getElementById('cfg-threshold').value) || 0;
  const threshold = thresholdUsd > 0 ? Math.round(thresholdUsd / inPrice) : null;

  return {
    outSupply,
    outDenom: document.getElementById('cfg-token-name').value || 'TOKEN',
    inDenom,
    inPrice,
    targetPrice,
    bootstrapDuration: parseInt(document.getElementById('cfg-bootstrap').value) * 86400, // days → seconds
    streamDuration: parseInt(document.getElementById('cfg-duration').value) * 86400,
    exitFeePercent: parseFloat(document.getElementById('cfg-exit-fee').value) / 100,
    threshold,
    creationFee: 100, // Fixed for now
    poolAllocationPercent: parseFloat(document.getElementById('cfg-pool-alloc').value),
    timeSteps: 200,
  };
}

function getSubscriberConfig() {
  const inDenom = document.getElementById('cfg-in-denom').value;
  const inPrice = getPrice(inDenom);
  
  // Convert USD values to in_denom units
  const totalRaiseUsd = parseFloat(document.getElementById('cfg-total-raise').value) || 500000;
  const avgSubUsd = parseFloat(document.getElementById('cfg-avg-sub').value) || 2500;

  return {
    totalRaiseTarget: Math.round(totalRaiseUsd / inPrice),
    raiseUncertainty: parseFloat(document.getElementById('cfg-uncertainty').value) / 100,
    inflowPattern: document.getElementById('cfg-inflow-pattern').value,
    avgSubscription: Math.round(avgSubUsd / inPrice),
    whaleFactor: parseFloat(document.getElementById('cfg-whale').value),
    withdrawalRate: parseFloat(document.getElementById('cfg-withdraw-rate').value) / 100,
    withdrawalTiming: document.getElementById('cfg-withdraw-timing').value,
    withdrawalAmount: 'full',
    bootstrapSubscriptionRate: 0.3,
  };
}

// ─── Run Simulation ───
async function runSimulation() {
  const btn = document.getElementById('btn-run');
  const progressBar = document.getElementById('progress-bar');
  const progressFill = document.getElementById('progress-fill');
  const statusEl = document.getElementById('sim-status');

  btn.disabled = true;
  btn.textContent = '⏳ Running...';
  progressBar.style.display = 'block';

  const streamConfig = getStreamConfig();
  const subscriberConfig = getSubscriberConfig();
  const startTime = performance.now();

  try {
    const engine = new MonteCarloEngine();
    currentResults = await engine.run(streamConfig, subscriberConfig, {
      numRuns: 1000,
      onProgress: (current, total) => {
        const pct = Math.round((current / total) * 100);
        progressFill.style.width = `${pct}%`;
        statusEl.textContent = `${current} / ${total} simulations`;
      },
    });

    const elapsed = ((performance.now() - startTime) / 1000).toFixed(1);
    statusEl.textContent = `✅ 1,000 runs completed in ${elapsed}s`;

    // Show results
    document.getElementById('results-placeholder').style.display = 'none';
    document.getElementById('results-content').style.display = 'flex';
    document.getElementById('btn-save').disabled = false;

    renderEasyMode(currentResults, streamConfig);
    renderAdvancedMode(currentResults, streamConfig);
  } catch (e) {
    console.error('Simulation error:', e);
    statusEl.textContent = `❌ Error: ${e.message}`;
  }

  btn.disabled = false;
  btn.textContent = '⚡ Run Simulation (1,000 runs)';
  setTimeout(() => { progressBar.style.display = 'none'; }, 2000);
}

// ─── Easy Mode Rendering ───
function renderEasyMode(results, config) {
  const inPrice = config.inPrice;
  const container = document.getElementById('easy-metrics');
  
  const cards = [
    {
      icon: '💰', label: 'Creator Revenue',
      value: formatCurrency(results.revenue.median * inPrice),
      range: `${formatCurrency(results.revenue.p5 * inPrice)} — ${formatCurrency(results.revenue.p95 * inPrice)}`,
      type: 'positive', delay: 1,
    },
    {
      icon: '📊', label: 'Token Price',
      value: formatCurrency(results.averagePrice.median * inPrice, 'USD', false),
      range: `${formatCurrency(results.averagePrice.p5 * inPrice, 'USD', false)} — ${formatCurrency(results.averagePrice.p95 * inPrice, 'USD', false)}`,
      type: 'neutral', delay: 2,
    },
    {
      icon: '🎯', label: 'Threshold Pass',
      value: formatPercent(results.thresholdPassRate),
      range: config.threshold ? `Min: ${formatCurrency(config.threshold * inPrice)}` : 'No threshold set',
      type: results.thresholdPassRate > 0.9 ? 'positive' : results.thresholdPassRate > 0.5 ? 'warning' : 'negative',
      delay: 3,
    },
    {
      icon: '📈', label: 'Tokens Sold',
      value: formatTokens(results.tokensDistributed.median),
      range: `of ${formatTokens(config.outSupply)} total`,
      type: 'neutral', delay: 4,
    },
    {
      icon: '🏛️', label: 'Protocol Fees',
      value: formatCurrency(results.protocolFees.median * inPrice),
      range: `${config.exitFeePercent * 100}% exit fee`,
      type: 'warning', delay: 5,
    },
    {
      icon: '👥', label: 'Subscribers',
      value: results.subscriberCount.median.toFixed(0),
      range: `avg ${formatCurrency(results.totalInflow.median / results.subscriberCount.median * inPrice)} each`,
      type: 'neutral', delay: 6,
    },
  ];

  container.innerHTML = cards.map(c => `
    <div class="metric-card ${c.type} animate-in delay-${c.delay}">
      <div class="metric-icon">${c.icon}</div>
      <div class="metric-label">${c.label}</div>
      <div class="metric-value">${c.value}</div>
      <div class="metric-range">${c.range}</div>
    </div>
  `).join('');

  // Price chart
  renderPriceChart(results, config);
  renderInflowChart(results, config);
}

// ─── Price Chart ───
function renderPriceChart(results, config) {
  if (charts.price) charts.price.destroy();
  
  const bands = results.snapshotBands;
  const labels = bands.map(b => {
    const days = b.time / 86400;
    return days < 0 ? `B${days.toFixed(0)}d` : `${days.toFixed(1)}d`;
  });

  const inPrice = config.inPrice;

  charts.price = new Chart(document.getElementById('chart-price'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'p5-p95',
          data: bands.map(b => b.price.p95 * inPrice),
          fill: '+1',
          backgroundColor: 'rgba(59, 130, 246, 0.05)',
          borderColor: 'transparent',
          pointRadius: 0,
        },
        {
          label: 'p5',
          data: bands.map(b => b.price.p5 * inPrice),
          borderColor: 'transparent',
          pointRadius: 0,
        },
        {
          label: 'p25-p75',
          data: bands.map(b => b.price.p75 * inPrice),
          fill: '+1',
          backgroundColor: 'rgba(59, 130, 246, 0.12)',
          borderColor: 'transparent',
          pointRadius: 0,
        },
        {
          label: 'p25',
          data: bands.map(b => b.price.p25 * inPrice),
          borderColor: 'transparent',
          pointRadius: 0,
        },
        {
          label: 'Median Price',
          data: bands.map(b => b.price.median * inPrice),
          borderColor: '#3b82f6',
          borderWidth: 2.5,
          pointRadius: 0,
          pointHoverRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: {
          grid: { display: false },
          ticks: { maxTicksLimit: 10 },
        },
        y: {
          title: { display: true, text: 'Price (USD)', font: { size: 10 } },
          grid: { color: 'rgba(255,255,255,0.04)' },
        },
      },
      plugins: {
        tooltip: {
          callbacks: {
            label: (ctx) => {
              if (ctx.datasetIndex === 4) return `Median: ${formatCurrency(ctx.raw)}`;
              return null;
            },
          },
        },
      },
    },
  });
}

// ─── Inflow Chart ───
function renderInflowChart(results, config) {
  if (charts.inflow) charts.inflow.destroy();

  const bands = results.snapshotBands;
  const labels = bands.map(b => {
    const days = b.time / 86400;
    return days < 0 ? `B${days.toFixed(0)}d` : `${days.toFixed(1)}d`;
  });

  const inPrice = config.inPrice;

  charts.inflow = new Chart(document.getElementById('chart-inflow'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        {
          label: 'p95',
          data: bands.map(b => b.inflow.p95 * inPrice),
          fill: '+1',
          backgroundColor: 'rgba(16, 185, 129, 0.06)',
          borderColor: 'transparent',
        },
        {
          label: 'p5',
          data: bands.map(b => b.inflow.p5 * inPrice),
          borderColor: 'transparent',
        },
        {
          label: 'Median Inflow',
          data: bands.map(b => b.inflow.median * inPrice),
          borderColor: '#10b981',
          borderWidth: 2.5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } },
        y: {
          title: { display: true, text: 'Spent (USD)', font: { size: 10 } },
          grid: { color: 'rgba(255,255,255,0.04)' },
        },
      },
    },
  });
}

// ─── Advanced Mode Rendering ───
function renderAdvancedMode(results, config) {
  renderHistograms(results, config);
  renderStatsTable(results, config);
  renderTimeSeries(results, config);
  renderFeeBreakdown(results, config);
  renderScenarioTable(results, config);
}

function renderHistograms(results, config) {
  const inPrice = config.inPrice;

  // Revenue histogram
  if (charts.revenueHist) charts.revenueHist.destroy();
  const revValues = results.revenue.values.map(v => v * inPrice);
  const { buckets: revBuckets, counts: revCounts } = histogram(revValues, 30);
  
  charts.revenueHist = new Chart(document.getElementById('chart-revenue-hist'), {
    type: 'bar',
    data: {
      labels: revBuckets.map(b => formatCurrency(b, 'USD')),
      datasets: [{
        data: revCounts,
        backgroundColor: 'rgba(16, 185, 129, 0.5)',
        borderColor: '#10b981',
        borderWidth: 1,
        borderRadius: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 8, font: { size: 9 } } },
        y: { title: { display: true, text: 'Frequency', font: { size: 10 } }, grid: { color: 'rgba(255,255,255,0.04)' } },
      },
    },
  });

  // Price histogram
  if (charts.priceHist) charts.priceHist.destroy();
  const priceValues = results.averagePrice.values.map(v => v * inPrice);
  const { buckets: priceBuckets, counts: priceCounts } = histogram(priceValues, 30);

  charts.priceHist = new Chart(document.getElementById('chart-price-hist'), {
    type: 'bar',
    data: {
      labels: priceBuckets.map(b => formatCurrency(b)),
      datasets: [{
        data: priceCounts,
        backgroundColor: 'rgba(59, 130, 246, 0.5)',
        borderColor: '#3b82f6',
        borderWidth: 1,
        borderRadius: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 8, font: { size: 9 } } },
        y: { title: { display: true, text: 'Frequency', font: { size: 10 } }, grid: { color: 'rgba(255,255,255,0.04)' } },
      },
    },
  });
}

function renderStatsTable(results, config) {
  const inPrice = config.inPrice;
  const table = document.getElementById('stats-table');
  
  const metrics = [
    { name: 'Creator Revenue', stats: results.revenue, fmt: v => formatCurrency(v * inPrice) },
    { name: 'Total Inflow', stats: results.totalInflow, fmt: v => formatCurrency(v * inPrice) },
    { name: 'Avg Token Price', stats: results.averagePrice, fmt: v => formatCurrency(v * inPrice) },
    { name: 'Tokens Distributed', stats: results.tokensDistributed, fmt: v => formatTokens(v) },
    { name: 'Protocol Fees', stats: results.protocolFees, fmt: v => formatCurrency(v * inPrice) },
    { name: 'Subscribers', stats: results.subscriberCount, fmt: v => v.toFixed(0) },
  ];

  table.innerHTML = `
    <thead><tr>
      <th>Metric</th><th>p5</th><th>p25</th><th>Median</th><th>p75</th><th>p95</th><th>Mean</th><th>StdDev</th>
    </tr></thead>
    <tbody>${metrics.map(m => `
      <tr>
        <td style="font-family:var(--font-sans);font-weight:500">${m.name}</td>
        <td>${m.fmt(m.stats.p5)}</td>
        <td>${m.fmt(m.stats.p25)}</td>
        <td style="color:var(--text-primary);font-weight:600">${m.fmt(m.stats.median)}</td>
        <td>${m.fmt(m.stats.p75)}</td>
        <td>${m.fmt(m.stats.p95)}</td>
        <td>${m.fmt(m.stats.mean)}</td>
        <td>${m.fmt(m.stats.stddev)}</td>
      </tr>
    `).join('')}</tbody>
  `;
}

function renderTimeSeries(results, config) {
  const inPrice = config.inPrice;
  const bands = results.snapshotBands;
  const labels = bands.map(b => {
    const days = b.time / 86400;
    return days < 0 ? `B${days.toFixed(0)}d` : `${days.toFixed(1)}d`;
  });

  // Price bands
  if (charts.priceBands) charts.priceBands.destroy();
  charts.priceBands = new Chart(document.getElementById('chart-price-bands'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        { data: bands.map(b => b.price.p95 * inPrice), fill: '+1', backgroundColor: 'rgba(99,102,241,0.05)', borderColor: 'transparent' },
        { data: bands.map(b => b.price.p5 * inPrice), borderColor: 'transparent' },
        { data: bands.map(b => b.price.p75 * inPrice), fill: '+1', backgroundColor: 'rgba(99,102,241,0.12)', borderColor: 'transparent' },
        { data: bands.map(b => b.price.p25 * inPrice), borderColor: 'transparent' },
        { data: bands.map(b => b.price.median * inPrice), borderColor: '#6366f1', borderWidth: 2.5, label: 'Median' },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } },
        y: { title: { display: true, text: 'Price (USD)' }, grid: { color: 'rgba(255,255,255,0.04)' } },
      },
    },
  });

  // Out remaining
  if (charts.outRemaining) charts.outRemaining.destroy();
  charts.outRemaining = new Chart(document.getElementById('chart-out-remaining'), {
    type: 'line',
    data: {
      labels,
      datasets: [{
        data: bands.map(b => b.outRemaining.median),
        borderColor: '#f59e0b',
        borderWidth: 2,
        fill: true,
        backgroundColor: 'rgba(245, 158, 11, 0.08)',
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } },
        y: { title: { display: true, text: 'Tokens Remaining' }, grid: { color: 'rgba(255,255,255,0.04)' } },
      },
    },
  });
}

function renderFeeBreakdown(results, config) {
  const inPrice = config.inPrice;
  const feeMetrics = document.getElementById('fee-metrics');
  
  const totalRevenue = results.revenue.median * inPrice;
  const protocolFee = results.protocolFees.median * inPrice;
  const creationFee = config.creationFee;
  const grossInflow = results.totalInflow.median * inPrice;

  feeMetrics.innerHTML = [
    { icon: '💵', label: 'Gross Inflow', value: formatCurrency(grossInflow), type: 'neutral' },
    { icon: '🏛️', label: 'Protocol Fee', value: formatCurrency(protocolFee), type: 'warning' },
    { icon: '📋', label: 'Creation Fee', value: formatCurrency(creationFee), type: 'warning' },
    { icon: '💰', label: 'Net Revenue', value: formatCurrency(totalRevenue), type: 'positive' },
  ].map(c => `
    <div class="metric-card ${c.type}">
      <div class="metric-icon">${c.icon}</div>
      <div class="metric-label">${c.label}</div>
      <div class="metric-value">${c.value}</div>
    </div>
  `).join('');

  // Waterfall chart
  if (charts.waterfall) charts.waterfall.destroy();
  charts.waterfall = new Chart(document.getElementById('chart-waterfall'), {
    type: 'bar',
    data: {
      labels: ['Gross Inflow', 'Protocol Fee', 'Creation Fee', 'Net Revenue'],
      datasets: [{
        data: [grossInflow, -protocolFee, -creationFee, totalRevenue],
        backgroundColor: [
          'rgba(59, 130, 246, 0.6)',
          'rgba(244, 63, 94, 0.6)',
          'rgba(244, 63, 94, 0.4)',
          'rgba(16, 185, 129, 0.6)',
        ],
        borderColor: ['#3b82f6', '#f43f5e', '#f43f5e', '#10b981'],
        borderWidth: 1,
        borderRadius: 4,
      }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false } },
        y: { grid: { color: 'rgba(255,255,255,0.04)' } },
      },
    },
  });
}

function renderScenarioTable(results, config) {
  const inPrice = config.inPrice;
  const table = document.getElementById('scenario-table');
  
  table.innerHTML = `
    <thead><tr>
      <th>Parameter</th><th>Current Value</th>
    </tr></thead>
    <tbody>
      <tr><td>Token</td><td>${config.outDenom}</td></tr>
      <tr><td>Supply</td><td>${formatTokens(config.outSupply)}</td></tr>
      <tr><td>Stream Duration</td><td>${formatDuration(config.streamDuration)}</td></tr>
      <tr><td>Bootstrap Duration</td><td>${formatDuration(config.bootstrapDuration)}</td></tr>
      <tr><td>Exit Fee</td><td>${formatPercent(config.exitFeePercent)}</td></tr>
      <tr><td>Threshold</td><td>${config.threshold ? formatCurrency(config.threshold * inPrice) : 'None'}</td></tr>
      <tr><td>Target Raise</td><td>${formatCurrency(results.totalInflow.median * inPrice)}</td></tr>
      <tr><td colspan="2" style="border-top:2px solid var(--glass-border);font-weight:600;color:var(--text-primary)">Results (Median)</td></tr>
      <tr><td>Revenue</td><td style="color:var(--positive)">${formatCurrency(results.revenue.median * inPrice)}</td></tr>
      <tr><td>Token Price</td><td>${formatCurrency(results.averagePrice.median * inPrice)}</td></tr>
      <tr><td>Tokens Sold</td><td>${formatTokens(results.tokensDistributed.median)} / ${formatTokens(config.outSupply)}</td></tr>
      <tr><td>Threshold Pass</td><td>${formatPercent(results.thresholdPassRate)}</td></tr>
    </tbody>
  `;
}

// ─── Histogram helper ───
function histogram(values, numBuckets) {
  if (values.length === 0) return { buckets: [], counts: [] };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const bucketSize = range / numBuckets;
  
  const counts = new Array(numBuckets).fill(0);
  const buckets = [];
  
  for (let i = 0; i < numBuckets; i++) {
    buckets.push(min + (i + 0.5) * bucketSize);
  }
  
  for (const v of values) {
    let idx = Math.floor((v - min) / bucketSize);
    if (idx >= numBuckets) idx = numBuckets - 1;
    if (idx < 0) idx = 0;
    counts[idx]++;
  }
  
  return { buckets, counts };
}

// ─── UI Binding ───
function bindRangeSliders() {
  const sliders = [
    { id: 'cfg-duration', valId: 'cfg-duration-val', fmt: v => `${v}d` },
    { id: 'cfg-bootstrap', valId: 'cfg-bootstrap-val', fmt: v => `${v}d` },
    { id: 'cfg-exit-fee', valId: 'cfg-exit-fee-val', fmt: v => `${parseFloat(v).toFixed(1)}%` },
    { id: 'cfg-pool-alloc', valId: 'cfg-pool-alloc-val', fmt: v => `${v}%` },
    { id: 'cfg-uncertainty', valId: 'cfg-uncertainty-val', fmt: v => `±${v}%` },
    { id: 'cfg-whale', valId: 'cfg-whale-val', fmt: v => `${parseFloat(v).toFixed(1)}x` },
    { id: 'cfg-withdraw-rate', valId: 'cfg-withdraw-rate-val', fmt: v => `${v}%` },
  ];
  
  for (const s of sliders) {
    const el = document.getElementById(s.id);
    const valEl = document.getElementById(s.valId);
    if (el && valEl) {
      el.addEventListener('input', () => { valEl.textContent = s.fmt(el.value); });
    }
  }
}

function bindTabs() {
  // Mode tabs (Easy/Advanced)
  document.getElementById('mode-tabs')?.addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    document.querySelectorAll('#mode-tabs .tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const mode = tab.dataset.mode;
    document.getElementById('tab-easy').classList.toggle('active', mode === 'easy');
    document.getElementById('tab-advanced').classList.toggle('active', mode === 'advanced');
  });

  // Advanced sub-tabs
  document.getElementById('adv-tabs')?.addEventListener('click', (e) => {
    const tab = e.target.closest('.adv-tab');
    if (!tab) return;
    document.querySelectorAll('.adv-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const advMode = tab.dataset.adv;
    document.querySelectorAll('#tab-advanced > .tab-content').forEach(tc => {
      tc.classList.toggle('active', tc.id === `adv-${advMode}`);
    });
  });
}

function bindButtons() {
  document.getElementById('btn-run').addEventListener('click', runSimulation);
  
  document.getElementById('btn-save').addEventListener('click', () => {
    if (!currentResults) return;
    const config = getStreamConfig();
    const subConfig = getSubscriberConfig();
    
    const run = {
      id: Date.now(),
      name: `${config.outDenom} — ${formatCurrency(currentResults.revenue.median * config.inPrice)}`,
      date: new Date().toISOString(),
      config,
      subConfig,
      summary: {
        revenue: currentResults.revenue.median * config.inPrice,
        price: currentResults.averagePrice.median * config.inPrice,
        thresholdPass: currentResults.thresholdPassRate,
        subscribers: currentResults.subscriberCount.median,
        tokensSold: currentResults.tokensDistributed.median,
      },
    };
    
    savedRuns.unshift(run);
    if (savedRuns.length > 50) savedRuns = savedRuns.slice(0, 50);
    localStorage.setItem('streamswap_saved_runs', JSON.stringify(savedRuns));
    renderGallery();
    
    document.getElementById('sim-status').textContent = '💾 Saved!';
  });

  document.getElementById('btn-reset').addEventListener('click', () => {
    document.getElementById('results-placeholder').style.display = 'flex';
    document.getElementById('results-content').style.display = 'none';
    document.getElementById('btn-save').disabled = true;
    document.getElementById('sim-status').textContent = '';
    currentResults = null;
  });
}

function bindKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runSimulation();
    }
  });
}

function bindNavigation() {
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const view = btn.dataset.view;
      document.getElementById('view-simulator').style.display = view === 'simulator' ? 'grid' : 'none';
      document.getElementById('view-gallery').style.display = view === 'gallery' ? 'block' : 'none';
    });
  });
}

// ─── Gallery ───
function renderGallery() {
  const container = document.getElementById('gallery-container');
  if (!container) return;
  
  if (savedRuns.length === 0) {
    container.innerHTML = `
      <div class="gallery-empty">
        <div class="gallery-empty-icon">📂</div>
        <div>No saved simulation runs yet.</div>
        <div style="font-size:0.78rem;margin-top:var(--space-sm)">Run a simulation and click "Save Run" to add it here.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = `<div class="gallery-grid">${savedRuns.map(run => `
    <div class="gallery-card" data-run-id="${run.id}">
      <div class="gallery-card-title">${run.name}</div>
      <div class="gallery-card-meta">${new Date(run.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
      <div class="gallery-card-stats">
        <div class="gallery-stat">
          <div class="gallery-stat-label">Revenue</div>
          ${formatCurrency(run.summary.revenue)}
        </div>
        <div class="gallery-stat">
          <div class="gallery-stat-label">Price</div>
          ${formatCurrency(run.summary.price)}
        </div>
        <div class="gallery-stat">
          <div class="gallery-stat-label">Threshold</div>
          ${formatPercent(run.summary.thresholdPass)}
        </div>
        <div class="gallery-stat">
          <div class="gallery-stat-label">Subscribers</div>
          ${run.summary.subscribers.toFixed(0)}
        </div>
      </div>
      <div class="gallery-actions">
        <button class="btn btn-secondary" style="flex:1;font-size:0.78rem;padding:6px 10px" onclick="loadRun(${run.id})">
          ↺ Re-run with tweaks
        </button>
        <button class="btn btn-secondary btn-icon" style="font-size:0.78rem" onclick="deleteRun(${run.id})">
          🗑
        </button>
      </div>
    </div>
  `).join('')}</div>`;
}

// Global functions for gallery buttons
window.loadRun = function(id) {
  const run = savedRuns.find(r => r.id === id);
  if (!run) return;
  
  // Load config into form
  const c = run.config;
  const s = run.subConfig;
  
  document.getElementById('cfg-token-name').value = c.outDenom || 'TOKEN';
  document.getElementById('cfg-out-supply').value = c.outSupply;
  document.getElementById('cfg-target-price').value = c.targetPrice || 0.10;
  document.getElementById('cfg-in-denom').value = c.inDenom || 'USDC';
  document.getElementById('cfg-duration').value = c.streamDuration / 86400;
  document.getElementById('cfg-duration-val').textContent = `${c.streamDuration / 86400}d`;
  document.getElementById('cfg-bootstrap').value = c.bootstrapDuration / 86400;
  document.getElementById('cfg-bootstrap-val').textContent = `${c.bootstrapDuration / 86400}d`;
  document.getElementById('cfg-exit-fee').value = c.exitFeePercent * 100;
  document.getElementById('cfg-exit-fee-val').textContent = `${(c.exitFeePercent * 100).toFixed(1)}%`;
  document.getElementById('cfg-pool-alloc').value = c.poolAllocationPercent;
  document.getElementById('cfg-pool-alloc-val').textContent = `${c.poolAllocationPercent}%`;
  document.getElementById('cfg-threshold').value = c.threshold ? c.threshold * c.inPrice : 0;
  
  if (s) {
    document.getElementById('cfg-total-raise').value = s.totalRaiseTarget * (c.inPrice || 1);
    document.getElementById('cfg-uncertainty').value = (s.raiseUncertainty || 0.3) * 100;
    document.getElementById('cfg-uncertainty-val').textContent = `±${((s.raiseUncertainty || 0.3) * 100).toFixed(0)}%`;
    document.getElementById('cfg-inflow-pattern').value = s.inflowPattern || 'front-loaded';
    document.getElementById('cfg-avg-sub').value = s.avgSubscription * (c.inPrice || 1);
    document.getElementById('cfg-whale').value = s.whaleFactor || 2;
    document.getElementById('cfg-whale-val').textContent = `${(s.whaleFactor || 2).toFixed(1)}x`;
    document.getElementById('cfg-withdraw-rate').value = (s.withdrawalRate || 0.1) * 100;
    document.getElementById('cfg-withdraw-rate-val').textContent = `${((s.withdrawalRate || 0.1) * 100).toFixed(0)}%`;
  }
  
  // Switch to simulator view
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.querySelector('[data-view="simulator"]').classList.add('active');
  document.getElementById('view-simulator').style.display = 'grid';
  document.getElementById('view-gallery').style.display = 'none';
};

window.deleteRun = function(id) {
  savedRuns = savedRuns.filter(r => r.id !== id);
  localStorage.setItem('streamswap_saved_runs', JSON.stringify(savedRuns));
  renderGallery();
};

// ─── Price Display Update ───
function updatePriceDisplay() {
  const select = document.getElementById('cfg-in-denom');
  const updateOption = () => {
    const denom = select.value;
    const price = getPrice(denom);
    const options = select.options;
    for (let i = 0; i < options.length; i++) {
      const d = options[i].value;
      const p = getPrice(d);
      options[i].textContent = `${d} ($${p.toLocaleString()})`;
    }
  };
  updateOption();
  select.addEventListener('change', updateOption);
}

// ─── Boot ───
init();
