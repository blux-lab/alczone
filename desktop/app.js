'use strict';
const byId = id => document.getElementById(id);
const prefix = 'az-preview:';
function read(key, fallback) {
  try { return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback; }
  catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(prefix + key, JSON.stringify(value)); }
  catch { byId('heading').title = 'Yerel depolama kullanılamıyor'; }
}
const list = byId('messages');
const input = byId('message');
byId('emoji').onclick = () => {
  if (input.value.length <= 1998) input.value += '🎮';
  input.focus();
};
byId('motion').checked = read('motion', true);
function applyMotion() {
  document.body.classList.toggle('no-motion', !byId('motion').checked);
}
byId('motion').onchange = () => { save('motion', byId('motion').checked); applyMotion(); };
applyMotion();

let test = null;
let request = 0;
function stopMic() {
  request++;
  if (test) {
    cancelAnimationFrame(test.frame);
    test.stream.getTracks().forEach(track => track.stop());
    if (test.context.state !== 'closed') void test.context.close();
    test = null;
  }
  byId('meter').value = 0;
  byId('mic').textContent = 'Testi başlat';
  byId('micStatus').textContent = '';
}
const titles = {chat:'Genel sohbet', voice:'Sesli oda', dm:'Özel mesajlar', settings:'Ayarlar'};
for (const button of document.querySelectorAll('[data-view]')) {
  button.onclick = () => {
    const view = button.dataset.view;
    if (view !== 'voice') stopMic();
    for (const item of document.querySelectorAll('.view')) item.hidden = item.id !== view;
    for (const item of document.querySelectorAll('nav button')) item.classList.toggle('active', item.dataset.view === view);
    byId('heading').textContent = titles[view];
    if (view === 'chat') list.scrollTop = list.scrollHeight;
  };
}
async function populateDevices() {
  const select = byId('inputDevice');
  const selected = select.value;
  const devices = await navigator.mediaDevices.enumerateDevices();
  select.replaceChildren(new Option('Varsayılan', ''));
  for (const device of devices.filter(device => device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default')) {
    select.add(new Option(device.label || 'Mikrofon ' + select.length, device.deviceId));
  }
  if ([...select.options].some(option => option.value === selected)) select.value = selected;
}
byId('mic').onclick = async () => {
  if (test || byId('mic').textContent === 'İptal') { stopMic(); return; }
  const attempt = ++request;
  byId('mic').textContent = 'İptal';
  let stream;
  let context;
  try {
    const deviceId = byId('inputDevice').value;
    stream = await navigator.mediaDevices.getUserMedia({audio:{
      noiseSuppression: byId('noise').checked,
      echoCancellation: byId('echo').checked,
      ...(deviceId ? {deviceId: {exact: deviceId}} : {})
    }});
    if (attempt !== request) { stream.getTracks().forEach(track => track.stop()); return; }
    context = new AudioContext();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    test = {stream, context, frame: 0};
    byId('mic').textContent = 'Testi durdur';
    function measure() {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      byId('meter').value = Math.min(1, rms * 4);
      test.frame = requestAnimationFrame(measure);
    }
    measure();
    await populateDevices();
  } catch {
    if (attempt !== request) return;
    if (!test) {
      stream?.getTracks().forEach(track => track.stop());
      if (context && context.state !== 'closed') void context.close();
    }
    stopMic();
    byId('micStatus').textContent = 'Mikrofona erişilemedi. Windows izinlerini ve giriş cihazını kontrol et.';
  }
};
for (const id of ['noise','echo','inputDevice']) byId(id).onchange = stopMic;
document.addEventListener('visibilitychange', () => { if (document.hidden) stopMic(); });
window.addEventListener('pagehide', stopMic);


document.addEventListener('visibilitychange', () => {
  document.body.classList.toggle('background', document.hidden);
});
