import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeStyles } from '@material-ui/core/styles';
import { Add, Remove, Public, Map as MapIcon, Replay } from '@material-ui/icons';
import Travel from '../../content/travel.json';
import { sansFamily } from '../theme/Themes';
import { Lightbox } from './Lightbox';
import { NIGHT, makeStars } from './nightSky';

// The globe (and the projection code behind it) loads only when someone opens it.
const GlobeView = React.lazy(() => import('./GlobeView'));

// Map shapes are pre-projected SVG paths (see scripts/travel-map/), fetched only
// when the Life section scrolls near the viewport so they never slow the first load.
const MAP_URL = '/data/travel-map.json';

const MAX_ZOOM = 40;
const SUB_STROKE = { strokeWidth: 'var(--sub)' };
const FLY_MS = 650;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// Region ids are "Nepal", "CN:Hunan" or "US:Arizona"; people see the plain name.
const DISPLAY = { 'United States of America': 'United States' };
const show = (id) => {
  const name = id.replace(/^(CN|US):/, '');
  return DISPLAY[name] || name;
};

// Natural Earth projection (same formula as d3-geo), so photo pins can be placed
// from longitude and latitude with the scale and offset saved in the map data.
const project = (lon, lat, scale, [tx, ty]) => {
  const l = (lon * Math.PI) / 180;
  const p = (lat * Math.PI) / 180;
  const p2 = p * p;
  const p4 = p2 * p2;
  const x = l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)));
  const y = p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)));
  return [tx + scale * x, ty - scale * y];
};

const photoCount = (pin) => pin.places.reduce((n, p) => n + p.photos.length, 0);

// [west, south, east, north] of the part of a country to frame when it is opened.
const MAINLAND = {
  'United States of America': [-125, 24.5, -66.9, 49.4],
};

const photoItem = (place, name) => ({
  alt: `${place.name} photo`,
  caption: place.name,
  thumb: `/images/travel/thumbs/${name}.webp`,
  large: `/images/travel/large/${name}.webp`,
});

const useStyles = makeStyles((theme) => {
  return {
    wrap: { marginTop: theme.spacing(2), position: 'relative' },
    stats: {
      fontFamily: sansFamily,
      fontSize: '0.875rem',
      color: theme.palette.text.secondary,
      marginBottom: theme.spacing(1),
    },
    statNum: { fontWeight: 700, color: theme.palette.primary.main },
    stage: {
      position: 'relative',
      borderRadius: 8,
      background: `radial-gradient(ellipse at center, ${NIGHT.skyInner} 0%, ${NIGHT.skyOuter} 70%)`,
      overflow: 'hidden',
    },
    svg: { display: 'block', width: '100%', height: 'auto', userSelect: 'none', cursor: 'grab' },
    svgDragging: { cursor: 'grabbing' },
    region: {
      fill: NIGHT.land,
      stroke: NIGHT.edge,
      strokeWidth: 0.5,
      vectorEffect: 'non-scaling-stroke',
      cursor: 'pointer',
      transition: 'fill 0.2s ease',
      '&:hover': { fill: NIGHT.landHover },
    },
    visited: {
      fill: NIGHT.visited,
      stroke: NIGHT.visitedEdge,
      '&:hover': { fill: NIGHT.visitedHover },
    },
    outline: {
      fill: 'none',
      stroke: NIGHT.border,
      strokeWidth: 0.8,
      vectorEffect: 'non-scaling-stroke',
      pointerEvents: 'none',
    },
    marker: {
      fill: NIGHT.visited,
      stroke: NIGHT.skyOuter,
      strokeWidth: 1,
      vectorEffect: 'non-scaling-stroke',
      cursor: 'pointer',
      '&:hover': { fill: NIGHT.visitedHover },
    },
    pin: {
      cursor: 'pointer',
      '& .ring': {
        fill: '#fff',
        stroke: NIGHT.visited,
        strokeWidth: 2,
        filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.35))',
        transition: 'stroke 0.2s ease',
      },
      '&:hover .ring, &:focus-visible .ring': { stroke: '#fff' },
      '&:focus': { outline: 'none' },
    },
    badge: {
      fill: NIGHT.badge,
      stroke: '#fff',
      strokeWidth: 1.5,
    },
    badgeText: {
      fill: '#fff',
      fontFamily: sansFamily,
      fontSize: 9,
      fontWeight: 700,
      pointerEvents: 'none',
    },
    zoomBox: {
      position: 'absolute',
      top: theme.spacing(1),
      right: theme.spacing(1),
      display: 'flex',
      flexDirection: 'column',
      borderRadius: 8,
      overflow: 'hidden',
      boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
      border: `1px solid ${NIGHT.edge}`,
    },
    zoomBtn: {
      width: 32,
      height: 32,
      border: 'none',
      padding: 0,
      cursor: 'pointer',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'rgba(15, 27, 50, 0.9)',
      color: '#e2e8f0',
      '& + &': { borderTop: `1px solid ${NIGHT.edge}` },
      '&:hover': { background: NIGHT.landHover },
      '&:disabled': { opacity: 0.4, cursor: 'default' },
      '&:focus-visible': { outline: `3px solid ${theme.palette.primary.main}`, outlineOffset: -3 },
    },
    tip: {
      position: 'absolute',
      pointerEvents: 'none',
      transform: 'translate(-50%, calc(-100% - 10px))',
      padding: '3px 8px',
      borderRadius: 6,
      fontFamily: sansFamily,
      fontSize: '0.8125rem',
      fontWeight: 600,
      whiteSpace: 'nowrap',
      background: '#f7fafc',
      color: '#1a202c',
    },
    placeholder: { paddingBottom: '52%' },
    hint: {
      marginTop: theme.spacing(0.75),
      fontFamily: sansFamily,
      fontSize: '0.8125rem',
      color: theme.palette.text.secondary,
    },
  };
});

