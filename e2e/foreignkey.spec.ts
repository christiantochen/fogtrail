import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { stubBackend } from "./stub";

async function openOrders(page: Page) {
  await stubBackend(page, [], { mysql: true });
  await page.goto("/");
  await page
    .locator(".card")
    .filter({ hasText: "shop-prod" })
    .getByRole("button", { name: "Connect", exact: true })
    .click();
  await page.getByRole("list", { name: "Tables" }).waitFor();
  await page
    .getByRole("list", { name: "Tables" })
    .getByRole("button", { name: /^orders/ })
    .click();
  await page.getByRole("table", { name: "Rows of orders" }).waitFor();
}

const views = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __rowViews: { filter?: string }[] }).__rowViews,
  );

/** The link on the customer_id value of the first row. */
const customerLink = (page: Page) =>
  page.getByRole("button", { name: /customer_id 9021, open customers\.id/ });

const answered = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __rowsAnswered?: number }).__rowsAnswered ?? 0,
  );
const rowReads = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __rowCalls?: unknown[] }).__rowCalls?.length ?? 0,
  );
const peek = (page: Page) => page.getByRole("dialog", { name: "Row details" });
const openFiltered = (page: Page) =>
  peek(page).getByRole("button", { name: "Open customers filtered" });
/** Click the key on the first order, then take the jump to the table from the dialog. */
async function jump(page: Page) {
  await customerLink(page).click();
  await openFiltered(page).click();
}

