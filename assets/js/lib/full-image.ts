// Finds the largest version of an image that a page offers.

import { webUrl } from "./urls.ts";

/** An address in a srcset, which can have commas inside, and its width in pixels or its density. */
const CANDIDATE = /([^\s,](?:\S*[^\s,])?)(?:\s+([\d.]+)([wx]))?/g;

/** The address of an image at its full size, or "". `link` is the link that the image is in. */
export function fullImage(img: HTMLImageElement, link?: HTMLAnchorElement | null): string {
  const named = [img, img.closest("picture"), img.closest("figure"), link]
    .map((element) => imageUrl(element?.dataset.lightboxSrc))
    .find(Boolean);
  return named || webUrl(link?.href) || largestOf(img) || webUrl(img.currentSrc);
}

/** An address in an attribute can be relative, or have a host and no protocol. */
function imageUrl(address = ""): string {
  return webUrl(address.trim().replace(/^(?=\/\/)/, location.protocol), document.baseURI);
}

function largestOf(img: HTMLImageElement): string {
  const source = shownSource(img);
  const candidates = candidatesIn(source?.srcset || img.srcset);
  // A <source> for some windows only can be another picture, and not a version of the usual one.
  const usual = source?.media ? "" : webUrl(img.src);
  let largest = { address: usual, size: usual ? sizeOfUsual(img, usual, candidates) : 0 };
  for (const candidate of candidates) if (candidate.size > largest.size) largest = candidate;
  return largest.address || webUrl(img.src);
}

interface Candidate {
  address: string;
  size: number;
  unit: string;
}

function candidatesIn(srcset: string): Candidate[] {
  return Array.from(srcset.matchAll(CANDIDATE), ([, address, size = "1", unit = "x"]) => ({
    address: imageUrl(address),
    size: Number(size),
    unit,
  })).filter(({ address }) => address);
}

/** The size of the image in `src`, in the unit of the others. Without a width it counts as the full size. */
function sizeOfUsual(img: HTMLImageElement, address: string, candidates: readonly Candidate[]): number {
  const listed = candidates.find((candidate) => candidate.address === address);
  if (listed) return listed.size;
  if (candidates[0]?.unit === "x") return 1;
  return Number.parseInt(img.getAttribute("width") ?? "", 10) || Infinity;
}

/** The <source> of a <picture> that the browser uses. Whether it knows a type, only its choice tells. */
function shownSource(img: HTMLImageElement): HTMLSourceElement | undefined {
  const sources = img.closest("picture")?.querySelectorAll<HTMLSourceElement>("source[srcset]") ?? [];
  return [...sources].find(({ media, srcset, type }) => {
    if (media && !matchMedia(media).matches) return false;
    return !type || candidatesIn(srcset).some(({ address }) => address === img.currentSrc);
  });
}
