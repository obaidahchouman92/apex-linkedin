import {
  approvePost,
  createPost,
  deletePost,
  editPost,
  monthRange,
  postHash,
  rejectPost,
  resolveUnknown,
  retryPost,
  reschedulePost,
  submitPost,
  toLocalTime,
  unschedulePost,
} from "@apex/core";
import { type Media, PAGE_SIZE, type Post, type Publication } from "@apex/db";
import type { FileStorage } from "@apex/integrations";
import {
  approveInput,
  calendarQuery,
  createPostInput,
  findRestricted,
  linkedInPostUrl,
  type MediaView,
  postQuery,
  type PostView,
  PUBLISH_ERRORS,
  type PublicationView,
  publishingState,
  rejectInput,
  resolveInput,
  revisionInput,
  scheduleInput,
  statusLabel,
  updatePostInput,
} from "@apex/shared";
import type { FastifyInstance } from "fastify";
import { HttpError, idParam, parse } from "../errors.ts";
import { removeFiles } from "../media-files.ts";

function mediaView(media: Media): MediaView {
  const { id, kind, origin, mimeType, altText, pages, spec } = media;
  return { id, kind, origin, mimeType, altText, pages, spec };
}

export function postView(post: Post, timeZone: string): PostView {
  const publishing = publishingState(post.status, post.scheduledAt);
  return {
    id: post.id,
    body: post.body,
    status: post.status,
    provider: post.provider,
    statusLabel: publishing ? "Publishing" : statusLabel(post.status, post.provider),
    publishing,
    origin: post.origin,
    revision: post.revision,
    contentHash: postHash(post),
    scheduledLocal: post.scheduledAt ? toLocalTime(post.scheduledAt, timeZone) : null,
    media: post.media && mediaView(post.media),
    rejectionReason: post.rejectionReason,
    updatedAt: post.updatedAt.toISOString(),
  };
}

function publicationView(publication: Publication, timeZone: string): PublicationView {
  return {
    state: publication.state,
    attempts: publication.attemptCount,
    error: publication.errorCode && PUBLISH_ERRORS[publication.errorCode],
    nextAttemptLocal: publication.nextAttemptAt && toLocalTime(publication.nextAttemptAt, timeZone),
    url: publication.state === "published" && publication.provider === "official" ? linkedInPostUrl(publication.externalId) : null,
  };
}

export function postRoutes(app: FastifyInstance, storage: FileStorage) {
  app.get("/api/posts", async (request) => {
    const { scope } = request.requireUser();
    const { rows, total } = await scope.posts.list(parse(postQuery, request.query));
    const timeZone = await scope.account.timeZone();
    return { posts: rows.map((post) => postView(post, timeZone)), total, pageSize: PAGE_SIZE };
  });

  app.get("/api/calendar", async (request) => {
    const { scope } = request.requireUser();
    const { month } = parse(calendarQuery, request.query);
    const timeZone = await scope.account.timeZone();
    const { from, to } = monthRange(month, timeZone);
    const posts = await scope.posts.between(from, to);
    return { timeZone, posts: posts.map((post) => postView(post, timeZone)) };
  });

  app.post("/api/posts", async (request, reply) => {
    const { scope } = request.requireUser();
    const post = await createPost(scope, parse(createPostInput, request.body).body);
    return reply.code(201).send({ post: postView(post, await scope.account.timeZone()) });
  });

  app.get("/api/posts/:id", async (request) => {
    const { scope } = request.requireUser();
    const post = await scope.posts.get(idParam(request.params));
    if (!post) throw new HttpError(404, "This post does not exist.");
    const timeZone = await scope.account.timeZone();
    const publication = await scope.publications.latest(post.id);
    return {
      post: postView(post, timeZone),
      versions: await scope.posts.versions(post.id),
      publication: publication && publicationView(publication, timeZone),
      /** Topics that the owner said to avoid. Shown before approval, for AI and manual text. */
      restricted: findRestricted(post.body, (await scope.brand.get())?.restrictedTopics ?? []),
    };
  });

  app.put("/api/posts/:id", async (request) => {
    const { scope } = request.requireUser();
    const post = await editPost(scope, idParam(request.params), parse(updatePostInput, request.body));
    return { post: postView(post, await scope.account.timeZone()) };
  });

  app.delete("/api/posts/:id", async (request, reply) => {
    const { scope } = request.requireUser();
    const media = await deletePost(scope, idParam(request.params));
    if (media) await removeFiles(storage, media, request.log);
    return reply.code(204).send();
  });

  app.post("/api/posts/:id/submit", async (request) => {
    const { scope } = request.requireUser();
    const post = await submitPost(scope, idParam(request.params), parse(revisionInput, request.body).revision);
    return { post: postView(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/approve", async (request) => {
    const { scope } = request.requireUser();
    const post = await approvePost(scope, idParam(request.params), parse(approveInput, request.body));
    return { post: postView(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/reject", async (request) => {
    const { scope } = request.requireUser();
    const post = await rejectPost(scope, idParam(request.params), parse(rejectInput, request.body).reason);
    return { post: postView(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/reschedule", async (request) => {
    const { scope } = request.requireUser();
    const post = await reschedulePost(scope, idParam(request.params), parse(scheduleInput, request.body).localTime);
    return { post: postView(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/retry", async (request) => {
    const { scope } = request.requireUser();
    const post = await retryPost(scope, idParam(request.params));
    return { post: postView(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/resolve", async (request) => {
    const { scope } = request.requireUser();
    const { onLinkedIn } = parse(resolveInput, request.body);
    const post = await resolveUnknown(scope, idParam(request.params), onLinkedIn);
    return { post: postView(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/unschedule", async (request) => {
    const { scope } = request.requireUser();
    const post = await unschedulePost(scope, idParam(request.params));
    return { post: postView(post, await scope.account.timeZone()) };
  });
}
