import { expect, test } from "@playwright/test";
import { cleanSocials, NO_SOCIALS } from "../src/shared/socials";

const PASSWORD = process.env.ADMIN_PASSWORD ?? "change-me";

test("social links only go to their own site", () => {
  expect(cleanSocials({ instagram: "@echo.of_lamb", pinterest: "pinterest.com.au/lamb", youtube: "http://youtu.be/abc" })).toEqual({
    instagram: "https://www.instagram.com/echo.of_lamb",
    pinterest: "https://pinterest.com.au/lamb",
    youtube: "https://youtu.be/abc",
  });
  expect(cleanSocials({ youtube: "  " })).toEqual(NO_SOCIALS);
  for (const bad of [
    { instagram: "javascript:alert(1)" },
    { instagram: "https://instagram.com.evil.com/x" },
    { instagram: "https://instagram.com@evil.com/x" },
    { pinterest: "https://pinterest.evil.com/x" },
    { youtube: "https://notyoutube.com/x" },
  ])
    expect(() => cleanSocials(bad), JSON.stringify(bad)).toThrow();
});

test("the owner adds social links; both pages show the ones filled in", async ({ page, browser }) => {
  test.slow(); // loads the pages several times
  const api = page.request;
  expect((await api.post("/api/login", { data: { password: PASSWORD } })).ok()).toBe(true);
  const before = (await (await api.get("/api/profile")).json()).socials;
  const context = await browser.newContext();
  try {
    await api.put("/api/admin/socials", { data: NO_SOCIALS });
    const visitor = await context.newPage();
    await visitor.goto("/about");
    await expect(visitor.getByRole("navigation", { name: "Site" })).toBeVisible();
    await expect(visitor.getByRole("region", { name: "Social media" })).toHaveCount(0);
    expect((await visitor.request.put("/api/admin/socials", { data: {} })).status()).toBe(401);

    await page.goto("/about");
    await page.getByRole("button", { name: "Add social links" }).click();
    const form = page.getByRole("form", { name: "Social media links" });
    await form.getByLabel("YouTube").fill("https://example.com");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("alert")).toContainText("YouTube");
    await form.getByLabel("YouTube").fill("");
    await form.getByLabel("Instagram").fill("@echooflamb");
    await form.getByLabel("Pinterest").fill("pinterest.com/echooflamb");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Edit links" })).toBeVisible();

    for (const path of ["/about", "/contact"]) {
      await visitor.goto(path);
      const links = visitor.getByRole("region", { name: "Social media" }).getByRole("link");
      await expect(links).toHaveCount(2);
      await expect(links.first()).toHaveAttribute("href", "https://www.instagram.com/echooflamb");
      await expect(links.last()).toHaveAttribute("href", "https://pinterest.com/echooflamb");
      await expect(visitor.getByRole("button", { name: "Edit links" })).toHaveCount(0);
    }
  } finally {
    await api.put("/api/admin/socials", { data: before });
    await context.close();
  }
});
