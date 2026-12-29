# Pi Auto mode reaches Clef 2 through OpenRouter

Supersedes the classifier provider choice in [ADR 0002](0002-pi-auto-mode-command-review.md); its other decisions stand.

Auto mode calls Clef 2 through OpenRouter instead of directly through Cloudflare Workers AI. Reviews exhausted Workers AI's free daily allocation, and going past it requires a Workers Paid plan with a $5 monthly minimum. OpenRouter charges the same per-token price with no monthly minimum.

We kept Clef 2 rather than moving to a cheaper decision model so the existing confidence thresholds would not need re-tuning.

## Consequences

- Every request sets `provider.zdr`. If no zero-data-retention endpoint is available, the review fails and falls back to a user prompt rather than using an endpoint that retains data.
- OpenRouter is an additional party that handles commands and recent user requests in transit.
- Credits are prepaid and carry a purchase fee. Running out of credits makes every review fall back to a user prompt.
