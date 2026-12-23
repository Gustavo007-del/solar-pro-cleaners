const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'src/features/my-home/energy.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
const adapter = {};
new Function('exports', compiled.outputText)(adapter);
const { adaptEnergy } = adapter;
const now = new Date('2026-01-10T12:00:00Z').getTime();
const current = { measuredAt: new Date(now).toISOString() };

test('Expo Router can discover My Home before the native WebView is installed', () => {
  let installed = false;
  let viewportLoads = 0;
  const viewport = () => null;
  const cache = new Map();
  const files = {
    route: 'app/(main)/my-home.tsx',
    '@/features/my-home/MyHomeScreen': 'src/features/my-home/MyHomeScreen.tsx',
    './homeScene': 'src/features/my-home/homeScene.ts',
  };
  function load(name) {
    if (name === 'react-native') return {
      TurboModuleRegistry: { get: key => key === 'RNCWebViewModule' && installed ? {} : null },
      StyleSheet: { create: styles => styles },
    };
    if (name === '@/theme') return { sizes: {}, typography: {}, spacing: {} };
    if (name === './SmartHomeViewport') {
      viewportLoads++;
      assert.ok(installed, 'loaded a native-only dependency during route discovery');
      return { SmartHomeViewport: viewport };
    }
    if (!files[name]) return {};
    if (!cache.has(name)) {
      const exports = {};
      const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, files[name]), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
      });
      new Function('require', 'exports', outputText)(load, exports);
      cache.set(name, exports);
    }
    return cache.get(name);
  }
  assert.equal(typeof load('route').default, 'function');
  const { loadHomeViewport } = load('./homeScene');
  assert.equal(loadHomeViewport(), null);
  assert.equal(viewportLoads, 0);
  installed = true;
  assert.equal(loadHomeViewport(), viewport);
  assert.equal(viewportLoads, 1);
});

test('offline, malformed, future and expired samples cannot light a circuit', () => {
  for (const sample of [
    undefined,
    { solarKw: 5 },
    { ...current, solarKw: Infinity },
    { ...current, solarKw: 5, online: false },
    { solarKw: 5, measuredAt: new Date(now + 60000).toISOString() },
    { solarKw: 5, measuredAt: new Date(now - 300001).toISOString() },
  ]) {
    const data = adaptEnergy(sample, now);
    assert.notEqual(data.status, 'live');
    assert.equal(data.solar, null);
    assert.deepEqual(data.flow, { Solar: 0, Home: 0, Battery: 0, Grid: 0 });
  }
});
test('charging, grid export, discharge and night use signed measured power', () => {
  const day = adaptEnergy(
    { ...current, solarKw: 4.25, homeKw: 1.82, batteryKw: 1.2, gridImportKw: 0, gridExportKw: 1.23 },
    now,
  );
  assert.deepEqual(day.flow, { Solar: 4.25, Home: 1.82, Battery: 1.2, Grid: -1.23 });
  const night = adaptEnergy(
    {
      ...current,
      night: true,
      solarKw: 0,
      batteryKw: -1.3,
      gridImportKw: 0.8,
      gridExportKw: 0,
      inverterToHomeKw: 1.3,
    },
    now,
  );
  assert.equal(night.night, true);
  assert.deepEqual(night.flow, { Solar: 0, Home: 1.3, Battery: -1.3, Grid: 0.8 });
  assert.equal(night.solar, 0);
});
test('partial readings preserve unknowns and exclude missing history and unconfigured equipment', () => {
  const data = adaptEnergy(
    {
      ...current,
      solarKw: 2,
      homeKw: 1,
      gridImportKw: 0.5,
      batteryPercent: 101,
      history: [{ at: 'invalid', solarKw: 9 }],
    },
    now,
  );
  assert.equal(data.status, 'live');
  assert.equal(data.flow.Home, 0);
  assert.equal(data.flow.Grid, 0);
  assert.equal(data.ev, false);
  assert.equal(data.percent, null);
  assert.equal(data.production, null);
  assert.deepEqual(data.history, []);
});
test('mobile GLB contains every camera anchor and a route for each circuit', () => {
  const b = fs.readFileSync(path.join(root, 'assets/my-home/courtyard.glb'));
  assert.equal(b.toString('ascii', 0, 4), 'glTF');
  const g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  const names = new Set(g.nodes.map((n) => n.name));
  for (const n of ['Solar', 'Home', 'Inverter', 'Battery', 'Grid']) assert.ok(names.has('Anchor_' + n));
  for (const n of ['Solar', 'Home', 'Battery', 'Grid'])
    for (const index of ['00', '01']) assert.ok(names.has('Path_' + n + '_' + index));
  assert.ok(names.has('Model_EV'));
  assert.ok(g.images.every((i) => i.bufferView !== undefined));
});

test('construction stages can complete or be skipped without replacing shared house resources', async () => {
  const { Group, BoxGeometry, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, Vector3 } = await import('three');
  const { startConstruction } = await import('../design/my-home/viewer/construction.js');
  const scene = new Scene(), model = new Group(), residence = new Group();
  residence.name = 'Model_Residence';
  model.add(residence);
  scene.add(model);
  const geometry = new BoxGeometry();
  const originals = ['Brushed titanium', 'Smoked architectural glass'].map(name => {
    const material = new MeshStandardMaterial();
    material.name = name;
    residence.add(new Mesh(geometry, material));
    return material;
  });
  const camera = new OrthographicCamera();
  const controls = { target: new Vector3(), update() {} };
  const overview = new Vector3(0, 2.3, 0), offset = new Vector3(9.2, 11.6, 19);
  const renderer = { shadowMap: { enabled: true } };
  for (const complete of [false, true]) {
    const reveal = startConstruction({ scene, model, camera, controls, overview, offset, renderer });
    const materials = residence.children.map(mesh => mesh.material);
    const cuts = materials.map(material => {
      const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
      material.onBeforeCompile(shader);
      return shader.uniforms.buildHeight;
    });
    assert.equal(controls.enabled, false);
    reveal.tick(3);
    assert.ok(cuts[0].value > cuts[1].value, 'framework leads glazing');
    if (complete) assert.equal(reveal.tick(6).done, true);
    const disposed = new Set();
    materials.forEach(m => m.addEventListener('dispose', () => disposed.add(m)));
    reveal.finish();
    assert.equal(disposed.size, materials.length);
    assert.deepEqual(scene.children.map(node => node.uuid), [model.uuid]);
    residence.children.forEach((mesh, i) => {
      assert.equal(mesh.geometry, geometry);
      assert.equal(mesh.material, originals[i]);
    });
    assert.equal(renderer.shadowMap.enabled, true);
    assert.equal(controls.enabled, true);
    assert.ok(camera.position.equals(overview.clone().add(offset)));
    assert.equal(camera.zoom, 1);
  }
  geometry.dispose();
  originals.forEach(material => material.dispose());
});
