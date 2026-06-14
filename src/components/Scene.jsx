import React, { useMemo, useEffect } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { OrbitControls, useTexture, Html } from '@react-three/drei';
import * as THREE from 'three';
import Tree from './Tree';

const MAP_SIZE = 120; // Large plane

function GroundPlane() {
  // 0: right, 1: left, 2: top, 3: bottom, 4: front, 5: back
  const materials = [
    <meshStandardMaterial attach="material-0" color="#3c2a1a" key="0" />, // Soil side
    <meshStandardMaterial attach="material-1" color="#3c2a1a" key="1" />, // Soil side
    <meshStandardMaterial attach="material-2" color="#7fcf5b" key="2" />, // Grass top

    <meshStandardMaterial attach="material-3" color="#261b11" key="3" />, // Soil bottom
    <meshStandardMaterial attach="material-4" color="#3c2a1a" key="4" />, // Soil side
    <meshStandardMaterial attach="material-5" color="#3c2a1a" key="5" />, // Soil side
  ];

  const thickness = 10;
  return (
    <mesh receiveShadow position={[0, -thickness / 2, 0]}>
      <boxGeometry args={[MAP_SIZE, thickness, MAP_SIZE]} />
      {materials}
    </mesh>
  );
}

function CanvasEventFix() {
  const { gl } = useThree();
  useEffect(() => {
    const preventDefault = (e) => e.preventDefault();
    gl.domElement.addEventListener('wheel', preventDefault, { passive: false });
    return () => gl.domElement.removeEventListener('wheel', preventDefault);
  }, [gl]);
  return null;
}

function CameraController() {
  const { camera, controls } = useThree();
  const hasAnimated = React.useRef(false);

  useEffect(() => {
    // Start high up in the clouds
    camera.position.set(0, 150, 150);
  }, [camera]);

  useFrame(() => {
    if (!hasAnimated.current && controls) {
      controls.enabled = false; // Lock controls during intro
      camera.position.lerp(new THREE.Vector3(0, 45, 60), 0.04);
      camera.lookAt(0, 0, 0); // Keep camera pointed at center during flight
      
      if (camera.position.distanceTo(new THREE.Vector3(0, 45, 60)) < 0.5) {
        hasAnimated.current = true;
        controls.target.set(0, 0, 0);
        controls.enabled = true;
        controls.update(); // Sync OrbitControls so it doesn't snap to old state
      }
    }
  });
  return null;
}



