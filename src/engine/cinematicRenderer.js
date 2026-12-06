import * as THREE from 'three';
import { createRng } from '../utils/rng.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function disposeTree(root) {
  root.traverse(object => {
    object.geometry?.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material?.dispose();
  });
}

function createEnvironment(colors) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, '#111827');
  gradient.addColorStop(0.48, '#263447');
  gradient.addColorStop(1, '#080d16');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  colors.slice(0, 4).forEach((color, index) => {
    const x = canvas.width * (0.18 + index * 0.22);
    const light = ctx.createRadialGradient(x, 96, 0, x, 96, 130);
    light.addColorStop(0, `${color}66`);
    light.addColorStop(1, `${color}00`);
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function gearGeometry(radius, teeth, thickness) {
  const shape = new THREE.Shape();
  const steps = teeth * 4;
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    const radiusScale = i % 4 < 2 ? 1 : 0.84;
    const x = Math.cos(angle) * radius * radiusScale;
    const y = Math.sin(angle) * radius * radiusScale;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.035,
    bevelThickness: 0.035,
  });
}

export class CinematicRenderer {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 9 / 16, 0.1, 100);
    this.camera.position.set(0, 2.1, 12.5);
    this.camera.lookAt(0, -0.15, 0);

    this.scene.add(new THREE.HemisphereLight(0xd7e9ff, 0x17121c, 2.1));
    const key = new THREE.DirectionalLight(0xfff0d7, 4.2);
    key.position.set(-5, 9, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -7;
    key.shadow.camera.right = 7;
    key.shadow.camera.top = 8;
    key.shadow.camera.bottom = -7;
    key.shadow.bias = -0.00015;
    key.shadow.normalBias = 0.025;
    this.scene.add(key);

    this.fillLight = new THREE.PointLight(0x6ab8ff, 32, 24, 2);
    this.fillLight.position.set(5, 3, 5);
    this.scene.add(this.fillLight);
    this.rimLight = new THREE.PointLight(0xc878ff, 38, 22, 2);
    this.rimLight.position.set(-4, 2, -4);
    this.scene.add(this.rimLight);

    this.world = null;
    this.environment = null;
    this.activeSceneId = null;
    this.updaters = [];
    this.clock = 0;
  }

  setSize(width, height) {
    const outputWidth = Math.max(1, Math.round(width));
    const outputHeight = Math.max(1, Math.round(height));
    const scale = Math.min(
      1,
      1920 / outputWidth,
      1920 / outputHeight,
      Math.sqrt(2073600 / (outputWidth * outputHeight))
    );
    const w = Math.max(1, Math.round(outputWidth * scale));
    const h = Math.max(1, Math.round(outputHeight * scale));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = outputWidth / outputHeight;
    this.camera.updateProjectionMatrix();
  }

  setScene({ sceneId, seed, width, height, palette, settings }) {
    if (this.world) {
      this.scene.remove(this.world);
      disposeTree(this.world);
    }
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.activeSceneId = sceneId;
    this.settings = settings;
    this.rng = createRng(seed);
    this.clock = 0;
    this.updaters = [];
    this.colors = palette.colors;
    this.camera.position.set(0, 2.1, 12.5);
    this.camera.lookAt(0, -0.15, 0);
    this.scene.background = new THREE.Color(palette.bg);
    this.scene.fog = new THREE.Fog(palette.bg, 18, 42);
    this.fillLight.color.set(this.colors[1] || '#66d9e8');
    this.rimLight.color.set(this.colors[3] || '#a78bfa');
    if (this.environment) this.environment.dispose();
    this.environment = createEnvironment(this.colors);
    this.scene.environment = this.environment;
    this.setSize(width, height);
    this.addStage();
    this.addAtmosphere();
    this.buildSubject(sceneId, settings);
  }

  material(color, options = {}) {
    return new THREE.MeshPhysicalMaterial({
      color,
      metalness: options.metalness ?? 0.18,
      roughness: options.roughness ?? 0.24,
      clearcoat: options.clearcoat ?? 0.8,
      clearcoatRoughness: 0.18,
      emissive: options.emissive ?? color,
      emissiveIntensity: options.glow ?? 0.035,
      transparent: options.transparent ?? false,
      opacity: options.opacity ?? 1,
      side: options.side ?? THREE.FrontSide,
      depthWrite: options.depthWrite ?? true,
    });
  }

  addMesh(geometry, material, position = [0, 0, 0], parent = this.world) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  addSphere(radius, color, position, options = {}) {
    const material = this.material(color, options);
    return this.addMesh(new THREE.SphereGeometry(radius, 32, 24), material, position);
  }

  addBox(size, color, position, options = {}) {
    const material = this.material(color, options);
    return this.addMesh(new THREE.BoxGeometry(...size), material, position);
  }

  addTorus(radius, tube, color, position, options = {}) {
    const material = this.material(color, options);
    return this.addMesh(new THREE.TorusGeometry(radius, tube, 12, 96), material, position);
  }

  addStage() {
    const stage = new THREE.Group();
    this.world.add(stage);
    const floor = this.addMesh(
      new THREE.PlaneGeometry(200, 200),
      this.material('#101722', { metalness: 0.32, roughness: 0.34 }),
      [0, -2.95, 0],
      stage
    );
    floor.rotation.x = -Math.PI / 2;
    const plinth = this.addMesh(
      new THREE.CylinderGeometry(3.35, 3.55, 0.28, 96),
      this.material('#182333', { metalness: 0.62, roughness: 0.26 }),
      [0, -2.78, 0],
      stage
    );
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    const edge = this.addMesh(
      new THREE.TorusGeometry(3.32, 0.035, 10, 128),
      this.material(this.colors[1], { metalness: 0.6, roughness: 0.2, glow: 0.2 }),
      [0, -2.61, 0],
      stage
    );
    edge.rotation.x = Math.PI / 2;
  }

  addAtmosphere() {
    const count = clamp(Math.round((this.settings.count || 24) * 4), 64, 220);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const base = [];
    const paletteColors = this.colors.map(color => new THREE.Color(color));
    for (let i = 0; i < count; i++) {
      const x = (this.rng() - 0.5) * 11;
      const y = this.rng() * 8 - 3;
      const z = (this.rng() - 0.5) * 10 - 1;
      positions.set([x, y, z], i * 3);
      const color = paletteColors[i % paletteColors.length];
      colors.set([color.r, color.g, color.b], i * 3);
      base.push({ x, y, z, phase: this.rng() * Math.PI * 2 });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const dust = new THREE.Points(geometry, new THREE.PointsMaterial({
      size: 0.035,
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      sizeAttenuation: true,
    }));
    this.world.add(dust);
    this.updaters.push(time => {
      const values = geometry.attributes.position.array;
      for (let i = 0; i < base.length; i++) {
        const point = base[i];
        values[i * 3] = point.x + Math.sin(time * 0.15 + point.phase) * 0.035;
        values[i * 3 + 1] = point.y + Math.sin(time * 0.25 + point.phase) * 0.08;
        values[i * 3 + 2] = point.z;
      }
      geometry.attributes.position.needsUpdate = true;
    });
  }

  addPendulums(count, { xSpacing = 0.52, length = 1.65, y = 1.85, color } = {}) {
    const pendulums = [];
    for (let i = 0; i < count; i++) {
      const pivot = new THREE.Group();
      pivot.position.set((i - (count - 1) / 2) * xSpacing, y, 0);
      this.world.add(pivot);
      const rod = this.addMesh(
        new THREE.CylinderGeometry(0.035, 0.055, length, 14),
        this.material(color || this.colors[i % this.colors.length], { metalness: 0.72, roughness: 0.22 }),
        [0, -length / 2, 0],
        pivot
      );
      rod.castShadow = true;
      this.addMesh(
        new THREE.SphereGeometry(0.22, 32, 24),
        this.material(this.colors[i % this.colors.length], { metalness: 0.35, roughness: 0.18 }),
        [0, -length, 0],
        pivot
      );
      pendulums.push({ pivot, phase: i * 0.21, frequency: 1.05 + i * 0.025 });
    }
    return pendulums;
  }

  addTrackMarbles(count, curve, radius = 0.17) {
    const marbles = [];
    for (let i = 0; i < count; i++) {
      const mesh = this.addSphere(radius, this.colors[i % this.colors.length], [0, 0, 0], { metalness: 0.55, roughness: 0.12 });
      marbles.push({ mesh, offset: i / count, phase: this.rng() * Math.PI * 2 });
    }
    this.updaters.push((time, _dt, settings) => {
      for (const marble of marbles) {
        const progress = (time * 0.065 * (settings.speed || 1) + marble.offset) % 1;
        const point = curve.getPointAt(progress);
        marble.mesh.position.copy(point);
        marble.mesh.position.y += Math.sin(time * 5 + marble.phase) * 0.045;
        marble.mesh.rotation.x += 0.012;
      }
    });
  }

  buildSubject(sceneId, settings) {
    const rng = this.rng;
    const ball = (x, y, z, radius, color, options) => this.addSphere(radius, color, [x, y, z], options);
    const box = (x, y, z, sx, sy, sz, color, options) => this.addBox([sx, sy, sz], color, [x, y, z], options);

    switch (sceneId) {
      case 'bouncingBalls': {
        const pegMaterial = this.material('#bdc9d8', { metalness: 0.82, roughness: 0.16 });
        for (let row = 0; row < 7; row++) {
          for (let col = 0; col <= row; col++) {
            const x = (col - row / 2) * 0.55;
            this.addMesh(new THREE.SphereGeometry(0.075, 16, 12), pegMaterial, [x, 1.65 - row * 0.48, 0.1]);
          }
        }
        const balls = Array.from({ length: clamp(Math.round((settings.count || 24) / 4), 4, 10) }, (_, i) => {
          const mesh = ball((rng() - 0.5) * 1.8, 1, 0.45, 0.24, this.colors[i % this.colors.length], { metalness: 0.5, roughness: 0.12 });
          return { mesh, phase: rng() * Math.PI * 2, lane: (rng() - 0.5) * 1.7 };
        });
        this.updaters.push((time, _dt, cfg) => balls.forEach(({ mesh, phase, lane }, i) => {
          const t = time * (cfg.speed || 1) * (0.8 + (cfg.gravity || 1) * 0.12) + phase;
          mesh.position.y = -1.8 + Math.abs(Math.sin(t * (1.3 + i * 0.025))) * 3.1;
          mesh.position.x = lane + Math.sin(t * 0.62) * 0.28;
          mesh.rotation.x += 0.035;
        }));
        break;
      }
      case 'plinko': {
        box(0, 0, -0.45, 3.9, 5.2, 0.24, '#172434', { metalness: 0.45, roughness: 0.28 });
        for (let row = 0; row < 8; row++) {
          for (let col = 0; col < 7; col++) {
            const x = (col - 3) * 0.48 + (row % 2 ? 0.24 : 0);
            ball(x, 1.82 - row * 0.48, -0.23, 0.075, '#e0e8f4', { metalness: 0.9, roughness: 0.14 });
          }
        }
        for (let i = 0; i < 8; i++) box((i - 3.5) * 0.48, -2.18, -0.2, 0.07, 0.48, 0.18, this.colors[i % this.colors.length]);
        const marbles = Array.from({ length: clamp(Math.round((settings.count || 24) / 5), 3, 8) }, (_, i) => ({
          mesh: ball(0, 2.5, 0.2, 0.16, this.colors[i % this.colors.length], { metalness: 0.62, roughness: 0.12 }),
          phase: rng() * Math.PI * 2,
        }));
        this.updaters.push((time, _dt, cfg) => marbles.forEach(({ mesh, phase }, i) => {
          const fall = (time * (0.17 + i * 0.012) * (cfg.speed || 1) + phase) % 4.3;
          mesh.position.y = 2.35 - fall;
          mesh.position.x = Math.sin(fall * 8 + phase) * Math.min(1.35, fall * 0.35);
          mesh.position.z = 0.18 + Math.sin(fall * 8 + phase) * 0.08;
        }));
        break;
      }
      case 'rotatingRings': {
        const rings = [];
        for (let i = 0; i < 4; i++) {
          const ring = this.addMesh(
            new THREE.TorusGeometry(0.95 + i * 0.48, 0.06, 16, 100, Math.PI * 1.82),
            this.material(this.colors[i % this.colors.length], { metalness: 0.78, roughness: 0.16, glow: 0.12 }),
            [0, 0.1, -i * 0.16]
          );
          rings.push(ring);
        }
        const marble = ball(1.5, 0, 0.35, 0.19, '#f7fbff', { metalness: 0.68, roughness: 0.1 });
        this.updaters.push((time, _dt, cfg) => {
          rings.forEach((ring, i) => { ring.rotation.z = time * (0.18 + i * 0.07) * (cfg.speed || 1) * (i % 2 ? -1 : 1); });
          marble.position.set(Math.cos(time * 0.75) * 1.85, Math.sin(time * 0.75) * 1.3, 0.4);
        });
        break;
      }
      case 'dominoChain': {
        const dominoes = [];
        for (let i = 0; i < 18; i++) {
          const pivot = new THREE.Group();
          const x = (i - 8.5) * 0.34;
          pivot.position.set(x, -2.62, 0);
          this.world.add(pivot);
          const block = this.addMesh(
            new THREE.BoxGeometry(0.22, 0.92, 0.18),
            this.material(this.colors[i % this.colors.length], { metalness: 0.28, roughness: 0.24 }),
            [0, 0.46, 0],
            pivot
          );
          block.castShadow = true;
          dominoes.push({ pivot, index: i });
        }
        this.updaters.push((time, _dt, cfg) => {
          const cycle = (time * (cfg.speed || 1) * 0.42) % 8;
          dominoes.forEach(({ pivot, index }) => {
            const fall = clamp((cycle - index * 0.16) / 0.38, 0, 1);
            pivot.rotation.z = -fall * 1.38;
          });
        });
        break;
      }
      case 'kineticSand': {
        const geometry = new THREE.PlaneGeometry(6.6, 6, 72, 64);
        geometry.rotateX(-Math.PI / 2);
        const base = geometry.attributes.position.array.slice();
        const terrain = this.addMesh(geometry, this.material(this.colors[0], { metalness: 0.04, roughness: 0.93 }), [0, -1.95, 0]);
        terrain.receiveShadow = true;
        this.updaters.push((time, _dt, cfg) => {
          const positions = geometry.attributes.position.array;
          const phase = time * 0.25 * (cfg.speed || 1);
          for (let i = 0; i < positions.length; i += 3) {
            const x = base[i];
            const z = base[i + 2];
            positions[i + 1] = base[i + 1] + Math.sin(x * 1.4 + phase) * 0.13 + Math.cos(z * 1.15 - phase) * 0.09;
          }
          geometry.attributes.position.needsUpdate = true;
          geometry.computeVertexNormals();
        });
        for (let i = 0; i < 7; i++) {
          const ridge = this.addMesh(
            new THREE.TorusGeometry(0.55 + i * 0.24, 0.018, 6, 90),
            new THREE.MeshBasicMaterial({ color: this.colors[(i + 1) % this.colors.length], transparent: true, opacity: 0.34 }),
            [0, -1.68 + i * 0.008, 0]
          );
          ridge.rotation.x = Math.PI / 2;
          ridge.scale.set(1.15, 0.72, 1);
        }
        break;
      }
      case 'gearPendulum': {
        const gears = [];
        for (let i = 0; i < 4; i++) {
          const radius = 0.8 - (i % 2) * 0.15;
          const gear = this.addMesh(
            gearGeometry(radius, 14, 0.2),
            this.material(this.colors[i % this.colors.length], { metalness: 0.86, roughness: 0.2 }),
            [(i - 1.5) * 1.12, 0.62 + (i % 2) * 0.48, 0]
          );
          gear.rotation.x = 0;
          gears.push({ gear, direction: i % 2 ? -1 : 1 });
        }
        const pendulums = this.addPendulums(7, { xSpacing: 0.48, length: 1.55, y: 1.65 });
        this.updaters.push((time, _dt, cfg) => {
          gears.forEach(({ gear, direction }, i) => { gear.rotation.z = time * (cfg.speed || 1) * 0.33 * direction; });
          pendulums.forEach(({ pivot, phase, frequency }, i) => {
            const coherence = Math.min(1, time * 0.018);
            const angle = Math.sin(time * frequency * (cfg.speed || 1) + phase * (1 - coherence)) * 0.45;
            pivot.rotation.z = angle;
          });
        });
        break;
      }
      case 'morphingShapes': {
        const shapes = [];
        for (let i = 0; i < 4; i++) {
          const geometry = new THREE.IcosahedronGeometry(0.88, 4);
          const base = geometry.attributes.position.array.slice();
          const mesh = this.addMesh(
            geometry,
            this.material(this.colors[i % this.colors.length], { metalness: 0.24, roughness: 0.2, glow: 0.08 }),
            [(i - 1.5) * 1.38, Math.sin(i * 1.7) * 0.35, (i % 2) * 0.5]
          );
          shapes.push({ mesh, geometry, base, phase: i * 1.2 });
        }
        this.updaters.push((time, _dt, cfg) => shapes.forEach(({ mesh, geometry, base, phase }, i) => {
          const positions = geometry.attributes.position.array;
          for (let j = 0; j < positions.length; j += 3) {
            const x = base[j], y = base[j + 1], z = base[j + 2];
            const length = Math.max(0.001, Math.sqrt(x * x + y * y + z * z));
            const wave = 1 + 0.13 * Math.sin(time * (cfg.speed || 1) + x * 3 + y * 2 + phase);
            positions[j] = x / length * wave * 0.88;
            positions[j + 1] = y / length * wave * 0.88;
            positions[j + 2] = z / length * wave * 0.88;
          }
          geometry.attributes.position.needsUpdate = true;
          geometry.computeVertexNormals();
          mesh.rotation.y = time * 0.12 + i;
        }));
        break;
      }
      case 'marbleRun': {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-2.5, 1.9, 0),
          new THREE.Vector3(-1.6, 1.25, 0.15),
          new THREE.Vector3(-0.65, 0.6, 0),
          new THREE.Vector3(0.15, -0.15, -0.15),
          new THREE.Vector3(1.25, -0.8, 0),
          new THREE.Vector3(2.35, -1.68, 0.25),
        ]);
        this.addMesh(new THREE.TubeGeometry(curve, 160, 0.075, 12, false), this.material('#8998aa', { metalness: 0.75, roughness: 0.18 }));
        const innerCurve = curve.clone();
        innerCurve.points.forEach(point => { point.z += 0.18; point.y += 0.12; });
        this.addMesh(new THREE.TubeGeometry(innerCurve, 160, 0.045, 10, false), this.material(this.colors[1], { metalness: 0.6, roughness: 0.22, glow: 0.05 }));
        this.addTrackMarbles(8, curve);
        break;
      }
      case 'waterCascade': {
        this.addBox([4.3, 0.48, 1.15], '#30363a', [0, 1.82, -0.12], { metalness: 0.18, roughness: 0.72 });
        this.addBox([5.2, 0.44, 1.25], '#20272c', [0, -1.95, -0.1], { metalness: 0.12, roughness: 0.7 });
        const sheetGeometry = new THREE.PlaneGeometry(3.55, 3.72, 42, 64);
        const sheetBase = sheetGeometry.attributes.position.array.slice();
        const sheet = this.addMesh(sheetGeometry, this.material('#4ecdf2', { metalness: 0.08, roughness: 0.08, clearcoat: 1, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false }), [0, -0.05, 0.22]);
        const poolGeometry = new THREE.PlaneGeometry(7.5, 4.4, 72, 48);
        poolGeometry.rotateX(-Math.PI / 2);
        const poolBase = poolGeometry.attributes.position.array.slice();
        const pool = this.addMesh(poolGeometry, this.material('#087caa', { metalness: 0.42, roughness: 0.1, clearcoat: 1, transparent: true, opacity: 0.92, side: THREE.DoubleSide }), [0, -2.36, 0.25]);
        pool.receiveShadow = true;
        const droplets = Array.from({ length: 42 }, (_, i) => ({
          mesh: ball((rng() - 0.5) * 3.4, rng() * 3 - 1.2, 0.35 + rng() * 0.35, 0.025 + rng() * 0.035, i % 3 ? '#a7efff' : '#f1fdff', { metalness: 0.04, roughness: 0.04, transparent: true, opacity: 0.84 }),
          phase: rng() * Math.PI * 2,
          speed: 1.8 + rng() * 2.2,
        }));
        const ripples = Array.from({ length: 5 }, (_, i) => {
          const ripple = this.addMesh(
            new THREE.TorusGeometry(0.18, 0.018, 8, 64),
            new THREE.MeshBasicMaterial({ color: i % 2 ? '#a9efff' : '#4ecdf2', transparent: true, opacity: 0.5 }),
            [(i - 2) * 0.48, -2.25, 0.5]
          );
          ripple.rotation.x = Math.PI / 2;
          return { ripple, phase: i * 1.2 };
        });
        this.updaters.push((time, dt, cfg) => {
          const flow = time * (cfg.speed || 1);
          const sheetPositions = sheetGeometry.attributes.position.array;
          for (let i = 0; i < sheetPositions.length; i += 3) {
            const x = sheetBase[i];
            const y = sheetBase[i + 1];
            sheetPositions[i + 2] = sheetBase[i + 2] + Math.sin(x * 4.2 + flow * 2.8 + y * 1.4) * 0.035 + Math.sin(y * 6 - flow * 1.8) * 0.018;
          }
          sheetGeometry.attributes.position.needsUpdate = true;
          sheetGeometry.computeVertexNormals();
          const poolPositions = poolGeometry.attributes.position.array;
          for (let i = 0; i < poolPositions.length; i += 3) {
            const x = poolBase[i];
            const z = poolBase[i + 2];
            poolPositions[i + 1] = poolBase[i + 1] + Math.sin(x * 2.6 + flow * 1.5) * 0.045 + Math.cos(z * 3.1 - flow * 1.2) * 0.035;
          }
          poolGeometry.attributes.position.needsUpdate = true;
          poolGeometry.computeVertexNormals();
          droplets.forEach(({ mesh, phase, speed }) => {
            mesh.position.y -= dt * speed * (cfg.speed || 1);
            mesh.position.x += Math.sin(flow * 2 + phase) * dt * 0.18;
            if (mesh.position.y < -2.2) {
              mesh.position.y = 1.65 + rng() * 0.35;
              mesh.position.x = (rng() - 0.5) * 3.3;
            }
          });
          ripples.forEach(({ ripple, phase }) => {
            const pulse = (flow * 0.55 + phase) % 1;
            ripple.scale.setScalar(0.5 + pulse * 2.8);
            ripple.material.opacity = 0.45 * (1 - pulse);
          });
        });
        break;
      }
      case 'viralSoftBody': {
        const hard = ball(-1.05, 1.1, 0.3, 0.72, this.colors[1], { metalness: 0.72, roughness: 0.12 });
        const soft = ball(1.05, 1.1, 0.3, 0.72, this.colors[3], { metalness: 0.12, roughness: 0.24 });
        box(-1.05, -1.95, 0.2, 1.4, 0.12, 1.25, '#273443', { metalness: 0.55, roughness: 0.26 });
        box(1.05, -1.95, 0.2, 1.4, 0.12, 1.25, '#273443', { metalness: 0.55, roughness: 0.26 });
        this.updaters.push((time, _dt, cfg) => {
          const bounce = Math.abs(Math.sin(time * (cfg.speed || 1) * 1.25));
          hard.position.y = -1.12 + bounce * 2.6;
          hard.scale.setScalar(0.72 * (1 - bounce * 0.04));
          soft.position.y = -1.12 + Math.abs(Math.sin(time * (cfg.speed || 1) * 1.17 + 0.4)) * 2.6;
          const squash = 1 + (1 - bounce) * 0.14;
          soft.scale.set(0.72 * squash, 0.72 / squash, 0.72 * squash);
        });
        break;
      }
      case 'viralMultiply': {
        const particles = Array.from({ length: clamp(Math.round(settings.count || 24), 16, 40) }, (_, i) => ({
          mesh: ball(0, 0, 0, 0.14, this.colors[i % this.colors.length], { metalness: 0.36, roughness: 0.16 }),
          angle: rng() * Math.PI * 2,
          phase: rng() * Math.PI * 2,
          radius: 0.3 + rng() * 2.25,
        }));
        this.updaters.push((time, _dt, cfg) => particles.forEach(({ mesh, angle, phase, radius }, i) => {
          const burst = 0.5 + 0.5 * Math.sin(time * (cfg.speed || 1) * 0.68 + phase);
          const orbit = angle + time * (i % 2 ? 0.16 : -0.13);
          mesh.position.set(Math.cos(orbit) * radius * burst, Math.sin(time * 0.8 + phase) * 1.4, Math.sin(orbit) * radius * burst);
          mesh.scale.setScalar(0.4 + burst * 0.8);
        }));
        break;
      }
      case 'viralMetronome': {
        const pendulums = this.addPendulums(11, { xSpacing: 0.38, length: 1.7, y: 1.85 });
        this.updaters.push((time, _dt, cfg) => {
          const sync = Math.min(1, time * 0.035);
          pendulums.forEach(({ pivot, phase, frequency }, i) => {
            const spread = 1 - sync;
            pivot.rotation.z = Math.sin(time * frequency * (cfg.speed || 1) + phase * spread) * (0.58 - i * 0.012);
          });
        });
        break;
      }
      case 'viralMarbleMusic': {
        const bars = [];
        for (let i = 0; i < 8; i++) {
          const bar = box((i - 3.5) * 0.58, -1.55, 0, 0.5, 0.15, 0.7, this.colors[i % this.colors.length], { metalness: 0.78, roughness: 0.2 });
          bar.scale.z = 0.55 + (i % 4) * 0.14;
          bars.push(bar);
        }
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-2.5, 2.2, 0.3), new THREE.Vector3(-1.7, 1.45, 0.3),
          new THREE.Vector3(-0.8, 0.45, 0.3), new THREE.Vector3(0.2, 0.25, 0.3),
          new THREE.Vector3(1.1, -0.25, 0.3), new THREE.Vector3(2.1, -1.1, 0.3),
        ]);
        this.addMesh(new THREE.TubeGeometry(curve, 120, 0.035, 8, false), this.material('#b2c1d1', { metalness: 0.7, roughness: 0.2 }));
        this.addTrackMarbles(8, curve, 0.13);
        this.updaters.push((time, _dt, cfg) => bars.forEach((bar, i) => {
          const hit = Math.max(0, 1 - ((time * (cfg.speed || 1) * 1.6 + i * 0.22) % 2.2) * 2);
          bar.position.y = -1.55 - hit * 0.12;
        }));
        break;
      }
      case 'viralRace': {
        const track = this.addMesh(new THREE.TorusGeometry(2.15, 0.11, 12, 120), this.material('#aeb9c7', { metalness: 0.7, roughness: 0.24 }), [0, -0.25, 0]);
        track.scale.y = 0.62;
        const racers = Array.from({ length: 5 }, (_, i) => ({
          mesh: this.addBox([0.3, 0.3, 0.3], this.colors[i % this.colors.length], [0, 0, 0]),
          offset: i / 5,
          speed: 0.055 + i * 0.0025,
        }));
        this.updaters.push((time, _dt, cfg) => racers.forEach(({ mesh, offset, speed }) => {
          const a = (time * speed * (cfg.speed || 1) + offset) * Math.PI * 2;
          mesh.position.set(Math.cos(a) * 2.15, -0.12 + Math.sin(time * 7 + offset) * 0.12, Math.sin(a) * 1.3);
          mesh.rotation.y = -a;
          mesh.rotation.z = Math.sin(time * 4 + offset) * 0.2;
        }));
        break;
      }
      case 'viralGuessSong': {
        const core = ball(0, 0, 0, 0.85, this.colors[2], { metalness: 0.4, roughness: 0.16, glow: 0.12 });
        const orbs = Array.from({ length: 12 }, (_, i) => ({
          mesh: ball(0, 0, 0, 0.16 + (i % 3) * 0.025, this.colors[i % this.colors.length], { metalness: 0.5, roughness: 0.16 }),
          angle: (i / 12) * Math.PI * 2,
          radius: 1.7 + (i % 3) * 0.38,
        }));
        this.updaters.push((time, _dt, cfg) => {
          core.scale.setScalar(0.85 + Math.sin(time * 1.4) * 0.06);
          orbs.forEach(({ mesh, angle, radius }, i) => {
            const a = angle + time * (cfg.speed || 1) * (i % 2 ? -0.2 : 0.2);
            mesh.position.set(Math.cos(a) * radius, Math.sin(a * 1.6) * 0.8, Math.sin(a) * radius);
          });
        });
        break;
      }
      case 'viralEndlessDrop': {
        const rings = [];
        for (let i = 0; i < 12; i++) {
          const ring = this.addMesh(
            new THREE.TorusGeometry(1.8 - (i % 3) * 0.12, 0.06, 10, 72),
            this.material(this.colors[i % this.colors.length], { metalness: 0.7, roughness: 0.22, glow: 0.12 }),
            [0, 0.8 - i * 0.58, -0.45]
          );
          ring.scale.x = 0.83;
          rings.push({ ring, offset: i });
        }
        const marble = ball(0, 2, 0.4, 0.22, '#f5fbff', { metalness: 0.68, roughness: 0.1 });
        this.updaters.push((time, _dt, cfg) => {
          rings.forEach(({ ring, offset }) => { ring.position.y = 0.8 - ((time * (cfg.speed || 1) * 0.8 + offset * 0.58) % 7); });
          marble.position.y = 2.1 - ((time * (cfg.speed || 1) * 1.6) % 4.5);
          marble.position.x = Math.sin(time * 2.4) * 0.5;
        });
        break;
      }
      case 'viralXylophone': {
        const bars = [];
        for (let i = 0; i < 10; i++) {
          const bar = box((i - 4.5) * 0.44, -1.95, 0, 0.35, 0.12, 0.62, this.colors[i % this.colors.length], { metalness: 0.82, roughness: 0.18 });
          bar.scale.z = 0.6 + (i % 5) * 0.11;
          bars.push(bar);
        }
        const balls = bars.map((_, i) => ({
          mesh: ball((i - 4.5) * 0.44, 1.9, 0.25, 0.13, '#effaff', { metalness: 0.58, roughness: 0.1 }),
          index: i,
        }));
        this.updaters.push((time, _dt, cfg) => balls.forEach(({ mesh, index }) => {
          const phase = (time * (cfg.speed || 1) * 0.8 + index * 0.17) % 3.3;
          mesh.position.y = 1.9 - phase * 1.1;
          if (phase > 2.8) mesh.position.y = 1.9;
          const hit = Math.max(0, 1 - Math.abs(phase - 2.35) * 8);
          bars[index].position.y = -1.95 - hit * 0.08;
        }));
        break;
      }
      case 'orbitSpheres': {
        const orbs = Array.from({ length: clamp(Math.round(settings.count || 24), 12, 32) }, (_, i) => ({
          mesh: ball(0, 0, 0, 0.18 + rng() * 0.12, this.colors[i % this.colors.length], { metalness: 0.68, roughness: 0.12 }),
          angle: rng() * Math.PI * 2,
          radius: 0.8 + rng() * 1.75,
          phase: rng() * Math.PI * 2,
        }));
        this.updaters.push((time, _dt, cfg) => orbs.forEach(({ mesh, angle, radius, phase }, i) => {
          const a = angle + time * (cfg.speed || 1) * (i % 2 ? -0.18 : 0.18);
          mesh.position.set(Math.cos(a) * radius, Math.sin(a * 1.4 + phase) * 1.4, Math.sin(a) * radius);
        }));
        break;
      }
      case 'cubeCascade': {
        const cubes = Array.from({ length: 18 }, (_, i) => ({
          mesh: this.addBox((rng() - 0.5) * 3.2, 0, (rng() - 0.5) * 2, 0.36, 0.36, 0.36, this.colors[i % this.colors.length], { metalness: 0.48, roughness: 0.2 }),
          phase: rng() * Math.PI * 2,
        }));
        this.updaters.push((time, _dt, cfg) => cubes.forEach(({ mesh, phase }, i) => {
          const t = time * (cfg.speed || 1) * 0.8 + phase;
          mesh.position.y = -2.25 + Math.abs(Math.sin(t)) * (2 + (i % 4) * 0.24);
          mesh.rotation.set(t * 0.7, t * 0.9, t * 0.43);
        }));
        break;
      }
      case 'neonTunnel': {
        const rings = [];
        for (let i = 0; i < 20; i++) {
          const ring = this.addMesh(
            new THREE.TorusGeometry(2.15, 0.045 + (i % 3) * 0.012, 10, 96),
            this.material(this.colors[i % this.colors.length], { metalness: 0.72, roughness: 0.18, glow: 0.28 }),
            [0, 0, -i * 1.65]
          );
          rings.push({ ring, offset: i });
        }
        this.camera.position.set(0, 0, 9.5);
        this.camera.lookAt(0, 0, -12);
        this.updaters.push((time, _dt, cfg) => rings.forEach(({ ring, offset }) => {
          ring.position.z = -((time * (cfg.speed || 1) * 2.4 + offset * 1.65) % 33);
          ring.rotation.z = Math.sin(time * 0.4 + offset) * 0.15;
        }));
        break;
      }
      default: {
        const core = ball(0, 0, 0, 1.25, this.colors[0], { metalness: 0.45, roughness: 0.18 });
        const satellites = Array.from({ length: 16 }, (_, i) => ball(
          Math.cos(i * Math.PI / 8) * 2,
          Math.sin(i * Math.PI / 8) * 1.8,
          (rng() - 0.5) * 1.5,
          0.16 + rng() * 0.12,
          this.colors[i % this.colors.length],
          { metalness: 0.55, roughness: 0.15 }
        ));
        this.updaters.push((time, _dt, cfg) => {
          core.rotation.y = time * 0.18 * (cfg.speed || 1);
          satellites.forEach((mesh, i) => { mesh.position.y += Math.sin(time + i) * 0.001; });
        });
      }
    }
  }

  update(dt, time, settings = this.settings) {
    this.clock = time;
    const scale = clamp(Number(settings.size) || 1, 0.7, 1.35);
    this.world.scale.setScalar(scale);
    for (const update of this.updaters) update(time, dt, settings);
    if (this.activeSceneId !== 'neonTunnel') {
      this.camera.position.x = Math.sin(time * 0.12) * 0.12;
      this.camera.position.y = 2.1 + Math.sin(time * 0.09) * 0.08;
      this.camera.lookAt(0, -0.15, 0);
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
    return this.canvas;
  }

  dispose() {
    if (this.world) disposeTree(this.world);
    this.environment?.dispose();
    this.renderer.dispose();
    this.canvas.width = 1;
    this.canvas.height = 1;
    this.activeSceneId = null;
    this.world = null;
  }
}
