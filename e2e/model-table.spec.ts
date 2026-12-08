// Resort page ModelTable (spec §8.7.5): the Open-Meteo models for today and the next two days, one column per model.
// Open-Meteo gets a canned body (C.5 shape) in which HRRR ends after two days.
import { expect, pinTime, test } from './fixtures.ts';

const DAYS = ['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11'];
const daily = {
  time: DAYS,
  snowfall_sum_ncep_hrrr_conus: [1.2, 3.4, null, null, null, null, null],
  snowfall_sum_ncep_nbm_conus: [1, 2, 3, 0, 0, 0, 0],
  snowfall_sum_ecmwf_ifs: [0.8, 2.5, 4, 0, 0, 0, 0],
  snowfall_sum_ncep_gfs_global: [0.5, 1.5, 2, 0, 0, 0, 0],
};
const BODY = JSON.stringify(Array.from({ length: 6 }, () => ({ daily, hourly: { time: [] } })));

test('resort page shows the model table with HRRR, NBM, ECMWF and GFS columns', async ({ page }) => {
  await pinTime(page, '2027-01-05T13:30:00Z');
  await page.route('https://api.open-meteo.com/**', (route) =>
    route.fulfill({ contentType: 'application/json', body: BODY }),
  );
  await page.goto('/#/resort/alta');
  const table = page.getByTestId('weather').getByTestId('model-table');
  await expect(table.locator('thead th[data-model]')).toHaveText(['HRRR', 'NBM', 'ECMWF', 'GFS']);
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect(table.locator('tbody tr').first().locator('th')).toHaveText('Today');
  // ECMWF arrives at Open-Meteo's 7:1 and is shown at 12:1 (2.5 x 12/7).
  await expect(table.locator('tr[data-date="2027-01-06"] td[data-model="ecmwf_ifs"]')).toContainText('4.3″');
  await expect(table.locator('tr[data-date="2027-01-07"] td[data-model="ncep_hrrr_conus"]')).toContainText('—');
});

// The snowfall normalizer runs once, on the fresh payload: the shared cache (v2) is read back as is, and an older
// v1 cache (stored unnormalized) is dropped and refetched.
const NOW = '2027-01-05T13:30:00Z';
const ecmwfCell = (page: import('@playwright/test').Page) =>
  page.getByTestId('model-table').locator('tr[data-date="2027-01-06"] td[data-model="ecmwf_ifs"]');
const bodyWith = (ecmwf: number) =>
  JSON.stringify(
    Array.from({ length: 6 }, () => ({
      daily: { ...daily, snowfall_sum_ecmwf_ifs: [0.8, ecmwf, 4, 0, 0, 0, 0] },
      hourly: { time: [] },
    })),
  );

test('a reload reads the v2 cache without scaling twice; a v1 cache is dropped', async ({ page }) => {
  let fetches = 0;
  await pinTime(page, NOW);
  await page.route('https://api.open-meteo.com/**', (route) => {
    fetches++;
    return route.fulfill({ contentType: 'application/json', body: BODY });
  });
  await page.goto('/#/resort/alta');
  await expect(ecmwfCell(page)).toContainText('4.3″');
  await page.reload(); // the cache is minutes old: no fetch, the stored (already scaled) value as is
  await expect(ecmwfCell(page)).toContainText('4.3″');
  expect(fetches).toBe(1);

  await page.evaluate(
    ({ at, data }) =>
      localStorage.setItem(
        'utahsnow.om',
        JSON.stringify({ v: 1, at, data: JSON.parse(data), retryAfter: 0, nextTry: 0, fails: 0, claimAt: 0 }),
      ),
    { at: Date.parse(NOW), data: bodyWith(9) },
  );
  await page.unroute('https://api.open-meteo.com/**');
  await page.route('https://api.open-meteo.com/**', (route) =>
    route.fulfill({ contentType: 'application/json', body: bodyWith(7) }),
  );
  await page.reload();
  await expect(ecmwfCell(page)).toContainText('12″'); // the fresh 7 at 12:1, not the v1 cache's 9 or 15.4
});
