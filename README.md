# SECOND CHANCE — Reverse the Accident

Watch a collision, rewind it and change one thing. The first puzzle puts a precision printer in the path of a rolling drum and a stack of crates.

## Play

The game runs from `index.html` on a static HTTP or HTTPS host. GitHub Pages can serve the root of `main` directly. The browser dependencies are in `vendor/`. There is no build step, account, API key or game server. A network connection is needed for the models, material maps and environment lighting.

1. Choose **Watch accident** or press **Space**. Orange peaks on the timeline show impacts.
2. Hold **Q** or drag the playhead to before the first major impact. The camera remains free when time is stopped.
3. Select a prop. Try moving it across the lane, holding it with **Freeze**, or altering its velocity. A green outline means a preview fits. Red means placement is blocked.
4. Press **Space** to calculate the new future. Each edit with an existing future creates a take that shares the unchanged history.
5. Use **Compare** to watch the original and active take together. Open **Original** or the take name to manage branches, jump to bookmarks and save.

**Scenarios** contains the 18 campaign puzzles, One Intervention, Chain Reaction, Minimum Damage, Perfect Reconstruction, Time Trial, Alternate Reality, Physics Detective, Endless Challenges and Creative Sandbox. Campaign wins unlock extra tools. The sandbox is open from the beginning.

In the sandbox, use **World → Start fresh with one crate** for an empty starting point. The editor changes initial conditions. **Apply scene** starts a new recording, so save previous takes first. **Goal → Test puzzle** runs your objective. Custom puzzles are authored by you and do not undergo the endless generator’s solution search.

## Controls

| Input | Action |
| --- | --- |
| Drag, wheel | Orbit or look, zoom |
| W A S D, Shift | Move, move faster |
| X / Z | Ascend or descend in Fly |
| Space | Start, pause or resume |
| Hold Q / E | Rewind or advance |
| R | Replay original |
| F | Select an editable object |
| G / T | Move or rotate |
| Tab | Cycle manipulation tools |
| B | Create a branch |
| C | Cycle cameras |
| Esc | Close the inspector or open settings |

Rebind controls under **Settings → Keyboard controls**. The transport also has single-frame steps, speed, undo, redo, bookmarks, trajectories, contact data and recorded ghosts. The camera icon captures a 3840 × 2160 PNG without the HTML interface. Pause for a clean still.

## Simulation and storage

- Rapier steps at a fixed 60 Hz with CCD, sleeping, material-dependent contacts, spring suspension and breakable welds. The default 30 Hz recording uses typed arrays, shared keyframes and body deltas. Restoring a snapshot rebuilds the physics world before new simulation, discarding stale solver contacts.
- Puzzle rules check physical outcomes such as maximum movement, tilt, retained connections, zone entry and condition. The score includes time, rewind use, edits, difficulty and different solutions. These are gameplay approximations. Vehicles use simulated wheel forces with rigid exterior meshes. Damage uses condition shading, impact particles and specific detachable assemblies. Scenery outside the active area is decorative. The game does not fracture arbitrary GLBs or reconstruct real accidents.
- A worker tests procedural candidates for overlap, unforced settling, a failed original and a winning legal intervention. It discards failed attempts within a bounded search. Changing physics settings can change results.
- Use **Timelines → Save session** to retain the scene and takes. Restore from **Scenarios → Saved**. IndexedDB stores local sessions, preferences, seeds and records. Supported browsers also keep a scene definition in origin-private file storage. Browser data belongs to the site and device. Clearing it removes saves.
- Medium targets integrated graphics with adaptive resolution, smaller textures, mesh detail levels and instanced scenery. Low reduces the graphics load further. The sandbox starts at a 64-body limit with settings up to 128. Recording memory has a separate 80 MiB budget and up to 24 takes. GPU memory and decoded assets are additional.
- WebGPU is requested when available, with WebGL 2 fallback. Single-view WebGL 2 on High and above can use depth-based ambient occlusion, floor reflections, highlight bloom, camera-motion blur and macro focus blur. These effects depend on floating-point framebuffer support. Select the renderer in Settings and reload after saving. A 4K capture is much more demanding than regular play.

## Assets and credits

The [catalog](catalog.json) retains each asset's author, source, license and repository URLs. All model and texture entries come from [Game-Assets](https://github.com/tbenitz/Game-Assets), [Photoreal-Nature-3D](https://github.com/tbenitz/Photoreal-Nature-3D), [Photoreal-Terrain-PBR](https://github.com/tbenitz/Photoreal-Terrain-PBR) and [Photoreal-Skies-HDRI](https://github.com/tbenitz/Photoreal-Skies-HDRI). The game constructs architecture, functional supports, terrain, analytical overlays and effects programmatically. Audio is synthesized from simulation events. See [third-party notices](NOTICE.txt).

## Checks

For development only, Node 22.12 or newer can run `node --test physics.test.mjs levels.test.mjs` from this directory without installing packages. The tests include two solutions per campaign scene, mode variants, seeded generation, replay restoration, constraints, vehicle state and a 128-body recording.
