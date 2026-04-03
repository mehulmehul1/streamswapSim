/**
 * Number and currency formatting utilities
 */

const compactRules = [
  { threshold: 1e12, suffix: 'T', divisor: 1e12 },
  { threshold: 1e9, suffix: 'B', divisor: 1e9 },
  { threshold: 1e6, suffix: 'M', divisor: 1e6 },
  { threshold: 1e3, suffix: 'K', divisor: 1e3 },
];

export function formatCurrency(value, currency = 'USD', compact = true) {
  if (value === null || value === undefined || isNaN(value)) return '—';
  
  const prefix = currency === 'USD' || currency === 'USDC' ? '$' : '';
  const suffix = currency !== 'USD' && currency !== 'USDC' ? ` ${currency}` : '';
  
  if (compact) {
    for (const rule of compactRules) {
      if (Math.abs(value) >= rule.threshold) {
        const formatted = (value / rule.divisor).toFixed(1).replace(/\.0$/, '');
        return `${prefix}${formatted}${rule.suffix}${suffix}`;
      }
    }
  }
  
  if (Math.abs(value) < 0.01 && value !== 0) {
    return `${prefix}${value.toFixed(6)}${suffix}`;
  }
  if (Math.abs(value) < 1) {
    return `${prefix}${value.toFixed(4)}${suffix}`;
  }
  
  return `${prefix}${value.toLocaleString('en-US', { 
    minimumFractionDigits: 0, 
    maximumFractionDigits: 2 
  })}${suffix}`;
}

export function formatPercent(value, decimals = 1) {
  if (value === null || value === undefined || isNaN(value)) return '—';
  return `${(value * 100).toFixed(decimals)}%`;
}

export function formatTokens(value, compact = true) {
  if (value === null || value === undefined || isNaN(value)) return '—';
  
  if (compact) {
    for (const rule of compactRules) {
      if (Math.abs(value) >= rule.threshold) {
        return `${(value / rule.divisor).toFixed(1).replace(/\.0$/, '')}${rule.suffix}`;
      }
    }
  }
  
  return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function formatDuration(seconds) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  return h > 0 ? `${d}d ${h}h` : `${d}d`;
}

export function formatDate(timestamp) {
  return new Date(timestamp * 1000).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}
