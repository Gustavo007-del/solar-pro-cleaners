import {
  AdditiveBlending,
  CatmullRomCurve3,
  Color,
  Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';

// Every path uses the ordered locators exported with the house. The UV along a
// tube is normalized by arc length, so pulses travel at an even physical speed.
export const circuitColors = {
  Solar: '#47efff',
  Home: '#92d8fb',
  Battery: '#bba4ff',
  Grid: '#ffcd8a',
  export: '#65eab8',
};
export function createCircuit(model, name, scene) {
  const points = [];
  for (let i = 0; ; i++) {
    const node = model.getObjectByName('Path_' + name + '_' + String(i).padStart(2, '0'));
    if (!node) break;
    points.push(node.getWorldPosition(new Vector3()));
  }
  if (points.length < 2) throw Error('Cable geometry missing');
  const curve = new CatmullRomCurve3(points, false, 'catmullrom', 0.1);
  const length = curve.getLength();
  const segments = Math.max(28, points.length * 10);
  const uniforms = {
    tint: { value: new Color(circuitColors[name]) },
    phase: { value: 0 },
    strength: { value: 0 },
    density: { value: 3 },
    direction: { value: 1 },
  };
  const vertexShader = `
    varying float along;
    varying vec3 surface;
    void main() {
      along = uv.x;
      surface = normalMatrix * normal;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`;
  const pulse = `
    varying float along;
    varying vec3 surface;
    uniform vec3 tint;
    uniform float phase, strength, density, direction;
    // A bright leading bead leaves a tapered tail on the supply side.
    float packet() {
      float behind = fract(phase - direction * along * density + .5) - .5;
      float head = exp(-(behind * behind) / (.087 * .087));
      float tail = smoothstep(-.035, .045, behind) * (1. - smoothstep(.05, .42, behind));
      return max(head, tail * .72);
    }`;
  const jacket = new Mesh(
    new TubeGeometry(curve, segments, .074, 8, false),
    new ShaderMaterial({
      uniforms, vertexShader,
      fragmentShader: pulse + `
        void main() {
          float light = max(0., dot(normalize(surface), normalize(vec3(-.4,.8,.6))));
          vec3 graphite = mix(vec3(.009,.022,.032), vec3(.064,.105,.125), light);
          float bead = packet();
          vec3 current = mix(tint * (.14 + .44 * bead), vec3(.93,1.,1.), smoothstep(.64,1.,bead));
          gl_FragColor = vec4(mix(graphite, current, strength), 1.);
          #include <colorspace_fragment>
        }`,
    }),
  );
  const glow = new Mesh(
    new TubeGeometry(curve, segments, .132, 8, false),
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader,
      fragmentShader: pulse + `
        void main() {
          float feather = smoothstep(.04,.90,abs(normalize(surface).z));
          gl_FragColor = vec4(tint, feather * strength * (.045 + .53 * packet()));
          #include <colorspace_fragment>
        }`,
    }),
  );
  scene.add(jacket, glow);
  const terminalMaterial = new MeshBasicMaterial({ color: '#38606d' });
  const terminal = new SphereGeometry(0.085, 10, 8);
  for (const pos of [points[0], points[points.length - 1]]) {
    const dot = new Mesh(terminal, terminalMaterial);
    dot.position.copy(pos);
    scene.add(dot);
  }
  const tint = new Color();
  let power = 0;
  let level = 0;
  function update(kw) {
    power = Number.isFinite(kw) ? kw : 0;
    const direction = power < 0 ? -1 : 1;
    if (direction !== uniforms.direction.value) uniforms.phase.value *= -1;
    uniforms.direction.value = direction;
    if (!power) {
      level = 0;
      glow.visible = false;
    }
    tint.set(name === 'Grid' && power < 0 ? circuitColors.export : circuitColors[name]);
  }
  const idle = new Color('#38606d');
  return {
    update,
    tick(dt, reduced) {
      const target = power ? Math.min(1, 0.70 + Math.log1p(Math.abs(power)) * .16) : 0;
      level = reduced ? target : level + (target - level) * (1 - Math.exp(-dt * 8));
      glow.visible = level > 0.006;
      uniforms.strength.value = level;
      uniforms.tint.value.copy(tint);
      const load = Math.min(1, Math.log1p(Math.abs(power)) / 2);
      uniforms.density.value = Math.max(1, length * (.43 + .23 * load));
      if (power && !reduced) {
        const cyclesPerSecond = (1.1 + load * 1.45) * uniforms.density.value / length;
        uniforms.phase.value = (uniforms.phase.value + dt * cyclesPerSecond) % 1;
      }
      terminalMaterial.color.copy(idle).lerp(tint, level);
    },
  };
}
