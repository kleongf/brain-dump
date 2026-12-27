import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type {
  DumpResult,
  Entry,
  EntryKind,
  EntryStatus,
  Finding,
  Graph,
  GraphEdge,
  GraphNode,
  Job,
  JobStatus,
  JobStep,
  Look,
  Made,
  LookStatus,
  Moved,
  NodeChanges,
  NodeKind,
  Passage,
  Space,
  SpaceId,
} from "@shared/types";

/**
 * Each entry upgrades the database by one version. Never edit an entry that
 * has shipped; add a new one instead.
 */
const MIGRATIONS = [
  `
  CREATE TABLE spaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;

  -- With no space, an entry or a node belongs to the overall graph.
  CREATE TABLE entries (
    rowid INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    space_id TEXT REFERENCES spaces (id) ON DELETE SET NULL,
    kind TEXT NOT NULL CHECK (kind IN ('dump', 'question')),
    text TEXT NOT NULL,
    source TEXT,
    status TEXT NOT NULL,
    result TEXT,
    answer TEXT NOT NULL DEFAULT '',
    found TEXT NOT NULL DEFAULT '[]',
    error TEXT,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX entries_by_space ON entries (space_id);

  -- entry_id is the dump that something came from, so that a dump can be
  -- undone. Null means that the user made it.
  CREATE TABLE nodes (
    rowid INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    space_id TEXT REFERENCES spaces (id) ON DELETE SET NULL,
    entry_id TEXT REFERENCES entries (id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    due TEXT,
    edited INTEGER NOT NULL DEFAULT 0,
    x REAL, y REAL, z REAL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX nodes_by_space ON nodes (space_id);
  CREATE INDEX nodes_by_entry ON nodes (entry_id);

  CREATE TABLE notes (
    rowid INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    node_id TEXT NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
    entry_id TEXT REFERENCES entries (id) ON DELETE SET NULL,
    position INTEGER NOT NULL,
    text TEXT NOT NULL
  ) STRICT;
  CREATE INDEX notes_by_node ON notes (node_id);

  -- Which characters of a dump an idea came from.
  CREATE TABLE passages (
    node_id TEXT NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
    entry_id TEXT NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
    start INTEGER NOT NULL,
    end INTEGER NOT NULL,
    PRIMARY KEY (node_id, entry_id, start)
  ) STRICT;
  CREATE INDEX passages_by_entry ON passages (entry_id);

  CREATE TABLE edges (
    id TEXT PRIMARY KEY,
    a TEXT NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
    b TEXT NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    by TEXT NOT NULL CHECK (by IN ('model', 'user')),
    entry_id TEXT REFERENCES entries (id) ON DELETE SET NULL,
    UNIQUE (a, b),
    CHECK (a < b)
  ) STRICT;
  CREATE INDEX edges_by_b ON edges (b);

  -- Links that the user deleted, so that the model does not draw them again.
  CREATE TABLE rejected (
    a TEXT NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
    b TEXT NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
    PRIMARY KEY (a, b)
  ) STRICT;

  -- What an idea means, as 32-bit floats of length 1 together.
  CREATE TABLE vectors (
    node_id TEXT PRIMARY KEY REFERENCES nodes (id) ON DELETE CASCADE,
    vector BLOB NOT NULL
  ) STRICT;

  -- The title and notes of each node, under its rowid.
  CREATE VIRTUAL TABLE nodes_fts USING fts5 (text, tokenize='porter unicode61');
  CREATE TRIGGER nodes_removed AFTER DELETE ON nodes BEGIN
    DELETE FROM nodes_fts WHERE rowid = old.rowid;
  END;
  `,
  // Of the web page that an entry came from.
  "ALTER TABLE entries ADD COLUMN address TEXT;",
  `
  -- Ideas that belong together. Without a name, one is called like its first idea.
  CREATE TABLE topics (
    id TEXT PRIMARY KEY,
    space_id TEXT REFERENCES spaces (id) ON DELETE CASCADE,
    name TEXT,
    -- How many ideas it had when it was named, or 0.
    named_for INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE topic_nodes (
    node_id TEXT PRIMARY KEY REFERENCES nodes (id) ON DELETE CASCADE,
    topic_id TEXT NOT NULL REFERENCES topics (id) ON DELETE CASCADE,
    position INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX topic_nodes_by_topic ON topic_nodes (topic_id);
  -- What the topic of an idea is, as 32-bit floats of length 1 together.
  CREATE TABLE topic_vectors (
    node_id TEXT PRIMARY KEY REFERENCES nodes (id) ON DELETE CASCADE,
    vector BLOB NOT NULL
  ) STRICT;
  -- Topics now have places of their own, so everything is arranged once more.
  UPDATE nodes SET x = NULL, y = NULL, z = NULL;
  `,
  `
  -- What the person was talking about when an idea came up. It is empty if the
  -- model could not tell, and null if it was never asked.
  ALTER TABLE nodes ADD COLUMN about TEXT;
  -- Topics are found by that now, so the old names may no longer fit.
  UPDATE topics SET name = NULL, named_for = 0;
  `,
  `
  -- Which earlier ideas of its space an idea is alike. With thousands of ideas it
  -- takes a while to find out, so that happens only once.
  CREATE TABLE alike (
    -- Never used twice. An idea that is compared again gets a new one, and what
    -- others have saved about the old one no longer counts.
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    node_id TEXT NOT NULL UNIQUE REFERENCES nodes (id) ON DELETE CASCADE,
    -- Where it was compared. After a move, that has to happen again.
    space_id TEXT,
    -- The number of another idea, how alike they are, the next number, and so
    -- on, as 32-bit floats. Null if there are none.
    others BLOB
  ) STRICT;
  `,
  `
  -- Every time that the app looked something up for an idea. It stays when the
  -- idea goes, because it says what was sent to the web.
  CREATE TABLE looks (
    rowid INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    node_id TEXT REFERENCES nodes (id) ON DELETE SET NULL,
    space_id TEXT REFERENCES spaces (id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    -- What the idea said, to notice when it says something else.
    words TEXT NOT NULL,
    alone INTEGER NOT NULL,
    status TEXT NOT NULL,
    searches TEXT NOT NULL DEFAULT '[]',
    pages TEXT NOT NULL DEFAULT '[]',
    error TEXT,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX looks_by_node ON looks (node_id);
  CREATE INDEX looks_by_space ON looks (space_id);

  -- They are not notes, so that text from the web changes neither links nor topics.
  CREATE TABLE findings (
    rowid INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    node_id TEXT NOT NULL REFERENCES nodes (id) ON DELETE CASCADE,
    look_id TEXT NOT NULL REFERENCES looks (id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    sentence TEXT NOT NULL,
    title TEXT NOT NULL,
    address TEXT NOT NULL,
    -- The user took it out. It is kept, so that it is not added again.
    removed INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX findings_by_node ON findings (node_id);
  CREATE INDEX findings_by_look ON findings (look_id);

  -- The findings of each node, under its rowid. Only a search looks here.
  CREATE VIRTUAL TABLE findings_fts USING fts5 (text, tokenize='porter unicode61');
  CREATE TRIGGER nodes_removed_findings AFTER DELETE ON nodes BEGIN
    DELETE FROM findings_fts WHERE rowid = old.rowid;
  END;

  -- Spaces in which the app looks into new ideas by itself. '' is the overall graph.
  CREATE TABLE look_alone (space TEXT PRIMARY KEY) STRICT;
  `,
  `
  -- New ideas are looked into unless the user turned it off, so those spaces are
  -- kept instead. '' is the overall graph.
  CREATE TABLE look_off (space TEXT PRIMARY KEY) STRICT;
  DROP TABLE look_alone;
  `,
  `
  -- Every time that the app made something for an idea.
  CREATE TABLE jobs (
    rowid INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    node_id TEXT REFERENCES nodes (id) ON DELETE SET NULL,
    space_id TEXT REFERENCES spaces (id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    -- What the idea said, to notice when it says something else.
    words TEXT NOT NULL,
    wish TEXT NOT NULL,
    alone INTEGER NOT NULL,
    status TEXT NOT NULL,
    steps TEXT NOT NULL DEFAULT '[]',
    made_id TEXT REFERENCES nodes (id) ON DELETE SET NULL,
    put_back TEXT,
    error TEXT,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX jobs_by_node ON jobs (node_id);
  CREATE INDEX jobs_by_made ON jobs (made_id);
  CREATE INDEX jobs_by_space ON jobs (space_id);

  -- Where the user chose how much the app may make by itself. '' is the overall graph.
  CREATE TABLE making (
    space TEXT PRIMARY KEY,
    alone INTEGER NOT NULL,
    auto INTEGER NOT NULL
  ) STRICT;
  `,
  `
  -- Null for those from before this was kept.
  ALTER TABLE findings ADD COLUMN created_at INTEGER;

  -- When the user was here. There is only one row.
  CREATE TABLE visit (
    only INTEGER PRIMARY KEY CHECK (only = 1),
    -- When they came back after being away for a while, and when they had left
    -- before that. Null if they never were away for long.
    began_at INTEGER,
    since INTEGER,
    left_at INTEGER NOT NULL
  ) STRICT;
  -- Nothing says when they last used an older version, but their last dump comes close.
  INSERT INTO visit (only, left_at) SELECT 1, max(created_at) FROM entries HAVING count(*) > 0;

  -- Older ideas that were shown again, and the recent ones that they fit.
  CREATE TABLE brought_back (
    node_id TEXT PRIMARY KEY REFERENCES nodes (id) ON DELETE CASCADE,
    -- Null if it is gone. The older one still does not come back too soon.
    beside_id TEXT REFERENCES nodes (id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    position INTEGER NOT NULL,
    -- The began_at of that visit.
    at INTEGER NOT NULL
  ) STRICT;
  `,
];

