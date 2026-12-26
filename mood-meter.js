// Mood Meter in the browser: finds faces and reads expressions on the visitor's own device.
// Models: YuNet (MIT) and Progressive Teacher / MobileFaceNet (Apache 2.0), from the OpenCV Zoo.
{
const NAMES = ['angry', 'disgust', 'fearful', 'happy', 'neutral', 'sad', 'surprised'];
const COLOURS = ['#e0402f', '#7a8f2a', '#8a5fd0', '#e8a200', '#7d8794', '#2f6fe0', '#e0509a'];
const ZOO = 'https://media.githubusercontent.com/media/opencv/opencv_zoo/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/';
const FILES = [
  [ZOO + 'face_detection_yunet/face_detection_yunet_2023mar.onnx', 232589],
  [ZOO + 'facial_expression_recognition/facial_expression_recognition_mobilefacenet_2022july.onnx', 4791892],
];
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const TEMPLATE = [[38.29, 51.70], [73.53, 51.50], [56.03, 71.74], [41.55, 92.37], [70.73, 92.20]];
const SIZE = 640, FACE = 112;
const $ = id => document.getElementById(id);
const stage = $('mm-stage'), view = stage.getContext('2d'), say = t => { $('mm-say').textContent = t; };
const canvas = size => { const c = document.createElement('canvas'); c.width = c.height = size; return c.getContext('2d', {willReadFrequently: true}); };
const small = canvas(SIZE), crop = canvas(FACE);
let loading, detector, classifier, stream, run = 0, photo, faces = [], picked = 0, smooth, history = [];

// ---- Loading ----
const addScript = src => new Promise((ok, fail) => {
  const s = document.createElement('script'); s.src = src; s.crossOrigin = 'anonymous'; s.onload = ok; s.onerror = () => fail(Error('script')); document.head.append(s);
});
const download = async (url, onBytes) => {
  const r = await fetch(url); if (!r.ok) throw Error('model ' + r.status);
  const parts = [], reader = r.body.getReader();
  for (;;) { const {done, value} = await reader.read(); if (done) break; parts.push(value); onBytes(value.length); }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
};
const load = () => loading ||= (async () => {
  const bar = $('mm-load'), total = FILES.reduce((n, f) => n + f[1], 0); let got = 0;
  bar.hidden = false; bar.value = 0; say('Loading the models. This happens once.');
  const step = n => { got += n; bar.value = got / total; };
  const [, ...models] = await Promise.all([addScript(ORT + 'ort.wasm.min.js'), ...FILES.map(f => download(f[0], step))]);
  say('Starting the models.');
  ort.env.wasm.wasmPaths = ORT; ort.env.wasm.numThreads = 1;
  detector = await ort.InferenceSession.create(models[0], {logSeverityLevel: 3});
  classifier = await ort.InferenceSession.create(models[1], {logSeverityLevel: 3});
  bar.hidden = true;
})().catch(e => { loading = null; $('mm-load').hidden = true; throw e; });

// ---- Vision ----
const overlap = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return w * h / (a.w * a.h + b.w * b.h - w * h);
};
const findFaces = async (source, W, H) => {
  const k = SIZE / Math.max(W, H);
  small.fillStyle = '#000'; small.fillRect(0, 0, SIZE, SIZE); small.drawImage(source, 0, 0, W * k, H * k);
  const px = small.getImageData(0, 0, SIZE, SIZE).data, n = SIZE * SIZE, input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { input[i] = px[4 * i + 2]; input[n + i] = px[4 * i + 1]; input[2 * n + i] = px[4 * i]; }
  const out = await detector.run({input: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE])}), found = [];
  for (const s of [8, 16, 32]) {
    const cls = out['cls_' + s].data, obj = out['obj_' + s].data, box = out['bbox_' + s].data, kps = out['kps_' + s].data, cols = SIZE / s;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])));
      if (score < .8) continue;
      const c = i % cols, r = Math.floor(i / cols), w = Math.exp(box[4 * i + 2]) * s, h = Math.exp(box[4 * i + 3]) * s;
      const points = [0, 1, 2, 3, 4].map(j => [(kps[10 * i + 2 * j] + c) * s / k, (kps[10 * i + 2 * j + 1] + r) * s / k]);
      found.push({score, x: ((c + box[4 * i]) * s - w / 2) / k, y: ((r + box[4 * i + 1]) * s - h / 2) / k, w: w / k, h: h / k, points});
    }
  }
  found.sort((a, b) => b.score - a.score);
  const kept = []; for (const f of found) if (kept.every(o => overlap(o, f) < .3)) kept.push(f);
  return kept.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 12);
};
// Least-squares rotation, scale and shift that move the landmarks onto the template.
const align = points => {
  const mean = p => [0, 1].map(j => p.reduce((n, q) => n + q[j], 0) / p.length), [mx, my] = mean(points), [tx, ty] = mean(TEMPLATE);
  let a = 0, b = 0, d = 0;
  points.forEach((p, i) => { const x = p[0] - mx, y = p[1] - my, u = TEMPLATE[i][0] - tx, v = TEMPLATE[i][1] - ty; a += x * u + y * v; b += x * v - y * u; d += x * x + y * y; });
  a /= d; b /= d; return [a, b, -b, a, tx - a * mx + b * my, ty - b * mx - a * my];
};
const readExpression = async (source, W, H, face) => {
  crop.setTransform(1, 0, 0, 1, 0, 0); crop.fillStyle = '#000'; crop.fillRect(0, 0, FACE, FACE);
  crop.setTransform(...align(face.points)); crop.imageSmoothingQuality = 'high'; crop.drawImage(source, 0, 0, W, H);
  const px = crop.getImageData(0, 0, FACE, FACE).data, n = FACE * FACE, data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) data[c * n + i] = px[4 * i + c] / 127.5 - 1;
  const scores = [...(await classifier.run({data: new ort.Tensor('float32', data, [1, 3, FACE, FACE])})).label.data];
  const top = Math.max(...scores), e = scores.map(s => Math.exp(s - top)), sum = e.reduce((x, y) => x + y);
  return e.map(x => x / sum);
};
const best = p => p.indexOf(Math.max(...p));

