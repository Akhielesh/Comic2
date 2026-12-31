import { describe, expect, it } from 'vitest';
import { isAddOn, nameInHeading, namesProduct, sameName, sameProduct, sellsProduct, shortName } from './names.js';

describe('which product a line is about', () => {
  it('goes by the model number when there is one', () => {
    expect(namesProduct('Bosch 300 Series Dishwasher - Stainless, SHE53C85N', 'Bosch SHE53C85N')).toBe(true);
    expect(namesProduct('Bosch 300 Series SHE53C85N/01 review', 'Bosch SHE53C85N')).toBe(true);
    expect(namesProduct('Bosch 500 Series SHP65CM5N', 'Bosch SHE53C85N')).toBe(false);
    expect(namesProduct('Sony WH 1000XM5 headphones', 'Sony WH-1000XM5')).toBe(true);
    expect(namesProduct('Sony WH-1000XM4', 'Sony WH-1000XM5')).toBe(false);
  });
  it('needs every telling word when there is none', () => {
    expect(namesProduct('Brooks Adrenaline GTS 24 review: steady support', 'Brooks Adrenaline GTS 24')).toBe(true);
    expect(namesProduct('Brooks Adrenaline GTS 23', 'Brooks Adrenaline GTS 24')).toBe(false);
    expect(namesProduct('Brooks Ghost 16', 'Brooks Adrenaline GTS 24')).toBe(false);
  });
  it('keeps a Pro apart from the plain one', () => {
    expect(namesProduct('Apple AirPods Pro 2', 'Apple AirPods')).toBe(false);
    expect(namesProduct('Apple AirPods, great for pro travellers', 'Apple AirPods')).toBe(true);
    expect(sameProduct('Dyson V15 Detect', 'Dyson V15 Detect Submarine')).toBe(true);
  });
  it.each([
    ['Samsung Galaxy S24 Ultra 256GB', 'Samsung Galaxy S24', false],
    ['Samsung Galaxy S24 FE', 'Samsung Galaxy S24 Ultra', false],
    ['Samsung Galaxy S24+ 256GB', 'Samsung Galaxy S24', false],
    ['Samsung Galaxy S24+ 256GB', 'Samsung Galaxy S24 Plus', true],
    ['Samsung Galaxy S24 Ultra, unlocked', 'Samsung Galaxy S24 Ultra', true],
    ['Sony PS5 Pro Console', 'Sony PS5', false],
    ['Motorola Moto G4', 'LG G4', false],
    ['Canon EOS R6 Mark II', 'Canon EOS R6', false],
    ['Nintendo Switch 2 Console', 'Nintendo Switch', false],
    ['Nintendo Switch 2-pack grips', 'Nintendo Switch', true],
    ['Sony WH-1000XM5 Premium Headphones', 'Sony WH-1000XM5', true]
  ])('%s, asked for %s: %s', (text, name, is) => expect(namesProduct(text, name)).toBe(is));
  it.each([
    ['Fujifilm X100VI', 'Fujifilm X100V', false],
    ['Levoit Core300S', 'Levoit Core300', false],
    ['Sony WH1000XM5B', 'Sony WH-1000XM5', true],
    ['Bosch SHE53C85N/01', 'Bosch SHE53C85N', true]
  ])('takes a longer number for the same only with a shop’s own ending: %s, %s', (text, name, is) => expect(namesProduct(text, name)).toBe(is));
  it('never joins two names on a shared family number', () => {
    expect(sameProduct('Samsung Galaxy S24 Ultra 256GB', 'Samsung Galaxy S24 FE 128GB')).toBe(false);
    expect(sameProduct('Samsung Galaxy S24', 'Samsung Galaxy S24 Ultra')).toBe(false);
    expect(sameProduct('Sony PS5', 'Sony PS5 Pro')).toBe(false);
    expect(sameProduct('Bose QuietComfort Ultra Headphones', 'Bose QuietComfort Ultra Earbuds')).toBe(false);
    expect(sameProduct('Samsung Galaxy S24 Ultra 256GB Black', 'Galaxy S24 Ultra 512GB')).toBe(true);
    expect([sameName('Sony PS5', 'PS5 Sony'), sameName('Bose QC Ultra', 'Bose QC Ultra Earbuds')]).toEqual([true, false]);
  });
  it('does not take a size or a year for a model number', () => {
    expect(sameProduct('Acme Kettle 1.7L 2026', 'Acme Toaster 1.7L 2026')).toBe(false);
  });
});

