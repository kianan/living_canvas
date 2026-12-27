const SVG_NS = "http://www.w3.org/2000/svg";

function createIconRoot(className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "24");
  svg.setAttribute("height", "24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", className);
  return svg;
}

function appendPath(
  svg: SVGSVGElement,
  d: string,
  attrs: Record<string, string> = {},
): void {
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  for (const [key, value] of Object.entries(attrs)) {
    path.setAttribute(key, value);
  }
  svg.append(path);
}

export function createBrushIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon tool-icon");
  const strokeAttrs = {
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  appendPath(
    svg,
    "M18.6 3.4a2.12 2.12 0 0 1 3 3l-8.4 8.4-3-3 8.4-8.4Z",
    strokeAttrs,
  );
  appendPath(svg, "M11.6 10.4l3 3", strokeAttrs);
  appendPath(
    svg,
    "M10.2 11.8c-2 .4-3.6 2-4 4.1-.3 1.4-1 2.4-2.2 3.1 1.6 1 3.6 1.2 5.4.7 2.2-.6 3.7-2.5 3.8-4.9l-3-3Z",
    {
      ...strokeAttrs,
      fill: "currentColor",
      "fill-opacity": "0.2",
    },
  );
  return svg;
}

export function createFillIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon tool-icon");
  const strokeAttrs = {
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  appendPath(svg, "M8 3 11.5 6.5", strokeAttrs);
  appendPath(
    svg,
    "M11 4 18 11 12.7 16.3a1.5 1.5 0 0 1-2.1 0L5.7 11.4a1.5 1.5 0 0 1 0-2.1L11 4Z",
    {
      ...strokeAttrs,
      fill: "currentColor",
      "fill-opacity": "0.2",
    },
  );
  appendPath(svg, "M6 11h12", strokeAttrs);
  appendPath(
    svg,
    "M19.5 14c1.4 2 2.2 3.3 2.2 4.5a2.2 2.2 0 0 1-4.4 0c0-1.2.8-2.5 2.2-4.5Z",
    {
      fill: "currentColor",
    },
  );
  return svg;
}

export function createEraserIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon tool-icon");
  const strokeAttrs = {
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  appendPath(
    svg,
    "m7 21-4.3-4.3a2 2 0 0 1 0-2.8L13.6 3a2 2 0 0 1 2.8 0l4.9 4.9a2 2 0 0 1 0 2.8L11 21H7Z",
    strokeAttrs,
  );
  appendPath(
    svg,
    "m13.6 3 7.7 7.7L15 17 7.3 9.3 13.6 3Z",
    {
      ...strokeAttrs,
      fill: "currentColor",
      "fill-opacity": "0.2",
    },
  );
  appendPath(svg, "M11 21h10", strokeAttrs);
  return svg;
}

export function createUndoIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon action-icon");
  const strokeAttrs = {
    stroke: "currentColor",
    "stroke-width": "2.2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  appendPath(svg, "M9 14 4 9l5-5", strokeAttrs);
  appendPath(svg, "M4 9h10.5a5.5 5.5 0 0 1 0 11H11", strokeAttrs);
  return svg;
}

export function createRedoIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon action-icon");
  const strokeAttrs = {
    stroke: "currentColor",
    "stroke-width": "2.2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  appendPath(svg, "m15 14 5-5-5-5", strokeAttrs);
  appendPath(svg, "M20 9H9.5a5.5 5.5 0 0 0 0 11H13", strokeAttrs);
  return svg;
}

export function createClearIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon clear-icon");
  const strokeAttrs = {
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  appendPath(svg, "M4 7h16", strokeAttrs);
  appendPath(svg, "M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2", strokeAttrs);
  appendPath(
    svg,
    "M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12",
    strokeAttrs,
  );
  appendPath(svg, "M10 11v6", strokeAttrs);
  appendPath(svg, "M14 11v6", strokeAttrs);
  return svg;
}

