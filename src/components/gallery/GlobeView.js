import React, { useEffect, useRef, useState } from 'react';
import { useTheme } from '@material-ui/core/styles';
import {
  geoPath,
  geoProjectionMutator,
  geoNaturalEarth1Raw,
  geoOrthographicRaw,
  geoContains,
  geoGraticule10,
  geoCentroid,
} from '../../vendor/d3-geo';
import { NIGHT, makeStars } from './nightSky';

// Lon/lat country outlines, fetched only when the globe is first opened.
const GLOBE_URL = '/data/travel-globe.json';
let globeCache = null;
export const loadGlobe = () => {
  if (!globeCache) globeCache = fetch(GLOBE_URL).then((r) => r.json());
  return globeCache;
};

// Orthographic on the near side; the far side is folded out into a thin ring around
// the ball instead of back over it. Nothing overlaps, so the roll-up needs no clip
// circle (d3's clip circle wider than 90 degrees smears big countries into bands).
const ballRaw = (lambda, phi) => {
  const x = Math.cos(phi) * Math.sin(lambda);
  const y = Math.sin(phi);
  if (Math.cos(phi) * Math.cos(lambda) >= 0) return [x, y];
  const s = Math.hypot(x, y);
  const r = 1 + 0.5 * (1 - s);
  return s < 1e-9 ? [r, 0] : [(x / s) * r, (y / s) * r];
};

// A projection that blends the flat Natural Earth map (t = 0) into the globe
// (t = 1), so the flat map visibly rolls up into a ball.
const mutate = geoProjectionMutator((t) => (lambda, phi) => {
  const a = geoNaturalEarth1Raw(lambda, phi);
  const b = ballRaw(lambda, phi);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
});

const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const MORPH_MS = 1400;
const HOME = [-100, -25]; // the globe opens centred on China

