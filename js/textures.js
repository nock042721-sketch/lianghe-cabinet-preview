import * as THREE from 'three';
import { films } from './config.js?v=2.3';

export function painted(size, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d'), size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function materials(invalidate) {
  const loader = new THREE.TextureLoader();
  const maps = new Map(), finishes = new Map();

  function load(name, channel, repeats = [1, 1], rotateVertical = false) {
    const key = `${name}_${channel}${rotateVertical ? '_rot' : ''}`;
    if (!maps.has(key)) {
      const tex = loader.load('assets/pbr/' + name + '_' + channel + '.jpg', invalidate);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(...repeats);
      tex.anisotropy = 8;
      if (rotateVertical) {
        tex.center.set(0.5, 0.5);
        tex.rotation = Math.PI / 2;
      }
      if (channel === 'albedo') tex.colorSpace = THREE.SRGBColorSpace;
      maps.set(key, tex);
    }
    return maps.get(key);
  }

  function pbr(name, strength, repeats = [1, 1], rotateVertical = false) {
    return {
      normalMap: load(name, 'normal', repeats, rotateVertical),
      normalScale: new THREE.Vector2(strength, strength),
      roughnessMap: load(name, 'roughness', repeats, rotateVertical),
    };
  }

  function film(id) {
    if (!finishes.has(id)) {
      const item = films.find(f => f.id === id);
      const isWood = id === 'wood-oak' || id === 'wood-walnut';
      const isConcrete = id === 'classic';
      const roughName = isConcrete ? 'film_concrete' : 'film_frosted';
      const normalName = item.map || 'film_frosted';
      const normalStrength = isConcrete || isWood ? 0.28 : 0.18;

      const mat = new THREE.MeshPhysicalMaterial({
        normalMap: load(normalName, 'normal', [1, 1], isWood),
        normalScale: new THREE.Vector2(normalStrength, normalStrength),
        roughnessMap: load(roughName, 'roughness', [1, 1], false),
        map: item.map ? load(item.map, 'albedo', [1, 1], isWood) : null,
        color: item.color || '#ffffff',
        metalness: 0,
        clearcoat: 0,
        roughness: 1.0,
        specularIntensity: 0.22,
        sheen: 0.22,
        sheenColor: new THREE.Color(item.color || '#e8e5de'),
        sheenRoughness: 0.88,
        envMapIntensity: 0.42,
      });
      finishes.set(id, mat);
    }
    return finishes.get(id);
  }

  let revision = 0;
  async function photo(file) {
    const request = ++revision;
    let map = null;
    if (file) {
      const url = URL.createObjectURL(file);
      try {
        map = await loader.loadAsync(url);
        map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.anisotropy = 8;
      } finally { URL.revokeObjectURL(url); }
    }
    if (request !== revision) { map?.dispose(); return; }
    const mat = film('custom');
    mat.map?.dispose();
    mat.map = map;
    mat.needsUpdate = true;
    invalidate();
  }

  const raw = new THREE.MeshStandardMaterial({
    map: load('raw_plywood', 'albedo'),
    normalMap: load('raw_plywood', 'normal'),
    normalScale: new THREE.Vector2(0.24, 0.24),
    roughness: 0.9,
    envMapIntensity: 0.35,
  });

  const floor = new THREE.MeshStandardMaterial({
    map: load('wood_floor', 'albedo', [5, 5]),
    ...pbr('wood_floor', 0.36, [5, 5]),
    roughness: 0.88,
    envMapIntensity: 0.35,
  });

  // Real matte architectural cement plaster wall; all light & shadows come from real 3D lights.
  const wall = new THREE.MeshStandardMaterial({
    color: 0xeae5dc,
    normalMap: load('micro_cement', 'normal', [5, 2.5]),
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: load('micro_cement', 'roughness', [5, 2.5]),
    roughness: 0.93,
    envMapIntensity: 0.32,
  });
  wall.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      roughnessFactor = mix(0.85, 0.94, roughnessFactor);`
    );
  };

  // Crystal-clear architectural glass with genuine Fresnel reflections and zero hazy pass artifacts.
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xf4fffd,
    transparent: true,
    opacity: 0.11,
    roughness: 0.035,
    metalness: 0.04,
    ior: 1.52,
    reflectivity: 0.96,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    specularIntensity: 1.0,
    specularColor: new THREE.Color(0xffffff),
    envMapIntensity: 1.75,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  const shelfGlass = glass.clone();
  shelfGlass.color = new THREE.Color(0xe6f7f3);
  shelfGlass.opacity = 0.17;
  shelfGlass.envMapIntensity = 1.6;

  return { film, photo, raw, floor, wall, glass, shelfGlass };
}
