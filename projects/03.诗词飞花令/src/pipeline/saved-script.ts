import { existsSync } from 'node:fs';
import { hash, json, save, type Project } from './content';
import { parseLines, type Script } from '../providers/deepseek';

function scriptPath(p: Project, offline: boolean) {
  const stamp = hash(JSON.stringify([p.raw.id, p.raw.items]));
  return 'local/approved-scripts/' + p.raw.id + '/' + stamp + (offline ? '.local' : '.cloud') + '.json';
}

// Persist the exact edited text only after a successful preview or batch preparation.
export function rememberScript(p: Project, script: Script) {
  save(scriptPath(p, ['offline', 'demo'].includes(script.model)), script);
}

export function savedScript(p: Project, offline: boolean) {
  const path = scriptPath(p, offline);
  if (!existsSync(path)) return;
  const script: Script = json(path);
  const lines = parseLines(p, JSON.stringify({
    opening: script.lines[0].text, closing: script.lines.at(-1)?.text,
  }));
  if (script.episode !== p.raw.id || JSON.stringify(lines) !== JSON.stringify(script.lines))
    throw Error('保存的台词与题单不匹配，请重新预览');
  return { path, script };
}
