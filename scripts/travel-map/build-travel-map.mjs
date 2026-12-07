// Builds public/data/travel-map.json: one zoomable world map, pre-projected to SVG paths.
// China is split into provinces and the United States into states; everything else is
// one shape per country. The projection's scale and translate are saved too, so the page
// can place photo pins from longitude and latitude.
//
// Usage: node build-travel-map.mjs <node_modules dir> <china.geojson> <out.json>
// Packages: d3-geo topojson-client topojson-server topojson-simplify world-atlas us-atlas
// China provinces come from the china-map-geojson npm package (converted to plain GeoJSON).
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
const [nm, chinaFile, outFile] = process.argv.slice(2);
const require = createRequire(path.join(nm, 'x.js'));
const d3 = require('d3-geo');
const topoClient = require('topojson-client');
const topoServer = require('topojson-server');
const simp = require('topojson-simplify');

const CN_EN = {
  北京: 'Beijing', 天津: 'Tianjin', 河北: 'Hebei', 山西: 'Shanxi', 内蒙古: 'Inner Mongolia',
  辽宁: 'Liaoning', 吉林: 'Jilin', 黑龙江: 'Heilongjiang', 上海: 'Shanghai', 江苏: 'Jiangsu',
  浙江: 'Zhejiang', 安徽: 'Anhui', 福建: 'Fujian', 江西: 'Jiangxi', 山东: 'Shandong',
  河南: 'Henan', 湖北: 'Hubei', 湖南: 'Hunan', 广东: 'Guangdong', 广西: 'Guangxi',
  海南: 'Hainan', 重庆: 'Chongqing', 四川: 'Sichuan', 贵州: 'Guizhou', 云南: 'Yunnan',
  西藏: 'Tibet', 陕西: 'Shaanxi', 甘肃: 'Gansu', 青海: 'Qinghai', 宁夏: 'Ningxia',
  新疆: 'Xinjiang', 台湾: 'Taiwan', 香港: 'Hong Kong', 澳门: 'Macau',
};
const W = 960;
const H = 500;
const sph = (topo, w) => simp.simplify(simp.presimplify(topo, simp.sphericalTriangleArea), w);

// World countries (coarse) and the two subdivided countries (finer, since people zoom into them).
let world = JSON.parse(fs.readFileSync(path.join(nm, 'world-atlas/countries-50m.json'), 'utf8'));
world = sph(world, 6e-6);
const countries = topoClient.feature(world, world.objects.countries).features
  .filter((f) => f.geometry && f.properties.name !== 'Antarctica');

const china = JSON.parse(fs.readFileSync(chinaFile, 'utf8'));
for (const f of china.features) f.properties = { name: CN_EN[f.properties.name] || f.properties.name };
let cn = topoServer.topology({ p: china });
cn = sph(cn, 6e-7);
const provinces = topoClient.feature(cn, cn.objects.p).features;
const chinaOutline = topoClient.merge(cn, cn.objects.p.geometries);

let us = JSON.parse(fs.readFileSync(path.join(nm, 'us-atlas/states-10m.json'), 'utf8'));
us = sph(us, 1.2e-6);
const states = topoClient.feature(us, us.objects.states).features;
const usOutline = topoClient.merge(us, us.objects.states.geometries);

const projection = d3.geoNaturalEarth1().fitSize([W, H], { type: 'FeatureCollection', features: countries });
const p = d3.geoPath(projection).digits(2);

const SKIP = new Set(['China', 'Taiwan', 'Hong Kong', 'Macao', 'United States of America']);
const regions = [];
for (const f of countries) {
  if (SKIP.has(f.properties.name)) continue;
  regions.push({ id: f.properties.name, d: p(f) });
}
for (const f of provinces) regions.push({ id: `CN:${f.properties.name}`, d: p(f) });
for (const f of states) regions.push({ id: `US:${f.properties.name}`, d: p(f) });

// Places too small to see or click at world scale get a dot when visited.
const markers = [];
const addMarker = (id, f) => {
  if (p.area(f) < 4) {
    const [x, y] = p.centroid(f);
    if (Number.isFinite(x)) markers.push({ id, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 });
  }
};
countries.forEach((f) => !SKIP.has(f.properties.name) && addMarker(f.properties.name, f));
provinces.forEach((f) => addMarker(`CN:${f.properties.name}`, f));
states.forEach((f) => addMarker(`US:${f.properties.name}`, f));

const out = {
  width: W,
  height: H,
  scale: projection.scale(),
  translate: projection.translate(),
  regions,
  // The outline of the whole projected globe (drawn as the sea) and a light grid.
  sphere: p({ type: 'Sphere' }),
  graticule: p(d3.geoGraticule10()),
  outlines: [
    { id: 'China', d: p(chinaOutline) },
    { id: 'United States of America', d: p(usOutline) },
  ],
  markers,
};
fs.writeFileSync(outFile, JSON.stringify(out));
console.log('bytes', fs.statSync(outFile).size, 'regions', regions.length, 'markers', markers.map((m) => m.id).join(','));
