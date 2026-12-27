# back-02 — Paint the pictures   🧑🤖

**Goal:** seven painted backdrops in one style. The planner has them painted (Codex's image tool), the user picks.

## One style for all
Soft storybook gouache, wide 16:9, for a projector. The lowest 12 % is a floor with a gentle uneven edge. Everything interesting is at the far left, the far right and small in the distance. **The large middle is calm and a little darker than mid-tone**, so
that colorful drawings stand out. No animals, people, faces, text, logos, black outlines or border. Nothing frightening. Not in the style of a particular film, game or living artist.

| Id | Picture |
|---|---|
| `reef` | Turquoise water, warm sand; coral trees, domes and fans in pink, orange and violet at the sides; pale rocks far away |
| `wreck` | Deep blue; far away to the left a tilted old wooden ship with a torn sail and two warmly lit round windows; at the right on the sand an open chest with a soft golden shine, and an anchor |
| `ice` | Pale blue to deep blue; the underside of an ice sheet along the top; icebergs far away; snow drifts and clear crystals at the sides; the middle never lighter than `#7cc4e0` |
| `space` | Dark violet sky with stars and a soft band of mist; a ringed planet at the upper left, a small far one at the right; the floor is moon dust with craters; never pure black |
| `candy` | Mint to raspberry water; candy canes, lollipops and gumdrop hills at the sides; pink sugar sand (**the first sample is done**) |
| `bowl` | Inside a round glass bowl on a window sill: glass reflections at the edges, colorful pebbles on the floor, a little castle and a plant at the sides, behind the glass a softly blurred, sunny child's room |
| `sunset` | Orange and rose light from above fading to deep violet; dark violet rocks and sea grass at the sides; the sun as a soft shine behind the surface |

## Steps
1. The planner has 2 versions of each painted and puts animals in front: a white, a black, a dark blue and some colorful ones.
2. The user picks, or asks for changes.
3. The planner saves them as WebP, 1920 px wide, at most 250 kB each, in `public/themes/aquarium/backdrops/`, and adds the entries to `theme.json`.

## Done when
- All seven are chosen; a unit test makes sure that every `image` in `theme.json` exists and isn't larger than 250 kB.
- Names and drawings can be read and seen in front of each; the QR code stands out.
