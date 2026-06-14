import React, { useState, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

// Seeded RNG
function seededRng(seed) {
  let s = (seed ?? 42) >>> 0;
  return () => {
    s ^= s << 13; s ^= s >> 17; s ^= s << 5;
    return ((s >>> 0) / 0xffffffff);
  };
}

// ─── Module-level material palette (created ONCE, reused by every tree) ─────
// MeshLambertMaterial uses far fewer shader uniforms than MeshStandardMaterial
// and still supports flatShading for the low-poly look.
const TIER_COLORS  = ['#1e5e1e', '#266a26', '#2e7a2e', '#388c38', '#44a044'];
const SKIRT_COLORS = ['#184e18', '#1e5e1e', '#266a26', '#2e7a2e', '#388c38'];

const MAT = {
  trunk:      new THREE.MeshLambertMaterial({ color: '#7a3d18',  flatShading: true }),
  trunkHover: new THREE.MeshLambertMaterial({ color: '#a05028',  flatShading: true }),
  dimmed:     new THREE.MeshLambertMaterial({ color: '#1e3a1e',  flatShading: true }),
  match:      new THREE.MeshLambertMaterial({ color: '#66ee66',  flatShading: true, emissive: new THREE.Color('#114411') }),
  spire:      new THREE.MeshLambertMaterial({ color: '#44a044',  flatShading: true }),
  spireMatch: new THREE.MeshLambertMaterial({ color: '#aaffaa',  flatShading: true, emissive: new THREE.Color('#226622') }),
  spireHover: new THREE.MeshLambertMaterial({ color: '#55bbff',  flatShading: true }),
  // 5 tier shades × normal / hover variants
  tier:  TIER_COLORS.map(c  => new THREE.MeshLambertMaterial({ color: c, flatShading: true })),
  skirt: SKIRT_COLORS.map(c => new THREE.MeshLambertMaterial({ color: c, flatShading: true })),
  // Hover shades are now blue
  tierH: ['#2277aa', '#2a88cc', '#3399ee', '#44aaff', '#66bbff'].map(c => new THREE.MeshLambertMaterial({ color: c, flatShading: true })),
  skirtH: ['#1a5588', '#206699', '#2677bb', '#3388cc', '#4499dd'].map(c => new THREE.MeshLambertMaterial({ color: c, flatShading: true })),
};

// ─── Shared geometry cache ────────────────────────────────────────────────────
const GEO_CACHE = new Map();
function getCone(radius, height, segs = 8) {
  const key = `${radius.toFixed(2)}_${height.toFixed(2)}_${segs}`;
  if (!GEO_CACHE.has(key)) {
    const g = new THREE.ConeGeometry(radius, height, segs, 1);
    g.computeVertexNormals();
    GEO_CACHE.set(key, g);
  }
  return GEO_CACHE.get(key);
}

// ─── One scalloped foliage tier ──────────────────────────────────────────────
function PineTier({ y, bodyRadius, skirtRadius, bodyH, skirtH, colorIdx, rotY, isMatch, isHovered, isDimmed }) {
  const ci = Math.min(colorIdx, MAT.tier.length - 1);

  let bodyMat, skirtMat;
  if (isDimmed)       { bodyMat = MAT.dimmed; skirtMat = MAT.dimmed; }
  else if (isMatch)   { bodyMat = MAT.match;  skirtMat = MAT.match; }
  else if (isHovered) { bodyMat = MAT.tierH[ci]; skirtMat = MAT.skirtH[ci]; }
  else                { bodyMat = MAT.tier[ci];  skirtMat = MAT.skirt[ci]; }

  const bodyGeo  = getCone(bodyRadius, bodyH);
  const skirtGeo = useMemo(() => {
    // Skirt: drooping edges — needs custom vertex warp so not cacheable by size alone
    const g = new THREE.ConeGeometry(skirtRadius, skirtH, 8, 1);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const yv = pos.getY(i);
      if (yv < -skirtH * 0.25) {
        const x = pos.getX(i), z = pos.getZ(i);
        pos.setY(i, yv - Math.sqrt(x * x + z * z) * 0.18);
      }
    }
    g.computeVertexNormals();
    return g;
  }, [skirtRadius, skirtH]);

  return (
    <group position={[0, y, 0]} rotation={[0, rotY, 0]}>
      <mesh geometry={bodyGeo}  material={bodyMat}  castShadow />
      <mesh geometry={skirtGeo} material={skirtMat} position={[0, -bodyH * 0.3, 0]} castShadow />
    </group>
  );
}

// ─── Trunk ───────────────────────────────────────────────────────────────────
function Trunk({ height, topR, botR, isHovered }) {
  const geo = useMemo(() => {
    const g = new THREE.CylinderGeometry(topR, botR, height, 8, 1);
    g.computeVertexNormals();
    return g;
  }, [height, topR, botR]);
  return (
    <mesh
      geometry={geo}
      material={isHovered ? MAT.trunkHover : MAT.trunk}
      position={[0, height / 2, 0]}
      castShadow receiveShadow
    />
  );
}

