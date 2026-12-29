// Finds a graphics card through WebGPU: navigator.gpu in a browser or Deno, or the optional `webgpu`
// package (Dawn) in Node, which Vramnest does not install itself. Asks for the card's own limits, since the
// defaults (128 MB per buffer) are too small for the output layer of most models.
let found = null;

export async function gpuApi() {
  if (globalThis.navigator?.gpu) return globalThis.navigator.gpu;
  if (typeof process !== 'undefined' && process.versions?.node) {
    let m; try { m = await import('webgpu'); } catch { return null; }
    if (m.globals) Object.assign(globalThis, m.globals);
    return m.create([]);
  }
  return null;
}

// → { device, info } or null when there is no usable card
// api: a GPU object to use instead of navigator.gpu (the command line passes the webgpu package's)
export async function openGpu({ powerPreference = 'high-performance', api = null } = {}) {
  if (found) return found;
  api = api || await gpuApi(); if (!api) return null;
  const adapter = await api.requestAdapter({ powerPreference }); if (!adapter) return null;
  const L = adapter.limits, want = ['maxStorageBufferBindingSize', 'maxBufferSize', 'maxComputeWorkgroupStorageSize', 'maxComputeInvocationsPerWorkgroup', 'maxComputeWorkgroupsPerDimension', 'maxStorageBuffersPerShaderStage'];
  const requiredLimits = Object.fromEntries(want.filter(k => L[k] !== undefined).map(k => [k, L[k]]));
  const requiredFeatures = adapter.features.has('shader-f16') ? ['shader-f16'] : [];
  const device = await adapter.requestDevice({ requiredLimits, requiredFeatures });
  const i = adapter.info || {};
  const info = { vendor: i.vendor || '', architecture: i.architecture || '', description: i.description || '', fallback: !!i.isFallbackAdapter,
    f16: requiredFeatures.length > 0, maxBuffer: Math.min(L.maxStorageBufferBindingSize, L.maxBufferSize) };
  const V = { amd: 'AMD', google: 'Google', nvidia: 'NVIDIA', intel: 'Intel', apple: 'Apple', qualcomm: 'Qualcomm', arm: 'Arm' }[info.vendor] || info.vendor;
  // Dawn in Node puts the driver in description and the card in device ("amd-radeon-tm-graphics"); Chrome usually leaves both empty
  const desc = /driver/i.test(info.description) ? '' : info.description, dev = (i.device || '').replace(/-tm\b/g, '').split('-').filter(Boolean).map(w => w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)).join(' ');
  info.name = desc || dev || (V ? `${V} graphics${info.architecture ? ' (' + info.architecture + ')' : ''}` : 'your graphics card');
  device.lost.then(e => { if (found && found.device === device) found = null; info.lost = e.message || e.reason || 'lost'; });
  return found = { device, info };
}
