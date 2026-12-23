// Sends one real LinkedIn post, visible to connections only. Without --publish it only shows a preview.
// The owner runs this. Tests never do.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { LINKEDIN_VERSION, postToConnections, readMember } from "../packages/integrations/src/linkedin-api.ts";

const TEXT = "This is a test post from an app I am building. I will delete it shortly.";
const RECORD = ".local/linkedin-live-test.json";

function stop(message: string): never {
  console.log(message);
  process.exit(1);
}

if (existsSync(".env")) process.loadEnvFile(".env");
const token = process.env.LINKEDIN_TEST_TOKEN?.trim();
if (!token) stop("LINKEDIN_TEST_TOKEN is missing in .env.");

const { status, errorCode, member } = await readMember(token);
if (!member) stop(`LinkedIn did not accept the token. Status: ${status}. Code: ${errorCode ?? "none"}. Nothing was posted.`);

console.log(`Account:    ${member.name}`);
console.log("Visible to: your connections only");
console.log(`Text:       ${TEXT}`);

if (!process.argv.includes("--publish")) {
  console.log("\nPreview only. Nothing was posted.");
  process.exit(0);
}

const previous = existsSync(RECORD) ? (JSON.parse(readFileSync(RECORD, "utf8")) as { outcome: string }) : null;
if (previous && previous.outcome !== "rejected") {
  stop(`\nAn earlier test may already have created a post. Check LinkedIn first. To test again, delete ${RECORD}.`);
}

const terminal = createInterface({ input: process.stdin, output: process.stdout });
const answer = await terminal.question('\nType "post" to publish this now: ');
terminal.close();
if (answer.trim().toLowerCase() !== "post") stop("Cancelled. Nothing was posted.");

// Written before the request, so a crash also blocks a second post.
const save = (outcome: string, postId: string | null = null) => writeFileSync(RECORD, JSON.stringify({ outcome, postId, at: new Date() }));
mkdirSync(".local", { recursive: true });
save("unknown");
const result = await postToConnections(token, member.sub, TEXT);
save(result.outcome, result.postId);

console.log(`\nResult: ${result.outcome}`);
console.log(`Status: ${result.status}. API version: ${LINKEDIN_VERSION}. Post ID: ${result.postId ?? "none"}. Code: ${result.errorCode ?? "none"}.`);
if (result.outcome === "unknown") console.log("The post may exist. Check your LinkedIn profile. Do not run this again before that.");
