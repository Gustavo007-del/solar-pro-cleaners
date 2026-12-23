import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  PCFSoftShadowMap,
  PlaneGeometry,
  PointLight,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createCircuit } from './paths.js';
import { createLabels } from './labels.js';
import { startConstruction } from './construction.js';

const instance = Date.now().toString(36) + Math.random().toString(36).slice(2);
const notify = (type, run) =>
  window.ReactNativeWebView?.postMessage(JSON.stringify({ version: 1, type, instance, run }));
const anchors = {
  Solar: 'Solar',
  Battery: 'Battery',
  Grid: 'Grid',
  Interior: 'Home',
  Inverter: 'Inverter',
};
const spans = { Overview: 16.7, Solar: 9.8, Interior: 7.9, Battery: 5.3, Inverter: 5.3, Grid: 5.6 };
async function start() {
  const stage = document.querySelector('#stage');
  const scene = new Scene();
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  stage.append(renderer.domElement);
  renderer.setClearColor(0, 0);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const pmrem = new PMREMGenerator(renderer),
    room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.27;
  room.dispose();
  pmrem.dispose();
  const sky = new HemisphereLight(0xa2c5eb, 0x1b2639, .56);
  const key = new DirectionalLight(0xffdbb1, 1.65);
  key.position.set(-10, 11, 5);
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, far: 42 });
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.normalBias = 0.03;
  const rim = new DirectionalLight(0x7dc8ff, 1.85);
  rim.position.set(7, 6, -9);
  const lounge = new PointLight(0xffad63, 24, 6);
  lounge.position.set(-1.85, 2.32, .35);
  const equipment = new PointLight(0x6edfff, 9, 5.5);
  equipment.position.set(3.15, 1.65, 4.05);
  scene.add(sky, key, rim, lounge, equipment);
  const shadow = new Mesh(new PlaneGeometry(150, 150), new ShadowMaterial({ opacity: 0.24 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.728;
  shadow.receiveShadow = true;
  scene.add(shadow);
  const blob = document.querySelector('#model');
  const binary = atob(blob.textContent.trim());
  blob.remove();
  const bytes = Uint8Array.from(binary, (s) => s.charCodeAt(0));
  const { scene: model } = await new GLTFLoader().parseAsync(bytes.buffer, '');
  scene.add(model);
  model.updateMatrixWorld(true);
  const ev = model.getObjectByName('Model_EV');
  ev.visible = false;
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = !o.material.transparent;
      o.receiveShadow = true;
    }
  });
  const cables = new Group();
  scene.add(cables);
  const circuits = Object.fromEntries(
    ['Solar', 'Home', 'Battery', 'Grid'].map((n) => [n, createCircuit(model, n, cables)]),
  );
  const labels = createLabels(model);
  const overlays = [document.querySelector('#tags'), document.querySelector('#leaders')];
  const highlights = {};
  let maintenance = {}, pulse = 0;
  const inverterMaterials = [];
  model.getObjectByName('Model_Inverter')?.traverse(o => {
    if (!o.isMesh || !o.material.emissive) return;
    o.material = o.material.clone();
    inverterMaterials.push([o.material, o.material.emissive.clone(), o.material.emissiveIntensity]);
  });
  for (const [part, match] of [
    ['Solar', 'Monocrystalline'],
    ['Battery', 'Ice aperture'],
    ['Residence', 'Warm architectural'],
  ]) {
    model.getObjectByName('Model_' + part).traverse((o) => {
      if (o.isMesh && o.material.name.startsWith(match)) {
        o.material = o.material.clone();
        highlights[part] = o.material;
        if (part === 'Solar') o.material.emissive.set('#007786');
      }
    });
  }
  const camera = new OrthographicCamera(-8, 8, 8, -8, 0.1, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.13;
  controls.minPolarAngle = 0.27;
  controls.maxPolarAngle = Math.PI * 0.467;
  controls.minZoom = 0.78;
  controls.maxZoom = 5;
  controls.rotateSpeed = 0.65;
  controls.autoRotateSpeed = 0.45;
  const overview = new Vector3(0, 2.3, 0),
    offset = new Vector3(9.2, 11.6, 19);
  const target = new Vector3(),
    eye = new Vector3();
  controls.target.copy(overview);
  camera.position.copy(overview).add(offset);
  let width = 1,
    height = 1,
    quality = Math.min(window.devicePixelRatio || 1, 1.65);
  let frame = 0,
    last = 0,
    slow = 0,
    settle = 3,
    active = true,
    moving = false,
    reduced = false;
  let view = 'Overview',
    previousCommand = -1,
    showLabels = true,
    animated = false,
    zoom = 1,
    night = false,
    battery = 0,
    solar = 0;
  let closed = false;
  let receivedState = false, displayed = false, rotate = false;
  let construction = null, lastRun = 0;
  function endConstruction(event) {
    if (!construction) return;
    construction.finish();
    construction = null;
    cables.visible = true;
    equipment.intensity = 9;
    lounge.intensity = night ? 38 : 24;
    for (const layer of overlays) layer.style.opacity = '';
    if (event) notify(event, lastRun);
  }
  function renderFrame(time) {
    try {
      draw(time);
    } catch {
      dispose();
      notify('error');
    }
  }
  function wake() {
    if (receivedState && !closed && !document.hidden && active && !frame)
      frame = requestAnimationFrame(renderFrame);
  }
  function resize() {
    width = Math.max(1, stage.clientWidth);
    height = Math.max(1, stage.clientHeight);
    const aspect = width / height;
    const full = Math.max(spans.Overview, 13.3 * aspect);
    camera.left = -full / 2;
    camera.right = full / 2;
    camera.top = full / (2 * aspect);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(quality);
    renderer.setSize(width, height, false);
    settle = 3;
    wake();
  }
  function focus(name) {
    if (!Object.hasOwn(spans, name)) return;
    view = name;
    target.copy(overview);
    if (anchors[name]) model.getObjectByName('Anchor_' + anchors[name]).getWorldPosition(target);
    eye.copy(name === 'Overview' || name === 'Solar' ? offset : new Vector3(6, 5.5, 19)).add(target);
    zoom = spans.Overview / spans[name];
    moving = true;
  }
  function draw(now) {
    frame = 0;
    if (!active || closed || document.hidden) return;
    const elapsed = last ? (now - last) / 1000 : 1 / 60,
      dt = Math.min(0.06, elapsed);
    last = now;
    const activation = construction?.tick(Math.min(elapsed, .25));
    if (activation?.done) {
      endConstruction('constructionFinished');
      if (view !== 'Overview') focus(view);
    }
    controls.autoRotate = rotate && !reduced && !construction;
    if (moving) {
      const factor = reduced ? 1 : 1 - Math.exp(-dt * 9);
      controls.target.lerp(target, factor);
      camera.position.lerp(eye, factor);
      camera.zoom += (zoom - camera.zoom) * factor;
      camera.updateProjectionMatrix();
      moving =
        controls.target.distanceToSquared(target) +
          camera.position.distanceToSquared(eye) +
          Math.abs(camera.zoom - zoom) >
        0.0005;
    }
    const changed = controls.update(dt);
    cables.visible = activation?.flow ?? true;
    if (cables.visible) for (const circuit of Object.values(circuits)) circuit.tick(dt, reduced);
    if (construction) for (const layer of overlays) layer.style.opacity = String(activation.labels);
    const light = night ? .20 : .56;
    sky.intensity += (light - sky.intensity) * (1 - Math.exp(-dt * 5));
    key.intensity += ((night ? .33 : 1.65) - key.intensity) * (1 - Math.exp(-dt * 5));
    const power = activation?.power ?? 1;
    equipment.intensity = 9 * power;
    if (construction) lounge.intensity = (night ? 38 : 24) * power;
    else lounge.intensity += ((night ? 38 : 24) - lounge.intensity) * (1 - Math.exp(-dt * 5));
    if (highlights.Residence) highlights.Residence.emissiveIntensity = night ? 2.8 : 1.7;
    if (highlights.Solar) {
      const surface = highlights.Solar;
      if (!construction) pulse = reduced ? 0 : Math.max(0, pulse - dt);
      surface.emissive.set(maintenance.due ? '#ff9a32' : '#007786');
      surface.roughness = maintenance.recent ? 0.13 : 0.34;
      surface.emissiveIntensity = maintenance.due ? 0.44 :
        Math.min(0.56, solar * 0.11) + (pulse && !construction ? Math.sin(Math.PI * pulse / 1.4) : 0);
    }
    if (highlights.Battery)
      highlights.Battery.emissiveIntensity = battery
        ? 1.2 + (!reduced ? 0.28 * Math.sin(now * 0.003) : 0)
        : 0.42;
    labels.place(camera, width, height, showLabels && (!construction || activation.labels > 0), view);
    renderer.render(scene, camera);
    if (!displayed) {
      displayed = true;
      notify('displayed');
    }
    if (elapsed > 0.039 && elapsed < 0.22) slow++;
    else slow = Math.max(0, slow - 1);
    if (slow > 25 && quality > 0.86) {
      quality = Math.max(0.85, quality - 0.25);
      slow = 0;
      resize();
    }
    if (
      construction ||
      pulse > 0 ||
      changed ||
      moving ||
      controls.autoRotate ||
      (animated && !reduced) ||
      Math.abs(light - sky.intensity) > 0.008 ||
      settle-- > 0
    )
      wake();
    else last = 0;
  }
  function input(event) {
    if (typeof event.data !== 'string' || event.data.length > 16000) return;
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message?.version !== 1 || message.type !== 'state' || message.instance !== instance) return;
    receivedState = true;
    active = message.active === true;
    reduced = message.reduced === true;
    const care = message.maintenance || {};
    if (!reduced && care.completed && care.completed !== maintenance.completed && care.recent) pulse = 1.4;
    maintenance = care;
    for (const [material, original, intensity] of inverterMaterials) {
      material.emissive.set(care.inverter ? '#ff9a32' : original);
      material.emissiveIntensity = care.inverter ? 0.6 : intensity;
    }
    showLabels = message.labels === true;
    rotate = message.rotate === true;
    if (ev.visible !== Boolean(message.ev)) {
      ev.visible = Boolean(message.ev);
      renderer.shadowMap.needsUpdate = true;
    }
    // An explicit walkthrough uses relative branch weights only. Meter readings
    // and the customer's historical totals stay outside the walkthrough.
    const example = message.flowExample;
    const energy = example === 'day' ? { Solar: 3, Home: 1, Battery: 1, Grid: -1 }
      : example === 'night' ? { Solar: 0, Home: 1, Battery: -1, Grid: 1 }
      : message.flow || {};
    for (const [n, c] of Object.entries(circuits)) c.update(energy[n]);
    solar = energy.Solar || 0;
    battery = energy.Battery || 0;
    night = example === 'night' || message.night === true;
    animated = Object.values(energy).some((v) => Number.isFinite(v) && v !== 0);
    labels.data(message.text || {}, message.view);
    const begin = Number.isSafeInteger(message.run) && message.run > lastRun && !reduced;
    const changedView = previousCommand !== -1 && message.command !== previousCommand;
    if (construction && (!message.run || reduced || changedView || begin))
      endConstruction('constructionSkipped');
    if (begin) {
      lastRun = message.run;
      construction = startConstruction({ model, scene, camera, controls, overview, offset, renderer });
      moving = false;
      view = message.view;
    } else if (message.command !== previousCommand) {
      focus(message.view);
    }
    previousCommand = message.command;
    if (!active) {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    } else {
      settle = 4;
      wake();
    }
  }
  controls.addEventListener('start', () => {
    moving = false;
    wake();
  });
  controls.addEventListener('change', () => {
    settle = 2;
    wake();
  });
  const visibility = () => {
    last = 0;
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else wake();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  window.addEventListener('message', input);
  document.addEventListener('message', input);
  document.addEventListener('visibilitychange', visibility);
  function dispose() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    endConstruction();
    controls.dispose();
    window.removeEventListener('message', input);
    document.removeEventListener('message', input);
    document.removeEventListener('visibilitychange', visibility);
    const resources = new Set();
    scene.traverse((o) => {
      if (!o.isMesh) return;
      resources.add(o.geometry);
      for (const m of [].concat(o.material)) {
        resources.add(m);
        if (m.map) resources.add(m.map);
      }
    });
    for (const r of resources) {
      r.source?.data?.close?.();
      r.dispose();
    }
    key.shadow.dispose();
    env.dispose();
    renderer.dispose();
  }
  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    dispose();
    notify('error');
  });
  window.addEventListener('pagehide', dispose, { once: true });
  labels.data({});
  renderer.shadowMap.needsUpdate = true;
  controls.update();
  resize();
  notify('ready');
}
start().catch(() => notify('error'));
