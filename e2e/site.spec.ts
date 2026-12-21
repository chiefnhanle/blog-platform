import { expect, test, type Page } from "@playwright/test";
import { deflateSync } from "node:zlib";
import { COMMENTS_ON } from "../src/client/features";

const PASSWORD = process.env.ADMIN_PASSWORD ?? "change-me";

/** A small solid-colour PNG, generated so the tests need no fixture files. */
function png(width = 120, height = 80): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([0x3b, 0x82, 0xf6]))]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByPlaceholder("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("navigation", { name: "Owner controls" })).toBeVisible();
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("visitor", () => {
  test("landing page links Echo of to the gallery and Lamb to the art page", async ({ page }) => {
    await page.goto("/");
    const echo = page.getByRole("link", { name: "Echo of: open the gallery" });
    await expect(echo).toHaveAttribute("href", "/echoof");
    await expect(page.getByRole("link", { name: "Lamb: open the art page" })).toHaveAttribute("href", "/lamb");
    await noHorizontalScroll(page);
    await echo.click();
    await expect(page).toHaveURL(/\/echoof$/);
    await expect(page.getByRole("button", { name: "Gallery" })).toHaveAttribute("aria-pressed", "true");
  });

  test("landing page is exactly one screen tall and never scrolls", async ({ page }) => {
    const sizes = [[1440, 900], [1366, 600], [1024, 1366], [390, 844], [320, 568], [844, 390], [667, 300]];
    await page.goto("/");
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const splash = page.locator(".splash");
      await expect.poll(async () => (await splash.boundingBox())?.height).toBe(height);
      expect(await splash.evaluate((el) => el.scrollHeight)).toBeLessThanOrEqual(height);
      expect(await page.evaluate(() => (window.scrollTo(0, 500), document.documentElement.scrollHeight))).toBeLessThanOrEqual(height);
      await page.mouse.wheel(0, 500);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await expect(page.locator(".splash-headline")).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("navigation", { name: "Site" })).toBeInViewport({ ratio: 1 });
      await noHorizontalScroll(page);
    }
  });

  test("art page is dark with a circle that follows the pointer, and no owner controls", async ({ page }) => {
    await page.route("**/api/art", (r) => r.fulfill({ json: { video: { url: "/media/none.mp4", posterUrl: null } } }));
    await page.goto("/");
    await page.getByRole("link", { name: "Lamb: open the art page" }).click();
    await expect(page).toHaveURL(/\/lamb$/);
    await expect(page.locator("video")).toHaveCount(1);
    await page.mouse.move(120, 200);
    const x = () => page.locator(".art-stage").evaluate((el) => parseFloat(el.style.getPropertyValue("--x")));
    await expect.poll(x).toBe(120);
    // Visitors can always stop the looping video (WCAG 2.2.2), but get no owner controls
    await expect(page.getByRole("button", { name: /^(Play|Pause) video$/ })).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^(Add|Change) video$|^Remove$/ })).toHaveCount(0);
    await noHorizontalScroll(page);
    await page.goto("/art"); // the old address still works
    await expect(page).toHaveURL(/\/lamb$/);
  });

  test("sees the gallery, but no profile card, owner controls or sign-in link", async ({ page }) => {
    await page.goto("/echoof");
    await expect(page.locator("h1")).toHaveCount(1); // screen-reader-only site heading
    await expect(page.locator("section h1")).toHaveCount(0); // profile card is suppressed
    await expect(page.getByRole("button", { name: "Feed" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Gallery" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Owner controls" })).toHaveCount(0);
    await expect(page.locator('a[href="/login"]')).toHaveCount(0);
    await expect(page.locator("footer:not(article footer)")).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("Echo of Lamb on the gallery, feed and art page goes back to the landing page", async ({ page }) => {
    for (const url of ["/echoof", "/echoof?view=feed", "/lamb", "/contact"]) {
      await page.goto(url);
      await noHorizontalScroll(page);
      await page.getByRole("link", { name: "Echo of Lamb", exact: true }).click();
      await expect(page).toHaveURL("/");
      await expect(page.locator(".splash-headline")).toBeVisible();
    }
  });

  test("Work, About, Contact and Shop are in bold at the bottom of every page", async ({ page }) => {
    const { posts } = await (await page.request.get("/api/posts")).json();
    for (const path of ["/", "/art", "/echoof", "/echoof?view=feed", "/about", "/contact", "/login", `/posts/${posts[0].id}`]) {
      await page.goto(path);
      const nav = page.getByRole("navigation", { name: "Site" });
      await expect(nav.getByRole("link")).toHaveText(["Work", "About", "Contact", "Shop"]);
      await expect(nav.getByRole("link").first()).toHaveCSS("font-weight", "700");
      await expect(nav.getByRole("link", { name: "Work" })).toHaveAttribute("href", "/echoof");
      await expect(nav.getByRole("link", { name: "About" })).toHaveAttribute("href", "/about");
      await expect(nav.getByRole("link", { name: "Shop" })).toHaveAttribute("href", "https://echo-of-lamb.square.site/");
      await nav.scrollIntoViewIfNeeded();
      await expect(nav).toBeInViewport({ ratio: 1 });
    }
  });

  test("About link opens the about page, with nothing to edit", async ({ page }) => {
    await page.goto("/echoof");
    await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "About" }).click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole("heading", { name: "About" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
    expect((await page.request.put("/api/admin/about", { multipart: { text: "nope", alt: "" } })).status()).toBe(401);
    await noHorizontalScroll(page);
  });

  test("contact page sends a message; only the owner can edit its text", async ({ page }) => {
    await page.goto("/echoof");
    await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Contact" }).click();
    await expect(page).toHaveURL(/\/contact$/);
    const send = page.getByRole("button", { name: "Send" });
    await expect(send).toBeDisabled();
    await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await noHorizontalScroll(page);
    await page.getByLabel("Name").fill("A visitor");
    await page.getByLabel("Your email").fill("visitor@example.com");
    await page.getByLabel("Message").fill("Hello from the tests");
    await send.click(); // local email is only simulated
    await expect(page.getByRole("status")).toHaveText(/has been sent/, { timeout: 20_000 });
    expect((await page.request.put("/api/admin/contact", { data: { text: "nope" } })).status()).toBe(401);
    const bad = await page.request.post("/api/contact", { data: { name: "x", email: "not-an-email", message: "x" } });
    expect(bad.status()).toBe(400);
  });

  test("the bot check's passing failures don't stop a message", async ({ page }) => {
    // A stand-in for Cloudflare's script whose checks fail as many times as window.fails says
    await page.route("https://challenges.cloudflare.com/**", (r) => r.abort());
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, any>;
      w.fails = 3;
      w.shown = [];
      const check = (o: any) => setTimeout(() => (w.fails-- > 0 ? (o["error-callback"]("600010"), check(o)) : o.callback("a-token")), 150);
      let id = 0;
      const widgets: Record<string, any> = {};
      w.turnstile = {
        render: (_: HTMLElement, o: any) => (w.shown.push(o.appearance), (widgets[++id] = o), check(o), String(id)),
        reset: (i: string) => check(widgets[i]),
        remove: () => {},
      };
    });
    const sent: string[] = [];
    await page.route("**/api/contact", (r) => {
      if (r.request().method() !== "POST") return r.continue();
      sent.push(r.request().postDataJSON().turnstileToken);
      return r.fulfill({ json: { ok: true } });
    });
    const send = async () => {
      await page.getByLabel("Name").fill("Visitor");
      await page.getByLabel("Your email").fill("visitor@example.com");
      await page.getByLabel("Message").fill("Hello");
      await page.getByRole("button", { name: "Send" }).click();
    };
    await page.goto("/contact");
    await send();
    await expect(page.getByRole("status")).toHaveText(/has been sent/);
    expect(sent).toEqual(["a-token"]);
    expect(await page.evaluate(() => (window as any).shown.at(-1))).toBe("always"); // shown after two failures

    // Failing for good says so; sending again starts a new check
    await page.evaluate(() => ((window as any).fails = 1000));
    await page.reload();
    await page.evaluate(() => ((window as any).fails = 1000));
    await expect(page.getByRole("alert")).toHaveText(/didn't pass \(error 600010\)/);
    await page.evaluate(() => ((window as any).fails = 0));
    await send();
    await expect(page.getByRole("status")).toHaveText(/has been sent/);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("the gallery's old address forwards, filters and all", async ({ page }) => {
    await page.goto("/gallery");
    await expect(page).toHaveURL("/echoof");
    await page.goto("/gallery?view=feed&type=writing");
    await expect(page).toHaveURL("/echoof?view=feed&type=writing");
    await expect(page.getByRole("button", { name: "Feed" })).toHaveAttribute("aria-pressed", "true");
  });

  test("admin API is locked", async ({ request }) => {
    const res = await request.post("/api/admin/posts", { data: { content: "nope" } });
    expect(res.status()).toBe(401);
  });

  test("gallery is the default view; feed is the other tab", async ({ page }) => {
    await page.goto("/echoof");
    await expect(page.getByRole("button", { name: "Gallery" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Feed" }).click();
    await expect(page.getByRole("button", { name: "Feed" })).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/view=feed/);
    await noHorizontalScroll(page);
  });
});

test.describe("owner", () => {
  test("post a photo, like it, get an anonymous comment, moderate, delete", async ({ page, context }) => {
    const caption = `e2e post ${Date.now()}`;
    await signIn(page);

    // New post from the floating + button
    await page.getByRole("button", { name: "New post" }).click();
    const dialog = page.getByRole("dialog", { name: "New post" });
    await expect(dialog).toBeVisible();
    await dialog.locator("textarea").fill(caption);
    await dialog.locator('input[type="file"]').setInputFiles({ name: "blue.png", mimeType: "image/png", buffer: png() });
    await dialog.getByPlaceholder("Describe this image (alt text)").fill("a blue rectangle");
    await dialog.getByRole("button", { name: "Post", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    const card = page.locator("article", { hasText: caption });
    await expect(card).toBeVisible();
    await expect(card.locator('img[alt="a blue rectangle"]')).toBeVisible();

    // Like / unlike
    // exact: a plain "Like" name would also match the "Unlike" button
    await card.getByRole("button", { name: "Like", exact: true }).click();
    await expect(card.getByRole("button", { name: "Unlike", exact: true })).toContainText("1");
    await card.getByRole("button", { name: "Unlike", exact: true }).click();
    await expect(card.getByRole("button", { name: "Like", exact: true })).toContainText("Like");

    // Open the post
    await card.locator('a[href^="/posts/"]').first().click();
    const postUrl = page.url();

    // Comment anonymously from a separate, signed-out browser context, then the owner hides it
    if (COMMENTS_ON) {
      const visitor = await context.browser()!.newContext();
      const vpage = await visitor.newPage();
      await vpage.goto(postUrl);
      await vpage.getByPlaceholder("Leave a comment").fill("lovely shot");
      await vpage.getByRole("button", { name: "Comment", exact: true }).click();
      await expect(vpage.locator("article", { hasText: "lovely shot" })).toBeVisible();
      await expect(vpage.locator("article", { hasText: "lovely shot" })).toContainText("Anonymous");
      await visitor.close();

      // Owner hides the comment
      await page.reload();
      const comment = page.locator("article", { hasText: "lovely shot" });
      await comment.getByTitle("Hide").click();
      await expect(comment).toContainText("(hidden)");
    }

    // Delete the post
    page.once("dialog", (d) => d.accept());
    await page.locator("article", { hasText: caption }).getByRole("button", { name: "Delete post" }).click();
    await expect(page).toHaveURL(/\/echoof$/);
    await expect(page.locator("article", { hasText: caption })).toHaveCount(0);
  });

  test("everything about a post can be edited: words, date, photos, descriptions and tile", async ({ page }) => {
    test.slow(); // many steps
    await page.emulateMedia({ reducedMotion: "reduce" }); // the moving background is slow to draw without a GPU
    const caption = `e2e edit ${Date.now()}`;
    await signIn(page);
    const api = page.request;
    const upload = async () => {
      const file = { name: "a.png", mimeType: "image/png", buffer: png() };
      return (await (await api.post("/api/admin/media", { multipart: { kind: "photo", file, width: "120", height: "80" } })).json()) as { id: string; url: string };
    };
    const [a, b] = [await upload(), await upload()];
    const layout = { frame: "original", size: 1 };
    const media = [{ id: a.id, alt: "first" }, { id: b.id, alt: "second" }];
    const post = await (await api.post("/api/admin/posts", { data: { content: caption, media, layout } })).json();

    // From the post's own page
    await page.goto(`/posts/${post.id}`);
    await page.getByRole("button", { name: "Edit post" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit post" });
    const save = dialog.getByRole("button", { name: "Save" });
    await expect(save).toBeDisabled(); // nothing changed yet
    await expect(dialog.locator("textarea")).toHaveValue(caption);

    // Closing with edits asks first; refusing keeps them
    await dialog.locator("textarea").fill(`${caption} changed #e2etag`);
    page.once("dialog", (d) => d.dismiss());
    await page.keyboard.press("Escape");
    await expect(dialog.locator("textarea")).toHaveValue(`${caption} changed #e2etag`);

    // New date, second photo first, the other removed, a new one added, all described; an oval tile
    await dialog.getByLabel("Date and time").fill("2025-03-04T15:06");
    await dialog.getByRole("button", { name: "Move earlier" }).nth(1).click();
    await dialog.getByRole("button", { name: "Remove image" }).nth(1).click();
    await dialog.locator('input[type="file"]').setInputFiles({ name: "new.png", mimeType: "image/png", buffer: png(90, 90) });
    await dialog.getByPlaceholder("Alt text").nth(0).fill("second, described again");
    await dialog.getByPlaceholder("Alt text").nth(1).fill("new one");
    await dialog.getByRole("radio", { name: "Oval" }).click();
    await save.click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
    await expect(page.locator("article", { hasText: `${caption} changed` })).toContainText("2025");

    const { post: saved } = await (await api.get(`/api/posts/${post.id}`)).json();
    expect(saved.content).toBe(`${caption} changed #e2etag`);
    const local = await page.evaluate(() => new Date("2025-03-04T15:06").toISOString());
    expect(saved.createdAt).toBe(local);
    expect(saved.media.map((m: { alt: string }) => m.alt)).toEqual(["second, described again", "new one"]);
    expect(saved.media[0].id).toBe(b.id);
    expect(saved.layout.frame).toBe("oval");
    expect((await api.get(a.url)).status()).toBe(404); // the removed photo's file is gone
    expect((await api.get(b.url)).status()).toBe(200);

    // An edit that leaves the date alone keeps it to the millisecond; two posts never share one; no future dates
    const body = { content: caption, media: saved.media, layout: saved.layout };
    const kept = await (await api.put(`/api/admin/posts/${post.id}`, { data: body })).json();
    expect(kept.createdAt).toBe(local);
    const other = await (await api.post("/api/admin/posts", { data: { content: `${caption} other`, media: [], layout } })).json();
    const clash = await (await api.put(`/api/admin/posts/${other.id}`, { data: { content: "x", media: [], layout, createdAt: local } })).json();
    expect(Date.parse(clash.createdAt)).toBe(Date.parse(local) + 1);
    const bad = async (data: object) => (await api.put(`/api/admin/posts/${post.id}`, { data: { ...body, ...data } })).status();
    expect(await bad({ createdAt: "2999-01-01T00:00:00Z" })).toBe(400);
    expect(await bad({ createdAt: "nonsense" })).toBe(400);
    expect(await bad({ content: " ", media: [] })).toBe(400);
    // Another post's photo can't be taken
    await api.put(`/api/admin/posts/${other.id}`, { data: { content: "thief", media: [{ id: b.id, alt: "" }], layout } });
    expect((await (await api.get(`/api/posts/${post.id}`)).json()).post.media).toHaveLength(2);

    // Clean up, and only the owner can edit
    await api.delete(`/api/admin/posts/${other.id}`);
    await api.delete(`/api/admin/posts/${post.id}`);
    await api.post("/api/logout");
    expect((await api.put(`/api/admin/posts/${post.id}`, { data: body })).status()).toBe(401);
  });

  test("a PDF and a photo post as one document that scrolls down", async ({ page, browser }) => {
    // Make a 3-page PDF with the browser itself, so no fixture file is needed
    const gen = await browser.newPage();
    await gen.setContent([1, 2, 3].map((n) => `<p style="font-size:80px;break-after:page">Page ${n}</p>`).join(""));
    const pdf = await gen.pdf({ format: "A4" });
    await gen.close();

    await signIn(page);
    await page.getByRole("button", { name: "New post" }).click();
    const caption = `carousel test ${Date.now()}`;
    await page.locator("textarea").fill(caption);
    await page.locator('input[type="file"]').setInputFiles([
      { name: "photo.png", mimeType: "image/png", buffer: png() },
      { name: "deck.pdf", mimeType: "application/pdf", buffer: pdf },
    ]);
    const strip = page.getByRole("list", { name: "Images in this post" }).locator("li");
    await expect(strip).toHaveCount(4, { timeout: 30_000 }); // photo + 3 pages
    await expect(page.locator('input[placeholder="Alt text"]').nth(1)).toHaveValue("deck, page 1 of 3");
    await page.getByRole("button", { name: "Post", exact: true }).click();

    const post = page.locator("article", { hasText: caption });
    const doc = post.getByRole("region", { name: "4 pages" });
    await expect(doc).toContainText("1 / 4");
    await doc.getByRole("button", { name: "Next page" }).click();
    await expect(doc).toContainText("2 / 4");
    // It moved down, not sideways
    const track = doc.locator("div.snap-y");
    expect(await track.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await noHorizontalScroll(page);

    page.once("dialog", (d) => d.accept());
    await post.getByRole("button", { name: "Delete post" }).click();
    await expect(post).toHaveCount(0);
  });

  test("a post's gallery tile takes a shape and size, and the gallery's edit view changes it", async ({ page }) => {
    const alt = `tile ${Date.now()}`;
    await signIn(page);
    await page.getByRole("button", { name: "New post" }).click();
    const dialog = page.getByRole("dialog", { name: "New post" });
    await dialog.locator('input[type="file"]').setInputFiles({ name: "tile.png", mimeType: "image/png", buffer: png() });
    await dialog.getByPlaceholder("Describe this image (alt text)").fill(alt);
    await dialog.getByRole("radio", { name: "Oval" }).click();
    await dialog.getByRole("slider").fill("2");
    await dialog.getByRole("button", { name: "Post", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    await page.goto("/echoof");
    const tile = page.locator(`a:has(img[alt="${alt}"])`);
    await expect(tile).toHaveCSS("border-radius", "50%");
    const box = await tile.boundingBox();
    expect(box!.height / box!.width).toBeCloseTo(5 / 4, 1); // oval = 4:5 portrait ellipse
    await noHorizontalScroll(page);

    // Edit view: make it a square, smaller, and save
    await page.getByRole("button", { name: "Edit layout" }).click();
    const editing = page.locator(`div[data-created]:has(img[alt="${alt}"])`);
    await editing.getByRole("combobox", { name: "Tile shape" }).selectOption("square");
    await editing.getByRole("button", { name: "Smaller" }).click();
    await expect(editing).toContainText("1.75×");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: "Edit layout" })).toBeVisible();

    await page.reload();
    await expect(tile).not.toHaveCSS("border-radius", "50%");
    const sq = await tile.boundingBox();
    expect(sq!.height / sq!.width).toBeCloseTo(1, 1);

    // Clean up
    await tile.click();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Delete post" }).click();
    await expect(page).toHaveURL(/\/echoof$/);
  });

  for (const [path, name] of [["/about", "About"], ["/contact", "Contact"]]) {
    test(`the ${name.toLowerCase()} page is written like a document, with images among the text`, async ({ page, isMobile }) => {
      test.slow(); // many steps
      await page.emulateMedia({ reducedMotion: "reduce" }); // the moving background is slow to draw without a GPU
      await signIn(page);
      const load = async () => (await page.request.get(`/api${path}`)).json();
      test.skip((await load()).blocks.length > 0, `would replace the local ${name} page`);
      const edit = () => page.getByRole("button", { name: "Edit" }).click();
      const save = async () => {
        await page.getByRole("button", { name: "Save" }).click();
        await expect(page.getByRole("button", { name: "Edit" })).toBeVisible({ timeout: 20_000 });
      };
      const box = page.getByLabel(`${name} text`, { exact: true });
      const bar = page.getByRole("toolbar", { name: "Text formatting" });
      const tools = page.getByRole("toolbar", { name: "Image" });
      const figure = box.locator(".doc-image");
      const addImage = () => page.getByLabel(`${name} text: image files`).setInputFiles({ name: "a.png", mimeType: "image/png", buffer: png(600, 400) });
      await page.goto(path);
      await edit();

      // Three lines: the first bold, huge and centred, the second plain <b> that must stay as words
      await box.click();
      await page.keyboard.type("Title line");
      await page.keyboard.press("Enter");
      await page.keyboard.type("<b>not bold</b>");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Last line");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("Home");
      await page.keyboard.press("Shift+End");
      await bar.getByRole("button", { name: "Bold" }).click();
      await expect(bar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
      await bar.getByLabel("Text size").selectOption("huge");
      await bar.getByRole("button", { name: "Centre" }).click();

      // An image goes in after the line being written, then beside the text
      await addImage();
      await tools.getByPlaceholder("Describe this image (alt text)").fill("A sized tile");
      await tools.getByRole("button", { name: "Image on the right" }).click();
      await tools.getByLabel("Image size").fill("40");
      await save();
      await page.reload();

      const title = page.locator(".rich-text").getByText("Title line");
      await expect(title).toBeVisible({ timeout: 20_000 });
      await expect(title).toHaveCSS("font-weight", "700");
      expect(await title.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(30);
      await expect(title).toHaveCSS("text-align", "center");
      await expect(page.getByText("<b>not bold</b>")).toHaveCSS("font-weight", "400");
      await noHorizontalScroll(page);
      const saved = await load();
      const key = saved.blocks[1].image;
      expect(saved.blocks).toEqual([
        { align: "center", runs: [{ text: "Title line", bold: true, size: "huge" }] },
        { image: key, alt: "A sized tile", width: 600, height: 400, size: 40, side: "right" },
        { runs: [{ text: "<b>not bold</b>" }] },
        { runs: [{ text: "Last line" }] },
      ]);

      // Beside the text where there's room, above it (and twice the size) where there isn't
      const img = page.getByRole("img", { name: "A sized tile" });
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(600);
      const ratio = () => img.evaluate((el) => el.clientWidth / el.closest(".rich-text")!.clientWidth);
      const beside = async () => (await page.getByText("<b>not bold</b>").boundingBox())!.y < (await img.boundingBox())!.y + (await img.boundingBox())!.height;
      expect(await ratio()).toBeCloseTo(isMobile ? 0.8 : 0.4, 1);
      expect(await beside()).toBe(!isMobile);
      for (const width of [320, 768, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        await noHorizontalScroll(page);
        expect(await beside()).toBe(width > 600);
      }

      // Dragged by its middle above the title, then by a corner to resize it
      await page.setViewportSize({ width: 1024, height: 900 });
      await edit();
      await figure.scrollIntoViewIfNeeded();
      const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await page.mouse.up();
      };
      const area = (await box.boundingBox())!;
      let at = (await figure.boundingBox())!;
      const top = (await box.getByText("Title line").boundingBox())!;
      await drag({ x: at.x + at.width / 2, y: at.y + at.height / 2 }, { x: area.x + 60, y: top.y + 4 });
      await expect(figure).toHaveAttribute("data-side", "left");
      await expect(box.locator("> :first-child")).toHaveClass("doc-image");
      at = (await figure.boundingBox())!;
      await drag({ x: at.x + at.width, y: at.y + at.height }, { x: at.x + at.width + area.width * 0.1, y: at.y + at.height });
      await expect.poll(async () => Number(await figure.getAttribute("data-size"))).toBeGreaterThan(45);
      expect(Number(await figure.getAttribute("data-size"))).toBeLessThan(56);

      // Arrow keys move it down, a button moves a line of text, and a second image can be added
      await figure.focus();
      await page.keyboard.press("ArrowDown");
      await expect(box.locator("> :first-child")).toHaveText("Title line");
      await box.getByText("Last line").click();
      await bar.getByRole("button", { name: "Move up" }).click();
      await addImage();
      await expect(figure).toHaveCount(2);
      await save();
      const moved = await load();
      expect(moved.blocks.map((b: { image?: string; runs?: { text: string }[] }) => (b.image ? "image" : b.runs!.map((r) => r.text).join("")))).toEqual([
        "Title line",
        "image",
        "Last line",
        "image",
        "<b>not bold</b>",
      ]);
      expect(moved.blocks[1].image).toBe(key); // the same file

      // Cancel changes nothing
      await edit();
      await figure.first().focus();
      await page.keyboard.press("Delete");
      await expect(figure).toHaveCount(1);
      page.once("dialog", (d) => d.accept());
      await page.getByRole("button", { name: "Cancel" }).click();
      expect(await load()).toEqual(moved);

      // Removing an image removes its file; another page's or a made-up key is refused
      await edit();
      await figure.first().focus();
      await tools.getByRole("button", { name: "Remove image" }).click();
      await save();
      expect((await page.request.get("/media/" + key)).status()).toBe(404);
      const refused = await page.request.put(`/api/admin${path}`, {
        multipart: { blocks: JSON.stringify([{ image: "media/elsewhere.png", alt: "", width: 1, height: 1, size: null }]) },
      });
      expect(refused.status()).toBe(400);

      // Clean up
      await page.request.put(`/api/admin${path}`, { multipart: { blocks: "[]" } });
      expect(await load()).toEqual({ text: "", blocks: [] });
    });
  }

  test("a large art video uploads in pieces, plays back byte for byte, and is deleted when removed", async ({ page }) => {
    await signIn(page);
    const api = page.request;
    const before = (await (await api.get("/api/art")).json()).video;
    test.skip(before !== null, "would replace the local art video");

    const part = 20 * 1024 * 1024;
    const data = Buffer.alloc(part + 1000, 7);
    data.fill(9, part);
    expect((await api.post("/api/admin/art/upload", { data: { type: "video/mp4", size: 501 * 1024 * 1024 } })).status()).toBe(400);
    expect((await api.post("/api/admin/art/upload", { data: { type: "text/html", size: 10 } })).status()).toBe(400);
    const { key, uploadId } = await (await api.post("/api/admin/art/upload", { data: { type: "video/mp4", size: data.length } })).json();
    const parts = [];
    for (const [i, body] of [data.subarray(0, part), data.subarray(part)].entries()) {
      const res = await api.put("/api/admin/art/upload", {
        params: { key, uploadId, part: i + 1 },
        data: body,
        headers: { "content-type": "application/octet-stream" },
      });
      expect(res.ok()).toBe(true);
      parts.push(await res.json());
    }
    const done = await api.post("/api/admin/art/upload/complete", {
      multipart: { key, uploadId, parts: JSON.stringify(parts), width: "640", height: "360", poster: { name: "p.png", mimeType: "image/png", buffer: png() } },
    });
    expect(done.status()).toBe(201);
    const { video } = await (await api.put("/api/admin/art", { data: { mediaId: (await done.json()).id } })).json();
    expect(video.posterUrl).toBeTruthy();

    const tail = await api.get(video.url, { headers: { range: `bytes=${part - 2}-${part + 1}` } });
    expect(tail.status()).toBe(206);
    expect([...(await tail.body())]).toEqual([7, 7, 9, 9]);
    expect(tail.headers()["content-range"]).toBe(`bytes ${part - 2}-${part + 1}/${data.length}`);

    await api.delete("/api/admin/art");
    expect((await api.get(video.url)).status()).toBe(404);
    expect((await api.get(video.posterUrl)).status()).toBe(404);
  });

  test("settings opens from the owner bar and has a way back", async ({ page }) => {
    await signIn(page);
    await page.getByRole("navigation", { name: "Owner controls" }).getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Categories" })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL(/\/echoof$/);
  });
});

test.describe("desktop timeline", () => {
  test("jumps to a month and back to latest", async ({ page, isMobile }) => {
    test.skip(isMobile, "timeline is desktop-only");
    // Feed view: CI's two timeline fixtures are text-only posts, which the gallery grid leaves out
    await page.goto("/echoof?view=feed");
    await expect(page.getByRole("button", { name: "Feed" })).toHaveAttribute("aria-pressed", "true"); // page loaded
    const timeline = page.getByRole("complementary", { name: "Timeline" });
    const months = timeline.locator("li button");
    await page.waitForLoadState("networkidle");
    const n = await months.count();
    test.skip(n < 2, "needs posts in at least two months (run npm run seed:local)");

    await months.nth(n - 1).click(); // oldest month
    await expect(months.nth(n - 1)).toHaveAttribute("aria-current", "true");
    await timeline.getByRole("button", { name: "Latest" }).click();
    await expect(months.first()).toHaveAttribute("aria-current", "true");
  });

  test("is hidden on phones", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone-only check");
    await page.goto("/echoof");
    await expect(page.getByRole("complementary", { name: "Timeline" })).toBeHidden();
  });

  test("on phones is a month in the top bar that jumps to a month and back to latest", async ({ page, isMobile }) => {
    const picker = page.getByRole("combobox", { name: "Timeline: jump to a month" });
    await page.goto("/echoof?view=feed");
    await expect(page.getByRole("button", { name: "Feed" })).toHaveAttribute("aria-pressed", "true"); // page loaded
    if (!isMobile) return expect(picker).toBeHidden();

    await expect(picker).toBeVisible();
    await page.waitForLoadState("networkidle");
    const months = (await (await page.request.get("/api/timeline")).json()).map((m: { month: string }) => m.month);
    test.skip(months.length < 2, "needs posts in at least two months (run npm run seed:local)");
    await expect(picker).toHaveValue(months[0]);

    // Inside the bar, under the wordmark: it adds no height and overlaps nothing in it
    const box = (await picker.boundingBox())!;
    const bar = (await page.locator("div.sticky.top-0").boundingBox())!;
    const home = (await page.getByRole("link", { name: "Echo of Lamb", exact: true }).boundingBox())!;
    expect(bar.height).toBe(104);
    expect(box.y).toBeGreaterThanOrEqual(home.y + home.height);
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y + bar.height);
    expect(box.height).toBeGreaterThanOrEqual(36);

    await picker.selectOption(months.at(-1));
    await expect(page.locator("[data-created]").first()).toHaveAttribute("data-created", new RegExp("^" + months.at(-1)));
    await expect(picker).toHaveValue(months.at(-1));
    await picker.selectOption("latest");
    await expect(page.locator("[data-created]").first()).toHaveAttribute("data-created", new RegExp("^" + months[0]));
    await expect(picker).toHaveValue(months[0]);

    await page.goto("/echoof");
    await expect(picker).toBeVisible();
    await page.setViewportSize({ width: 320, height: 568 });
    await noHorizontalScroll(page);
  });
});
