/** From the Qwen3.5 model card, with thinking off. Splitting and linking should
 * come out the same way each time, so they are cooler than the card's 0.7. */
export const GRAPH_SAMPLING = { temperature: 0.2, top_p: 0.8, top_k: 20 } as const;
export const ANSWER_SAMPLING = { temperature: 0.7, top_p: 0.8, top_k: 20 } as const;

/** A dump longer than this is split in several goes, so that the model does not
 * lose track. About five minutes of talking. */
export const DUMP_PART_TOKENS = 1_200;

/** The most ideas the model may make out of one such part. */
export const MAX_IDEAS_PER_PART = 12;
export const MAX_IDEA_TOKENS = 1_600;

/** How many ideas the model may compare a new one with. */
export const CANDIDATES = 8;
/** The most links that it may draw from a new idea. */
export const MAX_LINKS = 3;
export const MAX_LINK_TOKENS = 160;

/**
 * How alike two ideas have to be, as the cosine of their vectors. Below the
 * first, the model is not even asked about them. Below the second, it cannot
 * call them the same idea. First guesses, to be set from the trial's report.
 */
export const RELATED_FROM = 0.35;
export const SAME_FROM = 0.6;

/** How many ideas a question gets, and how alike they have to be to it. A
 * question is never very much like its answer. */
export const FOUND = 8;
export const FOUND_FROM = 0.3;
export const MAX_ANSWER_TOKENS = 700;
