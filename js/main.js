let scene, camera, renderer, controls, clock;
let apparatus = {};
let raycaster, pointer;
let currentParticles = [];
let forceArrows = [];
let magneticArrows = [];
let labelAnchors = [];
let paused = false;

let draggedParticle = null;
let dragPlane = new THREE.Plane();

const ui = {};

const physics = {
  angle: 0,
  angularVelocity: 0,
  voltage: 9,
  fieldSlider: 9,
  turns: 14,
  frictionSlider: 26,
  resistance: 7.2,
  inertia: 0.00012,
  lastTorque: 0,
  lastCurrent: 0,
  currentFlows: false,
  direction: 1,
  manualKick: 10,
  activeWindow: Math.PI * 0.92,
};

const cameraTargets = {
  overview: {
    position: new THREE.Vector3(16, 10, 18),
    target: new THREE.Vector3(0, 4.2, 0)
  },
  wiring: {
    position: new THREE.Vector3(-13, 8, 11),
    target: new THREE.Vector3(-3.4, 4.1, 0)
  },
  lorentz: {
    position: new THREE.Vector3(7.5, 8.6, 5.8),
    target: new THREE.Vector3(0, 5.2, 0)
  }
};

const componentInfo = {
  system: {
    title: 'Sistema completo',
    body: 'El conjunto integra una pila de 9V, dos soportes conductores, una bobina suspendida y un imán permanente. Cuando el circuito se cierra en la zona activa del conmutador, aparecen fuerzas laterales en los conductores de la bobina y se genera el par motor.'
  },
  battery: {
    title: 'Pila de 9V',
    body: 'Es la fuente de diferencia de potencial. En esta visualización la tensión controla la corriente efectiva de la bobina y, en consecuencia, el valor del par motor.'
  },
  magnet: {
    title: 'Imán permanente',
    body: 'Es un imán anular de ferrita, de tono oscuro, colocado bajo la bobina. Su campo atraviesa la región activa del rotor y permite visualizar cómo la corriente en el conductor produce fuerza de Lorentz y par de giro.'
  },
  rotor: {
    title: 'Bobina y eje',
    body: 'La bobina actúa como conductor móvil. Los dos lados principales reciben fuerzas de sentido opuesto cuando circula corriente, creando el momento de giro. El eje incluye una conmutación simplificada para mantener el movimiento.'
  },
  leftSupport: {
    title: 'Soporte conductor A',
    body: 'Sostiene el eje y hace contacto eléctrico con uno de los extremos. El cable llega hasta este punto para cerrar una parte del circuito.'
  },
  rightSupport: {
    title: 'Soporte conductor B',
    body: 'Cumple la segunda conexión eléctrica y el apoyo mecánico del rotor. El contacto se mantiene mientras la zona pelada del alambre coincide con la superficie conductora.'
  }
};

class Rope {
  constructor(curve, numSegments, colorMat, radius) {
    this.numSegments = numSegments;
    this.particles = [];
    this.radius = radius;
    this.colorMat = colorMat;
    
    const length = curve.getLength();
    this.segmentLength = length / numSegments;
    
    for (let i = 0; i <= numSegments; i++) {
      const t = i / numSegments;
      const pos = curve.getPointAt(t);
      const mass = (i < 2 || i > numSegments - 2) ? 0 : 1;
      this.particles.push({
        pos: pos.clone(),
        oldPos: pos.clone(),
        mass: mass
      });
    }
    
    this.curve = new THREE.CatmullRomCurve3(this.particles.map(p => p.pos));
    this.geometry = new THREE.TubeGeometry(this.curve, 64, radius, 14, false);
    this.mesh = new THREE.Mesh(this.geometry, colorMat);
    this.mesh.castShadow = true;
  }
  
