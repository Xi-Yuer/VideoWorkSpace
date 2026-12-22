import { existsSync, readFileSync } from 'node:fs';
import { character, type Character, type Layout } from '../character';
import type { GlyphParts, Movie, StrokeGroup } from '../timeline';

type Match = number[] | null;
type Entry = [string, Match[]];
type Bounds = [number, number, number, number];
type Graphics = { strokes: string[]; medians: [number, number][][] };

type Node = {
  op: string;
  label: string;
  children: Node[];
  strokes: number[];
};

const binary = new Set([...'⿰⿱⿴⿵⿶⿷⿸⿹⿺⿻']);
const ternary = new Set([...'⿲⿳']);
const dataFile = 'data/glyphs/decomposition.json';
const strokeDir = 'node_modules/hanzi-writer-data';

let dictionary: Record<string, Entry> | undefined;
const graphicsCache = new Map<string, Graphics | null>();

function entries() {
  if (!dictionary) {
    dictionary = existsSync(dataFile) ? JSON.parse(readFileSync(dataFile, 'utf8')) as Record<string, Entry> : {};
  }
  return dictionary;
}

function graphics(char: string): Graphics | null {
  if (graphicsCache.has(char)) return graphicsCache.get(char) ?? null;
  const file = `${strokeDir}/${char}.json`;
  let value: Graphics | null = null;
  if (existsSync(file)) {
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as Graphics;
      if (Array.isArray(data.strokes) && data.strokes.length && data.strokes.every((stroke) => typeof stroke === 'string')) value = data;
    } catch { value = null; }
  }
  graphicsCache.set(char, value);
  return value;
}

function parse(decomposition: string): Node | null {
  const chars = [...decomposition];
  let index = 0;
  function read(): Node | null {
    if (index >= chars.length) return null;
    const char = chars[index++];
    if (binary.has(char) || ternary.has(char)) {
      const count = ternary.has(char) ? 3 : 2;
      const children: Node[] = [];
      for (let i = 0; i < count; i++) {
        const child = read();
        if (!child) return null;
        children.push(child);
      }
      return { op: char, label: '', children, strokes: [] };
    }
    if (char === '？' || char === '?' || /\s/u.test(char)) return null;
    return { op: '', label: char.normalize('NFKC'), children: [], strokes: [] };
  }
  if (!decomposition || decomposition.startsWith('？')) return null;
  const root = read();
  return root && index === chars.length ? root : null;
}

function collect(node: Node, stroke: number) {
  node.strokes.push(stroke);
}

/** Assign each stroke to the decomposition node named by its match path. */
function assign(root: Node, matches: Match[], count: number) {
  if (matches.length !== count) return false;
  for (let stroke = 0; stroke < count; stroke++) {
    const path = matches[stroke];
    if (!path || !path.length) return false;
    let node = root;
    collect(node, stroke);
    for (const step of path) {
      const child = node.children[step];
      if (!child) return false;
      node = child;
      collect(node, stroke);
    }
  }
  return true;
}

/**
 * Split a component into its own decomposition when the question names smaller parts.
 * The component's stroke matches are applied to the strokes that belong to it in the answer.
 */
function expand(node: Node, depth = 0): boolean {
  if (node.children.length || !node.label || depth > 6) return node.children.length > 0;
  const entry = entries()[node.label];
  if (!entry) return false;
  const tree = parse(entry[0]);
  if (!tree || !tree.children.length) return false;
  const matches = entry[1];
  if (matches.length !== node.strokes.length || matches.some((match) => !match || !match.length)) return false;
  if (!assign(tree, matches, node.strokes.length)) return false;
  const remap = (current: Node) => {
    current.strokes = current.strokes.map((index) => node.strokes[index]);
    current.children.forEach(remap);
  };
  remap(tree);
  node.op = tree.op;
  node.children = tree.children;
  return true;
}

const variants = [
  '人亻入', '言讠', '水氵', '手扌', '心忄', '犬犭', '示礻', '衣衤', '金钅', '食饣',
  '糸纟糹', '刀刂', '火灬', '艸艹', '网罒', '玉王', '阜阝', '邑阝', '足⻊', '竹⺮',
].map((group) => [...group]);

function samePart(label: string, part: string, strokes: number) {
  if (!label) return false;
  const a = label.normalize('NFKC');
  const b = part.normalize('NFKC');
  if (a === b) return true;
  if (!variants.some((group) => group.includes(a) && group.includes(b))) return false;
  // A variant name is accepted only when the strokes in the answer match the requested part.
  const requested = graphics(b);
  return !!requested && requested.strokes.length === strokes;
}

type Assignment = number[][];

