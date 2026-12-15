import { stat } from 'node:fs/promises';
import path from 'node:path';
import { EXIT } from './cli.js';

const standardCandidates = () => [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft/Edge/Application/msedge.exe'),
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'
];

async function isFile(candidate) {
  try { return (await stat(candidate)).isFile(); } catch { return false; }
}

export async function findBrowser(candidates) {
  if (candidates === undefined) {
    const override = process.env.HOLOREEL_BROWSER;
    if (override?.trim()) {
      if (await isFile(override)) return override;
      throw Object.assign(Error(`HOLOREEL_BROWSER does not point to a browser executable: ${override}`), {
        exitCode: EXIT.noBrowser
      });
    }
    candidates = standardCandidates();
  }
  for (const candidate of candidates.filter(Boolean)) {
    if (await isFile(candidate)) return candidate;
  }
  return null;
}

export function browserFlags(gl) {
  if (gl === 'angle') return ['--use-gl=angle'];
  if (gl === 'swiftshader') return ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  return [];
}
