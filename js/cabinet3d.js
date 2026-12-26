import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { frame, layout } from './config.js?v=2.3';
import { materials, painted } from './textures.js?v=2.3';

const { PI, sin, cos } = Math;
const V = THREE.Vector3;
const sides = [-1, 1];
const solid = (color, metalness = 0, roughness = 0.86) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness });
const chrome = solid(0xd8dce0, 0.91, 0.21);
const steel = solid(0xadb1af, 0.77, 0.37);
const dark = solid(0x282726);
const black = solid(0x141413);
const gasket = new THREE.MeshStandardMaterial({ color: 0xe3f1ed, transparent: true, opacity: 0.52 });
const lip = solid(0xe4dfd5, 0, 0.78);

function add(parent, child, x = 0, y = 0, z = 0) {
  child.position.set(x, y, z);
  parent.add(child);
  return child;
}

function mesh(parent, geo, mat, x, y, z) {
  const obj = new THREE.Mesh(geo, mat);
  obj.castShadow = Array.isArray(mat) ? !mat.every(m => m.transparent) : !mat.transparent;
  obj.receiveShadow = true;
  return add(parent, obj, x, y, z);
}

function box(parent, mat, w, h, d, x, y, z) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const list = Array.isArray(mat) ? mat : [mat];
  if (list.some(m => m.isMeshPhysicalMaterial || m === lip || m.roughnessMap || m.map)) {
    // 6 faces × 4 vertices each; map UVs to real centimeters to avoid stretching.
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const face = Math.floor(i / 4);
      const uScale = face < 2 ? d : w;
      const vScale = face === 2 || face === 3 ? d : h;
      uv.setXY(i, uv.getX(i) * uScale / 112, uv.getY(i) * vScale / 112);
    }
    uv.needsUpdate = true;
  }
  return mesh(parent, geo, mat, x, y, z);
}

function plane(parent, mat, w, h, x, y, z) {
  const p = mesh(parent, new THREE.PlaneGeometry(w, h), mat, x, y, z);
  p.castShadow = false;
  return p;
}

function cylinder(parent, mat, radius, height, x, y, z, axis = 'y') {
  const c = mesh(parent, new THREE.CylinderGeometry(radius, radius, height, 32), mat, x, y, z);
  if (axis === 'z') c.rotation.x = PI / 2;
  if (axis === 'x') c.rotation.z = PI / 2;
  return c;
}

function tube(parent, mat, points, r) {
  const path = new THREE.CatmullRomCurve3(points.map(p => new V(...p)));
  return mesh(parent, new THREE.TubeGeometry(path, 15, r, 6), mat);
}

function reflector(width, height, size, color) {
  const obj = new Reflector(new THREE.PlaneGeometry(width, height), {
    textureWidth: size, textureHeight: size, color, clipBias: 0.001, multisample: 0
  });
  const render = obj.onBeforeRender;
  obj.onBeforeRender = function (renderer, scene, camera, ...args) {
    const others = [];
    scene.traverseVisible(other => {
      if (other.isReflector && other !== obj) others.push(other);
    });
    for (const other of others) other.visible = false;
    try { render.call(obj, renderer, scene, camera, ...args); }
    finally { for (const other of others) other.visible = true; }
  };
  return obj;
}

// Soft rectangular contact shadow (replaces circular sticker blobs).
const rectContactTex = painted(256, (ctx, n) => {
  ctx.clearRect(0, 0, n, n);
  for (const [blur, alpha] of [[20, 0.42], [8, 0.56], [3, 0.72]]) {
    ctx.filter = `blur(${blur}px)`;
    ctx.fillStyle = `rgba(18,12,7,${alpha})`;
    ctx.fillRect(36, 36, n - 72, n - 72);
  }
});

// Vertical linear fade for wall/floor architectural AO and shelf underside contact shadow.
const linearAoTex = painted(128, (ctx, n) => {
  const g = ctx.createLinearGradient(0, 0, 0, n);
  g.addColorStop(0, 'rgba(20, 14, 9, 0.65)');
  g.addColorStop(0.35, 'rgba(20, 14, 9, 0.24)');
  g.addColorStop(1, 'rgba(20, 14, 9, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, n, n);
});

const floorSpillTex = painted(256, (ctx, n) => {
  const g = ctx.createRadialGradient(n / 2, n * 0.2, 8, n / 2, n * 0.5, n * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0.52)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.18)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, n, n);
});

function contactShadow(parent, w, d, x, y, z, opacity) {
  const mat = new THREE.MeshBasicMaterial({
    map: rectContactTex, transparent: true, depthWrite: false, opacity
  });
  const p = plane(parent, mat, w, d, x, y, z);
  p.rotation.x = -PI / 2;
  p.renderOrder = -2;
  return p;
}

