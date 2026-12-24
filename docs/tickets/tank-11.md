# tank-11 — A goodbye that fits the animal

**Goal:** after sending a crab, the coloring page doesn't say "Your fish is swimming!".

## Rules
- Every merge goes live at canvas.kianan.dev by itself.
- Existing tests and scripts stay exactly as they are. `fish-basic` keeps "Your fish is swimming! 🐟", because tests look for it.
- Text is only ever set with `textContent`. No new dependencies.

## Scope
- `theme.json` gets an optional `sentMessages` record (template id → sentence, not empty), checked by `themeManifestSchema` like `names` and `species`.
- After a drawing was sent, the message (`data-testid="sent"`) is the sentence of the animal **that was sent**. Without one (or without the record) it is "Your fish is swimming! 🐟" as now.
- The sentences, word for word. `fish-basic` gets none:

| Id | Sentence |
|---|---|
| `fish-puffer` | Your pufferfish is swimming! 🐡 |
| `fish-angel` | Your angelfish is swimming! 🐠 |
| `fish-shark` | Your shark is swimming! 🦈 |
| `turtle` | Your sea turtle is swimming! 🐢 |
| `jellyfish` | Your jellyfish is floating! 🫧 |
| `octopus` | Your octopus is swimming! 🐙 |
| `seahorse` | Your seahorse is bobbing! 🌊 |
| `crab` | Your crab is walking! 🦀 |
| `clownfish` | Your clownfish is swimming! 🐠 |
| `boxfish` | Your boxfish is swimming! 📦 |
| `parrotfish` | Your parrotfish is swimming! 🐠 |
| `cuttlefish` | Your cuttlefish is gliding! 🦑 |
| `leaf-sheep` | Your leaf sheep is crawling! 🍃 |
| `sea-bunny` | Your sea bunny is crawling! 🐰 |
| `garden-eels` | Your garden eels are waving! 👋 |
| `blue-whale` | Your blue whale is swimming! 🐋 |
| `whale-shark` | Your whale shark is swimming! 🦈 |
| `hammerhead` | Your hammerhead is swimming! 🦈 |
| `manta-ray` | Your manta ray is flying! 🌊 |
| `dolphin` | Your dolphin is swimming! 🐬 |
| `giant-jellyfish` | Your giant jellyfish is floating! 🫧 |
| `blacktip-shark` | Your blacktip shark is swimming! 🦈 |
| `mola-mola` | Your mola mola is gliding! 🌊 |
| `tuna` | Your tuna is swimming! 🐟 |

## Acceptance criteria
1. Unit test: every template in `theme.json` except `fish-basic` has a sentence, and there is none for an unknown id.
2. Unit test: the schema accepts a theme without `sentMessages` and refuses an empty sentence.
3. e2e: send a crab → its sentence; then "Color another", choose the garden eels, send → theirs; then "Fish 1" → "Your fish is swimming! 🐟".
4. e2e: the longest sentence fits its card on a 390×720 phone and on an iPad, without being cut off, and the "Color another" button stays fully visible.

## Out of scope
Using the child's name for the animal in the sentence, changing "Color your fish" or "Send to aquarium".
