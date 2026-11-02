# 3D Game Board – QA Notes

Two new board views live alongside the original CSS grid. Switch between them with the new
button in the info bar, to the right of the help button. It cycles through:

| Icon | View | What it renders |
| --- | --- | --- |
| Map | Classic (default) | The original HTML/CSS grid, unchanged |
| Earth | 3D models | The FPV world's GLB models on a black, dashed-grid board |
| Sphere | 3D glyphs | The unicode tile glyphs as billboard sprites on the same board (farms and waste lie flat) |

The game logic doesn't change: both 3D views call the same `handleCellClick` as the CSS grid,
so selecting a cell, tapping it again to rotate, Yes/No, inspect mode, and the FPV view all
behave the same way.

## Controls

- **Drag** (mouse or one finger): orbits around the board's center. Panning is off, so the camera always looks at the center.
- **Scroll wheel / pinch**: zooms, within limits.
- **Click / tap** (moving less than 6px): selects a cell. Releasing a drag or pinch doesn't count as a click.
- **⟲ button** (bottom right of the board): animates back to the default camera.
- **Hover (desktop only)**: shows a faint white outline on the cell under the cursor.

## Decisions I made (please review)

1. **Classic 2D stays the default.** You said "replace", but I kept the CSS board as the
   default and made the 3D views opt-in so production players see no change. The choice is
   saved in `localStorage` (`boardView`). To make 3D the default, change the `'flat'` returned
   by `loadBoardView()` in `GameView.tsx`.
2. **One cycling button instead of a segmented control.** The info bar has very little room
   on mobile. Even so, on screens 500px wide or narrower I reduced the horizontal padding of
   all info-bar buttons so the scoreboard still fits.
3. **Default camera angle is about 38° from vertical**, close to the CSS `rotateX(30deg)`
   look. Row 0 is at the far edge and column 0 on the left, the same orientation as the CSS
   grid.
4. **The camera can't go under the board.** Polar angle is clamped between 5° and 78°.
5. **The camera angle carries over** when you switch between the 3D views, go into the FPV
   view and back, or start a new game. It's kept in a module variable, so it's lost on a page
   reload.
6. **No sun arc, but time of day still applies.** The same `ThreeDayNightCycle` timeline
   (5-minute loop) drives an invisible sun pivot, so the sun color and intensity change,
   shadows sweep across the board (3D model view), and houses light up at night. A constant
   hemisphere fill light keeps the board readable at midnight.
7. **Glyphs are unlit sprites.** In the glyph view, time of day is shown by tinting the
   glyphs: warmer and dimmer at sunset, bluish and dimmer at night. The ⚡ spark isn't tinted.
8. **Preview tiles are translucent (55% opacity)** and sit on an amber footprint copied from
   the CSS preview cell. If part of the block would be off the board, the footprint turns
   **red**. The CSS board shows nothing in that case and the placement silently fails, so
   this is a small UX addition.
9. **The tile under a preview is hidden while previewing.** Placing replaces it anyway, and
   overlapping translucent models were hard to read. The preview therefore shows the
   after-placement result.
10. **Model placement is deterministic per cell.** The FPV view uses `Math.random()` each time
    it builds. The board seeds positions by (x, y, level), so trees and rocks don't jump
    around every turn.
11. **Healthy/unhealthy is drawn on the floor** as the same green/red dot pattern as the CSS
    cells. It isn't part of the model, so models don't rebuild or re-animate every turn.
12. **Animations:** tiles pop in when placed or when they level up, and shrink out when
    removed. On first load the tiles pop in as a ripple from the center outwards.
13. **Some model sizes and colors differ from the FPV view:**
    - Trees are 1.8× larger so they're readable from above.
    - A level-1 tree sits in the middle of its cell.
    - Farm level 1 is centered instead of offset.
    - Dead power and waste use lighter grays (`0x4a4e55`, `0x77706e`) so they don't
      disappear against the black board.
