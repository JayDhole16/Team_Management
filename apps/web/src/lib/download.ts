/**
 * Saves a file the app fetched with the signed-in token (Phase 17 salary PDFs). A plain link
 * cannot send the token, so the file is fetched as a blob and handed to the browser here. Works
 * on desktop browsers, Android Chrome and iOS Safari (13+).
 */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Some browsers read the URL after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
