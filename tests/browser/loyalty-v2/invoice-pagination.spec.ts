import { test, expect } from '@playwright/test';

// Exercise the real Vue/Vuetify screen with synthetic server pages, never production data.
for (const width of [1440, 390]) {
    test(`facturas a ${width}px: páginas de 20 sin saltos y filtro de 13 registros`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.goto('/login');
        await page.locator('input[type=email]').fill('admin@lemus.test');
        await page.locator('input[type=password]').fill('LocalTesting123!');
        await page.locator('button[type=submit]').click();
        await page.waitForURL((url) => url.pathname !== '/login');
        await page.goto('/invoices');

        await page.route('**/invoices?*', async (route) => {
            const response = await route.fetch();
            const body = await response.json();
            const url = new URL(route.request().url());
            const filtered = url.searchParams.has('date_from');
            const total = filtered ? 13 : 43;
            const current = Number(url.searchParams.get('page') || 1);
            const start = (current - 1) * 20;
            const data = Array.from({ length: Math.max(0, Math.min(20, total - start)) }, (_, index) => {
                const id = start + index + 1;
                return {
                    id,
                    sale_number: `QA-FACT-${String(id).padStart(3, '0')}`,
                    client_name: `Clienta QA ${id}`,
                    sold_at_display: '17/12/2026, 10:00 a. m.',
                    sold_by: { id: 1, name: 'Administración QA' },
                    total: '100.00',
                    status: 'completed',
                    status_label: 'Completada',
                    payment_method_label: 'Efectivo',
                    proof_status: 'not_applicable',
                    proof_status_label: 'No aplica',
                    show_url: `/invoices/${id}`,
                    receipt_url: `/sales/${id}/receipt`,
                    can_cancel: false,
                    transfer_payment: null,
                };
            });
            body.props.invoices = { data, meta: { current_page: current, last_page: Math.ceil(total / 20), total } };
            await route.fulfill({ response, json: body });
        });

        if (width === 390) await page.getByRole('button', { name: 'Filtros', exact: true }).click();
        const filters = page.locator(width === 390 ? '.invoice-mobile-filters' : '.invoice-desktop-filters');
        // A nonempty search makes the first request interceptable, without injecting an app session.
        await filters.getByLabel('Número o clienta').fill('QA-FACT');
        await filters.getByRole('button', { name: 'Aplicar', exact: true }).click();
        const records = page.locator(width === 390 ? '.invoice-mobile-card' : '.invoice-desktop-table tbody tr');
        await expect(records).toHaveCount(20);
        const seen: string[] = [];
        for (const [pageNumber, count] of [
            [1, 20],
            [2, 20],
            [3, 3],
        ]) {
            if (pageNumber > 1) await page.getByRole('button', { name: 'Next page', exact: true }).click();
            await expect(records).toHaveCount(count);
            await expect(records.first()).toContainText(`QA-FACT-${String((pageNumber - 1) * 20 + 1).padStart(3, '0')}`);
            const numbers = await records.locator(width === 390 ? '.invoice-card-heading strong' : 'td:first-child strong').allTextContents();
            expect(numbers).toEqual(Array.from({ length: count }, (_, index) => `QA-FACT-${String((pageNumber - 1) * 20 + index + 1).padStart(3, '0')}`));
            seen.push(...numbers);
        }
        expect(new Set(seen).size).toBe(43);
        await filters.getByLabel('Desde', { exact: true }).fill('2026-12-17');
        await filters.getByLabel('Hasta', { exact: true }).fill('2026-12-17');
        await filters.getByRole('button', { name: 'Aplicar', exact: true }).click();
        await expect(records).toHaveCount(13);
        await expect(records.last()).toContainText('QA-FACT-013');
        await expect(page.locator('.v-pagination')).toHaveCount(0);
    });
}