  update(dt) {
    const gravity = new THREE.Vector3(0, -9.8, 0);
    const damping = 0.98;
    
    for (let i = 1; i < this.numSegments; i++) {
      const p = this.particles[i];
      if (p.mass === 0) continue;
      const vel = new THREE.Vector3().subVectors(p.pos, p.oldPos).multiplyScalar(damping);
      p.oldPos.copy(p.pos);
      p.pos.add(vel).add(gravity.clone().multiplyScalar(dt * dt));
    }
    
    for (let iter = 0; iter < 10; iter++) {
      for (let i = 0; i < this.numSegments; i++) {
        const p1 = this.particles[i];
        const p2 = this.particles[i + 1];
        const delta = new THREE.Vector3().subVectors(p2.pos, p1.pos);
        const dist = delta.length();
        if (dist === 0) continue;
        const diff = (dist - this.segmentLength) / dist;
        
        if (p1.mass !== 0 && p2.mass !== 0) {
          p1.pos.add(delta.clone().multiplyScalar(diff * 0.5));
          p2.pos.sub(delta.clone().multiplyScalar(diff * 0.5));
        } else if (p1.mass !== 0) {
          p1.pos.add(delta.clone().multiplyScalar(diff));
        } else if (p2.mass !== 0) {
          p2.pos.sub(delta.clone().multiplyScalar(diff));
        }
      }
      
      for (let i = 1; i < this.numSegments; i++) {
        const p = this.particles[i];
        if (p.mass === 0) continue;
        
        if (p.pos.y < 0.18 + this.radius) {
          p.pos.y = 0.18 + this.radius;
        }
        
        const dx = p.pos.x;
        const dz = p.pos.z;
        const distToCenter = Math.sqrt(dx*dx + dz*dz);
        
        // Magnet collision (cylinder from y=0.97 to y=1.81, radius 2.15)
        if (p.pos.y < 1.81 + this.radius && p.pos.y > 0.97 - this.radius && distToCenter < 2.15 + this.radius) {
          const pushOutR = (2.15 + this.radius - distToCenter);
          const pushOutY = (1.81 + this.radius - p.pos.y);
          
          if (pushOutR < pushOutY) {
            p.pos.x += (dx / distToCenter) * pushOutR;
            p.pos.z += (dz / distToCenter) * pushOutR;
          } else {
            p.pos.y += pushOutY;
          }
        }
        
        const bx = -7.05, by = 1.04, bz = -1.25;
        const hx = 3.15/2 + this.radius, hy = 1.95/2 + this.radius, hz = 2.05/2 + this.radius;
        if (Math.abs(p.pos.x - bx) < hx && Math.abs(p.pos.y - by) < hy && Math.abs(p.pos.z - bz) < hz) {
          const dxBox = p.pos.x - bx;
          const dyBox = p.pos.y - by;
          const dzBox = p.pos.z - bz;
          const px = hx - Math.abs(dxBox);
          const py = hy - Math.abs(dyBox);
          const pz = hz - Math.abs(dzBox);
          
          if (px < py && px < pz) {
            p.pos.x = bx + Math.sign(dxBox) * hx;
          } else if (py < px && py < pz) {
            p.pos.y = by + Math.sign(dyBox) * hy;
          } else {
            p.pos.z = bz + Math.sign(dzBox) * hz;
          }
        }
        
        for (const sx of [-4.6, 4.6]) {
          const sdx = p.pos.x - sx;
          const sdz = p.pos.z;
          const sDist = Math.sqrt(sdx*sdx + sdz*sdz);
          
          if (p.pos.y < 5.7) {
            let supportRadius = 0.34;
            // Gap for the wire connection
            if (p.pos.y > 2.67 && p.pos.y < 3.07) {
              supportRadius = 0.08; // Inner bar radius
            }
            
            if (sDist < supportRadius + this.radius) {
              const pushOut = (supportRadius + this.radius - sDist);
              p.pos.x += (sdx / sDist) * pushOut;
              p.pos.z += (sdz / sDist) * pushOut;
            }
          }
        }
      }
    }
    
    this.curve = new THREE.CatmullRomCurve3(this.particles.map(p => p.pos));
    this.geometry.dispose();
    this.geometry = new THREE.TubeGeometry(this.curve, 64, this.radius, 14, false);
    this.mesh.geometry = this.geometry;
  }
}

init();
animate();

function init() {
  cacheUI();

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x08111b);
  scene.fog = new THREE.Fog(0x08111b, 28, 62);

  camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 200);
  camera.position.copy(cameraTargets.overview.position);

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  ui.canvasContainer.appendChild(renderer.domElement);

  controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.target.copy(cameraTargets.overview.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxDistance = 38;
  controls.minDistance = 5;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;

  raycaster = new THREE.Raycaster();
  pointer = new THREE.Vector2();
  clock = new THREE.Clock();

  buildLighting();
  buildScene();
  buildMagneticField();
  buildForceVectors();
  buildCurrentParticles();
  bindUI();
  updateInfo('system');
  updateVisualState();
  updateLabels();

  window.addEventListener('resize', onWindowResize);
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
}

function cacheUI() {
  ui.canvasContainer = document.getElementById('canvas-container');
  ui.voltageSlider = document.getElementById('voltage-slider');
  ui.magnetSlider = document.getElementById('magnet-slider');
  ui.turnsSlider = document.getElementById('turns-slider');
  ui.frictionSlider = document.getElementById('friction-slider');
  ui.voltageValue = document.getElementById('voltage-value');
  ui.magnetValue = document.getElementById('magnet-value');
  ui.turnsValue = document.getElementById('turns-value');
  ui.frictionValue = document.getElementById('friction-value');
  ui.pushButton = document.getElementById('push-button');
  ui.pauseButton = document.getElementById('pause-button');
  ui.resetButton = document.getElementById('reset-button');
  ui.toggleField = document.getElementById('toggle-field');
  ui.toggleForce = document.getElementById('toggle-force');
  ui.toggleCurrent = document.getElementById('toggle-current');
  ui.toggleLabels = document.getElementById('toggle-labels');
  ui.rpmValue = document.getElementById('rpm-value');
  ui.currentValue = document.getElementById('current-value');
  ui.torqueValue = document.getElementById('torque-value');
  ui.angleValue = document.getElementById('angle-value');
  ui.infoTitle = document.getElementById('info-title');
  ui.infoBody = document.getElementById('info-body');
  ui.chipCircuit = document.getElementById('chip-circuit');
  ui.chipForce = document.getElementById('chip-force');
  ui.chipDirection = document.getElementById('chip-direction');
  ui.labelLayer = document.getElementById('label-layer');
  ui.labels = {
    battery: document.getElementById('label-battery'),
    magnet: document.getElementById('label-magnet'),
    rotor: document.getElementById('label-rotor'),
    left: document.getElementById('label-left'),
    right: document.getElementById('label-right')
  };
}

function buildLighting() {
  const hemi = new THREE.HemisphereLight(0xaedaff, 0x091019, 0.95);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffffff, 1.3);
  key.position.set(12, 22, 10);
  key.castShadow = true;
  key.shadow.mapSize.width = 2048;
  key.shadow.mapSize.height = 2048;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 70;
  key.shadow.camera.left = -20;
  key.shadow.camera.right = 20;
  key.shadow.camera.top = 20;
  key.shadow.camera.bottom = -20;
  scene.add(key);

  const fill = new THREE.PointLight(0x56c8ff, 0.8, 45);
  fill.position.set(-12, 9, 10);
  scene.add(fill);

  const rim = new THREE.PointLight(0xffa866, 0.75, 35);
  rim.position.set(9, 6, -10);
  scene.add(rim);
}

