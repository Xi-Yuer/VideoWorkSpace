import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// Capture shell overrides before loading the file so the workbench can still edit file values.
export const inherited = new Set(Object.keys(process.env));

export function envPath(project = process.cwd()) {
  const projects = dirname(project);
  const root = dirname(projects);
  const workspace = basename(projects) === 'projects' && existsSync(join(root, 'tools/new_series.py'));
  return join(workspace ? root : project, '.env');
}

export function loadEnvironment() {
  const file = envPath();
  if (existsSync(file)) process.loadEnvFile(file);
}