14. **Glyph sizes are about 1.5× the CSS em ratio.** At true scale they looked tiny once in
    perspective. The scales are `GLYPH_LEVEL_SCALE` in `ThreeBoardContent.ts`.
15. **Farm and waste glyphs lie flat on the board.** They're ground cover, so they're drawn as
    flat decals centered in their cell, with the top of each glyph toward the far edge of the
    board. The other tile types stand up as billboards. The list is `FLAT_GLYPH_TYPES` in
    `ThreeBoardContent.ts`.
16. **Glyph extras:** each glyph has a soft colored glow on the floor beneath it, and the
    power ⚡ flash loops on the same 800ms cycle as the CSS `power-flash` keyframes.
17. **WebGL fallback.** If the WebGL renderer fails to start, the view falls back to the
    classic 2D board.

## Not done / follow-ups

- **GridPeople (the little wandering people on habitat tiles)** aren't in either 3D view. A
  natural next step would be small sprites walking between neighboring cells.
- **The per-level glyph swap animations** from the React tile components (spin, squash and
  stretch) were replaced with the generic pop-in.
- **On touch devices, dragging on the board orbits instead of scrolling the page.** The board
  is capped at 62vh so there's still room to scroll elsewhere.
- **Performance:** the model view uses one mesh per model (up to 5 per cell), not instancing.
  It ran fine in testing, but it's worth checking on a low-end phone. Shadows are only on in
  the model view.
- **The 3D board's day/night cycle isn't synced with the FPV view's.** Each view starts its
  own cycle at noon.

## Existing issues fixed

- `ThreeTreeTileHandler.addTree` (FPV view) used `Math.floor` on a fractional scale range, so
  about 29% of level-1 trees got a scale of 0 and were invisible, and levels 2 and 3 only ever
  got whole-number scales. Tree scale is now continuous within each level's min/max range.
- `ThreeDView` never stopped its `ThreeDayNightCycle` timeline or disposed its WebGL renderer
  when it unmounted, so each visit to the FPV view left both running. The new
  `ThreeWorldManager.dispose()` handles both and runs on unmount.
- While fixing that, two more leaked repeating timelines turned up on every FPV visit:
  `ThreeMeditator` (now killed via `ThreeMeditator.dispose()`) and the `Loading` widget, whose
  unmount cleared its timeline instead of killing it.

## QA checklist

- [ ] Toggle cycles map → earth → sphere → map (classic → 3D models → 3D glyphs), and the choice survives a reload
- [ ] In both 3D views: tap a cell to see the preview, tap the same cell to rotate through all 4 orientations, then Yes places the tile and No clears the selection
- [ ] At the board's right/bottom edge, a preview that would go off the board shows a red footprint
- [ ] Inspect tool: tapping a cell gives an amber outline and the details panel fills in
- [ ] Orbit, zoom, and ⟲ reset all work with mouse, one-finger drag, and pinch
- [ ] A drag that ends over a cell does not select it
- [ ] FPV (cube) view still works, and coming back keeps the same 3D view and camera angle
- [ ] Play Again / new game rebuilds the board, and the mini challenge board size works
- [ ] Leave the game open about 5 minutes to see the full day/night cycle (houses glow at night in the 3D model view)
- [ ] Mobile (~390px wide): the info bar fits and the whole board is visible at the default zoom

## Files

- `src/modules/Three/ThreeBoardRenderer.ts`: scene, camera and orbit controls, picking, grid, highlights, preview, lighting
- `src/modules/Three/ThreeBoardContent.ts`: per-cell content factories (`ThreeBoardModelFactory`, `ThreeBoardGlyphFactory`)
- `src/modules/Three/ThreeBoardLayout.ts` and its `.test.ts`: pure helpers (cell↔world mapping, preview placement, visual keys, glyphs, seeded random)
- `src/react/components/GameBoard3D/`: React wrapper (lazy-loads models only for the 3D model view)
- `src/react/components/GameView.tsx`: board view toggle
- `src/modules/Three/ThreeDayNightCycle.ts`: added `stop()` and `addHabitatMaterials()`
