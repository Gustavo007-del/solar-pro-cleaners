# My Home

Open **Energy** in the bottom navigation of a signed-in mobile build. The round avatar on Home opens Profile. English and Malayalam use the existing language setting. The page supports camera rotation, pinch zoom, six camera positions, reduced motion, labels and optional slow rotation.

## Artwork

Edit `Courtyard.blend` in Blender. Each collection represents a subsystem. Individual PV modules share one packed cell texture. In the Wiring collection, `Anchor_*` empties attach camera targets and labels to the equipment. Ordered `Path_<branch>_NN` empties describe conduits in world space. Move the locators along with equipment when revising the layout.

From the repository root, export after editing the Blender source:

```sh
blender --background design/my-home/Courtyard.blend --python design/my-home/export_mobile.py
```

The exporter evaluates modifiers and combines meshes within each equipment collection in a temporary scene. It writes `assets/my-home/courtyard.glb`. Original editable parts, studio lighting and the authoring camera stay in the source project. Keep the collection and locator names stable when editing. The EV and its charger are a separately switchable mesh group inside the GLB.

## Viewer

The Three.js source is in `viewer/`. Run `npm run build:my-home` after changing it and include the resulting `assets/my-home/viewer.homeview` in the change. A model-only update requires re-exporting just the GLB. Metro bundles the two runtime assets with the app. The WebView reads them locally and accepts state changes over a versioned message bridge. Credentials and customer profile fields stay outside the viewer.

On the first visit to Energy, an 8.4-second construction reveal uses the existing material groups and a world-space scan. Native storage remembers the first visit, including a skipped or interrupted reveal. Backgrounding pauses playback. Leaving Energy or reloading its WebView opens the finished house on return. Skip and Replay construction are below the scene. Reduced-motion users go directly to the interactive house. The temporary grid and scan materials are released after each playback.

The cable shader animates along the arc-length UV of tubes built from the Blender waypoints. Positive battery power flows into storage. Negative battery power reverses the same cable toward the inverter. The distribution branch completes the path to the lounge. Positive net grid power travels from the meter to the home. Export reverses the motion. Inactive branches show the physical conduit. Static scenes render on demand. Animated views limit pixel ratio, reduce it after slow frames, pause on screen blur or background, and honor reduced motion. WebGL failure leaves the native summary and retry control available.

## Data

The authenticated customer profile already returns `solar_company` and `solar_capacity_kv`. The Energy tab displays those installation details using the unit in the existing registration form. The backend has no inverter telemetry, energy history or EV configuration endpoint. The architecture is a reference model of a solar installation.

A future authenticated meter integration can supply the `Reading` type in `src/features/my-home/energy.ts` to `useHomeEnergy`. Provide a measurement timestamp with timezone, real branch readings in kW, optional daily totals in kWh, and measured history points. Positive `batteryKw` means charging. The grid fields are unsigned imports and exports. `inverterToHomeKw` measures power delivered to household loads. Missing or invalid values render as a dash. The adapter expires instantaneous values after five minutes. Daily totals and historical points are restricted to the current local day.

When live readings are unavailable, a labeled flow example starts automatically. The day/night switch changes the lighting and example direction. Day shows solar generation, battery charging and grid export. At night the battery and grid supply the house. When live readings are available they control the cable directions and the switch controls lighting. Customer readings and daily totals always use the energy adapter. Reduced motion displays stationary highlights.

Run `node --test tests/my-home.test.cjs` to verify the energy adapter and exported GLB structure. A new native build is required for existing installations to receive the WebView dependency.
