/**
 * A flame graph (SVG) from a V8 CPU profile (.cpuprofile, what the order service's
 * POST /debug/cpu-profile returns): each box is a function, its width the share of CPU time spent
 * in it and everything it called, stacked caller under callee. Wide boxes high up are where the time
 * goes. No dependency: the profile's call tree is already the flame graph's shape.
 */
export interface CpuProfile {
  nodes: {
    id: number;
    callFrame: { functionName: string; url: string; lineNumber: number };
    hitCount?: number;
    children?: number[];
  }[];
}

/**
 * A CPU profile rebuilt field by field from what the service sent: only numbers and strings of the
 * expected shape are kept, so nothing else from the network reaches the file written to disk.
 */
export function cleanCpuProfile(raw: unknown): CpuProfile {
  const nodes = (raw as { nodes?: unknown })?.nodes;
  if (!Array.isArray(nodes)) throw new Error('not a CPU profile: no nodes');
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    nodes: nodes.map((n: Record<string, unknown>) => {
      const frame = (n?.callFrame ?? {}) as Record<string, unknown>;
      return {
        id: num(n?.id),
        callFrame: {
          functionName: str(frame.functionName),
          url: str(frame.url),
          lineNumber: num(frame.lineNumber),
        },
        hitCount: num(n?.hitCount),
        children: Array.isArray(n?.children) ? n.children.map(num) : [],
      };
    }),
  };
}

interface Frame {
  name: string;
  self: number;
  total: number;
  children: Map<string, Frame>;
}

const label = (f: CpuProfile['nodes'][number]['callFrame']) => {
  const url = f.url.replaceAll('\\', '/');
  const nm = url.lastIndexOf('node_modules/');
  const file = !url ? '' : nm >= 0 ? url.slice(nm) : url.slice(url.lastIndexOf('/') + 1);
  return `${f.functionName || '(anonymous)'}${file ? ` ${file}:${f.lineNumber + 1}` : ''}`;
};

/** The call tree, with frames of the same name under the same caller merged. */
export function callTree(profile: CpuProfile): Frame {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const childIds = new Set(profile.nodes.flatMap((n) => n.children ?? []));
  const root: Frame = { name: 'all', self: 0, total: 0, children: new Map() };
  const visit = (id: number, parent: Frame) => {
    const node = byId.get(id)!;
    const name = label(node.callFrame);
    if (name.startsWith('(idle)') || name.startsWith('(program)')) return;
    const frame = parent.children.get(name) ?? { name, self: 0, total: 0, children: new Map() };
    parent.children.set(name, frame);
    frame.self += node.hitCount ?? 0;
    for (const c of node.children ?? []) visit(c, frame);
  };
  for (const n of profile.nodes) if (!childIds.has(n.id)) for (const c of n.children ?? []) visit(c, root);
  const total = (f: Frame): number =>
    (f.total = f.self + [...f.children.values()].reduce((s, c) => s + total(c), 0));
  total(root);
  return root;
}

const esc = (s: string) =>
  s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);

export function flameGraphSvg(profile: CpuProfile, title = 'CPU flame graph', width = 1200): string {
  const root = callTree(profile);
  const rowH = 17;
  const boxes: string[] = [];
  let depth = 0;
  const draw = (f: Frame, x: number, level: number) => {
    const w = root.total ? (f.total / root.total) * width : 0;
    if (w < 0.5) return;
    depth = Math.max(depth, level);
    const pct = root.total ? ((f.total / root.total) * 100).toFixed(1) : '0';
    const hue = 20 + ((f.name.length * 37) % 40);
    boxes.push(
      `<g><title>${esc(f.name)} (${pct}%)</title><rect x="${x.toFixed(1)}" y="{Y${level}}" width="${w.toFixed(1)}" height="${rowH - 1}" fill="hsl(${hue},85%,60%)"/>` +
        (w > 40
          ? `<text x="${(x + 3).toFixed(1)}" y="{T${level}}" font-size="11" font-family="monospace">${esc(f.name.slice(0, Math.floor(w / 7)))}</text>`
          : '') +
        '</g>',
    );
    let cx = x;
    for (const c of [...f.children.values()].sort((a, b) => b.total - a.total)) {
      draw(c, cx, level + 1);
      cx += root.total ? (c.total / root.total) * width : 0;
    }
  };
  draw(root, 0, 0);
  const height = (depth + 1) * rowH + 30;
  // Callers at the bottom, callees above: the classic flame graph orientation.
  const svg = boxes
    .join('\n')
    .replace(/\{Y(\d+)\}/g, (_m, l) => String(height - (Number(l) + 1) * rowH))
    .replace(/\{T(\d+)\}/g, (_m, l) => String(height - (Number(l) + 1) * rowH + 12));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><text x="4" y="16" font-size="13" font-family="sans-serif">${esc(title)}</text>\n${svg}\n</svg>\n`;
}
