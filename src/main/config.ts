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
/** Those are the most alike. So many more are about something else, and were
 * found like the answers to a question: by what they have to do with it, and by
 * their words. In a graph of 360 ideas, that finds twice as many of the pairs in
 * tests/lab/apart.ts as four more that are alike. */
export const ELSEWHERE = 4;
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
 * There, they find 85% of the links that should be there, and 6% of the links
 * that they draw are nonsense. With those that HELPS_FROM adds, it is 89% and
 * 13%. If short dumps about 37 subjects are in one graph, 85% of the links stay
 * within a subject. It was 16% when the models did not know what an idea is
 * about.
 */
export const ALIKE_COUNTS = 5;
export const LINK_FROM = 4.8;
/** Enough for the best link of an idea that would have none otherwise. */
export const ONLY_LINK_FROM = 4.2;
/**
 * Growing tomatoes on the balcony and cooking sauce for winter are about two
 * things, so they are less alike, and the model finds them less close. But one
 * helps with the other, and to find that is what the app is for. So for two
 * ideas about different things that have at least this grade, the model also
 * says how likely it is that one helps with the other. The best of them is
 * linked from HELPS_FROM, and more of them from HELPS_SURELY. None is linked
 * that has less than HELPS_AT_ALL. Up to 0.3, that would leave out a few more
 * links that make no sense, but also some that hold a topic together.
 *
 * From tests/lab, with 48 pairs of things that a person might say on different
 * days, and that belong together, and 48 that only share a word.
 */
export const HELPS_GRADE = 1;
export const HELPS_FROM = 0.58;
export const HELPS_SURELY = 0.8;
export const HELPS_AT_ALL = 0.15;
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
 * of 1. So do two ideas whose topics are exactly alike, and it goes down to
 * nothing at ALIKE_FROM. Any two topics are about 0.67 alike.
 *
 * These numbers are from tests/lab, where the subject of each idea is known. If
 * 25 dumps about 37 subjects are in one graph, 67% of the pairs in a topic
 * belong together. In a graph with one of these dumps, it is 98%.
 */
export const ALIKE_FROM = 0.78;
/** Only so many of the ideas that are most alike to one pull it. With fewer, a
 * subject with a hundred ideas falls apart. More takes longer to sort. */
export const MOST_ALIKE = 64;
/**
 * How strongly each idea of a topic has to be pulled by the others, on average.
 * With less, small subjects that have nothing to do with each other become one
 * topic. With more, large subjects fall apart.
 */
export const HOLDS_FROM = 0.14;
export const FILE_LINK_COUNTS = 0.3;
/** The model puts what matters most into the first numbers of a vector. The rest of them change nothing here. */
export const TOPIC_NUMBERS = 256;
/** A topic with fewer ideas is called like the first of them. */
export const NAMED_FROM = 3;
export const MAX_NAME_TOKENS = 16;
export const LONGEST_TOPIC_NAME = 40;

/** Enough for six findings. */
export const MAX_LOOK_TOKENS = 1_000;
/** Thinking before the plan was tried. It took a minute, mostly came to no end, and got less right. */
export const MAX_PLAN_TOKENS = 700;
/** For writing something again. The likeliest words would be the same again. */
export const BOLD_SAMPLING = { temperature: 0.7, top_p: 0.8, top_k: 20 } as const;
/** Enough for a program of about 150 lines. */
export const MAX_FILE_TOKENS = 2_000;
/** If a search service refuses and does not say for how long, the app waits this
 * long, and twice as long each time after that. */
export const TRY_AGAIN_MS = 15 * 60_000;
export const TRY_AGAIN_AT_MOST_MS = 4 * 60 * 60_000;