function buildScene() {
  buildEnvironment();
  buildBench();
  apparatus.batteryGroup = buildBattery();
  apparatus.leftSupport = buildSupport({ x: -4.6, name: 'leftSupport', side: 'A' });
  apparatus.rightSupport = buildSupport({ x: 4.6, name: 'rightSupport', side: 'B' });
  apparatus.magnetGroup = buildMagnet();
  apparatus.wiresGroup = buildWires();
  apparatus.rotorGroup = buildRotor();
  buildLabelAnchors();
}

function buildEnvironment() {
  const floorGeo = new THREE.CircleGeometry(28, 64);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x0c1620,
    roughness: 0.96,
    metalness: 0.02,
    emissive: 0x04101a,
    emissiveIntensity: 0.25
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.18;
  floor.receiveShadow = true;
  scene.add(floor);

  const ringGeo = new THREE.TorusGeometry(18, 0.04, 8, 100);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x163248, transparent: true, opacity: 0.5 });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -1.08;
  scene.add(ring);
}

function buildBench() {
  const bench = new THREE.Group();

  const woodTexture = createWoodTexture();
  woodTexture.wrapS = woodTexture.wrapT = THREE.RepeatWrapping;
  woodTexture.repeat.set(2.1, 1.2);

  const plank = new THREE.Mesh(
    new THREE.BoxGeometry(18, 0.9, 9.4),
    new THREE.MeshStandardMaterial({ map: woodTexture, roughness: 0.85, metalness: 0.05 })
  );
  plank.position.y = -0.45;
  plank.castShadow = true;
  plank.receiveShadow = true;
  bench.add(plank);

  const edge = new THREE.Mesh(
    new THREE.BoxGeometry(18.2, 0.18, 9.6),
    new THREE.MeshStandardMaterial({ color: 0x402816, roughness: 0.9 })
  );
  edge.position.y = 0.09;
  bench.add(edge);

  for (const x of [-7.9, 7.9]) {
    for (const z of [-3.8, 3.8]) {
      const foot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.25, 0.28, 18),
        new THREE.MeshStandardMaterial({ color: 0x151a20, roughness: 0.7, metalness: 0.35 })
      );
      foot.position.set(x, -0.95, z);
      foot.castShadow = true;
      bench.add(foot);
    }
  }

  scene.add(bench);
}

function buildBattery() {
  const group = new THREE.Group();
  group.userData.component = 'battery';

  const topLabel = createBatteryTopTexture();
  const sideLabel = createBatterySideTexture();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(3.15, 1.95, 2.05),
    [
      new THREE.MeshStandardMaterial({ color: 0x0f141b, roughness: 0.58 }),
      new THREE.MeshStandardMaterial({ color: 0x0f141b, roughness: 0.58 }),
      new THREE.MeshStandardMaterial({ map: topLabel, roughness: 0.44 }),
      new THREE.MeshStandardMaterial({ color: 0x171d24, roughness: 0.78 }),
      new THREE.MeshStandardMaterial({ map: sideLabel, roughness: 0.52 }),
      new THREE.MeshStandardMaterial({ color: 0x131920, roughness: 0.62 })
    ]
  );
  body.position.y = 1.02;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const topLip = new THREE.Mesh(
    new THREE.BoxGeometry(3.05, 0.12, 1.95),
    new THREE.MeshStandardMaterial({ color: 0x20252c, roughness: 0.65, metalness: 0.08 })
  );
  topLip.position.y = 2.03;
  group.add(topLip);

  const terminalMat = new THREE.MeshStandardMaterial({ color: 0xcad2db, roughness: 0.24, metalness: 0.92 });
  const positive = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.24, 20), terminalMat);
  positive.rotation.z = Math.PI / 2;
  positive.position.set(1.73, 1.45, 0.44);
  positive.userData.terminal = 'positive';
  group.add(positive);

  const holeP = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.25, 16), new THREE.MeshBasicMaterial({color: 0x000000}));
  holeP.rotation.z = Math.PI / 2;
  holeP.position.set(1.74, 1.45, 0.44);
  group.add(holeP);

  const negative = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 20), terminalMat);
  negative.rotation.z = Math.PI / 2;
  negative.position.set(1.7, 1.45, -0.38);
  negative.userData.terminal = 'negative';
  group.add(negative);

  const holeN = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.21, 16), new THREE.MeshBasicMaterial({color: 0x000000}));
  holeN.rotation.z = Math.PI / 2;
  holeN.position.set(1.71, 1.45, -0.38);
  group.add(holeN);

  const collarP = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.16, 16), new THREE.MeshStandardMaterial({ color: 0xc84242, roughness: 0.42, metalness: 0.2 }));
  collarP.rotation.z = Math.PI / 2;
  collarP.position.set(1.59, 1.45, 0.44);
  group.add(collarP);

  const collarN = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 16), new THREE.MeshStandardMaterial({ color: 0x1b1f25, roughness: 0.62, metalness: 0.12 }));
  collarN.rotation.z = Math.PI / 2;
  collarN.position.set(1.59, 1.45, -0.38);
  group.add(collarN);

  group.position.set(-7.05, 0.02, -1.25);
  scene.add(group);

  apparatus.batteryPositiveWorld = group.localToWorld(positive.position.clone());
  apparatus.batteryNegativeWorld = group.localToWorld(negative.position.clone());

  return group;
}

