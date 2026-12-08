'use strict';
/* Money Tracker – reading Lidl receipts (text from the receipt picture → items with products) */

// Matching ignores case and accents (the text reader sometimes drops them).
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();

// Product groups, in display order.
const GROUPS = ['Dairy & eggs', 'Meat & fish', 'Fruit', 'Vegetables', 'Bakery', 'Pantry', 'Drinks', 'Snacks & sweets',
  'Frozen', 'Household', 'Personal care', 'Deposit', 'Other'];

// First match wins. A keyword matches anywhere in the name (Hungarian compounds: "lilahagyma", "krémfehérsajt"),
// except that "|" marks a word edge: "|sor|" only matches the whole word "sör".
const PRODUCT_KEYWORDS = [
  // Specific things that would otherwise hit a shorter keyword below
  ['cukorka', 'Sweets', 'Snacks & sweets'], ['gumicukor', 'Sweets', 'Snacks & sweets'],
  ['tejfol', 'Sour cream', 'Dairy & eggs'], ['tejszin', 'Cream', 'Dairy & eggs'], ['habtejszin', 'Cream', 'Dairy & eggs'],
  ['tejcsok', 'Chocolate', 'Snacks & sweets'], ['csoki', 'Chocolate', 'Snacks & sweets'], ['csokolade', 'Chocolate', 'Snacks & sweets'],
  ['fokhagyma', 'Garlic', 'Vegetables'], ['paradicsom', 'Tomatoes', 'Vegetables'], ['ketchup', 'Sauces', 'Pantry'],
  ['tonhal', 'Tuna', 'Meat & fish'], ['lazac', 'Salmon', 'Meat & fish'], ['hal|', 'Fish', 'Meat & fish'], ['halrud', 'Fish', 'Meat & fish'],
  ['jegkrem', 'Ice cream', 'Frozen'], ['fagyi', 'Ice cream', 'Frozen'], ['pizza', 'Pizza', 'Frozen'], ['fagyasztott', 'Frozen food', 'Frozen'],
  ['visszavalt', 'Bottle deposit', 'Deposit'], ['betetdij', 'Bottle deposit', 'Deposit'],
  ['narancsle', 'Juice', 'Drinks'], ['almale', 'Juice', 'Drinks'], ['gyumolcsle', 'Juice', 'Drinks'], ['|le|', 'Juice', 'Drinks'], ['juice', 'Juice', 'Drinks'],
  ['kenyer', 'Bread', 'Bakery'], ['kifli', 'Rolls', 'Bakery'], ['zsemle', 'Rolls', 'Bakery'], ['buci', 'Rolls', 'Bakery'], ['bagett', 'Bread', 'Bakery'],
  ['croissant', 'Pastries', 'Bakery'], ['kakaos csiga', 'Pastries', 'Bakery'], ['pogacsa', 'Pastries', 'Bakery'], ['taska', 'Pastries', 'Bakery'],
  ['retes', 'Pastries', 'Bakery'], ['kalacs', 'Pastries', 'Bakery'], ['muffin', 'Pastries', 'Bakery'], ['fank', 'Pastries', 'Bakery'],
  // Dairy & eggs
  ['tej', 'Milk', 'Dairy & eggs'], ['milk', 'Milk', 'Dairy & eggs'], ['sajt', 'Cheese', 'Dairy & eggs'], ['mozzarella', 'Cheese', 'Dairy & eggs'],
  ['trappista', 'Cheese', 'Dairy & eggs'], ['gouda', 'Cheese', 'Dairy & eggs'], ['parmezan', 'Cheese', 'Dairy & eggs'], ['feta', 'Cheese', 'Dairy & eggs'],
  ['joghurt', 'Yogurt', 'Dairy & eggs'], ['skyr', 'Yogurt', 'Dairy & eggs'], ['kefir', 'Yogurt', 'Dairy & eggs'], ['turo', 'Cottage cheese', 'Dairy & eggs'],
  ['vaj', 'Butter', 'Dairy & eggs'], ['margarin', 'Butter', 'Dairy & eggs'], ['tojas', 'Eggs', 'Dairy & eggs'], ['puding', 'Dessert', 'Dairy & eggs'],
  // Meat & fish
  ['csirke', 'Chicken', 'Meat & fish'], ['pulyka', 'Turkey', 'Meat & fish'], ['sertes', 'Pork', 'Meat & fish'], ['karaj', 'Pork', 'Meat & fish'],
  ['tarja', 'Pork', 'Meat & fish'], ['marha', 'Beef', 'Meat & fish'], ['daralthus', 'Minced meat', 'Meat & fish'],
  ['sonka', 'Ham', 'Meat & fish'], ['szalami', 'Salami', 'Meat & fish'], ['kolbasz', 'Sausages', 'Meat & fish'], ['virsli', 'Sausages', 'Meat & fish'],
  ['szalonna', 'Bacon', 'Meat & fish'], ['bacon', 'Bacon', 'Meat & fish'], ['pastetom', 'Pâté', 'Meat & fish'],
  // Fruit
  ['banan', 'Bananas', 'Fruit'], ['alma', 'Apples', 'Fruit'], ['szolo', 'Grapes', 'Fruit'], ['narancs', 'Oranges', 'Fruit'], ['mandarin', 'Oranges', 'Fruit'],
  ['citrom', 'Lemons', 'Fruit'], ['lime', 'Lemons', 'Fruit'], ['eper', 'Berries', 'Fruit'], ['afonya', 'Berries', 'Fruit'], ['malna', 'Berries', 'Fruit'],
  ['korte', 'Pears', 'Fruit'], ['barack', 'Peaches', 'Fruit'], ['kiwi', 'Other fruit', 'Fruit'], ['ananasz', 'Other fruit', 'Fruit'],
  ['dinnye', 'Melon', 'Fruit'], ['avokado', 'Avocado', 'Fruit'], ['mango', 'Other fruit', 'Fruit'], ['szilva', 'Other fruit', 'Fruit'],
  // Vegetables
  ['hagyma', 'Onions', 'Vegetables'], ['uborka', 'Cucumber', 'Vegetables'], ['salata', 'Lettuce', 'Vegetables'], ['paprika', 'Peppers', 'Vegetables'],
  ['burgonya', 'Potatoes', 'Vegetables'], ['krumpli', 'Potatoes', 'Vegetables'], ['repa', 'Carrots', 'Vegetables'], ['gomba', 'Mushrooms', 'Vegetables'],
  ['brokkoli', 'Other vegetables', 'Vegetables'], ['karfiol', 'Other vegetables', 'Vegetables'], ['cukkini', 'Other vegetables', 'Vegetables'],
  ['spenot', 'Other vegetables', 'Vegetables'], ['kaposzta', 'Other vegetables', 'Vegetables'], ['padlizsan', 'Other vegetables', 'Vegetables'],
  ['retek', 'Other vegetables', 'Vegetables'], ['zeller', 'Other vegetables', 'Vegetables'], ['rukkola', 'Lettuce', 'Vegetables'],
  // Pantry
  ['konzerv', 'Canned food', 'Pantry'], ['babkonz', 'Canned food', 'Pantry'], ['kukorica', 'Canned food', 'Pantry'], 
  ['teszta', 'Pasta', 'Pantry'], ['spagetti', 'Pasta', 'Pantry'], ['penne', 'Pasta', 'Pantry'], ['rizs', 'Rice', 'Pantry'], ['liszt', 'Flour', 'Pantry'],
  ['cukor', 'Sugar', 'Pantry'], ['olaj', 'Oil', 'Pantry'], ['ecet', 'Sauces', 'Pantry'], ['szosz', 'Sauces', 'Pantry'], ['majonez', 'Sauces', 'Pantry'],
  ['mustar', 'Sauces', 'Pantry'], ['mez', 'Honey & spreads', 'Pantry'], ['lekvar', 'Honey & spreads', 'Pantry'], ['nutella', 'Honey & spreads', 'Pantry'],
  ['muzli', 'Cereal', 'Pantry'], ['zabpehely', 'Cereal', 'Pantry'], ['corn flakes', 'Cereal', 'Pantry'], ['|so|', 'Spices', 'Pantry'], ['bors', 'Spices', 'Pantry'],
  ['fuszer', 'Spices', 'Pantry'], ['|bab|', 'Canned food', 'Pantry'], ['lencse', 'Canned food', 'Pantry'],
  // Drinks
  ['asvanyviz', 'Water', 'Drinks'], ['viz', 'Water', 'Drinks'], ['szensavas', 'Water', 'Drinks'], ['cola', 'Soft drinks', 'Drinks'],
  ['udito', 'Soft drinks', 'Drinks'], ['tonic', 'Soft drinks', 'Drinks'], ['energiaital', 'Soft drinks', 'Drinks'], ['|sor|', 'Beer', 'Drinks'],
  ['|bor|', 'Wine', 'Drinks'], ['voros', 'Wine', 'Drinks'], ['rose', 'Wine', 'Drinks'], ['pezsgo', 'Wine', 'Drinks'], ['kave', 'Coffee', 'Drinks'],
  ['espresso', 'Coffee', 'Drinks'], ['|tea|', 'Tea', 'Drinks'],
  // Snacks & sweets
  ['keksz', 'Biscuits', 'Snacks & sweets'], ['ostya', 'Biscuits', 'Snacks & sweets'], ['chips', 'Crisps & nuts', 'Snacks & sweets'],
  ['mogyoro', 'Crisps & nuts', 'Snacks & sweets'], ['|dio', 'Crisps & nuts', 'Snacks & sweets'], ['mandula', 'Crisps & nuts', 'Snacks & sweets'],
  ['|sos', 'Crisps & nuts', 'Snacks & sweets'],  ['szelet', 'Sweets', 'Snacks & sweets'], ['turo rudi', 'Sweets', 'Snacks & sweets'], ['datolya', 'Dried fruit', 'Snacks & sweets'],
  // Household & personal care
  ['mosogel', 'Laundry', 'Household'], ['mosopor', 'Laundry', 'Household'], ['oblito', 'Laundry', 'Household'], ['perwoll', 'Laundry', 'Household'],
  ['mosogato', 'Cleaning', 'Household'], ['tisztito', 'Cleaning', 'Household'], ['szivacs', 'Cleaning', 'Household'], ['zsak', 'Bags', 'Household'],
  ['wc papir', 'Paper', 'Household'], ['toalettpapir', 'Paper', 'Household'], ['papirtorlo', 'Paper', 'Household'], ['zsebkendo', 'Paper', 'Household'],
  ['torlokendo', 'Toiletries', 'Personal care'], ['pelenka', 'Baby', 'Personal care'], ['fogkrem', 'Toiletries', 'Personal care'], ['sampon', 'Toiletries', 'Personal care'], ['tusfurdo', 'Toiletries', 'Personal care'],
  ['dezodor', 'Toiletries', 'Personal care'], ['szappan', 'Toiletries', 'Personal care'], ['borotva', 'Toiletries', 'Personal care'],
].map(([kw, product, group]) => ({ kw: norm(kw), product, group }));
// Turo Rudi is a sweet, not cottage cheese: check two-word keywords before one-word ones.
PRODUCT_KEYWORDS.sort((a, b) => (b.kw.includes(' ') ? 1 : 0) - (a.kw.includes(' ') ? 1 : 0));