// ---- Drawing ----
const bars = p => NAMES.forEach((name, i) => {
  const row = $('mm-bars').children[i], v = p ? p[i] : 0;
  row.querySelector('i').style.width = v * 100 + '%'; row.querySelector('b').textContent = p ? Math.round(v * 100) + '%' : '';
  row.classList.toggle('top', !!p && best(p) === i);
});
const paint = (source, W, H, mirror) => {
  if (stage.width !== W || stage.height !== H) { stage.width = W; stage.height = H; }
  view.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? W : 0, 0); view.drawImage(source, 0, 0, W, H); view.setTransform(1, 0, 0, 1, 0, 0);
  const u = Math.max(W, H) / 640, X = x => mirror ? W - x : x;
  faces.forEach((f, n) => {
    if (!f.p) return;
    const i = best(f.p), x = mirror ? W - f.x - f.w : f.x, text = NAMES[i] + ' ' + Math.round(f.p[i] * 100) + '%';
    view.strokeStyle = view.fillStyle = COLOURS[i]; view.lineWidth = (n === picked ? 4 : 2) * u; view.strokeRect(x, f.y, f.w, f.h);
    view.font = '600 ' + 17 * u + 'px Figtree,sans-serif';
    const w = view.measureText(text).width + 14 * u, y = f.y > 28 * u ? f.y - 27 * u : f.y;
    const left = Math.max(0, Math.min(x, W - w)); view.fillRect(left, y, w, 27 * u); view.fillStyle = i === 3 ? '#22040f' : '#fff'; view.fillText(text, left + 7 * u, y + 19 * u);
    if ($('mm-marks').checked) { view.fillStyle = '#fff'; view.strokeStyle = '#1b3df0'; view.lineWidth = 2 * u; f.points.forEach(q => { view.beginPath(); view.arc(X(q[0]), q[1], 4 * u, 0, 7); view.fill(); view.stroke(); }); }
  });
};
const strip = () => { $('mm-strip').hidden = !history.length; $('mm-strip').replaceChildren(...history.map(i => { const s = document.createElement('s'); s.style.background = COLOURS[i]; return s; })); };
const repaint = () => { if (photo) paint(photo, photo.width, photo.height); };

