const fs = require('fs');
const http = require('http');
const path = require('path');
const zlib = require('zlib');
const ts = require('typescript');

const REPO_ROOT = path.resolve(__dirname, '../..');
const SRC_ROOT = path.join(REPO_ROOT, 'src');

// Minimal deterministic RGBA PNG encoder for local mock screenshot assets
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const l = Buffer.alloc(4);
  l.writeUInt32BE(data.length, 0);
  const cb = Buffer.alloc(4);
  cb.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([l, t, data, cb]);
}
function buildMockDashboardPng(width = 640, height = 400) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (width * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < width; x++) {
      const p = rowOff + 1 + x * 4;
      let r = 14, g = 21, b = 38;
      if (y < 46) {
        r = 26; g = 37; b = 62;
      } else if (x < 130) {
        r = 20; g = 29; b = 50;
      } else if (x > 160 && x < 600 && y > 76 && y < 230) {
        // Bright telemetry chart card area
        r = 18; g = 46; b = 78;
        if (Math.abs(y - (165 - Math.round(Math.sin(x * 0.04) * 35))) < 4) {
          r = 56; g = 189; b = 248;
        }
      } else if (x > 160 && x < 600 && y > 250 && y < 370) {
        r = 19; g = 52; b = 56;
        if ((x - 170) % 90 < 56 && y > 280 && y < 350) {
          r = 16; g = 185; b = 129;
        }
      }
      raw[p] = r; raw[p + 1] = g; raw[p + 2] = b; raw[p + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildMockSineWav(durationSec = 2.0, sampleRate = 48000, freqHz = 440) {
  const numSamples = Math.round(durationSec * sampleRate);
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i++) {
    const val = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 0.25 * 32767);
    buf.writeInt16LE(val, 44 + i * 2);
  }
  return buf;
}

/**
 * Lightweight browser-safe CommonJS module bundler using repo's `typescript` compiler.
 * Bundles a fixed allowlist of pure TypeScript modules + `mediabunny` browser ESM/UMD into `/lab-bundle.js`.
 */
function buildLabBrowserBundle() {
  const tsModuleFiles = [
    'lib/motion-graphics/types.ts',
    'lib/motion-graphics/procedural-fx-canvas.ts',
    'lib/motion-graphics/evaluator.ts',
    'lib/motion-graphics/canvas-renderer.ts',
    'lib/motion-graphics/font-preflight.ts',
    'lib/composition/audio-curves.ts',
    'lib/composition/media-crop.ts',
    'lib/composition/transition-evaluator.ts',
    'lib/composition/trusted-mp4-muxer.ts',
    'lib/creative-brain/compiler/copy-sanitizer.ts',
    'lib/creative-brain/compiler/executable-art-direction.ts',
    'lib/creative-brain/compiler/TimingAndMotionMapper.ts',
    'lib/creative-brain/compiler/typography-director.ts',
    'lib/motion-graphics/composition-builders.ts',
    'lib/creative-brain/compiler/AssetVisualSynthesizer.ts',
    'lib/creative-brain/motion/AIMotionDirectorEngine.ts',
    'lib/creative-brain/compiler/SceneCompiler.ts',
  ];

  const mediabunnyPath = path.join(REPO_ROOT, 'node_modules/mediabunny/dist/bundles/mediabunny.cjs');
  const mediabunnySrc = fs.existsSync(mediabunnyPath)
    ? fs.readFileSync(mediabunnyPath, 'utf8')
    : 'module.exports = {};';

  const moduleEntries = [];

  moduleEntries.push(
    `__modules["mediabunny"] = function(module, exports, require) {\n${mediabunnySrc}\n};`
  );
  // Stub unused sub-dependencies if pulled transitively
  moduleEntries.push(`__modules["@/lib/creative-plan-contract"] = function(module, exports) {
    exports.normalizeCreativeBrainPlan = function() { return { contract: {}, validation: { valid: true, errors: [], warnings: [] } }; };
  };`);
  moduleEntries.push(`__modules["@/lib/creative-brain/validator"] = function(module, exports) {
    exports.validateCreativeProductionPlan = function() { return { valid: true, errors: [], warnings: [] }; };
  };`);
  moduleEntries.push(`__modules["@/lib/creative-brain/types"] = function(module, exports) {
    exports.CREATIVE_PRODUCTION_PLAN_SCHEMA_VERSION = "1.0.0";
  };`);
  moduleEntries.push(`__modules["@/lib/transitions/TransitionRenderer"] = function(module, exports) {
    exports.TransitionRenderer = {};
  };`);

  for (const rel of tsModuleFiles) {
    const abs = path.join(SRC_ROOT, rel);
    const source = fs.readFileSync(abs, 'utf8');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        resolveJsonModule: true,
      },
      fileName: abs,
    });
    const modId = `@/${rel.replace(/\.ts$/, '').replace(/\\/g, '/')}`;
    moduleEntries.push(
      `__modules[${JSON.stringify(modId)}] = function(module, exports, require) {\n${transpiled.outputText}\n};`
    );
  }

  return `(function(global) {
  var __modules = Object.create(null);
  var __cache = Object.create(null);
  function __resolve(baseId, req) {
    if (req === 'mediabunny') return 'mediabunny';
    if (req.indexOf('@/') === 0) return req.replace(/\\.(ts|tsx|js)$/, '');
    if (req.indexOf('./') === 0 || req.indexOf('../') === 0) {
      var parts = baseId.split('/');
      parts.pop();
      var segs = req.split('/');
      for (var i = 0; i < segs.length; i++) {
        if (segs[i] === '.' || segs[i] === '') continue;
        if (segs[i] === '..') { if (parts.length > 1) parts.pop(); }
        else parts.push(segs[i]);
      }
      return parts.join('/').replace(/\\.(ts|tsx|js)$/, '');
    }
    return req;
  }
  function __makeRequire(parentId) {
    return function(req) {
      var id = __resolve(parentId, req);
      if (__cache[id]) return __cache[id].exports;
      var fn = __modules[id] || __modules[id + '/index'];
      if (!fn) {
        console.warn('[VideoLabBundle] Missing module stub:', id, 'from', parentId);
        return {};
      }
      var mod = { exports: {} };
      __cache[id] = mod;
      fn(mod, mod.exports, __makeRequire(id));
      return mod.exports;
    };
  }
  ${moduleEntries.join('\n')}
  var rootReq = __makeRequire('@/lab');
  global.__MUEJAM_LAB__ = {
    CanvasRenderer: rootReq('@/lib/motion-graphics/canvas-renderer').DeterministicMotionGraphicsCanvasRenderer,
    Evaluator: rootReq('@/lib/motion-graphics/evaluator'),
    SceneCompiler: rootReq('@/lib/creative-brain/compiler/SceneCompiler').SceneCompiler,
    AudioCurveEngine: rootReq('@/lib/composition/audio-curves').AudioCurveEngine,
    TransitionEvaluator: rootReq('@/lib/composition/transition-evaluator'),
    TrustedMP4Muxer: rootReq('@/lib/composition/trusted-mp4-muxer').TrustedMP4Muxer,
    FontPreflight: rootReq('@/lib/motion-graphics/font-preflight'),
    AssetVisualSynthesizer: rootReq('@/lib/creative-brain/compiler/AssetVisualSynthesizer'),
  };
})(window);`;
}

function buildLabHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Muejam Video Quality Lab</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 16px; background: #070a12; color: #f8fafc; font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, Arial, sans-serif; }
    .stage-wrap { display: inline-flex; flex-direction: column; gap: 8px; padding: 10px; background: #101626; border: 1px solid #24304d; border-radius: 10px; }
    #lab-label { font-size: 13px; color: #94a3b8; }
    canvas { display: block; background: #050811; border-radius: 6px; }
  </style>
  <script src="/lab-bundle.js"></script>
</head>
<body>
  <div class="stage-wrap">
    <div id="lab-label">Muejam Video Quality Lab Ready</div>
    <canvas id="lab-canvas" width="540" height="960"></canvas>
  </div>
  <script>
    window.__LAB_READY__ = Boolean(window.__MUEJAM_LAB__ && window.__MUEJAM_LAB__.CanvasRenderer);
    window.__LAB_RENDER__ = async function(doc, timeSec, viewW, viewH, labelText) {
      var canvas = document.getElementById('lab-canvas');
      if (canvas.width !== viewW || canvas.height !== viewH) {
        canvas.width = viewW;
        canvas.height = viewH;
      }
      document.getElementById('lab-label').textContent = labelText || (doc.name + ' @ ' + timeSec.toFixed(2) + 's');
      var ctx = canvas.getContext('2d');
      var CR = window.__MUEJAM_LAB__.CanvasRenderer;
      await CR.preloadSceneImages(doc);
      CR.renderScene(ctx, doc, timeSec, viewW, viewH);
      var imgData = ctx.getImageData(0, 0, viewW, viewH).data;
      var nonBg = 0, nearBlack = 0, sumR = 0, sumG = 0, sumB = 0;
      var total = viewW * viewH;
      var bgR = imgData[0], bgG = imgData[1], bgB = imgData[2];
      for (var i = 0; i < imgData.length; i += 4) {
        var r = imgData[i], g = imgData[i+1], b = imgData[i+2];
        sumR += r; sumG += g; sumB += b;
        if (r < 18 && g < 18 && b < 18) nearBlack++;
        if (Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB) > 32) nonBg++;
      }
      return {
        width: viewW,
        height: viewH,
        avgR: Number((sumR / total).toFixed(2)),
        avgG: Number((sumG / total).toFixed(2)),
        avgB: Number((sumB / total).toFixed(2)),
        nearBlackRatio: Number((nearBlack / total).toFixed(4)),
        nonBgRatio: Number((nonBg / total).toFixed(4)),
        failedMedia: CR.getFailedMediaUrls ? CR.getFailedMediaUrls() : [],
        warnings: CR.getLastRenderWarnings ? CR.getLastRenderWarnings() : [],
      };
    };

    window.__LAB_PROBE_AND_EXPORT__ = async function(doc, width, height, fps, totalFrames, audioUrl) {
      var info = {
        hasVideoEncoder: typeof VideoEncoder === 'function',
        hasAudioEncoder: typeof AudioEncoder === 'function',
        hasVideoFrame: typeof VideoFrame === 'function',
        hasOfflineAudioContext: typeof (window.OfflineAudioContext || window.webkitOfflineAudioContext) === 'function',
        videoCodecChecked: null,
        videoCodecSupported: false,
        audioCodecSupported: false,
        audioCodecReason: null,
        exportedMp4Base64: null,
        exportError: null,
        videoChunkCount: 0,
        audioChunkCount: 0,
      };
      if (!info.hasVideoEncoder || !info.hasVideoFrame) {
        info.exportError = 'WebCodecs VideoEncoder/VideoFrame unavailable';
        return info;
      }

      var codecsToTry = ['avc1.42001f', 'avc1.42E01E', 'avc1.4d001f', 'avc1.640028'];
      var chosenVideoConfig = null;
      for (var c = 0; c < codecsToTry.length; c++) {
        var cfg = {
          codec: codecsToTry[c],
          width: width,
          height: height,
          bitrate: 2500000,
          framerate: fps,
          avc: { format: 'annexb' },
        };
        try {
          var sup = await VideoEncoder.isConfigSupported(cfg);
          info.videoCodecChecked = codecsToTry[c];
          if (sup && sup.supported) {
            chosenVideoConfig = cfg;
            info.videoCodecSupported = true;
            break;
          }
        } catch (e) {}
      }

      var audioCfg = { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 };
      if (info.hasAudioEncoder) {
        try {
          var aSup = await AudioEncoder.isConfigSupported(audioCfg);
          info.audioCodecSupported = Boolean(aSup && aSup.supported);
          if (!info.audioCodecSupported) info.audioCodecReason = 'mp4a.40.2 unsupported in AudioEncoder';
        } catch (ae) {
          info.audioCodecReason = String(ae && ae.message || ae);
        }
      }

      if (!chosenVideoConfig) {
        info.exportError = 'No AVC/H.264 codec supported by headless Chromium VideoEncoder';
        return info;
      }

      try {
        var canvas = document.getElementById('lab-canvas');
        canvas.width = width;
        canvas.height = height;
        var ctx = canvas.getContext('2d');
        var CR = window.__MUEJAM_LAB__.CanvasRenderer;
        var Muxer = window.__MUEJAM_LAB__.TrustedMP4Muxer;
        var imgBitmaps = new Map();
        var urlsToPreload = Array.from(new Set(
          (doc.elements || [])
            .map(function(el) { return el && (el.mediaUrl || el.src); })
            .filter(Boolean)
        ));
        await Promise.all(urlsToPreload.map(function(u) {
          return new Promise(function(resolve) {
            var im = new Image();
            im.onload = function() {
              imgBitmaps.set(u, im);
              resolve(null);
            };
            im.onerror = function() { resolve(null); };
            im.src = u;
          });
        }));
        CR.preloadSceneImages(doc);

        var muxer = new Muxer({
          width: width,
          height: height,
          fps: fps,
          durationSeconds: totalFrames / fps,
          hasAudio: info.audioCodecSupported,
          audioSampleRate: 48000,
          audioChannels: 2,
          fastStart: true,
        });
        await muxer.start();

        var vQueue = [];
        var vEnc = new VideoEncoder({
          output: function(chunk, meta) {
            info.videoChunkCount++;
            vQueue.push(muxer.addVideoChunk(chunk, meta));
          },
          error: function(err) {
            info.exportError = 'VideoEncoder error: ' + (err && err.message || String(err));
          },
        });
        vEnc.configure(chosenVideoConfig);

        for (var f = 0; f < totalFrames; f++) {
          var t = f / fps;
          CR.renderScene(ctx, doc, t, width, height, imgBitmaps);
          var vf = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / fps), duration: Math.round(1e6 / fps) });
          vEnc.encode(vf, { keyFrame: f % 15 === 0 });
          vf.close();
        }
        await vEnc.flush();
        vEnc.close();
        await Promise.all(vQueue);

        if (info.audioCodecSupported && info.hasOfflineAudioContext) {
          var durationSec = totalFrames / fps;
          var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
          var oac = new OAC(2, Math.round(durationSec * 48000), 48000);
          if (audioUrl) {
            var aRes = await fetch(audioUrl);
            var aBuf = await aRes.arrayBuffer();
            var decoded = await oac.decodeAudioData(aBuf);
            var srcNode = oac.createBufferSource();
            srcNode.buffer = decoded;
            srcNode.connect(oac.destination);
            srcNode.start(0);
          } else {
            var osc = oac.createOscillator();
            var gain = oac.createGain();
            osc.frequency.value = 330;
            gain.gain.value = 0.25;
            osc.connect(gain);
            gain.connect(oac.destination);
            osc.start(0);
            osc.stop(durationSec);
          }
          var renderedAudio = await oac.startRendering();

          var aQueue = [];
          var aEnc = new AudioEncoder({
            output: function(chunk, meta) {
              info.audioChunkCount++;
              aQueue.push(muxer.addAudioChunk(chunk, meta));
            },
            error: function(err) {
              info.audioCodecReason = 'AudioEncoder error: ' + (err && err.message || String(err));
            },
          });
          aEnc.configure(audioCfg);

          var ch0 = renderedAudio.getChannelData(0);
          var ch1 = renderedAudio.getChannelData(1);
          var frameStep = 1024;
          for (var s = 0; s < renderedAudio.length; s += frameStep) {
            var count = Math.min(frameStep, renderedAudio.length - s);
            var planar = new Float32Array(count * 2);
            planar.set(ch0.subarray(s, s + count), 0);
            planar.set(ch1.subarray(s, s + count), count);
            var audioData = new AudioData({
              format: 'f32-planar',
              sampleRate: 48000,
              numberOfFrames: count,
              numberOfChannels: 2,
              timestamp: Math.round((s / 48000) * 1e6),
              data: planar,
            });
            aEnc.encode(audioData);
            audioData.close();
          }
          await aEnc.flush();
          aEnc.close();
          await Promise.all(aQueue);
        }

        var mp4Bytes = await muxer.finalize();
        var bin = '';
        var bytes = new Uint8Array(mp4Bytes);
        for (var i = 0; i < bytes.length; i += 8192) {
          bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        }
        info.exportedMp4Base64 = btoa(bin);
        return info;
      } catch (ex) {
        info.exportError = String(ex && ex.stack || ex);
        return info;
      }
    };
  </script>