const PRODUCT_GROUP = {};
PRODUCT_KEYWORDS.forEach(p => { if (!PRODUCT_GROUP[p.product]) PRODUCT_GROUP[p.product] = p.group; });
PRODUCT_GROUP['Other'] = 'Other';

function kwHit(name, kw) {
  const startEdge = kw.startsWith('|'), endEdge = kw.endsWith('|'), k = kw.replace(/\|/g, '');
  for (let i = name.indexOf(k); i !== -1; i = name.indexOf(k, i + 1)) {
    const before = name[i - 1], after = name[i + k.length];
    if ((!startEdge || !before || !/[a-z0-9]/.test(before)) && (!endEdge || !after || !/[a-z0-9]/.test(after))) return true;
  }
  return false;
}
// learned: { normalized item name → product } from the user's own corrections.
function productOf(name, learned) {
  const n = norm(name);
  if (learned && learned[n]) return learned[n];
  for (const p of PRODUCT_KEYWORDS) if (kwHit(n, p.kw)) return p.product;
  return 'Other';
}
const groupOf = product => PRODUCT_GROUP[product] || 'Other';
// All products, by group, for the picker.
function productList(extra) {
  const by = {};
  GROUPS.forEach(g => (by[g] = new Set()));
  Object.entries(PRODUCT_GROUP).forEach(([p, g]) => by[g].add(p));
  (extra || []).forEach(p => by[groupOf(p)].add(p));
  return GROUPS.map(g => [g, [...by[g]].sort()]).filter(([, ps]) => ps.length);
}