export function createSendIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon send-icon");
  appendPath(
    svg,
    "M15 6c3.8 0 6.8 2.6 8 6-1.2 3.4-4.2 6-8 6-3.3 0-6-1.8-7.5-4.3L3 16.5V7.5l4.5 2.8C9 7.8 11.7 6 15 6Z",
    {
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    },
  );
  const eye = document.createElementNS(SVG_NS, "circle");
  eye.setAttribute("cx", "17.5");
  eye.setAttribute("cy", "10.8");
  eye.setAttribute("r", "1.3");
  eye.setAttribute("fill", "currentColor");
  svg.append(eye);
  return svg;
}

/** A bright fish between two arrows: "show me another fish". */
export function createChangeFishIcon(): SVGSVGElement {
  const svg = createIconRoot("change-fish-icon");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("width", "48");
  svg.setAttribute("height", "48");

  const arrow = {
    stroke: "#0284c7",
    "stroke-width": "4",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  appendPath(svg, "M8 17 3 24 8 31", arrow);
  appendPath(svg, "M40 17 45 24 40 31", arrow);
  appendPath(
    svg,
    "M27 15C32 15 35.5 20 36.5 24C35.5 28 32 33 27 33C22.5 33 19.5 30 18 27L12 32V16L18 21C19.5 18 22.5 15 27 15Z",
    {
      fill: "#f97316",
      stroke: "#1f2937",
      "stroke-width": "2",
      "stroke-linejoin": "round",
    },
  );
  const eye = document.createElementNS(SVG_NS, "circle");
  eye.setAttribute("cx", "30");
  eye.setAttribute("cy", "22");
  eye.setAttribute("r", "2");
  eye.setAttribute("fill", "#1f2937");
  svg.append(eye);
  return svg;
}

export function createDiceIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon dice-icon");
  appendPath(
    svg,
    "M6 2h12a4 4 0 0 1 4 4v12a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4Z",
    {
      stroke: "currentColor",
      "stroke-width": "2",
    },
  );
  appendPath(svg, "M7 7h0M17 7h0M12 12h0M7 17h0M17 17h0", {
    stroke: "currentColor",
    "stroke-width": "3",
    "stroke-linecap": "round",
  });
  return svg;
}

export function createCloseIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon close-icon");
  const strokeAttrs = {
    stroke: "currentColor",
    "stroke-width": "2.6",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  appendPath(svg, "M6 6 18 18", strokeAttrs);
  appendPath(svg, "M18 6 6 18", strokeAttrs);
  return svg;
}

export function createCheckIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon check-icon");
  appendPath(svg, "M5 13 10 18 19 7", {
    stroke: "currentColor",
    "stroke-width": "2.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  });
  return svg;
}

export function createBubbleIcon(): SVGSVGElement {
  const svg = createIconRoot("goodbye-bubble-svg");
  const outer = document.createElementNS(SVG_NS, "circle");
  outer.setAttribute("cx", "12");
  outer.setAttribute("cy", "12");
  outer.setAttribute("r", "9.5");
  outer.setAttribute("fill", "rgba(255, 255, 255, 0.5)");
  outer.setAttribute("stroke", "rgba(2, 132, 199, 0.6)");
  outer.setAttribute("stroke-width", "1.6");
  svg.append(outer);

  const highlight = document.createElementNS(SVG_NS, "path");
  highlight.setAttribute("d", "M8.2 9.2a4.6 4.6 0 0 1 3.6-2.4");
  highlight.setAttribute("stroke", "rgba(255, 255, 255, 0.95)");
  highlight.setAttribute("stroke-width", "2");
  highlight.setAttribute("stroke-linecap", "round");
  svg.append(highlight);

  return svg;
}

export function createTagIcon(): SVGSVGElement {
  const svg = createIconRoot("btn-icon name-tag-icon");
  const strokeAttrs = {
    stroke: "currentColor",
    "stroke-width": "2.1",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };
  appendPath(
    svg,
    "M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V4a1 1 0 0 1 1-1h9l7.6 7.6a2 2 0 0 1 0 2.8Z",
    {
      ...strokeAttrs,
      fill: "currentColor",
      "fill-opacity": "0.14",
    },
  );
  const hole = document.createElementNS(SVG_NS, "circle");
  hole.setAttribute("cx", "7.5");
  hole.setAttribute("cy", "7.5");
  hole.setAttribute("r", "1.4");
  hole.setAttribute("fill", "currentColor");
  svg.append(hole);
  return svg;
}
