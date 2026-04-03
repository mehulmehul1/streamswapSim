/**
 * Price Feed — fetches live crypto prices
 * Uses CoinGecko free API with aggressive caching
 */

const COINGECKO_API = 'https://api.coingecko.com/api/v3/simple/price';
const CACHE_DURATION = 120_000; // 2 minutes

const TOKEN_IDS = {
  ETH: 'ethereum',
  SOL: 'solana',
  USDC: 'usd-coin',
};

const FALLBACK_PRICES = {
  ETH: 3200,
  SOL: 170,
  USDC: 1.00,
};

let priceCache = null;
let lastFetch = 0;

export async function fetchPrices() {
  const now = Date.now();
  if (priceCache && (now - lastFetch) < CACHE_DURATION) {
    return priceCache;
  }

  try {
    const ids = Object.values(TOKEN_IDS).join(',');
    const response = await fetch(`${COINGECKO_API}?ids=${ids}&vs_currencies=usd`);
    
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    
    const data = await response.json();
    
    priceCache = {
      ETH: data[TOKEN_IDS.ETH]?.usd ?? FALLBACK_PRICES.ETH,
      SOL: data[TOKEN_IDS.SOL]?.usd ?? FALLBACK_PRICES.SOL,
      USDC: data[TOKEN_IDS.USDC]?.usd ?? FALLBACK_PRICES.USDC,
      _lastUpdated: now,
      _source: 'coingecko',
    };
    lastFetch = now;
    console.log('📊 Live prices fetched:', priceCache);
  } catch (e) {
    console.warn('⚠️ Price fetch failed, using fallback prices:', e.message);
    priceCache = {
      ...FALLBACK_PRICES,
      _lastUpdated: now,
      _source: 'fallback',
    };
    lastFetch = now;
  }

  return priceCache;
}

export function getPrice(denom) {
  if (!priceCache) return FALLBACK_PRICES[denom] ?? 1;
  return priceCache[denom] ?? FALLBACK_PRICES[denom] ?? 1;
}

export function setManualPrice(denom, price) {
  if (!priceCache) {
    priceCache = { ...FALLBACK_PRICES, _lastUpdated: Date.now(), _source: 'manual' };
  }
  priceCache[denom] = price;
  priceCache._source = 'manual';
}
