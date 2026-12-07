// Builds public/data/travel-globe.json: lon/lat country outlines for the globe view.
// Usage: node build-globe.mjs <node_modules dir> <china.geojson> <out.json>
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const [nm, chinaFile, outFile] = process.argv.slice(2);
const require = createRequire(path.join(nm, 'x.js'));
const topoClient = require('topojson-client');
const topoServer = require('topojson-server');
const simp = require('topojson-simplify');

const round = (g) => {
  const r = (c) => (typeof c[0] === 'number' ? [Math.round(c[0] * 100) / 100, Math.round(c[1] * 100) / 100] : c.map(r));
  return { type: g.type, coordinates: r(g.coordinates) };
};
let w = JSON.parse(fs.readFileSync(path.join(nm, 'world-atlas/countries-50m.json'), 'utf8'));
w = simp.simplify(simp.presimplify(w, simp.sphericalTriangleArea), 1.5e-5);
const wFC = topoClient.feature(w, w.objects.countries);
const SKIP = new Set(['China', 'Taiwan', 'Hong Kong', 'Macao']);
const out = wFC.features
  .filter((f) => f.geometry && !SKIP.has(f.properties.name))
  .map((f) => ({ n: f.properties.name, g: round(f.geometry) }));

const china = JSON.parse(fs.readFileSync(chinaFile, 'utf8'));
let c = topoServer.topology({ p: china });
c = simp.simplify(simp.presimplify(c, simp.sphericalTriangleArea), 1.5e-5);
out.push({ n: 'China', g: round(topoClient.merge(c, c.objects.p.geometries)) });
fs.writeFileSync(outFile, JSON.stringify(out));
console.log('bytes', fs.statSync(outFile).size, 'features', out.length);