function buildSupport({ x, name, side }) {
  const group = new THREE.Group();
  group.userData.component = name;

  const pvcMat = new THREE.MeshStandardMaterial({ color: 0xf0f4f7, roughness: 0.72, metalness: 0.03 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xdbe2e8, roughness: 0.88, metalness: 0.02 });
  const baseMat = new THREE.MeshStandardMaterial({ color: 0xe1e6eb, roughness: 0.6, metalness: 0.06 });
  const copperMat = new THREE.MeshStandardMaterial({ color: 0xb97941, roughness: 0.3, metalness: 0.88 });

  const bodyBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.34, 2.6, 28), pvcMat);
  bodyBottom.position.y = 1.37;
  bodyBottom.castShadow = true;
  bodyBottom.receiveShadow = true;
  group.add(bodyBottom);

  const bodyTop = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.31, 2.6, 28), pvcMat);
  bodyTop.position.y = 4.37;
  bodyTop.castShadow = true;
  bodyTop.receiveShadow = true;
  group.add(bodyTop);

  const innerBar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 5.7, 16), copperMat);
  innerBar.position.y = 2.86;
  innerBar.castShadow = true;
  group.add(innerBar);

  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.1, 24), capMat);
  socket.position.y = 5.74;
  group.add(socket);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 0.14, 24), baseMat);
  base.position.y = 0.07;
  base.castShadow = true;
  group.add(base);

  const tipShape = new THREE.Shape();
  tipShape.moveTo(-0.23, -0.18);
  tipShape.quadraticCurveTo(0, 0.34, 0.23, -0.18);
  tipShape.lineTo(0.12, -0.38);
  tipShape.quadraticCurveTo(0, -0.08, -0.12, -0.38);
  tipShape.closePath();
  const notch = new THREE.Mesh(
    new THREE.ExtrudeGeometry(tipShape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }),
    capMat
  );
  notch.rotation.x = Math.PI / 2;
  notch.position.set(0, 5.94, -0.06);
  notch.castShadow = true;
  group.add(notch);

  const hookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.16, 5.95, 0),
    new THREE.Vector3(0.03, 6.08, 0),
    new THREE.Vector3(0.2, 5.96, 0),
    new THREE.Vector3(0.16, 5.68, 0),
    new THREE.Vector3(0.02, 5.54, 0)
  ]);
  const hook = new THREE.Mesh(new THREE.TubeGeometry(hookCurve, 24, 0.04, 10, false), copperMat);
  hook.castShadow = true;
  group.add(hook);

  const contact = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xffd2aa, roughness: 0.18, metalness: 0.95, emissive: 0x4f2308, emissiveIntensity: 0.12 })
  );
  contact.position.set(0.03, 5.56, 0);
  group.add(contact);

  group.position.set(x, 0, 0);
  scene.add(group);

  if (name === 'leftSupport') {
    apparatus.leftContactLocal = new THREE.Vector3(0.03, 5.56, 0);
  } else {
    apparatus.rightContactLocal = new THREE.Vector3(0.03, 5.56, 0);
  }

  return group;
}