/* ---------- Text of a Lidl receipt → structured receipt ---------- */
const AMOUNT = '-?\\d{1,3}(?:[ .]?\\d{3})*';
const toInt = s => Number(String(s).replace(/[ .]/g, ''));
const toDec = s => Number(String(s).replace(/\s/g, '').replace(',', '.').replace(/[^0-9.]/g, ''));
const mostCommon = arr => {
  const c = {}; let best = null;
  arr.forEach(v => { c[v] = (c[v] || 0) + 1; if (best == null || c[v] > c[best]) best = v; });
  return best;
};

function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

function parseLidl(text) {
  const lines = text.split(/\r?\n/).map(l => l.replace(/\s+$/, '')).filter(l => l.trim());
  const res = { store: '', date: null, total: null, totals: [], items: [], warnings: [], fixed: false };

  // Header: the shop's own address is the line starting with a postcode (the first address is Lidl's head office).
  const shopLine = lines.find(l => /^\s*\d{4}\s+\D/.test(l));
  if (shopLine) res.store = shopLine.trim().replace(/^\d{4}\s+/, '').replace(/\s{2,}/g, ' ');

  // Totals appear several times (subtotal, to pay, card, purchase): take the value seen most often.
  for (const l of lines) {
    const n = norm(l);
    const m = n.match(new RegExp(`(reszosszeg|fizetendo|bankkartya|vasarlas|osszesen)\\D*?(${AMOUNT})\\s*ft`));
    if (m) res.totals.push(toInt(m[2]));
  }
  res.total = mostCommon(res.totals.filter(v => v > 0));

  // Date: pick valid ones; the text reader sometimes misreads a digit, so vote.
  const dates = [];
  for (const l of lines) {
    for (const m of l.matchAll(/(20\d{2})\s?[.\-]\s?(\d{2})\s?[.\-]\s?(\d{2})/g)) {
      const mo = +m[2], d = +m[3];
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) dates.push(`${m[1]}-${m[2]}-${m[3]}`);
    }
  }
  res.date = mostCommon(dates);

  // Items: between the header and the subtotal.
  let started = false, pendingQty = null;
  const startIdx = lines.findIndex(l => /ertekesitesi|adougyi/.test(norm(l)));
  const itemRe = new RegExp(`^\\s*(.*?[A-Za-zÀ-ž].*?)\\s{2,}(${AMOUNT})(?:\\s*[A-Za-z][A-Za-z0-9]{0,4}|\\s+[A-Za-z0-9]{1,5})?\\s*$`);
  // When the reader squeezes the gap to one space ("JÉGSALÁTA 499 C"), the tax letter after the price still marks the line.
  const itemRe1 = new RegExp(`^\\s*(.*?[A-Za-zÀ-ž]{2}.*?)\\s(${AMOUNT})\\s*[A-Za-z][A-Za-z0-9]{0,4}\\s*$`);
  res.skipped = [];
  // e.g. "2,000 db * 1 099,00 Ft /db" or "0,396 kg * 929,00 Ft /kg" – belongs to the item on the NEXT line.
  const qtyRe = /^\s*([\d][\d.,\s]*?)\s*(db|kg|l|g)\b.*?(\d{1,3}(?: \d{3})*(?:[.,]\d+)?)\s*Ft\s*\/\s*(db|kg|l|g)\b/i;
  for (let i = startIdx >= 0 ? startIdx + 1 : 0; i < lines.length; i++) {
    const l = lines[i], n = norm(l);
    if (/reszosszeg|fizetendo|osszesen/.test(n)) break;
    const q = l.match(qtyRe);
    if (q) { pendingQty = { unit: q[2].toLowerCase(), qtyRead: toDec(q[1]), unitPrice: toDec(q[3]), unitDigits: q[3].split(/[.,]/)[0].replace(/\D/g, '') }; continue; }
    const m = l.match(itemRe) || l.match(itemRe1);
    if (!m) { if ((n.match(/[a-z]/g) || []).length >= 3) res.skipped.push({ line: l.trim(), at: res.items.length }); continue; }
    started = true;
    const name = m[1].trim().replace(/\s{2,}/g, ' '), price = toInt(m[2]);
    const isDiscount = /kedvezmeny|engedmeny|akcio|kupon/.test(norm(name)) || (price < 0 && !/visszav/.test(norm(name)));
    if (isDiscount && res.items.length) {
      const last = res.items[res.items.length - 1];
      last.discount = (last.discount || 0) + price;
      last.discounts = (last.discounts || 0) + 1;
      pendingQty = null;
      continue;
    }
    const item = { name, price, discount: 0, qty: 1, unit: 'db' };
    if (pendingQty) {
      // The item price is the reliable number; the quantity line is often misread ("2,0800 db * 1 899,608").
      const pq = pendingQty;
      item.unit = pq.unit;
      if (item.unit === 'db') {
        // Candidate counts from both readings; Lidl's unit prices are whole forints, so the count must divide the price.
        // Pick the one whose price per piece looks most like the printed unit price, digit by digit.
        const cands = new Set([Math.round(pq.qtyRead), Math.floor(pq.qtyRead), pq.unitPrice > 0 ? Math.round(price / pq.unitPrice) : 0]
          .filter(c => c >= 1 && c <= 99 && price % c === 0));
        let best = 1, bestD = Infinity;
        for (const c of cands) { const d = editDistance(String(price / c), pq.unitDigits); if (d < bestD) { best = c; bestD = d; } }
        item.qty = best;
      } else if (pq.unitPrice > 0) {
        item.qty = Math.round(price / pq.unitPrice * 1000) / 1000;
      }
      item.unitPrice = Math.round(price / item.qty * 100) / 100;
      pendingQty = null;
    }
    res.items.push(item);
  }
  if (!started) res.warnings.push('No items found. Is this a Lidl receipt?');

  // Check: items minus discounts must add up to the total.
  const sum = () => res.items.reduce((a, it) => a + it.price + (it.discount || 0), 0);
  let diff = res.total != null ? res.total - sum() : 0;
  // The (blue) discount lines are the ones the text reader gets wrong most often. A discount can never be more than
  // the item it's on, so if exactly one discount is impossible (or there's only one), the total tells us its value.
  const discounted = res.items.filter(it => it.discounts === 1);
  const impossible = discounted.filter(it => -it.discount > it.price);
  const suspect = impossible.length === 1 ? impossible[0] : (discounted.length === 1 && res.items.filter(it => it.discounts).length === 1 ? discounted[0] : null);
  // The receipt also prints the saving ("TELJES KEDVEZMÉNY 120Ft", "120,00Ft-ot takarított meg"): exact agreement confirms a fix.
  const evidence = lines.filter(l => /teljes kedvezmeny|takaritott/.test(norm(l))).flatMap(l => (l.match(/\d+/g) || []).map(Number));
  // A line the reader couldn't split into name and price ("FOKHAGYMA DB 119" without the tax letter): name + last number.
  const loose = res.skipped.map(sk => { const m = sk.line.match(/^(.*?[A-Za-zÀ-ž]{3}.*?)\s+(\d{1,3}(?:[ .]\d{3})*)\s*[A-Za-z0-9]{0,5}\s*$/); return m && { name: m[1].trim(), price: toInt(m[2]), at: sk.at }; })
    .filter(x => x && x.price > 0 && !/osszeg|fizetend|kartya|bizonylat|adoszam/.test(norm(x.name)));
  const addLoose = x => { res.items.splice(x.at + res.items.filter(it => it.recovered && it.at <= x.at).length, 0, { name: x.name, price: x.price, discount: 0, qty: 1, unit: 'db', recovered: true, at: x.at }); res.recovered = (res.recovered || 0) + 1; };
  // A loose line whose price is exactly what's missing is the missed item.
  if (diff > 0) { const x = loose.find(x => x.price === diff); if (x) { addLoose(x); diff = 0; } }
  if (diff && suspect) {
    // The corrected discount (with the other discounts) must look like the printed saving – the reader garbles that
    // line too, so one wrong digit is allowed. Otherwise the gap may be a missed item: don't hide it in the discount.
    const others = res.items.reduce((a, it) => a + (it === suspect ? 0 : -(it.discount || 0)), 0);
    const fits = f => f < 0 && -f <= suspect.price && -f >= Math.max(10, suspect.price * 0.05); // a few forints isn't a real discount
    const agrees = f => fits(f) && evidence.some(e => e >= 10 && editDistance(String(-f + others), String(e)) <= 1);
    const fixed = suspect.discount + diff;
    // Both at once: a misread discount and a loose item line.
    const both = loose.find(x => x.price < diff && agrees(suspect.discount + diff - x.price));
    if (agrees(fixed) || (impossible.length === 1 && !evidence.some(e => e >= 10) && fits(fixed))) { suspect.discount = fixed; res.fixed = true; diff = 0; }
    else if (both) { addLoose(both); suspect.discount += diff - both.price; res.fixed = true; diff = 0; }
    else if (fits(fixed)) res.suggest = { index: res.items.indexOf(suspect), discount: fixed }; // could also be a misread item price: ask
  }
  res.items.forEach(it => delete it.at);
  res.sum = sum();
  const miss = res.total != null ? res.total - res.sum : 0;
  if (miss > 0) res.missed = { price: miss };
  res.ok = res.total != null && res.items.length > 0 && res.sum === res.total;
  if (res.total == null) res.warnings.push('Couldn\'t find the total.');
  else if (!res.ok && res.items.length) res.warnings.push(`The items add up to ${res.sum} Ft, but the receipt total is ${res.total} Ft. Check the prices.`);
  if (!res.date) res.warnings.push('Couldn\'t find the date.');
  return res;
}

if (typeof module !== 'undefined') module.exports = { norm, parseLidl, productOf, groupOf, productList, GROUPS };
