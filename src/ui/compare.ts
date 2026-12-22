/**
 * Puts a damage total in real-world terms. Rounded on purpose: this is a punchline, not a citation.
 * GDP: World Bank, current US$, 2024 or latest available at time of writing. Projects: widely reported build costs.
 */
interface Ref { v: number; gdp?: string; thing?: string; }
const REFS: Ref[] = [
  { v: 1.5e3, thing: 'a very nice sofa' },
  { v: 5e6, thing: '30 seconds of Super Bowl airtime' },
  { v: 62e6, gdp: 'Tuvalu' }, { v: 160e6, gdp: 'Nauru' }, { v: 282e6, gdp: 'Palau' }, { v: 308e6, gdp: 'Kiribati' },
  { v: 1.16e9, gdp: 'Vanuatu' }, { v: 1.5e9, thing: 'the tallest building on Earth' }, { v: 2.4e9, gdp: 'Seychelles' },
  { v: 4.7e9, thing: 'the Large Hadron Collider' }, { v: 6.2e9, gdp: 'Fiji' }, { v: 8e9, gdp: 'Barbados' }, { v: 8.9e9, gdp: 'Liechtenstein' },
  { v: 10e9, thing: 'the James Webb Space Telescope' }, { v: 11.1e9, gdp: 'Monaco' }, { v: 13e9, thing: 'a nuclear aircraft carrier' },
  { v: 15.8e9, gdp: 'the Bahamas' }, { v: 22.7e9, gdp: 'Jamaica' }, { v: 33e9, gdp: 'Iceland' }, { v: 150e9, thing: 'the International Space Station' },
];

/** e.g. "2.6x the GDP of Fiji", "roughly the GDP of Monaco", "41% of the James Webb Space Telescope". '' for tiny totals. */
export function compareTotal(total: number, salt = 0): string {
  if (total < REFS[0].v) return '';
  // Anything the total covers 1-6 times over is quotable; vary the choice between runs.
  const fit = REFS.filter((r) => total / r.v >= 0.95 && total / r.v < 6);
  const r = fit.length ? fit[Math.abs(salt) % fit.length] : REFS.reduce((a, b) => (b.v <= total ? b : a));
  const what = r.gdp ? `the GDP of ${r.gdp}` : `the cost of ${r.thing}`, k = total / r.v;
  if (k < 1.1) return `roughly ${what}`;
  return `${k >= 10 ? Math.round(k).toLocaleString('en-US') : (Math.floor(k * 10) / 10).toString()}x ${what}`;
}
