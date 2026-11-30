import { expect, test } from "@playwright/test";
import { stripTags } from "../src/shared/tags";

const PASSWORD = process.env.ADMIN_PASSWORD ?? "change-me";

test("captions lose their hashtags cleanly", () => {
  for (const [from, to] of [
    ["Morning light. #sunrise #harbour", "Morning light."],
    ["#film #night", ""],
    ["#film, #night", ""],
    ["#a#b,#c", ""],
    ["Fog (#hiking) rolling in", "Fog rolling in"],
    ["#film Night walk", "Night walk"],
    ["One\n\nTwo\n#film #city", "One\n\nTwo"],
    ["Dusk #film, then home.", "Dusk, then home."],
    ["See https://example.com/#top #film", "See https://example.com/#top"],
    ["example.com/#top and C# stay", "example.com/#top and C# stay"],
    ["#हिन्दी sky", "sky"],
    ["🌅 #sunrise", "🌅"],
    ["No tags  here", "No tags  here"],
  ])
    expect(stripTags(from), from).toBe(to);
});

test("only the owner gets hashtags; category filters still work for visitors", async ({ page, browser }) => {
  const stamp = Date.now();
  const word = "caption" + stamp;
  const secret = "secret" + stamp;
  const api = page.request;
  expect((await api.post("/api/login", { data: { password: PASSWORD } })).ok()).toBe(true);
  const { categories } = await (await api.get("/api/profile")).json();
  const cat = categories.find((c: { options: unknown[] }) => c.options.length > 1);
  const [{ tag }, other] = cat.options;
  const created = await api.post("/api/admin/posts", { data: { content: word + " #" + tag + " #" + secret } });
  const { id } = await created.json();
  const context = await browser.newContext();
  try {
    await page.goto("/posts/" + id);
    await expect(page.locator("article").first()).toContainText("#" + tag + " #" + secret);

    // Clicking one filters the gallery from the post page, and the feed from the feed
    const link = page.getByRole("link", { name: "#" + secret });
    await link.click();
    await expect(page).toHaveURL("/gallery?tags=%23" + secret);
    await expect(page.getByRole("button", { name: "Clear tag filter" })).toContainText("#" + secret);
    await page.goto("/gallery?view=feed");
    await link.click();
    await expect(page).toHaveURL("/gallery?view=feed&tags=%23" + secret);
    await expect(page.locator("article")).toHaveCount(1);
    await expect(page.locator("article")).toContainText(word);

    // For visitors the tags aren't even in the responses
    const visitor = await context.newPage();
    for (const path of ["/api/posts", "/api/posts/" + id]) {
      const body = await (await visitor.request.get(path)).text();
      expect(body).toContain(word);
      expect(body).not.toContain(secret);
      expect(body).not.toContain("#" + tag);
    }
    await visitor.goto("/posts/" + id);
    await expect(visitor.locator("article p").first()).toHaveText(word);

    const card = visitor.locator("article", { hasText: word });
    await visitor.goto("/gallery?view=feed&" + cat.key + "=" + tag);
    await expect(card).toHaveCount(1);
    await visitor.goto("/gallery?view=feed&" + cat.key + "=" + other.tag);
    await expect(visitor.getByRole("button", { name: "Feed" })).toBeVisible();
    await visitor.waitForLoadState("networkidle");
    await expect(card).toHaveCount(0);

    // Old tag links don't filter or show the tag
    await visitor.goto("/gallery?view=feed&tags=%23" + secret);
    await expect(card).toHaveCount(1);
    await expect(visitor.getByText(secret)).toHaveCount(0);

    // Signing out in the feed hides tags already on screen
    await page.goto("/gallery?view=feed");
    await expect(page.locator("article", { hasText: word })).toContainText("#" + secret);
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("button", { name: "Feed" }).click();
    await expect(page.locator("article", { hasText: word })).toHaveCount(1);
    await expect(page.getByText(secret)).toHaveCount(0);
  } finally {
    await context.close();
    await api.post("/api/login", { data: { password: PASSWORD } });
    await api.delete("/api/admin/posts/" + id);
  }
});
