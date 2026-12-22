export type PageId = "color" | "display";

export interface PageMeta {
  readonly id: PageId;
  readonly path: string;
  readonly title: string;
  readonly heading: string;
}

export const PAGES: Readonly<Record<PageId, PageMeta>> = {
  color: {
    id: "color",
    path: "/color/",
    title: "Color your fish — Living Canvas",
    heading: "Color your fish",
  },
  display: {
    id: "display",
    path: "/display/",
    title: "Aquarium — Living Canvas",
    heading: "Aquarium",
  },
};

export function getPageMeta(id: PageId): PageMeta {
  return PAGES[id];
}
