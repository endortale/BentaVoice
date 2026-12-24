export function attachRemoteAudio(
  stream: MediaStream | null,
  options?: { muted?: boolean; volume?: number; existingAudio?: HTMLAudioElement | null }
): HTMLAudioElement {
  const el = options?.existingAudio ?? document.createElement('audio');

  if (el.srcObject !== stream) {
    el.srcObject = stream;
  }

  el.autoplay = true;
  el.setAttribute('playsinline', '');
  el.controls = false;
  el.style.display = 'none';
  el.muted = options?.muted ?? false;
  el.volume = Math.max(0, Math.min(1, options?.volume ?? 1));

  // Намеренно НЕ вызываем setSinkId, чтобы звук оставался на системном A2DP-канале.
  if (stream) {
    el.play().catch((err) => {
      console.warn('[party-voice] Автовоспроизведение <audio> заблокировано:', err);
    });
  }

  return el;
}