export const GlobeView = ({ width, height, flatFit, visited, pins = [], leaving, onLeft, onTip, onPin, onRegion, onReady, label }) => {
  const theme = useTheme();
  const dark = theme.palette.type === 'dark';
  const canvasRef = useRef(null);
  const [features, setFeatures] = useState(null);
  const [shown, setShown] = useState(false);
  const s = useRef({ t: 0, rot: [0, 0], drag: null, hover: false, raf: 0, anim: null });

  useEffect(() => {
    let alive = true;
    loadGlobe().then((d) => alive && setFeatures(d)).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!features) return undefined;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const st = s.current;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Fit the flat end of the blend the same way the flat SVG map is fitted.
    const land = { type: 'FeatureCollection', features: features.filter((f) => f.n !== 'Antarctica').map((f) => ({ type: 'Feature', geometry: f.g })) };
    // Prefer the exact scale and offset the flat SVG map was drawn with, so frame one lines up.
    const flat = flatFit ? null : mutate(0).rotate([0, 0]).clipAngle(null).fitSize([width, height], land);
    const flatScale = flatFit ? flatFit.scale : flat.scale();
    const flatTranslate = flatFit ? flatFit.translate : flat.translate();
    const globeScale = (height / 2) * 0.94;
    const projection = mutate(0).precision(0.5);
    const path = geoPath(projection, ctx);
    const ortho = geoProjectionMutator(() => geoOrthographicRaw)().clipAngle(90);
    const sphere = { type: 'Sphere' };
    const graticule = geoGraticule10();
    const centroids = features.map((f) => (visited.has(f.n) ? geoCentroid(f.g) : null));

    // Same night palette and star field as the flat map, so the roll-up is seamless.
    const stars = makeStars(width, height);

    // Photo pins: one round thumbnail per country, as on the flat map.
    const PIN_R = 13;
    const pinImgs = pins.map((pin) => {
      const img = new Image();
      img.onload = () => st.redraw && st.redraw();
      img.src = pin.thumb;
      return img;
    });
    const facing = (lonLat) => {
      const r = projection.rotate();
      const lambda = ((lonLat[0] + r[0]) * Math.PI) / 180;
      const phi = (lonLat[1] * Math.PI) / 180;
      const phi0 = (-r[1] * Math.PI) / 180;
      return Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(lambda);
    };
    st.pinSpots = [];
    const drawPins = () => {
      st.pinSpots = [];
      pins.forEach((pin, i) => {
        const p = projection([pin.lon, pin.lat]);
        if (!p) return;
        const f = st.t > 0.5 ? facing([pin.lon, pin.lat]) : 1;
        if (f < 0.05) return;
        // Pins fade and shrink a little as they turn towards the edge of the globe.
        const k = st.t > 0.5 ? Math.min(1, f * 2) : 1;
        const r = PIN_R * (0.75 + 0.25 * k);
        ctx.save();
        ctx.globalAlpha = 0.35 + 0.65 * k;
        ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 2 * Math.PI);
        ctx.fillStyle = '#fff'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = NIGHT.visited; ctx.stroke();
        const img = pinImgs[i];
        if (img.complete && img.naturalWidth) {
          ctx.save();
          ctx.beginPath(); ctx.arc(p[0], p[1], r - 2, 0, 2 * Math.PI); ctx.clip();
          const side = Math.min(img.naturalWidth, img.naturalHeight);
          ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side,
            p[0] - (r - 2), p[1] - (r - 2), (r - 2) * 2, (r - 2) * 2);
          ctx.restore();
        }
        if (pin.count > 1) {
          const bx = p[0] + r * 0.75;
          const by = p[1] - r * 0.75;
          ctx.beginPath(); ctx.arc(bx, by, 6.5, 0, 2 * Math.PI);
          ctx.fillStyle = NIGHT.badge; ctx.fill();
          ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.font = '700 9px Inter, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(pin.count), bx, by + 0.5);
        }
        ctx.restore();
        st.pinSpots.push({ pin, x: p[0], y: p[1], r });
      });
    };
    st.pinAt = (x, y) => {
      for (let i = st.pinSpots.length - 1; i >= 0; i -= 1) {
        const sp = st.pinSpots[i];
        if (Math.hypot(x - sp.x, y - sp.y) <= sp.r + 2) return sp.pin;
      }
      return null;
    };

    const setProjection = () => {
      const t = st.t;
      mutate(t);
      projection
        .scale(lerp(flatScale, globeScale, t))
        .translate([lerp(flatTranslate[0], width / 2, t), lerp(flatTranslate[1], height / 2, t)])
        .rotate(st.rot)
        // Mid-roll the back is cut away on the canvas (see draw); at rest a plain hemisphere clip.
        .clipAngle(t >= 0.999 ? 90 : null);
    };

    const draw = () => {
      setProjection();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const t = st.t;
      const cx = projection.translate()[0];
      const cy = projection.translate()[1];
      const R = projection.scale();
      // Night sky and stars (always: the flat map has them too).
      const sky = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, width * 0.7);
      sky.addColorStop(0, NIGHT.skyInner);
      sky.addColorStop(1, NIGHT.skyOuter);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#ffffff';
      stars.forEach((sr) => {
        ctx.globalAlpha = sr.a;
        ctx.beginPath(); ctx.arc(sr.x, sr.y, sr.r, 0, 2 * Math.PI); ctx.fill();
      });
      ctx.globalAlpha = 1;
      if (t > 0) {
        // The atmosphere only exists once it is a ball.
        ctx.globalAlpha = t;
        const glow = ctx.createRadialGradient(cx, cy, R * 0.95, cx, cy, R * 1.18);
        glow.addColorStop(0, NIGHT.atmosphere);
        glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(cx, cy, R * 1.18, 0, 2 * Math.PI); ctx.fill();
        ctx.globalAlpha = 1;
      }
      const rolling = t > 0 && t < 0.999;
      // While rolling: cut away what has gone round the back, and know where the front ends.
      const backR = R * (1 + 2.2 * (1 - t) * (1 - t));
      const frontR = R * (1 + 0.37 * (1 - t));
      ctx.save();
      if (rolling) { ctx.beginPath(); ctx.arc(cx, cy, backR, 0, 2 * Math.PI); ctx.clip(); }
      // Sea: a flat gradient on the map, lit from the upper left on the ball.
      const sea = ctx.createRadialGradient(
        lerp(width / 2, cx - R * 0.35, t), lerp(height / 2, cy - R * 0.35, t), lerp(width * 0.05, R * 0.1, t),
        lerp(width / 2, cx, t), lerp(height / 2, cy, t), lerp(width * 0.6, R, t)
      );
      sea.addColorStop(0, NIGHT.seaLight);
      sea.addColorStop(1, NIGHT.seaDark);
      ctx.fillStyle = sea;
      if (rolling) {
        // The outline of the whole map does not depend on the rotation; drawing it unrotated
        // keeps the sea in one piece, and a disc fills the front of the ball.
        const rot = projection.rotate();
        projection.rotate([0, 0]);
        ctx.beginPath(); path(sphere); ctx.fill();
        projection.rotate(rot);
        ctx.beginPath(); ctx.arc(cx, cy, frontR, 0, 2 * Math.PI); ctx.fill();
      } else {
        ctx.beginPath(); path(sphere); ctx.fill();
      }
      ctx.beginPath(); path(graticule); ctx.strokeStyle = NIGHT.grid; ctx.lineWidth = 0.6; ctx.stroke();

      ctx.lineWidth = 0.5;
      ctx.strokeStyle = NIGHT.edge;
      ctx.fillStyle = NIGHT.land;
      features.forEach((f, i) => {
        if (centroids[i]) return;
        ctx.beginPath(); path(f.g); ctx.fill(); ctx.stroke();
      });
      // Visited countries on top, glowing like city lights.
      // (A wide soft stroke instead of canvas shadows, which are slow to redraw every frame.)
      ctx.save();
      ctx.lineJoin = 'round';
      features.forEach((f, i) => {
        if (!centroids[i]) return;
        ctx.beginPath(); path(f.g);
        // The flat map has no glow, so it grows in with the roll-up.
        if (t > 0.02) { ctx.globalAlpha = t; ctx.strokeStyle = NIGHT.glow; ctx.lineWidth = 5; ctx.stroke(); ctx.globalAlpha = 1; }
        ctx.fillStyle = NIGHT.visited; ctx.fill();
        ctx.strokeStyle = NIGHT.visitedEdge; ctx.lineWidth = 0.8; ctx.stroke();
      });
      ctx.fillStyle = NIGHT.visited;
      // Small visited countries get a dot so they are never invisible (only on the ball:
      // the flat map does not draw them, so they fade in as it rolls up).
      ctx.globalAlpha = t;
      if (t > 0.02) centroids.forEach((c) => {
        if (!c) return;
        const p = projection(c);
        if (!p) return;
        if (t > 0.5) {
          const r = projection.rotate();
          const lambda = ((c[0] + r[0]) * Math.PI) / 180;
          const phi = (c[1] * Math.PI) / 180;
          const phi0 = (-r[1] * Math.PI) / 180;
          const cosc = Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(lambda);
          if (cosc < 0) return; // on the far side of the globe
        }
        ctx.beginPath(); ctx.arc(p[0], p[1], 2.5, 0, 2 * Math.PI); ctx.fill();
      });
      ctx.globalAlpha = 1;
      ctx.restore();
      if (rolling) {
        // Fade out the part that is turning away behind the ball.
        ctx.globalAlpha = t;
        ctx.beginPath();
        ctx.arc(cx, cy, backR + 2, 0, 2 * Math.PI);
        ctx.arc(cx, cy, frontR, 0, 2 * Math.PI, true);
        ctx.fillStyle = sky; // the same night sky, so the cut leaves no seam
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
      if (t > 0) {
        ctx.globalAlpha = t;
        ctx.beginPath();
        if (rolling) ctx.arc(cx, cy, frontR, 0, 2 * Math.PI); else path(sphere);
        ctx.strokeStyle = NIGHT.rim; ctx.lineWidth = 1; ctx.stroke();
        ctx.globalAlpha = 1;
      }
      drawPins();
    };

    const animate = (from, to, rotFrom, rotTo, done) => {
      if (reduced) { st.t = to; st.rot = rotTo; draw(); done && done(); return; }
      st.anim = { start: performance.now(), from, to, rotFrom, rotTo, done };
    };

    const frame = (now) => {
      const a = st.anim;
      if (a) {
        const k = Math.min(1, (now - a.start) / MORPH_MS);
        const e = ease(k);
        st.t = lerp(a.from, a.to, e);
        st.rot = [lerp(a.rotFrom[0], a.rotTo[0], e), lerp(a.rotFrom[1], a.rotTo[1], e)];
        if (k >= 1) { st.anim = null; a.done && a.done(); }
        draw();
      } else if (st.t >= 1 && !st.drag && !st.hover && !reduced) {
        st.rot = [st.rot[0] + 0.12, st.rot[1]];
        draw();
      }
      st.raf = requestAnimationFrame(frame);
    };

    st.leave = () => {
      // Roll back to the nearest equivalent of longitude 0 so the unroll is short.
      const r0 = ((st.rot[0] % 360) + 540) % 360 - 180;
      st.rot = [r0, st.rot[1]];
      animate(st.t, 0, st.rot, [0, 0], () => onLeft());
    };
    st.invert = (x, y) => {
      if (st.t < 1) return null;
      // The blended projection has no inverse, so use a plain orthographic one.
      ortho.scale(projection.scale()).translate(projection.translate()).rotate(projection.rotate());
      const ll = ortho.invert([x, y]);
      if (!ll) return null;
      const hit = features.find((f) => geoContains(f.g, ll));
      return hit ? hit.n : null;
    };
    st.redraw = draw;

    // First frame is the flat map itself, drawn exactly where the page's flat map is.
    // Fade the canvas in over it, then start rolling, so the hand-over is invisible.
    draw();
    setShown(true);
    if (onReady) onReady();
    const startTimer = setTimeout(() => animate(0, 1, [0, 0], HOME), reduced ? 0 : 180);
    st.raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(st.raf); clearTimeout(startTimer); };
  }, [features, width, height, flatFit, visited, pins, dark, theme, onLeft, onReady]);

  useEffect(() => {
    if (leaving && s.current.leave) s.current.leave();
  }, [leaving]);

  const toCanvas = (e) => {
    const b = canvasRef.current.getBoundingClientRect();
    return [((e.clientX - b.left) / b.width) * width, ((e.clientY - b.top) / b.height) * height, b];
  };

  const onPointerDown = (e) => {
    const st = s.current;
    st.drag = { x: e.clientX, y: e.clientY, rot: st.rot, moved: false };
  };
  const onPointerMove = (e) => {
    const st = s.current;
    if (st.drag) {
      const dx = e.clientX - st.drag.x;
      const dy = e.clientY - st.drag.y;
      if (!st.drag.moved && Math.hypot(dx, dy) < 4) return;
      if (!st.drag.moved) { st.drag.moved = true; canvasRef.current.setPointerCapture(e.pointerId); onTip(null); }
      if (st.t >= 1) {
        const k = 180 / ((height / 2) * 0.94 * Math.PI) * (width / toCanvas(e)[2].width);
        st.rot = [st.drag.rot[0] + dx * k, Math.max(-70, Math.min(70, st.drag.rot[1] - dy * k))];
        st.redraw && st.redraw();
      }
      return;
    }
    if (e.pointerType === 'touch' || !st.invert) return;
    const [x, y, b] = toCanvas(e);
    const pin = st.pinAt && st.pinAt(x, y);
    canvasRef.current.style.cursor = pin ? 'pointer' : 'grab';
    if (pin) { onTip({ name: pin.label, x: e.clientX - b.left, y: e.clientY - b.top }); return; }
    const name = st.invert(x, y);
    onTip(name ? { name, x: e.clientX - b.left, y: e.clientY - b.top } : null);
  };
  const onPointerUp = (e) => {
    const st = s.current;
    const d = st.drag;
    st.drag = null;
    if (d && !d.moved && st.invert) {
      const [x, y, b] = toCanvas(e);
      const pin = st.pinAt && st.pinAt(x, y);
      if (pin) { onTip(null); if (onPin) onPin(pin); return; }
      const name = st.invert(x, y);
      // Clicking a country unrolls the globe and flies into that country.
      if (name && onRegion) { onTip(null); onRegion(name); return; }
      onTip(name ? { name, x: e.clientX - b.left, y: e.clientY - b.top } : null);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      style={{
        display: 'block', width: '100%', height: 'auto', aspectRatio: `${width} / ${height}`,
        cursor: 'grab', touchAction: 'pan-y', opacity: shown ? 1 : 0, transition: 'opacity 0.18s ease',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { s.current.drag = null; }}
      onPointerEnter={() => { s.current.hover = true; }}
      onPointerLeave={() => { s.current.hover = false; s.current.drag = null; onTip(null); }}
    />
  );
};

export default GlobeView;
