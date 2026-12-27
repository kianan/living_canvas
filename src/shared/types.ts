import { z } from "zod";

export const THEME_NAME_PATTERN = /^[a-z0-9-]+$/;

const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const idSchema = z
  .string()
  .regex(
    THEME_NAME_PATTERN,
    "must contain only lowercase letters, digits, and hyphens",
  );

const hexColorSchema = z
  .string()
  .regex(HEX_COLOR_PATTERN, "must be a valid hex color (e.g. #1a2b3c)");

export const displayLookSchema = z.enum(["flat", "puffy"]);

export type DisplayLook = z.infer<typeof displayLookSchema>;

const backdropSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1),
  image: z
    .string()
    .regex(/^[A-Za-z0-9-]+\.webp$/)
    .optional(),
  top: hexColorSchema,
  bottom: hexColorSchema,
  scenery: z.array(z.string()),
  lights: z
    .array(
      z.object({
        x: z.number().min(0).max(1),
        y: z.number().min(0).max(1),
        radius: z.number().positive().max(1),
        opacity: z.number().min(0).max(1),
      }),
    )
    .max(3)
    .optional(),
  palette: z
    .strictObject({
      rayColor: hexColorSchema,
      shimmerColor: hexColorSchema,
      sandTop: hexColorSchema,
      sandBottom: hexColorSchema,
      sandBack: hexColorSchema,
      stoneLight: hexColorSchema,
      stoneDark: hexColorSchema,
      seaweedBackBase: hexColorSchema,
      seaweedBackTip: hexColorSchema,
      seaweedFrontBase: hexColorSchema,
      seaweedFrontTip: hexColorSchema,
      driftColor: hexColorSchema,
      starColor: hexColorSchema,
      glowColor: hexColorSchema,
      bubbleRim: hexColorSchema,
    })
    .partial()
    .optional(),
});

export type Backdrop = z.infer<typeof backdropSchema>;

export const themeManifestSchema = z
  .object({
    name: idSchema,
    title: z.string().min(1),
    background: z.object({
      top: hexColorSchema,
      bottom: hexColorSchema,
    }),
    maxOnScreen: z.number().int().positive(),
    motion: z.string().min(1),
    templates: z.array(idSchema).min(1),
    unlockOrder: z.array(idSchema).optional(),
    names: z.record(idSchema, z.string().min(1)).optional(),
    /** Shown while coloring, for templates whose chooser card is only called "Fish N". */
    species: z.record(idSchema, z.string().min(1)).optional(),
    /** What the coloring page says after an animal was sent; the default is used without an entry. */
    sentMessages: z.record(idSchema, z.string().min(1)).optional(),
    look: displayLookSchema.optional(),
    scenery: z.array(z.string()).optional(),
    backdrops: z
      .array(backdropSchema)
      .min(1)
      .refine(
        (list) => new Set(list.map((item) => item.id)).size === list.length,
        "expected unique backdrop ids",
      )
      .optional(),
  })
  .refine(
    ({ templates, unlockOrder }) => {
      if (!unlockOrder) return true;
      const ids = new Set(unlockOrder);
      return (
        unlockOrder[0] === "fish-basic" &&
        ids.size === unlockOrder.length &&
        ids.size === templates.length &&
        new Set(templates).size === templates.length &&
        templates.every((id) => ids.has(id))
      );
    },
    {
      path: ["unlockOrder"],
      message: "expected each template once, fish-basic first",
    },
  );

// Legacy manifests can still render. Plan selection needs an explicit order.
export const membershipThemeSchema = themeManifestSchema.safeExtend({
  unlockOrder: z.array(idSchema),
});

export type ThemeManifest = z.infer<typeof themeManifestSchema>;

export const templateFacingSchema = z.enum([
  "left",
  "right",
  "up",
  "down",
  "front",
]);

export type TemplateFacing = z.infer<typeof templateFacingSchema>;

export const templateMetaSchema = z.object({
  facing: templateFacingSchema,
  swimAxis: z.enum(["x", "y"]),
  baseSize: z.number().positive(),
  bend: z.number().min(0).max(1),
  motion: z.string().min(1).optional(),
});

export type TemplateMeta = z.infer<typeof templateMetaSchema>;

export interface Drawing {
  id: string;
  sessionId: string;
  templateId: string;
  imageUrl: string;
  createdAt: string;
  name?: string;
}