function buildMagnet() {
  const group = new THREE.Group();
  group.userData.component = 'magnet';
  group.position.set(0, 0.5, 0);

  const ferriteTex = createFerriteTexture();
  ferriteTex.wrapS = ferriteTex.wrapT = THREE.RepeatWrapping;
  ferriteTex.repeat.set(1.6, 1.6);

  const ferriteMat = new THREE.MeshStandardMaterial({
    map: ferriteTex,
    color: 0x454b52,
    roughness: 0.92,
    metalness: 0.06,
    emissive: 0x080b0e,
    emissiveIntensity: 0.16
  });

  const ringShape = new THREE.Shape();
  ringShape.absarc(0, 0, 2.15, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, 1.08, 0, Math.PI * 2, true);
  ringShape.holes.push(hole);

  const ringGeo = new THREE.ExtrudeGeometry(ringShape, {
    depth: 0.82,
    bevelEnabled: true,
    bevelSize: 0.05,
    bevelThickness: 0.05,
    bevelSegments: 3,
    curveSegments: 72
  });
  ringGeo.center();

  const ring = new THREE.Mesh(ringGeo, ferriteMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.88;
  ring.castShadow = true;
  ring.receiveShadow = true;
  group.add(ring);

  const topHighlight = new THREE.Mesh(
    new THREE.TorusGeometry(2.15, 0.035, 10, 80),
    new THREE.MeshStandardMaterial({ color: 0x9aa2aa, roughness: 0.18, metalness: 0.76, transparent: true, opacity: 0.34 })
  );
  topHighlight.rotation.x = Math.PI / 2;
  topHighlight.position.y = 1.31;
  group.add(topHighlight);

  scene.add(group);
  return group;
}

function buildWires() {
  const group = new THREE.Group();

  const redMat = new THREE.MeshStandardMaterial({ color: 0xcc4a46, roughness: 0.52, metalness: 0.08 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.72, metalness: 0.04 });

  const positiveWorld = apparatus.batteryGroup.localToWorld(new THREE.Vector3(1.73, 1.45, 0.44));
  const negativeWorld = apparatus.batteryGroup.localToWorld(new THREE.Vector3(1.70, 1.45, -0.38));
  
  const positiveOut = apparatus.batteryGroup.localToWorld(new THREE.Vector3(2.4, 1.45, 0.44));
  const negativeOut = apparatus.batteryGroup.localToWorld(new THREE.Vector3(2.4, 1.45, -0.38));

  const leftContactWorld = apparatus.leftSupport.localToWorld(new THREE.Vector3(0, 2.87, -0.12));
  const rightContactWorld = apparatus.rightSupport.localToWorld(new THREE.Vector3(0, 2.87, -0.12));

  const leftContactOut = apparatus.leftSupport.localToWorld(new THREE.Vector3(0, 2.87, -0.8));
  const rightContactOut = apparatus.rightSupport.localToWorld(new THREE.Vector3(0, 2.87, -0.8));

  const leftWireCurve = new THREE.CatmullRomCurve3([
    positiveWorld,
    positiveOut,
    new THREE.Vector3(-4.8, 2.0, -0.5),
    leftContactOut,
    leftContactWorld
  ]);

  const rightWireCurve = new THREE.CatmullRomCurve3([
    negativeWorld,
    negativeOut,
    new THREE.Vector3(-4.0, 0.68, -1.20),
    new THREE.Vector3(-1.2, 0.55, -0.80),
    new THREE.Vector3(1.5, 0.52, -0.45),
    new THREE.Vector3(4.0, 1.05, -0.4),
    rightContactOut,
    rightContactWorld
  ]);

  apparatus.leftRope = new Rope(leftWireCurve, 20, redMat, 0.082);
  apparatus.rightRope = new Rope(rightWireCurve, 30, whiteMat, 0.082);

  group.add(apparatus.leftRope.mesh);
  group.add(apparatus.rightRope.mesh);

  scene.add(group);
  return group;
}

function buildRotor() {
  const rotor = new THREE.Group();
  rotor.userData.component = 'rotor';
  rotor.position.set(0, 5.72, 0);

  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xc57a38,
    roughness: 0.28,
    metalness: 0.88,
    emissive: 0x351404,
    emissiveIntensity: 0.16
  });
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0xc79b68, roughness: 0.22, metalness: 0.9 });
  const enamelMat = new THREE.MeshStandardMaterial({ color: 0x89501f, roughness: 0.58, metalness: 0.4 });

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 8.85, 16), shaftMat);
  shaft.rotation.z = Math.PI / 2;
  shaft.castShadow = true;
  rotor.add(shaft);

  const coilGroup = new THREE.Group();
  apparatus.coilGroup = coilGroup;
  rotor.add(coilGroup);

  const radius = 1.76;
  const wireRadius = 0.048;
  const turnsSpread = 0.062;
  const turnsCount = Math.max(8, physics.turns);
  const startX = -((turnsCount - 1) * turnsSpread) / 2;

  for (let i = 0; i < turnsCount; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, wireRadius, 12, 100), copperMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = startX + i * turnsSpread;
    ring.castShadow = true;
    coilGroup.add(ring);
  }

  const leftLead = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 2.42, 12), copperMat);
  leftLead.rotation.z = Math.PI / 2;
  leftLead.position.set(-2.95, 0, 0);
  leftLead.castShadow = true;
  rotor.add(leftLead);

  const rightLead = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 2.42, 12), copperMat);
  rightLead.rotation.z = Math.PI / 2;
  rightLead.position.set(2.95, 0, 0);
  rightLead.castShadow = true;
  rotor.add(rightLead);

  const commLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.42, 18), enamelMat);
  commLeft.rotation.z = Math.PI / 2;
  commLeft.position.set(-4.18, 0, 0);
  commLeft.castShadow = true;
  rotor.add(commLeft);

  const commRight = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.42, 18), shaftMat);
  commRight.rotation.z = Math.PI / 2;
  commRight.position.set(4.18, 0, 0);
  commRight.castShadow = true;
  rotor.add(commRight);

  const capLeft = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 14), shaftMat);
  capLeft.position.set(-4.44, 0, 0);
  const capRight = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 14), shaftMat);
  capRight.position.set(4.44, 0, 0);
  rotor.add(capLeft, capRight);

  scene.add(rotor);
  return rotor;
}

function buildLabelAnchors() {
  labelAnchors = [
    { element: ui.labels.battery, target: new THREE.Vector3(-7.0, 2.9, -1.1) },
    { element: ui.labels.magnet, target: new THREE.Vector3(0, 2.6, 0) },
    { element: ui.labels.rotor, target: new THREE.Vector3(0, 8.0, 0) },
    { element: ui.labels.left, target: new THREE.Vector3(-4.45, 7.0, 0) },
    { element: ui.labels.right, target: new THREE.Vector3(4.45, 7.0, 0) }
  ];
}

function buildMagneticField() {
  const group = new THREE.Group();
  const arrowMat = new THREE.MeshStandardMaterial({
    color: 0x52c7ff,
    emissive: 0x1f6d92,
    emissiveIntensity: 0.6,
    roughness: 0.32,
    metalness: 0.2,
    transparent: true,
    opacity: 0.74
  });

  const radial = [0.0, 0.7, 1.15];
  const angles = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];

  radial.forEach((r, ridx) => {
    angles.forEach((a, aidx) => {
      if (r === 0 && aidx > 0) return;
      const arrow = buildArrow3D({
        length: 2.4,
        radius: 0.03,
        colorMaterial: arrowMat,
        direction: new THREE.Vector3(0, 1, 0)
      });
      arrow.position.set(Math.cos(a) * r, 2.0, Math.sin(a) * r);
      group.add(arrow);
      magneticArrows.push(arrow);
    });
  });

  apparatus.fieldGroup = group;
  scene.add(group);
}