// Indoor olive branches, with the leaves batched in a single draw.
function plant(parent) {
  const group = add(parent, new THREE.Group());
  const wood = solid(0x60432a), clay = solid(0xc9b49c);
  mesh(group, new THREE.CylinderGeometry(15, 11, 30, 48), clay, 0, 15, 0);
  cylinder(group, dark, 14.2, 0.6, 0, 30, 0);
  contactShadow(group, 34, 34, 0, 0.08, 0, 0.34);
  let seed = 49;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const leaves = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 4), solid(0xffffff), 640);
  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    const a = i * 2, h = 96 + random() * 52;
    const x = cos(a) * 13, z = sin(a) * 11;
    tube(group, wood, [[0, 29, 0], [x * 0.3, 58, z * 0.25], [x, h * 0.8, z], [x * 1.25, h, z]], 0.68);
    for (let j = 0; j < 8; j++) {
      const f = 0.47 + j * 0.065, b = a + j * 2.4, len = random() * 16 + 7;
      const start = new V(x * f, h * f, z * f), tip = new V(x + cos(b) * len, h * f + 19, z + sin(b) * len);
      tube(group, wood, [start.toArray(), tip.toArray()], 0.21);
      for (let k = 0; k < 20; k++) {
        dummy.position.lerpVectors(start, tip, 0.4 + 0.7 * random());
        dummy.position.add(new V(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(13));
        dummy.rotation.set(random() * 3, random() * PI, random() * 1.7 - 0.65);
        dummy.scale.set(3 + random() * 3, 0.18, 1.1 + random());
        dummy.updateMatrix();
        leaves.setMatrixAt(idx, dummy.matrix);
        leaves.setColorAt(idx++, new THREE.Color().setHSL(0.195 + random() * 0.075, 0.28 + random() * 0.25, 0.16 + random() * 0.23));
      }
    }
  }
  leaves.castShadow = true;
  group.add(leaves);
  return group;
}

function room(scene, m, size) {
  const floor = plane(scene, m.floor, 1600, 1600, 0, 0, 0);
  floor.rotation.x = -PI / 2;

  const reflection = add(scene, reflector(1600, 1600, size, 0xcac6be), 0, 0.025, 0);
  reflection.rotation.x = -PI / 2;
  reflection.material.transparent = true;
  reflection.material.depthWrite = false;
  reflection.material.fragmentShader = reflection.material.fragmentShader.replace(
    'color ), 1.0 );', 'color ), 0.12 );');
  reflection.renderOrder = -5;

  const wallGroup = add(scene, new THREE.Group());
  plane(wallGroup, m.wall, 1200, 330, 0, 165, -47);
  box(wallGroup, lip, 1200, 7, 1.2, 0, 3.5, -46.4);
  // Subtle floor-to-baseboard AO strip along rear wall (replaces fake circular wallShade).
  const rearAo = plane(wallGroup, new THREE.MeshBasicMaterial({
    map: linearAoTex, transparent: true, depthWrite: false, opacity: 0.22
  }), 1200, 18, 0, 0.06, -37.5);
  rearAo.rotation.x = -PI / 2;

  // Right architectural return wall so room feels enclosed like a real interior.
  const rightWall = add(scene, new THREE.Group());
  const rwPlane = plane(rightWall, m.wall, 1100, 330, 0, 165, 0);
  rwPlane.rotation.y = -PI / 2;
  const rwBase = box(rightWall, lip, 1.2, 7, 1100, -0.6, 3.5, 0);
  rwBase.castShadow = false;
  const rwAo = plane(rightWall, new THREE.MeshBasicMaterial({
    map: linearAoTex, transparent: true, depthWrite: false, opacity: 0.20
  }), 1100, 18, -9.5, 0.06, 0);
  rwAo.rotation.set(-PI / 2, 0, -PI / 2);

  const ceiling = plane(scene, new THREE.MeshStandardMaterial({ color: 0xfbf7ef, roughness: 0.92, transparent: true }), 1200, 1200, 0, 330, 0);
  ceiling.rotation.x = PI / 2;

  const tree = plant(scene);
  const art = add(wallGroup, new THREE.Group());
  box(art, solid(0x795538), 88, 102, 3, 0, 0, -44.7);
  box(art, solid(0xf9f5e9), 86.3, 100.3, 1, 0, 0, -43.4);
  const drawing = painted(512, (ctx, n) => {
    ctx.fillStyle = '#ddd1ba'; ctx.fillRect(0, 0, n, n);
    ctx.fillStyle = '#a2603c'; ctx.beginPath(); ctx.arc(183, 194, 112, 0, PI * 2); ctx.fill();
    for (const [y, c] of [[235, '#b29e7e'], [298, '#716c58'], [374, '#37392e']]) {
      ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(0, y + 76);
      ctx.bezierCurveTo(210, y - 104, 305, y + 155, n, y - 41);
      ctx.lineTo(n, n); ctx.lineTo(0, n); ctx.fill();
    }
  });
  plane(art, new THREE.MeshStandardMaterial({ map: drawing, roughness: 0.85 }), 72, 85, 0, 0, -42.86);

  const props = new Map();
  function install(root, names) {
    for (const name of names) {
      const prop = root.getObjectByName(name);
      prop.scale.setScalar(100);
      prop.rotation.y = PI;
      prop.traverse(child => {
        if (child.isMesh) child.castShadow = child.receiveShadow = true;
      });
      const bounds = new THREE.Box3().setFromObject(prop, true);
      const sz = bounds.getSize(new V());
      const footprint = add(scene, new THREE.Group());
      add(footprint, prop, -bounds.getCenter(new V()).x, -bounds.min.y, -bounds.getCenter(new V()).z);
      if (name !== 'woven_rug') {
        contactShadow(footprint, sz.x + 6, sz.z + 6, 0, 0.08, 0, 0.24);
      }
      props.set(name, { footprint, size: sz });
    }
  }

  let sideWallX = 240;
  function position(s) {
    const r = s.width / 2;
    const living = s.room === 'living';
    sideWallX = r + (s.room === 'bedroom' ? 245 : 225);
    rightWall.position.set(sideWallX, 0, 480);

    tree.visible = art.visible = living;
    tree.position.set(r + 27, 0, -14);
    art.position.set(-r - 95, 159, 0);

    const places = living ? {
      tv_console: [r + 136, 0, -22], sofa_group: [-r - 148, 0, 2], coffee_table: [-r - 99, 1.1, 118],
      woven_rug: [-r - 129, 0, 144]
    } : s.room === 'bedroom' ? {
      desk_set: [-r - 90, 0, -11], desk_chair: [-r - 85, 0, 56],
      nightstand: [r + 41, 0, -22], bed_set: [r + 151, 0, 66]
    } : {};
    for (const [name, item] of props) {
      item.active = !!places[name];
      if (item.active) item.footprint.position.set(...places[name]);
    }
  }

  function visibility(camera, s) {
    wallGroup.visible = camera.position.z > -45;
    rightWall.visible = camera.position.x < sideWallX - 6;
    ceiling.material.opacity = THREE.MathUtils.clamp((330 - camera.position.y) / 55, 0, 1);
    ceiling.visible = ceiling.material.opacity > 0;
    const direction = camera.getWorldDirection(new V());
    const right = new V().crossVectors(direction, camera.up).normalize();
    function blocks(pos, w, d) {
      const across = Math.abs(pos.dot(right)) - (w * Math.abs(right.x) + d * Math.abs(right.z)) / 2;
      return pos.dot(direction) < -15 && across < s.width / 2 * Math.abs(right.x) + 20 * Math.abs(right.z) + 3;
    }
    tree.visible = s.room === 'living' && !blocks(tree.position, 40, 38);
    for (const { active, footprint, size: sz } of props.values()) {
      footprint.visible = active && (sz.y < 2 || !blocks(footprint.position, sz.x, sz.z));
    }
  }

  return { install, position, visibility, reflection };
}

