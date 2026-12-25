"""Keeps an answer to a form.

The app sends a JSON schema along. Before the model picks each token, all those
that would leave the schema are ruled out, so every answer can be read.
"""

import json
from functools import lru_cache
from typing import Any

import mlx.core as mx
import numpy as np
from llguidance import LLMatcher, LLTokenizer

# The way the model writes JSON when nobody makes it.
SPACING = {"whitespace_flexible": False, "item_separator": ", ", "key_separator": ": "}


@lru_cache(maxsize=1)
def _read_words(tokenizer: Any, size: int) -> LLTokenizer:
    """Takes about a second, so it is done once."""
    words = tokenizer.backend_tokenizer.to_str()
    return LLTokenizer(words, n_vocab=size, eos_token=tokenizer.eos_token_id)


class Form:
    """Called by MLX with what was read and written so far, for every token."""

    def __init__(self, tokenizer: Any, schema: dict) -> None:
        self.tokenizer = tokenizer
        self.grammar = LLMatcher.grammar_from_json_schema(
            json.dumps({**schema, "x-guidance": SPACING})
        )
        self.matcher: LLMatcher | None = None
        self.seen = 0

    def __call__(self, tokens: mx.array, logits: mx.array) -> mx.array:
        size = logits.shape[-1]
        if self.matcher is None:
            # So far, there is only the prompt.
            self.seen = len(tokens)
            self.matcher = LLMatcher(_read_words(self.tokenizer, size), self.grammar)
            if problem := self.matcher.get_error():
                raise ValueError(problem)
        written = tokens[self.seen :].tolist()
        self.seen = len(tokens)
        if written:
            self.matcher.consume_tokens(written)
        if self.matcher.is_stopped():
            end = mx.arange(size) == self.tokenizer.eos_token_id
            return mx.where(end, 0.0, -mx.inf)[None]
        bits = np.frombuffer(self.matcher.compute_bitmask(), dtype=np.uint8)
        allowed = np.unpackbits(bits, bitorder="little")[:size].astype(bool)
        return mx.where(mx.array(allowed), logits, -mx.inf)
