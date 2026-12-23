import { Vector3 } from 'three';

export function createLabels(model) {
  const ns = 'http://www.w3.org/2000/svg';
  const names = ['Solar', 'Home', 'Battery', 'Grid', 'Inverter'];
  const layer = document.querySelector('#leaders');
  const tags = document.querySelector('#tags');
  const labels = names.map((name) => {
    const node = model.getObjectByName('Anchor_' + name);
    const point = node.getWorldPosition(new Vector3());
    const line = document.createElementNS(ns, 'line');
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('r', '2');
    layer.append(line, dot);
    const tag = document.createElement('div');
    tag.className = 'tag';
    const title = document.createElement('span'),
      value = document.createElement('b');
    const detail = document.createElement('small');
    tag.append(title, value, detail);
    tags.append(tag);
    return { name, point, line, dot, tag, title, value, detail, width: 0, height: 0 };
  });
  const screen = new Vector3();
  function data(values, view) {
    for (const label of labels) {
      const copy = values[label.name];
      label.title.textContent = copy?.[0] ?? label.name;
      label.value.textContent = copy?.[1] ?? '—';
      label.detail.textContent = (view === label.name || (view === 'Interior' && label.name === 'Home')) ? copy?.[2] ?? '' : '';
      label.width = label.tag.offsetWidth;
      label.height = label.tag.offsetHeight;
    }
  }
  function place(camera, w, h, enabled, view) {
    const placed = [];
    for (const label of labels) {
      screen.copy(label.point).project(camera);
      const x = (screen.x * 0.5 + 0.5) * w,
        y = (0.5 - screen.y * 0.5) * h;
      const visible =
        enabled &&
        ((view === 'Overview' && label.name !== 'Inverter') ||
          view === label.name ||
          (view === 'Interior' && label.name === 'Home')) &&
        Math.abs(screen.x) < 0.98 &&
        Math.abs(screen.y) < 0.96 &&
        Math.abs(screen.z) < 1;
      const { tag, line, dot, width, height } = label;
      // Keep a quiet margin around the model; resolve collisions between the
      // projected callouts after each orbit, including narrow phone viewports.
      const left = label.name === 'Home' || label.name === 'Solar';
      const tx = left ? 6 : w - width - 6;
      let ty = Math.max(
        8,
        Math.min(h - height - 8, y + (label.name === 'Solar' ? -69 : label.name === 'Grid' ? 54 : 5)),
      );
      for (const other of placed) {
        if (
          Math.abs(tx - other.x) < Math.max(width, other.w) + 3 &&
          ty < other.y + other.h + 5 &&
          ty + height > other.y - 5
        )
          ty = other.y + other.h + 6;
      }
      const show = visible && ty + height < h - 2;
      tag.style.visibility = line.style.visibility = dot.style.visibility = show ? 'visible' : 'hidden';
      if (!show) continue;
      placed.push({ x: tx, y: ty, w: width, h: height });
      tag.style.transform = 'translate(' + Math.round(tx) + 'px,' + Math.round(ty) + 'px)';
      line.setAttribute('x1', x);
      line.setAttribute('y1', y);
      line.setAttribute('x2', left ? tx + width : tx);
      line.setAttribute('y2', ty + height / 2);
      dot.setAttribute('cx', x);
      dot.setAttribute('cy', y);
    }
  }
  return { data, place };
}
