"""A pretend meaning model. Texts are alike if they share telling words.

Any two ideas are a little alike, as with the real model. A question with
"slowly" in it takes a second. FAKE_MEANING_SIZE makes the vectors as long as
those of the real model, for tests of how long things take.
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
FILL = [0.0] * (int(os.environ.get("FAKE_MEANING_SIZE", "0")) - SIZE - 1)


def embed(text: str, kind: str) -> str:
    vector = [0.0] * (SIZE + 1)
    for word in telling(text):
        vector[zlib.crc32(word.encode()) % (SIZE - 1)] = 1.0
    if kind == "idea":
        vector[SIZE] = math.sqrt(sum(vector) / 2)
    if kind == "topic":
        # What an idea is about comes first, and says the most about its topic.
        for word in telling(text.split("\n")[0]):
            vector[zlib.crc32(word.encode()) % (SIZE - 1)] = 2.0
        # Then any two are about 0.67 alike, as with the real one.
        vector[SIZE - 1] = math.sqrt(sum(x * x for x in vector[:SIZE - 1]) * 2)
    length = math.hypot(*vector) or 1.0
    return base64.b64encode(array.array("f", [x / length for x in vector + FILL])).decode()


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
