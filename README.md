# Color Streaks Generator

Animated color streaks (light trails, warp speed, aurora ribbons, neon rain, silk swoosh) rendered by a custom WebGL2 HDR engine, tuned live from a React control panel.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static build in dist/ (relative paths, host anywhere)
```

## Engine (`src/engine/StreakEngine.ts`)

Each frame:

1. **Persistence**: the previous HDR frame × `persist` is copied into the next buffer (long-exposure trails).
2. **Streaks**: one instanced draw. Every streak is a 48-segment triangle strip whose path (flow lanes or warp rays, curve, wave) is computed in the vertex shader, so thousands of streaks stay cheap. Light mode adds energy (`ONE, ONE`) into an RGBA16F buffer; ink mode is premultiplied "over".
   - Motion blur: 5 sub-frame time samples across a shutter window.
   - Depth of field: far streaks get slower, dimmer and wider, with their energy conserved.
   - Sub-pixel lines are widened to 1.25px with brightness scaled down, which avoids aliasing.
   - Gaussian cross-section plus a white-hot core.
3. **Bloom**: soft-knee threshold, then a dual-Kawase downsample/upsample chain over 6 mips.
4. **Final pass**: chromatic aberration, exposure, ACES tone mapping, background (screen blend for light), vignette, film grain, and linear → sRGB conversion. Transparent mode writes premultiplied alpha.

Colours are authored as HSL in sRGB, then converted to linear light before blending, so additive mixing behaves like real light.

If `EXT_color_buffer_float` is missing, the engine falls back to 8-bit buffers; the stats overlay shows which mode is active.

## Files

- `src/params.ts`: parameter types, control schema, palettes, presets, sanitising and randomising
- `src/engine/`: WebGL2 engine, GLSL shaders, colour conversion
- `src/components/Stage.tsx`: canvas, engine lifecycle, drag to move the centre
- `src/components/Controls.tsx`: schema-driven sliders and selects
- `src/hooks/useHistory.ts`: undo/redo with grouped slider drags
- `src/App.tsx`: presets, toolbar, PNG snapshots at preset sizes (up to 4K), WebM recording, settings import/export

Shortcuts: Space toggles pause, Ctrl+Z undoes, Ctrl+Shift+Z or Ctrl+Y redoes.
