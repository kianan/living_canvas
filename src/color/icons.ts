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

export function createChangeFishIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("width", "32");
  svg.setAttribute("height", "32");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "btn-icon change-fish-icon");

  const strokeAttrs = {
    stroke: "currentColor",
    "stroke-width": "2.1",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  };

  // Top left-to-right cycle arrow.
  appendPath(svg, "M8 8.5A10.5 10.5 0 0 1 24 8.5", strokeAttrs);
  appendPath(svg, "M21 5.5 24.5 8.5 20.5 10.5", strokeAttrs);

  // Bottom right-to-left cycle arrow.
  appendPath(svg, "M24 23.5A10.5 10.5 0 0 1 8 23.5", strokeAttrs);
  appendPath(svg, "M11 26.5 7.5 23.5 11.5 21.5", strokeAttrs);

  // Friendly fish in the center.
  appendPath(
    svg,
    "M17.5 12C21.2 12 24.4 13.9 26 16C24.4 18.1 21.2 20 17.5 20C14.4 20 12 18.7 10.5 17L7 19.3V12.7L10.5 15C12 13.3 14.4 12 17.5 12Z",
    {
      ...strokeAttrs,
      fill: "currentColor",
      "fill-opacity": "0.18",
    },
  );
  const eye = document.createElementNS(SVG_NS, "circle");
  eye.setAttribute("cx", "20.8");
  eye.setAttribute("cy", "15.2");
  eye.setAttribute("r", "1.2");
  eye.setAttribute("fill", "currentColor");
  svg.append(eye);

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
