#!/usr/bin/env python3
"""Generate the original short mono sound-effect takes shipped in public/audio/sfx.

The clips are synthesized from deterministic noise and damped partials so the
source ledger can point to an in-house generator with no external sample rights.
Usage: python3 tools/generate-sfx.py /tmp/sfx-wav
"""
import math
import os
import random
import struct
import sys
import wave

RATE = 22050


def clamp(value, low, high):
    return max(low, min(high, value))


def write_wav(path, samples):
    peak = max(1e-9, max(abs(s) for s in samples))
    gain = 0.86 / peak
    out = bytearray()
    for sample in samples:
        out.extend(struct.pack('<h', int(clamp(sample * gain, -1, 1) * 32767)))
    with wave.open(path, 'wb') as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(RATE)
        handle.writeframes(out)


def envelope(t, duration, attack=0.004, release=None):
    if t < 0 or t > duration:
        return 0.0
    release = release if release is not None else duration * 0.35
    a = min(1.0, t / max(1e-5, attack))
    r = min(1.0, (duration - t) / max(1e-5, release))
    return a * max(0.0, r)


def lowpass(samples, cutoff):
    alpha = clamp(2 * math.pi * cutoff / RATE, 0, 1)
    value = 0.0
    result = []
    for sample in samples:
        value += alpha * (sample - value)
        result.append(value)
    return result


def highpass(samples, cutoff):
    low = lowpass(samples, cutoff)
    return [a - b for a, b in zip(samples, low)]


def noise(length, seed):
    rng = random.Random(seed)
    return [rng.uniform(-1, 1) for _ in range(length)]


def tone(duration, frequency, decay=8.0, start=0.0, bend=0.0, wave_type='sine'):
    length = int(duration * RATE)
    start_index = int(start * RATE)
    out = [0.0] * (start_index + length)
    phase = 0.0
    for i in range(length):
        t = i / RATE
        freq = max(20.0, frequency * (1.0 + bend * t))
        phase += 2 * math.pi * freq / RATE
        if wave_type == 'triangle':
            value = 2 / math.pi * math.asin(math.sin(phase))
        elif wave_type == 'saw':
            value = 2 * (phase / (2 * math.pi) % 1.0) - 1
        else:
            value = math.sin(phase)
        out[start_index + i] += value * math.exp(-decay * t) * envelope(t, duration, 0.002, duration * 0.3)
    return out


def mix(length, *tracks):
    out = [0.0] * int(length * RATE)
    for track, gain in tracks:
        for i, sample in enumerate(track):
            if i < len(out):
                out[i] += sample * gain
    return out


def peg(variant):
    duration = 0.105 if variant == 0 else 0.125
    pitch = 980 if variant == 0 else 1080
    n = noise(int(duration * RATE), 11 + variant)
    n = highpass(lowpass(n, 2600 + variant * 300), 380)
    body = tone(duration, pitch, decay=46 + variant * 4, bend=-0.12)
    lower = tone(duration, pitch * 0.51, decay=58, bend=-0.08)
    return mix(duration,
               (n, 0.28),
               (body, 0.54),
               (lower, 0.32))


def timber(variant):
    duration = 0.19 if variant == 0 else 0.23
    frequency = 138 if variant == 0 else 122
    n = noise(int(duration * RATE), 31 + variant)
    n = lowpass(n, 430 - variant * 40)
    body = tone(duration, frequency, decay=24 + variant * 2, bend=-0.28)
    wood = tone(duration, frequency * 2.28, decay=38, bend=-0.35)
    return mix(duration,
               (n, 0.28),
               (body, 0.72),
               (wood, 0.26))


def catch(variant):
    duration = 0.15 if variant == 0 else 0.19
    base = 1860 if variant == 0 else 1730
    n = noise(int(duration * RATE), 51 + variant)
    n = highpass(n, 2200)
    main = tone(duration, base, decay=34 + variant * 4, bend=0.04)
    second = tone(duration, base * 1.62, decay=48, bend=0.06)
    third = tone(duration, base * 2.47, decay=66, bend=0.02)
    return mix(duration,
               (n, 0.34),
               (main, 0.42),
               (second, 0.28),
               (third, 0.16))


def scrape():
    duration = 0.2
    raw = noise(int(duration * RATE), 73)
    band = lowpass(highpass(raw, 260), 720)
    out = []
    for i, sample in enumerate(band):
        t = i / RATE
        shape = math.sin(math.pi * clamp(t / duration, 0, 1)) ** 1.4
        grain = 0.7 + 0.3 * math.sin(2 * math.pi * 34 * t + 0.5)
        out.append(sample * shape * grain)
    return out


def impact():
    duration = 0.78
    raw = noise(int(duration * RATE), 97)
    rumble = lowpass(raw, 180)
    sub = tone(duration, 96, decay=5.2, bend=-0.36, wave_type='triangle')
    thud = tone(duration, 58, decay=6.5, bend=-0.18)
    tail = tone(duration, 142, decay=3.0, bend=-0.55)
    return mix(duration,
               (rumble, 0.42),
               (sub, 0.78),
               (thud, 0.52),
               (tail, 0.28))


def main(directory):
    os.makedirs(directory, exist_ok=True)
    clips = {
        'peg-a': peg(0),
        'peg-b': peg(1),
        'timber-a': timber(0),
        'timber-b': timber(1),
        'catch-a': catch(0),
        'catch-b': catch(1),
        'scrape-a': scrape(),
        'impact-a': impact(),
    }
    for name, samples in clips.items():
        write_wav(os.path.join(directory, name + '.wav'), samples)
        print(name, '%.3fs' % (len(samples) / RATE))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else '/tmp/sfx-wav')