function buildForceVectors() {
  const group = new THREE.Group();
  const leftArrow = buildArrow3D({
    length: 1.55,
    radius: 0.055,
    colorMaterial: new THREE.MeshStandardMaterial({
      color: 0xffa84d,
      emissive: 0x7a3600,
      emissiveIntensity: 0.5,
      roughness: 0.22,
      metalness: 0.35,
      transparent: true,
      opacity: 0.92
    }),
    direction: new THREE.Vector3(0, 0, 1)
  });

  const rightArrow = buildArrow3D({
    length: 1.55,
    radius: 0.055,
    colorMaterial: new THREE.MeshStandardMaterial({
      color: 0xffa84d,
      emissive: 0x7a3600,
      emissiveIntensity: 0.5,
      roughness: 0.22,
      metalness: 0.35,
      transparent: true,
      opacity: 0.92
    }),
    direction: new THREE.Vector3(0, 0, -1)
  });

  leftArrow.position.set(0, 1.75, -0.95);
  rightArrow.position.set(0, -1.75, 0.95);
  group.add(leftArrow, rightArrow);

  apparatus.rotorGroup.add(group);
  apparatus.forceGroup = group;
  forceArrows = [leftArrow, rightArrow];
}

function buildCurrentParticles() {
  currentParticles = [];
  const particleMat = new THREE.MeshStandardMaterial({
    color: 0x9ef8ff,
    emissive: 0x48dfff,
    emissiveIntensity: 1.1,
    roughness: 0.15,
    metalness: 0.2
  });

  for (let i = 0; i < 8; i++) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), particleMat);
    mesh.visible = false;
    scene.add(mesh);
    currentParticles.push({ mesh, path: 'left', offset: i / 8, speed: 0.28 + i * 0.015 });
  }

  for (let i = 0; i < 8; i++) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), particleMat);
    mesh.visible = false;
    scene.add(mesh);
    currentParticles.push({ mesh, path: 'right', offset: i / 8, speed: 0.24 + i * 0.018 });
  }

  for (let i = 0; i < 10; i++) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 12), particleMat);
    mesh.visible = false;
    apparatus.rotorGroup.add(mesh);
    currentParticles.push({ mesh, path: 'coil', offset: i / 10, speed: 0.4 + i * 0.015 });
  }
}

function bindUI() {
  ui.voltageSlider.addEventListener('input', () => {
    physics.voltage = parseFloat(ui.voltageSlider.value);
    ui.voltageValue.textContent = `${physics.voltage.toFixed(1)} V`;
  });

  ui.magnetSlider.addEventListener('input', () => {
    physics.fieldSlider = parseFloat(ui.magnetSlider.value);
    ui.magnetValue.textContent = `${getBFieldTesla().toFixed(2)} T`;
    updateFieldAppearance();
  });

  ui.turnsSlider.addEventListener('input', () => {
    physics.turns = parseInt(ui.turnsSlider.value, 10);
    ui.turnsValue.textContent = `${physics.turns}`;
    rebuildRotorForTurns();
  });

  ui.frictionSlider.addEventListener('input', () => {
    physics.frictionSlider = parseFloat(ui.frictionSlider.value);
    ui.frictionValue.textContent = `${getFrictionCoefficient().toFixed(3)}`;
  });

  ui.pushButton.addEventListener('click', () => {
    physics.angularVelocity += physics.manualKick * 0.1;
  });

  ui.pauseButton.addEventListener('click', () => {
    paused = !paused;
    ui.pauseButton.textContent = paused ? 'Reanudar' : 'Pausar';
  });

  ui.resetButton.addEventListener('click', resetSimulation);

  ui.toggleField.addEventListener('change', updateVisualState);
  ui.toggleForce.addEventListener('change', updateVisualState);
  ui.toggleCurrent.addEventListener('change', updateVisualState);
  ui.toggleLabels.addEventListener('change', updateVisualState);

  document.querySelectorAll('[data-camera]').forEach(btn => {
    btn.addEventListener('click', () => focusCamera(btn.dataset.camera));
  });

  ui.voltageValue.textContent = `${physics.voltage.toFixed(1)} V`;
  ui.magnetValue.textContent = `${getBFieldTesla().toFixed(2)} T`;
  ui.turnsValue.textContent = `${physics.turns}`;
  ui.frictionValue.textContent = `${getFrictionCoefficient().toFixed(3)}`;
}

function rebuildRotorForTurns() {
  scene.remove(apparatus.rotorGroup);
  if (apparatus.forceGroup) apparatus.forceGroup.removeFromParent();
  currentParticles.forEach(p => p.mesh.removeFromParent());
  currentParticles = [];
  apparatus.rotorGroup = buildRotor();
  buildForceVectors();
  buildCurrentParticles();
  updateVisualState();
}

function focusCamera(key) {
  const view = cameraTargets[key] || cameraTargets.overview;
  camera.position.copy(view.position);
  controls.target.copy(view.target);
  controls.update();
}

function resetSimulation() {
  physics.angle = 0;
  physics.angularVelocity = 0;
  physics.lastTorque = 0;
  physics.lastCurrent = 0;
  paused = false;
  ui.pauseButton.textContent = 'Pausar';
  if (apparatus.rotorGroup) {
    apparatus.rotorGroup.rotation.x = 0;
    apparatus.rotorGroup.rotation.z = 0;
  }
  updateReadout();
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function onPointerDown(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(pointer, camera);

  if (apparatus.leftRope && apparatus.rightRope) {
    const ropeHits = raycaster.intersectObjects([apparatus.leftRope.mesh, apparatus.rightRope.mesh]);
    if (ropeHits.length > 0) {
      const hit = ropeHits[0];
      const rope = hit.object === apparatus.leftRope.mesh ? apparatus.leftRope : apparatus.rightRope;
      
      let closestDist = Infinity;
      let closestIdx = -1;
      for (let i = 2; i <= rope.numSegments - 2; i++) {
        const dist = rope.particles[i].pos.distanceTo(hit.point);
        if (dist < closestDist) {
          closestDist = dist;
          closestIdx = i;
        }
      }
      
      if (closestIdx !== -1) {
        draggedParticle = rope.particles[closestIdx];
        dragPlane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(dragPlane.normal), hit.point);
        controls.enabled = false;
        
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        return;
      }
    }
  }

  const roots = [apparatus.batteryGroup, apparatus.magnetGroup, apparatus.rotorGroup, apparatus.leftSupport, apparatus.rightSupport];
  const hits = raycaster.intersectObjects(roots, true);

  if (!hits.length) {
    updateInfo('system');
    return;
  }

  let node = hits[0].object;
  while (node && !node.userData.component) node = node.parent;
  if (node && node.userData.component) updateInfo(node.userData.component);
}