// ─── Main Tree ───────────────────────────────────────────────────────────────
export default function Tree({ data, position, dimmed, searchQuery, onHover }) {
  const [hovered, setHovered] = useState(false);
  const groupRef   = React.useRef();
  const foliageRef = React.useRef();

  const rng     = useMemo(() => seededRng(data.seed), [data.seed]);
  const isMatch = !!(searchQuery && data.title?.toLowerCase().includes(searchQuery.toLowerCase()));

  // ── Height grows with messages; width stays restrained so trees don't collide ──
  const msgs = data.messages || 0;
  let heightMult, widthMult;
  if      (msgs >= 50) { heightMult = 4.0; widthMult = 1.8; }   // 1.5 * 1.2
  else if (msgs >= 31) { heightMult = 2.7; widthMult = 1.5; }   // 1.25 * 1.2
  else if (msgs >= 16) { heightMult = 1.7; widthMult = 1.26; }  // 1.05 * 1.2
  else if (msgs >= 6)  { heightMult = 1.05; widthMult = 1.05; } // 0.88 * 1.2
  else                 { heightMult = 0.5;  widthMult = 0.62; } // 0.52 * 1.2

  const BASE = 2.0;
  const SH = BASE * heightMult;
  const SW = BASE * widthMult;

  const trunkH    = SH * 0.55;
  const trunkTopR = SW * 0.09;
  const trunkBotR = SW * 0.16;

  const tierCount = Math.max(3, Math.min(6, Math.round(2 + SH * 0.60)));

  const tiers = useMemo(() => {
    const result = [];
    for (let i = 0; i < tierCount; i++) {
      const t = i / Math.max(tierCount - 1, 1);
      const bodyRadius  = SW * (0.52 - t * 0.40);
      const skirtRadius = bodyRadius * 1.30;
      const bodyH  = SH * (0.30 - t * 0.04);
      const skirtH = bodyH * 0.24;

      const y = i === 0
        ? trunkH + bodyH * 0.42
        : result[i - 1].y + result[i - 1].bodyH * 0.50;

      result.push({
        y, bodyRadius, skirtRadius, bodyH, skirtH,
        colorIdx: i,
        rotY: rng() * Math.PI * 2,
      });
    }
    return result;
  }, [SH, SW, tierCount, trunkH, rng]);

  const topTier = tiers[tiers.length - 1];
  const spireY  = topTier ? topTier.y + topTier.bodyH * 0.5 : trunkH;
  const spireH  = SH * 0.40;
  const spireR  = SW * 0.08;

  const spireMat = isMatch ? MAT.spireMatch : hovered ? MAT.spireHover : MAT.spire;

  // ── Pulsing emissive on match material (animated in place, no new material) ──
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;

    // Bounce matched trees
    if (groupRef.current) {
      groupRef.current.position.y = isMatch
        ? position[1] + Math.sin(t * 5) * 0.4
        : position[1];
    }

    // Wind sway
    if (foliageRef.current) {
      const w = hovered ? 0.06 : 0.013;
      foliageRef.current.rotation.z = Math.sin(t * 1.3 + (data.seed ?? 0) * 0.01) * w;
      foliageRef.current.rotation.x = Math.sin(t * 0.9 + (data.seed ?? 0) * 0.02) * w * 0.4;
    }

    // Pulse the shared match material's emissive brightness
    if (isMatch) {
      const pulse = 0.15 + Math.sin(t * 4) * 0.12;
      MAT.match.emissive.setRGB(pulse * 0.3, pulse, pulse * 0.3);
      MAT.spireMatch.emissive.setRGB(pulse * 0.4, pulse * 1.2, pulse * 0.4);
    }
  });

  const handlePointerOver = (e) => {
    e.stopPropagation(); setHovered(true);
    document.body.style.cursor = 'pointer';
    if (onHover) onHover(data);
  };
  const handlePointerOut = (e) => {
    e.stopPropagation(); setHovered(false);
    document.body.style.cursor = 'default';
    if (onHover) onHover(null);
  };
  const handleClick = (e) => {
    e.stopPropagation();
    if (data.url) {
      try { chrome.runtime.sendMessage({ type: 'OPEN_CHAT', url: data.url }); }
      catch { window.open(data.url, '_blank'); }
    }
  };

  return (
    <group
      ref={groupRef}
      position={position}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
      onClick={handleClick}
    >
      <Trunk height={trunkH} topR={trunkTopR} botR={trunkBotR} isHovered={hovered} />

      <group ref={foliageRef}>
        {tiers.map((tier, i) => (
          <PineTier
            key={i}
            {...tier}
            isMatch={isMatch}
            isHovered={hovered}
            isDimmed={dimmed}
          />
        ))}

        <mesh position={[0, spireY, 0]} castShadow>
          <coneGeometry args={[spireR, spireH, 7, 1]} />
          <primitive object={spireMat} />
        </mesh>
      </group>
    </group>
  );
}
