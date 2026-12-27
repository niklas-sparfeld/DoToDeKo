# Gameplay sound sources

The original eight gameplay clips in `public/audio/sfx/` are original in-house
synthesis from `tools/generate-sfx.py` (generated 21 December 2026). The free
CC0 candidate packs in the [sound effects plan](design/sound-effects.md) were
reviewed as possibilities, but no third-party recordings were copied into this
first pass; raw packs stay outside the web root and are not committed. Every
clip was trimmed to a lead-in-free mono 22.05 kHz MP3 (48 kbps), peak-normalized
below clipping and faded at the cut edge. The generator is the reproducible
source take, and the project grants permission to edit and redistribute these
clips with Bramblewatch.

| Shipped path | Pack / creator | Original filename | Source URL | Retrieved | License / permission | Edits and archive evidence |
|---|---|---|---|---|---|---|
| `public/audio/sfx/peg-a.mp3` | In-house synthesis · Bramblewatch Forge | `peg-a.wav` | `tools/generate-sfx.py` (`peg(0)`) | 2026-12-21 | Original project asset; permission: Bramblewatch, edit and distribute with the game | Dry wooden peg take A. 105 ms mono MP3, 1,141 bytes, no leading silence, 48 kbps |
| `public/audio/sfx/peg-b.mp3` | In-house synthesis · Bramblewatch Forge | `peg-b.wav` | `tools/generate-sfx.py` (`peg(1)`) | 2026-12-21 | Original project asset; permission: Bramblewatch, edit and distribute with the game | Dry wooden peg take B, slightly lower and longer. 125 ms mono MP3, 1,141 bytes |
| `public/audio/sfx/timber-a.mp3` | In-house synthesis · Bramblewatch Forge | `timber-a.wav` | `tools/generate-sfx.py` (`timber(0)`) | 2026-12-21 | Original project asset; permission: Bramblewatch, edit and distribute with the game | Low timber knock take A. 190 ms mono MP3, 1,611 bytes |
| `public/audio/sfx/timber-b.mp3` | In-house synthesis · Bramblewatch Forge | `timber-b.wav` | `tools/generate-sfx.py` (`timber(1)`) | 2026-12-21 | Original project asset; permission: Bramblewatch, edit and distribute with the game | Low timber knock take B. 230 ms mono MP3, 1,768 bytes |
| `public/audio/sfx/catch-a.mp3` | In-house synthesis · Bramblewatch Forge | `catch-a.wav` | `tools/generate-sfx.py` (`catch(0)`) | 2026-12-21 | Original project asset; permission: Bramblewatch, edit and distribute with the game | Small bright iron catch take A. 150 ms mono MP3, 1,298 bytes |
| `public/audio/sfx/catch-b.mp3` | In-house synthesis · Bramblewatch Forge | `catch-b.wav` | `tools/generate-sfx.py` (`catch(1)`) | 2026-12-21 | Original project asset; permission: Bramblewatch, edit and distribute with the game | Small bright iron catch take B. 190 ms mono MP3, 1,611 bytes |
| `public/audio/sfx/scrape-a.mp3` | In-house synthesis · Bramblewatch Forge | `scrape-a.wav` | `tools/generate-sfx.py` (`scrape()`) | 2026-12-21 | Original project asset; permission: Bramblewatch, edit and distribute with the game | Short dull rejection scrape. 200 ms mono MP3, 1,611 bytes |
| `public/audio/sfx/impact-a.mp3` | In-house synthesis · Bramblewatch Forge | `impact-a.wav` | `tools/generate-sfx.py` (`impact()`) | 2026-12-21 | Original project asset; permission: Bramblewatch, edit and distribute with the game | Heavy low gate impact with descending tail. 780 ms mono MP3, 5,059 bytes |

The eight-file first pass is 36 KB in total (under the 250 KB budget). The
synthesized fallbacks in `public/combat-audio.js` remain available when a clip
fails to load or Web Audio is denied.

The candidate packs listed in the plan (untamedpixels, Daffy's Mods, lentikula,
hamsunqiu and bobkingg) advertise CC0 terms; they were not copied into this
pass because each download still needs an audition, archive check and
[CC0](https://creativecommons.org/publicdomain/zero/1.0/) provenance review.
If a later batch selects a third-party take, add its shipped path, pack,
creator, original filename, URL, retrieval date, license link, archive evidence
and edits here before committing it, and keep the raw pack out of git and the
web root.


## Sprengplatz

OpenAI Sound generated the original one-shot effects for
`public/audio/sfx/launch.mp3` and `public/audio/sfx/detonation.mp3`. Both
were converted from stereo WAV to mono MP3. The combat mixer adds the jet
tail and uses its synthesized effects while the clips load.
