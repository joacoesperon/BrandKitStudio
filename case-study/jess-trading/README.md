# Case study: Jess Trading

This app was built for and used to run the content pipeline of [**Jess Trading**](https://www.instagram.com/jesstradingbots/) — a real product (an algorithmic trading bot), real ads, real content, launched with this exact tool.

The three files in this folder are the **original, unmodified prompts** used in production for that brand — kept here as an example of what a real, fully-developed prompt library looks like once you go past the generic starter example (`brand/` at the repo root, which ships with a fictional placeholder brand instead).

- **`director-prompt.md`** — the system prompt for the Director agent: research + write Instagram Reel scripts for "JT," Jess Trading's mascot (a Pixar-style trading candle). Includes a full craft-writing guide for setting/animation/candle-physics/dialogue that the generic version in `brand/director-prompt.md` intentionally condensed — this is the uncut version.
- **`scout-prompt.md`** — the system prompt for the Scout agent: research the trading/finance niche and plan a week of organic Instagram posts.
- **`static-ads-prompts.json`** — the full library of 46 static-ad image-generation prompts developed for this brand, across dozens of ad formats (headlines, testimonials, comparisons, press-style, UGC, etc.).

**Note on `static-ads-prompts.json`:** not every template here was used for the real campaign — some were experiments, and a few (fake-testimonial and fake-press-style formats) were explicitly marked "do not use" internally and never launched. They're included as-is, unfiltered, for a complete and honest picture of the prompt library as it was actually developed — not just the curated final set.

See the actual results on [Instagram](https://www.instagram.com/jesstradingbots/).
