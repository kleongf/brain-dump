"""A pretend speech model. It says whether the recording had any sound.

With FAKE_HEARS_NUMBERS, it writes down the numbered words of tests/app/speech.ts
instead, with a full stop at the end of each recording.
"""

from __future__ import annotations  # For the Python 3.9 of macOS.

import array
import os
import struct
import sys
import time

import common

BLOCK = 80
PARTS = 10
PART = 400
fails_at = int(os.environ.get("FAKE_TRANSCRIBING_FAILS_AT", "0"))


def numbers(samples: array.array[float]) -> str:
    """Read the number of each word from which of its parts are loud."""
    heard: list[int] = []
    at = 0
    while at < len(samples):
        if max(samples[at : at + BLOCK]) < 0.1:
            at += BLOCK
            continue
        while abs(samples[at]) < 0.03:
            at += 1
        word = samples[at : at + PARTS * PART]
        # A word that was cut in half has no number.
        whole = len(word) == PARTS * PART
        loud = [max(word[i * PART + 50 : (i + 1) * PART - 50], default=0) > 0.3 for i in range(PARTS)]
        heard.append(sum(1 << i for i in range(PARTS) if loud[i]) if whole else -1)
        at += len(word) + BLOCK
    return " ".join(map(str, heard)) + "." if heard else ""


def main() -> None:
    stdin = sys.stdin.buffer
    common.send(event="ready")
    count_so_far = 0
    while len(header := stdin.read(4)) == 4:
        (count,) = struct.unpack("<I", header)
        samples = array.array("f", stdin.read(count * 4))
        count_so_far += 1
        time.sleep(float(os.environ.get("FAKE_TRANSCRIBING_SECONDS", "0.1")))
        if count_so_far == fails_at:
            common.send(event="result", error="Out of memory.")
            continue
        if os.environ.get("FAKE_HEARS_NUMBERS"):
            text = numbers(samples)
        else:
            loudest = max((abs(sample) for sample in samples), default=0)
            text = "words from the microphone" if loudest > 0.01 else ""
        common.send(event="result", text=text, seconds=count / 16_000)


if __name__ == "__main__":
    main()
