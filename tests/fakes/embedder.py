"""A pretend meaning model. Texts are alike if they share telling words.

Any two ideas are a little alike, as with the real model. A question with
"slowly" in it takes a second.
"""

import array
import base64
import json
import math
import os
import sys
import time
import zlib

import common
from words import telling

SIZE = 256


def embed(text: str, kind: str) -> str:
    vector = [0.0] * (SIZE + 1)
    for word in telling(text):
        vector[zlib.crc32(word.encode()) % (SIZE - 1)] = 1.0
    if kind == "idea":
        vector[SIZE] = math.sqrt(sum(vector) / 2)
    if kind == "topic":
        # Then they are much more alike, also with the real one.
        vector[SIZE - 1] = math.sqrt(sum(vector[:SIZE - 1]) * 7 / 3)
    length = math.hypot(*vector) or 1.0
    return base64.b64encode(array.array("f", [x / length for x in vector])).decode()


def main() -> None:
    if problem := os.environ.get("FAKE_MEANING_ERROR"):
        common.send(event="error", message=problem)
        sys.exit(1)
    common.send(event="ready")
    for line in sys.stdin:
        request = json.loads(line)
        if request["as"] == "question" and "slowly" in request["texts"][0]:
            time.sleep(1)
        common.send(event="result", vectors=[embed(x, request["as"]) for x in request["texts"]])


if __name__ == "__main__":
    main()
