"""How the pretend models tell what a text is about: by its longer words."""

import re

SMALL = set("about again also and because before from have into just like maybe need "
            "really should some than that them then there they this want what when where "
            "which with would your remember".split())  # fmt: skip


def telling(text: str) -> list[str]:
    """Without an ending such as -s or -ing, so that forms of a word match."""
    words = re.findall(r"[a-z]{4,}", text.lower())
    return [re.sub(r"(ing|ies|es|s|y)$", "", word) for word in words if word not in SMALL]
