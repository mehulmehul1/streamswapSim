/**
 * BigDecimal math library — mirrors CosmWasm Uint256 and Decimal256
 * 
 * Port source: cosmwasm-std Uint256 (256-bit unsigned integer) and
 * Decimal256 (256-bit fixed-point decimal with 18 fractional digits)
 * 
 * Uses native BigInt for all math operations.
 */

const DECIMAL_PLACES = 18n;
const DECIMAL_FACTOR = 10n ** DECIMAL_PLACES; // 1_000_000_000_000_000_000

/**
 * Uint256 — 256-bit unsigned integer
 * Wraps BigInt with CosmWasm-compatible operations
 */
export class Uint256 {
  constructor(value = 0n) {
    if (typeof value === 'string') {
      this.value = BigInt(value);
    } else if (typeof value === 'number') {
      this.value = BigInt(Math.floor(value));
    } else if (typeof value === 'bigint') {
      this.value = value;
    } else if (value instanceof Uint256) {
      this.value = value.value;
    } else {
      this.value = BigInt(value);
    }
    if (this.value < 0n) throw new Error('Uint256 cannot be negative');
  }

  static zero() { return new Uint256(0n); }
  static one() { return new Uint256(1n); }
  static from(v) { return new Uint256(v); }

  isZero() { return this.value === 0n; }

  add(other) {
    const o = other instanceof Uint256 ? other : new Uint256(other);
    return new Uint256(this.value + o.value);
  }

  sub(other) {
    const o = other instanceof Uint256 ? other : new Uint256(other);
    if (this.value < o.value) throw new Error(`Uint256 underflow: ${this.value} - ${o.value}`);
    return new Uint256(this.value - o.value);
  }

  mul(other) {
    const o = other instanceof Uint256 ? other : new Uint256(other);
    return new Uint256(this.value * o.value);
  }

  div(other) {
    const o = other instanceof Uint256 ? other : new Uint256(other);
    if (o.value === 0n) throw new Error('Uint256 division by zero');
    return new Uint256(this.value / o.value);
  }

  /**
   * multiply_ratio — matches CosmWasm's Uint256::multiply_ratio
   * result = self * numerator / denominator (integer division, truncates)
   */
  mulRatio(numerator, denominator) {
    const n = typeof numerator === 'bigint' ? numerator : BigInt(numerator);
    const d = typeof denominator === 'bigint' ? denominator : BigInt(denominator);
    if (d === 0n) throw new Error('multiply_ratio: division by zero');
    return new Uint256(this.value * n / d);
  }

  gte(other) {
    const o = other instanceof Uint256 ? other : new Uint256(other);
    return this.value >= o.value;
  }

  gt(other) {
    const o = other instanceof Uint256 ? other : new Uint256(other);
    return this.value > o.value;
  }

  eq(other) {
    const o = other instanceof Uint256 ? other : new Uint256(other);
    return this.value === o.value;
  }

  toNumber() {
    return Number(this.value);
  }

  toString() {
    return this.value.toString();
  }
}

/**
 * Decimal256 — 256-bit fixed-point decimal (18 fractional digits)
 * Matches CosmWasm Decimal256 behavior exactly
 * 
 * Internal representation: atomics (BigInt) where value = atomics / 10^18
 */
export class Decimal256 {
  constructor(atomics = 0n) {
    if (typeof atomics === 'bigint') {
      this.atomics = atomics;
    } else if (typeof atomics === 'number') {
      this.atomics = BigInt(Math.round(atomics * Number(DECIMAL_FACTOR)));
    } else if (typeof atomics === 'string') {
      this.atomics = Decimal256._parseString(atomics);
    } else if (atomics instanceof Decimal256) {
      this.atomics = atomics.atomics;
    } else {
      this.atomics = BigInt(atomics);
    }
  }

  static _parseString(s) {
    const parts = s.split('.');
    if (parts.length === 1) {
      return BigInt(parts[0]) * DECIMAL_FACTOR;
    }
    if (parts.length === 2) {
      const intPart = BigInt(parts[0]) * DECIMAL_FACTOR;
      const fracStr = parts[1].padEnd(18, '0').slice(0, 18);
      const fracPart = BigInt(fracStr);
      return intPart + fracPart;
    }
    throw new Error(`Invalid Decimal256 string: ${s}`);
  }

  static zero() { return new Decimal256(0n); }
  static one() { return new Decimal256(DECIMAL_FACTOR); }

  /**
   * from_ratio — matches CosmWasm Decimal256::from_ratio
   * Creates a Decimal256 = numerator / denominator
   */
  static fromRatio(numerator, denominator) {
    const n = numerator instanceof Uint256 ? numerator.value : BigInt(numerator);
    const d = denominator instanceof Uint256 ? denominator.value : BigInt(denominator);
    if (d === 0n) return Decimal256.zero();
    return new Decimal256(n * DECIMAL_FACTOR / d);
  }

  /**
   * from_uint256 — wraps a Uint256 as Decimal256 (value * 10^18)
   */
  static fromUint256(value) {
    const v = value instanceof Uint256 ? value.value : BigInt(value);
    return new Decimal256(v * DECIMAL_FACTOR);
  }

  isZero() { return this.atomics === 0n; }

  add(other) {
    const o = other instanceof Decimal256 ? other : new Decimal256(other);
    return new Decimal256(this.atomics + o.atomics);
  }

  sub(other) {
    const o = other instanceof Decimal256 ? other : new Decimal256(other);
    if (this.atomics < o.atomics) throw new Error('Decimal256 underflow');
    return new Decimal256(this.atomics - o.atomics);
  }

  mul(other) {
    const o = other instanceof Decimal256 ? other : new Decimal256(other);
    return new Decimal256(this.atomics * o.atomics / DECIMAL_FACTOR);
  }

  /**
   * Multiply Decimal256 by Uint256, result is Uint256 (floor)
   * Matches: `purchased * Uint256::one()` in CosmWasm
   */
  mulUint256(uint) {
    const u = uint instanceof Uint256 ? uint.value : BigInt(uint);
    return new Uint256(this.atomics * u / DECIMAL_FACTOR);
  }

  /**
   * Floor to integer — matches `decimal_value * Uint256::one()` pattern
   */
  floor() {
    return new Uint256(this.atomics / DECIMAL_FACTOR);
  }

  /**
   * Get fractional part — matches get_decimals() in helpers.rs
   */
  getDecimals() {
    const fracAtomics = this.atomics % DECIMAL_FACTOR;
    return new Decimal256(fracAtomics);
  }

  numerator() { return this.atomics; }
  denominator() { return DECIMAL_FACTOR; }

  toNumber() {
    return Number(this.atomics) / Number(DECIMAL_FACTOR);
  }

  toString() {
    const intPart = this.atomics / DECIMAL_FACTOR;
    const fracPart = this.atomics % DECIMAL_FACTOR;
    if (fracPart === 0n) return intPart.toString();
    const fracStr = fracPart.toString().padStart(18, '0').replace(/0+$/, '');
    return `${intPart}.${fracStr}`;
  }
}
