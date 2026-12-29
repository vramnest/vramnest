// WebGPU for the command line. Node has none of its own, so --gpu uses the `webgpu` package (Google's Dawn,
// about 140 MB), which Vramnest does not install: the package stays free of dependencies, and only people
// who ask for fast mode download it. Found next to this project, in the folder you run from, or installed with -g.
import { createRequire } from 'module'; import { execSync } from 'child_process'; import path from 'path'; import { pathToFileURL } from 'url';
export async function gpuForNode() {
  let mod = null;
  for (const from of [import.meta.url, pathToFileURL(path.join(process.cwd(), 'x.js')).href, globalDir()]) {
    if (!from) continue; try { mod = await import(pathToFileURL(createRequire(from).resolve('webgpu')).href); break; } catch {}
  }
  if (!mod) throw Object.assign(new Error('the webgpu package is not installed (npm install -g webgpu)'), { name: 'GpuFailed' });
  if (mod.globals) Object.assign(globalThis, mod.globals);
  return mod.create([]);
}
function globalDir() { try { return pathToFileURL(path.join(execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), 'x.js')).href; } catch { return null; } }