</body>
</html>`;
}

async function startLabServer(options = {}) {
  const bundleJs = buildLabBrowserBundle();
  const html = buildLabHtml();
  const mockPng = buildMockDashboardPng(640, 400);
  const mockWav = buildMockSineWav(2.0, 48000, 440);
  const customFixtures = options.customFixtures || {};

  const server = http.createServer((req, res) => {
    const u = (req.url || '/').split('?')[0];
    if (customFixtures[u]) {
      const fx = customFixtures[u];
      res.writeHead(200, {
        'Content-Type': fx.contentType || 'application/octet-stream',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(fx.buffer);
      return;
    }
    if (u === '/' || u === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (u === '/lab-bundle.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(bundleJs);
      return;
    }
    if (u === '/fixtures/dashboard.png') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' });
      res.end(mockPng);
      return;
    }
    if (u === '/fixtures/tone.wav') {
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'Access-Control-Allow-Origin': '*' });
      res.end(mockWav);
      return;
    }
    if (u === '/favicon.ico') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (u === '/api/asset-proxy') {
      const parsed = new URL(req.url, 'http://127.0.0.1');
      const target = parsed.searchParams.get('url') || '';
      try {
        const targetPath = new URL(target, 'http://127.0.0.1').pathname;
        if (customFixtures[targetPath]) {
          const fx = customFixtures[targetPath];
          res.writeHead(200, {
            'Content-Type': fx.contentType || 'application/octet-stream',
            'Access-Control-Allow-Origin': '*',
          });
          res.end(fx.buffer);
          return;
        }
      } catch {}
      if (target.includes('dashboard.png')) {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' });
        res.end(mockPng);
        return;
      }
      if (target.endsWith('.wav') || target.endsWith('.mp3')) {
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'Access-Control-Allow-Origin': '*' });
        res.end(mockWav);
        return;
      }
    }
    console.warn('[VideoLabServer] 404 for URL:', req.url);
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

module.exports = {
  startLabServer,
  buildLabBrowserBundle,
  buildMockDashboardPng,
  buildMockSineWav,
};
