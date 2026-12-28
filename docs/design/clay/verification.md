# Clay rendering verification

## Desktop captures

| View | Voxels | Knetoptik |
|---|---|---|
| Ravine at gameplay zoom | [Screenshot](ravine-live-voxels.jpg) | [Screenshot](ravine-live-clay.jpg) |
| Ravine from behind the keep | [Screenshot](ravine-live-detail-voxels.jpg) | [Screenshot](ravine-live-detail-clay.jpg) |
| Sprengplatz after a partial tree cut | [Screenshot](range-live-voxels.jpg) | [Screenshot](range-live-clay.jpg) |

The Ravine uses the seed and tower layout in the [visual target](README.md).
Both styles show personal and team building slots in the gold panel. Two
separate Chrome profiles joined the same run with opposite preferences.
They agreed on a build preview, the resulting route and a blocked shot.
A tower upgrade reached both clients. Space toggled the focused checkbox.
The camera and selected tower stayed put when switching. Reload rejoined
the run and used the saved off preference for its first battlefield draw. A Camp
departure into the next Journey land retained clay. Injecting an invalid clay
shader restored voxel rendering and kept the saved preference enabled.

In Sprengplatz the same first rocket removed 3,078 voxels from the crown.
Switching during the shot and after the worker replaced the surface retained
the same damage. A downward rocket also excavated soil and the terrain
revision and payload survived a switch.

## Material follow-up

The screenshots above include the new grain, pigment variation and contact
shading. Repeating the two-profile checks and all eight headed Chrome workloads
with clay on for ten seconds each gave 9–10 ms p95 callback gaps, with a
53 ms maximum in Camp. Eight style switches after each workload kept the
uploaded texture count stable at two per scenario. The procedural volume adds
one shared texture. The longest switch took 59 ms in the camera scenario.
These measurements describe this desktop only.

## Rounded surfaces follow-up

The clay captures above show the revised edge profiles, lighting and
fingerprint shader. The two-profile checks above passed again. In headed
Chrome, ten seconds per scenario with clay on gave p95 callback gaps of
9–10 ms across all eight client workloads. The largest gap was 54 ms in
Camp. After extending the treatment to nearby border trees, the forest
repeat with style switches measured 9 ms p95 during play. Switching itself
is measured separately. These local runs do not establish GPU presentation
time or performance on other machines.

## Original implementation timing

Headed Chrome 159 on a MacBook Pro with an Apple M2 Pro, using the same
seeded loopback scenarios sequentially for 10 seconds per scenario. The
baseline was `4263a11`. Each frame-gap cell shows p95 and maximum in ms.
Draw calls and triangles are the final sampled frame, which can differ between
runs, especially while zooming. All runs met the existing workload, frame-gap
and p95 assertions.

| Scenario | Baseline p95 / max | Voxels p95 / max | Clay p95 / max | Voxels calls / triangles | Clay calls / triangles |
|---|---:|---:|---:|---:|---:|
| Rockets | 10 / 46 | 10 / 19 | 9 / 44 | 187 / 19,462 | 187 / 19,424 |
| Partial tree cuts | 10 / 40 | 10 / 43 | 9 / 43 | 103 / 7,134 | 103 / 7,240 |
| Camp | 10 / 66 | 10 / 55 | 10 / 57 | 146 / 493,122 | 122 / 495,146 |
| Forest | 9 / 37 | 9 / 35 | 9 / 35 | 146 / 769,618 | 150 / 775,350 |
| Three Watches | 9 / 29 | 10 / 28 | 10 / 29 | 22 / 171,304 | 22 / 171,356 |
| Camera zoom | 10 / 30 | 10 / 31 | 10 / 30 | 78 / 1,595,230 | 136 / 2,037,966 |

Each tree run logged six partial hits and the same removed-voxel sequence.
Snapshot-to-mesh installation p95 was 50 ms baseline, 44 ms with voxels,
and 43 ms with clay. The largest frame gaps around those hits were 15, 13,
and 12 ms respectively.

The first switch from voxels compiled clay programs on demand. The initial
matrix found a 352 ms forest switch. Sharing the program for local and map
coordinates brought fresh forest and Camp retests to 244 ms each from toggle
through two animation callbacks. Once warm, the retested switches took
6–19 ms. The tree workload used one uploaded texture and 182 uploaded
geometries through eight switches. The forest alternated between 48 and 60
uploaded geometries, with JS heap readings between 58 and 64 MiB in the
matrix. Shader-program sharing was retested in the two slowest cold cases.

The canvas and camera stay shared. This baseline used shading alone for canopies. A cut Sprengplatz surface uses the occupied faces so voids
and exposed voxels remain visible. Timing and visual sign-off used Chrome on
this desktop.
