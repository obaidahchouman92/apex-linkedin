import { createHash, randomBytes } from "node:crypto";
import { connectionStatus, disconnectLinkedIn, mayPublishForReal, type RealPublishing, setPostTarget } from "@apex/core";
import type { LinkedInConnector } from "@apex/integrations";
import { type LinkedInView, targetInput } from "@apex/shared";
import type { FastifyInstance } from "fastify";
import type { SignedIn } from "../app.ts";
import { HttpError, idParam, parse } from "../errors.ts";
import { postView } from "./posts.ts";

/** `connector` is missing when this server has no LinkedIn app. */
export type LinkedInDeps = { connector?: LinkedInConnector | undefined; realPublishing?: RealPublishing | undefined };

const STATE_MINUTES = 10;
const hash = (state: string) => createHash("sha256").update(state).digest("hex");
const text = (value: unknown) => (typeof value === "string" && value.length <= 2_000 ? value : "");

const mayPublish = (deps: LinkedInDeps, { user }: SignedIn) =>
  mayPublishForReal(deps.realPublishing, { email: user.email, emailVerified: user.emailVerified, isDemo: user.isDemo ?? false });

export function linkedInRoutes(app: FastifyInstance, deps: LinkedInDeps) {
  const { connector } = deps;

  app.get("/api/linkedin", async (request): Promise<LinkedInView> => {
    const signedIn = request.requireUser();
    const connection = await signedIn.scope.linkedIn.get();
    const available = connector !== undefined && !signedIn.user.isDemo;
    return {
      available,
      publishing: available && mayPublish(deps, signedIn),
      connection: connection && {
        name: connection.memberName,
        expiresAt: connection.expiresAt.toISOString(),
        status: connectionStatus(connection),
      },
    };
  });

  /** Starts the sign-in. The random state ties LinkedIn's answer to this user and this session. */
  app.post("/api/linkedin/connect", async (request) => {
    const { user, scope, sessionId } = request.requireUser();
    if (user.isDemo) throw new HttpError(403, "The demo account cannot connect LinkedIn. Register your own account to try this.");
    if (!connector) throw new HttpError(503, "LinkedIn is not set up on this server.");
    const state = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + STATE_MINUTES * 60_000);
    await scope.linkedIn.addState({ stateHash: hash(state), sessionId, expiresAt });
    return { url: connector.authorizeUrl(state) };
  });

  /** LinkedIn sends the browser back here. The answer is always a redirect to our own page. */
  app.get("/api/linkedin/callback", async (request, reply) => {
    if (!request.signedIn) return reply.redirect("/login");
    const { user, scope, sessionId } = request.signedIn;
    const done = (result: "connected" | "cancelled" | "expired" | "failed") => reply.redirect(`/linkedin?result=${result}`);

    const query = request.query as Record<string, unknown>;
    const state = text(query.state);
    // The state is checked first, so another site cannot make us do anything with its own code.
    if (!connector || user.isDemo || !state || !(await scope.linkedIn.takeState(hash(state), sessionId))) return done("expired");
    if (query.error !== undefined) return done(text(query.error).startsWith("user_cancelled") ? "cancelled" : "failed");
    const code = text(query.code);
    const account = code ? await connector.connect(code, scope.userId) : null;
    if (!account) return done("failed");

    const { memberId, memberName, scopes, expiresAt, token } = account;
    await scope.transaction(async (tx) => {
      await tx.linkedIn.save({
        memberId,
        memberName,
        scopes,
        expiresAt,
        tokenCiphertext: token.ciphertext,
        tokenNonce: token.nonce,
        tokenKeyVersion: token.keyVersion,
      });
      await tx.audit.record("linkedin_connected");
    });
    return done("connected");
  });

  app.delete("/api/linkedin", async (request, reply) => {
    await disconnectLinkedIn(request.requireUser().scope);
    return reply.code(204).send();
  });

  app.post("/api/posts/:id/target", async (request) => {
    const signedIn = request.requireUser();
    const { scope } = signedIn;
    const { revision, provider } = parse(targetInput, request.body);
    const id = idParam(request.params);
    // An unknown post gets the same answer for everyone.
    if (!(await scope.posts.get(id))) throw new HttpError(404, "This post does not exist.");
    if (provider === "official" && !mayPublish(deps, signedIn)) {
      throw new HttpError(403, "Real publishing is turned off for this account.");
    }
    const post = await setPostTarget(scope, id, revision, provider);
    return { post: postView(post, await scope.account.timeZone()) };
  });
}
