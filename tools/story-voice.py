# /// script
# requires-python = ">=3.11"
# dependencies = ["kokoro-onnx==0.6.1", "soundfile"]
# ///
"""Render selected caption lines locally. See docs/development.md."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

import soundfile
from kokoro_onnx import Kokoro

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("models", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("files", nargs="+")
args = parser.parse_args()
lines = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", """
import { introScenes, endingScenes } from './public/intro.js'
console.log(JSON.stringify([...introScenes, ...endingScenes].flatMap(s => s.lines)))
"""]))
by_file = {line["file"]: line for line in lines}
for name in args.files:
    if name not in by_file or Path(name).name != name:
        parser.error(f"Unknown story line: {name}")

voice = Kokoro(str(args.models / "kokoro-v1.0.onnx"), str(args.models / "voices-v1.0.bin"))
args.output.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as work:
    wav = Path(work) / "line.wav"
    for name in args.files:
        line = by_file[name]
        text = line["text"].translate(str.maketrans("’“”", "'\"\""))
        samples, rate = voice.create(text, voice="bf_emma", speed=0.98, lang="en-gb")
        soundfile.write(wav, samples, rate)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", wav,
                        "-af", "loudnorm=I=-17:TP=-2:LRA=9", "-ar", "24000",
                        "-b:a", "80k", args.output / name], check=True)
        print(f"{name}  duration {len(samples)/rate + 0.05:.3f}s  (was {line['duration']}s)")
