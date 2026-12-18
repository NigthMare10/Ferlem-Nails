import { test, expect, type Page } from '@playwright/test';

async function openDetail(page: Page, width: number, client: string) {
    const card = page.locator('.appointment-card').filter({ hasText: client });
    if (width < 700) {
        await card.getByRole('button', { name: 'Más acciones', exact: true }).click();
        await page.getByText('Ver detalle', { exact: true }).last().click();
    } else {
        await card.getByRole('button', { name: 'Ver detalle', exact: true }).click();
    }
    await expect(page.getByRole('dialog')).toBeVisible();
}

for (const width of [1440, 390]) {
    test(`adelanto por transferencia a ${width}px: ${width === 1440 ? 'nueva cita' : 'cita existente'}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('/login');
        await page.locator('input[type=email]').fill('admin@lemus.test');
        await page.locator('input[type=password]').fill('LocalTesting123!');
        await page.locator('button[type=submit]').click();
        await page.waitForURL((url) => url.pathname !== '/login');
        const date = width === 1440 ? '2030-01-14' : '2030-01-15';
        const client = `Adelanto transferencia QA ${width}`;
        await page.goto(`/appointments?view=day&date=${date}&month=2030-01`);
        await page.getByRole('button', { name: 'Nueva cita', exact: true }).last().click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Nombre de la clienta', { exact: true }).fill(client);
        await dialog.getByLabel('Selecciona uno o varios servicios', { exact: true }).fill('Calcio');
        await page.getByRole('option', { name: 'Calcio', exact: true }).click();
        await expect(dialog.getByLabel('Hora', { exact: true })).toBeEnabled();
        await dialog.getByLabel('Hora', { exact: true }).locator('..').click();
        await page.getByRole('listbox').getByRole('option').first().click();
        if (width === 1440) {
            await dialog.getByRole('radio', { name: 'Registrar adelanto', exact: true }).check();
            await dialog.getByLabel('Monto recibido', { exact: true }).fill('100.00');
            await dialog.getByLabel('Método de pago', { exact: true }).locator('..').click();
            await page.getByRole('option', { name: 'Transferencia', exact: true }).click();
        }
        await dialog.getByRole('button', { name: 'Guardar cita', exact: true }).click();
        await page.waitForURL((url) => url.pathname === '/appointments' && url.searchParams.get('date') === date && !url.searchParams.has('view'));
        await page.goto(`/appointments?view=day&date=${date}&month=2030-01`);
        await openDetail(page, width, client);
        if (width === 390) {
            await dialog.getByRole('button', { name: 'Registrar adelanto', exact: true }).click();
            await dialog.getByLabel('Monto recibido', { exact: true }).fill('100.00');
            await dialog.getByLabel('Método de pago', { exact: true }).locator('..').click();
            await page.getByRole('option', { name: 'Transferencia', exact: true }).click();
            await dialog.getByRole('button', { name: 'Registrar adelanto', exact: true }).click();
        }
        await expect(dialog.getByText('Transferencia', { exact: true }).first()).toBeVisible();
        await expect(dialog).toContainText('100.00');
    });
}
