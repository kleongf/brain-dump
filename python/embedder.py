"""Turn texts into vectors that say what they mean, with Qwen3-Embedding.

Reads one JSON object per line from stdin, such as
{"texts": ["Grow tomatoes"], "as": "idea"}, and answers each with one JSON
line. A vector is written as base64 of 32-bit little-endian floats.
"""

import base64
import json
import sys

import mlx.core as mx
import numpy as np
from mlx_lm.utils import load

import common

# About 400 words. An idea is never longer, and a longer text costs memory.
MAX_TOKENS = 512
# From the model card: a text gets a task in front, unless it is only there to be found.
TASKS = {
    "question": "Given a thought or a question, find a person's notes that have to do with it",
    # Without it, ideas about one subject are hardly more alike than others.
    "topic": "Identify the topic or theme of the given note",
}


def prepare(text: str, kind: str) -> str:
    return f"Instruct: {TASKS[kind]}\nQuery:{text}" if kind in TASKS else text


class Embedder:
    def __init__(self, path: str) -> None:
        self.model, self.tokenizer = load(path)
        self.end = self.tokenizer.convert_tokens_to_ids("<|endoftext|>")

    def embed(self, text: str) -> np.ndarray:
        """The model puts the meaning of a text into its last token."""
        tokens = self.tokenizer.encode(text)
        if tokens and tokens[-1] == self.end:
            tokens.pop()
        tokens = [*tokens[: MAX_TOKENS - 1], self.end]
        # One at a time, so that no text is padded. An idea takes milliseconds.
        hidden = self.model.model(mx.array([tokens]))[0, -1].astype(mx.float32)
        return np.array(hidden / mx.linalg.norm(hidden), dtype="<f4")


def main() -> None:
    messages = common.claim_stdout()
    mx.set_cache_limit(common.MLX_CACHE_LIMIT)
    try:
        embedder = Embedder(common.model_path("meaning"))
        # The first run compiles GPU code.
        embedder.embed("ready")
    except Exception as error:
        common.send(messages, event="error", message=str(error))
        sys.exit(1)
    common.send(messages, event="ready")

    for line in sys.stdin:
        request = json.loads(line)
        try:
            vectors = [
                base64.b64encode(
                    embedder.embed(prepare(text, request["as"])).tobytes()
                ).decode()
                for text in request["texts"]
            ]
        except Exception as error:
            common.send(messages, event="result", error=str(error))
            continue
        common.send(messages, event="result", vectors=vectors)
        # Hand the working memory back, because the chat model needs it more.
        mx.clear_cache()


if __name__ == "__main__":
    main()