/** What a look came to. */
export type LookResult = Pick<Look, "searches" | "pages"> & { findings: Omit<Finding, "id">[] };

/** An idea that a dump adds to the graph. */
export interface PlannedIdea {
  /** Only means something within one plan. */
  key: string;
  kind: NodeKind;
  title: string;
  notes: string[];
  due: string | null;
  /** Null if the model could not tell. */
  about: string | null;
  passages: { start: number; end: number }[];
  vector: Float32Array | null;
  /** The node that already holds this idea, which then grows instead. */
  sameAs: string | null;
  /** To a node, or to the key of another idea in the plan. */
  links: { to: string; reason: string }[];
}

export interface SavedTopic {
  id: string;
  name: string | null;
  /** How many ideas it had when it was named, or 0. */
  namedFor: number;
  nodeIds: string[];
}

export interface TopicToName {
  id: string;
  spaceId: SpaceId;
  titles: string[];
  /** What each of its ideas is about. */
  abouts: (string | null)[];
}

/** A link between an older idea and one that came up lately. */
export interface OldLink {
  id: string;
  beside: string;
  reason: string;
}

/** An idea of which nobody asked yet what it is about. */
export type AboutLess = Pick<GraphNode, "id" | "title"> & Pick<PlannedIdea, "passages">;

type Row = Record<string, SQLInputValue>;

/** What it takes to undo a move. */
interface Move {
  id: string;
  to: SpaceId;
  /** As they were before it. */
  nodes: Row[];
  edges: Row[];
}

const toSpace = (row: Row): Space => ({
  id: row.id as string,
  name: row.name as string,
  createdAt: row.created_at as number,
});

const toEntry = (row: Row): Entry => ({
  id: row.id as string,
  spaceId: row.space_id as SpaceId,
  kind: row.kind as EntryKind,
  text: row.text as string,
  source: row.source as string | null,
  address: row.address as string | null,
  status: row.status as EntryStatus,
  result: JSON.parse((row.result as string | null) ?? "null") as DumpResult | null,
  answer: row.answer as string,
  found: JSON.parse(row.found as string) as string[],
  error: row.error as string | null,
  createdAt: row.created_at as number,
});

const toEdge = (row: Row): GraphEdge => ({
  id: row.id as string,
  a: row.a as string,
  b: row.b as string,
  reason: row.reason as string,
  by: row.by as GraphEdge["by"],
});

const toNode = (row: Row): GraphNode => ({
  id: row.id as string,
  spaceId: row.space_id as SpaceId,
  kind: row.kind as NodeKind,
  title: row.title as string,
  about: (row.about as string | null) || null,
  address: row.address as string | null,
  notes: JSON.parse(row.notes as string) as GraphNode["notes"],
  findings: JSON.parse(row.findings as string) as GraphNode["findings"],
  done: row.done === 1,
  due: row.due as string | null,
  mentions: row.mentions as number,
  edited: row.edited === 1,
  place: row.x === null ? null : [row.x as number, row.y as number, row.z as number],
  createdAt: row.created_at as number,
  updatedAt: row.updated_at as number,
});

const toLook = (row: Row): Look => ({
  id: row.id as string,
  nodeId: row.node_id as string | null,
  title: row.title as string,
  status: row.status as LookStatus,
  alone: row.alone === 1,
  searches: JSON.parse(row.searches as string) as string[],
  pages: JSON.parse(row.pages as string) as Look["pages"],
  found: row.found as number,
  error: row.error as string | null,
  createdAt: row.created_at as number,
});

const toJob = (row: Row): Job => ({
  id: row.id as string,
  nodeId: row.node_id as string | null,
  title: row.title as string,
  wish: row.wish as string,
  status: row.status as JobStatus,
  alone: row.alone === 1,
  steps: JSON.parse(row.steps as string) as JobStep[],
  madeId: row.made_id as string | null,
  putBack: row.put_back as string | null,
  error: row.error as string | null,
  createdAt: row.created_at as number,
});

const toBytes = (vector: Float32Array) =>
  new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);

const toVector = ({ node_id, vector }: Row) => ({
  id: node_id as string,
  // Copied, because the bytes may not start where a float can.
  vector: new Float32Array(new Uint8Array(vector as Uint8Array).buffer),
});

const NODES = `
  SELECT nodes.*,
    (SELECT json_group_array(json_object('id', id, 'text', text))
      FROM (SELECT id, text FROM notes WHERE node_id = nodes.id ORDER BY position)) AS notes,
    (SELECT json_group_array(json_object('id', id, 'text', text, 'sentence', sentence, 'title', title,
        'address', address) ORDER BY rowid)
      FROM findings WHERE node_id = nodes.id AND removed = 0) AS findings,
    (SELECT COUNT(DISTINCT entry_id) FROM passages WHERE node_id = nodes.id) AS mentions,
    (SELECT address FROM entries WHERE id = nodes.entry_id AND nodes.kind = 'source') AS address
  FROM nodes`;