describe('names out of headings and titles', () => {
  it.each([
    ['Best overall: Bosch SHE53C85N', 'Bosch SHE53C85N'],
    ['2. Miele G 5056 SCVi – Best splurge', 'Miele G 5056 SCVi'],
    ['Brooks Adrenaline GTS 24 Review', 'Brooks Adrenaline GTS 24'],
    ['Budget pick: Beko DUT25401X', 'Beko DUT25401X']
  ])('%s', (heading, name) => expect(nameInHeading(heading)).toBe(name));
  it.each(['How we tested', 'The best dishwashers for small kitchens', 'What to look for', 'Pros', 'FAQs', 'Is a third rack worth it?', 'Our Other Picks', 'Noise level', 'Frequently Asked Questions'])('nothing in “%s”', (h) => expect(nameInHeading(h)).toBeNull());

  it('shortens a shop’s title and keeps the model number', () => {
    expect(shortName('Bosch 300 Series 24" Built-In Dishwasher with Third Rack | SHE53C85N | Stainless Steel')).toBe('Bosch 300 Series 24" Built-In Dishwasher SHE53C85N');
    expect(shortName('Acme')).toBe('Acme');
  });
  it('knows a part from the thing', () => {
    expect(isAddOn('Ear cushion replacement for WH-1000XM5', 'headphones')).toBe(true);
    expect(isAddOn('Sony WH-1000XM5 with case', 'headphones')).toBe(false);
  });
  it.each<[title: string, name: string, kind: string, sells: boolean]>([
    ['Samsung Galaxy S24 Ultra Clear Case', 'Samsung Galaxy S24 Ultra', 'phone', false],
    ['Samsung Galaxy S24 Ultra 512GB Titanium Gray', 'Samsung Galaxy S24 Ultra', 'phone', true],
    ["Marvel's Spider-Man 2 - PS5", 'Sony PS5', 'game console', false],
    ["Marvel's Spider-Man 2 - PS5", 'PS5', 'game console', false],
    ['Elden Ring PS5', 'PS5', 'console', false],
    ['Sony PS5 Console Disc Edition', 'PS5', 'console', true],
    ['Sony DualSense Wireless Controller PS5', 'Sony PS5', 'console', false],
    ['Dyson V15 Detect Filter', 'Dyson V15 Detect', 'vacuum cleaner', false],
    ['Dyson V15 Detect Vacuum Filter', 'Dyson V15 Detect', 'vacuum', false],
    ['Dyson V15 Detect Cordless Vacuum with HEPA filter', 'Dyson V15 Detect', 'vacuum', true],
    ['Sony WH-1000XM5 Ear Pads Black', 'Sony WH-1000XM5', 'headphones', false],
    ['Sony WH-1000XM5 Wireless Headphones, Black', 'Sony WH-1000XM5', 'headphones', true],
    ['Apple iPhone 15 Silicone Case MagSafe', 'Apple iPhone 15', 'phone', false],
    ['LG C3 Wall Mount 55 inch', 'LG C3', 'tv', false],
    ['LG C3 OLED evo 55 inch TV', 'LG C3', 'tv', true],
    ['Bose QuietComfort Ultra Earbuds', 'Bose QuietComfort Ultra', 'headphones', false],
    ['Bose QuietComfort Ultra Headphones', 'Bose QuietComfort Ultra', 'headphones', true],
    ['Levoit Core 300 Air Purifier H13 HEPA Filter', 'Levoit Core 300', 'air purifier', true],
    ['KitchenAid Artisan Stand Mixer', 'KitchenAid Artisan', 'mixer', true],
    ['Apple Watch Series 9 45mm Midnight Aluminum Case', 'Apple Watch Series 9', 'smartwatch', true],
    ['Spigen Case Samsung Galaxy S24 Ultra', 'Spigen Samsung Galaxy S24 Ultra case', 'phone case', true]
  ])('“%s” for %s, a %s: %s', (title, name, kind, sells) => expect(sellsProduct(title, name, '', kind)).toBe(sells));
});
