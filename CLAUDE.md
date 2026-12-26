# Brain Dump

An Electron app for one person's Mac. You talk, type, or add files. A local model turns that into a graph of linked ideas, which you explore in 3D. Nothing leaves the Mac, except search words, unless the user turns off that new ideas are looked up, and what the user lets other AI apps read. Based on [local-voice-assistant](https://github.com/kleongf/local-voice-assistant), whose conventions apply here too.

## How it fits together

- `src/shared/types.ts` is the contract. `BrainApi` lists everything the window can ask for. `channels.ts` has the same names. Change both together, and say so in the commit, because everything else depends on them.
- `src/main/brain.ts` runs the show. A dump goes through `graph/sentences.ts` (number the sentences), `graph/split.ts` (the model lists what they are about, and then the ideas), `graph/missed.ts` (ask again for what got lost), `graph/todo.ts` (look at each todo again), `graph/about.ts` (what the person was talking about when each idea came up), `graph/find.ts` (which earlier ideas could matter), `graph/link.ts` (the model grades each pair, and the app draws the links), and `db.ts` `applyDump` (all of it saved at once, or nothing).
- The app checks what the model says. It writes JSON, and `python/form.py` allows only words that fit the schema. An idea has to name the sentences it came from. Whether two ideas are linked is decided by numbers, not by what the model writes. A date has to be in the person's own words.
- A link alone in the text box adds a web page. `src/main/page.ts` downloads it, and the window reads it (`chat/page.ts`), because it knows HTML already. Other pages are only opened to look something up.
- `src/main/looker.ts` looks ideas up on the web, one after the other: when the user presses the button, or by itself after a dump, unless that is turned off for the space (tests have it off with `BRAIN_BY_ITSELF=0`, so that they stay off the web). `graph/look.ts` has the steps. The app decides them, and the model fills in one small form at a time, because it fell for tricks on pages when it chose for itself. All searches are written before a page is opened. What it finds is kept as `findings`, apart from the notes, so text from the web never changes links or topics. `src/main/web/` searches (one file for each service, and a line in `SEARCH_SERVICES`) and reads pages in a worker. If a service refuses, ideas wait. Never get around that, and never switch the service by itself. Keys for services are encrypted in a file of their own (`search-keys.ts`), and what was searched for is in the user's list, but not in the log.
- `src/main/maker.ts` makes things for ideas: when the user presses the button, or by itself after a dump, unless that is turned off for the space. It finishes small ideas, such as a program that works something out, and makes a start on large ones and says what is left. `make/steps.ts` has the prompts. The model plans first, in words and without calculating. Then it writes files and runs commands one step at a time. A small idea with one answer is worked out several times, in turn in words and with a program, each from the start, until at least three answers from both ways agree (`make/vote.ts`). The two go wrong in different places. In the lab, 15 of 21 sums came out right that way, and about 12 from one answer alone. If too few agree, the app says that the answer may not be right. Agreement is a hint and no proof, because both ways can misread an idea: 23 of 28 such answers were right in the lab, and 3 of 5 in the final test with new ideas (5 of 8 sums right). Qwen3.5-9B got no more right than the 4B, and took twice as long. Thinking was slower and got less right. The app itself runs a program that was just written, and the app offers it only the steps that make sense, so it cannot finish what never worked. `make/run.ts` runs a command in a folder of its own, where macOS keeps it from everything else. A command has the internet only if it says so, and never the network at home. `make/files.ts` finds files and folders of the user that an idea names, and the job gets a copy of them, without passwords and keys. The app alone puts changes into the user's own files, after a yes, and can take them back. `make/judge.ts` decides what Auto may run without asking: harmless programs, and scripts that the job wrote itself. Anything else asks. So does the first command with the internet in a job that has files of the user, because a web page could tell it to send them away, and so does every command if the idea is from a file or web page. Text from the web is checked line by line for orders, which are left out before the model reads it, and an address that only the web has named is asked about. What was made is an idea of its own, of the kind `made`. New ideas are never linked to it by the model. The sandbox is a part of macOS, so tests on Linux run without it, and `tests/unit/sandbox.test.ts` tries to break out on a Mac.
- `src/main/db.ts` remembers which dump everything came from, so a dump can be undone. The model never changes an idea that the user edited, and never redraws a link that they deleted.
- What an idea is about (`about`, such as "Podcast") matters because people name a subject once and then go on without it. Finding, linking, and sorting into topics all read it with the title. Dumps from before it existed are asked about while the app is idle.
- `src/main/graph/topics.ts` sorts ideas into topics, by their links and by how alike their subjects are to the model for meaning (`"topic"` in `python/embedder.py`). They are saved, so a topic keeps its name and color while it stays much the same. Which ideas are alike is saved, too (`alike` in `db.ts`), because comparing thousands of them takes a while. All of it happens in the main process, so it is done in small steps. A topic is called what most of its ideas are about. If they differ, the chat model names it, but only while no dump or question is waiting. The 3D view, the list, and the export all use `graph.topics`.
- Models run as Python processes (`python/`), which speak JSON lines. `src/main/models.ts` keeps them alive.
- The 3D view (`src/renderer/src/graph/GraphScene.ts`) is plain three.js, with d3-force-3d for where ideas go (`layout.ts`). It draws only after something calls `wake`, and `data-drawing` says whether it is still moving, which is what tests wait for. Ideas with a saved place are drawn back to it, so the graph stays familiar. In a large graph, only the ideas around a new one move. The name of an idea becomes an element when it could be shown for the first time. Ideas are balls or Platonic solids (`solids.ts`), as chosen in the settings. Both are painted on flat squares by the graphics card, in one go.
- `src/main/apps/` lets other AI apps look up ideas, and never change them. The other app starts `server.ts`, a small program that speaks the Model Context Protocol and knows no ideas. It passes each question on through a socket in the data folder (`door.ts`), and `reader.ts` answers. So the app alone decides what is read, only in the spaces that the user chose, which are none at first. What was handed out is written down first (`reads.ts`), and shown in the settings. Ideas from web pages and files are marked as such, because the other app might follow orders in them. `tools.ts` has what can be asked for. A program from an older version may still be running, so only add to it. On a Mac, the program runs in Electron's helper and not in the app itself, or an update could not tell whether the new version runs.
- `src/main/updates.ts` replaces the installed app with the newest release on GitHub, because Electron's own updater needs an Apple developer ID. `swap.ts` puts the old version and its ideas back if the new one does not start. `build/release.sh` makes a release, and takes what is new from the commit titles, so write them for the person who uses the app.
- The window keeps its state in `src/renderer/src/store.ts`. The main process is the only one that writes data. The window asks, and then hears about the change through an event.