const LOOKS = `
  SELECT looks.*,
    (SELECT COUNT(*) FROM findings WHERE look_id = looks.id) AS found
  FROM looks LEFT JOIN nodes ON nodes.id = looks.node_id`;
/** An idea may have moved since. */
const LOOKS_SPACE = "CASE WHEN nodes.id IS NULL THEN looks.space_id ELSE nodes.space_id END";

const JOBS = "SELECT jobs.* FROM jobs LEFT JOIN nodes ON nodes.id = jobs.node_id";
const JOBS_SPACE = "CASE WHEN nodes.id IS NULL THEN jobs.space_id ELSE nodes.space_id END";

/** Ideas of a space whose topic was read. Those that were compared in it have a number. */
const COMPARED = `
  FROM nodes JOIN topic_vectors ON topic_vectors.node_id = nodes.id
  LEFT JOIN alike ON alike.node_id = nodes.id AND alike.space_id IS nodes.space_id
  WHERE nodes.space_id IS ?`;

const inOrder = (one: string, other: string): [string, string] =>
  one < other ? [one, other] : [other, one];

/** Everything that is saved: spaces, what was put into them, and their graphs. */
export class BrainStore {
  private readonly db: DatabaseSync;
  private lastMove: Move | null = null;

  constructor(path: string) {
    const isNew = path === ":memory:" || !existsSync(path);
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON");
    const [{ user_version: version }] = this.db.prepare("PRAGMA user_version").all() as [
      { user_version: number },
    ];
    if (version > MIGRATIONS.length) {
      this.db.close();
      throw new Error("Your ideas were saved by a newer version of this app.");
    }
    if (version < MIGRATIONS.length) {
      if (!isNew) {
        // Everything has to be in the main file before it is copied.
        this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
        copyFileSync(path, `${path}.version-${version}`);
      }
      this.together(() => {
        for (const migration of MIGRATIONS.slice(version)) this.db.exec(migration);
        this.db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
      });
    }
    // The app closed while these were going on. A dump only changes the graph
    // at the very end, so it can simply be done again. Nobody waits for the
    // answer to an old question.
    this.run("UPDATE entries SET status = 'waiting' WHERE status = 'working' AND kind = 'dump'");
    this.run(
      "UPDATE entries SET status = 'stopped' WHERE status IN ('waiting', 'working') AND kind = 'question'",
    );
    this.run("UPDATE looks SET status = 'waiting' WHERE status = 'working'");
    this.run("UPDATE jobs SET status = 'waiting' WHERE status = 'working'");
  }

  close(): void {
    this.db.close();
  }

