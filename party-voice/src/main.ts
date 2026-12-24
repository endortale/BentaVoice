import { Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication } from 'livekit-client';

type Member = { userId: string; username: string; status: 'online' | 'in_voice' | 'offline' };
type Party = { id: string; roomCode: string; name: string; members?: Member[] };
const API = 'https://bentavoice-server.nxllisx137.workers.dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lobby = $('lobby-screen'), screen = $('room-screen'), users = $('participants-list'), roster = $('party-roster'), audioBox = $('audio-container'), error = $('error-box');
const nameInput = $('username-input') as HTMLInputElement, codeInput = $('room-code-input') as HTMLInputElement;
const userId = localStorage.getItem('bv-user-id') || crypto.randomUUID();
localStorage.setItem('bv-user-id', userId);
let room: Room | undefined, code = '', muted = false, timer = 0, audioContext: AudioContext | undefined, silentSource: OscillatorNode | undefined;
const volumes = new Map<string, number>(), audios = new Map<string, HTMLMediaElement>();
const parties = JSON.parse(localStorage.getItem('bv-parties') || '[]') as Party[];
nameInput.value = localStorage.getItem('bv-name') ?? '';

async function api<T>(path: string, data?: object): Promise<T> {
  const response = await fetch(`${API}${path}`, { method: data ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `Сервер: ${response.status}`);
  return result as T;
}
function remember(party: Party) {
  const index = parties.findIndex(item => item.roomCode === party.roomCode);
  if (index < 0) parties.unshift({ ...party, members: undefined });
  else parties[index] = { ...parties[index], ...party, members: undefined };
  localStorage.setItem('bv-parties', JSON.stringify(parties));
  drawParties();
}
function drawParties() {
  const list = $('my-parties'); list.replaceChildren();
  parties.forEach(party => {
    const button = document.createElement('button'); button.className = 'party-entry';
    const title = document.createElement('strong'), roomCode = document.createElement('span');
    title.textContent = party.name; roomCode.textContent = party.roomCode; button.append(title, roomCode);
    button.onclick = () => void join(party.roomCode, party.name); list.append(button);
  });
}
function renderVoice(speakers: string[] = []) {
  if (!room) return;
  users.replaceChildren();
  [room.localParticipant, ...room.remoteParticipants.values()].forEach(participant => {
    const local = participant === room?.localParticipant, card = document.createElement('article');
    card.className = `participant${speakers.includes(participant.identity) ? ' speaking' : ''}`;
    const title = document.createElement('strong'); title.className = 'participant-name';
    title.textContent = `${participant.name || participant.identity}${local ? ' (Вы)' : ''}`; card.append(title);
    if (!local) {
      const slider = document.createElement('input'); slider.className = 'volume'; slider.type = 'range'; slider.min = '0'; slider.max = '100';
      slider.value = String(volumes.get(participant.identity) ?? 100);
      slider.oninput = () => { const value = Number(slider.value); volumes.set(participant.identity, value); const audio = audios.get(participant.identity); if (audio) audio.volume = value / 100; };
      card.append(slider);
    }
    users.append(card);
  });
}
function renderRoster(members: Member[]) {
  roster.replaceChildren();
  members.forEach(member => {
    const row = document.createElement('div'), avatar = document.createElement('span'), name = document.createElement('strong'), status = document.createElement('span');
    const hue = [...member.userId].reduce((hash, char) => hash + char.charCodeAt(0), 0) % 360;
    row.className = 'member'; avatar.className = 'avatar'; avatar.style.backgroundColor = `hsl(${hue} 65% 70%)`; avatar.textContent = member.username.slice(0, 1).toUpperCase();
    name.className = 'member-name'; name.textContent = member.username; status.className = `status ${member.status}`;
    status.textContent = member.status === 'in_voice' ? 'В голосе' : member.status === 'online' ? 'В сети' : 'Офлайн';
    row.append(avatar, name, status); roster.append(row);
  });
}
async function refreshRoster() {
  if (!code) return;
  const party = await api<Party>(`/parties?roomCode=${encodeURIComponent(code)}`);
  remember(party); renderRoster(party.members || []);
  $('current-party-name').textContent = party.name;
}
async function presence(path: '/presence' | '/leave') {
  if (!code) return;
  await fetch(`${API}${path}`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ roomCode: code, username: nameInput.value.trim() || 'Игрок', userId }) }).catch(() => {});
}
function startSilentAudio() {
  const Context = window.AudioContext;
  if (!Context || audioContext) return;
  audioContext = new Context(); silentSource = audioContext.createOscillator();
  const gain = audioContext.createGain(); gain.gain.value = 0;
  silentSource.connect(gain); gain.connect(audioContext.destination); silentSource.start();
}
function stopSilentAudio() {
  silentSource?.stop(); silentSource = undefined;
  void audioContext?.close(); audioContext = undefined;
}
async function resumeAudio() {
  if (!room) return;
  await audioContext?.resume().catch(() => {});
  await room.startAudio().catch(() => {});
  for (const audio of audios.values()) await audio.play().catch(() => {});
  if (!muted && !room.localParticipant.isMicrophoneEnabled) await room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
  await refreshRoster().catch(() => {});
}
function cleanup(markOnline = false) {
  if (markOnline) void presence('/leave');
  window.clearInterval(timer); timer = 0; stopSilentAudio();
  audios.forEach(audio => { audio.pause(); audio.srcObject = null; audio.remove(); });
  audios.clear(); volumes.clear(); audioBox.replaceChildren(); users.replaceChildren(); roster.replaceChildren(); room = undefined; code = '';
  muted = false; $('toggle-mic-btn').textContent = 'Mute';
  screen.hidden = true; lobby.hidden = false; codeInput.value = ''; $('current-room-code').textContent = '';
}
async function join(roomCode: string, partyName?: string) {
  if (room) return;
  error.textContent = '';
  const username = nameInput.value.trim() || 'Игрок'; localStorage.setItem('bv-name', username);
  try {
    const result = await api<{ token: string; url: string; party: Party }>('/join', { roomCode, username, userId });
    if (!result.token || !result.url) throw new Error('Некорректный ответ сервера');
    remember({ ...result.party, name: partyName || result.party.name });
    const liveRoom = new Room({
      audioCaptureDefaults: { echoCancellation: true, autoGainControl: false, noiseSuppression: false, channelCount: 1, sampleRate: 48000 },
      publishDefaults: { dtx: false, red: true, audioPreset: { maxBitrate: 64000 } },
      disconnectOnPageLeave: false,
      reconnectPolicy: { nextRetryDelayInMs: ({ retryCount }) => Math.min(1000 * 2 ** Math.min(retryCount, 5), 30000) },
    });
    room = liveRoom; code = roomCode;
    liveRoom.on(RoomEvent.ActiveSpeakersChanged, speakers => renderVoice(speakers.map(p => p.identity)));
    liveRoom.on(RoomEvent.ParticipantConnected, () => renderVoice());
    liveRoom.on(RoomEvent.ParticipantDisconnected, participant => { audios.get(participant.identity)?.remove(); audios.delete(participant.identity); renderVoice(); });
    liveRoom.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _publication: RemoteTrackPublication, participant: RemoteParticipant) => {
      if (track.kind !== Track.Kind.Audio) return;
      const element = track.attach(); element.volume = (volumes.get(participant.identity) ?? 100) / 100;
      audioBox.append(element); audios.set(participant.identity, element); void element.play().catch(() => {});
    });
    liveRoom.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, _publication: RemoteTrackPublication, participant: RemoteParticipant) => {
      track.detach().forEach(element => element.remove()); audios.delete(participant.identity);
    });
    liveRoom.on(RoomEvent.Reconnected, () => { void resumeAudio(); });
    liveRoom.on(RoomEvent.Disconnected, () => { if (room === liveRoom) cleanup(true); });
    await liveRoom.connect(result.url, result.token, { autoSubscribe: true });
    await liveRoom.localParticipant.setMicrophoneEnabled(true);
    $('current-room-code').textContent = roomCode; $('current-party-name').textContent = partyName || result.party.name;
    lobby.hidden = true; screen.hidden = false; startSilentAudio(); renderVoice(); await refreshRoster();
    timer = window.setInterval(() => { void presence('/presence'); void refreshRoster().catch(() => {}); }, 30000);
  } catch (cause) {
    const active = room; room = undefined; active?.disconnect(); cleanup(); error.textContent = cause instanceof Error ? cause.message : 'Не удалось подключиться';
  }
}
async function createParty() {
  const username = nameInput.value.trim() || 'Игрок';
  const name = ($('party-name-input') as HTMLInputElement).value.trim() || 'Сквад для каток';
  const roomCode = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
  try {
    const result = await api<{ party: Party }>('/parties/create', { roomCode, name, username, userId });
    remember(result.party); await join(roomCode, name);
  } catch (cause) { error.textContent = cause instanceof Error ? cause.message : 'Не удалось создать пати'; }
}

drawParties();
$('create-room-btn').addEventListener('click', () => void createParty());
$('join-room-btn').addEventListener('click', () => /^\d{6}$/.test(codeInput.value) ? void join(codeInput.value) : error.textContent = 'Введите код из 6 цифр');
codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6); });
$('copy-code-btn').addEventListener('click', () => void navigator.clipboard.writeText(code));
$('toggle-mic-btn').addEventListener('click', async () => { if (!room) return; muted = !muted; await room.localParticipant.setMicrophoneEnabled(!muted); $('toggle-mic-btn').textContent = muted ? 'Unmute' : 'Mute'; });
$('leave-room-btn').addEventListener('click', () => { const active = room; void presence('/leave'); cleanup(); active?.disconnect(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) void resumeAudio(); });
