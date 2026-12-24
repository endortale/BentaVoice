import { Room, RoomEvent, Track, type RemoteParticipant, type RemoteTrack, type RemoteTrackPublication } from 'livekit-client';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const lobby = $('lobby-screen'), screen = $('room-screen'), users = $('participants-list'), audioBox = $('audio-container'), error = $('error-box');
const nameInput = $('username-input') as HTMLInputElement, codeInput = $('room-code-input') as HTMLInputElement;
let room: Room | undefined, code = '', muted = false;
const volumes = new Map<string, number>(), audios = new Map<string, HTMLMediaElement>();
nameInput.value = localStorage.getItem('bv-name') ?? '';

function render(speakers: string[] = []) {
  if (!room) return;
  users.replaceChildren();
  [room.localParticipant, ...room.remoteParticipants.values()].forEach(p => {
    const local = p === room?.localParticipant, card = document.createElement('article');
    card.className = `participant${speakers.includes(p.identity) ? ' speaking' : ''}`;
    card.dataset.identity = p.identity;
    const title = document.createElement('strong');
    title.className = 'participant-name'; title.textContent = `${p.name || p.identity}${local ? ' (Вы)' : ''}`; card.append(title);
    if (!local) {
      const slider = document.createElement('input');
      slider.className = 'volume'; slider.type = 'range'; slider.min = '0'; slider.max = '100'; slider.value = String(volumes.get(p.identity) ?? 100);
      slider.setAttribute('aria-label', `Громкость: ${title.textContent}`);
      slider.oninput = () => { const value = Number(slider.value); volumes.set(p.identity, value); const audio = audios.get(p.identity); if (audio) audio.volume = value / 100; };
      card.append(slider);
    }
    users.append(card);
  });
}

function cleanup() {
  audios.forEach(audio => { audio.pause(); audio.srcObject = null; audio.remove(); });
  audios.clear(); volumes.clear(); audioBox.replaceChildren(); users.replaceChildren(); room = undefined; code = '';
  muted = false; $('toggle-mic-btn').textContent = 'Mute';
  screen.hidden = true; lobby.hidden = false; codeInput.value = ''; $('current-room-code').textContent = '';
}

async function join(roomCode: string) {
  error.textContent = '';
  const username = nameInput.value.trim() || 'Игрок';
  localStorage.setItem('bv-name', username);
  try {
    const response = await fetch('https://bentavoice-server.nxllisx137.workers.dev/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ roomCode, username }) });
    if (!response.ok) throw new Error(`Сервер: ${response.status}`);
    const { token, url } = await response.json() as { token: string; url: string };
    if (!token || !url) throw new Error('Некорректный ответ сервера');
    const liveRoom = new Room({ audioCaptureDefaults: { echoCancellation: false, autoGainControl: false, noiseSuppression: true, channelCount: 1, sampleRate: 48000 }, publishDefaults: { dtx: true, red: true, audioPreset: { maxBitrate: 64000 } } });
    room = liveRoom; code = roomCode;
    liveRoom.on(RoomEvent.ActiveSpeakersChanged, speakers => render(speakers.map(p => p.identity)));
    liveRoom.on(RoomEvent.ParticipantConnected, () => render());
    liveRoom.on(RoomEvent.ParticipantDisconnected, p => { audios.get(p.identity)?.remove(); audios.delete(p.identity); render(); });
    liveRoom.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub: RemoteTrackPublication, p: RemoteParticipant) => {
      if (track.kind !== Track.Kind.Audio) return;
      const element = track.attach(); element.volume = (volumes.get(p.identity) ?? 100) / 100;
      audioBox.append(element); audios.set(p.identity, element);
    });
    liveRoom.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack, _pub: RemoteTrackPublication, p: RemoteParticipant) => {
      track.detach().forEach(element => element.remove()); audios.delete(p.identity);
    });
    liveRoom.on(RoomEvent.Disconnected, cleanup);
    await liveRoom.connect(url, token);
    await liveRoom.localParticipant.setMicrophoneEnabled(true);
    $('current-room-code').textContent = code; lobby.hidden = true; screen.hidden = false; render();
  } catch (cause) { room?.disconnect(); cleanup(); error.textContent = cause instanceof Error ? cause.message : 'Не удалось подключиться'; }
}

$('create-room-btn').addEventListener('click', () => join(String(Math.floor(100000 + Math.random() * 900000))));
$('join-room-btn').addEventListener('click', () => /^\d{6}$/.test(codeInput.value) ? join(codeInput.value) : error.textContent = 'Введите код из 6 цифр');
codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6); });
$('copy-code-btn').addEventListener('click', () => navigator.clipboard.writeText(code));
$('toggle-mic-btn').addEventListener('click', async () => { if (!room) return; muted = !muted; await room.localParticipant.setMicrophoneEnabled(!muted); $('toggle-mic-btn').textContent = muted ? 'Unmute' : 'Mute'; });
$('leave-room-btn').addEventListener('click', () => { const active = room; cleanup(); active?.disconnect(); });