test.describe("following a foreign key", () => {
  test("a foreign key value in the grid is a link; other columns are not", async ({
    page,
  }) => {
    await openOrders(page);
    await expect(customerLink(page)).toBeVisible();
    await expect(customerLink(page)).toHaveAttribute("class", /fklink/);
    // Only the key's column has links: 3 rows, 3 links.
    await expect(page.locator(".fklink")).toHaveCount(3);
  });

  test("clicking it shows the referenced row in a dialog and goes nowhere", async ({
    page,
  }) => {
    await openOrders(page);
    const reads = await rowReads(page);
    await customerLink(page).click();
    const dialog = peek(page);
    await expect(dialog).toContainText("Example Customer One");
    await expect(dialog.locator(".rowpanel__label")).toHaveText(
      "shop.customers",
    );
    // Exactly one read followed the click, and nothing else went to the table behind.
    expect(await rowReads(page)).toBe(reads + 1);
    await expect(dialog.locator(".rowpanel__name")).toHaveText(
      "customers · id 9021",
    );
    // Read-only, one row, and the table behind is where it was.
    await expect(dialog).toContainText("Read-only · 1 row");
    await expect(
      page.getByRole("table", { name: "Rows of orders" }),
    ).toBeVisible();
    await expect(page.getByLabel("WHERE filter")).toHaveValue("");
    await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
    // One row was read, from the referenced table, and it is the only read that followed.
    const calls = await page.evaluate(
      () =>
        (
          window as unknown as {
            __rowCalls: { table: string; offset: number; count?: number }[];
          }
        ).__rowCalls,
    );
    expect(calls.at(-1)).toMatchObject({
      table: "customers",
      offset: 0,
      count: 1,
    });
    expect((await views(page)).at(-1)).toEqual({ filter: "`id` = 9021" });
    // No arrows between rows, and no way back: this is the first key.
    await expect(dialog.getByRole("button", { name: "Next row" })).toHaveCount(
      0,
    );
    await expect(
      dialog.getByRole("button", { name: "Back", exact: true }),
    ).toHaveCount(0);
  });

  test("Esc and Close leave exactly where you were, with focus back on the link", async ({
    page,
  }) => {
    await openOrders(page);
    // Focus is put on the link first: a click does not focus a button in every browser.
    await customerLink(page).focus();
    await page.keyboard.press("Enter");
    await expect(peek(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(peek(page)).toHaveCount(0);
    await expect(customerLink(page)).toBeFocused();
    await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
    await expect(page.locator(".rowpanel")).toHaveCount(0);
    await page.keyboard.press("Enter");
    await peek(page)
      .getByRole("button", { name: /^Close/ })
      .click();
    await expect(peek(page)).toHaveCount(0);
    await expect(customerLink(page)).toBeFocused();
    await expect(page.getByLabel("WHERE filter")).toHaveValue("");
  });

  test("Esc keeps the row that was open in the side panel", async ({
    page,
  }) => {
    await openOrders(page);
    await page.getByRole("row").nth(2).click();
    await expect(page.locator(".rowpanel")).toContainText("Row 2 of 3");
    await page
      .getByRole("button", { name: /customer_id 4417, open customers\.id/ })
      .click();
    await expect(peek(page)).toContainText("Example Customer Two");
    await page.keyboard.press("Escape");
    await expect(peek(page)).toHaveCount(0);
    await expect(page.locator(".rowpanel")).toContainText("Row 2 of 3");
  });

  test("Open customers filtered opens the table at that row, with the row open", async ({
    page,
  }) => {
    await openOrders(page);
    await jump(page);
    await expect(peek(page)).toHaveCount(0);
    await expect(
      page.getByRole("table", { name: "Rows of customers" }),
    ).toBeVisible();
    await expect(page.getByLabel("WHERE filter")).toHaveValue("`id` = 9021");
    await expect(page.getByText("Filtered · Rows 1–1")).toBeVisible();
    // The row that was found is open in the side panel, without another click.
    await expect(page.locator(".rowpanel")).toContainText(
      "Example Customer One",
    );
    // One panel, for the customer that was found, not the order the click came from.
    await expect(page.locator(".rowpanel")).toHaveCount(1);
    await expect(page.locator(".rowpanel")).not.toContainText("48213");
    await expect(
      page.getByRole("button", { name: "Back to orders" }),
    ).toBeVisible();
  });

  test("Back to orders returns to the same table, sort and filter", async ({
    page,
  }) => {
    await openOrders(page);
    await page.getByLabel("WHERE filter").fill("status = 'paid'");
    await page.getByLabel("WHERE filter").press("Enter");
    await expect(page.getByText("Filtered · Rows 1–2")).toBeVisible();
    await page.locator('thead th[data-col="total"] .sorthead').click();
    await expect(page.locator('thead th[data-col="total"]')).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    await page
      .getByRole("button", { name: /customer_id \d+, open customers\.id/ })
      .first()
      .click();
    await openFiltered(page).click();
    await page.getByRole("table", { name: "Rows of customers" }).waitFor();
    await page.getByRole("button", { name: "Back to orders" }).click();
    await expect(
      page.getByRole("table", { name: "Rows of orders" }),
    ).toBeVisible();
    await expect(page.getByLabel("WHERE filter")).toHaveValue(
      "status = 'paid'",
    );
    await expect(page.locator('thead th[data-col="total"]')).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    // Back is used up: no button now.
    await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
  });

  test("clearing the filter drops the Back button", async ({ page }) => {
    await openOrders(page);
    await jump(page);
    await expect(
      page.getByRole("button", { name: "Back to orders" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Clear filter" }).click();
    await expect(page.getByText("Rows 1–3")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
  });

  test("opening another table drops the Back button", async ({ page }) => {
    await openOrders(page);
    await jump(page);
    await expect(
      page.getByRole("button", { name: "Back to orders" }),
    ).toBeVisible();
    await page
      .getByRole("list", { name: "Tables" })
      .getByRole("button", { name: /^events/ })
      .click();
    await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
  });

  test("the row dialog has a chip that peeks; the arrow returns to the row dialog", async ({
    page,
  }) => {
    await openOrders(page);
    await page.getByRole("row").nth(1).click();
    await page.getByRole("button", { name: "Expand row in a dialog" }).click();
    const dialog = peek(page);
    const chip = dialog.getByRole("button", { name: "Open customers.id" });
    await expect(chip).toHaveText("→ customers.id");
    // Only the key's column has one.
    await expect(dialog.locator(".fkchip")).toHaveCount(1);
    await chip.click();
    // The peek takes the row dialog's place: one dialog, showing the customer.
    await expect(peek(page)).toHaveCount(1);
    await expect(peek(page)).toContainText("Example Customer One");
    await expect(page.getByLabel("WHERE filter")).toHaveValue("");
    await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
    // The arrow brings the order back.
    await peek(page).getByRole("button", { name: "Back", exact: true }).click();
    await expect(peek(page)).toContainText("Row 1 of 3");
    await expect(peek(page)).toContainText("48213");
    // And Esc from the peek leaves everything, not one step.
    await peek(page).getByRole("button", { name: "Open customers.id" }).click();
    await page.keyboard.press("Escape");
    await expect(peek(page)).toHaveCount(0);
    await expect(
      page.getByRole("table", { name: "Rows of orders" }),
    ).toBeVisible();
    // The side panel still has the order open, and focus is on its row, not lost.
    await expect(page.locator(".rowpanel")).toContainText("Row 1 of 3");
    await expect(page.getByRole("row").nth(1)).toBeFocused();
  });

  test("Open filtered from a peek opened in the row dialog leaves the row dialog behind", async ({
    page,
  }) => {
    await openOrders(page);
    await page.getByRole("row").nth(1).click();
    await page.getByRole("button", { name: "Expand row in a dialog" }).click();
    await peek(page).getByRole("button", { name: "Open customers.id" }).click();
    await openFiltered(page).click();
    // The order's dialog does not come back over the customer.
    await expect(
      page.getByRole("table", { name: "Rows of customers" }),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("WHERE filter")).toHaveValue("`id` = 9021");
    await page.getByRole("button", { name: "Back to orders" }).click();
    await expect(
      page.getByRole("table", { name: "Rows of orders" }),
    ).toBeVisible();
  });

  test("rows that are still the old page's cannot be followed", async ({
    page,
  }) => {
    await openOrders(page);
    await page.evaluate(() => {
      (window as unknown as { __rowDelay: number }).__rowDelay = 2000;
    });
    await page.locator('thead th[data-col="total"] .sorthead').click();
    await expect(page.locator(".fklink")).toHaveCount(0);
    // And they come back with the new rows.
    await expect(page.locator(".fklink")).toHaveCount(3);
  });

  test("a key inside the dialog replaces its row; the arrow goes back one step at a time", async ({
    page,
  }) => {
    await openOrders(page);
    await page
      .getByRole("button", { name: /customer_id 4417, open customers\.id/ })
      .click();
    await expect(peek(page)).toContainText("Example Customer Two");
    // Customer 4417 was referred by 9021: the same table, a new row, in the same dialog.
    await peek(page).getByRole("button", { name: "Open customers.id" }).click();
    await expect(peek(page)).toHaveCount(1);
    await expect(peek(page)).toContainText("Example Customer One");
    await expect(peek(page).locator(".rowpanel__name")).toHaveText(
      "customers · id 9021",
    );
    // The first customer has no referrer: nothing more to follow.
    await expect(peek(page).locator(".fkchip")).toHaveCount(0);
    await peek(page).getByRole("button", { name: "Back", exact: true }).click();
    await expect(peek(page)).toContainText("Example Customer Two");
    // Back at the first key, opened from the table: there is no step left.
    await expect(
      peek(page).getByRole("button", { name: "Back", exact: true }),
    ).toHaveCount(0);
    // Nothing was navigated all that time.
    await expect(page.getByLabel("WHERE filter")).toHaveValue("");
    await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
  });

  test("Open filtered on a chained row goes to that row, and Back returns to the order table", async ({
    page,
  }) => {
    await openOrders(page);
    await page
      .getByRole("button", { name: /customer_id 4417, open customers\.id/ })
      .click();
    await peek(page).getByRole("button", { name: "Open customers.id" }).click();
    await openFiltered(page).click();
    await expect(page.getByLabel("WHERE filter")).toHaveValue("`id` = 9021");
    await page.getByRole("button", { name: "Back to orders" }).click();
    await expect(
      page.getByRole("table", { name: "Rows of orders" }),
    ).toBeVisible();
  });

  test("a row that is not there says so, and still offers the table", async ({
    page,
  }) => {
    await openOrders(page);
    await page.evaluate(() => {
      (window as unknown as { __missingCustomer: string }).__missingCustomer =
        "9021";
    });
    await customerLink(page).click();
    await expect(peek(page)).toContainText("No row found");
    await expect(peek(page)).toContainText("customers has no row where");
    // Nothing to try again: the read worked, the row is not there.
    await expect(
      peek(page).getByRole("button", { name: "Try again" }),
    ).toHaveCount(0);
    // The table is one click away, filtered to the row that was asked for.
    await openFiltered(page).click();
    await expect(peek(page)).toHaveCount(0);
    await expect(page.getByLabel("WHERE filter")).toHaveValue("`id` = 9021");
    await expect(
      page.getByRole("button", { name: "Back to orders" }),
    ).toBeVisible();
  });

  test("a missing row in a chain: the arrow goes back to the row before, Esc leaves", async ({
    page,
  }) => {
    await openOrders(page);
    await page
      .getByRole("button", { name: /customer_id 4417, open customers\.id/ })
      .click();
    await expect(peek(page)).toContainText("Example Customer Two");
    await page.evaluate(() => {
      (window as unknown as { __missingCustomer: string }).__missingCustomer =
        "9021";
    });
    await peek(page).getByRole("button", { name: "Open customers.id" }).click();
    await expect(peek(page)).toContainText("No row found");
    await peek(page).getByRole("button", { name: "Back", exact: true }).click();
    await expect(peek(page)).toContainText("Example Customer Two");
    await peek(page).getByRole("button", { name: "Open customers.id" }).click();
    await expect(peek(page)).toContainText("No row found");
    // The scrim and Esc leave from a state with no row too.
    await page.keyboard.press("Escape");
    await expect(peek(page)).toHaveCount(0);
    await expect(
      page.getByRole("table", { name: "Rows of orders" }),
    ).toBeVisible();
  });

  test("a slow read can be cancelled, and tried again", async ({ page }) => {
    await openOrders(page);
    await page.evaluate(() => {
      (window as unknown as { __rowDelay: number }).__rowDelay = 1500;
    });
    const before = await answered(page);
    await customerLink(page).click();
    await expect(peek(page)).toContainText("Reading customers…");
    await peek(page).getByRole("button", { name: "Cancel" }).click();
    await expect(peek(page)).toContainText("Stopped.");
    // The server's late answer does not fill the dialog after it was stopped.
    await expect.poll(() => answered(page)).toBeGreaterThan(before);
    await expect(peek(page)).toContainText("Stopped.");
    await expect(peek(page)).not.toContainText("Example Customer One");
    await page.evaluate(() => {
      (window as unknown as { __rowDelay: number }).__rowDelay = 0;
    });
    await peek(page).getByRole("button", { name: "Try again" }).click();
    await expect(peek(page)).toContainText("Example Customer One");
  });

  test("a read that fails is shown, and the table is still one click away", async ({
    page,
  }) => {
    await openOrders(page);
    await page.evaluate(() => {
      (window as unknown as { __FAIL_ROWS__: boolean }).__FAIL_ROWS__ = true;
    });
    await customerLink(page).click();
    await expect(peek(page).getByRole("alert")).toContainText(
      "SELECT command denied to user",
    );
    await expect(openFiltered(page)).toBeVisible();
    await page.evaluate(() => {
      (window as unknown as { __FAIL_ROWS__: boolean }).__FAIL_ROWS__ = false;
    });
    await peek(page).getByRole("button", { name: "Try again" }).click();
    await expect(peek(page)).toContainText("Example Customer One");
  });

  for (const [width, height] of [
    [1190, 800],
    [800, 600],
  ]) {
    test(`a wide table's peek keeps its toolbar and footer inside the dialog at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openOrders(page);
      await page.evaluate(() => {
        (window as unknown as { __wideCustomer: boolean }).__wideCustomer =
          true;
      });
      await customerLink(page).click();
      const dialog = peek(page);
      // The wide row has arrived (its groups and kind tabs come with it) before anything is measured.
      await expect(
        dialog.getByRole("group", { name: "Column kind" }),
      ).toBeVisible();
      await expect(dialog).toContainText("col_25");
      const controls = [
        dialog.getByPlaceholder("Find a column or a value"),
        dialog.getByRole("group", { name: "Column kind" }),
        dialog.locator(".rowdialog__check"),
        dialog.getByRole("button", { name: "Copy row as JSON" }),
        dialog.getByRole("button", { name: /^Close/ }),
        openFiltered(page),
      ];
      for (const control of controls) await expect(control).toBeVisible();
      // Every control is inside the dialog, across and down (a wrapped bar is taller).
      await expect(async () => {
        const box = (await dialog.boundingBox())!;
        for (const control of controls) {
          const b = (await control.boundingBox())!;
          expect(b.x).toBeGreaterThanOrEqual(box.x - 0.5);
          expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width + 0.5);
          expect(b.y).toBeGreaterThanOrEqual(box.y - 0.5);
          expect(b.y + b.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
        }
      }).toPass();
      const box = (await dialog.boundingBox())!;
      // As wide as the row dialog is, not narrower.
      expect(box.width).toBeGreaterThanOrEqual(Math.min(1100, width - 32) - 1);
    });
  }

  test("a key that matches several rows shows the first and says so", async ({
    page,
  }) => {
    await openOrders(page);
    await page.evaluate(() => {
      (window as unknown as { __twinCustomer: boolean }).__twinCustomer = true;
    });
    await customerLink(page).click();
    await expect(peek(page)).toContainText("Read-only · first of several rows");
    await expect(peek(page)).toContainText("Example Customer One");
  });

  test("the columns hidden in the referenced table stay out of the peek", async ({
    page,
  }) => {
    await openOrders(page);
    await page
      .getByRole("list", { name: "Tables" })
      .getByRole("button", { name: /^customers/ })
      .click();
    await page.getByRole("table", { name: "Rows of customers" }).waitFor();
    await page.getByRole("button", { name: /^Columns/ }).click();
    await page
      .getByRole("group", { name: "Columns" })
      .getByRole("checkbox", { name: /^name\b/ })
      .uncheck({ force: true });
    await page
      .getByRole("list", { name: "Tables" })
      .getByRole("button", { name: /^orders/ })
      .click();
    await page.getByRole("table", { name: "Rows of orders" }).waitFor();
    await customerLink(page).click();
    await expect(peek(page).locator(".rowpanel__label")).toContainText(
      "1 hidden",
    );
    await expect(peek(page)).not.toContainText("Example Customer One");
    // The key to the referrer is still shown for a row that has one.
    await peek(page)
      .getByRole("button", { name: /^Close/ })
      .click();
    await page
      .getByRole("button", { name: /customer_id 4417, open customers\.id/ })
      .click();
    await expect(peek(page).locator(".fkchip")).toHaveCount(1);
  });

  test("two jumps along keys: Back goes to the table left last, then it is used up", async ({
    page,
  }) => {
    await openOrders(page);
    await page
      .getByRole("button", { name: /customer_id 4417, open customers\.id/ })
      .click();
    await openFiltered(page).click();
    await expect(page.getByLabel("WHERE filter")).toHaveValue("`id` = 4417");
    // Customer 4417 was referred by 9021: the same table, a new row, from its own grid.
    await page
      .getByRole("button", { name: /referred_by 9021, open customers\.id/ })
      .click();
    await expect(peek(page)).toContainText("Example Customer One");
    await openFiltered(page).click();
    await expect(page.getByLabel("WHERE filter")).toHaveValue("`id` = 9021");
    await expect(page.locator(".rowpanel")).toContainText(
      "Example Customer One",
    );
    // Back goes to the place left last, in customers, and not to orders.
    await page.getByRole("button", { name: "Back to customers" }).click();
    await expect(page.getByLabel("WHERE filter")).toHaveValue("`id` = 4417");
    await expect(
      page.getByRole("table", { name: "Rows of customers" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Back to/ })).toHaveCount(0);
  });

  test("a customer with no referrer has no link on that column", async ({
    page,
  }) => {
    await openOrders(page);
    await customerLink(page).click();
    await expect(peek(page)).toContainText("Example Customer One");
    await expect(peek(page).locator(".fkchip")).toHaveCount(0);
  });

  test("Enter on the link opens the peek; the arrow keys still move between rows", async ({
    page,
  }) => {
    await openOrders(page);
    const first = customerLink(page);
    await first.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("row").nth(2)).toBeFocused();
    await first.focus();
    await page.keyboard.press("Enter");
    await expect(peek(page)).toContainText("Example Customer One");
    // The row around the link did not open as well.
    await expect(page.locator(".rowpanel")).toHaveCount(0);
  });
});
