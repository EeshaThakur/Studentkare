/**
 * The first-paint Ayush mark in index.html (#sk-boot). It covers the page from
 * the first byte until the public landing content mounts or the app finishes
 * checking the session. Fades out, then is removed.
 */
const FADE_MS = 220;

export function dismissBootSplash(): void {
  if (typeof document === 'undefined') return;
  const splash = document.getElementById('sk-boot');
  if (!splash || splash.classList.contains('sk-boot--done')) return;
  splash.classList.add('sk-boot--done');
  window.setTimeout(() => splash.remove(), FADE_MS);
}
