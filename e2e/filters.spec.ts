import { expect, test } from "@playwright/test";

const PASSWORD = process.env.ADMIN_PASSWORD ?? "change-me";

// A 1x1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const SEASONS = {
  label: "Seasons",
  options: [
    { label: "Summer", tag: "summer" },
    { label: "Winter", tag: "winter" },
  ],
};
const KIND = { label: "Kind", options: [{ label: "Film", tag: "film" }] };

test("filters open a list of silver buttons; the owner puts photos behind the seasons", async ({ page, browser }) => {
  test.slow(); // loads the page several times
  const api = page.request;
  expect((await api.post("/api/login", { data: { password: PASSWORD } })).ok()).toBe(true);
  const before = (await (await api.get("/api/profile")).json()).categories;
  const context = await browser.newContext();
  try {
    expect((await api.put("/api/admin/categories", { data: { categories: [KIND, SEASONS] } })).ok()).toBe(true);

    // The owner adds a photo, in Seasons only
    await page.goto("/echoof");
    await page.getByRole("button", { name: "Filter by kind" }).click();
    await expect(page.getByRole("group", { name: "Kind" }).getByRole("button")).toHaveText(["Any", "Film"]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("group", { name: "Kind" })).toHaveCount(0);
    await page.getByRole("button", { name: "Filter by seasons" }).click();
    await page.getByLabel("Photo file for Summer").setInputFiles({ name: "beach.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByRole("button", { name: "Remove photo for Summer" })).toBeVisible();

    // Visitors see it, and can't change it
    const visitor = await context.newPage();
    await visitor.goto("/echoof?view=feed");
    await visitor.getByRole("button", { name: "Filter by seasons" }).click();
    const list = visitor.getByRole("group", { name: "Seasons" });
    await expect(list.getByRole("button")).toHaveText(["Any", "Summer", "Winter"]);
    await expect(list.getByRole("button", { name: "Summer" })).toHaveClass(/chrome-button-photo/);
    await expect(list.getByRole("button", { name: "Winter" })).not.toHaveClass(/chrome-button-photo/);
    expect((await visitor.request.delete("/api/admin/option-photos/summer")).status()).toBe(401);
    await visitor.keyboard.press("ArrowDown");
    await visitor.keyboard.press("ArrowDown");
    await visitor.keyboard.press("Enter");
    await expect(visitor).toHaveURL(/seasons=summer/);
    await expect(visitor.getByRole("button", { name: "Filter by seasons: Summer" })).toBeFocused();

    // A photo goes with its option
    const { optionPhotos } = await (await api.get("/api/profile")).json();
    expect((await api.get(optionPhotos.summer)).ok()).toBe(true);
    expect((await api.put("/api/admin/option-photos/nosuchtag", { multipart: { photo: { name: "a.png", mimeType: "image/png", buffer: PNG } } })).status()).toBe(400);
    await api.put("/api/admin/categories", { data: { categories: [KIND] } });
    expect((await (await api.get("/api/profile")).json()).optionPhotos).toEqual({});
    expect((await api.get(`${optionPhotos.summer}?gone`)).status()).toBe(404);
  } finally {
    await api.put("/api/admin/categories", { data: { categories: before } });
    await context.close();
  }
});
