// The player's name and picture. Shared by all devices; the latest edit wins.
import { el } from "./dom.js";
import { read, write } from "./local.js";
import { DEMO, request } from "./server.js";

const SIZE = 128; // pixels
export const DEFAULT_NAME = "You";

let profile = { name: "", avatar: "", updatedAt: "" }, onChange = () => {};
const time = (p) => Math.max(0, Date.parse(p.updatedAt) || 0); // never edited (year 1 from the server) counts as 0

export const name = () => profile.name || DEFAULT_NAME;
export const get = () => profile;

export async function init(callback) {
  onChange = callback;
  profile = { ...profile, ...(await read("profile")) };
}

export async function update(change) {
  profile = { ...profile, ...change, updatedAt: new Date().toISOString() };
  onChange();
  await write("profile", profile);
  return sync();
}

export async function sync() {
  if (DEMO) return;
  try {
    let { body } = await request("GET", "api/profile");
    if (time(profile) > time(body)) ({ body } = await request("PUT", "api/profile", profile));
    if (time(body) <= time(profile)) return;
    profile = body;
    await write("profile", profile);
    onChange();
  } catch { /* the next sync tries again */ }
}

// A round picture, or the first letter of the name.
export function avatar(label, image) {
  return el("span", { class: "avatar", "aria-hidden": "true" },
    image ? el("img", { src: image, alt: "" }) : ([...label][0] || "?").toUpperCase());
}

// Crop a picture file to a small square.
export async function shrink(file) {
  const image = await createImageBitmap(file), side = Math.min(image.width, image.height);
  const canvas = el("canvas", { width: SIZE, height: SIZE }), c = canvas.getContext("2d");
  c.fillStyle = "#fff"; // JPEG has no transparency
  c.fillRect(0, 0, SIZE, SIZE);
  c.imageSmoothingQuality = "high";
  c.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  return canvas.toDataURL("image/jpeg", 0.88);
}
