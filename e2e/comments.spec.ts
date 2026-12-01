import { expect, test } from "@playwright/test";
import { cleanCommentStyle, PLAIN_STYLE } from "../src/shared/commentStyle";

const PASSWORD = process.env.ADMIN_PASSWORD ?? "change-me";

// A 1x1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

test("comment styles that aren't on the lists become plain", () => {
  for (const bad of [null, "glitter", [], { font: "url(x)", color: "red;}", size: 99, effect: "toString", bold: "yes", extra: 1 }])
    expect(cleanCommentStyle(bad)).toEqual(PLAIN_STYLE);
  const good = { font: "comic", color: "pink", size: "large", effect: "glitter", bold: true, italic: true };
  expect(cleanCommentStyle(good)).toEqual(good);
});

test("visitors can comment with their own picture and style; deleting the comment deletes the picture", async ({ page, browser }) => {
  test.slow(); // waits for the bot check, and loads the page twice
  const admin = page.request;
  expect((await admin.post("/api/login", { data: { password: PASSWORD } })).ok()).toBe(true);
  const { id } = await (await admin.post("/api/admin/posts", { data: { content: `comment looks ${Date.now()}` } })).json();
  const context = await browser.newContext();
  try {
    const visitor = await context.newPage();
    await visitor.goto(`/posts/${id}`);
    await visitor.getByLabel("Your picture", { exact: true }).setInputFiles({ name: "notes.txt", mimeType: "image/png", buffer: Buffer.from("not a picture") });
    await expect(visitor.getByText("That picture couldn't be read")).toBeVisible();
    await visitor.getByLabel("Your picture", { exact: true }).setInputFiles({ name: "me.png", mimeType: "image/png", buffer: PNG });
    await expect(visitor.getByRole("button", { name: "Remove your picture" })).toBeVisible();

    await visitor.getByRole("button", { name: "Style" }).click();
    await visitor.getByLabel("Font", { exact: true }).selectOption("comic");
    await visitor.getByLabel("Effect", { exact: true }).selectOption("glitter");
    await visitor.getByRole("button", { name: "Pink" }).click();
    await visitor.getByRole("button", { name: "Bold" }).click();
    await visitor.getByPlaceholder("Leave a comment").fill("so sparkly");
    // Typed in its style, with nothing but the box itself to show it
    const box = visitor.getByPlaceholder("Leave a comment");
    const copy = visitor.locator(".comment-input-copy");
    await expect(box).toHaveCSS("font-family", /Comic Sans MS/);
    await expect(copy).toHaveClass(/comment-glitter/);
    await expect(copy).toContainText("so sparkly");
    await expect(visitor.getByText("Your comment will look like this")).toHaveCount(0);
    // It grows, and the copy behind stays exactly the size of the text in front
    const height = (await box.boundingBox())!.height;
    await box.fill("so sparkly\n" + "and it wraps onto more lines ".repeat(8) + "\n\nthe end");
    expect((await box.boundingBox())!.height).toBeGreaterThan(height);
    const gap = await box.evaluate((el) => Math.abs(el.scrollHeight - el.previousElementSibling!.scrollHeight));
    expect(gap).toBeLessThanOrEqual(1);
    await box.fill("so sparkly");
    await visitor.getByRole("button", { name: "Reply" }).click();

    const comment = visitor.locator("article", { hasText: "so sparkly" });
    await expect(comment.locator("p")).toHaveClass(/comment-glitter/);
    await expect(comment.locator("p")).toHaveCSS("font-weight", "700");
    const src = await comment.locator("img").getAttribute("src");
    const picture = await visitor.request.get(src!);
    expect(picture.headers()["content-type"]).toBe("image/jpeg");
    expect(picture.headers()["x-content-type-options"]).toBe("nosniff");

    // Remembered for next time
    await visitor.reload();
    await expect(visitor.getByRole("button", { name: "Remove your picture" })).toBeVisible();
    await expect(copy).toHaveClass(/comment-glitter/);

    // Only real, small JPEGs are taken
    for (const avatar of [
      "https://example.com/a.jpg",
      "data:image/svg+xml;base64,PHN2Zy8+",
      "data:image/jpeg;base64,PHN2Zy8+",
      "data:image/jpeg;base64," + "/9j/".repeat(100_000),
    ]) {
      const res = await visitor.request.post(`/api/posts/${id}/comments`, { data: { body: "x", avatar, turnstileToken: "x" } });
      expect(res.status(), avatar.slice(0, 40)).toBe(400);
      expect((await res.json()).error).toContain("icture");
    }

    const { comments } = await (await admin.get(`/api/posts/${id}`)).json();
    expect(comments).toHaveLength(1);
    expect((await admin.delete(`/api/admin/comments/${comments[0].id}`)).ok()).toBe(true);
    // The query gets past the browser-style cache on /media
    expect((await visitor.request.get(`${src}?gone`)).status()).toBe(404);
  } finally {
    await context.close();
    await admin.delete(`/api/admin/posts/${id}`);
  }
});
