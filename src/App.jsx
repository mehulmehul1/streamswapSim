import React, { useState, useMemo } from 'react';
import { useSimulation } from './hooks/useSimulation';
import { useGallery } from './hooks/useGallery';
import { Card, CardHeader, CardTitle, CardContent } from './components/ui/card';
import { Input } from './components/ui/input';
import { Button } from './components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs';
import { Slider } from './components/ui/slider';
import { Progress } from './components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './components/ui/tooltip';
import { Info } from 'lucide-react';
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip as ChartTooltip, Legend, Filler, BarElement } from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Title, ChartTooltip, Legend, Filler);

ChartJS.defaults.color = '#94a3b8';
ChartJS.defaults.borderColor = 'rgba(255,255,255,0.06)';
ChartJS.defaults.plugins.legend.display = false;
ChartJS.defaults.elements.point.radius = 0;
ChartJS.defaults.elements.point.hoverRadius = 5;
ChartJS.defaults.elements.line.borderWidth = 2;

function formatCurrency(val, currency = 'USD', showCents = true) {
  if (val === undefined || isNaN(val)) return '-';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: showCents ? 0 : 0, maximumFractionDigits: val < 1 && showCents ? 4 : 0 }).format(val);
}
function formatTokens(val) {
  if (val === undefined || isNaN(val)) return '-';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(val);
}
function formatPercent(val) {
  if (val === undefined || isNaN(val)) return '-';
  return (val * 100).toFixed(1) + '%';
}
function histogram(values, numBuckets) {
  if (!values || values.length === 0) return { buckets: [], counts: [] };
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

function getSeconds(value, unit) {
  const v = Number(value) || 0;
  return unit === 'hours' ? v * 3600 : v * 86400;
}

const InfoLabel = ({ label, tooltipContent }) => (
  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
    {label}
    <Tooltip>
      <TooltipTrigger type="button" className="cursor-help text-muted-foreground/50 hover:text-muted-foreground transition-colors">
        <Info className="w-3.5 h-3.5" />
      </TooltipTrigger>
      <TooltipContent className="max-w-[200px] text-xs">
        {tooltipContent}
      </TooltipContent>
    </Tooltip>
  </label>
);

export default function App() {
  const { runSimulation, reset, isSimulating, progress, results, error, statusText } = useSimulation();
  const { savedRuns, saveRun, deleteRun } = useGallery();

  const [activeView, setActiveView] = useState('simulator');

  const [config, setConfig] = useState({
    outDenom: 'MYTOKEN', outSupply: 1000000, targetPrice: 0.10, inDenom: 'USDC', 
    streamDuration: 7, streamUnit: 'days', bootstrapDuration: 3, bootstrapUnit: 'days', 
    threshold: 0, exitFeePercent: 1.0, poolAlloc: 0
  });

  const [subConfig, setSubConfig] = useState({
    totalRaise: 500000, raiseUncertainty: 30, inflowPattern: 'front-loaded', avgSub: 2500, whaleFactor: 2.0, withdrawRate: 10, withdrawTiming: 'late'
  });

  const handleRun = () => {
    const streamConf = {
      outSupply: Number(config.outSupply), outDenom: config.outDenom, inDenom: config.inDenom, inPrice: 1.0, targetPrice: Number(config.targetPrice),
      bootstrapDuration: getSeconds(config.bootstrapDuration, config.bootstrapUnit), 
      streamDuration: getSeconds(config.streamDuration, config.streamUnit),
      exitFeePercent: Number(config.exitFeePercent) / 100, threshold: Number(config.threshold) || null, creationFee: 100, poolAllocationPercent: Number(config.poolAlloc), timeSteps: 200
    };
    const subscriberConf = {
      totalRaiseTarget: Number(subConfig.totalRaise), raiseUncertainty: Number(subConfig.raiseUncertainty) / 100, inflowPattern: subConfig.inflowPattern,
      avgSubscription: Number(subConfig.avgSub), whaleFactor: Number(subConfig.whaleFactor), withdrawalRate: Number(subConfig.withdrawRate) / 100,
      withdrawalTiming: subConfig.withdrawTiming, withdrawalAmount: 'full', bootstrapSubscriptionRate: 0.3
    };
    runSimulation(streamConf, subscriberConf, 1000);
  };

  const handleSaveRun = () => {
    if (!results) return;
    saveRun({
      id: Date.now(),
      name: `${config.outDenom} — ${formatCurrency(results.revenue.median)}`,
      date: new Date().toISOString(),
      config,
      subConfig,
      summary: {
        revenue: results.revenue.median,
        price: results.averagePrice.median,
        thresholdPass: results.thresholdPassRate,
        subscribers: results.subscriberCount.median,
        tokensSold: results.tokensDistributed.median,
      }
    });
  };

  const loadRun = (run) => {
    setConfig(run.config);
    setSubConfig(run.subConfig);
    reset();
    setActiveView('simulator');
  };

  const chartCommonOptions = {
    responsive: true, maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10 } }, y: { grid: { color: 'rgba(255,255,255,0.05)' } } }
  };

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
        <header className="border-b bg-card border-border px-6 py-4 flex items-center justify-between shadow-sm z-10 sticky top-0">
          <div className="flex items-center gap-3">
            <div className="text-xl font-bold bg-gradient-to-br from-blue-500 to-indigo-600 text-white w-8 h-8 flex items-center justify-center rounded-md shadow-lg shadow-blue-500/20">⚡</div>
            <div className="text-lg font-semibold tracking-tight">StreamSwap <span className="text-muted-foreground font-normal">Simulator</span></div>
          </div>
          <div className="flex gap-2">
            <Button variant={activeView === 'simulator' ? 'default' : 'ghost'} onClick={() => setActiveView('simulator')} size="sm">Simulator</Button>
            <Button variant={activeView === 'gallery' ? 'default' : 'ghost'} onClick={() => setActiveView('gallery')} size="sm">Gallery <span className="ml-2 text-xs bg-muted px-1.5 py-0.5 rounded-full">{savedRuns.length}</span></Button>
          </div>
        </header>

        {activeView === 'gallery' ? (
          <main className="flex-1 p-6 lg:p-12 overflow-y-auto w-full max-w-7xl mx-auto">
            <div className="flex items-center justify-between mb-8">
              <h2 className="text-2xl font-bold tracking-tight">Saved Simulations</h2>
              <p className="text-muted-foreground text-sm">Review or re-run historical snapshots</p>
            </div>
            
            {savedRuns.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-muted-foreground border border-dashed rounded-lg">
                <div className="text-4xl mb-4">📂</div>
                <p>No saved simulation runs yet.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {savedRuns.map(run => (
                  <Card key={run.id} className="hover:border-primary/50 transition-colors cursor-pointer group flex flex-col">
                    <CardHeader className="pb-3 border-b border-border/50">
                      <CardTitle className="text-md flex justify-between items-center">
                        <span>{run.name}</span>
                        <span className="text-xs text-muted-foreground font-normal bg-muted px-2 py-0.5 rounded-sm">{new Date(run.date).toLocaleDateString()}</span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-4 flex-1">
                      <div className="grid grid-cols-2 gap-y-4 gap-x-2 text-sm">
                        <div><div className="text-xs text-muted-foreground">Price</div><div className="font-mono font-medium">{formatCurrency(run.summary.price)}</div></div>
                        <div><div className="text-xs text-muted-foreground">Tokens Sold</div><div className="font-mono font-medium">{formatTokens(run.summary.tokensSold)}</div></div>
                        <div><div className="text-xs text-muted-foreground">Subscribers</div><div className="font-mono font-medium">{run.summary.subscribers?.toFixed(0) || 0}</div></div>
                        <div><div className="text-xs text-muted-foreground">Threshold Pass</div><div className="font-mono font-medium">{formatPercent(run.summary.thresholdPass)}</div></div>
                      </div>
                      <div className="flex gap-2 mt-6">
                        <Button variant="secondary" className="w-full text-xs" onClick={() => loadRun(run)}>↺ Re-run</Button>
                        <Button variant="destructive" size="icon" className="shrink-0" onClick={() => deleteRun(run.id)}>🗑</Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </main>
        ) : (
          <main className="flex-1 flex flex-col lg:flex-row overflow-hidden relative">
            <aside className="w-full lg:w-[450px] shrink-0 border-r border-border bg-muted/10 p-4 lg:p-6 overflow-y-auto space-y-6">
              
              <Card className="bg-card shadow-sm border-border/50">
                <CardHeader className="pb-3 border-b border-border/50"><CardTitle className="text-sm font-medium flex gap-2">🪙 Token Sale Config</CardTitle></CardHeader>
                <CardContent className="pt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5"><InfoLabel label="Token Name" tooltipContent="The symbol or ticker for the token being sold." /><Input value={config.outDenom} onChange={e => setConfig({...config, outDenom: e.target.value})} className="h-8 text-sm" /></div>
                    <div className="space-y-1.5"><InfoLabel label="Total Supply" tooltipContent="Maximum number of tokens available in the sale." /><Input type="number" value={config.outSupply} onChange={e => setConfig({...config, outSupply: e.target.value})} className="h-8 text-sm font-mono" /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5"><InfoLabel label="Price Target" tooltipContent="The expected fair market value or target price. Useful context for determining raise amounts." /><Input type="number" step="0.01" value={config.targetPrice} onChange={e => setConfig({...config, targetPrice: e.target.value})} className="h-8 text-sm font-mono" /></div>
                    <div className="space-y-1.5">
                      <InfoLabel label="Currency" tooltipContent="The incoming currency users deposit to participate." />
                      <Select value={config.inDenom} onValueChange={v => setConfig({...config, inDenom: v})}>
                        <SelectTrigger className="h-8 py-0"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="USDC">USDC</SelectItem><SelectItem value="ETH">ETH</SelectItem><SelectItem value="SOL">SOL</SelectItem></SelectContent>
                      </Select>
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5"><InfoLabel label="Stream Time" tooltipContent="How long the token stream is active for users to deposit or withdraw." />
                      <div className="flex gap-2">
                        <Input type="number" value={config.streamDuration} onChange={e => setConfig({...config, streamDuration: e.target.value})} className="h-8 text-sm font-mono w-full" />
                        <Select value={config.streamUnit} onValueChange={v => setConfig({...config, streamUnit: v})}>
                          <SelectTrigger className="h-8 py-0 w-[90px]"><SelectValue /></SelectTrigger>
                          <SelectContent><SelectItem value="hours">Hours</SelectItem><SelectItem value="days">Days</SelectItem></SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="space-y-1.5"><InfoLabel label="Bootstrap Time" tooltipContent="Initial period before streaming officially starts, used to gather initial capital and establish starting price." />
                      <div className="flex gap-2">
                         <Input type="number" value={config.bootstrapDuration} onChange={e => setConfig({...config, bootstrapDuration: e.target.value})} className="h-8 text-sm font-mono w-full" />
                         <Select value={config.bootstrapUnit} onValueChange={v => setConfig({...config, bootstrapUnit: v})}>
                           <SelectTrigger className="h-8 py-0 w-[90px]"><SelectValue /></SelectTrigger>
                           <SelectContent><SelectItem value="hours">Hours</SelectItem><SelectItem value="days">Days</SelectItem></SelectContent>
                         </Select>
                       </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5"><InfoLabel label="Min Threshold" tooltipContent="The minimum raise required. If this value is not met, the stream falls back and the sale concludes unsuccessfully." /><Input type="number" value={config.threshold} onChange={e => setConfig({...config, threshold: e.target.value})} className="h-8 text-sm font-mono" placeholder="0 = None" /></div>
                    <div className="space-y-3 pt-1">
                      <div className="flex justify-between items-center"><InfoLabel label="Pool Alloc" tooltipContent="Percentage of all tokens diverted away from the sale directly to an LP pair." /><span className="text-xs font-mono">{config.poolAlloc}%</span></div>
                      <Slider min={0} max={100} step={1} value={[config.poolAlloc]} onValueChange={v => setConfig({...config, poolAlloc: v[0]})} />
                    </div>
                  </div>
                  <div className="pt-2">
                    <div className="space-y-3">
                      <div className="flex justify-between items-center"><InfoLabel label="Exit Fee" tooltipContent="Fee charged to users who choose to withdraw their capital mid-stream." /><span className="text-xs font-mono">{config.exitFeePercent.toFixed(1)}%</span></div>
                      <Slider min={0} max={5} step={0.1} value={[config.exitFeePercent]} onValueChange={v => setConfig({...config, exitFeePercent: v[0]})} />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card className="bg-card shadow-sm border-border/50">
                <CardHeader className="pb-3 border-b border-border/50"><CardTitle className="text-sm font-medium flex gap-2">👥 Subscriber Model</CardTitle></CardHeader>
                <CardContent className="pt-4 space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5"><InfoLabel label="Target Raise" tooltipContent="The total cumulative value users are expected to supply." /><Input type="number" value={subConfig.totalRaise} onChange={e => setSubConfig({...subConfig, totalRaise: e.target.value})} className="h-8 text-sm font-mono" /></div>
                    <div className="space-y-1.5"><InfoLabel label="Avg User Size" tooltipContent="The average portfolio capacity or deposit per individual user." /><Input type="number" value={subConfig.avgSub} onChange={e => setSubConfig({...subConfig, avgSub: e.target.value})} className="h-8 text-sm font-mono" /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-6 pt-2">
                    <div className="space-y-3">
                      <div className="flex justify-between items-center"><InfoLabel label="Uncertainty" tooltipContent="Variability factor in total raise. ±30% means simulated results naturally scatter up and down 30%." /><span className="text-xs font-mono">±{subConfig.raiseUncertainty}%</span></div>
                      <Slider min={0} max={100} step={5} value={[subConfig.raiseUncertainty]} onValueChange={v => setSubConfig({...subConfig, raiseUncertainty: v[0]})} />
                    </div>
                    <div className="space-y-3">
                      <div className="flex justify-between items-center"><InfoLabel label="Whale Factor" tooltipContent="Power law distribution of liquidity. 2x implies significant skew towards large scale 'whale' deposits vs retail." /><span className="text-xs font-mono">{subConfig.whaleFactor.toFixed(1)}x</span></div>
                      <Slider min={1} max={10} step={0.5} value={[subConfig.whaleFactor]} onValueChange={v => setSubConfig({...subConfig, whaleFactor: v[0]})} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4 pt-2">
                    <div className="space-y-1.5">
                      <InfoLabel label="Inflow Pattern" tooltipContent="Timing distribution of users joining. Do they jump in early or trickle in over the stream?" />
                      <Select value={subConfig.inflowPattern} onValueChange={v => setSubConfig({...subConfig, inflowPattern: v})}>
                        <SelectTrigger className="h-8 text-xs py-0"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="front-loaded">Front-loaded</SelectItem><SelectItem value="flat">Flat/Steady</SelectItem><SelectItem value="back-loaded">Back-loaded</SelectItem></SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <InfoLabel label="Panic Drop" tooltipContent="Simulates a market crash or token sell-off where users massively withdraw funds." />
                      <Select value={subConfig.withdrawTiming} onValueChange={v => setSubConfig({...subConfig, withdrawTiming: v})}>
                        <SelectTrigger className="h-8 text-xs py-0"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="none">None</SelectItem><SelectItem value="early">Early Stream</SelectItem><SelectItem value="late">Late Stream</SelectItem></SelectContent>
                      </Select>
                    </div>
                  </div>
                  {subConfig.withdrawTiming !== 'none' && (
                    <div className="pt-2">
                      <div className="space-y-3">
                        <div className="flex justify-between items-center"><InfoLabel label="Withdraw Rate" tooltipContent="When panic hits, the percentage of currently locked liquidity that gets immediately withdrawn." /><span className="text-xs font-mono">{subConfig.withdrawRate}%</span></div>
                        <Slider min={0} max={80} step={1} value={[subConfig.withdrawRate]} onValueChange={v => setSubConfig({...subConfig, withdrawRate: v[0]})} />
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <div className="flex flex-col gap-3 sticky bottom-4">
                <Button size="lg" onClick={handleRun} disabled={isSimulating} className="w-full text-md font-semibold h-12 shadow-lg shadow-primary/20 hover:scale-[1.02] transition-transform">
                  {isSimulating ? 'Simulating...' : '⚡ Run Monte Carlo (1k)'}
                </Button>
                {isSimulating && <Progress value={progress} className="h-2" />}
                {statusText && <div className="text-center text-xs font-mono text-muted-foreground">{statusText}</div>}
              </div>
            </aside>

            <section className="flex-1 bg-background overflow-y-auto p-4 lg:p-8">
              {!results && !isSimulating && (
                <div className="h-full flex flex-col items-center justify-center text-muted-foreground opacity-50 space-y-4">
                  <div className="text-6xl">📊</div>
                  <p>Configure parameters on the left and run the simulation algorithm.</p>
                </div>
              )}

              {results && (
                <div className="max-w-[1400px] mx-auto space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
                  
                  <div className="flex justify-between items-center mb-6">
                    <Tabs defaultValue="dashboard" className="w-[400px]">
                      <TabsList className="grid w-full grid-cols-2">
                        <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
                        <TabsTrigger value="deep">Deep Analytics</TabsTrigger>
                      </TabsList>
                    </Tabs>
                    <Button variant="outline" size="sm" onClick={handleSaveRun} className="gap-2">💾 Save Snapshot</Button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <Card className="bg-card shadow-sm border-emerald-500/20">
                      <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Net Revenue</CardTitle></CardHeader>
                      <CardContent><div className="text-3xl font-bold text-emerald-400 font-mono tracking-tight">{formatCurrency(results.revenue.median)}</div><div className="text-xs text-muted-foreground mt-2 font-mono flex justify-between"><span>p5: {formatCurrency(results.revenue.p5)}</span><span>p95: {formatCurrency(results.revenue.p95)}</span></div></CardContent>
                    </Card>
                    <Card className="bg-card shadow-sm border-blue-500/20">
                      <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Token Price</CardTitle></CardHeader>
                      <CardContent><div className="text-3xl font-bold text-blue-400 font-mono tracking-tight">{formatCurrency(results.averagePrice.median)}</div><div className="text-xs text-muted-foreground mt-2 font-mono">Target: {formatCurrency(config.targetPrice)}</div></CardContent>
                    </Card>
                    <Card className="bg-card shadow-sm border-orange-500/20">
                      <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Threshold Pass</CardTitle></CardHeader>
                      <CardContent><div className={`text-3xl font-bold font-mono tracking-tight ${results.thresholdPassRate < 0.5 ? 'text-red-400' : 'text-orange-400'}`}>{formatPercent(results.thresholdPassRate)}</div><div className="text-xs text-muted-foreground mt-2 font-mono">Req: {formatCurrency(config.threshold)} raise</div></CardContent>
                    </Card>
                    <Card className="bg-card shadow-sm border-purple-500/20">
                      <CardHeader className="pb-2"><CardTitle className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Tokens Sold</CardTitle></CardHeader>
                      <CardContent><div className="text-3xl font-bold text-purple-400 font-mono tracking-tight">{formatTokens(results.tokensDistributed.median)}</div><div className="text-xs text-muted-foreground mt-2 font-mono">/ {formatTokens(config.outSupply)} total supply</div></CardContent>
                    </Card>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4">
                    <Card className="shadow-sm border-border/50">
                      <CardHeader className="pb-0"><CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Price Timeline (Median, p5, p95)</CardTitle></CardHeader>
                      <CardContent className="h-[350px] w-full pt-4 pb-2 relative">
                        <Line data={{
                          labels: results.snapshotBands.map(b => `${(b.time/86400).toFixed(1)}d`),
                          datasets: [
                            { label: 'p95', data: results.snapshotBands.map(b => b.price.p95), fill: '+1', backgroundColor: 'rgba(56, 189, 248, 0.05)', borderColor: 'transparent', pointRadius: 0 },
                            { label: 'p5', data: results.snapshotBands.map(b => b.price.p5), borderColor: 'transparent', pointRadius: 0 },
                            { label: 'Median', data: results.snapshotBands.map(b => b.price.median), borderColor: '#38bdf8', borderWidth: 2.5, pointRadius: 0 }
                          ]
                        }} options={{...chartCommonOptions, plugins: { tooltip: { intersect: false, mode: 'index' }}}} />
                      </CardContent>
                    </Card>

                    <Card className="shadow-sm border-border/50">
                      <CardHeader className="pb-0"><CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Revenue Distribution (Histogram)</CardTitle></CardHeader>
                      <CardContent className="h-[350px] w-full pt-4 pb-2 relative">
                        {(() => {
                          const { buckets, counts } = histogram(results.revenue.values, 30);
                          return <Bar data={{
                            labels: buckets.map(b => formatCurrency(b, 'USD', false)),
                            datasets: [{ data: counts, backgroundColor: 'rgba(16, 185, 129, 0.5)', borderColor: '#10b981', borderWidth: 1, borderRadius: 2 }]
                          }} options={{...chartCommonOptions, scales: {...chartCommonOptions.scales, x: { grid: { display: false }, ticks: { maxTicksLimit: 8, font: {size: 10} } }}}} />
                        })()}
                      </CardContent>
                    </Card>
                  </div>
                  
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-2">
                     <Card className="shadow-sm border-border/50 col-span-2">
                      <CardHeader className="pb-3 border-b border-border/20"><CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Detailed Statistics (1,000 runs)</CardTitle></CardHeader>
                      <CardContent className="p-0">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-muted/50 border-b-border/40">
                              <TableHead className="w-[150px] text-xs">Metric</TableHead>
                              <TableHead className="text-xs">p5</TableHead>
                              <TableHead className="text-xs font-semibold text-primary">Median</TableHead>
                              <TableHead className="text-xs">p95</TableHead>
                              <TableHead className="text-xs">StdDev</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody className="font-mono text-sm">
                            {[
                              { name: 'Revenue', stats: results.revenue, fmt: formatCurrency },
                              { name: 'Inflow', stats: results.totalInflow, fmt: formatCurrency },
                              { name: 'Price', stats: results.averagePrice, fmt: formatCurrency },
                              { name: 'Protocol Fee', stats: results.protocolFees, fmt: formatCurrency },
                              { name: 'Subscribers', stats: results.subscriberCount, fmt: formatTokens },
                            ].map((m) => (
                              <TableRow key={m.name} className="border-b-border/20">
                                <TableCell className="font-sans font-medium text-xs text-muted-foreground">{m.name}</TableCell>
                                <TableCell>{m.fmt(m.stats.p5)}</TableCell>
                                <TableCell className="font-bold text-foreground bg-primary/5">{m.fmt(m.stats.median)}</TableCell>
                                <TableCell>{m.fmt(m.stats.p95)}</TableCell>
                                <TableCell className="text-muted-foreground text-xs">{m.fmt(m.stats.stddev)}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </CardContent>
                    </Card>

                     <Card className="shadow-sm border-border/50">
                      <CardHeader className="pb-0"><CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">Fee Waterfall</CardTitle></CardHeader>
                      <CardContent className="h-[250px] w-full pt-4 pb-2 relative">
                         <Bar data={{
                           labels: ['Gross Raised', 'Exit Fee', 'Creation', 'Net Rev'],
                           datasets: [{
                             data: [results.totalInflow.median, -results.protocolFees.median, -config.creationFee, results.revenue.median],
                             backgroundColor: ['rgba(59, 130, 246, 0.6)','rgba(244, 63, 94, 0.6)','rgba(244, 63, 94, 0.4)','rgba(16, 185, 129, 0.6)'],
                             borderColor: ['#3b82f6', '#f43f5e', '#f43f5e', '#10b981'],
                             borderWidth: 1, borderRadius: 4
                           }]
                         }} options={{...chartCommonOptions, plugins: { tooltip: { callbacks: { label: (c) => formatCurrency(c.raw) } } }, scales: { x: { grid: { display: false } }, y: { grid: { color: 'rgba(255,255,255,0.05)' } } }}} />
                      </CardContent>
                    </Card>
                  </div>
                </div>
              )}
            </section>
          </main>
        )}
      </div>
    </TooltipProvider>
  );
}
