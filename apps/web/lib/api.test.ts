import { MAX_UPLOAD_BYTES } from "@apex/shared";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "./api.ts";

afterEach(() => vi.unstubAllGlobals());

const upload = (bytes: number) => {
  const form = new FormData();
  form.set("revision", "1");
  form.set("file", new File([new Uint8Array(bytes)], "photo.png"));
  return api("posts/1/media/upload", { form });
};

it("refuses a file over the limit before it is sent, and says why", async () => {
  const send = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", send);
  expect(await upload(MAX_UPLOAD_BYTES + 1)).toEqual({ ok: false, status: 413, error: "This file is too large. The limit is 10 MB." });
  expect(send).not.toHaveBeenCalled();
  expect(await upload(MAX_UPLOAD_BYTES)).toMatchObject({ ok: true });
  expect(send).toHaveBeenCalledOnce();
});