export const TravelMap = () => {
  const classes = useStyles();
  const wrapRef = useRef(null);
  const stageRef = useRef(null);
  const svgRef = useRef(null);
  const [data, setData] = useState(null);
  const [tip, setTip] = useState(null);
  const [zoom, setZoomState] = useState({ k: 1, x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  const flight = useRef(0);
  const flying = useRef(false);
  const pointers = useRef(new Map());
  const gesture = useRef(null);
  const [dragging, setDraggingState] = useState(false);
  const draggingRef = useRef(false);
  const setDragging = (v) => { draggingRef.current = v; setDraggingState(v); };
  const [globe, setGlobe] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [globeReady, setGlobeReady] = useState(false);
  const [album, setAlbum] = useState(null); // { photos, index }
  // null = world level (whole countries); otherwise the country the reader zoomed into,
  // which then shows its provinces or states and one pin per photo spot.
  const [focus, setFocus] = useState(null);
  // Inside a country, photo spots are merged into one pin per province or state;
  // the province or state opened here shows its spots one by one.
  const [subFocus, setSubFocus] = useState(null);
  useEffect(() => setSubFocus(null), [focus]);
  // An overlapping group the reader clicked: its spots fan out around it.
  const [spread, setSpread] = useState(null);

  useEffect(() => {
    const el = wrapRef.current;
    let cancelled = false;
    const load = () =>
      fetch(MAP_URL)
        .then((r) => r.json())
        .then((d) => !cancelled && setData(d))
        .catch(() => {});
    if (!el || typeof IntersectionObserver === 'undefined') {
      load();
      return () => { cancelled = true; };
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          load();
        }
      },
      { rootMargin: '600px' }
    );
    io.observe(el);
    return () => { cancelled = true; io.disconnect(); };
  }, []);

  // Warm up the globe code and its shapes in the background, so rolling up never waits.
  useEffect(() => {
    if (!data) return undefined;
    const id = setTimeout(() => {
      import('./GlobeView').then((m) => m.loadGlobe && m.loadGlobe()).catch(() => {});
    }, 1500);
    return () => clearTimeout(id);
  }, [data]);

  const visited = useMemo(() => {
    const ids = new Set(Travel.countries);
    Travel.china.forEach((n) => ids.add(`CN:${n}`));
    Travel.usa.forEach((n) => ids.add(`US:${n}`));
    const world = new Set(Travel.countries);
    if (Travel.china.length) world.add('China');
    if (Travel.usa.length) world.add('United States of America');
    return { ids, world };
  }, []);
  const countryCount = visited.world.size;

  const W = data ? data.width : 960;
  const H = data ? data.height : 500;
  const stars = useMemo(() => makeStars(W, H), [W, H]);
  const flatFit = useMemo(() => (data ? { scale: data.scale, translate: data.translate } : null), [data]);

  const places = useMemo(() => {
    if (!data) return [];
    return (Travel.places || [])
      .filter((p) => p.photos && p.photos.length)
      .map((p) => {
        const [x, y] = project(p.lon, p.lat, data.scale, data.translate);
        return { ...p, x, y };
      });
  }, [data]);

  // At world level each country gets one pin (its photo spots merged); inside the
  // focused country every spot gets its own pin.
  const zoomK = Math.round(zoom.k * 4) / 4;
  const pins = useMemo(() => {
    const out = [];
    const groups = new Map();
    const byRegion = new Map();
    places.forEach((p) => {
      if (p.country === focus) {
        if (p.region && p.region !== subFocus) {
          if (!byRegion.has(p.region)) byRegion.set(p.region, []);
          byRegion.get(p.region).push(p);
        } else out.push({ key: p.name, label: p.name, places: [p], x: p.x, y: p.y });
        return;
      }
      if (!groups.has(p.country)) groups.set(p.country, []);
      groups.get(p.country).push(p);
    });
    groups.forEach((list, country) => {
      const x = list.reduce((a, p) => a + p.x, 0) / list.length;
      const y = list.reduce((a, p) => a + p.y, 0) / list.length;
      out.push({ key: `country:${country}`, label: show(country), country, places: list, x, y });
    });
    byRegion.forEach((list, region) => {
      if (list.length === 1) { const p = list[0]; out.push({ key: p.name, label: p.name, places: [p], x: p.x, y: p.y }); return; }
      const x = list.reduce((a, p) => a + p.x, 0) / list.length;
      const y = list.reduce((a, p) => a + p.y, 0) / list.length;
      out.push({ key: `region:${region}`, label: region, region, places: list, x, y });
    });
    // Photo-spot pins that would overlap at this zoom become one pin that opens all
    // of their photos, so a small pin can never hide a bigger one underneath it.
    const near = (1.6 * 13) / zoomK;
    const spots = out.filter((p) => !p.country && !p.region)
      .sort((a, b) => photoCount(b) - photoCount(a));
    const merged = [];
    spots.forEach((p) => {
      const hit = merged.find((m) => Math.hypot(m.x - p.x, m.y - p.y) < near);
      if (hit) hit.places = hit.places.concat(p.places);
      else merged.push({ ...p, places: [...p.places] });
    });
    const shown = [];
    merged.forEach((m) => {
      if (m.places.length === 1) { shown.push(m); return; }
      const key = `cluster:${m.places[0].name}`;
      if (spread !== key) {
        const areas = [...new Set(m.places.map((pl) => pl.area || pl.name))];
        const n = m.places.length;
        shown.push({ ...m, key, cluster: true, label: `${areas.length === 1 ? areas[0] : areas.join(' & ')} · ${n} places` });
        return;
      }
      // Fan the spots out on a ring wide enough that no two pins touch.
      const r = Math.max(34, (m.places.length * 30) / (2 * Math.PI)) / zoomK;
      m.places.forEach((pl, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / m.places.length;
        shown.push({ key: pl.name, label: pl.name, places: [pl], x: m.x + r * Math.cos(a), y: m.y + r * Math.sin(a), fan: { x: m.x, y: m.y } });
      });
    });
    return out.filter((p) => p.country || p.region).concat(shown);
  }, [places, focus, subFocus, zoomK, spread]);
  useEffect(() => setSpread(null), [focus, subFocus, zoomK]);

  // Globe pins: one per country, opening all of that country's photos.
  const globePins = useMemo(() => {
    const groups = new Map();
    (Travel.places || []).filter((p) => p.photos && p.photos.length).forEach((p) => {
      if (!groups.has(p.country)) groups.set(p.country, []);
      groups.get(p.country).push(p);
    });
    return [...groups.entries()].map(([country, list]) => ({
      label: show(country),
      lon: list.reduce((a, p) => a + p.lon, 0) / list.length,
      lat: list.reduce((a, p) => a + p.lat, 0) / list.length,
      thumb: `/images/travel/thumbs/${list[0].photos[0]}.webp`,
      count: list.reduce((n, p) => n + p.photos.length, 0),
      photos: list.flatMap((p) => p.photos.map((n) => photoItem(p, n))),
    }));
  }, []);
  const onGlobePin = useCallback((pin) => setAlbum({ photos: pin.photos, index: 0 }), []);

  // --- zoom and pan (in SVG units: translate(x, y) scale(k)) ---
  const setZoom = useCallback((z) => { zoomRef.current = z; setZoomState(z); }, []);
  const fit = useCallback(
    (k, x, y) => ({ k, x: clamp(x, W - W * k, 0), y: clamp(y, H - H * k, 0) }),
    [W, H]
  );
  const stopFlight = () => { cancelAnimationFrame(flight.current); flying.current = false; };
  const flyTo = useCallback(
    (target, onDone) => {
      stopFlight();
      const from = zoomRef.current;
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) { setZoom(target); if (onDone) onDone(); return; }
      // Interpolate the visible centre and the log of the scale, so the flight feels even.
      const c0 = [(W / 2 - from.x) / from.k, (H / 2 - from.y) / from.k];
      const c1 = [(W / 2 - target.x) / target.k, (H / 2 - target.y) / target.k];
      const start = performance.now();
      flying.current = true;
      const step = (now) => {
        const t = easeInOut(Math.min(1, (now - start) / FLY_MS));
        const k = Math.exp(Math.log(from.k) + (Math.log(target.k) - Math.log(from.k)) * t);
        const cx = c0[0] + (c1[0] - c0[0]) * t;
        const cy = c0[1] + (c1[1] - c0[1]) * t;
        setZoom({ k, x: W / 2 - cx * k, y: H / 2 - cy * k });
        if (t < 1) flight.current = requestAnimationFrame(step);
        else { flying.current = false; setZoom(target); if (onDone) onDone(); }
      };
      flight.current = requestAnimationFrame(step);
    },
    [W, H, setZoom]
  );
  const toSvg = useCallback(
    (clientX, clientY) => {
      const b = svgRef.current.getBoundingClientRect();
      return [((clientX - b.left) / b.width) * W, ((clientY - b.top) / b.height) * H];
    },
    [W, H]
  );

  // From a zoomed-in view, first fly smoothly back out to the whole world, then roll it up.
  const enterGlobe = useCallback(() => {
    setTip(null);
    setFocus(null);
    const start = () => { setGlobe(true); setLeaving(false); };
    const z = zoomRef.current;
    if (z.k > 1.001 || Math.abs(z.x) > 0.5 || Math.abs(z.y) > 0.5) flyTo({ k: 1, x: 0, y: 0 }, start);
    else start();
  }, [flyTo]);
  const leaveGlobe = useCallback(() => { setLeaving(true); setTip(null); }, []);
  // A country clicked on the globe: unroll to the flat map, then fly into it.
  const pendingRegion = useRef(null);
  const onGlobeRegion = useCallback((name) => { pendingRegion.current = name; setLeaving(true); setTip(null); }, []);
  const onGlobeLeft = useCallback(() => { setGlobe(false); setLeaving(false); setGlobeReady(false); }, []);
  const onGlobeReady = useCallback(() => setGlobeReady(true), []);
  const onGlobeTip = useCallback((t) => setTip(t && { ...t, name: show(t.name) }), []);

  const zoomAt = useCallback(
    (px, py, factor, animate) => {
      const z = zoomRef.current;
      if (factor < 1 && z.k <= 1.001) { enterGlobe(); return; }
      const k = clamp(z.k * factor, 1, MAX_ZOOM);
      const next = fit(k, px - ((px - z.x) * k) / z.k, py - ((py - z.y) * k) / z.k);
      setTip(null);
      if (animate) flyTo(next);
      else { stopFlight(); setZoom(next); }
    },
    [fit, setZoom, flyTo, enterGlobe]
  );
  const resetZoom = useCallback(() => { flyTo({ k: 1, x: 0, y: 0 }); setTip(null); setFocus(null); }, [flyTo]);
  // Zooming back out to (nearly) the whole world returns to country level.
  useEffect(() => {
    if (focus && zoom.k < 1.3 && !flying.current) setFocus(null);
  }, [zoom.k, focus]);

  // Fly to a region so it fills most of the map.
  const flyToRegion = useCallback(
    (el) => {
      // Frame a country's main landmass, not its far-flung islands: the US box
      // would otherwise stretch to Alaska and Hawaii and leave the states tiny.
      const box = data && MAINLAND[el.getAttribute('data-country')];
      let b;
      if (box) {
        const [x0, y0] = project(box[0], box[3], data.scale, data.translate);
        const [x1, y1] = project(box[2], box[1], data.scale, data.translate);
        b = { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0) };
      } else {
        b = el.getBBox();
      }
      const k = clamp(0.75 * Math.min(W / Math.max(b.width, 0.5), H / Math.max(b.height, 0.5)), 1, MAX_ZOOM);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      flyTo(fit(k, W / 2 - cx * k, H / 2 - cy * k));
    },
    [W, H, fit, flyTo, data]
  );

  // Ctrl/⌘ + wheel (and trackpad pinch, which arrives as ctrl + wheel) zooms;
  // a plain wheel keeps scrolling the page.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const [px, py] = toSvg(e.clientX, e.clientY);
      zoomAt(px, py, Math.exp(-e.deltaY * 0.01));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [toSvg, zoomAt, data, globe]);

  const onPointerDown = (e) => {
    stopFlight();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const z = zoomRef.current;
    if (pts.length === 1) {
      gesture.current = { type: 'pan', sx: e.clientX, sy: e.clientY, z, moved: false };
    } else if (pts.length === 2) {
      const [a, b] = pts;
      const [mx, my] = toSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      gesture.current = { type: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mx, my, z, moved: true };
    }
  };
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    const scale = W / svgRef.current.getBoundingClientRect().width;
    if (g.type === 'pan') {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (!g.moved && Math.hypot(dx, dy) < 4) return;
      if (!g.moved) {
        g.moved = true;
        setDragging(true);
        setTip(null);
        svgRef.current.setPointerCapture(e.pointerId);
      }
      if (g.z.k > 1) setZoom(fit(g.z.k, g.z.x + dx * scale, g.z.y + dy * scale));
    } else if (g.type === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      const k = clamp((g.z.k * Math.hypot(a.x - b.x, a.y - b.y)) / g.d, 1, MAX_ZOOM);
      setZoom(fit(k, g.mx - ((g.mx - g.z.x) * k) / g.z.k, g.my - ((g.my - g.z.y) * k) / g.z.k));
    }
  };
  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      setDragging(false);
      // Keep `moved` readable by the click that follows this pointerup.
      setTimeout(() => { gesture.current = null; }, 0);
    } else if (gesture.current && gesture.current.type === 'pinch') {
      const [p] = [...pointers.current.values()];
      gesture.current = { type: 'pan', sx: p.x, sy: p.y, z: zoomRef.current, moved: true };
    }
  };
  const wasDrag = () => gesture.current && gesture.current.moved;

  const tipAt = (name, clientX, clientY) => {
    const box = stageRef.current.getBoundingClientRect();
    setTip({ name, x: clientX - box.left, y: clientY - box.top });
  };
  const onHover = (id) => (e) => {
    if (draggingRef.current || e.pointerType === 'touch') return;
    tipAt(show(id), e.clientX, e.clientY);
  };
  const onRegionClick = (id) => (e) => {
    if (wasDrag()) return;
    setSpread(null);
    const t = e.currentTarget.getBoundingClientRect();
    tipAt(show(id), t.left + t.width / 2, t.top);
    if (!id.includes(':')) setFocus(id);
    else setSubFocus(id.slice(id.indexOf(':') + 1));
    flyToRegion(e.currentTarget);
  };
  const countryEl = (id) =>
    svgRef.current && [...svgRef.current.querySelectorAll('[data-country]')].find((el) => el.getAttribute('data-country') === id);
  const openPin = (pin) => (e) => {
    e.stopPropagation();
    if (wasDrag()) return;
    setTip(null);
    if (pin.country) {
      // A country pin zooms into that country first.
      const el = countryEl(pin.country);
      setFocus(pin.country);
      if (el) flyToRegion(el);
      return;
    }
    if (pin.cluster) { setSpread(pin.key); return; }
    if (pin.region) {
      // A province or state pin shows all of its photos; clicking the province or
      // state itself zooms in to its separate photo spots.
      setAlbum({ photos: pin.places.flatMap((place) => place.photos.map((n) => photoItem(place, n))), index: 0 });
      return;
    }
    setAlbum({ photos: pin.places.flatMap((place) => place.photos.map((n) => photoItem(place, n))), index: 0 });
  };

  useEffect(() => {
    const name = pendingRegion.current;
    if (globe || !name) return;
    pendingRegion.current = null;
    const el = countryEl(name);
    if (!el) return;
    setFocus(name);
    flyToRegion(el);
  }, [globe]); // eslint-disable-line react-hooks/exhaustive-deps

  const k = zoom.k;
  const subStroke = Math.min(0.6, 0.15 + 0.08 * k);
  const subPrefix = focus === 'China' ? 'CN:' : focus === 'United States of America' ? 'US:' : null;
  const pinR = 13;

  // The map shapes are heavy (hundreds of paths), so they are built once per view and
  // reused while zooming; only the wrapping transform changes from frame to frame.
  const h = useRef({});
  h.current = { onHover, onRegionClick };
  const mapLayer = useMemo(
    () =>
      data && (
        <>
          <path d={data.sphere} fill="url(#map-sea)" />
          <path d={data.graticule} fill="none" stroke={NIGHT.grid} strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
              {data.regions
                .filter((r) => !r.id.includes(':'))
                .map((r) => (
                  <path
                    key={r.id}
                    d={r.d}
                    data-country={r.id}
                    className={`${classes.region} ${visited.world.has(r.id) ? classes.visited : ''}`}
                                        onPointerMove={(e) => h.current.onHover(r.id)(e)}
                    onClick={(e) => h.current.onRegionClick(r.id)(e)}
                  />
                ))}
              {data.outlines
                .filter((o) => o.id !== focus)
                .map((o) => (
                  <path
                    key={o.id}
                    d={o.d}
                    data-country={o.id}
                    className={`${classes.region} ${visited.world.has(o.id) ? classes.visited : ''}`}
                                        onPointerMove={(e) => h.current.onHover(o.id)(e)}
                    onClick={(e) => h.current.onRegionClick(o.id)(e)}
                  />
                ))}
              {/* The provinces/states come from a finer dataset than the world map, so their
                  coastline and borders do not meet the neighbours exactly. The country's own
                  world shape underneath fills those slivers. */}
              {data.outlines
                .filter((o) => o.id === focus)
                .map((o) => (
                  <path key={`under-${o.id}`} d={o.d} className={`${classes.region} ${classes.visited}`} style={{ pointerEvents: 'none' }} />
                ))}
              {subPrefix &&
                data.regions
                  .filter((r) => r.id.startsWith(subPrefix))
                  .map((r) => (
                    <path
                      key={r.id}
                      d={r.d}
                      data-region={r.id.slice(subPrefix.length)}
                      className={`${classes.region} ${visited.ids.has(r.id) ? classes.visited : ''}`}
                      style={SUB_STROKE}
                      onPointerMove={(e) => h.current.onHover(r.id)(e)}
                      onClick={(e) => h.current.onRegionClick(r.id)(e)}
                    />
                  ))}
              {data.outlines
                .filter((o) => o.id === focus)
                .map((o) => (
                  <path key={`edge-${o.id}`} d={o.d} className={classes.outline} />
                ))}
        </>
      ),
    [data, focus, subPrefix, visited, classes]
  );
  const starLayer = useMemo(
    () => stars.map((st, i) => <circle key={i} cx={st.x} cy={st.y} r={st.r} fill="#fff" opacity={st.a} />),
    [stars]
  );

  const summary =
    `Travel map. Visited ${countryCount} countries, ${Travel.china.length} Chinese provinces and regions, ` +
    `and ${Travel.usa.length} U.S. state${Travel.usa.length === 1 ? '' : 's'}.`;

  return (
    <div className={classes.wrap} ref={wrapRef}>
      <div className={classes.stats}>
        {focus === 'China' ? (
          <>China · <span className={classes.statNum}>{Travel.china.length}</span> provinces and regions visited</>
        ) : focus === 'United States of America' ? (
          <>United States · <span className={classes.statNum}>{Travel.usa.length}</span> state{Travel.usa.length === 1 ? '' : 's'} visited</>
        ) : focus ? (
          <>{show(focus)}</>
        ) : (
          <><span className={classes.statNum}>{countryCount}</span> countries visited</>
        )}
      </div>

      <div className={classes.stage} ref={stageRef} onMouseLeave={() => setTip(null)}>
        {data ? (
          <svg
            ref={svgRef}
            className={`${classes.svg} ${dragging ? classes.svgDragging : ''}`}
            style={{
              touchAction: k > 1 ? 'none' : 'pan-y',
              // Stays underneath until the globe has drawn its first frame on top.
              visibility: globe && globeReady ? 'hidden' : 'visible',
              pointerEvents: globe ? 'none' : undefined,
            }}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={summary}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <defs>
              <radialGradient id="map-sea" cx="50%" cy="50%" r="60%">
                <stop offset="0%" stopColor={NIGHT.seaLight} />
                <stop offset="100%" stopColor={NIGHT.seaDark} />
              </radialGradient>
            </defs>
            {starLayer}
            <g transform={`translate(${zoom.x} ${zoom.y}) scale(${k})`} style={{ '--sub': subStroke }}>
              {mapLayer}
              {data.markers
                .filter((m) => (m.id.includes(':') ? subPrefix && m.id.startsWith(subPrefix) : true) && visited.ids.has(m.id))
                .map((m) => (
                  <circle
                    key={m.id}
                    cx={m.x}
                    cy={m.y}
                    r={3 / k}
                    className={classes.marker}
                    onPointerMove={onHover(m.id)}
                    onClick={onRegionClick(m.id)}
                  />
                ))}
              {pins.filter((p) => p.fan).map((p) => (
                <line key={`fan-${p.key}`} x1={p.fan.x} y1={p.fan.y} x2={p.x} y2={p.y}
                  stroke="#fff" strokeOpacity={0.85} strokeWidth={1.2} vectorEffect="non-scaling-stroke" style={{ pointerEvents: 'none' }} />
              ))}
              {pins.map((p, i) => (
                <g
                  key={p.key}
                  className={classes.pin}
                  transform={`translate(${p.x} ${p.y}) scale(${1 / k})`}
                  role="button"
                  tabIndex={0}
                  aria-label={p.country ? `Zoom into ${p.label}` : p.region ? `All photos from ${p.label}` : p.cluster ? `Spread out ${p.label}` : `Photos from ${p.label}`}
                  onPointerMove={(e) => { e.stopPropagation(); if (!dragging && e.pointerType !== 'touch') tipAt(p.label, e.clientX, e.clientY); }}
                  onClick={openPin(p)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openPin(p)(e)}
                >
                  <clipPath id={`pin-clip-${i}`}>
                    <circle r={pinR - 2} />
                  </clipPath>
                  <circle className="ring" r={pinR} />
                  <image
                    href={`/images/travel/thumbs/${p.places[0].photos[0]}.webp`}
                    x={-(pinR - 2)}
                    y={-(pinR - 2)}
                    width={(pinR - 2) * 2}
                    height={(pinR - 2) * 2}
                    preserveAspectRatio="xMidYMid slice"
                    clipPath={`url(#pin-clip-${i})`}
                  />
                  {photoCount(p) > 1 && (
                    <>
                      <circle className={classes.badge} cx={pinR - 2} cy={-(pinR - 2)} r={6.5} />
                      <text className={classes.badgeText} x={pinR - 2} y={-(pinR - 2) + 3} textAnchor="middle">
                        {photoCount(p)}
                      </text>
                    </>
                  )}
                </g>
              ))}
            </g>
          </svg>
        ) : (
          <div className={classes.placeholder} aria-hidden="true" />
        )}

        {data && globe && (
          <div style={{ position: 'absolute', inset: 0 }}>
            <React.Suspense fallback={null}>
              <GlobeView
                width={W}
                height={H}
                flatFit={flatFit}
                visited={visited.world}
                pins={globePins}
                onPin={onGlobePin}
                onRegion={onGlobeRegion}
                leaving={leaving}
                onLeft={onGlobeLeft}
                onTip={onGlobeTip}
                onReady={onGlobeReady}
                label={summary}
              />
            </React.Suspense>
          </div>
        )}
        {data && globe && (
          <div className={classes.zoomBox}>
            <button type="button" className={classes.zoomBtn} aria-label="Back to flat map"
              title="Back to flat map" disabled={leaving} onClick={leaveGlobe}><MapIcon fontSize="small" /></button>
          </div>
        )}
        {data && !globe && (
          <div className={classes.zoomBox}>
            <button type="button" className={classes.zoomBtn} aria-label="Zoom in" title="Zoom in"
              disabled={k >= MAX_ZOOM} onClick={() => zoomAt(W / 2, H / 2, 2, true)}><Add fontSize="small" /></button>
            <button type="button" className={classes.zoomBtn}
              aria-label={k <= 1.001 ? 'Roll into a globe' : 'Zoom out'}
              title={k <= 1.001 ? 'Roll into a globe' : 'Zoom out'}
              onClick={() => zoomAt(W / 2, H / 2, 0.5, true)}><Remove fontSize="small" /></button>
            <button type="button" className={classes.zoomBtn} aria-label="Roll into a globe"
              title="Roll into a globe" onClick={enterGlobe}><Public fontSize="small" /></button>
            <button type="button" className={classes.zoomBtn} aria-label="Show the whole world" title="Show the whole world"
              disabled={k <= 1.001} onClick={resetZoom}><Replay fontSize="small" /></button>
          </div>
        )}
        {tip && (
          <div
            className={classes.tip}
            style={{ left: tip.x, top: tip.y }}
          >
            {tip.name}
          </div>
        )}
      </div>

      <p className={classes.hint}>
        {globe
          ? 'Drag to spin the globe and click a photo pin to see the photos. Press the map button to flatten it again.'
          : focus
            ? 'Click a province or state’s photo pin to see all of its photos, or click the province or state itself to zoom in to each spot. Overlapping pins spread out when clicked. Press the reset button, or zoom out, to go back to the world.'
            : 'Click a country, or its photo pin, to zoom in. Pinch, Ctrl/⌘ + scroll or the + / − buttons zoom freely; drag to move. Zoom all the way out to roll the map into a globe.'}
      </p>

      <Lightbox
        photos={album ? album.photos : []}
        index={album ? album.index : null}
        onClose={() => setAlbum(null)}
        onNavigate={(i) => setAlbum((a) => a && { ...a, index: i })}
      />
    </div>
  );
};

export default TravelMap;
