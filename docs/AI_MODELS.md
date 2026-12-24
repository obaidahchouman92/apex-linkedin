# AI models

All AI calls go through OpenRouter, from the API only. The code is in `packages/ai`. Prices are from OpenRouter's public model list on 22 December 2026 and can change.

| Task | Default model | Price | Why | Variable |
|---|---|---|---|---|
| Drafts, rewrites, replies, comments and messages | `anthropic/claude-sonnet-5.6` | $2 in, $10 out per million tokens | Text quality matters most here | `AI_MODEL_WRITING` |
| Topics, hooks, calls to action, text for designs, descriptions of images, recommendations, the assistant | `anthropic/claude-haiku-5.5` | $0.10 in, $0.50 out per million tokens | Short, structured answers. About 20 times cheaper | `AI_MODEL_LIGHT` |
| Images | `black-forest-labs/flux-3-image-klein` | about $0.01 per image | Low price. Our images contain no text | `AI_MODEL_IMAGE` |
| Voice to text | `mistralai/voxtral-mini-transcribe-3-1` | about $0.0035 per minute | Low price, and a provider that keeps no data | `AI_MODEL_TRANSCRIPTION` |

**Estimated cost:** about $0.02 for a draft with one variation, assuming about 3,000 tokens in and 1,500 out. This is a calculation, not a measurement. The app saves the real cost of every request in the `ai_usage` table.

## Rules for every request

- **Daily caps:** $2 per user and $5 for the whole app. The highest likely cost is reserved first and corrected afterwards, so parallel requests cannot pass a cap together.
- **Price limit:** for text, OpenRouter refuses a model above our maximum price: $3 in and $15 out for writing, $1 in and $5 out for light tasks. A more expensive model needs a change in `packages/ai/src/models.ts`.
- **Privacy:** we only allow providers that do not collect the data (`data_collection: deny`).
- **Checked answers:** every text answer must match a fixed shape. If it does not, we ask once more, then show an error.
- **Versioned prompts:** all prompts are in `packages/ai/src/prompts.ts`, and each request stores the prompt version.

## Descriptions of images

After an image is made, the light model looks at the image itself and writes a short description for people who cannot see it. We do not use the image prompt, because it says what was asked for and not what the image shows. If this step fails, the image is kept and the description stays empty for the user to fill in. A replacement for `AI_MODEL_LIGHT` must therefore accept images.

## The assistant

- One question can lead to at most five requests: four rounds of looking things up, then the answer. Each one is counted against the daily caps.
- It gets the last ten messages, so follow-up questions work without paying for the whole conversation.
- It uses the light model, because the facts come from our tools. If the answers are too weak, set `AI_MODEL_LIGHT` to a stronger one.

## Not checked yet

The quality of the answers has not been compared between models. Topics, hooks and calls to action have not been recorded with a real model.

## Live checks

The owner ran live requests on 22 December 2026: a draft, an image, an infographic and a carousel, in 3 to 14 seconds each. Voice to text also worked live, on Railway.

On 23 December the owner asked the assistant the brief's four example questions on Railway. The answers used the saved data, and said that statistics are samples. Recommendations used the right numbers and said that three posts are too few. An answer to a message that asks for a password politely refused and gave away nothing. One weakness: the assistant used a wrong page name, so the prompt now lists the exact names.

The owner also created an image on Railway after the descriptions were added, and confirmed that the description was good.
