# Brain Dump

A Mac app that turns brain dumps into a graph of linked ideas. Talk, type, drop in a file, or paste the link to a web page. A model on your own Mac sorts what you said into ideas, links them to the ones you already have, and shows them as a graph that you can fly through. What you say and write stays on your Mac, unless you let another AI app read it. It looks up new ideas on the web by itself, except those that seem personal. Only a few search words go to the search service you chose, and you can turn this off for each space. It also finishes small ideas and makes a start on large ones, with programs that run in a closed-off folder. It asks before it changes files of yours. When you come back after a while, it shows what it found and made, and older ideas that fit what you said lately.

Other AI apps, such as Claude, can look up your ideas if you let them. You choose the spaces in the settings, under “Other AI apps”, and see there what was read. They can only read, and what they read usually goes to the company that runs them.

- **Sorting, linking, and answers:** [Qwen3.5-4B, 4-bit MLX](https://huggingface.co/mlx-community/Qwen3.5-4B-MLX-4bit)
- **Finding ideas by meaning:** [Qwen3-Embedding-0.6B](https://huggingface.co/mlx-community/Qwen3-Embedding-0.6B-8bit)
- **Speech to text:** [Parakeet TDT 0.6B v3](https://huggingface.co/mlx-community/parakeet-tdt-0.6b-v3)

## Run it

You need an Apple Silicon Mac, Node 22.12 or newer, and [uv](https://docs.astral.sh/uv/).

```sh
npm install
npm run dev
```

The first launch downloads about 6 GB of models. To look around without them, use `npm run dev:pretend`.

## Install it

```sh
npm run package
```

This makes `dist/mac-arm64/Brain Dump.app`. Drag it to Applications. It brings its own copy of uv, so it needs nothing else.

The installed app asks GitHub every four hours whether there is a newer version, and installs it when you click Update. You can turn that off in the settings. A new version comes from the Release workflow on the Actions page.

## Check it

```sh
npm run check
```

[CLAUDE.md](CLAUDE.md) explains the design and the tests.
