/** Something the user can be told as it is. */
export class WebError extends Error {}

/** The search service does not answer now, but may do so later. */
export class SearchRefused extends WebError {
  constructor(
    message: string,
    /** If the service said how long to wait. */
    readonly seconds: number | null = null,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