// 9 cm hollow open-top canopy: raw plywood visible from above, matching Boying film visible from below!
function canopy(group, m, s, data, finish, lamp) {
  const { top, lamps } = data, r = s.width / 2;
  const well = add(group, new THREE.Group(), 0, top, 0);
  for (const sign of sides) {
    box(well, m.raw, s.width, 9, 1.5, 0, 4.5, sign * 19.25);
    if (sign === 1) {
      box(well, finish, s.width, 9, 0.035, 0, 4.5, 20.018);
    } else {
      for (const side of sides) box(well, finish, frame.post, 9, 0.035, side * (r - frame.post / 2), 4.5, -20.018);
    }
    box(well, m.raw, 1.5, 9, 37, sign * (r - 0.75), 4.5, 0);
    box(well, finish, 0.035, 9, 40, sign * (r + 0.018), 4.5, 0);
  }
  const shape = new THREE.Shape();
  shape.moveTo(-r + 1.5, -18.5);
  shape.lineTo(r - 1.5, -18.5);
  shape.lineTo(r - 1.5, 18.5);
  shape.lineTo(-r + 1.5, 18.5);
  shape.closePath();

  for (const x of lamps) {
    const hole = new THREE.Path();
    hole.absarc(x, 0, 4.3, 0, 2 * PI, true);
    shape.holes.push(hole);
    cylinder(well, steel, 4.8, 0.38, x, -0.18, 0);
    cylinder(well, lamp, 4.13, 0.12, x, -0.42, 0);
    cylinder(well, steel, 4.1, 2.3, x, 1, 0);
    for (let i = -5; i <= 5; i++) box(well, steel, 0.24, 2.6, Math.sqrt(16 - (i * 0.72) ** 2) * 2, x + i * 0.72, 3.4, 0);
    for (const sign of sides) {
      tube(well, chrome, [[x + sign * 4, 2, 0], [x + sign * 5, 3, 0], [x + sign * 6.5, 1.45, 0], [x + sign * 7.2, 1.4, 0]], 0.13);
    }
    tube(well, black, [[x, 2, -3], [x - 1, 3, -7], [x + 3, 2, -11], [x, 1.7, -14], [0, 1.8, -15]], 0.19);
  }
  box(well, lip, 10, 2, 4, 0, 2.5, -14.5);

  const rawGeo = new THREE.ExtrudeGeometry(shape, { depth: 1.4, bevelEnabled: false, curveSegments: 32 });
  const ruv = rawGeo.attributes.uv;
  for (let i = 0; i < ruv.count; i++) ruv.setXY(i, ruv.getX(i) / 90, ruv.getY(i) / 90);
  ruv.needsUpdate = true;
  mesh(well, rawGeo, m.raw, 0, 0, 0).rotation.x = -PI / 2;

  // Laminated underside ceiling facing -Y into the cabinet interior (visible when looking up from below).
  const underGeo = new THREE.ShapeGeometry(shape, 32);
  const uuv = underGeo.attributes.uv;
  for (let i = 0; i < uuv.count; i++) uuv.setXY(i, uuv.getX(i) / 112, uuv.getY(i) / 112);
  uuv.needsUpdate = true;
  const underMesh = mesh(well, underGeo, finish, 0, -0.02, 0);
  underMesh.rotation.x = PI / 2;
  underMesh.castShadow = false;
}

