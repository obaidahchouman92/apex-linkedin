import {
  approvePost,
  createPost,
  deletePost,
  editPost,
  monthRange,
  postHash,
  rejectPost,
  reschedulePost,
  submitPost,
  toLocalTime,
  unschedulePost,
} from "@apex/core";
import { PAGE_SIZE, type Post } from "@apex/db";
import {
  approveInput,
  calendarQuery,
  createPostInput,
  postQuery,
  type PostView,
  rejectInput,
  revisionInput,
  scheduleInput,
  statusLabel,
  updatePostInput,
} from "@apex/shared";
import type { FastifyInstance } from "fastify";
import { HttpError, idParam, parse } from "../errors.ts";

function view(post: Post, timeZone: string): PostView {
  return {
    id: post.id,
    body: post.body,
    status: post.status,
    provider: post.provider,
    statusLabel: statusLabel(post.status, post.provider),
    origin: post.origin,
    revision: post.revision,
    contentHash: postHash(post),
    scheduledLocal: post.scheduledAt ? toLocalTime(post.scheduledAt, timeZone) : null,
    rejectionReason: post.rejectionReason,
    updatedAt: post.updatedAt.toISOString(),
  };
}

export function postRoutes(app: FastifyInstance) {
  app.get("/api/posts", async (request) => {
    const { scope } = request.requireUser();
    const { rows, total } = await scope.posts.list(parse(postQuery, request.query));
    const timeZone = await scope.account.timeZone();
    return { posts: rows.map((post) => view(post, timeZone)), total, pageSize: PAGE_SIZE };
  });

  app.get("/api/calendar", async (request) => {
    const { scope } = request.requireUser();
    const { month } = parse(calendarQuery, request.query);
    const timeZone = await scope.account.timeZone();
    const { from, to } = monthRange(month, timeZone);
    const posts = await scope.posts.between(from, to);
    return { timeZone, posts: posts.map((post) => view(post, timeZone)) };
  });

  app.post("/api/posts", async (request, reply) => {
    const { scope } = request.requireUser();
    const post = await createPost(scope, parse(createPostInput, request.body).body);
    return reply.code(201).send({ post: view(post, await scope.account.timeZone()) });
  });

  app.get("/api/posts/:id", async (request) => {
    const { scope } = request.requireUser();
    const post = await scope.posts.get(idParam(request.params));
    if (!post) throw new HttpError(404, "This post does not exist.");
    return { post: view(post, await scope.account.timeZone()), versions: await scope.posts.versions(post.id) };
  });

  app.put("/api/posts/:id", async (request) => {
    const { scope } = request.requireUser();
    const post = await editPost(scope, idParam(request.params), parse(updatePostInput, request.body));
    return { post: view(post, await scope.account.timeZone()) };
  });

  app.delete("/api/posts/:id", async (request, reply) => {
    const { scope } = request.requireUser();
    await deletePost(scope, idParam(request.params));
    return reply.code(204).send();
  });

  app.post("/api/posts/:id/submit", async (request) => {
    const { scope } = request.requireUser();
    const post = await submitPost(scope, idParam(request.params), parse(revisionInput, request.body).revision);
    return { post: view(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/approve", async (request) => {
    const { scope } = request.requireUser();
    const post = await approvePost(scope, idParam(request.params), parse(approveInput, request.body));
    return { post: view(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/reject", async (request) => {
    const { scope } = request.requireUser();
    const post = await rejectPost(scope, idParam(request.params), parse(rejectInput, request.body).reason);
    return { post: view(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/reschedule", async (request) => {
    const { scope } = request.requireUser();
    const post = await reschedulePost(scope, idParam(request.params), parse(scheduleInput, request.body).localTime);
    return { post: view(post, await scope.account.timeZone()) };
  });

  app.post("/api/posts/:id/unschedule", async (request) => {
    const { scope } = request.requireUser();
    const post = await unschedulePost(scope, idParam(request.params));
    return { post: view(post, await scope.account.timeZone()) };
  });
}
