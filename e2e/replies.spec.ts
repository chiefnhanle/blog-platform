import { expect, test } from "@playwright/test";
import { COMMENTS_ON } from "../src/client/features";

const PASSWORD = process.env.ADMIN_PASSWORD ?? "change-me";

test("visitors and the owner, as EoL, can like and answer comments", async ({ page, browser }) => {
  test.skip(!COMMENTS_ON, "comments are hidden (COMMENTS_ON in src/client/features.ts)");
  test.slow(); // waits for the bot check
  const admin = page.request;
  expect((await admin.post("/api/login", { data: { password: PASSWORD } })).ok()).toBe(true);
  const { id } = await (await admin.post("/api/admin/posts", { data: { content: `replies ${Date.now()}` } })).json();
  const context = await browser.newContext();
  try {
    // A visitor comments
    const visitor = await context.newPage();
    await visitor.goto(`/posts/${id}`);
    await visitor.getByPlaceholder(/^Name/).fill("Sam");
    await visitor.getByPlaceholder("Leave a comment").fill("what a photo");
    await visitor.getByRole("button", { name: "Comment", exact: true }).click();
    const first = visitor.locator("article", { hasText: "what a photo" });
    await expect(first).toBeVisible({ timeout: 20_000 });
    await first.getByRole("button", { name: "Like comment" }).click();
    await expect(first.getByRole("button", { name: "Unlike comment" })).toHaveText("1");

    // The owner likes it and answers as EoL
    await page.goto(`/posts/${id}`);
    const seen = page.locator("article", { hasText: "what a photo" });
    await seen.getByRole("button", { name: "Like comment" }).click();
    await expect(seen.getByText("Liked by EoL")).toBeVisible();
    await expect(seen.getByRole("button", { name: "Unlike comment" })).toHaveText("2");
    await seen.getByRole("button", { name: "Reply to Sam" }).click();
    await page.getByRole("textbox", { name: "Reply to Sam" }).fill("thank you!");
    await page.getByRole("button", { name: "Reply", exact: true }).click();
    const replies = page.getByRole("group", { name: "Replies to Sam" });
    await expect(replies.locator("article")).toContainText(["thank you!"]);
    await expect(replies.locator("article")).toContainText(["EoL"]);
    await expect(replies.getByText("Owner", { exact: true })).toBeVisible();

    // The visitor sees it, and answers that
    await visitor.reload();
    await expect(first.getByText("Liked by EoL")).toBeVisible();
    await expect(first.getByRole("button", { name: "Unlike comment" })).toHaveText("2");
    const answer = visitor.locator("article", { hasText: "thank you!" });
    await answer.getByRole("button", { name: "Reply to EoL" }).click();
    await visitor.getByRole("textbox", { name: "Reply to EoL" }).fill("any time");
    await visitor.getByRole("button", { name: "Reply", exact: true }).click();
    expect(await visitor.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const last = visitor.getByRole("group", { name: "Replies to Sam" }).locator("article").last();
    await expect(last).toContainText("any time", { timeout: 20_000 });
    await expect(last).toContainText("to EoL");
    await expect(last.getByText("Owner", { exact: true })).toHaveCount(0);

    // Nobody else can be EoL, like without an id, or answer what isn't there
    const post = (data: object) => visitor.request.post(`/api/posts/${id}/comments`, { data: { body: "x", turnstileToken: "x", ...data } });
    for (const name of ["EoL", "eol", " E.o.L. ", "Ｅｏｌ"]) expect((await post({ name })).status(), name).toBe(400);
    expect((await post({ replyTo: "nope" })).status()).toBe(404);
    const list = async () => (await (await visitor.request.get(`/api/posts/${id}`)).json()) as { comments: { id: string }[]; post: { commentCount: number } };
    const [{ id: top }] = (await list()).comments;
    expect((await visitor.request.post(`/api/comments/${top}/like`, { data: { liked: true } })).status()).toBe(400);

    // Hiding a comment hides its replies, and deleting it deletes them
    expect((await list()).post.commentCount).toBe(3);
    await admin.patch(`/api/admin/comments/${top}`, { data: { hidden: true } });
    expect(await list()).toMatchObject({ comments: [], post: { commentCount: 0 } });
    await admin.delete(`/api/admin/comments/${top}`);
    expect((await (await admin.get(`/api/posts/${id}`)).json()).comments).toEqual([]);
  } finally {
    await context.close();
    await admin.delete(`/api/admin/posts/${id}`);
  }
});
