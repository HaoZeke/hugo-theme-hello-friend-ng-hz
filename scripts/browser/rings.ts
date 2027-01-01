// What a test can ask a page about the ring around what has the focus. A reader who uses the keyboard has to see it.

/** How many controls have had the focus, and what is wrong with the ring around some of them. */
export interface Rings {
  count: number;
  flaws: string[];
}

export interface Look {
  /** Of many controls, only so many are tried. */
  most?: number;
  /** After each control, the page has so many frames to scroll to it. */
  frames?: number;
  /** Whether the browser leaves a control where it is when a part of it can be seen, as Firefox does. */
  leavesParts?: boolean;
}

/**
 * Gives the focus to the controls in some parts of the page, from the first to the last one and back. Tells which of
 * them have no ring, or one that is not whole: a box cuts some of it off, or something lies over it.
 */
export const lookAtRings = async (parts: string, look: Look = {}): Promise<Rings> => {
  const { most = 30, frames = 1, leavesParts = false } = look;
  type Side = "left" | "right" | "top" | "bottom";
  type Edges = Record<Side, number>;
  const SIDES: Side[] = ["left", "right", "top", "bottom"];
  const nameOf = (element: Element): string => [element.localName, ...element.classList].join(".");
  const isBetween = (value: number, start: number, end: number): boolean => value >= start && value <= end;
  /** What two parts of the window have in common. */
  const common = (one: Edges, other: Edges): Edges => ({
    left: Math.max(one.left, other.left),
    right: Math.min(one.right, other.right),
    top: Math.max(one.top, other.top),
    bottom: Math.min(one.bottom, other.bottom),
  });

  interface Box {
    name: string;
    /** Where it cuts off what reaches over it. */
    edges: Edges;
    /** The part of it that stays free, because nothing lies over it at its upper and lower edge. The styles say it. */
    free: Edges;
  }
  const boxOf = (part: Element, name: string, edges: Edges): Box => {
    const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(part);
    const top = edges.top + (Number.parseFloat(scrollPaddingTop) || 0);
    const bottom = edges.bottom - (Number.parseFloat(scrollPaddingBottom) || 0);
    return { name, edges, free: { ...edges, top, bottom } };
  };
  /** The boxes that cut off what reaches over their edges, from the inside out, and the window at the end. */
  const boxesAround = (element: Element): Box[] => {
    const boxes: Box[] = [];
    let part: Element | null = element;
    // What is fixed, or lies over the page, has only the window around it.
    while (part && getComputedStyle(part).position !== "fixed" && !part.matches("dialog[open]")) {
      part = part.parentElement;
      if (!part || part === document.body) break;
      const { overflowX, overflowY, contentVisibility } = getComputedStyle(part);
      const isCut = (overflow: string): boolean => overflow !== "visible" || contentVisibility === "auto";
      const { left, top } = part.getBoundingClientRect();
      const [start, above] = [left + part.clientLeft, top + part.clientTop];
      const edges = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };
      if (isCut(overflowX)) Object.assign(edges, { left: start, right: start + part.clientWidth });
      if (isCut(overflowY)) Object.assign(edges, { top: above, bottom: above + part.clientHeight });
      boxes.push(boxOf(part, nameOf(part), edges));
    }
    const root = document.documentElement;
    const window = { left: 0, right: root.clientWidth, top: 0, bottom: root.clientHeight };
    return [...boxes, boxOf(root, "the window", window)];
  };

  /**
   * When the browser draws an element, compared with the rest of a box around it: with which level, and in the order
   * of which part. There is none for what is drawn with the text of the box, before all that has a level.
   */
  const levelIn = (box: Element, element: Element): { level: number; part: Element } | undefined => {
    const path: Element[] = [];
    for (let part: Element | null = element; part && part !== box; part = part.parentElement) path.unshift(part);
    let found: { level: number; part: Element } | undefined;
    for (const part of path) {
      const { position, zIndex, opacity, transform } = getComputedStyle(part);
      const isItem = /flex|grid/.test(part.parentElement ? getComputedStyle(part.parentElement).display : "");
      const hasLevel = zIndex !== "auto" && (position !== "static" || isItem);
      const ordersItself = hasLevel || /fixed|sticky/.test(position) || opacity !== "1" || transform !== "none";
      if (position !== "static" || ordersItself) found = { level: hasLevel ? Number(zIndex) : 0, part };
      if (ordersItself) break; // No part in it comes between those outside.
    }
    return found;
  };
  /** Whether a part of the page has a color or a picture at a point, and is drawn after the ring of an element. */
  const isOver = (part: Element, element: Element, x: number, y: number): boolean => {
    let box = part;
    let isSeen = false;
    while (!box.contains(element)) {
      const { backgroundColor, backgroundImage } = getComputedStyle(box);
      const { left, right, top, bottom } = box.getBoundingClientRect();
      const hasColor = !/^rgba\(.*, 0\)$/.test(backgroundColor) || backgroundImage !== "none";
      const isPicture = box.matches("img, svg, video, canvas, iframe, input, select, textarea");
      isSeen ||= (hasColor || isPicture) && isBetween(x, left, right) && isBetween(y, top, bottom);
      box = box.parentElement ?? document.documentElement;
    }
    const own = levelIn(box, element);
    const other = levelIn(box, part);
    if (!isSeen || !other) return false;
    if (!own || own.level !== other.level) return other.level >= (own?.level ?? 0);
    return Boolean(own.part.compareDocumentPosition(other.part) & Node.DOCUMENT_POSITION_FOLLOWING);
  };
  const findOver = (element: Element, x: number, y: number): Element | undefined => {
    for (const part of document.elementsFromPoint(x, y)) {
      if (part.contains(element)) break; // The others lie behind it.
      if (!element.contains(part) && isOver(part, element, x, y)) return part;
    }
    return undefined;
  };

  /** What is wrong with the ring of an element. */
  const flawsOf = (element: Element): Set<string> => {
    const flaws = new Set<string>();
    const { outlineOffset, outlineWidth, scrollMarginTop, scrollMarginBottom } = getComputedStyle(element);
    const outer = Number.parseFloat(outlineOffset) + Number.parseFloat(outlineWidth);
    // The room that the styles ask for around the ring.
    const room = [scrollMarginTop, scrollMarginBottom].reduce(
      (sum, margin) => sum + Math.max(0, Number.parseFloat(margin) - outer),
      0,
    );
    const middle = outer - Number.parseFloat(outlineWidth) / 2;
    const boxes = boxesAround(element);
    // A link in two lines has a ring around each part. One of them can be on another page.
    const lines = [...element.getClientRects()].filter((line) =>
      boxes.every(({ edges: { left, right, top, bottom } }) => {
        return line.right > left && line.left < right && line.bottom > top && line.top < bottom;
      }),
    );
    if (!lines.length) flaws.add("out of view");
    for (const line of lines) {
      const { left, right, top, bottom } = line;
      let ring: Edges = { left: left - outer, right: right + outer, top: top - outer, bottom: bottom + outer };
      const whole = new Set(SIDES);
      for (const { name, edges, free } of boxes) {
        // What is larger than the free part of a box cannot be seen as a whole in it. Browsers count the room too.
        const isTooWide = ring.right - ring.left > edges.right - edges.left;
        const isTooHigh = ring.bottom - ring.top + room > free.bottom - free.top;
        for (const side of whole) {
          const isStart = side === "left" || side === "top";
          const over = isStart ? edges[side] - ring[side] : ring[side] - edges[side];
          if (over <= 0.5) continue;
          whole.delete(side); // The boxes around this one have nothing left to cut off there.
          const isTooLarge = side === "left" || side === "right" ? isTooWide : isTooHigh;
          if (!isTooLarge) flaws.add(`${side}: ${name} cuts off ${over.toFixed(1)} px`);
        }
        ring = common(ring, isTooHigh ? free : edges);
      }
      for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
        const along = line.left - middle + share * (line.width + 2 * middle);
        const down = line.top - middle + share * (line.height + 2 * middle);
        const points: Record<Side, [number, number]> = {
          left: [line.left - middle, down],
          right: [line.right + middle, down],
          top: [along, line.top - middle],
          bottom: [along, line.bottom + middle],
        };
        for (const side of SIDES) {
          const [x, y] = points[side];
          const isDrawn = isBetween(x, ring.left, ring.right) && isBetween(y, ring.top, ring.bottom);
          const over = isDrawn && findOver(element, x, y);
          if (over) flaws.add(`${side}: ${nameOf(over)} covers it`);
        }
      }
    }
    return flaws;
  };

  const CONTROLS = "a[href], button, input, select, textarea, summary, [tabindex='0']";
  const controls = [...document.querySelectorAll(parts)]
    .flatMap((part) => [...part.querySelectorAll<HTMLElement>(CONTROLS)])
    .filter((control) => control.checkVisibility({ visibilityProperty: true }))
    .filter((control) => !control.matches(":disabled, [inert] *"));
  const step = Math.ceil(controls.length / most);
  const tried = controls.filter((_, index) => index % step === 0);
  const all = new Set<string>();
  let count = 0;
  for (const control of [...tried, ...[...tried].reverse()]) {
    control.focus();
    // For a text of many lines, every browser looks at the line with the cursor only.
    if (leavesParts || control.matches("textarea")) control.scrollIntoView({ block: "nearest", inline: "nearest" });
    // Safari scrolls to the control from a timer. This one has its turn after it, however busy the computer is.
    await new Promise((resolve) => setTimeout(resolve));
    for (let frame = 0; frame < frames; frame += 1) await new Promise(requestAnimationFrame);
    if (document.activeElement !== control) continue;
    count += 1;
    const label = control.closest("label");
    const words = (control.getAttribute("aria-label") ?? (label ?? control).textContent ?? "").replace(/\s+/g, " ");
    // A choice in a form has the ring around its label, a plot that opens larger has it around its figure, and a field
    // can have it around its form. The title of a fold in a book is underlined instead.
    const around = [label, control, control.closest("figure"), control.closest("form")];
    const ringed = around.find((part) => part && getComputedStyle(part).outlineStyle !== "none");
    const isUnderlined = control.matches("summary") && getComputedStyle(control).textDecorationLine === "underline";
    const flaws = ringed ? flawsOf(ringed) : isUnderlined ? [] : ["no ring"];
    for (const flaw of flaws) all.add(`${nameOf(control)} "${words.trim().slice(0, 30)}", ${flaw}`);
  }
  return { count, flaws: [...all] };
};
