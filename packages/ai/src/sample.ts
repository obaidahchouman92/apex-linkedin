import type { AiProvider } from "./provider.ts";

const NOTE = "[Sample text. No AI was called.]";
const ANSWERS: Record<string, object> = {
  draft: {
    variations: ["Start small.", "Fix one process first.", "Ask your team."].map((hook) => ({
      hook: `${NOTE} ${hook}`,
      body: "Automation works best when it removes one task that everybody dislikes.\n\nPick that task. Measure the time it takes today. Then decide.",
      callToAction: "Which task would you pick?",
      hashtags: ["automation", "smallbusiness"],
    })),
  },
  rewrite: { text: `${NOTE}\n\nHere is a different version of your post.` },
  hooks: { suggestions: ["One task cost us every Friday.", "Nobody likes this task.", "Start with the boring work."] },
  calls_to_action: { suggestions: ["Which task would you automate first?", "Send me a message to compare notes."] },
  topics: {
    topics: [
      { title: "Sample topic: your first automation", angle: "Tell the story of one small process.", why: "Sample answer" },
      { title: "Sample topic: what not to automate", angle: "Show where people do better.", why: "Sample answer" },
    ],
  },
  reply_comment: { text: `${NOTE} Thank you for your comment. Which part would help your team most?` },
  reply_external_post: { text: `${NOTE} This is a good point. What changed first in your team?` },
  reply_connection: { text: `${NOTE} Thank you for connecting. What are you working on at the moment?` },
  reply_message: { text: `${NOTE} Thank you for your message. I will check my calendar and confirm.` },
  image_description: { text: "Sample description: a plain light image." },
  recommendations: {
    recommendations: [
      { title: "Sample: repeat your best format", reason: "Sample answer", action: "Write one more post in the format that did best." },
      { title: "Sample: ask one question", reason: "Sample answer", action: "End your next post with a question that is easy to answer." },
    ],
  },
  infographic: {
    title: "Sample: choose your first automation",
    subtitle: "Three questions to ask your team",
    points: [
      { value: "1", heading: "Which task repeats?", text: "Look for work that happens every week in the same way." },
      { value: "2", heading: "Who does it today?", text: "Ask them where the time goes." },
      { value: "3", heading: "What would a mistake cost?", text: "Start where errors are easy to fix." },
    ],
  },
  carousel: {
    title: "Sample: choose your first automation",
    subtitle: "Three questions to ask",
    slides: [
      { heading: "Which task repeats?", text: "Look for work that happens every week in the same way." },
      { heading: "Who does it today?", text: "Ask them where the time goes." },
      { heading: "What would a mistake cost?", text: "Start where errors are easy to fix." },
    ],
    closing: "Which task would you pick?",
  },
};

/** Fixed answers for the laptop. They always say that they are samples, and they cost nothing. */
export function sampleAi(drawImage: () => Promise<Uint8Array>): AiProvider {
  const usage = { costUsd: 0, inputTokens: 0, outputTokens: 0 };
  return {
    live: false,
    chat: async ({ schemaName }) => ({ text: JSON.stringify(ANSWERS[schemaName] ?? {}), usage }),
    // Looks up the schedule once, so the steps can be tried without a model.
    converse: async ({ messages }) => {
      const lookedUp = messages.at(-1)?.role === "tool";
      if (!lookedUp) return { text: "", toolCalls: [{ id: "sample", name: "get_schedule", arguments: "{}" }], usage };
      return { text: `${NOTE} The assistant looked at your schedule. With a real model, the answer to your question appears here.`, toolCalls: [], usage };
    },
    image: async () => ({ bytes: await drawImage(), usage }),
    transcribe: async () => ({ text: `${NOTE} This is where the text of your recording appears.`, usage }),
  };
}