function shelving(group, m, s, data, edgeMat) {
  const { bottom, top, clear, pitch, thickness } = data;
  const width = s.width - 7, h = top - bottom, heavy = s.support === 'steel';
  const points = [];
  for (const side of sides) for (const front of sides) {
    const x = side * width / 2, z = front * 15.3;
    if (heavy) {
      box(group, dark, 0.12, h, 2.4, x, (bottom + top) / 2, z);
      box(group, steel, 0.15, h, 2.15, x - side * 0.04, (bottom + top) / 2, z);
    }
    for (let y = bottom + 2; y < top - 1; y += heavy ? 2.5 : 3.2) points.push([x - side * (heavy ? 0.122 : 0.012), y, z]);
    for (let i = 0; i < s.shelves; i++) {
      const y = bottom + clear + i * pitch;
      if (heavy) {
        box(group, chrome, 2.7, 1.6, 1.6, x - side * 1.35, y - 1.26, z);
        cylinder(group, gasket, 1.26, 0.46, x - side * 1.65, y - 0.23, z);
      } else {
        cylinder(group, chrome, 0.41, 1.6, x - side * 0.8, y - 0.5, z, 'x');
        cylinder(group, gasket, 0.5, 1.15, x - side * 0.99, y - 0.5, z, 'x');
      }
    }
  }
  const slots = new THREE.InstancedMesh(heavy ? new THREE.BoxGeometry(0.02, 1.4, 0.65)
    : new THREE.CylinderGeometry(0.19, 0.19, 0.025, 10).rotateZ(PI / 2), dark, points.length);
  points.forEach((p, i) => slots.setMatrixAt(i, new THREE.Matrix4().makeTranslation(...p)));
  group.add(slots);

  const shelfAoMat = s.back === 'film' ? new THREE.MeshBasicMaterial({
    map: linearAoTex, transparent: true, depthWrite: false, opacity: 0.16
  }) : null;

  for (let i = 0; i < s.shelves; i++) {
    const y = bottom + clear + pitch * i + thickness / 2;
    box(group, m.shelfGlass, width, thickness, frame.depth - 5, 0, y, 0);
    for (const side of sides) {
      box(group, edgeMat, width, thickness, 0.06, 0, y, side * 17.5);
      box(group, edgeMat, 0.05, thickness, 35, side * width / 2, y, 0);
    }
    if (shelfAoMat) {
      // Strictly clamped inside inner back panel width (width - 0.8 <= s.width - 7.8), never protrudes outside!
      const aoStrip = plane(group, shelfAoMat, width - 0.8, 2.2, 0, y - thickness / 2 - 1.1, -18.08);
      aoStrip.renderOrder = -1;
    }
  }
}

