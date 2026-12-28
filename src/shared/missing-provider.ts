/**
 * A `--price-as` target names a provider that models.dev has no catalog for. The estimate cannot
 * price it, so the command stops instead of reporting the route as unpriced.
 */
export class MissingProviderError extends Error {
  readonly providers: Array<string>

  constructor(providers: Array<string>) {
    super(
      `--price-as names ${providers.join(", ")}, which models.dev does not list as a provider; use its provider ID, such as anthropic or openai.`,
    )
    this.name = "MissingProviderError"
    this.providers = providers
  }
}
