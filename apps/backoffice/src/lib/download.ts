/**
 * Save a fetched file in the browser under its name: a temporary object URL clicked as a
 * download link, let go on the next tick (some browsers start the download after the click).
 */
export function saveBlob(blob: Blob, fileName: string): void {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 0);
}
