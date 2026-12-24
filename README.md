# Skyscar

Ride a meteor into a planet, surf the shockwave, and carve a permanent glowing canyon into the week's world. A 3D browser game with no build step.

## Play locally

    cd public && python3 -m http.server 8000

Then open http://localhost:8000.

## Files

| File | What it does |
|---|---|
| `public/world.js` | Generates the planet and carves scars into it |
| `public/sim.js` | Game rules and physics, no graphics |
| `public/gfx.js` | Rendering, shaders and effects (three.js) |
| `public/audio.js` | Synthesised music and sound |
| `public/main.js` | Controls, screens, goals and saving |

## Hosting

`render.yaml` sets this up as a Render static site that serves `public/`.

Scores and scars are saved in each player's own browser.

three.js is MIT licensed. The Anybody font is under the SIL Open Font License 1.1.