function onPointerMove(event) {
  if (!draggedParticle) return;
  
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  
  raycaster.setFromCamera(pointer, camera);
  const target = new THREE.Vector3();
  raycaster.ray.intersectPlane(dragPlane, target);
  
  if (target) {
    draggedParticle.pos.copy(target);
    draggedParticle.oldPos.copy(target);
    draggedParticle.mass = 0; // Temporarily fix mass while dragging
  }
}

function onPointerUp() {
  if (draggedParticle) {
    draggedParticle.mass = 1; // Restore mass
    draggedParticle = null;
  }
  controls.enabled = true;
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
}

function updateInfo(key) {
  const info = componentInfo[key] || componentInfo.system;
  ui.infoTitle.textContent = info.title;
  ui.infoBody.textContent = info.body;
}

function getBFieldTesla() {
  return 0.08 + physics.fieldSlider * 0.09;
}

function getFrictionCoefficient() {
  return physics.frictionSlider / 1000;
}

function updatePhysics(dt) {
  const theta = normalizeAngle(physics.angle);
  const activeStart = 0.14;
  const activeEnd = physics.activeWindow;
  const active = theta > activeStart && theta < activeEnd;
  physics.currentFlows = active && physics.voltage > 0.2 && getBFieldTesla() > 0.08;

  const resistance = physics.resistance + (18 - physics.turns) * 0.08;
  const current = physics.currentFlows ? physics.voltage / Math.max(2.5, resistance) : 0;
  const B = getBFieldTesla();
  const area = Math.PI * Math.pow(0.021, 2);
  const torqueConstant = 0.26;
  const torque = physics.currentFlows
    ? torqueConstant * physics.turns * current * B * area * Math.sin(theta) * physics.direction
    : 0;

  const frictionTorque = getFrictionCoefficient() * physics.angularVelocity;
  const netTorque = torque - frictionTorque;
  const angularAccel = netTorque / physics.inertia;

  physics.angularVelocity += angularAccel * dt;
  physics.angularVelocity *= 0.998;

  if (Math.abs(physics.angularVelocity) < 0.002 && !physics.currentFlows) {
    physics.angularVelocity = 0;
  }

  physics.angle += physics.angularVelocity * dt;
  physics.lastTorque = netTorque;
  physics.lastCurrent = current;

  if (apparatus.rotorGroup) {
    apparatus.rotorGroup.rotation.x = physics.angle;
    apparatus.rotorGroup.rotation.z = Math.sin(physics.angle * 2.2) * 0.01;
  }

  if (apparatus.leftRope) apparatus.leftRope.update(dt);
  if (apparatus.rightRope) apparatus.rightRope.update(dt);

  updateForceVectors();
  updateCurrentParticles(dt);
  updateReadout();
}

function updateReadout() {
  const rpm = Math.abs(physics.angularVelocity) * 9.5493;
  const degrees = THREE.MathUtils.radToDeg(normalizeAngle(physics.angle));
  ui.rpmValue.textContent = rpm.toFixed(0);
  ui.currentValue.textContent = `${physics.lastCurrent.toFixed(2)} A`;
  ui.torqueValue.textContent = `${physics.lastTorque.toFixed(3)} N·m`;
  ui.angleValue.textContent = `${degrees.toFixed(0)}°`;

  ui.chipCircuit.textContent = physics.currentFlows ? 'Circuito cerrado' : 'Circuito abierto';
  ui.chipForce.textContent = Math.abs(physics.lastTorque) > 0.005 ? 'Fuerza activa' : 'Fuerza baja';
  ui.chipDirection.textContent = physics.angularVelocity >= 0 ? 'Giro horario' : 'Giro antihorario';
}

function updateVisualState() {
  if (apparatus.fieldGroup) apparatus.fieldGroup.visible = ui.toggleField.checked;
  if (apparatus.forceGroup) apparatus.forceGroup.visible = ui.toggleForce.checked;
  currentParticles.forEach(p => { p.mesh.visible = false; });
  ui.labelLayer.classList.toggle('hidden', !ui.toggleLabels.checked);
  updateFieldAppearance();
}

function updateFieldAppearance() {
  const B = getBFieldTesla();
  magneticArrows.forEach((arrow) => {
    const intensity = THREE.MathUtils.clamp(B / 1.2, 0.18, 1.0);
    arrow.scale.x = 0.72 + intensity * 0.55;
    arrow.scale.y = 0.72 + intensity * 0.75;
    arrow.scale.z = 0.72 + intensity * 0.55;
  });
}

function updateForceVectors() {
  const active = ui.toggleForce.checked && physics.currentFlows;
  if (!apparatus.forceGroup) return;

  apparatus.forceGroup.visible = active;
  const magnitude = THREE.MathUtils.clamp(Math.abs(physics.lastTorque) * 160, 0.55, 2.1);

  forceArrows[0].scale.set(1, 1, magnitude);
  forceArrows[1].scale.set(1, 1, magnitude);

  forceArrows[0].visible = active;
  forceArrows[1].visible = active;
}

