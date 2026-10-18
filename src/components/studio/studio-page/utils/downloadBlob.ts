/**
 * Triggers a robust browser download of `blob` using `filename`.
 * Defers URL.revokeObjectURL to prevent premature stream termination on large video files.
 */
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  // Defer revocation so browser download manager has sufficient time to spool the blob
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 15000);
}
