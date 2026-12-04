let detector;
let step = '识别库';
const base = new URL('./', self.location.href).href;
const mirrors = [base, 'https://cdn.jsdelivr.net/gh/TazevuJek17/starlit-christmas-tree-mobile@a053cfffe7ba3d494b6f907391acb58243a2bfc5/'];

function report(message) {
  self.postMessage({type: 'progress', message});
}

async function download(name, label, expectedSize) {
  step = label;
  for (const [index, origin] of mirrors.entries()) {
    const controller = new AbortController();
    let timer;
    const resetTimeout = () => {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), 18000);
    };
    report('正在下载' + label + (index ? '（备用线路）' : '') + '…');
    resetTimeout();
    try {
      const response = await fetch(origin + name, {signal: controller.signal});
      if (!response.ok) throw Error('HTTP ' + response.status);
      if (!response.body) return new Uint8Array(await response.arrayBuffer());
      const reader = response.body.getReader();
      const chunks = [];
      let received = 0;
      let lastReport = 0;
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        resetTimeout();
        chunks.push(value);
        received += value.length;
        if (Date.now() - lastReport > 250) {
          lastReport = Date.now();
          const percent = Math.min(99, Math.floor(received / expectedSize * 100));
          report(label + ' ' + percent + '% · ' + (received / 1048576).toFixed(1) + ' MB');
        }
      }
      const bytes = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      if (received !== expectedSize) throw Error('文件下载不完整');
      return bytes;
    } catch (error) {
      controller.abort();
      if (index === mirrors.length - 1) throw error;
    } finally {
      clearTimeout(timer);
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
