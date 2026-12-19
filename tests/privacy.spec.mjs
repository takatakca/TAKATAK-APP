import { test, expect } from '@playwright/test';
test.use({baseURL:'http://127.0.0.1:3000',locale:'es-ES',viewport:{width:390,height:844}});
test('language, policies, persistence and refusal on mobile',async({page})=>{
 const external=[];
 page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:3000/'))external.push(r.url())});
 await page.goto('/');
 const select=page.getByRole('combobox');
 await expect(select).toHaveValue('es');
 await expect(page.locator('html')).toHaveAttribute('lang','es');
 await page.locator('summary').click();
 for(const lang of ['es','fr','en']){
  await select.selectOption(lang);
  await expect(page.locator('article')).toHaveAttribute('lang',lang);
  await expect(page.locator('article')).toContainText('Pierre Lévesque');
 }
 await page.getByRole('button',{name:'Reject / withdraw'}).click();
 await expect(page.getByRole('status')).toHaveText('Rejected');
 await page.reload();
 await expect(select).toHaveValue('en');
 await expect(page.getByRole('status')).toHaveText('Rejected');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 expect(external).toEqual([]);
});
test('readiness stays unavailable',async({request})=>{
 const response=await request.get('/api/health');
 expect(response.status()).toBe(503);
});
