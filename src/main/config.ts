/** From the Qwen3.5 model card, with thinking off. Splitting and linking should
 * come out the same way each time, so they are cooler than the card's 0.7. */
export const GRAPH_SAMPLING = { temperature: 0.2, top_p: 0.8, top_k: 20 } as const;
/** The likeliest words are the safest ones. */
export const REASON_SAMPLING = { temperature: 0, top_p: 1, top_k: 1 } as const;
export const ANSWER_SAMPLING = { temperature: 0.7, top_p: 0.8, top_k: 20 } as const;

/** A dump longer than this is split in several goes, so that the model does not
 * lose track. About a minute and a half of talking. From tests/lab, with 20
 * minutes of it in one go: parts of 1,200 find 70% of the ideas, parts of 400
 * find 80%, and with 300 or 250 it is 85%. */
export const DUMP_PART_TOKENS = 300;
/** Files and web pages use more words for each idea. In parts as short as that,
 * they fill the graph with ideas that overlap. A file that is full of ideas is
 * cut further, see `isFull`. */
export const FILE_PART_TOKENS = 1_200;

/** The most ideas the model may make out of one such part. */
export const MAX_IDEAS_PER_PART = 12;
export const MAX_IDEA_TOKENS = 1_600;

/** How sure the model has to be that something is a todo. Most that are none
 * stay below 0.15, and the real ones are far above. */
export const TODO_LIKELY = 0.2;

/** How many ideas the model may compare a new one with. */
export const CANDIDATES = 8;
/** How many of them the model reads side by side. More takes more memory. */
export const AT_ONCE = 3;
/** The most links that may be drawn from a new idea. */
export const MAX_LINKS = 3;
export const MAX_REASON_TOKENS = 32;

/**
 * Two ideas are linked if this comes out high enough: how alike they are, times
 * ALIKE_COUNTS, plus how closely the model says they belong together, from 0 to
 * 3. Either of them alone lets twice as much nonsense through.
 *
 * These numbers come from the lab, tests/lab, where a person judged 410 pairs.
 * There, they find 78% of the links that should be there, and 13% of the links
 * that they draw are nonsense.
 */
export const ALIKE_COUNTS = 5;
export const LINK_FROM = 4.4;
/** Enough for the best link of an idea that would have none otherwise. */
export const ONLY_LINK_FROM = 3.75;
/** Taken when the model for meaning is not there. */
export const USUAL_LIKENESS = 0.4;
/** Less alike than this, and the model is not even asked. */
export const RELATED_FROM = 0.25;

/**
 * Ideas become one if they are at least this alike, and the model thinks it at
 * least this likely that they are the same. Two ideas that should have been one
 * are still linked, but one that should have been two has lost something.
 */
export const SAME_FROM = 0.67;
export const SAME_LIKELY = 0.25;

/** How many ideas a search finds, and how alike they have to be to it. A
 * question is never very much like its answer. Next to one that fits well, those
 * that fit much worse only distract. Also from tests/lab, with 58 questions. */
export const FOUND = 8;
export const FOUND_FROM = 0.25;
export const FOUND_BESIDE_BEST = 0.65;
/**
 * For an answer, the model also looks at each idea that is somewhat alike, and
 * says whether the person would want to see it. How sure it is counts beside
 * how alike they are. That finds more than likeness alone, and a third fewer
 * that do not fit.
 */
export const LOOKED_AT = 10;
export const LOOKED_AT_FROM = 0.15;
export const SURE_COUNTS = 0.06;
export const ANSWER_FROM = 0.3;
/** Those that fit this much worse than the best one are left out. */
export const ANSWER_BESIDE_BEST = 0.2;
export const MAX_ANSWER_TOKENS = 700;

/**
 * Topics are ideas that pull each other together. A link pulls with a strength
 * of 1. So do two ideas whose topics are at least ALIKE_SURE alike, and it goes
 * down to nothing at ALIKE_FROM. Any two topics are about 0.67 alike. These
 * numbers are from tests/lab, where the subject of each idea is known.
 */
export const ALIKE_FROM = 0.7;
export const ALIKE_SURE = 0.85;
/** Only so many of the ideas that are most alike to one pull it. */
export const MOST_ALIKE = 8;
/**
 * How much more than by chance ideas have to pull each other to be one topic.
 * With 1, subjects that have a few links between them become one topic.
 */
export const TOPICS_APART = 2;
/** What chance gives is worked out as if there were at least so many pulls, counted from both ends. */
export const FEW_PULLS = 150;
/**
 * Ideas of one dump pull each other a little if their topics have something in
 * common. That keeps a small space together, and changes little in a large one.
 */
export const SAID_TOGETHER_COUNTS = 0.3;
export const SAID_TOGETHER_FROM = 0.68;
export const SAID_TOGETHER_SURE = 0.78;
/** A dump with more ideas than this is about many things. */
export const MOST_SAID_TOGETHER = 20;
export const FILE_LINK_COUNTS = 0.3;
/** The model puts what matters most into the first numbers of a vector. The rest of them change nothing here. */
export const TOPIC_NUMBERS = 256;
/** A topic with fewer ideas is called like the first of them. */
export const NAMED_FROM = 3;
export const MAX_NAME_TOKENS = 16;
export const LONGEST_TOPIC_NAME = 40;