function doorSystem(group, m, s, { bottom, top }, edgeMat) {
  const overlay = s.door === 'overlay', slide = s.door === 'sliding', single = s.width <= 70;
  const opening = s.width - (overlay ? 0.44 : 7.55);
  const width = single ? opening : (opening + (slide ? 3 : -0.26)) / 2;
  const height = top - bottom - (slide ? 3.2 : 0.54);
  const center = (bottom + top) / 2 + (slide ? 0.7 : 0);
  const moving = [], targets = [];
  function lock(parent, x, y, z, clamp) {
    if (clamp) box(parent, chrome, 4.6, 4, 0.9, x, y, z);
    cylinder(parent, chrome, 1.33, 1.1, x, y, z + 0.75, 'z');
    cylinder(parent, steel, 0.93, 0.2, x, y, z + 1.35, 'z');
    box(parent, black, 0.21, 1.2, 0.1, x, y, z + 1.49);
  }
  if (slide) {
    box(group, steel, opening, 1, 2.4, 0, top - 0.5, 18.83);
    box(group, steel, opening, 1.8, 2.4, 0, bottom + 1.15, 18.83);
    for (const z of [17.7, 18.86, 20]) box(group, chrome, opening, 2.5, 0.15, 0, bottom + 1.25, z);
    if (s.lock === 'safety') lock(group, 0, bottom + 1.41, 19.76, false);
  }
  for (const sign of single ? [1] : sides) {
    const z = slide ? 18.84 + sign * 0.57 : overlay ? 20.65 : 19.3;
    const pivot = add(group, new THREE.Group(), sign * opening / 2, center, z);
    const panel = add(pivot, new THREE.Group(), -sign * width / 2, 0, 0);
    const holes = new THREE.Shape();
    const a = width / 2, b = height / 2;
    holes.moveTo(-a, -b); holes.lineTo(a, -b); holes.lineTo(a, b); holes.lineTo(-a, b); holes.closePath();
    for (const end of sides) {
      box(panel, edgeMat, 0.16, height, 0.55, end * a, 0, 0);
      box(panel, edgeMat, width, 0.17, 0.55, 0, end * b, 0);
      if (overlay) {
        const x = sign * (a - 3.3), y = end * (b - 12);
        const hole = new THREE.Path();
        hole.absarc(x, y, 1.2, 0, 2 * PI, true);
        holes.holes.push(hole);
        cylinder(panel, chrome, 1.83, 0.55, x, y, 0.53, 'z');
        cylinder(panel, steel, 1.19, 1.3, x, y, -0.33, 'z');
        cylinder(group, steel, 1.76, 1.1, sign * (s.width / 2 - 3.43), center + y, 16.6, 'x');
        box(panel, chrome, 2, 1.57, 3.45, sign * (a - 3.35), y, -2.36);
      } else if (!slide) {
        box(panel, chrome, 4, 2.1, 0.87, sign * (a - 2.05), end * (b - 1.05), 0);
        box(panel, chrome, 2.65, 1.55, 0.87, -sign * (a - 1.55), b - 0.8, 0);
        if (end === 1) box(group, dark, 2.4, 1.55, 4, sign * (opening / 2 - width + 1.5), top - 0.8, 16.8);
      }
    }
    const pane = mesh(panel, new THREE.ShapeGeometry(holes, 32), m.glass, 0, 0, 0);
    pane.renderOrder = 3;
    targets.push(pane);
    if (!slide && sign === 1 && s.lock === 'safety') lock(panel, -a + 2.65, -b + 2.2, 0.26, true);
    moving.push(t => {
      if (slide) pivot.position.x = sign * (opening / 2 - (width - 4) * t);
      else pivot.rotation.y = sign * t * (overlay ? 1.58 : 1.48);
    });
  }
  return { targets, animate: t => moving.forEach(fn => fn(t)) };
}

// Feathered downlight pool and subtle interior corner AO.
const pool = painted(256, (ctx, n) => {
  for (let y = 0; y < n; y++) {
    const t = y / n, spread = 12 + 132 * t;
    const g = ctx.createLinearGradient(128 - spread, 0, 128 + spread, 0);
    g.addColorStop(0, '#ffffff00'); g.addColorStop(0.5, 'white'); g.addColorStop(1, '#ffffff00');
    ctx.globalAlpha = (1 - t) ** 1.65 * Math.min(t * 14, 1);
    ctx.fillStyle = g; ctx.fillRect(0, y, n, 1);
  }
});

const ao = painted(256, (ctx, n) => {
  for (const [x, y] of [[256, 0], [0, 256]]) {
    const g = ctx.createLinearGradient(0, 0, x, y);
    for (const [k, c] of [[0, '#130e0994'], [0.05, '#130e0938'], [0.22, '#130e0900'], [0.78, '#130e0900'], [0.95, '#130e0934'], [1, '#130e0984']]) g.addColorStop(k, c);
    ctx.fillStyle = g; ctx.fillRect(0, 0, n, n);
  }
});

// Uniform vertical glow for 45-degree frosted LED diffuser strips (no dots or cone hotspots).
const linearStripGlowTex = painted(128, (ctx, n) => {
  const gx = ctx.createLinearGradient(0, 0, n, 0);
  gx.addColorStop(0, 'rgba(255,255,255,0)');
  gx.addColorStop(0.32, 'rgba(255,255,255,0.45)');
  gx.addColorStop(0.5, 'rgba(255,255,255,1)');
  gx.addColorStop(0.68, 'rgba(255,255,255,0.45)');
  gx.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gx;
  ctx.fillRect(0, 0, n, n);

  ctx.globalCompositeOperation = 'destination-in';
  const gy = ctx.createLinearGradient(0, 0, 0, n);
  gy.addColorStop(0, 'rgba(255,255,255,0)');
  gy.addColorStop(0.04, 'rgba(255,255,255,1)');
  gy.addColorStop(0.96, 'rgba(255,255,255,1)');
  gy.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gy;
  ctx.fillRect(0, 0, n, n);
  ctx.globalCompositeOperation = 'source-over';
});

