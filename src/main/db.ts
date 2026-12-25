import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type {
  DumpResult,
  Entry,
  EntryKind,
  EntryStatus,
  Graph,
  GraphEdge,
  GraphNode,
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
];

/** An idea that a dump adds to the graph. */
export interface PlannedIdea {
  /** Only means something within one plan. */
  key: string;
  kind: NodeKind;
  title: string;
  notes: string[];
  due: string | null;
  passages: { start: number; end: number }[];
  vector: Float32Array | null;
  /** The node that already holds this idea, which then grows instead. */
  sameAs: string | null;
  /** To a node, or to the key of another idea in the plan. */
  links: { to: string; reason: string }[];
}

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
  address: row.address as string | null,
  notes: JSON.parse(row.notes as string) as GraphNode["notes"],
  done: row.done === 1,
  due: row.due as string | null,
  mentions: row.mentions as number,
  edited: row.edited === 1,
  place: row.x === null ? null : [row.x as number, row.y as number, row.z as number],
  createdAt: row.created_at as number,
  updatedAt: row.updated_at as number,
});

const NODES = `
  SELECT nodes.*,
    (SELECT json_group_array(json_object('id', id, 'text', text))
      FROM (SELECT id, text FROM notes WHERE node_id = nodes.id ORDER BY position)) AS notes,
    (SELECT COUNT(DISTINCT entry_id) FROM passages WHERE node_id = nodes.id) AS mentions,
    (SELECT address FROM entries WHERE id = nodes.entry_id AND nodes.kind = 'source') AS address
  FROM nodes`;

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
  private together<T>(change: () => T): T {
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
    return {
      nodes: this.all(`${NODES} WHERE space_id IS ? ORDER BY nodes.rowid`, spaceId).map(toNode),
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
        } else {
          result.added++;
          this.run(
            `INSERT INTO nodes (id, space_id, entry_id, kind, title, due, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            id,
            entry.spaceId,
            entryId,
            idea.kind,
            idea.title,
            idea.due,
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
        // It may mean something else now.
        this.run("DELETE FROM vectors WHERE node_id = ?", id);
        this.index(id);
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

  savePlaces(places: Record<string, [number, number, number]>): void {
    this.together(() => {
      for (const [id, [x, y, z]] of Object.entries(places)) {
        this.run("UPDATE nodes SET x = ?, y = ?, z = ? WHERE id = ?", x, y, z, id);
      }
    });
  }

  // ── finding ideas ───────────────────────────────────

  saveVector(nodeId: string, vector: Float32Array): void {
    this.run(
      "INSERT OR REPLACE INTO vectors VALUES (?, ?)",
      nodeId,
      new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength),
    );
  }

  /** Of one space, or with undefined, of all of them. */
  getVectors(spaceId?: SpaceId): { id: string; vector: Float32Array }[] {
    const where = spaceId === undefined ? "" : "WHERE nodes.space_id IS ?";
    return this.all(
      `SELECT node_id, vector FROM vectors JOIN nodes ON nodes.id = node_id ${where}`,
      ...(spaceId === undefined ? [] : [spaceId]),
    ).map(({ node_id, vector }) => ({
      id: node_id as string,
      // Copied, because the bytes may not start where a float can.
      vector: new Float32Array(new Uint8Array(vector as Uint8Array).buffer),
    }));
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
    if (!words.length) return [];
    const where = spaceId === undefined ? "" : "AND nodes.space_id IS ?";
    const query = words.map((word) => `"${word.replaceAll('"', "")}"*`).join(" OR ");
    return this.all(
      `SELECT nodes.id FROM nodes_fts JOIN nodes ON nodes.rowid = nodes_fts.rowid
       WHERE nodes_fts MATCH ? ${where} ORDER BY bm25(nodes_fts) LIMIT ?`,
      query,
      ...(spaceId === undefined ? [] : [spaceId]),
      limit,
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

  private index(nodeId: string): void {
    const node = this.get("SELECT rowid, title FROM nodes WHERE id = ?", nodeId);
    if (!node) return;
    const notes = this.all("SELECT text FROM notes WHERE node_id = ? ORDER BY position", nodeId);
    this.run("DELETE FROM nodes_fts WHERE rowid = ?", node.rowid!);
    this.run(
      "INSERT INTO nodes_fts (rowid, text) VALUES (?, ?)",
      node.rowid!,
      [node, ...notes].map((row) => (row.title ?? row.text) as string).join("\n"),
    );
  }
}