  private run(sql: string, ...values: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...values).changes);
  }

  private get(sql: string, ...values: SQLInputValue[]): Row | undefined {
    return this.db.prepare(sql).get(...values);
  }

  private all(sql: string, ...values: SQLInputValue[]): Row[] {
    return this.db.prepare(sql).all(...values);
  }

  /** All of it is saved, or nothing. */
  together<T>(change: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = change();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  // ── spaces ──────────────────────────────────────────

  listSpaces(): Space[] {
    return this.all("SELECT * FROM spaces ORDER BY created_at, rowid").map(toSpace);
  }

  getSpace(id: string): Space | null {
    const row = this.get("SELECT * FROM spaces WHERE id = ?", id);
    return row ? toSpace(row) : null;
  }

  createSpace(name: string): Space {
    const space = { id: randomUUID(), name, createdAt: Date.now() };
    this.run(
      "INSERT INTO spaces (id, name, created_at) VALUES (?, ?, ?)",
      space.id,
      name,
      space.createdAt,
    );
    return space;
  }

  renameSpace(id: string, name: string): void {
    this.run("UPDATE spaces SET name = ? WHERE id = ?", name, id);
  }

  /** Its ideas and entries go to the overall graph. */
  deleteSpace(id: string): void {
    this.run("DELETE FROM look_off WHERE space = ?", id);
    this.run("DELETE FROM making WHERE space = ?", id);
    this.run("DELETE FROM spaces WHERE id = ?", id);
  }

  // ── entries ─────────────────────────────────────────

  addEntry(
    kind: EntryKind,
    spaceId: SpaceId,
    text: string,
    source: string | null = null,
    address: string | null = null,
  ): Entry {
    const id = randomUUID();
    this.run(
      `INSERT INTO entries (id, space_id, kind, text, source, address, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'waiting', ?)`,
      id,
      spaceId,
      kind,
      text,
      source,
      address,
      Date.now(),
    );
    return this.getEntry(id)!;
  }

  getEntry(id: string): Entry | null {
    const row = this.get("SELECT * FROM entries WHERE id = ?", id);
    return row ? toEntry(row) : null;
  }

  listEntries(spaceId: SpaceId): Entry[] {
    return this.all("SELECT * FROM entries WHERE space_id IS ? ORDER BY rowid", spaceId).map(
      toEntry,
    );
  }

  /** The oldest that is still waiting. */
  nextEntry(kind: EntryKind): Entry | null {
    const row = this.get(
      "SELECT * FROM entries WHERE status = 'waiting' AND kind = ? ORDER BY rowid LIMIT 1",
      kind,
    );
    return row ? toEntry(row) : null;
  }

  saveEntry({ id, status, result, answer, found, error }: Entry): void {
    this.run(
      "UPDATE entries SET status = ?, result = ?, answer = ?, found = ?, error = ? WHERE id = ?",
      status,
      result && JSON.stringify(result),
      answer,
      JSON.stringify(found),
      error,
      id,
    );
  }

  // ── the graph ───────────────────────────────────────

  getGraph(spaceId: SpaceId): Graph {
    const nodes = this.all(`${NODES} WHERE space_id IS ? ORDER BY nodes.rowid`, spaceId).map(
      toNode,
    );
    const titles = new Map(nodes.map(({ id, title }) => [id, title]));
    return {
      nodes,
      topics: this.getTopics(spaceId).map(({ id, name, nodeIds }) => ({
        id,
        name: name ?? titles.get(nodeIds[0]!)!,
        nodeIds,
      })),
      edges: this.all(
        "SELECT edges.* FROM edges JOIN nodes ON nodes.id = edges.a WHERE nodes.space_id IS ? ORDER BY edges.rowid",
        spaceId,
      ).map(toEdge),
    };
  }

  getNode(id: string): GraphNode | null {
    const row = this.get(`${NODES} WHERE id = ?`, id);
    return row ? toNode(row) : null;
  }

  /** In the order of the IDs. Those that are gone are left out. */
  getNodes(ids: string[]): GraphNode[] {
    return ids.flatMap((id) => this.getNode(id) ?? []);
  }

  getPassages(nodeId: string): Passage[] {
    return this.all(
      `SELECT passages.*, entries.text FROM passages JOIN entries ON entries.id = entry_id
       WHERE node_id = ? ORDER BY entries.rowid, start`,
      nodeId,
    ).map((row) => {
      const [start, end] = [row.start as number, row.end as number];
      const text = (row.text as string).slice(start, end);
      return { entryId: row.entry_id as string, start, end, text };
    });
  }

  /**
   * Add the ideas of a dump, all at once. The user may have changed the graph
   * since the plan was made, so anything that no longer fits is left out.
   */
  applyDump(entryId: string, ideas: PlannedIdea[]): DumpResult {
    return this.together(() => {
      const entry = this.getEntry(entryId);
      if (!entry) throw new Error("That dump no longer exists.");
      const result: DumpResult = { added: 0, grown: 0, links: 0 };
      const ids = new Map<string, string>();
      const now = Date.now();
      for (const idea of ideas) {
        const same = idea.sameAs === null ? null : this.getNode(idea.sameAs);
        const grows = same && !same.edited && same.spaceId === entry.spaceId;
        const id = grows ? same.id : randomUUID();
        ids.set(idea.key, id);
        if (grows) {
          result.grown++;
          this.run("UPDATE nodes SET updated_at = ? WHERE id = ?", now, id);
          if (idea.due && !same.due)
            this.run("UPDATE nodes SET due = ? WHERE id = ?", idea.due, id);
          if (idea.about && !same.about) this.setAbout(id, idea.about);
        } else {
          result.added++;
          this.run(
            `INSERT INTO nodes (id, space_id, entry_id, kind, title, due, about, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            id,
            entry.spaceId,
            entryId,
            idea.kind,
            idea.title,
            idea.due,
            idea.about ?? "",
            now,
            now,
          );
        }
        const known = new Set(
          same && grows ? same.notes.map(({ text }) => text.toLowerCase()) : [],
        );
        let position = known.size;
        for (const text of idea.notes) {
          if (known.has(text.toLowerCase())) continue;
          this.addNote(id, entryId, position++, text);
        }
        for (const { start, end } of idea.passages) {
          this.run("INSERT OR IGNORE INTO passages VALUES (?, ?, ?, ?)", id, entryId, start, end);
        }
        if (idea.vector && !grows) this.saveVector(id, idea.vector);
        this.index(id);
      }
      for (const idea of ideas) {
        for (const { to, reason } of idea.links) {
          const from = ids.get(idea.key)!;
          if (this.link(from, ids.get(to) ?? to, reason, "model", entryId)) result.links++;
        }
      }
      return result;
    });
  }

  /** Returns how many of its ideas stay in the graph. */
  undoDump(entryId: string): number {
    return this.together(() => {
      this.run("DELETE FROM edges WHERE entry_id = ? AND by = 'model'", entryId);
      const touched = this.all(
        `SELECT DISTINCT nodes.id FROM nodes LEFT JOIN passages ON node_id = nodes.id
         WHERE nodes.edited = 0 AND (nodes.entry_id = ?1 OR passages.entry_id = ?1)`,
        entryId,
      ).map((row) => row.id as string);
      for (const id of touched) {
        this.run("DELETE FROM passages WHERE node_id = ? AND entry_id = ?", id, entryId);
        this.run("DELETE FROM notes WHERE node_id = ? AND entry_id = ?", id, entryId);
      }
      // An idea that came up in another dump as well belongs to that one, too.
      this.run(
        `DELETE FROM nodes WHERE entry_id = ? AND edited = 0
         AND NOT EXISTS (SELECT 1 FROM passages WHERE node_id = nodes.id)`,
        entryId,
      );
      for (const id of touched) this.index(id);
      this.run("UPDATE entries SET status = 'undone', result = NULL WHERE id = ?", entryId);
      return Number(this.get("SELECT COUNT(*) AS n FROM nodes WHERE entry_id = ?", entryId)!.n);
    });
  }

  /** What the user changes is theirs. The model does not touch it again. */
  updateNode(id: string, { kind, title, notes, done, due }: NodeChanges): void {
    this.together(() => {
      if (!this.getNode(id)) throw new Error("That idea no longer exists.");
      if (done !== undefined) this.run("UPDATE nodes SET done = ? WHERE id = ?", Number(done), id);
      if (due !== undefined) this.run("UPDATE nodes SET due = ? WHERE id = ?", due, id);
      if (kind !== undefined) this.run("UPDATE nodes SET kind = ? WHERE id = ?", kind, id);
      if (title !== undefined) this.run("UPDATE nodes SET title = ? WHERE id = ?", title, id);
      if (notes !== undefined) {
        const before = new Map(
          this.all("SELECT * FROM notes WHERE node_id = ?", id).map((row) => [row.id, row]),
        );
        this.run("DELETE FROM notes WHERE node_id = ?", id);
        notes.forEach((note, position) => {
          const old = note.id === undefined ? undefined : before.get(note.id);
          const entryId = old?.text === note.text ? (old.entry_id as string | null) : null;
          this.addNote(id, entryId, position, note.text, old && note.id);
        });
      }
      const rewritten = kind !== undefined || title !== undefined || notes !== undefined;
      this.run(
        "UPDATE nodes SET updated_at = ?, edited = MAX(edited, ?) WHERE id = ?",
        Date.now(),
        Number(rewritten || due !== undefined),
        id,
      );
      if (title !== undefined || notes !== undefined) {
        this.forgetMeaning(id);
      }
    });
  }

  deleteNode(id: string): void {
    this.run("DELETE FROM nodes WHERE id = ?", id);
  }

  addEdge(one: string, other: string, reason: string): boolean {
    return this.together(() => {
      const [a, b] = inOrder(one, other);
      this.run("DELETE FROM rejected WHERE a = ? AND b = ?", a, b);
      return this.link(a, b, reason, "user", null);
    });
  }

  /** From the model, unless the idea has moved again. Returns how many there are now that were not there before. */
  addLinks(id: string, spaceId: SpaceId, links: { to: string; reason: string }[]): number {
    return this.together(() => {
      if (this.getNode(id)?.spaceId !== spaceId) return 0;
      return links.filter(({ to, reason }) => this.link(id, to, reason, "model", null)).length;
    });
  }

  /** Returns the space it was in, or undefined if there is no such link. */
  deleteEdge(id: string): SpaceId | undefined {
    return this.together(() => {
      const edge = this.get("SELECT * FROM edges WHERE id = ?", id);
      if (!edge) return undefined;
      this.run("DELETE FROM edges WHERE id = ?", id);
      this.run("INSERT OR IGNORE INTO rejected VALUES (?, ?)", edge.a!, edge.b!);
      return this.getNode(edge.a as string)?.spaceId;
    });
  }

  /** Links to ideas that stay behind are dropped. Also returns the spaces they left. */
  moveNodes(ids: string[], spaceId: SpaceId): Moved & { left: Set<SpaceId> } {
    return this.together(() => {
      const nodes = [...new Set(ids)].flatMap((id): Row[] => {
        const row = this.get("SELECT * FROM nodes WHERE id = ? AND space_id IS NOT ?", id, spaceId);
        return row ? [row] : [];
      });
      for (const { id } of nodes) {
        this.run(
          "UPDATE nodes SET space_id = ?, x = NULL, y = NULL, z = NULL WHERE id = ?",
          spaceId,
          id!,
        );
      }
      const move = { id: randomUUID(), to: spaceId, nodes, edges: this.cutBetweenSpaces() };
      this.lastMove = move;
      return {
        id: move.id,
        ideas: nodes.length,
        links: move.edges.length,
        left: new Set(nodes.map((node) => node.space_id as SpaceId)),
      };
    });
  }

  /**
   * Leaves out what was deleted or moved again in the meantime. Returns the
   * spaces that changed.
   */
  undoMove(id: string): Set<SpaceId> {
    const move = this.lastMove;
    if (move?.id !== id) throw new Error("This move can’t be undone any more.");
    return this.together(() => {
      this.lastMove = null;
      const changed = new Set([move.to]);
      for (const { id, space_id, x, y, z } of move.nodes) {
        const from = space_id as SpaceId;
        const home = from && this.getSpace(from) ? from : null;
        this.run(
          "UPDATE nodes SET space_id = ?, x = ?, y = ?, z = ? WHERE id = ? AND space_id IS ?",
          home,
          x!,
          y!,
          z!,
          id!,
          move.to,
        );
        changed.add(home);
      }
      for (const { a, b, reason, by, entry_id } of move.edges) {
        this.link(
          a as string,
          b as string,
          reason as string,
          by as GraphEdge["by"],
          entry_id as string | null,
        );
      }
      this.cutBetweenSpaces();
      return changed;
    });
  }

  countDue(day: string): { spaceId: SpaceId; count: number }[] {
    return this.all(
      `SELECT space_id, COUNT(*) AS count FROM nodes
       WHERE kind = 'todo' AND done = 0 AND due <= ? GROUP BY space_id`,
      day,
    ).map((row) => ({ spaceId: row.space_id as SpaceId, count: row.count as number }));
  }

  // ── topics ──────────────────────────────────────────

  saveTopicVector(nodeId: string, vector: Float32Array): void {
    this.run("INSERT OR REPLACE INTO topic_vectors VALUES (?, ?)", nodeId, toBytes(vector));
    this.run("DELETE FROM alike WHERE node_id = ?", nodeId);
  }

  /** Null if the idea has left the space. */
  getTopicVector(nodeId: string, spaceId: SpaceId): Float32Array | null {
    const row = this.get(
      `SELECT node_id, vector FROM topic_vectors JOIN nodes ON nodes.id = node_id
       WHERE node_id = ? AND nodes.space_id IS ?`,
      nodeId,
      spaceId,
    );
    return row ? toVector(row).vector : null;
  }

  /** IDs of the ideas in a space that have yet to be compared with the others. */
  listNotCompared(spaceId: SpaceId): string[] {
    return this.all(
      `SELECT nodes.id ${COMPARED} AND number IS NULL ORDER BY nodes.rowid`,
      spaceId,
    ).map(({ id }) => id as string);
  }

  /** What the ideas that were compared are about, by the number that they got. */
  listCompared(spaceId: SpaceId): { number: number; vector: Float32Array }[] {
    return this.all(
      `SELECT nodes.id AS node_id, number, vector ${COMPARED} AND number IS NOT NULL`,
      spaceId,
    ).map((row) => ({ number: row.number as number, vector: toVector(row).vector }));
  }

  /** Returns the number that the idea has from now on. */
  saveAlike(nodeId: string, spaceId: SpaceId, others: Float32Array): number {
    const sql = "INSERT OR REPLACE INTO alike (node_id, space_id, others) VALUES (?, ?, ?)";
    return this.get(`${sql} RETURNING number`, nodeId, spaceId, toBytes(others))!.number as number;
  }

  getAlike(spaceId: SpaceId): { id: string; number: number; others: Float32Array }[] {
    return this.all(
      `SELECT nodes.id AS node_id, number, others AS vector ${COMPARED} AND number IS NOT NULL
       ORDER BY nodes.rowid`,
      spaceId,
    ).map((row) => {
      const { id, vector: others } = toVector(row);
      return { id, number: row.number as number, others };
    });
  }

  withoutTopicVector(limit: number): GraphNode[] {
    return this.all(
      `${NODES} WHERE kind != 'source' AND id NOT IN (SELECT node_id FROM topic_vectors) LIMIT ?`,
      limit,
    ).map(toNode);
  }

  /** The largest first. Ideas that have left the space are left out. */
  getTopics(spaceId: SpaceId): SavedTopic[] {
    return this.all(
      `SELECT topics.*, json_group_array(node_id ORDER BY position) AS ids
       FROM topics JOIN topic_nodes ON topic_id = topics.id JOIN nodes ON nodes.id = node_id
       WHERE topics.space_id IS ? AND nodes.space_id IS topics.space_id
       GROUP BY topics.id ORDER BY COUNT(*) DESC, topics.rowid`,
      spaceId,
    ).map((row) => ({
      id: row.id as string,
      name: row.name as string | null,
      namedFor: row.named_for as number,
      nodeIds: JSON.parse(row.ids as string) as string[],
    }));
  }

  /** In place of those that the space had. */
  saveTopics(spaceId: SpaceId, topics: SavedTopic[]): void {
    this.together(() => {
      this.run("DELETE FROM topics WHERE space_id IS ?", spaceId);
      for (const { id, name, namedFor, nodeIds } of topics) {
        this.run("INSERT INTO topics VALUES (?, ?, ?, ?)", id, spaceId, name, namedFor);
        // By now, some may be gone or in another space.
        this.run(
          `INSERT OR REPLACE INTO topic_nodes
           SELECT nodes.id, ?, key FROM json_each(?) CROSS JOIN nodes ON nodes.id = value
           WHERE nodes.space_id IS ?`,
          id,
          JSON.stringify(nodeIds),
          spaceId,
        );
      }
    });
  }

  /** One that has at least so many ideas and no name, or that has doubled since it got one. */
  topicToName(from: number): TopicToName | null {
    const row = this.get(
      `SELECT topics.id, topics.space_id, json_group_array(title ORDER BY position) AS titles,
         json_group_array(about ORDER BY position) AS abouts
       FROM topics JOIN topic_nodes ON topic_id = topics.id JOIN nodes ON nodes.id = node_id
       WHERE nodes.space_id IS topics.space_id
       GROUP BY topics.id HAVING COUNT(*) >= MAX(?, 2 * named_for)
       ORDER BY COUNT(*) DESC LIMIT 1`,
      from,
    );
    return (
      (row && {
        id: row.id as string,
        spaceId: row.space_id as SpaceId,
        titles: JSON.parse(row.titles as string) as string[],
        abouts: JSON.parse(row.abouts as string) as (string | null)[],
      }) ??
      null
    );
  }

  /**
   * A name that another topic of the space has says nothing, so it is not taken.
   * Returns whether the topic has a name now.
   */
  nameTopic(id: string, name: string | null, namedFor: number): boolean {
    this.run(
      `UPDATE topics SET named_for = ?1, name = CASE WHEN EXISTS (
         SELECT 1 FROM topics AS other
         WHERE other.id != ?2 AND other.space_id IS topics.space_id AND lower(other.name) = lower(?3)
       ) THEN NULL ELSE ?3 END WHERE id = ?2`,
      namedFor,
      id,
      name,
    );
    return !!this.get("SELECT name FROM topics WHERE id = ?", id)?.name;
  }

  savePlaces(places: Record<string, [number, number, number]>): void {
    this.together(() => {
      for (const [id, [x, y, z]] of Object.entries(places)) {
        this.run("UPDATE nodes SET x = ?, y = ?, z = ? WHERE id = ?", x, y, z, id);
      }
    });
  }

  // ── what ideas are about ────────────────────────────

  /**
   * A dump from before the app asked for this, with its ideas. Dumps that came
   * later have it from the start.
   */
  dumpWithoutAbouts(): { text: string; ideas: AboutLess[] } | null {
    const entry = this.get(
      `SELECT entries.id, text FROM entries JOIN nodes ON entry_id = entries.id
       WHERE about IS NULL AND nodes.kind != 'source' ORDER BY entries.rowid DESC LIMIT 1`,
    );
    if (!entry) return null;
    const ideas = this.all(
      "SELECT id, title FROM nodes WHERE entry_id = ? AND about IS NULL AND kind != 'source'",
      entry.id!,
    ).map((row) => {
      const id = row.id as string;
      const passages = this.getPassages(id).filter(({ entryId }) => entryId === entry.id);
      return { id, title: row.title as string, passages };
    });
    return { text: entry.text as string, ideas };
  }

  saveAbouts(abouts: { id: string; about: string | null }[]): void {
    this.together(() => {
      for (const { id, about } of abouts) this.setAbout(id, about ?? "");
    });
  }

  // ── looking things up ───────────────────────────────

  looksAlone(spaceId: SpaceId): boolean {
    return !this.get("SELECT 1 FROM look_off WHERE space = ?", spaceId ?? "");
  }

  /** Turned off, it also forgets what it was going to look into. */
  setLookAlone(spaceId: SpaceId, on: boolean): void {
    const space = spaceId ?? "";
    if (on) {
      this.run("DELETE FROM look_off WHERE space = ?", space);
      return;
    }
    this.run("INSERT OR IGNORE INTO look_off VALUES (?)", space);
    this.run(
      `DELETE FROM looks WHERE status = 'waiting' AND alone = 1 AND id IN
         (SELECT looks.id FROM looks LEFT JOIN nodes ON nodes.id = looks.node_id
          WHERE ${LOOKS_SPACE} IS ?)`,
      spaceId,
    );
  }

  /** Ideas that a dump added or added to. Each comes once, until it says something else. */
  addLooksFor(entryId: string, wordsOf: (node: GraphNode) => string): number {
    return this.together(() => {
      const ids = this.all("SELECT DISTINCT node_id FROM passages WHERE entry_id = ?", entryId);
      const nodes = this.getNodes(ids.map(({ node_id }) => node_id as string));
      return nodes.filter((node) => {
        const last = this.get(
          "SELECT words FROM looks WHERE node_id = ? ORDER BY rowid DESC LIMIT 1",
          node.id,
        );
        if (last?.words === wordsOf(node)) return false;
        this.addLook(node, wordsOf(node), true);
        return true;
      }).length;
    });
  }

  /** Does nothing if the idea is waiting for one already. */
  addLook({ id, spaceId, title }: GraphNode, words: string, alone: boolean): void {
    // Those that the user asks for do not wait behind the others.
    this.run("DELETE FROM looks WHERE node_id = ? AND status = 'waiting'", id);
    this.run(
      `INSERT INTO looks (id, node_id, space_id, title, words, alone, status, created_at)
       SELECT ?, ?, ?, ?, ?, ?, 'waiting', ?
       WHERE NOT EXISTS (SELECT 1 FROM looks WHERE node_id = ? AND status = 'working')`,
      randomUUID(),
      id,
      spaceId,
      title,
      words,
      Number(alone),
      Date.now(),
      id,
    );
  }

  /** What was found for an idea, also what the user took out since. */
  knownFor(nodeId: string): string[] {
    const rows = this.all("SELECT text FROM findings WHERE node_id = ? ORDER BY rowid", nodeId);
    return rows.map(({ text }) => text as string);
  }

  getLook(id: string): Look | null {
    const row = this.get(`${LOOKS} WHERE looks.id = ?`, id);
    return row ? toLook(row) : null;
  }

  /** The newest first. */
  listLooks(spaceId: SpaceId, limit = 200): Look[] {
    return this.all(
      `${LOOKS} WHERE ${LOOKS_SPACE} IS ? ORDER BY looks.rowid DESC LIMIT ?`,
      spaceId,
      limit,
    ).map(toLook);
  }

  /** What the user asked for comes first, and then the oldest. */
  nextLook(): Look | null {
    // Their idea was taken out before its turn came.
    this.run("DELETE FROM looks WHERE status = 'waiting' AND node_id IS NULL");
    const row = this.get(
      `${LOOKS} WHERE looks.status = 'waiting' ORDER BY looks.alone, looks.rowid LIMIT 1`,
    );
    return row ? toLook(row) : null;
  }

  setLook(id: string, status: LookStatus, error: string | null = null): void {
    this.run("UPDATE looks SET status = ?, error = ? WHERE id = ?", status, error, id);
  }

  /** Written down before they are sent, so that the log never leaves one out. */
  saveSearches(id: string, searches: string[]): void {
    this.run("UPDATE looks SET searches = ? WHERE id = ?", JSON.stringify(searches), id);
  }

  finishLook(id: string, { searches, pages, findings }: LookResult): void {
    this.together(() => {
      const nodeId = this.getLook(id)?.nodeId;
      this.run(
        "UPDATE looks SET status = 'done', error = NULL, searches = ?, pages = ? WHERE id = ?",
        JSON.stringify(searches),
        JSON.stringify(pages),
        id,
      );
      if (!nodeId) return;
      for (const { text, sentence, title, address } of findings) {
        // Also not if the user took it out.
        this.run(
          `INSERT INTO findings (id, node_id, look_id, text, sentence, title, address, created_at)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
           WHERE NOT EXISTS (SELECT 1 FROM findings WHERE node_id = ?2 AND sentence = ?5)`,
          randomUUID(),
          nodeId,
          id,
          text,
          sentence,
          title,
          address,
          Date.now(),
        );
      }
      this.indexFindings(nodeId);
    });
  }

  /** Returns the idea that it was about, or null if that is gone. */
  undoLook(id: string): GraphNode | null {
    return this.together(() => {
      this.run("UPDATE findings SET removed = 1 WHERE look_id = ?", id);
      this.run("UPDATE looks SET status = 'undone' WHERE id = ? AND status = 'done'", id);
      const nodeId = this.getLook(id)?.nodeId;
      if (nodeId) this.indexFindings(nodeId);
      return nodeId ? this.getNode(nodeId) : null;
    });
  }

  deleteFinding(id: string): GraphNode | null {
    return this.together(() => {
      const row = this.get("UPDATE findings SET removed = 1 WHERE id = ? RETURNING node_id", id);
      if (!row) return null;
      this.indexFindings(row.node_id as string);
      return this.getNode(row.node_id as string);
    });
  }

  // ── making things ───────────────────────────────────

  getMaking(spaceId: SpaceId): { alone: boolean; auto: boolean } {
    const row = this.get("SELECT * FROM making WHERE space = ?", spaceId ?? "");
    return { alone: row?.alone !== 0, auto: row?.auto !== 0 };
  }

  /** If it no longer works by itself, it also forgets what it was going to make. */
  setMaking(spaceId: SpaceId, { alone, auto }: { alone: boolean; auto: boolean }): void {
    this.run(
      "INSERT OR REPLACE INTO making (space, alone, auto) VALUES (?, ?, ?)",
      spaceId ?? "",
      Number(alone),
      Number(auto),
    );
    if (alone) return;
    this.run(
      `DELETE FROM jobs WHERE status = 'waiting' AND alone = 1 AND steps = '[]' AND id IN
         (SELECT jobs.id FROM jobs LEFT JOIN nodes ON nodes.id = jobs.node_id
          WHERE ${JOBS_SPACE} IS ?)`,
      spaceId,
    );
  }

  /** Ideas that a dump added or added to. Each comes once, until it says something else. */
  addJobsFor(entryId: string, wordsOf: (node: GraphNode) => string): number {
    return this.together(() => {
      const ids = this.all("SELECT DISTINCT node_id FROM passages WHERE entry_id = ?", entryId);
      const nodes = this.getNodes(ids.map(({ node_id }) => node_id as string));
      return nodes.filter((node) => {
        const last = this.get(
          "SELECT words FROM jobs WHERE node_id = ? ORDER BY rowid DESC LIMIT 1",
          node.id,
        );
        if (last?.words === wordsOf(node)) return false;
        return this.addJob(node, wordsOf(node), "", true);
      }).length;
    });
  }

  /** False if something is being made for the idea already. */
  addJob({ id, spaceId, title }: GraphNode, words: string, wish: string, alone: boolean): boolean {
    this.run("DELETE FROM jobs WHERE node_id = ? AND status = 'waiting' AND steps = '[]'", id);
    return (
      this.run(
        `INSERT INTO jobs (id, node_id, space_id, title, words, wish, alone, status, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, 'waiting', ?
         WHERE NOT EXISTS (SELECT 1 FROM jobs
           WHERE node_id = ? AND status IN ('waiting', 'working', 'asking'))`,
        randomUUID(),
        id,
        spaceId,
        title,
        words,
        wish,
        Number(alone),
        Date.now(),
        id,
      ) > 0
    );
  }

  getJob(id: string): Job | null {
    const row = this.get(`${JOBS} WHERE jobs.id = ?`, id);
    return row ? toJob(row) : null;
  }

  /** The newest first. */
  listJobs(spaceId: SpaceId, limit = 100): Job[] {
    return this.all(
      `${JOBS} WHERE ${JOBS_SPACE} IS ? ORDER BY jobs.rowid DESC LIMIT ?`,
      spaceId,
      limit,
    ).map(toJob);
  }

  /**
   * What the app begins by itself can wait until the idea was looked up, because
   * it may use what was found. One that was begun comes first, then what the user asked for, and then the oldest.
   */
  nextJob(afterResearch: boolean): Job | null {
    // Their idea was taken out before they could go on.
    this.run(
      "UPDATE jobs SET status = 'stopped' WHERE status IN ('waiting', 'asking') AND node_id IS NULL",
    );
    const row = this.get(
      `${JOBS} WHERE jobs.status = 'waiting' AND NOT (? AND jobs.alone = 1 AND jobs.steps = '[]' AND
         EXISTS (SELECT 1 FROM looks WHERE looks.node_id = jobs.node_id
           AND looks.status IN ('waiting', 'working')))
       ORDER BY jobs.steps = '[]', jobs.alone, jobs.rowid LIMIT 1`,
      Number(afterResearch),
    );
    return row ? toJob(row) : null;
  }

  saveJob({ id, status, steps, putBack, error }: Job): void {
    this.run(
      "UPDATE jobs SET status = ?, steps = ?, put_back = ?, error = ? WHERE id = ?",
      status,
      JSON.stringify(steps),
      putBack,
      error,
      id,
    );
  }

  /** Not worth anything, so nobody has to hear about it. */
  deleteJob(id: string): void {
    this.run("DELETE FROM jobs WHERE id = ?", id);
  }

  /** What was made becomes an idea of its own, beside the one that it is for. */
  finishJob(id: string, { title, result, left }: Made): void {
    this.together(() => {
      this.run("UPDATE jobs SET status = 'done', error = NULL WHERE id = ?", id);
      const nodeId = this.getJob(id)?.nodeId;
      const node = nodeId && this.getNode(nodeId);
      if (!node) return;
      const madeId = randomUUID();
      const now = Date.now();
      this.run(
        `INSERT INTO nodes (id, space_id, kind, title, about, created_at, updated_at)
         VALUES (?, ?, 'made', ?, ?, ?, ?)`,
        madeId,
        node.spaceId,
        title,
        node.about ?? "",
        now,
        now,
      );
      this.addNote(madeId, null, 0, result);
      left.forEach((text, index) => {
        this.addNote(madeId, null, index + 1, `Still to do: ${text}`);
      });
      this.index(madeId);
      this.link(node.id, madeId, "made for this idea", "model", null);
      this.run("UPDATE jobs SET made_id = ? WHERE id = ?", madeId, id);
    });
  }

  undoJob(id: string): void {
    this.together(() => {
      this.run("DELETE FROM nodes WHERE id = (SELECT made_id FROM jobs WHERE id = ?)", id);
      this.run("UPDATE jobs SET status = 'undone', put_back = NULL WHERE id = ?", id);
    });
  }

  /** From a file or a web page, and so in words that are not the user's. */
  isFromElsewhere(nodeId: string): boolean {
    return !!this.get(
      `SELECT 1 FROM passages JOIN entries ON entries.id = entry_id
       WHERE node_id = ? AND (source IS NOT NULL OR address IS NOT NULL)`,
      nodeId,
    );
  }

  // ── since the last visit ────────────────────────────

  getVisit(): { at: number; since: number } | null {
    const row = this.get("SELECT * FROM visit WHERE began_at IS NOT NULL");
    return row ? { at: row.began_at as number, since: row.since as number } : null;
  }

  /** Returns whether they were away for at least so long. */
  arrive(now: number, away: number): boolean {
    const isBack =
      this.run(
        "UPDATE visit SET began_at = ?1, since = left_at WHERE left_at <= ?1 - ?2",
        now,
        away,
      ) > 0;
    this.leave(now);
    return isBack;
  }

  leave(now: number): void {
    this.run(
      "INSERT INTO visit (only, left_at) VALUES (1, ?1) ON CONFLICT DO UPDATE SET left_at = ?1",
      now,
    );
  }

  /**
   * Links that the model drew between ideas from the last dumps and older ones.
   * Those that the user drew are no news to them. An idea from a file or a web
   * page is somebody else's, so it does not come back.
   */
  listOldLinks(lately: number, shownBefore: number): OldLink[] {
    return this.all(
      `WITH last AS (SELECT max(created_at) - ?1 AS start FROM entries
         WHERE kind = 'dump' AND status = 'done'),
       recent AS (SELECT DISTINCT node_id FROM passages JOIN entries ON entries.id = entry_id
         WHERE created_at >= (SELECT start FROM last)),
       pairs AS (
         SELECT a AS id, b AS beside, reason FROM edges WHERE by = 'model' AND b IN recent
         UNION ALL
         SELECT b, a, reason FROM edges WHERE by = 'model' AND a IN recent)
       SELECT pairs.* FROM pairs JOIN nodes ON nodes.id = pairs.id
       WHERE updated_at < (SELECT start FROM last)
         AND kind IN ('idea', 'question', 'todo') AND done = 0
         AND NOT EXISTS (SELECT 1 FROM brought_back WHERE node_id = nodes.id AND at > ?2)
         AND NOT EXISTS (SELECT 1 FROM entries WHERE id = nodes.entry_id AND source IS NOT NULL)
       ORDER BY nodes.rowid`,
      lately,
      shownBefore,
    ) as unknown as OldLink[];
  }

  saveBroughtBack(at: number, links: OldLink[]): void {
    this.together(() => {
      links.forEach(({ id, beside, reason }, position) => {
        this.run(
          `INSERT OR REPLACE INTO brought_back (node_id, beside_id, reason, position, at)
           VALUES (?, ?, ?, ?, ?)`,
          id,
          beside,
          reason,
          position,
          at,
        );
      });
    });
  }

  /** Those of one visit, best first. */
  listBroughtBack(at: number): OldLink[] {
    return this.all(
      `SELECT node_id AS id, beside_id AS beside, reason FROM brought_back
       WHERE at = ? AND beside_id IS NOT NULL ORDER BY position`,
      at,
    ) as unknown as OldLink[];
  }

  /** Ideas with something from the web that is newer than this, the newest first. */
  listFoundSince(since: number): { id: string; findings: string[] }[] {
    return this.all(
      `SELECT node_id, json_group_array(id) AS findings FROM findings
       WHERE created_at > ? AND removed = 0 GROUP BY node_id ORDER BY max(created_at) DESC`,
      since,
    ).map((row) => ({
      id: row.node_id as string,
      findings: JSON.parse(row.findings as string) as string[],
    }));
  }

  /** What was made since then, the newest first, and the idea that it is for. */
  listMadeSince(since: number): { id: string; madeFor: string | null }[] {
    return this.all(
      `SELECT nodes.id, jobs.node_id AS madeFor FROM jobs JOIN nodes ON nodes.id = made_id
       WHERE nodes.created_at > ? ORDER BY nodes.rowid DESC`,
      since,
    ) as { id: string; madeFor: string | null }[];
  }

  /** Ideas for which something waits for the user's OK, the oldest first. */
  listAsking(): string[] {
    return this.all(
      "SELECT node_id FROM jobs WHERE status = 'asking' AND node_id IS NOT NULL ORDER BY rowid",
    ).map((row) => row.node_id as string);
  }

  // ── finding ideas ───────────────────────────────────

  saveVector(nodeId: string, vector: Float32Array): void {
    this.run("INSERT OR REPLACE INTO vectors VALUES (?, ?)", nodeId, toBytes(vector));
  }

  getVector(nodeId: string): Float32Array | null {
    const row = this.get("SELECT * FROM vectors WHERE node_id = ?", nodeId);
    return row ? toVector(row).vector : null;
  }

  /** Of one space, or with undefined, of all of them. */
  getVectors(spaceId?: SpaceId): { id: string; vector: Float32Array }[] {
    const where = spaceId === undefined ? "" : "WHERE nodes.space_id IS ?";
    return this.all(
      `SELECT node_id, vector FROM vectors JOIN nodes ON nodes.id = node_id ${where}`,
      ...(spaceId === undefined ? [] : [spaceId]),
    ).map(toVector);
  }

  /** Ideas that are new to the model that finds them by meaning. */
  withoutVector(limit: number): GraphNode[] {
    return this.all(
      `${NODES} WHERE kind != 'source' AND id NOT IN (SELECT node_id FROM vectors) LIMIT ?`,
      limit,
    ).map(toNode);
  }

  /** IDs of ideas with any of these words, best first. */
  searchWords(words: string[], spaceId?: SpaceId, limit = 30): string[] {
    return this.searchIn("nodes_fts", words, spaceId, limit);
  }

  /** The same, by what was found for them on the web. */
  searchFindings(words: string[], spaceId?: SpaceId, limit = 30): string[] {
    return this.searchIn("findings_fts", words, spaceId, limit);
  }

  private searchIn(
    table: "nodes_fts" | "findings_fts",
    words: string[],
    spaceId: SpaceId | undefined,
    limit: number,
  ): string[] {
    if (!words.length) return [];
    const where = spaceId === undefined ? "" : "AND nodes.space_id IS ?";
    // The whole word counts beside its start. Otherwise "5" would find "57" just as well.
    const query = words
      .map((word) => `"${word.replaceAll('"', "")}"`)
      .map((word) => `${word} OR ${word}*`)
      .join(" OR ");
    return this.all(
      `SELECT nodes.id FROM ${table} JOIN nodes ON nodes.rowid = ${table}.rowid
       WHERE ${table} MATCH ? ${where} ORDER BY bm25(${table}) LIMIT ?`,
      query,
      ...(spaceId === undefined ? [] : [spaceId]),
      limit,
    ).map((row) => row.id as string);
  }

  /** IDs of the ideas that are called exactly this. */
  withTitle(title: string, spaceId?: SpaceId): string[] {
    const where = spaceId === undefined ? "" : "AND space_id IS ?";
    return this.all(
      `SELECT id FROM nodes WHERE title = ? COLLATE NOCASE ${where} ORDER BY rowid DESC LIMIT 9`,
      title,
      ...(spaceId === undefined ? [] : [spaceId]),
    ).map((row) => row.id as string);
  }

  // ── helpers, to be called within together() ─────────

  private addNote(
    nodeId: string,
    entryId: string | null,
    position: number,
    text: string,
    id: string = randomUUID(),
  ): void {
    this.run(
      "INSERT INTO notes (id, node_id, entry_id, position, text) VALUES (?, ?, ?, ?, ?)",
      id,
      nodeId,
      entryId,
      position,
      text,
    );
  }

  /** Drops the links whose ideas are no longer in the same space, and returns them. */
  private cutBetweenSpaces(): Row[] {
    return this.all(
      `DELETE FROM edges WHERE (SELECT space_id FROM nodes WHERE id = a)
       IS NOT (SELECT space_id FROM nodes WHERE id = b) RETURNING *`,
    );
  }

  /** Returns false if they cannot be linked, or already are. */
  private link(
    one: string,
    other: string,
    reason: string,
    by: GraphEdge["by"],
    entryId: string | null,
  ): boolean {
    const [a, b] = inOrder(one, other);
    const [first, second] = [this.getNode(a), this.getNode(b)];
    if (a === b || !first || !second || first.spaceId !== second.spaceId) return false;
    if (this.get("SELECT 1 FROM rejected WHERE a = ? AND b = ?", a, b)) return false;
    return (
      this.run(
        "INSERT OR IGNORE INTO edges (id, a, b, reason, by, entry_id) VALUES (?, ?, ?, ?, ?, ?)",
        randomUUID(),
        a,
        b,
        reason,
        by,
        entryId,
      ) > 0
    );
  }

  private setAbout(id: string, about: string): void {
    this.run("UPDATE nodes SET about = ? WHERE id = ?", about, id);
    if (about) this.forgetMeaning(id);
  }

  /** It says something else now, so it has to be read again. */
  private forgetMeaning(id: string): void {
    this.run("DELETE FROM vectors WHERE node_id = ?", id);
    this.run("DELETE FROM topic_vectors WHERE node_id = ?", id);
    this.run("DELETE FROM alike WHERE node_id = ?", id);
    this.index(id);
  }

  /** Whoever looks for the podcast wants to find its tune, too. */
  private index(nodeId: string): void {
    const node = this.get("SELECT rowid, * FROM nodes WHERE id = ?", nodeId);
    if (!node) return;
    const notes = this.all("SELECT text FROM notes WHERE node_id = ? ORDER BY position", nodeId);
    const texts = [node.title, node.about, ...notes.map(({ text }) => text)] as (string | null)[];
    this.run("DELETE FROM nodes_fts WHERE rowid = ?", node.rowid!);
    this.run(
      "INSERT INTO nodes_fts (rowid, text) VALUES (?, ?)",
      node.rowid!,
      texts.filter(Boolean).join("\n"),
    );
  }

  private indexFindings(nodeId: string): void {
    this.run(
      "DELETE FROM findings_fts WHERE rowid = (SELECT rowid FROM nodes WHERE id = ?)",
      nodeId,
    );
    this.run(
      `INSERT INTO findings_fts (rowid, text)
       SELECT nodes.rowid, group_concat(text, char(10)) FROM findings JOIN nodes ON nodes.id = node_id
       WHERE node_id = ? AND removed = 0 GROUP BY nodes.rowid`,
      nodeId,
    );
  }
}