function cabinet(scene, m, s, size) {
  const group = add(scene, new THREE.Group());
  const data = layout(s);
  const { bottom, top, lamps } = data;
  const { post, postDepth, depth, feet, base } = frame;
  const r = s.width / 2, innerW = s.width - 7, h = top - bottom, mid = bottom + h / 2;
  const finish = m.film(s.film);
  const lamp = new THREE.MeshBasicMaterial();
  const wash = new THREE.MeshBasicMaterial({ map: pool, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const rim = new THREE.MeshBasicMaterial({ map: ao, transparent: true, depthWrite: false });
  const floorSpillMat = new THREE.MeshBasicMaterial({
    map: floorSpillTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0
  });
  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0x4b9389, metalness: 0.12, roughness: 0.12, transparent: true, opacity: 0.65, depthWrite: false
  });
  const stripDiffuserMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.35, metalness: 0
  });
  const stripGlowMat = new THREE.MeshBasicMaterial({
    map: linearStripGlowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0
  });

  // 4 bottom corner leveling feet + tight rectangular contact AO directly beneath plinth.
  for (const x of sides) for (const z of sides) {
    cylinder(group, dark, 1.9, feet, x * (r - 4), feet / 2, z * 16);
    box(group, finish, post, h, postDepth, x * (r - post / 2), mid, z * (depth - postDepth) / 2);
  }
  contactShadow(group, s.width + 6, depth + 6, 0, 0.08, 0, 0.44);
  box(group, [finish, finish, finish, finish, finish, m.raw], s.width, base, depth, 0, feet + base / 2, 0);
  for (const side of sides) box(group, finish, post, base, 0.04, side * (r - post / 2), feet + base / 2, -depth / 2 - 0.02);

  // Back panel: interior +Z face has finish (or mirror), exterior -Z rear shows unlaminated raw plywood with ~3.5cm edge wrap from rear posts.
  box(group, [finish, finish, finish, finish, finish, m.raw], innerW, h, 1.7, 0, mid, -19.15);
  if (s.back === 'mirror') add(group, reflector(innerW, h, size, 0xb9b9b9), 0, mid, -18.21);
  plane(group, rim, innerW, h, 0, mid, -18.1);

  for (const side of sides) {
    box(group, m.glass, 0.58, h, 26, side * (r - 0.29), mid, 0);
  }

  const lights = [];
  const areaLights = [];
  const mobile = size <= 1024;
  const washCellW = Math.min(34, (innerW - 2) / lamps.length);
  lamps.forEach((x, idx) => {
    const light = add(group, new THREE.SpotLight(0xffffff, 0, h * 1.9, 0.72, 0.78, 1.45), x, top - 0.8, 0);
    light.target = add(group, new THREE.Object3D(), x, bottom, -4);
    const shouldCast = !mobile || idx === Math.floor(lamps.length / 2);
    if (shouldCast) {
      light.castShadow = true;
      light.shadow.mapSize.set(512, 512);
      light.shadow.camera.near = 2;
      light.shadow.camera.far = h * 1.45;
      light.shadow.bias = -0.00045;
      light.shadow.normalBias = 0.09;
      light.shadow.radius = 3.2;
    }
    lights.push(light);
    const length = Math.min(96, h);
    // Clamp wash width strictly within the inner back panel boundaries so it never bleeds outside.
    const leftEdge = Math.max(-innerW / 2 + 0.5, x - washCellW / 2);
    const rightEdge = Math.min(innerW / 2 - 0.5, x + washCellW / 2);
    const clampedW = Math.max(4, rightEdge - leftEdge);
    plane(group, wash, clampedW, length, (leftEdge + rightEdge) / 2, top - length / 2, -18);
  });

  if (s.strip) {
    for (const side of sides) {
      const bar = add(group, new THREE.Group(), side * (r - 3.35), mid, 12.6);
      bar.rotation.y = side * PI / 4;
      box(bar, steel, 1.35, h - 1, 0.65, 0, 0, 0);
      const diffuser = box(bar, stripDiffuserMat, 0.96, h - 2.4, 0.28, 0, 0, -0.36);
      diffuser.castShadow = false;
      const halo = plane(bar, stripGlowMat, 5.8, h - 2.4, 0, 0, -0.56);
      halo.rotation.y = PI;

      // True linear diffused RectAreaLight aimed 45 degrees inward across shelves & back panel.
      const rect = new THREE.RectAreaLight(0xffffff, 0, 2.4, Math.max(20, h - 4));
      rect.position.set(side * (r - 4.1), mid, 12.2);
      rect.lookAt(0, mid, -6);
      group.add(rect);
      areaLights.push(rect);
    }
  }

  // Subtle floor light spill right in front of the cabinet when lights are ON.
  const floorSpill = plane(group, floorSpillMat, s.width + 24, 68, 0, 0.14, depth / 2 + 28);
  floorSpill.rotation.x = -PI / 2;

  shelving(group, m, s, data, edgeMat);
  canopy(group, m, s, data, finish, lamp);
  const doors = doorSystem(group, m, s, data, edgeMat);

  return {
    ...doors,
    update(t, power, warmth) {
      // Natural CRI-95+ LED color temperatures: 6000K crisp gallery daylight white vs 4500K warm-natural champagne white.
      const color = new THREE.Color(0xe2eeff).lerp(new THREE.Color(0xffe1b8), warmth);
      const coreColor = color.clone().lerp(new THREE.Color(0xffffff), 0.35);
      lamp.color.copy(coreColor).multiplyScalar(0.32 + power * 3.6);
      stripDiffuserMat.color.copy(coreColor);
      stripDiffuserMat.emissive.copy(coreColor);
      stripDiffuserMat.emissiveIntensity = power * 2.1;
      stripGlowMat.color.copy(color);
      stripGlowMat.opacity = power * 0.14;
      wash.color.copy(color);
      wash.opacity = power * 0.16;
      floorSpillMat.color.copy(color);
      floorSpillMat.opacity = power * (s.strip ? 0.22 : 0.12);
      edgeMat.emissive.copy(color);
      edgeMat.emissiveIntensity = power * (s.strip ? 0.22 : 0.08);
      const spotTargetIntensity = Math.min(3400, 3100 / Math.max(1, lamps.length / 2));
      for (const l of lights) {
        l.color.copy(color);
        l.intensity = power * spotTargetIntensity;
      }
      for (const al of areaLights) {
        al.color.copy(color);
        al.intensity = power * 7.2;
      }
      doors.animate(t);
    },
    dispose() {
      group.removeFromParent();
      group.traverse(o => {
        o.geometry?.dispose();
        if (o.isReflector) o.dispose();
        if (o.isInstancedMesh) o.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const mat of mats) {
          if (mat?.map === rectContactTex || mat?.map === linearAoTex) mat.dispose();
        }
      });
      lamp.dispose(); wash.dispose(); rim.dispose(); floorSpillMat.dispose(); edgeMat.dispose();
      stripDiffuserMat.dispose(); stripGlowMat.dispose();
    }
  };
}

