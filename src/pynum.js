'use strict';
// Number helpers. They match the rounding and formatting of the original tool.

// Round half to even, as the original does.
function round(x) {
  const f = Math.floor(x);
  const d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

// Fixed-point text with round-half-even on the exact binary value.
function fixed(x, digits) {
  const neg = x < 0 || Object.is(x, -0);
  const s = Math.abs(x).toFixed(100); // exact decimal expansion for our range
  const dot = s.indexOf('.');
  const keep = s.slice(0, dot) + s.slice(dot + 1, dot + 1 + digits);
  const tail = s.slice(dot + 1 + digits);
  let n = BigInt(keep);
  const first = tail.charCodeAt(0) - 48;
  if (first > 5 || (first === 5 && /[1-9]/.test(tail.slice(1)))) n += 1n;
  else if (first === 5 && n % 2n === 1n) n += 1n;
  let t = n.toString().padStart(digits + 1, '0');
  if (digits > 0) t = t.slice(0, t.length - digits) + '.' + t.slice(t.length - digits);
  return (neg ? '-' : '') + t;
}

// Round to a number with the given digits after the point.
function roundTo(x, digits) {
  return Number(fixed(x, digits));
}

module.exports = { round, fixed, roundTo };
