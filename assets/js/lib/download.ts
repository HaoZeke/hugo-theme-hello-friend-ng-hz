/** Gives the reader a file to keep. */
export function download(content: Blob, name: string): void {
  const link = document.createElement("a");
  // This type says nothing about the content, so no browser has an ending of its own to add to the name.
  link.href = URL.createObjectURL(new Blob([content], { type: "application/octet-stream" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000); // The browser can take its time to read it.
}