// ---- Photo and webcam ----
const stop = () => {
  run++; if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; $('mm-cam').textContent = 'Use my webcam';
};
const fail = e => { console.error(e); say('The models could not be loaded. Check your connection and try again.'); };
const usePhoto = async file => {
  if (!file) return;
  stop(); const me = run; history = []; strip(); $('mm-empty').hidden = true;
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { say('That file could not be opened as a photo. Try a JPG or PNG.'); return; }
  const k = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height)), c = document.createElement('canvas');
  c.width = Math.round(bitmap.width * k); c.height = Math.round(bitmap.height * k);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bitmap, 0, 0, c.width, c.height);
  photo = c; faces = []; picked = 0; bars(); repaint();
  try { await load(); } catch (e) { return fail(e); }
  if (me !== run) return;
  const t = performance.now(), found = await findFaces(c, c.width, c.height);
  for (const f of found) f.p = await readExpression(c, c.width, c.height, f);
  if (me !== run) return;
  faces = found; repaint(); bars(found[0] && found[0].p);
  say(found.length ? (found.length === 1 ? '1 face' : found.length + ' faces') + ' read in ' + Math.round(performance.now() - t) + ' ms on your device.' + (found.length > 1 ? ' Select a face to see its bars.' : '') : 'No face found. Try a clear photo taken from the front.');
};
const useCamera = async () => {
  if (stream) { stop(); say('Webcam off.'); return; }
  stop(); const me = run; photo = null; faces = []; picked = 0; smooth = null; history = []; strip(); bars();
  try { await load(); } catch (e) { return fail(e); }
  if (me !== run) return;
  let s;
  try { say('Allow the camera when your browser asks.'); s = await navigator.mediaDevices.getUserMedia({video: {facingMode: 'user', width: 640, height: 480}}); }
  catch { say('The webcam is not available. You can still use a photo.'); return; }
  if (me !== run) { s.getTracks().forEach(t => t.stop()); return; }
  stream = s; $('mm-cam').textContent = 'Stop webcam'; $('mm-empty').hidden = true;
  const video = document.createElement('video'); video.playsInline = video.muted = true; video.srcObject = s; await video.play();
  let rate = 0, tick = 0;
  while (me === run) {
    const t = performance.now(), W = video.videoWidth, H = video.videoHeight, found = (await findFaces(video, W, H)).slice(0, 1);
    if (found[0]) { const p = await readExpression(video, W, H, found[0]); smooth = smooth ? smooth.map((v, i) => .7 * v + .3 * p[i]) : p; found[0].p = smooth; } else smooth = null;
    if (me !== run) break;
    faces = found; paint(video, W, H, true); bars(smooth);
    rate = rate ? .9 * rate + .1 * (performance.now() - t) : performance.now() - t;
    if (tick++ % 8 === 0) { say(smooth ? 'Reading your expression, about ' + Math.max(1, Math.round(1000 / rate)) + ' times a second.' : 'Looking for a face.'); if (smooth) { history.push(best(smooth)); history = history.slice(-60); strip(); } }
    await new Promise(requestAnimationFrame);
  }
};
NAMES.forEach((name, i) => {
  const row = document.createElement('div'); row.innerHTML = '<span></span><em><i></i></em><b></b>';
  row.querySelector('span').textContent = name; row.querySelector('i').style.background = COLOURS[i]; $('mm-bars').append(row);
});
$('mm-file').onchange = e => { usePhoto(e.target.files[0]); e.target.value = ''; };
$('mm-cam').onclick = useCamera;
if (!(self.isSecureContext && navigator.mediaDevices)) { $('mm-cam').disabled = true; $('mm-note').hidden = false; }
$('mm-marks').onchange = repaint;
stage.onclick = e => {
  if (!photo) return;
  const r = stage.getBoundingClientRect(), x = (e.clientX - r.left) * stage.width / r.width, y = (e.clientY - r.top) * stage.height / r.height;
  const n = faces.findIndex(f => x > f.x && x < f.x + f.w && y > f.y && y < f.y + f.h); if (n >= 0) { picked = n; repaint(); bars(faces[n].p); }
};
const box = $('mm-box');
box.ondragover = e => { e.preventDefault(); box.classList.add('drop'); };
box.ondragleave = () => box.classList.remove('drop');
box.ondrop = e => { e.preventDefault(); box.classList.remove('drop'); usePhoto(e.dataTransfer.files[0]); };
document.addEventListener('visibilitychange', () => { if (document.hidden && stream) { stop(); say('Webcam turned off because you left the page.'); } });
}
