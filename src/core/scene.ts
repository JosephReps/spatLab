// src/core/scene.ts
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

export const SCENE_CONST = {
  background: 0xffffff,

  camera: {
    fov: 70,
    near: 1,
    far: 100000,
    position: new THREE.Vector3(200, 250, 1000),
  },

  lighting: {
    ambientColor: 0xffffff,
    ambientIntensity: 2.2,
    sunColor: 0xffffff,
    sunIntensity: 1.6,
    sunPosition: new THREE.Vector3(200, 300, 150),
  },

  shadows: {
    mapSize: 1024,
    camNear: 50,
    camFar: 2000,
    camBounds: 1200,
  },

  floor: {
    planeWidth: 2000,
    y: -1,
    shadowOpacity: 0.2,
  },

  controls: {
    enableDamping: true,
    dampingFactor: 0.2,
  },
};

export type SceneBundle = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
};

export function createSceneBundle(canvas: HTMLCanvasElement): SceneBundle {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SCENE_CONST.background);

  const camera = new THREE.PerspectiveCamera(
    SCENE_CONST.camera.fov,
    window.innerWidth / window.innerHeight,
    SCENE_CONST.camera.near,
    SCENE_CONST.camera.far
  );
  camera.position.copy(SCENE_CONST.camera.position);
  camera.lookAt(0, 0, 0);
  scene.add(camera);

  // lights
  scene.add(new THREE.AmbientLight(
    SCENE_CONST.lighting.ambientColor,
    SCENE_CONST.lighting.ambientIntensity
  ));

  const sun = new THREE.DirectionalLight(
    SCENE_CONST.lighting.sunColor,
    SCENE_CONST.lighting.sunIntensity
  );
  sun.position.copy(SCENE_CONST.lighting.sunPosition);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SCENE_CONST.shadows.mapSize, SCENE_CONST.shadows.mapSize);
  sun.shadow.camera.near = SCENE_CONST.shadows.camNear;
  sun.shadow.camera.far = SCENE_CONST.shadows.camFar;
  sun.shadow.camera.left = -SCENE_CONST.shadows.camBounds;
  sun.shadow.camera.right = SCENE_CONST.shadows.camBounds;
  sun.shadow.camera.top = SCENE_CONST.shadows.camBounds;
  sun.shadow.camera.bottom = -SCENE_CONST.shadows.camBounds;
  scene.add(sun);

  // floor (shadow catcher)
  const planeGeo = new THREE.PlaneGeometry(
    SCENE_CONST.floor.planeWidth,
    SCENE_CONST.floor.planeWidth
  );
  planeGeo.rotateX(-Math.PI / 2);
  const planeMat = new THREE.ShadowMaterial({ color: 0x000000, opacity: SCENE_CONST.floor.shadowOpacity });
  const floor = new THREE.Mesh(planeGeo, planeMat);
  floor.position.y = SCENE_CONST.floor.y;
  floor.receiveShadow = true;
  scene.add(floor);

  // Visible ground grid (XZ plane)
    const grid = new THREE.GridHelper(
    2000,   // size
    50,     // divisions
    0xeeeeee, // major line color
    0xeeeeee // minor line color
    );
    grid.position.y = SCENE_CONST.floor.y; // keep it at your floor height (-200)
    scene.add(grid);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = SCENE_CONST.controls.enableDamping;
  controls.dampingFactor = SCENE_CONST.controls.dampingFactor;

  controls.target.set(0, 0, 0);
  controls.update();

  // scene.add(new THREE.AxesHelper(300));

  return { scene, camera, renderer, controls };
}

export function handleResize(bundle: SceneBundle) {
  const { camera, renderer } = bundle;
  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}