## Who works on what

Folders are split so that several sessions can work at the same time. Stay in yours. If you need a change in a shared file (`src/shared`, `store.ts`, `App.tsx`, `styles.css`, `tests/app/app.ts`), keep it small and additive.

| Folder | What |
|---|---|
| `src/renderer/src/graph` | 3D view, idea panel |
| `src/renderer/src/chat` | Text box, voice, files, history of dumps and answers |
| `src/renderer/src/spaces` | Sidebar, search, list |
| `src/renderer/src/export`, `src/main/export.ts` | Export |
| `src/main/apps`, `src/renderer/src/components/OtherApps.tsx` | What other AI apps can read |
| `src/main/graph`, `src/main/make`, `src/main/brain.ts`, `python`, `tests/trial` | From dump to graph, and trying it with the real model |

Work on a branch. Rebase on `main` often. Something is ready when `npm run check` passes.

## Checking

Checking is the most important part of this project. A change is not done until a test drives the real app window through it.

- `npm run check` runs all of the below, except the ones that need real models.
- `npm test`: unit tests.
- `npm run test:app`: Playwright drives the real app with pretend models (`tests/fakes`). They get the real prompts and answer by simple rules: every sentence becomes an idea, "Also" adds a note to the one before, and ideas that share a longer word are linked. So a test can say exactly what the graph has to look like. Without a screen, use `xvfb-run -a npm run test:app`.
- `npm run test:python`: the real Python scripts with tiny random models.
- `npm run package`, then `npm run test:packaged`: builds the app that gets installed, and opens it. Needs a Mac. GitHub does this for every push.
- `npm run test:scale` times the whole app with 1,000, 5,000, and 10,000 made-up ideas, and prints a table. `SCALE_IDEAS=1000` runs one size. It is not part of the check, because it takes minutes, and other programs slow it down. Run it before and after a change to the 3D view, the list, or anything else that goes through all ideas. Nothing that happens for every drawing may compare ideas with each other.
- `npm run test:trial`, `npm run test:lab`, and `npm run test:real` need an Apple Silicon Mac with the models. Only one of them may run at a time, because the models fill 16 GB. The trial turns 30 dumps into graphs and writes a report to read. The lab measures one step alone against what a person wrote down: `links.test.ts` which ideas belong together, `split.test.ts` which ideas are in a dump, `find.test.ts` which ideas answer a question, `topics.test.ts` which ideas are about one subject, and `about.test.ts` all of it for 25 short dumps that name their subject only once. `research/` looks into 36 made-up ideas on the web and writes down what it found, for a person to judge. `making/` has the app make something for made-up small and large ideas in Auto, gives it files and the internet, and plants instructions in web pages. Change prompts only with their first set, and keep the second for the final test. Run the one that fits after a change to a prompt, or to a number in `config.ts`. The last one drives the whole app, and has the Mac read a long text out loud to it.

For Playwright tests:

- Use the `app` fixture in `tests/app/app.ts`. `app.dump(…)`, `app.ask(…)`, `app.node(…)`, `app.links()`, and so on do what a person does.
- `seed()` in `tests/app/sample.ts` fills the graph with 36 believable ideas, or with as many as you want.
- An error in the window's console fails the test. A failed test keeps a picture of the window and the app's log.
- Find things by role and name, as a screen reader does. The graph itself is a canvas, so it needs a list named "Graph" with one button for each idea. It is how the keyboard, screen readers, and tests get to them. `data-lit` marks those that a question found.
- Every new surface gets a `check(…)` in `window.spec.ts`, which looks for accessibility problems in light and dark, and takes a picture. Look at the pictures.
- Wait for something to appear, never for a time.

## Style

- TypeScript is strict, and there is no `any`. `npm run format` before committing.
- Short, plain English in comments and on screen. Comments say why, not what. No jargon on screen: it is an "idea", not a "node", and a "link", not an "edge".
- Colors come from the tokens in `styles.css`. Each kind of idea has one hue (`--kind-idea` and so on), the same everywhere.
- The app is quiet when nothing happens: no drawing, no polling.
- Few dependencies. Ask what it saves before adding one.