function matchNode(node: Node, parts: string[], depth: number): Assignment[] {
  if (depth > 8 || !parts.length || !node.strokes.length) return [];
  if (parts.length === 1 && samePart(node.label, parts[0], node.strokes.length)) return [[node.strokes.slice()]];
  if (!node.children.length) expand(node, depth);
  if (!node.children.length) return [];
  return matchChildren(node.children, 0, parts, 0, depth + 1);
}

function matchChildren(children: Node[], childIndex: number, parts: string[], partIndex: number, depth: number): Assignment[] {
  if (childIndex === children.length) return partIndex === parts.length ? [[]] : [];
  const remainingChildren = children.length - childIndex;
  const remainingParts = parts.length - partIndex;
  if (remainingParts < remainingChildren) return [];
  const results: Assignment[] = [];
  const maxTake = remainingParts - remainingChildren + 1;
  for (let take = 1; take <= maxTake; take++) {
    const slice = parts.slice(partIndex, partIndex + take);
    for (const own of matchNode(children[childIndex], slice, depth)) {
      for (const rest of matchChildren(children, childIndex + 1, parts, partIndex + take, depth)) {
        results.push([...own, ...rest]);
        if (results.length > 24) return results;
      }
    }
  }
  return results;
}

function pathBounds(path: string): Bounds | null {
  const numbers = path.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (numbers.length < 2 || numbers.length % 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < numbers.length; i += 2) {
    minX = Math.min(minX, numbers[i]);
    maxX = Math.max(maxX, numbers[i]);
    minY = Math.min(minY, numbers[i + 1]);
    maxY = Math.max(maxY, numbers[i + 1]);
  }
  return [minX, minY, maxX, maxY];
}

function union(bounds: Bounds[]): Bounds {
  return [
    Math.min(...bounds.map((item) => item[0])),
    Math.min(...bounds.map((item) => item[1])),
    Math.max(...bounds.map((item) => item[2])),
    Math.max(...bounds.map((item) => item[3])),
  ];
}

const center = (bounds: Bounds): [number, number] => [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];

/** Source coordinates use an upward y axis. Check that the groups follow the question's reading order. */
function followsLayout(layout: Layout, groups: StrokeGroup[]) {
  const points = groups.map((group) => center(group.bounds));
  const [a, b, c] = points;
  const gap = 12;
  switch (layout) {
    case 'lr': return b[0] - a[0] > gap;
    case 'tb': return a[1] - b[1] > gap;
    case 'lr3': return b[0] - a[0] > gap && c[0] - b[0] > gap;
    case 'tb3': return a[1] - b[1] > gap && b[1] - c[1] > gap;
    case 'top-two': return b[0] - a[0] > gap && a[1] - c[1] > gap && b[1] - c[1] > gap;
    case 'bottom-two': return a[1] - b[1] > gap && a[1] - c[1] > gap && c[0] - b[0] > gap;
  }
}

export function glyphParts(question: Pick<Character, 'answer' | 'parts' | 'layout'>): GlyphParts | null {
  const answer = graphics(question.answer);
  const entry = entries()[question.answer];
  if (!answer || !entry) return null;
  const root = parse(entry[0]);
  if (!root || !root.children.length) return null;
  root.label = question.answer;
  if (!assign(root, entry[1], answer.strokes.length)) return null;
  const candidates = matchNode(root, question.parts, 0);
  const all = answer.strokes.map((_, index) => index);
  for (const assignment of candidates) {
    if (assignment.length !== question.parts.length || assignment.some((strokes) => !strokes.length)) continue;
    const used = assignment.flat().sort((a, b) => a - b);
    if (used.length !== all.length || used.some((stroke, index) => stroke !== all[index])) continue;
    const groups = assignment.map((indexes, partIndex) => {
      const strokes = [...indexes].sort((a, b) => a - b).map((index) => answer.strokes[index]);
      const boxes = strokes.map(pathBounds);
      if (boxes.some((box) => !box)) return null;
      const group: StrokeGroup = { strokes, bounds: union(boxes as Bounds[]) };
      const own = graphics(question.parts[partIndex]);
      const ownBoxes = own?.strokes.map(pathBounds) ?? [];
      if (own && own.strokes.length === strokes.length && ownBoxes.every((box) => box)) {
        group.standalone = { strokes: own.strokes, bounds: union(ownBoxes as Bounds[]) };
      }
      return group;
    });
    if (groups.some((group) => !group)) continue;
    const complete = groups as StrokeGroup[];
    if (followsLayout(question.layout, complete)) return { groups: complete };
  }
  return null;
}

export function withGlyphs(movie: Movie): Movie {
  return {
    ...movie,
    scenes: movie.scenes.map((scene) => ({ ...scene, glyph: glyphParts(scene) })),
  };
}

export function glyphRequest(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 5) throw Error('字形请求须包含至多五道题');
  return raw.map((item) => {
    const question = character(item);
    return {
      key: JSON.stringify([question.answer, question.parts, question.layout]),
      glyph: glyphParts(question),
    };
  });
}