export async function createStage(canvas, initial, onDoor) {
  RectAreaLightUniformsLib.init();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.88;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeae5dc);
  const camera = new THREE.PerspectiveCamera(31, 1, 1, 2500);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minPolarAngle = 0.09;
  controls.maxPolarAngle = PI * 0.598;
  controls.enableDamping = true;
  controls.dampingFactor = 0.13;
  camera.position.set(-0.29, 0.08, 1);

  const timer = new THREE.Timer();
  timer.connect(document);
  let dirty = true;
  const invalidate = () => { dirty = true; };
  controls.addEventListener('change', invalidate);

  const m = materials(invalidate);
  const env = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env, 0.04).texture;
  scene.environmentIntensity = 0.20;
  pmrem.dispose(); env.dispose();

  // Balanced side-angled natural daylight so interior cabinet 4500K/6000K lighting remains distinct.
  const sun = add(scene, new THREE.DirectionalLight(0xfff6eb, 1.55), -270, 285, 130);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 270, bottom: -220, near: 20, far: 860 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00018;
  sun.shadow.normalBias = 0.14;
  sun.shadow.radius = 2.5;

  scene.add(new THREE.HemisphereLight(0xf5f4f0, 0x7d756b, 0.30));
  const floorBounce = add(scene, new THREE.PointLight(0xd8c3aa, 26, 360, 1.8), -30, 18, 95);
  floorBounce.castShadow = false;

  const coarse = matchMedia('(pointer: coarse)');
  const mobile = () => coarse.matches || innerWidth <= 1024;
  const resolution = () => mobile() ? 1024 : 2048;
  const roomSet = room(scene, m, resolution());

  let model, state, composer, low, fitDistance;
  let door = Number(initial.open), power = Number(initial.lights), warmth = Number(initial.temp === '4500');
  const loader = new GLTFLoader();
  const refs = {};
  const ruler = document.querySelector('#ruler');
  const alert = document.querySelector('#scaleAlert');

  function placeRef() {
    for (const ref of Object.values(refs)) ref.visible = false;
    const ref = refs[state.ref];
    alert.hidden = true;
    if (!ref) return;
    const { bottom, pitch, clear } = layout(state);
    ref.visible = true;
    ref.scale.setScalar(1);
    const size = new THREE.Box3().setFromObject(ref, true).getSize(new V());
    const scale = Math.min(1, (clear - 0.55) / size.y);
    ref.scale.setScalar(scale);
    ref.position.set(0, bottom + pitch * Math.ceil(state.shelves / 2), 0);
    if (scale < 1) {
      alert.hidden = false;
      alert.textContent = '單格淨高不足，參考物已縮至原比例的 ' + Math.floor(scale * 100) + '%。可減少層板或增加總高。';
    }
  }

  function fit(reset = false) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const zoom = fitDistance && !reset ? controls.getDistance() / fitDistance : 1;
    const orientation = camera.position.clone().sub(controls.target).normalize();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const margin = THREE.MathUtils.clamp(1 - 154 / h, 0.58, 0.82);
    const span = Math.max(state.height / margin, (state.width + 27) / (0.82 * camera.aspect));
    fitDistance = span / (2 * Math.tan(camera.fov * PI / 360)) + 20;
    controls.minDistance = 65;
    controls.maxDistance = fitDistance * 1.85;
    controls.target.set(0, state.height * 0.49, 0);
    camera.position.copy(controls.target).addScaledVector(orientation, fitDistance * zoom);
    controls.update();
    invalidate();
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const change = low !== mobile();
    low = mobile();
    const dpr = Math.min(devicePixelRatio, low ? 1.5 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    if (change) {
      if (composer) {
        composer.passes.forEach(p => p.dispose());
        composer.dispose();
        composer = null;
      }
      const size = resolution();
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      roomSet.reflection.getRenderTarget().setSize(size, size);
      if (!low) {
        const target = new THREE.WebGLRenderTarget(w * dpr, h * dpr, { samples: 4, type: THREE.HalfFloatType });
        composer = new EffectComposer(renderer, target);
        composer.addPass(new RenderPass(scene, camera));
        composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.14, 0.28, 0.92));
        composer.addPass(new OutputPass());
      }
      if (model && state.back === 'mirror') rebuild();
    }
    if (composer) { composer.setPixelRatio(dpr); composer.setSize(w, h); }
    fit();
  }

  function rebuild() {
    model?.dispose();
    model = cabinet(scene, m, state, resolution());
    model.update(door, power, warmth);
  }

  function set(next) {
    const prev = state;
    state = { ...next };
    const changed = key => !prev || prev[key] !== state[key];
    if (['width', 'height', 'shelves', 'film', 'door', 'lock', 'support', 'glass', 'back', 'strip'].some(changed)) rebuild();
    if (changed('room') || changed('width')) roomSet.position(state);
    if (['width', 'height', 'shelves', 'glass', 'ref'].some(changed)) placeRef();
    if (changed('height') || changed('width')) fit();
    invalidate();
  }

  function draw() {
    if (!canvas.clientWidth) return;
    roomSet.visibility(camera, state);
    const { bottom, pitch, clear } = layout(state);
    const x = state.width / 2 + 4;
    const y = bottom + Math.floor(state.shelves / 2) * pitch;
    const p = new V(x, y + clear, 20).project(camera), q = new V(x, y, 20).project(camera);
    ruler.style.left = Math.max(8, Math.min((p.x + 1) * canvas.clientWidth / 2, canvas.clientWidth - 157)) + 'px';
    ruler.style.top = (1 - p.y) * canvas.clientHeight / 2 + 'px';
    ruler.style.height = Math.abs(q.y - p.y) * canvas.clientHeight / 2 + 'px';
    if (composer) composer.render();
    else renderer.render(scene, camera);
    dirty = false;
  }

  const ray = new THREE.Raycaster();
  let start;
  function hit(e) {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera({ x: 2 * (e.clientX - rect.left) / rect.width - 1, y: 1 - 2 * (e.clientY - rect.top) / rect.height }, camera);
    return ray.intersectObjects(model.targets, false).length > 0;
  }
  canvas.addEventListener('pointerdown', e => {
    start = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null;
  });
  canvas.addEventListener('pointermove', e => {
    if (start && Math.hypot(start[0] - e.clientX, start[1] - e.clientY) > 5) start = null;
    if (!e.buttons) canvas.style.cursor = hit(e) ? 'pointer' : 'grab';
  });
  canvas.addEventListener('pointercancel', () => start = null);
  canvas.addEventListener('pointerup', e => {
    if (start && Math.hypot(start[0] - e.clientX, start[1] - e.clientY) < 6 && hit(e)) onDoor();
    start = null;
  });
  canvas.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onDoor(); }
  });

  set(initial);
  resize();
  new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);
  coarse.addEventListener('change', resize);

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  renderer.setAnimationLoop(() => {
    timer.update();
    if (!canvas.clientWidth) return;
    controls.update();
    const dt = timer.getDelta();
    function step(value, goal) {
      if (value === goal) return goal;
      dirty = true;
      return reduce.matches || Math.abs(goal - value) < 0.001 ? goal : THREE.MathUtils.damp(value, goal, 7, Math.min(dt, 0.1));
    }
    door = step(door, Number(state.open));
    power = step(power, Number(state.lights));
    warmth = step(warmth, Number(state.temp === '4500'));
    if (dirty) {
      model.update(door, power, warmth);
      draw();
    }
  });

  await Promise.all([
    ['living_room_props', ['tv_console', 'sofa_group', 'coffee_table', 'woven_rug']],
    ['bedroom_props', ['desk_set', 'desk_chair', 'nightstand', 'bed_set']],
    ['scale_refs', ['figure_1_6', 'statue_1_4']]
  ].map(async ([file, names]) => {
    const { scene: root } = await loader.loadAsync('assets/models/' + file + '.glb');
    if (file === 'scale_refs') {
      for (const name of names) {
        const ref = root.getObjectByName(name);
        ref.scale.setScalar(100);
        ref.rotation.y = PI;
        ref.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
        const bounds = new THREE.Box3().setFromObject(ref, true);
        const center = bounds.getCenter(new V());
        refs[name] = add(scene, new THREE.Group());
        add(refs[name], ref, -center.x, -bounds.min.y, -center.z);
        placeRef();
      }
    } else {
      roomSet.install(root, names);
      roomSet.position(state);
    }
    invalidate();
  }));

  return {
    set,
    photo: m.photo,
    capture() {
      door = Number(state.open);
      power = Number(state.lights);
      warmth = Number(state.temp === '4500');
      model.update(door, power, warmth);
      draw();
      return canvas;
    }
  };
}
