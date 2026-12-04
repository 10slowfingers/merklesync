import { expect, test } from '@playwright/test';

async function resetDemo(baseURL: string) {
  const resp = await fetch(`${baseURL}/api/demo/reset`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scenario: 'saha' }),
  });
  expect(resp.ok).toBe(true);
}

test('split-screen live demo converges stock (+3), merged note, and >90% savings', async ({
  page,
  baseURL,
}) => {
  await resetDemo(baseURL!);
  await page.goto('/');

  const tech = page.getByTestId('panel-tech-1');
  const depot = page.getByTestId('panel-depot-1');

  await expect(tech.getByTestId('inv-qty-conta')).toHaveText('10', { timeout: 15_000 });
  await expect(depot.getByTestId('inv-qty-conta')).toHaveText('10', { timeout: 15_000 });

  // Technician goes offline
  await tech.getByRole('button', { name: 'Çevrimdışı Ol' }).click();
  await expect(tech.getByText('Çevrimdışı', { exact: true })).toBeVisible();

  // Offline quick field input + diagnostic note edit
  await tech
    .getByPlaceholder('Ne yaptınız? Örn: "2 adet conta kullandım"')
    .fill('3 nolu vanayı değiştirdim, 2 adet conta kullandım');
  await tech.getByRole('button', { name: 'Ayrıştır' }).click();
  await tech.getByRole('button', { name: 'Uygula ⏎' }).first().click();
  await expect(tech.getByTestId('inv-qty-conta')).toHaveText('8');

  await tech.getByRole('button', { name: 'Düzenle' }).click();
  await tech.locator('textarea').fill('Ana vanada sızıntı var, basınç düşüyor.');
  await tech.getByRole('button', { name: 'Kaydet' }).click();

  // Depot (online) increments Conta +5 and updates note
  const depotPlus = depot.getByRole('button', { name: 'Conta DN50 artır' });
  for (let i = 0; i < 5; i++) {
    await depotPlus.click();
  }
  await expect(depot.getByTestId('inv-qty-conta')).toHaveText('15');

  await depot.getByRole('button', { name: 'Düzenle' }).click();
  await depot.locator('textarea').fill('Conta tedarikçisi değişti, yarın sabah kontrol edilmeli.');
  await depot.getByRole('button', { name: 'Kaydet' }).click();

  // Technician reconnects
  await tech.getByRole('button', { name: 'Yeniden Bağlan' }).click();

  // Both panels converge to 13 and display merged note with both facts + originals
  await expect(tech.getByTestId('inv-qty-conta')).toHaveText('13', { timeout: 15_000 });
  await expect(depot.getByTestId('inv-qty-conta')).toHaveText('13', { timeout: 15_000 });

  await expect(tech.getByRole('button', { name: /Orijinalleri göster \(2\)/ })).toBeVisible({
    timeout: 15_000,
  });
  await expect(depot.getByRole('button', { name: /Orijinalleri göster \(2\)/ })).toBeVisible({
    timeout: 15_000,
  });

  await expect(tech.getByText(/Ana vanada sızıntı var/)).toBeVisible();
  await expect(depot.getByText(/Conta tedarikçisi değişti/)).toBeVisible();

  const pctText = await page.getByTestId('bandwidth-savings-pct').textContent();
  const pct = Number.parseFloat((pctText ?? '').replace('%', ''));
  expect(pct).toBeGreaterThan(90);
});

test('two separate browser contexts survive real setOffline + F5 reload and converge', async ({
  browser,
  baseURL,
}) => {
  await resetDemo(baseURL!);

  const ctxA = await browser.newContext({ baseURL });
  const ctxB = await browser.newContext({ baseURL });
  try {
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    await pageA.goto('/?node=field-A&label=EkipA');
    await pageB.goto('/?node=field-B&label=EkipB');

    // Wait for SW ready on pageA so offline reload works from cache
    await pageA.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    await pageA.getByRole('button', { name: 'Stok' }).click();
    await pageB.getByRole('button', { name: 'Stok' }).click();
    await expect(pageA.getByTestId('inv-qty-conta')).toHaveText('10', { timeout: 15_000 });
    await expect(pageB.getByTestId('inv-qty-conta')).toHaveText('10', { timeout: 15_000 });

    // Real browser offline on ctxA
    await ctxA.setOffline(true);

    const minusA = pageA.getByRole('button', { name: 'Conta DN50 azalt' });
    await minusA.click();
    await minusA.click();
    await expect(pageA.getByTestId('inv-qty-conta')).toHaveText('8');

    // Reload pageA while STILL offline (tests PWA + IndexedDB persistence)
    await pageA.reload();
    await pageA.getByRole('button', { name: 'Stok' }).click();
    await expect(pageA.getByTestId('inv-qty-conta')).toHaveText('8', { timeout: 10_000 });

    // pageB (online) increments +5
    const plusB = pageB.getByRole('button', { name: 'Conta DN50 artır' });
    for (let i = 0; i < 5; i++) {
      await plusB.click();
    }
    await expect(pageB.getByTestId('inv-qty-conta')).toHaveText('15');

    // Bring ctxA back online and verify convergence to 13
    await ctxA.setOffline(false);
    await expect(pageA.getByTestId('inv-qty-conta')).toHaveText('13', { timeout: 15_000 });
    await expect(pageB.getByTestId('inv-qty-conta')).toHaveText('13', { timeout: 15_000 });
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});