function updateCurrentParticles(dt) {
  const active = physics.currentFlows && ui.toggleCurrent.checked;
  const time = clock.elapsedTime;

  currentParticles.forEach(particle => {
    particle.mesh.visible = active;
    if (!active) return;

    const t = (time * particle.speed + particle.offset) % 1;
    if (particle.path === 'left') {
      particle.mesh.position.copy(apparatus.leftRope.curve.getPointAt(t));
    } else if (particle.path === 'right') {
      particle.mesh.position.copy(apparatus.rightRope.curve.getPointAt(1 - t));
    } else {
      const angle = t * Math.PI * 2;
      const radius = 1.76;
      particle.mesh.position.set(
        Math.sin(time * 1.7 + particle.offset * 9) * 0.08,
        Math.sin(angle) * radius,
        Math.cos(angle) * radius
      );
    }
  });
}

function updateLabels() {
  if (!ui.toggleLabels.checked) return;

  const widthHalf = window.innerWidth / 2;
  const heightHalf = window.innerHeight / 2;
  const temp = new THREE.Vector3();

  labelAnchors.forEach(item => {
    temp.copy(item.target).project(camera);
    const visible = temp.z < 1;
    item.element.style.display = visible ? 'block' : 'none';
    if (!visible) return;
    item.element.style.left = `${temp.x * widthHalf + widthHalf}px`;
    item.element.style.top = `${-temp.y * heightHalf + heightHalf}px`;
  });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.03);
  if (!paused) updatePhysics(dt);
  controls.update();
  updateLabels();
  renderer.render(scene, camera);
}

function normalizeAngle(angle) {
  let v = angle % (Math.PI * 2);
  if (v < 0) v += Math.PI * 2;
  return v;
}

function buildArrow3D({ length, radius, colorMaterial, direction }) {
  const group = new THREE.Group();
  const shaftLength = length * 0.72;
  const headLength = length * 0.28;

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, shaftLength, 12), colorMaterial);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = shaftLength * 0.5;
  group.add(shaft);

  const head = new THREE.Mesh(new THREE.ConeGeometry(radius * 3.2, headLength, 16), colorMaterial);
  head.rotation.x = Math.PI / 2;
  head.position.z = shaftLength + headLength * 0.5;
  group.add(head);

  const q = new THREE.Quaternion();
  q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction.clone().normalize());
  group.quaternion.copy(q);
  return group;
}

function createTextBadge(text, fg, bg) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.beginPath();
  roundRect(ctx, 4, 4, 120, 56, 14);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.font = '700 30px Inter';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 33);
  const tex = new THREE.CanvasTexture(canvas);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
  return new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.48), mat);
}

function createBatteryTopTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#d54040');
  grad.addColorStop(1, '#a11f1f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 60px Inter';
  ctx.fillText('TOSHIBA', 28, 92);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '700 30px Inter';
  ctx.fillText('HEAVY DUTY', 32, 150);
  ctx.font = '700 28px Inter';
  ctx.fillText('9V BATTERY', 320, 210);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, 484, 228);
  return new THREE.CanvasTexture(canvas);
}

function createBatterySideTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#141920';
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = '#d53b3b';
  ctx.fillRect(0, 0, 118, 256);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 72px Inter';
  ctx.fillText('9V', 22, 98);
  ctx.fillStyle = '#c7d7e6';
  ctx.font = '700 28px Inter';
  ctx.fillText('Visualización de Lorentz', 146, 92);
  ctx.font = '600 23px Inter';
  ctx.fillText('Corriente continua didáctica', 146, 138);
  ctx.fillText('Modelo escolar mejorado', 146, 176);
  return new THREE.CanvasTexture(canvas);
}

function createFerriteTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#525960');
  grad.addColorStop(0.5, '#3f454b');
  grad.addColorStop(1, '#5e646b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const s = 0.6 + Math.random() * 2.4;
    const a = 0.03 + Math.random() * 0.08;
    const c = 45 + Math.floor(Math.random() * 55);
    ctx.fillStyle = `rgba(${c}, ${c}, ${c}, ${a})`;
    ctx.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 260; i++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.015 + Math.random() * 0.03})`;
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    const y = Math.random() * 512;
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) {
      ctx.lineTo(x, y + Math.sin(x * 0.06 + i) * (1 + Math.random() * 2));
    }
    ctx.stroke();
  }
  return new THREE.CanvasTexture(canvas);
}

function createSupportStickerTexture(side) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(230,240,248,0.95)';
  roundRect(ctx, 4, 4, 248, 88, 16);
  ctx.fill();
  ctx.fillStyle = '#215178';
  ctx.font = '700 34px Inter';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`Soporte ${side}`, 128, 48);
  return new THREE.CanvasTexture(canvas);
}

function createWoodTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const base = ctx.createLinearGradient(0, 0, 0, 512);
  base.addColorStop(0, '#7d4e2a');
  base.addColorStop(1, '#5a341b');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 1024, 512);

  for (let i = 0; i < 26; i++) {
    const y = i * 22 + Math.random() * 18;
    ctx.strokeStyle = `rgba(52, 26, 10, ${0.08 + Math.random() * 0.12})`;
    ctx.lineWidth = 2 + Math.random() * 5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 64) {
      ctx.lineTo(x, y + Math.sin(x * 0.015 + i) * 6 + (Math.random() - 0.5) * 8);
    }
    ctx.stroke();
  }

  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 512;
    const a = 0.02 + Math.random() * 0.06;
    ctx.fillStyle = `rgba(255, 214, 176, ${a})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  return new THREE.CanvasTexture(canvas);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
