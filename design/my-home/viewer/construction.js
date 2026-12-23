import { AdditiveBlending, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';

const duration = 8.4;
function ease(time, start, end) {
  const t = Math.min(1, Math.max(0, (time - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

// The mobile export batches architecture by material. One world-space cut
// reveals all the pieces in a batch, including slabs that span several floors.
function cutHeight(group, t) {
  if (group === 'Landscape') return -.44 + .77 * ease(t, .03, .17) + 2.8 * ease(t, .37, .64);
  if (group === 'Solar') return 5.05 + 1.85 * ease(t, .64, .79);
  if (group === 'Equipment' || group === 'Grid')
    return -.7 + 4 * ease(t, group === 'Grid' ? .75 : .71, .86);
  const frame = group === 'Frame';
  return -.65 + 1.03 * ease(t, .07, .22)
    + 4.62 * ease(t, frame ? .18 : .33, frame ? .46 : .62)
    + 1.65 * ease(t, .59, .73);
}

function scanMaterial(original, height, power) {
  const material = original.clone();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.buildHeight = height;
    shader.uniforms.buildPower = power;
    shader.vertexShader = 'varying float buildLevel;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
       vec3 buildWorld = (modelMatrix * vec4(transformed, 1.)).xyz;
       buildLevel = buildWorld.y + .055 * buildWorld.x;`,
    );
    shader.fragmentShader = 'varying float buildLevel; uniform float buildHeight, buildPower;\n'
      + shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
         float gap = buildHeight - buildLevel;
         if (gap < 0.) discard;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance *= buildPower;
          totalEmissiveRadiance += vec3(.11, 1.65, 2.) *
            (exp(-gap * 58.) + .14 * exp(-gap * 11.));`);
  };
  return material;
}

function makeGrid() {
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { time: { value: 0 }, strength: { value: 0 } },
    vertexShader: `varying vec2 plot;
      void main() { plot = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec2 plot; uniform float time, strength;
      void main() {
        vec2 cells = plot / .68;
        vec2 lines = abs(fract(cells + .5) - .5) / max(fwidth(cells), vec2(.0001));
        float grid = 1. - smoothstep(.05, 1.05, min(lines.x, lines.y));
        float edge = 1. - smoothstep(.76, 1., max(abs(plot.x)/7.3, abs(plot.y)/5.8));
        float sweep = exp(-8. * abs(plot.y - mix(-6., 6., time)));
        gl_FragColor = vec4(.22,.83,.98, strength * edge * (.31 * grid + .64 * sweep));
      }`,
  });
  const grid = new Mesh(new PlaneGeometry(14.6, 11.6), material);
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = -.085;
  return grid;
}

// Allocate temporary materials only for an actual playback. Geometry, the
// normal scene materials, and all orbit/energy resources remain owned by the viewer.
export function startConstruction({ model, scene, camera, controls, overview, offset, renderer }) {
  const parts = [];
  const power = { value: 0 };
  const cuts = new Map();
  for (const group of model.children.filter((child) => child.name.startsWith('Model_'))) {
    group.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const original = mesh.material;
      let track = group.name.slice(6);
      if (['Battery', 'Inverter', 'EV'].includes(track)) track = 'Equipment';
      if (track === 'Residence' && /titanium|graphite|aluminium/i.test(original.name)) track = 'Frame';
      if (!cuts.has(track)) cuts.set(track, { value: -1 });
      mesh.material = scanMaterial(original, cuts.get(track), power);
      parts.push({ mesh, original });
    });
  }
  const grid = makeGrid();
  scene.add(grid);
  controls.enabled = false;
  controls.autoRotate = false;
  controls.enableDamping = false;
  controls.update();
  renderer.shadowMap.enabled = false;
  const up = new Vector3(0, 1, 0);
  let seconds = 0;
  return {
    tick(dt) {
      seconds += dt;
      const t = Math.min(1, seconds / duration);
      power.value = ease(t, .76, .96);
      for (const [track, uniform] of cuts) uniform.value = cutHeight(track, t);
      // The live day/night and power settings can change during the reveal.
      for (const { mesh, original } of parts) mesh.material.emissiveIntensity = original.emissiveIntensity;
      grid.material.uniforms.time.value = Math.min(1, t / .65);
      grid.material.uniforms.strength.value = 1 - ease(t, .55, .85);
      const approach = ease(t, 0, .96);
      controls.target.copy(overview);
      controls.target.y -= 1.52 * (1 - ease(t, .04, .82));
      camera.position.copy(offset).applyAxisAngle(up, -.29 * (1 - approach)).add(controls.target);
      camera.zoom = .9 + .16 * approach - .06 * ease(t, .62, 1);
      camera.updateProjectionMatrix();
      return { done: t === 1, power: power.value, flow: t >= .85, labels: ease(t, .9, 1) };
    },
    finish() {
      scene.remove(grid);
      grid.geometry.dispose();
      grid.material.dispose();
      for (const { mesh, original } of parts) {
        mesh.material.dispose();
        mesh.material = original;
      }
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.needsUpdate = true;
      controls.enabled = true;
      controls.enableDamping = true;
      controls.target.copy(overview);
      camera.position.copy(overview).add(offset);
      camera.zoom = 1;
      camera.updateProjectionMatrix();
      controls.update();
    },
  };
}
