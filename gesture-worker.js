let detector;
let step = '识别库';
const base = new URL('./', self.location.href).href;
const revision = 'fd638cfe3614d4da8efb856c09480264fd0ea2f1';
const mirrors = [
  'https://gcore.jsdelivr.net/gh/TazevuJek17/starlit-christmas-tree-mobile@' + revision + '/',
  'https://fastly.jsdelivr.net/gh/TazevuJek17/starlit-christmas-tree-mobile@' + revision + '/',
  base
];
const assets = {
  'hand_landmarker.task': {packed: 5813795, hash: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'},
  'vision_wasm_internal.wasm': {packed: 2899604, hash: 'f00ec4731faa23b3e714d00e88d4d10e2df5c0a427d3a2b4ae6e3526fdd14ef7'},
  'vision_wasm_nosimd_internal.wasm': {packed: 2896260, hash: '3821ea9b1f7fb8c549ef2a064ef5c85750bf375c545a49fd6eea0df44a95f1f4'}
};
let preferredOrigin;

function report(message) {
  self.postMessage({type: 'progress', message});
}

async function fastestOrigin(path) {
  report('正在自动选择下载线路…');
  const controllers = mirrors.map(() => new AbortController());
  try {
    return await Promise.any(mirrors.map(async (origin, index) => {
      const controller = controllers[index];
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const response = await fetch(origin + path, {headers: {Range: 'bytes=0-32767'}, signal: controller.signal});
        if (!response.ok || !response.body) throw Error('线路不可用');
        const reader = response.body.getReader();
        let size = 0;
        while (size < 32768) {
          const {done, value} = await reader.read();
          if (done) break;
          size += value.length;
        }
        if (!size) throw Error('空响应');
        return origin;
      } finally {
        clearTimeout(timer);
      }
    }));
  } catch {
    return base;
  } finally {
    controllers.forEach(controller => controller.abort());
  }
}

async function verified(bytes, name, size) {
  if (bytes.length !== size) throw Error('文件下载不完整');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  if (hash !== assets[name].hash) throw Error('文件校验失败');
  return bytes;
}

async function download(name, label, expectedSize) {
  step = label;
  let cache;
  const key = base + 'cached-assets/' + assets[name].hash;
  try {
    cache = await caches.open('christmas-gesture-assets-v1');
    const saved = await cache.match(key);
    if (saved) {
      const bytes = await verified(new Uint8Array(await saved.arrayBuffer()), name, expectedSize);
      report(label + '已从本机缓存读取');
      return bytes;
    }
  } catch { /* Storage can be unavailable in private browsing. */ }
  const packed = typeof DecompressionStream !== 'undefined';
  const path = name + (packed ? '.gz' : '');
  const transferSize = packed ? assets[name].packed : expectedSize;
  preferredOrigin ??= await fastestOrigin(path);
  const origins = [preferredOrigin, ...mirrors.filter(origin => origin !== preferredOrigin)];
  for (const [index, origin] of origins.entries()) {
    const controller = new AbortController();
    let idleTimer;
    const started = Date.now();
    let received = 0;
    const resetTimeout = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => controller.abort(), 12000);
    };
    const slowTimer = setInterval(() => {
      const elapsed = (Date.now() - started) / 1000;
      if (elapsed >= 5 && received / elapsed < 24000) controller.abort();
    }, 1000);
    const totalTimer = setTimeout(() => controller.abort(), 90000);
    report('正在下载' + label + (index ? '（正在切换线路）' : '') + '…');
    resetTimeout();
    try {
      const response = await fetch(origin + path, {signal: controller.signal});
      if (!response.ok) throw Error('HTTP ' + response.status);
      const chunks = [];
      let bytes;
      if (response.body) {
        const reader = response.body.getReader();
        let lastReport = 0;
        while (true) {
          const {done, value} = await reader.read();
          if (done) break;
          resetTimeout();
          chunks.push(value);
          received += value.length;
          if (Date.now() - lastReport >= 250) {
            lastReport = Date.now();
            const percent = Math.min(99, Math.floor(received / transferSize * 100));
            const speed = received / Math.max(1, (Date.now() - started) / 1000) / 1024;
            report(label + ' ' + percent + '% · ' + Math.round(speed) + ' KB/s');
          }
        }
        bytes = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.length;
        }
      } else {
        bytes = new Uint8Array(await response.arrayBuffer());
      }
      if (packed && bytes[0] === 31 && bytes[1] === 139) {
        report('正在解压' + label + '…');
        const unpacked = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        bytes = new Uint8Array(await new Response(unpacked).arrayBuffer());
      }
      await verified(bytes, name, expectedSize);
      preferredOrigin = origin;
      try { await cache?.put(key, new Response(bytes)); } catch { /* Continue if storage is full. */ }
      return bytes;
    } catch (error) {
      controller.abort();
      if (index === origins.length - 1) throw error;
    } finally {
      clearTimeout(idleTimer);
      clearTimeout(totalTimer);
      clearInterval(slowTimer);
    }
  }
}

async function initialize() {
  report('正在加载识别库…');
  const {FilesetResolver, HandLandmarker} = await import(base + 'vision_bundle.mjs');
  step = '运行文件';
  const files = await FilesetResolver.forVisionTasks(base.slice(0, -1));
  const wasmName = files.wasmBinaryPath.split('/').pop();
  const wasmSize = wasmName.includes('nosimd') ? 9448638 : 9574032;
  const wasm = await download(wasmName, '运行文件', wasmSize);
  const model = await download('hand_landmarker.task', '手势模型', 7819105);
  step = '模型初始化';
  report('模型已下载，正在初始化…');
  const wasmUrl = URL.createObjectURL(new Blob([wasm], {type: 'application/wasm'}));
  try {
    detector = await HandLandmarker.createFromOptions({...files, wasmBinaryPath: wasmUrl}, {
      baseOptions: {modelAssetBuffer: model, delegate: 'CPU'},
      runningMode: 'VIDEO', numHands: 1,
      minHandDetectionConfidence: .55, minHandPresenceConfidence: .55, minTrackingConfidence: .55
    });
  } finally {
    URL.revokeObjectURL(wasmUrl);
  }
  self.postMessage({type: 'ready'});
}

self.onmessage = async ({data}) => {
  try {
    if (data.type === 'init') await initialize();
    if (data.type === 'frame') {
      try {
        const result = detector.detectForVideo(data.image, data.timestamp);
        self.postMessage({type: 'result', landmarks: result.landmarks});
      } finally {
        data.image.close?.();
      }
    }
  } catch (error) {
    self.postMessage({type: 'error', message: step + '失败，请点击重试', detail: String(error)});
  }
};