function GroundDetails({ details }) {
  return (
    <group>
      {details.map((d, i) => {
        if (d.type === 'rock') {
          // Small aesthetic pebble
          return (
            <mesh key={`rock-${i}`} position={[d.x, d.scale/2, d.z]} rotation={[0, d.rot, 0]} scale={d.scale} castShadow receiveShadow>
              <dodecahedronGeometry args={[1, 0]} />
              <meshLambertMaterial color="#888888" flatShading />
            </mesh>
          );
        }
        
        // Grass tuft
        return (
          <group key={`grass-${i}`} position={[d.x, 0, d.z]} rotation={[0, d.rot, 0]} scale={d.scale * 1.5}>
            <mesh position={[0, 0.3, 0]} rotation={[0, 0, 0]} castShadow>
              <coneGeometry args={[0.1, 0.6, 3]} />
              <meshLambertMaterial color="#66cc44" flatShading />
            </mesh>
            <mesh position={[0.15, 0.25, 0]} rotation={[0, 0, -0.4]} castShadow>
              <coneGeometry args={[0.08, 0.5, 3]} />
              <meshLambertMaterial color="#55bb33" flatShading />
            </mesh>
            <mesh position={[-0.15, 0.28, 0]} rotation={[0, 0, 0.3]} castShadow>
              <coneGeometry args={[0.09, 0.55, 3]} />
              <meshLambertMaterial color="#77dd55" flatShading />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function RoamingPerson({ obstacles }) {
  const personRef = React.useRef();
  const leftLegRef = React.useRef();
  const rightLegRef = React.useRef();
  const leftArmRef = React.useRef();
  const rightArmRef = React.useRef();

  const startPos = useMemo(() => {
    const limit = MAP_SIZE / 2 - 10;
    let x = (Math.random() - 0.5) * 2 * limit;
    let z = (Math.random() - 0.5) * 2 * limit;
    // Avoid spawning inside the hut
    if (Math.abs(x) < 8 && Math.abs(z) < 8) {
       x += 12;
    }
    return [x, 0, z];
  }, []);

  const [target, setTarget] = React.useState(new THREE.Vector3(startPos[0], 0, startPos[2]));
  const velocity = React.useRef(new THREE.Vector3(0, 0, 1));
  
  useFrame(({ clock }) => {
    if (!personRef.current) return;
    const t = clock.elapsedTime;
    const pos = personRef.current.position;
    
    // Change wander target randomly every few seconds
    if (Math.random() < 0.02) {
      setTarget(new THREE.Vector3(
        (Math.random() - 0.5) * (MAP_SIZE - 20),
        0,
        (Math.random() - 0.5) * (MAP_SIZE - 20)
      ));
    }
    
    // Desired velocity towards target
    const desired = target.clone().sub(pos).normalize().multiplyScalar(0.06);
    
    // Obstacle avoidance repulsion
    const repulsion = new THREE.Vector3(0, 0, 0);
    for (const obs of obstacles) {
      const dx = pos.x - obs.x;
      const dz = pos.z - obs.z;
      const dist = Math.sqrt(dx*dx + dz*dz);
      // MinSafe is exactly obstacle radius + person radius (0.3)
      const minSafe = obs.r + 0.35; 
      if (dist < minSafe && dist > 0.01) {
        const force = (minSafe - dist) / minSafe;
        const pushX = (dx / dist) * force;
        const pushZ = (dz / dist) * force;
        
        // Very weak direct repulsion
        repulsion.x += pushX * 0.1;
        repulsion.z += pushZ * 0.1;
        
        // Strong tangential slide force to easily walk *around* objects sideward
        repulsion.x += -pushZ * 1.5;
        repulsion.z += pushX * 1.5;
      }
    }
    
    // Boundary avoidance
    const limit = MAP_SIZE / 2 - 4;
    if (pos.x > limit) repulsion.x -= 0.5;
    if (pos.x < -limit) repulsion.x += 0.5;
    if (pos.z > limit) repulsion.z -= 0.5;
    if (pos.z < -limit) repulsion.z += 0.5;

    velocity.current.add(desired).add(repulsion);
    
    if (velocity.current.length() > 0.08) {
      velocity.current.normalize().multiplyScalar(0.08);
    }
    
    pos.add(velocity.current);
    
    const speed = velocity.current.length();
    const isWalking = speed > 0.01;
    
    // Walk Animation
    if (isWalking) {
      const walkCycle = t * 15 * (speed / 0.08); // Speed matches movement
      pos.y = Math.abs(Math.sin(walkCycle * 2)) * 0.1; // bobbing
      
      const swing = Math.sin(walkCycle) * 0.8;
      if (leftLegRef.current) leftLegRef.current.rotation.x = swing;
      if (rightLegRef.current) rightLegRef.current.rotation.x = -swing;
      if (leftArmRef.current) leftArmRef.current.rotation.x = -swing;
      if (rightArmRef.current) rightArmRef.current.rotation.x = swing;
    } else {
      pos.y = 0;
      if (leftLegRef.current) leftLegRef.current.rotation.x = 0;
      if (rightLegRef.current) rightLegRef.current.rotation.x = 0;
      if (leftArmRef.current) leftArmRef.current.rotation.x = 0;
      if (rightArmRef.current) rightArmRef.current.rotation.x = 0;
    }
    
    const lookAtPos = pos.clone().add(velocity.current);
    lookAtPos.y = pos.y; 
    personRef.current.lookAt(lookAtPos);
  });

  return (
    <group ref={personRef} position={startPos} scale={0.8}>
      {/* Torso (Shirt) */}
      <mesh position={[0, 1.2, 0]} castShadow>
        <boxGeometry args={[0.6, 0.7, 0.35]} />
        <meshLambertMaterial color="#e34234" flatShading /> {/* Red shirt */}
      </mesh>
      
      {/* Head Group */}
      <group position={[0, 1.75, 0]}>
        {/* Head */}
        <mesh castShadow>
          <sphereGeometry args={[0.3, 8, 8]} />
          <meshLambertMaterial color="#f1c27d" flatShading /> {/* Skin */}
        </mesh>
        {/* Hair */}
        <mesh position={[0, 0.25, -0.05]} castShadow>
          <boxGeometry args={[0.35, 0.15, 0.35]} />
          <meshLambertMaterial color="#3e2723" flatShading /> {/* Dark Brown */}
        </mesh>
        {/* Eyes */}
        <mesh position={[0.1, 0.05, 0.25]} castShadow>
          <boxGeometry args={[0.08, 0.08, 0.08]} />
          <meshLambertMaterial color="#111111" flatShading />
        </mesh>
        <mesh position={[-0.1, 0.05, 0.25]} castShadow>
          <boxGeometry args={[0.08, 0.08, 0.08]} />
          <meshLambertMaterial color="#111111" flatShading />
        </mesh>
      </group>

      {/* Backpack */}
      <mesh position={[0, 1.2, -0.25]} castShadow>
        <boxGeometry args={[0.5, 0.6, 0.2]} />
        <meshLambertMaterial color="#8b5a2b" flatShading />
      </mesh>

      {/* Left Arm */}
      <group position={[0.4, 1.5, 0]} ref={leftArmRef}>
        <mesh position={[0, -0.3, 0]} castShadow>
          <boxGeometry args={[0.18, 0.6, 0.18]} />
          <meshLambertMaterial color="#e34234" flatShading /> {/* Sleeve */}
        </mesh>
        <mesh position={[0, -0.65, 0]} castShadow>
          <boxGeometry args={[0.15, 0.15, 0.15]} />
          <meshLambertMaterial color="#f1c27d" flatShading /> {/* Hand */}
        </mesh>
      </group>

      {/* Right Arm */}
      <group position={[-0.4, 1.5, 0]} ref={rightArmRef}>
        <mesh position={[0, -0.3, 0]} castShadow>
          <boxGeometry args={[0.18, 0.6, 0.18]} />
          <meshLambertMaterial color="#e34234" flatShading />
        </mesh>
        <mesh position={[0, -0.65, 0]} castShadow>
          <boxGeometry args={[0.15, 0.15, 0.15]} />
          <meshLambertMaterial color="#f1c27d" flatShading />
        </mesh>
      </group>

      {/* Left Leg (Jeans) */}
      <group position={[0.15, 0.85, 0]} ref={leftLegRef}>
        <mesh position={[0, -0.4, 0]} castShadow>
          <boxGeometry args={[0.22, 0.7, 0.22]} />
          <meshLambertMaterial color="#1f3b4d" flatShading /> {/* Jeans */}
        </mesh>
        <mesh position={[0, -0.8, 0.05]} castShadow>
          <boxGeometry args={[0.22, 0.15, 0.3]} />
          <meshLambertMaterial color="#222222" flatShading /> {/* Shoes */}
        </mesh>
      </group>

      {/* Right Leg */}
      <group position={[-0.15, 0.85, 0]} ref={rightLegRef}>
        <mesh position={[0, -0.4, 0]} castShadow>
          <boxGeometry args={[0.22, 0.7, 0.22]} />
          <meshLambertMaterial color="#1f3b4d" flatShading />
        </mesh>
        <mesh position={[0, -0.8, 0.05]} castShadow>
          <boxGeometry args={[0.22, 0.15, 0.3]} />
          <meshLambertMaterial color="#222222" flatShading />
        </mesh>
      </group>
    </group>
  );
}

function Hut({ username }) {
  const hutRef = React.useRef();
  const textRef = React.useRef();
  
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    // Gentle bobbing for the sign
    if (textRef.current) {
      textRef.current.position.y = 5.5 + Math.sin(t * 2) * 0.2;
    }
  });

  return (
    <group position={[0, 0, 0]} ref={hutRef}>
      {/* Base/Floor */}
      <mesh position={[0, 0.5, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[4, 4, 1, 8]} />
        <meshLambertMaterial color="#5c4033" flatShading />
      </mesh>
      
      {/* Walls */}
      <mesh position={[0, 2.5, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[3, 3, 3, 6]} />
        <meshLambertMaterial color="#8b5a2b" flatShading />
      </mesh>

      {/* Roof */}
      <mesh position={[0, 5, 0]} castShadow receiveShadow>
        <coneGeometry args={[4.5, 3, 6]} />
        <meshLambertMaterial color="#3a2511" flatShading />
      </mesh>

      {/* Door */}
      <mesh position={[0, 2, 3]} castShadow>
        <boxGeometry args={[1.5, 2.5, 0.2]} />
        <meshLambertMaterial color="#3a2511" flatShading />
      </mesh>

      {/* Glowing Sign using HTML to avoid WebGL Worker CSP blob errors */}
      {username && username !== 'Explorer' && (
        <group ref={textRef} position={[0, 5.5, 3.5]}>
          <Html transform center position={[0, 0, 0]} distanceFactor={25}>
            <div style={{
              color: 'white',
              background: 'rgba(0, 0, 0, 0.4)',
              padding: '4px 12px',
              borderRadius: '16px',
              fontFamily: 'system-ui, sans-serif',
              fontSize: '28px',
              fontWeight: 'bold',
              whiteSpace: 'nowrap',
              textShadow: '0 2px 8px rgba(0,0,0,0.8), 0 0 12px rgba(136,255,68,0.4)',
              border: '2px solid rgba(255, 255, 255, 0.2)',
              backdropFilter: 'blur(4px)'
            }}>
              {username}'s Forest
            </div>
          </Html>
        </group>
      )}
      
      {/* Campfire glow from inside */}
      <pointLight position={[0, 3, 0]} color="#ffaa55" intensity={2.0} distance={15} />
    </group>
  );
}

export default function Scene({ trees, searchQuery, settings, username, onHover }) {
  const bgColor = '#a8d5e5';

  // Place trees with spacing proportional to their size
  const treePositions = useMemo(() => {
    // Reserve center space for the Hut
    const placed = [{ x: 0, z: 0, isHut: true }];

    return trees.map(tree => {
      // Deterministic per-tree RNG from seed
      let h = tree.seed;
      const r = () => {
        h = Math.imul(h ^ h >>> 16, 2246822507);
        h = Math.imul(h ^ h >>> 13, 3266489909);
        h = (h ^= h >>> 16) >>> 0;
        return (h / 4294967296);
      };

      // Minimum spacing based on message count — reduced to allow natural clumping
      const msgs = tree.messages || 0;
      let minSpacing;
      if      (msgs >= 50) minSpacing = 14;
      else if (msgs >= 31) minSpacing = 10;
      else if (msgs >= 16) minSpacing = 6;
      else if (msgs >= 6)  minSpacing = 4;
      else                 minSpacing = 2.5;

      let bestSpot = { x: 0, z: 0 };
      let bestDist = 0;

      // Try 40 candidate positions and pick the one furthest from all placed trees
      for (let i = 0; i < 40; i++) {
        const angle  = r() * Math.PI * 2;
        const radius = Math.sqrt(r()) * (MAP_SIZE / 2 - 8);
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        let minDist = Infinity;
        for (const p of placed) {
          const d = Math.sqrt((x - p.x) ** 2 + (z - p.z) ** 2);
          const effectiveDist = p.isHut ? d - 8 : d; // Push trees 8 units away from hut
          minDist = Math.min(minDist, effectiveDist);
        }

        if (placed.length === 1 || minDist > bestDist) {
          bestDist = minDist;
          bestSpot = { x, z };
          if (bestDist >= minSpacing) break;
        }
      }
      placed.push(bestSpot);
      
      // Calculate trunk radius for accurate obstacle avoidance
      let widthMult;
      if      (msgs >= 50) widthMult = 1.8;
      else if (msgs >= 31) widthMult = 1.5;
      else if (msgs >= 16) widthMult = 1.26;
      else if (msgs >= 6)  widthMult = 1.05;
      else                 widthMult = 0.62;
      const trunkR = (2.0 * widthMult) * 0.2; // approx trunk radius

      return { ...tree, x: bestSpot.x, z: bestSpot.z, r: trunkR };
    });
  }, [trees]);

  // Compute procedural ground details
  const details = useMemo(() => {
    let h = 42;
    const r = () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); h = (h ^= h >>> 16) >>> 0; return h / 4294967296; };
    
    const items = [];
    for (let i = 0; i < 150; i++) { // Increased count for grass
      const angle = r() * Math.PI * 2;
      const radius = Math.sqrt(r()) * (MAP_SIZE / 2 - 5);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      
      const distToCenter = Math.sqrt(x*x + z*z);
      if (distToCenter < 10) continue;

      const typeR = r();
      const type = typeR > 0.8 ? 'rock' : 'grass';
      
      // Rocks are smaller pebbles, grass uses normal scaling
      const scale = type === 'rock' ? 0.1 + r() * 0.15 : 0.2 + r() * 0.6;

      items.push({
        type, x, z,
        scale,
        rot: r() * Math.PI * 2
      });
    }
    return items;
  }, []);

  // Compute unified obstacles for the roaming person
  const obstacles = useMemo(() => {
    const obs = [];
    obs.push({ x: 0, z: 0, r: 4.5 }); // Hut base radius is 4
    
    treePositions.forEach(t => {
      obs.push({ x: t.x, z: t.z, r: t.r }); // Trees
    });

    return obs;
  }, [treePositions]);

  return (
    <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', zIndex: 1 }}>
      <Canvas
        shadows
        camera={{ position: [0, 45, 60], fov: 38, near: 0.1, far: 600 }}
        gl={{ preserveDrawingBuffer: true }}
      >
        <CanvasEventFix />
        <CameraController />
        <color attach="background" args={[bgColor]} />
        <fog attach="fog" args={[bgColor, 80, 250]} />

        {/* Sky/ground hemisphere light — gives soft natural colour bounce */}
        <hemisphereLight
          skyColor="#b0d8f5"
          groundColor="#4a7a30"
          intensity={0.7}
        />

        {/* Primary sun/moon directional light with hard shadows */}
        <directionalLight
          castShadow
          position={[40, 70, -30]}
          intensity={1.6}
          color="#fff8e8"
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-MAP_SIZE / 2}
          shadow-camera-right={MAP_SIZE / 2}
          shadow-camera-top={MAP_SIZE / 2}
          shadow-camera-bottom={-MAP_SIZE / 2}
          shadow-camera-near={0.1}
          shadow-camera-far={300}
          shadow-bias={-0.001}
        />

        {/* Soft fill light from opposite side */}
        <directionalLight
          position={[-20, 30, 20]}
          intensity={0.35}
          color="#c8dff5"
        />

        <group position={[0, 0, 0]}>
          <React.Suspense fallback={null}>
            <GroundPlane />
            <GroundDetails details={details} />
            <Hut username={username || 'Explorer'} />
            <RoamingPerson obstacles={obstacles} />

            {/* Sort trees by Z so billboards overlap correctly */}
            {treePositions
              .sort((a, b) => b.z - a.z)
              .map(t => {
                const isMatch = searchQuery && t.title.toLowerCase().includes(searchQuery.toLowerCase());
                const dim = searchQuery && !isMatch;

                // Hide non-matching trees entirely if searching
                if (dim) return null;

                return (
                  <Tree
                    key={t.id}
                    data={t}
                    position={[t.x, 0, t.z]}
                    isMatch={isMatch}
                    dimmed={dim}
                    onHover={onHover}
                  />
                );
              })}
          </React.Suspense>
        </group>

        <OrbitControls
          enableDamping
          dampingFactor={0.05}
          minPolarAngle={0}
          maxPolarAngle={Math.PI / 2.05}
          minDistance={2}
          maxDistance={500}
          target={[0, 0, 0]}
          makeDefault
        />
      </Canvas>
    </div>
  );
}
