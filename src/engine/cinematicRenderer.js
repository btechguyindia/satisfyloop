import * as THREE from 'three';
import * as CANNON from 'cannon-es';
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

function stepWaveField(field, dt) {
  const { current, previous, next, columns, rows, spacing, speed, damping } = field;
  const ratio = (speed * dt / spacing) ** 2;
  const decay = Math.exp(-damping * dt);
  for (let row = 1; row < rows - 1; row++) {
    for (let column = 1; column < columns - 1; column++) {
      const index = row * columns + column;
      const laplacian = current[index - 1] + current[index + 1]
        + current[index - columns] + current[index + columns]
        - 4 * current[index];
      next[index] = (2 * current[index] - previous[index] + ratio * laplacian) * decay;
    }
  }
  for (let column = 0; column < columns; column++) {
    next[column] = 0;
    next[(rows - 1) * columns + column] = 0;
  }
  for (let row = 0; row < rows; row++) {
    next[row * columns] = 0;
    next[row * columns + columns - 1] = 0;
  }
  field.previous = current;
  field.current = next;
  field.next = previous;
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
    this.physics = null;
    this.physicsBodies = [];
    this.impactParticles = [];
    this.cameraShake = 0;
    this.cameraShakeX = 0;
    this.cameraShakeY = 0;
    this.impactFlash = 0;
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
    this.physics = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
    this.physics.solver.iterations = 12;
    this.physics.defaultContactMaterial.friction = 0.32;
    this.physics.defaultContactMaterial.restitution = 0.24;
    this.physicsBodies = [];
    this.cameraShake = 0;
    this.cameraShakeX = 0;
    this.cameraShakeY = 0;
    this.impactFlash = 0;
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
    this.addImpactSystem();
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

  addPhysicsBody(mesh, shape, { mass = 0, linearDamping = 0.02, angularDamping = 0.08 } = {}) {
    const body = new CANNON.Body({
      mass,
      shape,
      position: new CANNON.Vec3(mesh.position.x, mesh.position.y, mesh.position.z),
      quaternion: new CANNON.Quaternion(mesh.quaternion.x, mesh.quaternion.y, mesh.quaternion.z, mesh.quaternion.w),
      linearDamping,
      angularDamping,
      allowSleep: false,
    });
    this.physics.addBody(body);
    this.physicsBodies.push({ body, mesh });
    if (mass > 0) {
      body.addEventListener('collide', () => {
        const impactSpeed = body.velocity.length();
        if (impactSpeed > 1.8) this.emitImpact(body.position, impactSpeed);
      });
    }
    return body;
  }

  addPhysicsSphere(mesh, radius, mass, options = {}) {
    return this.addPhysicsBody(mesh, new CANNON.Sphere(radius), { mass, ...options });
  }

  addPhysicsBox(mesh, size, mass = 0, options = {}) {
    return this.addPhysicsBody(
      mesh,
      new CANNON.Box(new CANNON.Vec3(size[0] / 2, size[1] / 2, size[2] / 2)),
      { mass, ...options }
    );
  }

  addPhysicsFloor(y = -2.72, width = 8, depth = 2) {
    const floor = this.addBox([width, 0.16, depth], '#101722', [0, y, 0], { roughness: 0.62 });
    this.addPhysicsBox(floor, [width, 0.16, depth]);
  }

  addImpactSystem() {
    const capacity = 360;
    const positions = new Float32Array(capacity * 3);
    const colors = new Float32Array(capacity * 3);
    this.impactColors = this.colors.map(color => new THREE.Color(color));
    this.impactParticles = Array.from({ length: capacity }, () => ({
      position: new THREE.Vector3(0, -100, 0),
      velocity: new THREE.Vector3(),
      life: 0,
      maxLife: 1,
      colorIndex: 0,
    }));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.impactPoints = new THREE.Points(geometry, new THREE.PointsMaterial({
      size: 0.075,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    }));
    this.impactPoints.frustumCulled = false;
    this.impactPoints.visible = false;
    this.world.add(this.impactPoints);
    this.nextImpactParticle = 0;
  }

  addMotionTrail(color, pointCount = 20) {
    const points = Array.from({ length: pointCount }, () => new THREE.Vector3());
    const positions = new Float32Array(pointCount * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setDrawRange(0, 0);
    const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    line.frustumCulled = false;
    this.world.add(line);
    let head = 0;
    let count = 0;
    const lastPosition = new THREE.Vector3();
    let hasLastPosition = false;
    return position => {
      if (hasLastPosition && lastPosition.distanceToSquared(position) > 2.25) {
        head = 0;
        count = 0;
        geometry.setDrawRange(0, 0);
      }
      points[head].copy(position);
      lastPosition.copy(position);
      hasLastPosition = true;
      head = (head + 1) % pointCount;
      count = Math.min(pointCount, count + 1);
      const start = (head - count + pointCount) % pointCount;
      for (let i = 0; i < count; i++) {
        const point = points[(start + i) % pointCount];
        positions[i * 3] = point.x;
        positions[i * 3 + 1] = point.y;
        positions[i * 3 + 2] = point.z;
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.setDrawRange(0, count);
    };
  }

  emitImpact(position, force) {
    if (!this.impactParticles.length) return;
    const count = Math.round(clamp(7 + force * 1.8, 8, 24));
    for (let i = 0; i < count; i++) {
      const particle = this.impactParticles[this.nextImpactParticle];
      this.nextImpactParticle = (this.nextImpactParticle + 1) % this.impactParticles.length;
      const angle = this.rng() * Math.PI * 2;
      const elevation = 0.18 + this.rng() * 0.82;
      const speed = 0.6 + this.rng() * Math.min(4, force * 0.42);
      particle.position.set(position.x, position.y, position.z);
      particle.velocity.set(Math.cos(angle) * speed, elevation * speed, Math.sin(angle) * speed);
      particle.life = 0.24 + this.rng() * 0.46;
      particle.maxLife = particle.life;
      particle.colorIndex = Math.floor(this.rng() * this.colors.length);
    }
    this.impactPoints.visible = true;
    this.cameraShake = Math.min(0.18, this.cameraShake + force * 0.008);
    this.cameraShakeX = (this.rng() - 0.5) * 1.2;
    this.cameraShakeY = (this.rng() - 0.5) * 0.8;
    this.impactFlash = Math.min(1, this.impactFlash + force * 0.09);
  }

  updateImpactSystem(dt) {
    if (!this.impactPoints?.visible) return;
    const positions = this.impactPoints.geometry.attributes.position.array;
    const colors = this.impactPoints.geometry.attributes.color.array;
    this.impactParticles.forEach((particle, i) => {
      if (particle.life > 0) {
        particle.life -= dt;
        particle.velocity.y -= 9.82 * dt;
        particle.velocity.multiplyScalar(Math.exp(-0.45 * dt));
        particle.position.addScaledVector(particle.velocity, dt);
        if (particle.life <= 0) particle.position.y = -100;
      }
      positions[i * 3] = particle.position.x;
      positions[i * 3 + 1] = particle.position.y;
      positions[i * 3 + 2] = particle.position.z;
      const fade = Math.max(0, particle.life / particle.maxLife);
      const color = this.impactColors[particle.colorIndex] || this.impactColors[0];
      colors[i * 3] = color.r * fade;
      colors[i * 3 + 1] = color.g * fade;
      colors[i * 3 + 2] = color.b * fade;
    });
    this.impactPoints.geometry.attributes.position.needsUpdate = true;
    this.impactPoints.geometry.attributes.color.needsUpdate = true;
    if (!this.impactParticles.some(particle => particle.life > 0)) this.impactPoints.visible = false;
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
      const angle = (i % 2 ? -1 : 1) * (0.18 + this.rng() * 0.2);
      const pivot = new THREE.Group();
      pivot.position.set((i - (count - 1) / 2) * xSpacing, y, 0);
      pivot.rotation.z = angle;
      this.world.add(pivot);
      const rod = this.addMesh(
        new THREE.CylinderGeometry(0.035, 0.055, length, 14),
        this.material(color || this.colors[i % this.colors.length], { metalness: 0.72, roughness: 0.22 }),
        [0, -length / 2, 0],
        pivot
      );
      rod.castShadow = true;
      this.addMesh(
        new THREE.SphereGeometry(0.18, 32, 24),
        this.material(this.colors[i % this.colors.length], { metalness: 0.35, roughness: 0.18 }),
        [0, -length, 0],
        pivot
      );
      pendulums.push({ pivot, length, angle, velocity: 0.05 + this.rng() * 0.05, touching: false });
    }
    return pendulums;
  }

  updatePendulums(pendulums, dt) {
    const gravity = Math.abs(this.physics?.gravity.y || 9.82);
    for (const pendulum of pendulums) {
      const acceleration = -(gravity / pendulum.length) * Math.sin(pendulum.angle) - 0.025 * pendulum.velocity;
      pendulum.velocity += acceleration * dt;
      pendulum.angle += pendulum.velocity * dt;
      pendulum.pivot.rotation.z = pendulum.angle;
    }
    for (let i = 0; i < pendulums.length - 1; i++) {
      const left = pendulums[i];
      const right = pendulums[i + 1];
      const leftX = left.pivot.position.x + Math.sin(left.angle) * left.length;
      const leftY = left.pivot.position.y - Math.cos(left.angle) * left.length;
      const rightX = right.pivot.position.x + Math.sin(right.angle) * right.length;
      const rightY = right.pivot.position.y - Math.cos(right.angle) * right.length;
      const distance = Math.hypot(rightX - leftX, rightY - leftY);
      if (distance < 0.37 && !left.touching) {
        const incoming = left.velocity;
        left.velocity = right.velocity * 0.88;
        right.velocity = incoming * 0.88;
        left.touching = true;
      } else if (distance > 0.44) {
        left.touching = false;
      }
    }
  }

  updateOrbitals(orbits, dt, settings, gravitationalParameter = 4) {
    const step = dt * clamp(Number(settings.speed) || 1, 0.5, 1.8);
    for (const orbit of orbits) {
      let radius = Math.hypot(orbit.x, orbit.y, orbit.z);
      if (radius < 0.45 || radius > 3.8) {
        radius = 0.8 + this.rng() * 2.2;
        const angle = this.rng() * Math.PI * 2;
        orbit.x = Math.cos(angle) * radius;
        orbit.y = (this.rng() - 0.5) * 0.45;
        orbit.z = Math.sin(angle) * radius;
        const speed = Math.sqrt(gravitationalParameter / radius);
        orbit.vx = -Math.sin(angle) * speed;
        orbit.vy = 0;
        orbit.vz = Math.cos(angle) * speed;
      }
      const inverseCube = 1 / (radius * radius * radius);
      orbit.vx -= gravitationalParameter * orbit.x * inverseCube * step;
      orbit.vy -= gravitationalParameter * orbit.y * inverseCube * step;
      orbit.vz -= gravitationalParameter * orbit.z * inverseCube * step;
      orbit.x += orbit.vx * step;
      orbit.y += orbit.vy * step;
      orbit.z += orbit.vz * step;
      orbit.mesh.position.set(orbit.x, orbit.y, orbit.z);
      orbit.mesh.rotation.x += orbit.vz * step;
      orbit.mesh.rotation.z -= orbit.vx * step;
    }
  }

  addTrackMarbles(count, curve, radius = 0.17) {
    const marbles = [];
    for (let i = 0; i < count; i++) {
      const mesh = this.addSphere(radius, this.colors[i % this.colors.length], [0, 0, 0], { metalness: 0.55, roughness: 0.12 });
      marbles.push({
        mesh,
        progress: i / count,
        velocity: 0.7 + this.rng() * 0.3,
        trail: this.addMotionTrail(this.colors[i % this.colors.length], 16),
      });
    }
    this.updaters.push((_time, dt, settings) => {
      for (const marble of marbles) {
        const progress = clamp(marble.progress, 0, 0.999);
        const tangent = curve.getTangentAt(progress);
        const acceleration = -Math.abs(this.physics?.gravity.y || 9.82) * tangent.y - 0.08 * marble.velocity;
        marble.velocity = Math.max(0.35, marble.velocity + acceleration * dt * (settings.speed || 1));
        marble.progress += marble.velocity * dt * (settings.speed || 1) / curve.getLength();
        if (marble.progress >= 1) {
          marble.progress = 0;
          marble.velocity = 0.7 + this.rng() * 0.3;
        }
        marble.mesh.position.copy(curve.getPointAt(marble.progress));
        marble.mesh.rotation.z += marble.velocity * dt / radius;
        marble.trail(marble.mesh.position);
      }
    });
    return marbles;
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
            const peg = this.addMesh(new THREE.SphereGeometry(0.075, 16, 12), pegMaterial, [x, 1.65 - row * 0.48, 0.1]);
            this.addPhysicsSphere(peg, 0.075, 0);
          }
        }
        this.addPhysicsFloor();
        for (const x of [-2.2, 2.2]) {
          const wall = this.addBox([0.16, 5.4, 1], '#253142', [x, 0, 0.15]);
          this.addPhysicsBox(wall, [0.16, 5.4, 1]);
        }
        const balls = Array.from({ length: clamp(Math.round((settings.count || 24) / 4), 4, 10) }, (_, i) => {
          const mesh = ball((rng() - 0.5) * 1.4, 2.2 + i * 0.12, 0.35, 0.24, this.colors[i % this.colors.length], { metalness: 0.5, roughness: 0.12 });
          const body = this.addPhysicsSphere(mesh, 0.24, 0.8, { linearDamping: 0.015, angularDamping: 0.025 });
          body.velocity.set((rng() - 0.5) * 0.55, -0.35, 0);
          body.angularVelocity.z = (rng() - 0.5) * 1.4;
          return { body, settledTime: 0 };
        });
        this.updaters.push((_time, dt, cfg) => balls.forEach(({ body }, index) => {
          if (body.position.y < -2.1 && body.velocity.length() < 0.35) {
            balls[index].settledTime += dt;
            if (balls[index].settledTime > 0.8) {
              body.position.set((rng() - 0.5) * 1.4, 2.2 + rng() * 0.6, 0.35);
              body.velocity.set((rng() - 0.5) * 0.55 * (cfg.speed || 1), -0.35, 0);
              body.angularVelocity.set(0, 0, (rng() - 0.5) * 1.4);
              balls[index].settledTime = 0;
              body.wakeUp();
            }
          } else {
            balls[index].settledTime = 0;
          }
        }));
        break;
      }
      case 'plinko': {
        box(0, 0, -0.45, 3.9, 5.2, 0.24, '#172434', { metalness: 0.45, roughness: 0.28 });
        for (let row = 0; row < 8; row++) {
          for (let col = 0; col < 7; col++) {
            const x = (col - 3) * 0.48 + (row % 2 ? 0.24 : 0);
            const peg = ball(x, 1.82 - row * 0.48, 0.04, 0.075, '#e0e8f4', { metalness: 0.9, roughness: 0.14 });
            this.addPhysicsSphere(peg, 0.075, 0);
          }
        }
        const floor = this.addBox([4.1, 0.14, 0.8], '#20272c', [0, -2.38, -0.1]);
        this.addPhysicsBox(floor, [4.1, 0.14, 0.8]);
        for (const x of [-2, 2]) {
          const wall = this.addBox([0.14, 5.2, 0.8], '#172434', [x, 0, -0.1]);
          this.addPhysicsBox(wall, [0.14, 5.2, 0.8]);
        }
        for (let i = 0; i < 8; i++) {
          const divider = box((i - 3.5) * 0.48, -2.18, 0.08, 0.07, 0.48, 0.18, this.colors[i % this.colors.length]);
          this.addPhysicsBox(divider, [0.07, 0.48, 0.18]);
        }
        const marbles = Array.from({ length: clamp(Math.round((settings.count || 24) / 5), 3, 8) }, (_, i) => {
          const mesh = ball((rng() - 0.5) * 0.8, 2.35 + i * 0.38, 0.2, 0.16, this.colors[i % this.colors.length], { metalness: 0.62, roughness: 0.12 });
          const body = this.addPhysicsSphere(mesh, 0.16, 0.38, { linearDamping: 0.01, angularDamping: 0.02 });
          body.velocity.set((rng() - 0.5) * 0.28, 0, 0);
          return { mesh, body };
        });
        this.updaters.push((_time, _dt, cfg) => marbles.forEach(({ mesh, body }) => {
          if (body.position.y < -2.05) {
            body.position.set((rng() - 0.5) * 0.8, 2.35, 0.2);
            body.velocity.set((rng() - 0.5) * 0.28 * (cfg.speed || 1), 0, 0);
            body.angularVelocity.set(0, 0, 0);
            body.wakeUp();
            mesh.position.copy(body.position);
          }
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
          rings.push({ ring, direction: i % 2 ? -1 : 1, angularVelocity: 0 });
        }
        const marble = ball(1.5, 0, 0.35, 0.19, '#f7fbff', { metalness: 0.68, roughness: 0.1 });
        const marbleOrbit = {
          mesh: marble, x: 1.85, y: 0, z: 0.4, vx: 0, vy: 0.85, vz: 0,
          trail: this.addMotionTrail('#f8fdff', 24),
        };
        this.updaters.push((_time, dt, cfg) => {
          rings.forEach(state => {
            const target = 0.25 * (cfg.speed || 1) * state.direction;
            state.angularVelocity += (target - state.angularVelocity) * Math.min(1, dt * 1.4);
            state.ring.rotation.z += state.angularVelocity * dt;
          });
          this.updateOrbitals([marbleOrbit], dt, cfg, 1.8);
          marbleOrbit.trail(marble.position);
        });
        break;
      }
      case 'dominoChain': {
        this.addPhysicsFloor(-2.72, 8, 1.5);
        const dominoes = [];
        for (let i = 0; i < 18; i++) {
          const x = (i - 8.5) * 0.34;
          const block = this.addMesh(
            new THREE.BoxGeometry(0.22, 0.92, 0.18),
            this.material(this.colors[i % this.colors.length], { metalness: 0.28, roughness: 0.24 }),
            [x, -2.16, 0]
          );
          const body = this.addPhysicsBox(block, [0.22, 0.92, 0.18], 0.24, { angularDamping: 0.08 });
          body.angularFactor.set(0, 0, 1);
          if (i === 0) body.angularVelocity.z = -2.1 * (settings.speed || 1);
          dominoes.push(body);
        }
        let nextReset = 10 / (settings.speed || 1);
        this.updaters.push((time, _dt, cfg) => {
          if (time >= nextReset) {
            dominoes.forEach((body, index) => {
              body.position.set((index - 8.5) * 0.34, -2.16, 0);
              body.velocity.set(0, 0, 0);
              body.quaternion.set(0, 0, 0, 1);
              body.angularVelocity.set(0, 0, 0);
              body.wakeUp();
            });
            nextReset = time + 10 / (cfg.speed || 1);
            dominoes[0].angularVelocity.z = -2.1 * (cfg.speed || 1);
          }
        });
        break;
      }
      case 'kineticSand': {
        const geometry = new THREE.PlaneGeometry(6.6, 6, 72, 64);
        geometry.rotateX(-Math.PI / 2);
        const base = geometry.attributes.position.array.slice();
        const waveField = {
          columns: 73,
          rows: 65,
          spacing: 0.091,
          speed: 1.15,
          damping: 2.8,
          current: new Float32Array(73 * 65),
          previous: new Float32Array(73 * 65),
          next: new Float32Array(73 * 65),
        };
        const terrain = this.addMesh(geometry, this.material(this.colors[0], { metalness: 0.04, roughness: 0.93 }), [0, -1.95, 0]);
        terrain.receiveShadow = true;
        let nextGrainImpact = 0;
        this.updaters.push((time, dt, cfg) => {
          if (time >= nextGrainImpact) {
            const column = 2 + Math.floor(rng() * (waveField.columns - 4));
            const row = 2 + Math.floor(rng() * (waveField.rows - 4));
            const index = row * waveField.columns + column;
            const impact = 0.045 + rng() * 0.035;
            waveField.current[index] += impact;
            waveField.previous[index] -= impact;
            nextGrainImpact = time + (0.32 + rng() * 0.55) / (cfg.speed || 1);
          }
          stepWaveField(waveField, dt);
          const positions = geometry.attributes.position.array;
          for (let i = 0; i < positions.length; i += 3) {
            positions[i + 1] = base[i + 1] + waveField.current[i / 3];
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
          gears.push({ gear, direction: i % 2 ? -1 : 1, angularVelocity: 0 });
        }
        const pendulums = this.addPendulums(7, { xSpacing: 0.48, length: 1.55, y: 1.65 });
        this.updaters.push((_time, dt, cfg) => {
          gears.forEach(state => {
            const target = 0.33 * (cfg.speed || 1) * state.direction;
            state.angularVelocity += (target - state.angularVelocity) * Math.min(1, dt * 2);
            state.gear.rotation.z += state.angularVelocity * dt;
          });
          this.updatePendulums(pendulums, dt);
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
          shapes.push({
            mesh,
            geometry,
            base,
            offsets: new Float32Array(base.length / 3),
            velocities: new Float32Array(base.length / 3),
            direction: new THREE.Vector3(1, 0, 0),
            nextPulse: 0.7 + rng() * 1.5,
            angularVelocity: (rng() - 0.5) * 0.3,
          });
        }
        this.updaters.push((time, dt, cfg) => shapes.forEach(shape => {
          const { mesh, geometry, base, offsets, velocities } = shape;
          if (time >= shape.nextPulse) {
            shape.direction.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
            for (let vertex = 0; vertex < offsets.length; vertex++) {
              const x = base[vertex * 3];
              const y = base[vertex * 3 + 1];
              const z = base[vertex * 3 + 2];
              const length = Math.max(0.001, Math.hypot(x, y, z));
              const alignment = (x * shape.direction.x + y * shape.direction.y + z * shape.direction.z) / length;
              if (alignment > 0.28) velocities[vertex] += Math.exp(-((1 - alignment) ** 2) * 7) * (0.5 + rng() * 0.45);
            }
            this.emitImpact(mesh.position, 2.6);
            shape.nextPulse = time + 1.8 + rng() * 2.2;
          }
          const positions = geometry.attributes.position.array;
          for (let j = 0; j < positions.length; j += 3) {
            const vertex = j / 3;
            const x = base[j], y = base[j + 1], z = base[j + 2];
            const length = Math.max(0.001, Math.sqrt(x * x + y * y + z * z));
            const acceleration = -28 * offsets[vertex] - 6 * velocities[vertex];
            velocities[vertex] += acceleration * dt;
            offsets[vertex] += velocities[vertex] * dt;
            const radius = 0.88 * (1 + offsets[vertex]);
            positions[j] = x / length * radius;
            positions[j + 1] = y / length * radius;
            positions[j + 2] = z / length * radius;
          }
          geometry.attributes.position.needsUpdate = true;
          geometry.computeVertexNormals();
          mesh.rotation.y += shape.angularVelocity * dt * (cfg.speed || 1);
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
        for (let i = 0; i < 14; i++) {
          const geometry = new THREE.IcosahedronGeometry(1, 1);
          const points = geometry.attributes.position;
          for (let vertex = 0; vertex < points.count; vertex++) {
            const variation = 0.82 + rng() * 0.34;
            points.setXYZ(vertex, points.getX(vertex) * variation, points.getY(vertex) * variation, points.getZ(vertex) * variation);
          }
          geometry.computeVertexNormals();
          const side = i % 2 ? 1 : -1;
          const row = Math.floor(i / 2);
          const rock = this.addMesh(
            geometry,
            this.material(row % 3 ? '#303d42' : '#465054', { metalness: 0.04, roughness: 0.92, clearcoat: 0.08 }),
            [side * (2.05 + rng() * 0.35), 1.48 - row * 0.5, -0.12 + rng() * 0.4]
          );
          rock.scale.set(0.34 + rng() * 0.28, 0.25 + rng() * 0.42, 0.35 + rng() * 0.32);
          rock.rotation.set(rng() * 0.6, rng() * Math.PI, rng() * 0.5);
        }
        const poolGeometry = new THREE.PlaneGeometry(7.5, 4.4, 72, 48);
        poolGeometry.rotateX(-Math.PI / 2);
        const poolBase = poolGeometry.attributes.position.array.slice();
        const waveField = {
          columns: 73,
          rows: 49,
          spacing: 0.095,
          speed: 1.65,
          damping: 1.8,
          current: new Float32Array(73 * 49),
          previous: new Float32Array(73 * 49),
          next: new Float32Array(73 * 49),
        };
        const pool = this.addMesh(poolGeometry, this.material('#087caa', { metalness: 0.42, roughness: 0.1, clearcoat: 1, transparent: true, opacity: 0.92, side: THREE.DoubleSide }), [0, -2.36, 0.25]);
        pool.receiveShadow = true;
        const droplets = Array.from({ length: 42 }, (_, i) => ({
          mesh: ball((rng() - 0.5) * 3.4, 2.3 + rng() * 1.2, 0.35 + rng() * 0.35, 0.025 + rng() * 0.035, i % 3 ? '#a7efff' : '#f1fdff', { metalness: 0.04, roughness: 0.04, transparent: true, opacity: 0.84 }),
          velocityX: (rng() - 0.5) * 0.7,
          velocityY: -0.5 - rng() * 1.1,
          velocityZ: (rng() - 0.5) * 0.3,
        }));
        const splashes = Array.from({ length: 72 }, () => {
          const mesh = ball(0, -2.2, 0.4, 0.018 + rng() * 0.025, '#c5f8ff', { metalness: 0.04, roughness: 0.04, transparent: true, opacity: 0.82 });
          mesh.visible = false;
          return { mesh, velocityX: 0, velocityY: 0, velocityZ: 0, life: 0 };
        });
        let nextSplash = 0;
        const ripples = Array.from({ length: 8 }, (_, i) => {
          const ripple = this.addMesh(
            new THREE.TorusGeometry(0.18, 0.018, 8, 64),
            new THREE.MeshBasicMaterial({ color: i % 2 ? '#a9efff' : '#4ecdf2', transparent: true, opacity: 0.5 }),
            [0, -2.25, 0.5]
          );
          ripple.rotation.x = Math.PI / 2;
          return { ripple, age: 1.2 };
        });
        let nextRipple = 0;
        this.updaters.push((time, dt, cfg) => {
          const flow = time * (cfg.speed || 1);
          const sheetPositions = sheetGeometry.attributes.position.array;
          for (let i = 0; i < sheetPositions.length; i += 3) {
            const x = sheetBase[i];
            const y = sheetBase[i + 1];
            const edge = Math.pow(Math.abs(x) / 1.775, 3);
            const current = Math.sin(x * 4.2 + flow * 2.8 + y * 1.4) * 0.11
              + Math.sin(y * 6 - flow * 1.8 + x * 2.1) * 0.055;
            sheetPositions[i] = x + Math.sin(flow * 1.7 + y * 3.2 + x * 2.8) * edge * 0.13;
            sheetPositions[i + 1] = y + Math.sin(x * 2.7 + flow * 1.9 - y * 2.1) * 0.035;
            sheetPositions[i + 2] = sheetBase[i + 2] + current * (0.75 + edge * 0.5);
          }
          sheetGeometry.attributes.position.needsUpdate = true;
          sheetGeometry.computeVertexNormals();
          droplets.forEach(droplet => {
            const { mesh } = droplet;
            droplet.velocityY -= 9.82 * (cfg.gravity || 1) * dt;
            mesh.position.x += droplet.velocityX * dt;
            mesh.position.y += droplet.velocityY * dt;
            mesh.position.z += droplet.velocityZ * dt;
            if (mesh.position.y < -2.12) {
              const column = clamp(Math.round(((mesh.position.x + 3.75) / 7.5) * 72), 1, 71);
              const row = clamp(Math.round(((mesh.position.z + 2.2) / 4.4) * 48), 1, 47);
              const index = row * waveField.columns + column;
              const impact = Math.min(0.22, 0.06 + Math.abs(droplet.velocityY) * 0.008);
              waveField.current[index] += impact;
              waveField.previous[index] -= impact;
              for (let particleIndex = 0; particleIndex < 3; particleIndex++) {
                const splash = splashes[nextSplash];
                nextSplash = (nextSplash + 1) % splashes.length;
                splash.mesh.position.set(mesh.position.x, -2.05, mesh.position.z + 0.25);
                splash.velocityX = (rng() - 0.5) * 2.4;
                splash.velocityY = 1.2 + rng() * Math.min(2.5, Math.abs(droplet.velocityY) * 0.28);
                splash.velocityZ = (rng() - 0.5) * 1.4;
                splash.life = 0.42 + rng() * 0.42;
                splash.mesh.visible = true;
              }
              const ripple = ripples[nextRipple];
              ripple.age = 0;
              ripple.ripple.position.set(mesh.position.x, -2.25, mesh.position.z + 0.25);
              nextRipple = (nextRipple + 1) % ripples.length;
              mesh.position.y = 2.3 + rng() * 1.2;
              mesh.position.x = (rng() - 0.5) * 3.4;
              mesh.position.z = 0.35 + rng() * 0.35;
              droplet.velocityX = (rng() - 0.5) * 0.7;
              droplet.velocityY = -0.5 - rng() * 1.1;
              droplet.velocityZ = (rng() - 0.5) * 0.3;
            }
          });
          splashes.forEach(splash => {
            if (!splash.mesh.visible) return;
            splash.life -= dt;
            splash.velocityY -= 9.82 * dt;
            splash.mesh.position.x += splash.velocityX * dt;
            splash.mesh.position.y += splash.velocityY * dt;
            splash.mesh.position.z += splash.velocityZ * dt;
            if (splash.life <= 0 || splash.mesh.position.y < -2.25) splash.mesh.visible = false;
          });
          stepWaveField(waveField, dt);
          const poolPositions = poolGeometry.attributes.position.array;
          for (let i = 0; i < poolBase.length; i += 3) {
            const vertex = i / 3;
            poolPositions[i + 1] = poolBase[i + 1] + waveField.current[vertex];
          }
          poolGeometry.attributes.position.needsUpdate = true;
          poolGeometry.computeVertexNormals();
          ripples.forEach(({ ripple, age: currentAge }, i) => {
            const age = currentAge + dt;
            ripples[i].age = age;
            ripple.scale.setScalar(0.45 + age * 2.3);
            ripple.material.opacity = Math.max(0, 0.48 * (1 - age / 1.1));
          });
        });
        break;
      }
      case 'viralSoftBody': {
        const hard = ball(-1.05, 1.1, 0.3, 0.72, this.colors[1], { metalness: 0.72, roughness: 0.12 });
        const soft = ball(1.05, 1.1, 0.3, 0.72, this.colors[3], { metalness: 0.12, roughness: 0.24 });
        const hardPlatform = box(-1.05, -1.95, 0.2, 1.4, 0.12, 1.25, '#273443', { metalness: 0.55, roughness: 0.26 });
        const softPlatform = box(1.05, -1.95, 0.2, 1.4, 0.12, 1.25, '#273443', { metalness: 0.55, roughness: 0.26 });
        this.addPhysicsBox(hardPlatform, [1.4, 0.12, 1.25]);
        this.addPhysicsBox(softPlatform, [1.4, 0.12, 1.25]);
        const hardBody = this.addPhysicsSphere(hard, 0.72, 1.8, { linearDamping: 0.025, angularDamping: 0.04 });
        const softBody = this.addPhysicsSphere(soft, 0.72, 1.2, { linearDamping: 0.04, angularDamping: 0.08 });
        hardBody.velocity.x = -0.25;
        softBody.velocity.x = 0.25;
        let softSquash = 0;
        let lastBounceTime = 0;
        softBody.addEventListener('collide', () => { softSquash = 0.2; });
        this.updaters.push((time, dt) => {
          softSquash *= Math.exp(-7 * dt);
          const squash = 1 + softSquash;
          soft.scale.set(0.72 * squash, 0.72 / (squash * squash), 0.72 * squash);
          if (time - lastBounceTime > 3.5
            && hardBody.position.y < -0.9
            && softBody.position.y < -0.9
            && hardBody.velocity.length() < 0.2
            && softBody.velocity.length() < 0.2) {
            hardBody.velocity.y = 3.4;
            softBody.velocity.y = 3.7;
            hardBody.wakeUp();
            softBody.wakeUp();
            lastBounceTime = time;
          }
        });
        break;
      }
      case 'viralMultiply': {
        ball(0, 0, 0, 0.42, this.colors[2], { metalness: 0.68, roughness: 0.14, glow: 0.12 });
        const orbits = Array.from({ length: clamp(Math.round(settings.count || 24), 16, 40) }, (_, i) => {
          const angle = rng() * Math.PI * 2;
          const radius = 0.65 + rng() * 1.9;
          const speed = Math.sqrt(4.5 / radius);
          const mesh = ball(Math.cos(angle) * radius, (rng() - 0.5) * 0.3, Math.sin(angle) * radius, 0.14, this.colors[i % this.colors.length], { metalness: 0.36, roughness: 0.16 });
          return {
            mesh,
            x: mesh.position.x,
            y: mesh.position.y,
            z: mesh.position.z,
            vx: -Math.sin(angle) * speed,
            vy: 0,
            vz: Math.cos(angle) * speed,
            trail: this.addMotionTrail(this.colors[i % this.colors.length], 14),
          };
        });
        this.updaters.push((_time, dt, cfg) => {
          this.updateOrbitals(orbits, dt, cfg, 4.5);
          orbits.forEach(orbit => orbit.trail(orbit.mesh.position));
        });
        break;
      }
      case 'viralMetronome': {
        const pendulums = this.addPendulums(11, { xSpacing: 0.38, length: 1.7, y: 1.85 });
        this.updaters.push((_time, dt) => this.updatePendulums(pendulums, dt));
        break;
      }
      case 'viralMarbleMusic': {
        const bars = [];
        for (let i = 0; i < 8; i++) {
          const bar = box((i - 3.5) * 0.58, -1.55, 0, 0.5, 0.15, 0.7, this.colors[i % this.colors.length], { metalness: 0.78, roughness: 0.2 });
          bar.scale.z = 0.55 + (i % 4) * 0.14;
          bars.push({ mesh: bar, displacement: 0, velocity: 0, cooldown: 0 });
        }
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-2.5, 2.2, 0.3), new THREE.Vector3(-1.7, 1.45, 0.3),
          new THREE.Vector3(-0.8, 0.45, 0.3), new THREE.Vector3(0.2, 0.25, 0.3),
          new THREE.Vector3(1.1, -0.25, 0.3), new THREE.Vector3(2.1, -1.1, 0.3),
        ]);
        this.addMesh(new THREE.TubeGeometry(curve, 120, 0.035, 8, false), this.material('#b2c1d1', { metalness: 0.7, roughness: 0.2 }));
        const marbles = this.addTrackMarbles(8, curve, 0.13);
        this.updaters.push((_time, dt) => bars.forEach(state => {
          const { mesh } = state;
          state.cooldown = Math.max(0, state.cooldown - dt);
          const nearby = marbles.some(marble =>
            Math.abs(marble.mesh.position.x - mesh.position.x) < 0.28
            && Math.abs(marble.mesh.position.y - mesh.position.y) < 0.55
          );
          if (nearby && !state.cooldown) {
            state.velocity -= 1.8;
            state.cooldown = 0.38;
            this.emitImpact(mesh.position, 2.2);
          }
          state.velocity += (-34 * state.displacement - 7 * state.velocity) * dt;
          state.displacement += state.velocity * dt;
          mesh.position.y = -1.55 + state.displacement;
        }));
        break;
      }
      case 'viralRace': {
        const track = this.addMesh(new THREE.TorusGeometry(2.15, 0.11, 12, 120), this.material('#aeb9c7', { metalness: 0.7, roughness: 0.24 }), [0, -0.25, 0]);
        track.scale.y = 0.62;
        const racers = Array.from({ length: 5 }, (_, i) => ({
          mesh: this.addBox([0.3, 0.3, 0.3], this.colors[i % this.colors.length], [0, -0.12, 0]),
          progress: i / 5,
          velocity: 0.5 + rng() * 0.12,
          targetVelocity: 0.52 + i * 0.035,
          lane: (i % 2 ? 1 : -1) * 0.045,
          collisionCooldown: 0,
          trail: this.addMotionTrail(this.colors[i % this.colors.length], 18),
        }));
        this.updaters.push((_time, dt, cfg) => {
          const speedScale = cfg.speed || 1;
          racers.forEach(racer => {
            racer.velocity += (racer.targetVelocity - racer.velocity) * Math.min(1, dt * 0.35);
            racer.progress = (racer.progress + racer.velocity * speedScale * dt / (Math.PI * 2)) % 1;
            racer.collisionCooldown = Math.max(0, racer.collisionCooldown - dt);
            const angle = racer.progress * Math.PI * 2;
            const radius = 2.15 + racer.lane;
            racer.mesh.position.set(Math.cos(angle) * radius, -0.12, Math.sin(angle) * radius * 0.62);
            racer.mesh.rotation.y = -angle;
            racer.trail(racer.mesh.position);
          });
          for (let i = 0; i < racers.length; i++) {
            for (let j = i + 1; j < racers.length; j++) {
              const a = racers[i];
              const b = racers[j];
              if (a.collisionCooldown || b.collisionCooldown
                || a.mesh.position.distanceToSquared(b.mesh.position) > 0.19) continue;
              const incoming = a.velocity;
              a.velocity = b.velocity * 0.94;
              b.velocity = incoming * 0.94;
              a.collisionCooldown = 0.45;
              b.collisionCooldown = 0.45;
              const impactPoint = a.mesh.position.clone().add(b.mesh.position).multiplyScalar(0.5);
              this.emitImpact(impactPoint, 3.2);
            }
          }
        });
        break;
      }
      case 'viralGuessSong': {
        const core = ball(0, 0, 0, 0.85, this.colors[2], { metalness: 0.4, roughness: 0.16, glow: 0.12 });
        const orbs = Array.from({ length: 12 }, (_, i) => {
          const angle = (i / 12) * Math.PI * 2;
          const radius = 1.7 + (i % 3) * 0.38;
          const speed = Math.sqrt(2.6 / radius);
          const mesh = ball(0, 0, 0, 0.16 + (i % 3) * 0.025, this.colors[i % this.colors.length], { metalness: 0.5, roughness: 0.16 });
          return {
            mesh,
            x: Math.cos(angle) * radius,
            y: Math.sin(i * 0.7) * 0.35,
            z: Math.sin(angle) * radius,
            vx: -Math.sin(angle) * speed,
            vy: 0,
            vz: Math.cos(angle) * speed,
            trail: this.addMotionTrail(this.colors[i % this.colors.length], 16),
          };
        });
        let pulse = 0;
        let pulseVelocity = 0;
        let nextPulse = 1.4;
        this.updaters.push((time, dt, cfg) => {
          if (time >= nextPulse) {
            pulseVelocity += 0.7;
            this.emitImpact(core.position, 2.1);
            nextPulse = time + 2.2 + rng() * 1.4;
          }
          pulseVelocity += (-18 * pulse - 5 * pulseVelocity) * dt;
          pulse += pulseVelocity * dt;
          core.scale.setScalar(1 + pulse);
          core.rotation.y += 0.22 * dt * (cfg.speed || 1);
          this.updateOrbitals(orbs, dt, cfg, 2.6);
          orbs.forEach(orb => orb.trail(orb.mesh.position));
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
          rings.push({
            ring,
            velocity: 2.15 + (i % 3) * 0.16,
            angularVelocity: (rng() - 0.5) * 0.3,
          });
        }
        const marble = ball(0, 2, 0.4, 0.22, '#f5fbff', { metalness: 0.68, roughness: 0.1 });
        const marbleBody = this.addPhysicsSphere(marble, 0.22, 0.45, { linearDamping: 0, angularDamping: 0.02 });
        const marbleTrail = this.addMotionTrail('#f5fbff', 24);
        this.updaters.push((_time, dt, cfg) => {
          rings.forEach(state => {
            state.ring.position.y -= state.velocity * (cfg.speed || 1) * dt;
            state.ring.rotation.y += state.angularVelocity * dt;
            if (state.ring.position.y < -6.2) state.ring.position.y += 7;
          });
          if (marbleBody.position.y < -3.2) {
            marbleBody.position.set((rng() - 0.5) * 0.35, 2.1, 0.4);
            marbleBody.velocity.set((rng() - 0.5) * 0.45 * (cfg.speed || 1), 0, 0);
            marbleBody.angularVelocity.set(0, 0, 0);
            marbleBody.wakeUp();
            marble.position.copy(marbleBody.position);
          }
          marbleTrail(marbleBody.position);
        });
        break;
      }
      case 'viralXylophone': {
        const bars = [];
        const barResponses = [];
        for (let i = 0; i < 10; i++) {
          const bar = box((i - 4.5) * 0.44, -1.95, 0, 0.35, 0.12, 0.62, this.colors[i % this.colors.length], { metalness: 0.82, roughness: 0.18 });
          bar.scale.z = 0.6 + (i % 5) * 0.11;
          bars.push(bar);
          const response = { mesh: bar, displacement: 0, velocity: 0, cooldown: 0 };
          barResponses.push(response);
          const barBody = this.addPhysicsBox(bar, [0.35, 0.12, 0.62 * bar.scale.z]);
          barBody.addEventListener('collide', () => {
            if (response.cooldown > 0) return;
            response.velocity -= 1.4;
            response.cooldown = 0.22;
            this.emitImpact(bar.position, 2.4);
          });
        }
        const balls = bars.map((_, i) => {
          const mesh = ball((i - 4.5) * 0.44 + (rng() - 0.5) * 0.2, 1.9, 0.25, 0.13, '#effaff', { metalness: 0.58, roughness: 0.1 });
          const body = this.addPhysicsSphere(mesh, 0.13, 0.22, { linearDamping: 0.01, angularDamping: 0.04 });
          body.velocity.x = (rng() - 0.5) * 0.35;
          return { mesh, body, age: 0 };
        });
        this.updaters.push((_time, dt, cfg) => {
          barResponses.forEach(response => {
            response.cooldown = Math.max(0, response.cooldown - dt);
            response.velocity += (-38 * response.displacement - 8 * response.velocity) * dt;
            response.displacement += response.velocity * dt;
            response.mesh.position.y = -1.95 + response.displacement;
          });
          balls.forEach(ballState => {
            ballState.age += dt;
            const { mesh, body } = ballState;
            if (ballState.age > 1.4 / (cfg.speed || 1)) {
              body.position.set((mesh.position.x + (rng() - 0.5) * 0.28), 1.9, 0.25);
              body.velocity.set((rng() - 0.5) * 0.35 * (cfg.speed || 1), 0, 0);
              body.angularVelocity.set(0, 0, 0);
              ballState.age = 0;
              body.wakeUp();
              mesh.position.copy(body.position);
            }
          });
        });
        break;
      }
      case 'orbitSpheres': {
        ball(0, 0, 0, 0.48, '#f7fbff', { metalness: 0.78, roughness: 0.1, glow: 0.1 });
        const orbs = Array.from({ length: clamp(Math.round(settings.count || 24), 12, 32) }, (_, i) => {
          const angle = rng() * Math.PI * 2;
          const radius = 0.8 + rng() * 1.75;
          const speed = Math.sqrt(4 / radius);
          const mesh = ball(Math.cos(angle) * radius, (rng() - 0.5) * 0.9, Math.sin(angle) * radius, 0.18 + rng() * 0.12, this.colors[i % this.colors.length], { metalness: 0.68, roughness: 0.12 });
          return {
            mesh,
            x: mesh.position.x,
            y: mesh.position.y,
            z: mesh.position.z,
            vx: -Math.sin(angle) * speed,
            vy: (rng() - 0.5) * 0.16,
            vz: Math.cos(angle) * speed,
            trail: this.addMotionTrail(this.colors[i % this.colors.length], 16),
          };
        });
        this.updaters.push((_time, dt, cfg) => {
          this.updateOrbitals(orbs, dt, cfg, 4);
          orbs.forEach(orb => orb.trail(orb.mesh.position));
        });
        break;
      }
      case 'cubeCascade': {
        this.addPhysicsFloor(-2.72, 7.2, 4);
        for (const x of [-3.65, 3.65]) {
          const wall = this.addBox([0.16, 5.2, 4], '#1b2634', [x, -0.05, 0]);
          this.addPhysicsBox(wall, [0.16, 5.2, 4]);
        }
        const cubes = Array.from({ length: 18 }, (_, i) => {
          const mesh = this.addBox((rng() - 0.5) * 3.2, 0.3 + rng() * 2.7, (rng() - 0.5) * 2, 0.36, 0.36, 0.36, this.colors[i % this.colors.length], { metalness: 0.48, roughness: 0.2 });
          const body = this.addPhysicsBox(mesh, [0.36, 0.36, 0.36], 0.42, { linearDamping: 0.02, angularDamping: 0.035 });
          body.velocity.set((rng() - 0.5) * 0.6, -0.2, (rng() - 0.5) * 0.4);
          body.angularVelocity.set((rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3);
          return { mesh, body, stillTime: 0 };
        });
        this.updaters.push((_time, dt, cfg) => cubes.forEach(cube => {
          const { mesh, body } = cube;
          if (body.velocity.length() < 0.18) {
            cube.stillTime += dt;
          } else {
            cube.stillTime = 0;
          }
          if (cube.stillTime > 1.1) {
            body.position.set((rng() - 0.5) * 3.2, 1.8 + rng() * 1.5, (rng() - 0.5) * 2);
            body.velocity.set((rng() - 0.5) * 0.6 * (cfg.speed || 1), -0.2, (rng() - 0.5) * 0.4);
            body.angularVelocity.set((rng() - 0.5) * 3, (rng() - 0.5) * 3, (rng() - 0.5) * 3);
            body.quaternion.set(0, 0, 0, 1);
            cube.stillTime = 0;
            body.wakeUp();
            mesh.position.copy(body.position);
          }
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
          rings.push({ ring, angularVelocity: (rng() - 0.5) * 0.18 });
        }
        this.camera.position.set(0, 0, 9.5);
        this.camera.lookAt(0, 0, -12);
        this.updaters.push((_time, dt, cfg) => rings.forEach(({ ring, angularVelocity }) => {
          ring.position.z += 2.4 * (cfg.speed || 1) * dt;
          if (ring.position.z > 1.65) ring.position.z -= 33;
          ring.rotation.z += angularVelocity * dt;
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
    this.world.scale.setScalar(this.physicsBodies.length ? 1 : scale);
    if (this.physics && this.physicsBodies.length) {
      this.physics.gravity.y = -9.82 * clamp(Number(settings.gravity) || 1, 0.5, 1.5);
      this.physics.step(dt);
      for (const { body, mesh } of this.physicsBodies) {
        mesh.position.set(body.position.x, body.position.y, body.position.z);
        mesh.quaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
      }
    }
    this.updateImpactSystem(dt);
    this.cameraShake *= Math.exp(-13 * dt);
    this.impactFlash *= Math.exp(-18 * dt);
    this.fillLight.intensity = 32 + this.impactFlash * 34;
    this.rimLight.intensity = 38 + this.impactFlash * 22;
    for (const update of this.updaters) update(time, dt, settings);
    if (this.activeSceneId !== 'neonTunnel') {
      this.camera.position.x = (Math.sin(time * 0.12) * 0.12 + this.cameraShakeX * this.cameraShake) / scale;
      this.camera.position.y = (2.1 + Math.sin(time * 0.09) * 0.08 + this.cameraShakeY * this.cameraShake) / scale;
      this.camera.position.z = (12.5 - this.cameraShake * 0.4) / scale;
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
    this.physics = null;
    this.physicsBodies = [];
    this.impactParticles = [];
    this.impactColors = [];
    this.impactPoints = null;
    this.updaters = [];
  }
}
