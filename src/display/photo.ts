export function photoFileName(aquariumName: string, date: Date): string {
  const slug = aquariumName
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${slug || "aquarium"}-${date.getFullYear()}-${month}-${day}.png`;
}

async function downloadPhoto(
  frame: Blob,
  name: string,
  date: Date,
  viewportWidth: number,
): Promise<boolean> {
  const bitmap = await createImageBitmap(frame);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext("2d");
  try {
    if (!ctx) return false;
    ctx.drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }

  // Match the display heading in CSS pixels even at a reduced render resolution.
  const scale = canvas.width / viewportWidth;
  ctx.scale(scale, scale);
  ctx.shadowColor = "rgba(4, 18, 36, 0.75)";
  ctx.shadowOffsetY = 2 * scale;
  ctx.shadowBlur = 10 * scale;
  const family = getComputedStyle(document.body).fontFamily;
  ctx.font = `bold 32px ${family}`;
  ctx.fillStyle = "#fff";
  ctx.fillText(name, 24, 50, viewportWidth - 48);
  ctx.font = `16px ${family}`;
  ctx.fillStyle = "#e0f2fe";
  ctx.fillText(
    date.toLocaleDateString(undefined, { dateStyle: "long" }),
    24,
    79,
  );

  const png = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve),
  );
  if (!png) return false;
  const link = document.createElement("a");
  link.download = photoFileName(name, date);
  link.href = URL.createObjectURL(png);
  try {
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return true;
}

export function createPhotoButton(
  capture: () => Promise<Blob | null>,
  heading: HTMLElement,
) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "settings-photo-button";
  button.dataset.testid = "take-photo";
  button.setAttribute("aria-live", "polite");
  button.setAttribute("aria-keyshortcuts", "P");
  button.textContent = "Take a photo";

  let busy = false;
  let resetTimer: number | undefined;
  const takePhoto = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    window.clearTimeout(resetTimer);
    button.textContent = "Take a photo";
    const name = heading.textContent ?? "";
    const date = new Date();
    const width = window.innerWidth;
    let saved = false;
    try {
      const frame = await capture();
      if (frame) saved = await downloadPhoto(frame, name, date, width);
    } catch {
      // A lost context or failed PNG encoding can also reject the capture.
    } finally {
      busy = false;
    }
    if (!button.isConnected) return;
    if (
      saved &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      const flash = document.createElement("div");
      flash.className = "photo-flash";
      document.body.append(flash);
      flash.animate([{ opacity: 0.85 }, { opacity: 0 }], 200).onfinish = () =>
        flash.remove();
    } else {
      button.textContent = saved ? "Saved" : "Couldn't take a photo";
      resetTimer = window.setTimeout(() => {
        button.textContent = "Take a photo";
      }, 3000);
    }
  };
  button.addEventListener("click", takePhoto);
  return {
    button,
    takePhoto,
    dispose() {
      window.clearTimeout(resetTimer);
      button.removeEventListener("click", takePhoto);
    },
  };
}
