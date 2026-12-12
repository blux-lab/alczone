import { createClient } from '@supabase/supabase-js';
import { Room, RoomEvent, Track } from 'livekit-client';

const config = window.AZ_CONFIG;
const $ = id => document.getElementById(id);
const make = (tag, value, cls) => {
  const element = document.createElement(tag);
  if (value) element.textContent = value;
  if (cls) element.className = cls;
  return element;
};
if (config?.url && config?.anonKey) start();

function start() {
  const auth = $('cloud-auth');
  const workspace = document.querySelector('main');
  const form = $('cloud-login');
  const log = $('messages');
  const composer = $('composer');
  const status = $('cloud-status');
  const membersList = $('cloud-members');

  const audio = new Map();
  const storage = {
    getItem: () => window.azDesktop?.getSession() ?? null,
    setItem: (_key, value) => window.azDesktop?.setSession(value),
    removeItem: () => window.azDesktop?.clearSession()
  };
  const db = createClient(config.url, config.anonKey, {
    auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
  let self;
  let recipient = null;
  let members = [];
  let chatFeed;
  let room;
  let muted = false;
  let deafened = false;
  let pttPressed = false;
  let refreshGeneration = 0;
  let joinGeneration = 0;
  let lastMembershipCheck = 0;
  let roomBusy = false;
  let micQueue = Promise.resolve();
  document.body.classList.add('cloud-ready');
  workspace.hidden = true;
  auth.hidden = false;

  function report(text) { status.textContent = text; }
  function reportVoice(text) { $('cloud-voice-status').textContent = text; }

  async function checkMembership() {
    if (!self) return;
    const { data, error } = await db.from('members').select('id,username,role,enabled').eq('id', self.id).maybeSingle();
    if (!error && !data?.enabled) await logout('Üyeliğin devre dışı.');
  }

  async function logout(message = '') {
    self = undefined;
    log.replaceChildren();
    $('message').value = '';
    $('cloud-people').replaceChildren();
    membersList.replaceChildren();
    refreshGeneration++;
    await leave();
    if (chatFeed) await db.removeChannel(chatFeed);
    chatFeed = undefined;
    try { await db.auth.signOut({ scope: 'local' }); }
    finally {
      await storage.removeItem();
          workspace.hidden = true;
      auth.hidden = false;
      $('cloud-auth-status').textContent = message;
    }
  }

  async function enter() {
    const { data: { user } } = await db.auth.getUser();
    if (!user) return false;
    const { data } = await db.from('members').select('id,username,role,enabled').eq('id', user.id).maybeSingle();
    if (!data?.enabled) return false;
    self = data;
    recipient = null;
    $('displayName').textContent = self.username;
    document.querySelector('.profile .avatar').textContent = self.username[0].toLocaleUpperCase('tr');
    document.querySelector('nav [data-view="chat"]').click();
    $('sideName').textContent = self.username;
    $('cloud-owner').hidden = self.role !== 'owner';
    workspace.hidden = false;
    auth.hidden = true;
    await db.rpc('touch_presence');
    await loadMembers();
    if (chatFeed) await db.removeChannel(chatFeed);
    chatFeed = db.channel('zone-messages')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => void refresh())
      .subscribe(state => {
        if (state === 'SUBSCRIBED') void refresh();
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') report('Canlı bağlantı kesildi. Yeniden bağlanılıyor.');
      });
    await refresh();
    return true;
  }

  async function loadMembers() {
    const { data, error } = await db.from('members').select('id,username,role,enabled,last_seen').order('username');
    if (error || !self) return;
    members = data;
    membersList.replaceChildren();
    $('cloud-people').replaceChildren();
    $('cloud-admin-members').replaceChildren();
    for (const member of members) {
      if (member.enabled) {
        const online = member.id === self.id || Date.now() - Date.parse(member.last_seen) < 75000;
        const row = make('div', '', 'cloud-member');
        row.append(make('span', '●', online ? 'online' : 'offline'), document.createTextNode(' ' + member.username));
        row.append(make('small', online ? 'Çevrimiçi' : 'Çevrimdışı'));
        membersList.append(row);
        if (member.id !== self.id) {
          const button = make('button', member.username);
          button.onclick = () => selectConversation(member);
          $('cloud-people').append(button);
        }
      }
      if (self.role === 'owner' && member.id !== self.id) {
        const button = make('button', member.username + (member.enabled ? ' · Devre dışı bırak' : ' · Etkinleştir'));
        button.onclick = async () => {
          const { error } = await db.rpc('set_member_enabled', { target_id: member.id, active: !member.enabled });
          if (error) report(error.message);
          else await loadMembers();
        };
        $('cloud-admin-members').append(button);
      }
    }
  }

  function selectConversation(member) {
    document.querySelector('nav [data-view="chat"]').click();
    recipient = member?.id ?? null;
    $('heading').textContent = member ? member.username : 'Genel sohbet';
    void refresh();
  }

  async function refresh() {
    const generation = ++refreshGeneration;
    if (!self) return;
    const peer = recipient;
    const query = db.from('messages').select('id,sender,recipient,body,created_at')
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100);
    const result = await (peer
      ? query.or('and(sender.eq.' + self.id + ',recipient.eq.' + peer + '),and(sender.eq.' + peer + ',recipient.eq.' + self.id + ')')
      : query.is('recipient', null));
    if (generation !== refreshGeneration || !self) return;
    if (result.error) { report('Mesaj geçmişi alınamadı.'); return; }
    const rows = result.data.reverse();
    const ids = rows.map(row => row.id);
    const reactions = ids.length
      ? await db.from('reactions').select('message_id,member_id,emoji').in('message_id', ids)
      : { data: [] };
    if (generation !== refreshGeneration || !self) return;

    const initial = log.dataset.conversation !== (peer || 'general');
    const nearEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const scrollTop = log.scrollTop;
    log.dataset.conversation = peer || 'general';
    log.replaceChildren();
    if (!rows.length) log.append(make('p', 'Henüz mesaj yok.'));
    for (const item of rows) {

      const author = members.find(member => member.id === item.sender)?.username || 'Takım üyesi';
      const row = make('article', '', 'message');
      const content = make('div');
      const timing = new Date(item.created_at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
      content.append(make('b', author), make('time', timing), make('p', item.body));
      const likes = reactions.data?.filter(reaction => reaction.message_id === item.id && reaction.emoji === '👍') ?? [];
      const liked = likes.some(reaction => reaction.member_id === self.id);
      const button = make('button', '👍' + (likes.length ? ' ' + likes.length : ''));
      button.type = 'button';
      button.setAttribute('aria-pressed', String(liked));
      button.onclick = async () => {
        button.disabled = true;
        const result = liked
          ? await db.from('reactions').delete().match({ message_id: item.id, member_id: self.id, emoji: '👍' })
          : await db.from('reactions').insert({ message_id: item.id, emoji: '👍' });
        if (result.error) report('Tepki kaydedilemedi.');
        await refresh();
      };
      content.append(button);
      row.append(make('span', author[0].toLocaleUpperCase('tr'), 'avatar'), content);
      log.append(row);
    }
    log.scrollTop = initial || nearEnd ? log.scrollHeight : scrollTop;
  }

  composer.addEventListener('submit', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!self) return;
    const input = $('message');
    const body = input.value.trim();
    if (!body || composer.dataset.sending) return;
    composer.dataset.sending = 'true';
    try {
      const { error } = await db.from('messages').insert({ recipient, body });
      if (error) report('Mesaj gönderilemedi.');
      else {
        if (input.value.trim() === body) input.value = '';
        void refresh();
      }
    } finally { delete composer.dataset.sending; }
  }, true);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.dataset.sending) return;
    form.dataset.sending = 'true';
    $('cloud-auth-status').textContent = 'Bağlanılıyor…';
    try {
      const fields = new FormData(form);
      let response;
      try {
        response = await fetch(new URL('/functions/v1/gateway', config.url), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            action: event.submitter?.value || 'login',
            username: fields.get('username'), password: fields.get('password'), roomCode: fields.get('roomCode')
          })
        });
      } catch {
        throw new Error('Tarayıcı Supabase sunucusuna bağlanamadı. Dosyayı indirip Chrome’da doğrudan aç ve tekrar dene.');
      }
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.session) {
        throw new Error((data?.error || data?.message || 'Sunucu beklenmeyen yanıt verdi.') + ' (HTTP ' + response.status + ')');
      }
      const session = await db.auth.setSession(data.session);
      if (session.error || !await enter()) throw new Error('Oturum doğrulanamadı.');
      form.reset();
    } catch (error) { $('cloud-auth-status').textContent = error.message; }
    finally { delete form.dataset.sending; }
  });

  function updateSpeakers() {
    const speakers = $('cloud-speakers');
    if (!room) { speakers.replaceChildren(); $('cloud-voice-count').textContent = '0 / 10'; return; }
    const participants = [room.localParticipant, ...room.remoteParticipants.values()];
    const connected = new Set(participants.map(person => person.identity));
    const cards = new Map([...speakers.children].map(card => [card.dataset.identity, card]));
    for (const [identity, card] of cards) if (!connected.has(identity)) card.remove();
    for (const person of participants) {
      let card = cards.get(person.identity);
      if (!card) {
        card = make('div', '', 'speaker-card');
        card.dataset.identity = person.identity;
        card.append(make('span', (person.name || '?')[0].toLocaleUpperCase('tr'), 'avatar'), make('small', person.name || 'Üye'));
        if (person !== room.localParticipant) {
          const volume = make('input');
          volume.type = 'range'; volume.min = '0'; volume.max = '1'; volume.step = '.05'; volume.value = '1';
          volume.setAttribute('aria-label', (person.name || 'Üye') + ' ses seviyesi');
          volume.oninput = () => person.setVolume(Number(volume.value));
          card.append(volume);
        }
        speakers.append(card);
      }
      card.classList.toggle('speaking', person.isSpeaking && person.isMicrophoneEnabled);
      card.classList.toggle('mic-off', !person.isMicrophoneEnabled);
      card.style.setProperty('--level', String(Math.round(person.audioLevel * 100) / 100));
    }
    $('cloud-voice-count').textContent = participants.length + ' / 10';
  }

  function audioOptions() {
    return {
      noiseSuppression: $('noise').checked,
      echoCancellation: $('echo').checked,
      autoGainControl: $('cloud-agc').checked,
      deviceId: $('inputDevice').value || undefined
    };
  }

  function setMic(restart = false) {
    const target = room;
    const job = micQueue.then(async () => {
      if (!target || target !== room) return;
      const enable = !muted && (!$('cloud-ptt').checked || pttPressed);
      if (restart && target.localParticipant.isMicrophoneEnabled) {
        const track = target.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
        if (track) await track.restartTrack(audioOptions());
      }
      if (target === room) await target.localParticipant.setMicrophoneEnabled(enable, audioOptions());
      updateSpeakers();
    });
    micQueue = job.catch(() => {});
    return job;
  }

  function clearAudio() {
    for (const element of audio.values()) element.remove();
    audio.clear();
  }

  function voiceClosed(current) {
    if (room !== current) return;
    room = undefined;
    clearAudio();
    pttPressed = false;
    updateSpeakers();
    $('cloud-join').textContent = 'Sesli odaya katıl';
    reportVoice('Bağlantı yok');
  }

  async function leave() {
    joinGeneration++;
    const current = room;
    if (!current) return;
    voiceClosed(current);
    await current.disconnect();
  }

  async function join() {
    if (roomBusy || !self) return;
    if (room) { await leave(); return; }
    roomBusy = true;
    const generation = ++joinGeneration;
    reportVoice('Bağlanılıyor…');
    try {
      const { data, error } = await db.functions.invoke('voice', { body: {} });
      if (error) throw error;
      if (generation !== joinGeneration || !self) return;
      const current = new Room();
      room = current;
      for (const change of [RoomEvent.ActiveSpeakersChanged, RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted]) current.on(change, updateSpeakers);
      current.on(RoomEvent.Reconnecting, () => reportVoice('Yeniden bağlanılıyor…'));
      current.on(RoomEvent.Reconnected, () => reportVoice('Bağlı'));
      current.on(RoomEvent.Disconnected, () => voiceClosed(current));
      current.on(RoomEvent.TrackSubscribed, track => {
        if (track.kind !== Track.Kind.Audio) return;
        const element = track.attach();
        element.muted = deafened;
        audio.set(track, element);
        document.body.append(element);
      });
      current.on(RoomEvent.TrackUnsubscribed, track => {
        for (const element of track.detach()) element.remove();
        audio.delete(track);
      });
      await current.connect(data.url, data.token);
      if (generation !== joinGeneration || room !== current) {
        await current.disconnect();
        return;
      }
      $('cloud-join').textContent = 'Sesli odadan ayrıl';
      reportVoice('Bağlı');
      updateSpeakers();
      await readDevices();
      await setMic().catch(() => reportVoice('Bağlı · Mikrofona erişilemedi'));
    } catch {
      await leave();
      reportVoice('Ses bağlantısı kurulamadı.');
    } finally { roomBusy = false; }
  }

  async function readDevices() {
    if (!navigator.mediaDevices) return;
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    for (const [id, kind] of [['inputDevice', 'audioinput'], ['cloud-output', 'audiooutput']]) {
      const select = $(id);
      const previous = select.value;
      select.replaceChildren(new Option('Varsayılan', ''));
      for (const device of devices.filter(item => item.kind === kind && item.deviceId && item.deviceId !== 'default')) {
        select.add(new Option(device.label || 'Cihaz ' + select.length, device.deviceId));
      }
      if ([...select.options].some(option => option.value === previous)) select.value = previous;
    }
  }

  document.querySelector('nav [data-view="chat"]').addEventListener('click', () => {
    recipient = null;
    void refresh();
  });
  document.querySelector('nav [data-view="dm"]').addEventListener('click', () => void loadMembers());
  $('cloud-logout').onclick = () => void logout();
  $('cloud-join').onclick = () => void join();
  $('cloud-mute').onclick = () => {
    muted = !muted;
    $('cloud-mute').setAttribute('aria-pressed', String(muted));
    $('cloud-mute').textContent = muted ? 'Mikrofonu aç' : 'Mikrofonu kapat';
    void setMic().catch(() => reportVoice('Mikrofon değiştirilemedi.'));
  };
  $('cloud-deafen').onclick = () => {
    deafened = !deafened;
    $('cloud-deafen').setAttribute('aria-pressed', String(deafened));
    $('cloud-deafen').textContent = deafened ? 'Sesi aç' : 'Sesi kapat';
    for (const element of audio.values()) element.muted = deafened;
  };
  $('cloud-output').onchange = () => void room?.switchActiveDevice('audiooutput', $('cloud-output').value || 'default')
    .catch(() => reportVoice('Çıkış cihazı değiştirilemedi.'));
  $('inputDevice').addEventListener('change', () => void room?.switchActiveDevice('audioinput', $('inputDevice').value || 'default')
    .catch(() => reportVoice('Giriş cihazı değiştirilemedi.')));
  $('cloud-ptt').onchange = () => { pttPressed = false; void setMic().catch(() => {}); };
  function changePtt(pressed) {
    if (pttPressed === pressed) return;
    pttPressed = pressed;
    void setMic().catch(() => reportVoice('Mikrofon değiştirilemedi.'));
  }
  window.addEventListener('keydown', event => {
    if (!$('cloud-ptt').checked || event.code !== $('cloud-ptt-key').value || event.repeat ||
        event.target.closest?.('input,textarea,select,[contenteditable]')) return;
    event.preventDefault();
    changePtt(true);
  });
  window.addEventListener('keyup', event => { if (event.code === $('cloud-ptt-key').value) changePtt(false); });
  window.addEventListener('blur', () => changePtt(false));
  window.addEventListener('pagehide', () => void leave());
  navigator.mediaDevices?.addEventListener('devicechange', () => void readDevices());
  setInterval(() => {
    if (!self) return;
    if (Date.now() - lastMembershipCheck >= 30000) {
      lastMembershipCheck = Date.now();
      void checkMembership();
      void db.rpc('touch_presence').then(() => loadMembers());
    }
    if (!document.hidden) void refresh();
  }, 15000);
  void readDevices();
  void enter().catch(() => { $('cloud-auth-status').textContent = 'Bağlantı kurulamadı.'; });
}



