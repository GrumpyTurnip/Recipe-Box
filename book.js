/* Recipe Box - book module (generated from the main source by split_book.js).
   Loaded before app.js; app.js passes in what it shares through E. */
window.RBBook = function(E){
"use strict";
var annotateStepsWithQuantities = E.annotateStepsWithQuantities;
var collectionsList = E.collectionsList;
var convertSteps = E.convertSteps;
var copyPlainText = E.copyPlainText;
var createCollection = E.createCollection;
var dedupeStepQuantities = E.dedupeStepQuantities;
var displayIngredients = E.displayIngredients;
var downloadJson = E.downloadJson;
var esc = E.esc;
var inCollection = E.inCollection;
var metaText = E.metaText;
var randomShareId = E.randomShareId;
var render = E.render;
var resizeImage = E.resizeImage;
var saveState = E.saveState;
var servingsLabel = E.servingsLabel;
var setInCollection = E.setInCollection;
var shareBase = E.shareBase;
var sharePlainText = E.sharePlainText;
var shelfOf = E.shelfOf;
var slugify = E.slugify;
var syncIsActive = E.syncIsActive;
var ui = E.ui;

/* ================= RECIPE BOOK ================= */
var BOOK_SIZES = {
  a5: { w: 148.082, h: 210.058, fs: 10, per: 20, label: 'A5 (5.83 × 8.27 in)' },
  us: { w: 152.4, h: 228.6, fs: 10.5, per: 22, label: '6 × 9 in' },
  sq: { w: 215.9, h: 215.9, fs: 11, per: 16, label: 'Square 8.5 × 8.5 in' },
  a4: { w: 210.058, h: 296.926, fs: 12, per: 32, label: 'A4 (8.27 × 11.69 in)' }
};
var BOOK_THEMES = {
  sunday:    { label: 'Sunday Kitchen', note: 'Warm, classic, a little grand', accent: '#b5532f', paper: '#fff9ef', ink: '#33261c', head: "'Playfair Display',Georgia,serif", body: "'Lora',Georgia,serif", fonts: 'Playfair+Display:ital,wght@0,400;0,700;1,400|Lora:ital,wght@0,400;0,600;1,400', art: 'sunburst', deco: 'frame', top: 0 },
  botanical: { label: 'Botanical', note: 'Soft greens and leafy corners', accent: '#3f7a4a', paper: '#f5f8f0', ink: '#24301f', head: "'Cormorant Garamond',Georgia,serif", body: "'Lora',Georgia,serif", fonts: 'Cormorant+Garamond:ital,wght@0,400;0,600;1,400|Lora:ital,wght@0,400;0,600;1,400', art: 'leaves', deco: 'sprig', top: 5 },
  linen:     { label: 'Linen & Ink', note: 'Quiet, elegant, navy on cream', accent: '#1f3a5f', paper: '#faf8f3', ink: '#1d2a3a', head: "'Cormorant Garamond',Georgia,serif", body: "'Libre Baskerville',Georgia,serif", fonts: 'Cormorant+Garamond:ital,wght@0,400;0,600;1,400|Libre+Baskerville:ital,wght@0,400;0,700;1,400', art: 'tiles', deco: 'rules', top: 0 },
  trattoria: { label: 'Trattoria', note: 'Gingham, bold and friendly', accent: '#b83a2b', paper: '#fffdf8', ink: '#2b1d17', head: "'Abril Fatface',Georgia,serif", body: "'Lora',Georgia,serif", fonts: 'Abril+Fatface|Lora:ital,wght@0,400;0,600;1,400', art: 'checks', deco: 'check', top: 6 },
  midnight:  { label: 'Midnight Supper', note: 'Dark, moody and gold', accent: '#d8b45a', paper: '#1c2331', ink: '#f1ead8', head: "'Cormorant Garamond',Georgia,serif", body: "'Lora',Georgia,serif", fonts: 'Cormorant+Garamond:ital,wght@0,400;0,600;1,400|Lora:ital,wght@0,400;0,600;1,400', art: 'sunburst', deco: 'goldframe', top: 0, dark: true },
  scandi:    { label: 'Scandi Bake', note: 'Light, airy, blush pink', accent: '#e08a80', paper: '#ffffff', ink: '#2f2f33', head: "'Josefin Sans',Helvetica,Arial,sans-serif", body: "'Karla',Helvetica,Arial,sans-serif", fonts: 'Josefin+Sans:wght@400;600|Karla:ital,wght@0,400;0,700;1,400', art: 'stripes', deco: 'arch', top: 0 },
  retro:     { label: 'Retro Diner', note: 'Fun, bright and nostalgic', accent: '#e4572e', paper: '#fff6e3', ink: '#3b2a20', head: "'Pacifico',cursive", body: "'Nunito',Helvetica,Arial,sans-serif", fonts: 'Pacifico|Nunito:ital,wght@0,400;0,700;1,400', art: 'waves', deco: 'stripes', top: 5 },
  orchard:   { label: 'Orchard Wash', note: 'Watercolour-soft with fruit', accent: '#8a4b7a', paper: '#fffdfa', ink: '#3a2c3a', head: "'Playfair Display',Georgia,serif", body: "'Lora',Georgia,serif", fonts: 'Playfair+Display:ital,wght@0,400;0,700;1,400|Lora:ital,wght@0,400;0,600;1,400', art: 'citrus', deco: 'wash', top: 0 },
  poster:    { label: 'Bold Poster', note: 'Big, graphic and modern', accent: '#2f6b3a', paper: '#ffffff', ink: '#16161a', head: "'Archivo Black',Helvetica,Arial,sans-serif", body: "'Karla',Helvetica,Arial,sans-serif", fonts: 'Archivo+Black|Karla:ital,wght@0,400;0,700;1,400', art: 'tiles', deco: 'band', top: 8 }
};
var BOOK_THEME_ORDER = ['sunday', 'botanical', 'linen', 'trattoria', 'midnight', 'scandi', 'retro', 'orchard', 'poster'];
var BOOK_OLD_STYLE = { classic: 'sunday', modern: 'poster', rustic: 'linen' };
var BOOK_ACCENTS = ['#2f6b3a', '#b83a2b', '#1f3a5f', '#6b3a5b', '#b7791f', '#3a3a3a', '#e08a80', '#3f7a4a'];
var BOOK_ARTS = { sunburst: 'Sunburst', leaves: 'Leaves', tiles: 'Tiles', citrus: 'Citrus', waves: 'Waves', dots: 'Dots', stripes: 'Stripes', checks: 'Gingham' };
var BOOK_COVER_LAYOUTS = { label: 'Label', band: 'Band', overlay: 'Over the picture', split: 'Picture on top' };
var BOOK_BINDINGS = {
  paperback: { label: 'Paperback', note: 'Softcover, glued spine. The lighter, more affordable choice.', wrap: 3.175, extra: 0, minSpine: 0 },
  hardback: { label: 'Hardback', note: 'Hard covers wrapped in your design. Sturdier and more giftable; costs more.', wrap: 22.225, extra: 3, minSpine: 6.35 }
};
var BOOK_FRONT_KINDS = { note: 'Handwritten note', story: 'Story with a photo', quote: 'Quote', photo: 'Full-page photo', dedication: 'Dedication', conversion: 'Kitchen conversions' };
var BOOK_MAX_EXTRAS = 14;
var BOOK_ORDERS = { manual: 'My own order', az: 'A\u2013Z', meal: 'Meal of the day', dish: 'Type of dish', ingredient: 'Main ingredient' };
var BOOK_SECTIONS = { none: 'No headings', headings: 'Headings in the contents', pages: 'Contents + a title page for each section' };
/* meal of the day / dish type groups (from the recipe's category tags) */
var BK_MEAL_GROUPS = [['Breakfast', ['Breakfast']], ['Lunch & dinner', ['Main', 'Side']], ['Sweet things', ['Dessert', 'Baking']], ['Drinks', ['Drink']], ['Sauces & basics', ['Sauce/Base']]];
var BK_DISH_GROUPS = [['Breakfast', ['Breakfast']], ['Mains', ['Main']], ['Sides', ['Side']], ['Sauces & bases', ['Sauce/Base']], ['Baking', ['Baking']], ['Desserts', ['Dessert']], ['Drinks', ['Drink']]];
/* main ingredient: the first group (top to bottom) with a matching ingredient wins; this is a best guess from ingredient names */
var BK_ING_GROUPS = [
  ['Chicken & poultry', /\b(chicken|turkey|duck|goose|poultry)\b/i], ['Beef & lamb', /\b(beef|steak|mince|minced|lamb|veal|brisket|oxtail)\b/i],
  ['Pork & bacon', /\b(pork|bacon|ham|sausages?|chorizo|pancetta|gammon)\b/i], ['Fish & seafood', /\b(salmon|cod|haddock|tuna|fish|prawns?|shrimp|mussels?|crab|lobster|squid|anchov(?:y|ies)|trout|sardines?|mackerel)\b/i],
  ['Pasta, rice & grains', /\b(pasta|spaghetti|penne|macaroni|lasagn[ea]|noodles?|rice|couscous|quinoa|risotto|bulgur|polenta)\b/i], ['Beans, lentils & tofu', /\b(beans?|lentils?|chickpeas?|tofu|dal|dahl|peas)\b/i],
  ['Vegetables', /\b(potato(?:es)?|carrots?|tomato(?:es)?|onions?|peppers?|courgettes?|zucchini|aubergines?|spinach|broccoli|cauliflower|cabbage|mushrooms?|leeks?|pumpkin|squash|sweetcorn|celery|parsnips?|kale)\b/i],
  ['Fruit', /\b(apples?|lemons?|limes?|oranges?|bananas?|berries|strawberr(?:y|ies)|raspberr(?:y|ies)|blueberr(?:y|ies)|cherr(?:y|ies)|pears?|plums?|peach(?:es)?|rhubarb|mango|pineapple|coconut)\b/i],
  ['Chocolate', /\b(chocolate|cocoa|cacao)\b/i], ['Cheese & eggs', /\b(cheese|cheddar|parmesan|mozzarella|feta|eggs?|cream cheese)\b/i], ['Baking', /\b(flour|sugar|butter|yeast|baking powder|oats?)\b/i]
];
var BK_CONVERT = {
  vol: [['1 tsp', '5 ml'], ['1 tbsp', '15 ml'], ['\u00bc cup', '60 ml'], ['\u2153 cup', '80 ml'], ['\u00bd cup', '120 ml'], ['1 cup', '240 ml'], ['1 US pint', '475 ml'], ['1 UK pint', '570 ml']],
  wt: [['\u00bc oz', '7 g'], ['1 oz', '28 g'], ['4 oz', '115 g'], ['8 oz', '225 g'], ['12 oz', '340 g'], ['1 lb', '450 g'], ['2.2 lb', '1 kg']],
  oven: [['120\u00b0C', '250\u00b0F', '\u00bd'], ['140\u00b0C', '275\u00b0F', '1'], ['150\u00b0C', '300\u00b0F', '2'], ['160\u00b0C', '325\u00b0F', '3'], ['180\u00b0C', '350\u00b0F', '4'], ['190\u00b0C', '375\u00b0F', '5'], ['200\u00b0C', '400\u00b0F', '6'], ['220\u00b0C', '425\u00b0F', '7'], ['230\u00b0C', '450\u00b0F', '8'], ['240\u00b0C', '475\u00b0F', '9']],
  cups: [['Plain flour', '120 g'], ['Caster / white sugar', '200 g'], ['Brown sugar (packed)', '210 g'], ['Icing sugar', '120 g'], ['Butter', '225 g'], ['Rice (uncooked)', '185 g'], ['Rolled oats', '90 g'], ['Honey or syrup', '340 g']]
};
var BOOK_MIN_PAGES = 24;
var MM_PX = 96 / 25.4;
var BLEED_MM = 3.175;   /* 0.125 in, what Lulu asks for */

/* ---- colour helpers ---- */
function bkHex(c){ c = String(c || '#2f6b3a').replace('#', ''); if(c.length === 3) c = c.charAt(0) + c.charAt(0) + c.charAt(1) + c.charAt(1) + c.charAt(2) + c.charAt(2); return [parseInt(c.substr(0, 2), 16) || 0, parseInt(c.substr(2, 2), 16) || 0, parseInt(c.substr(4, 2), 16) || 0]; }
function bkMix(a, b, t){
  var x = bkHex(a), y = bkHex(b), out = '#';
  for(var i = 0; i < 3; i++){ var v = Math.round(x[i] + (y[i] - x[i]) * t); out += (v < 16 ? '0' : '') + v.toString(16); }
  return out;
}
function bkThemeOf(cfg){ return BOOK_THEMES[cfg.theme] || BOOK_THEMES.sunday; }
function bkVars(cfg, bleed){
  var th = bkThemeOf(cfg), acc = cfg.accent || th.accent;
  return '--bk-accent:' + acc + ';--bk-tint:' + bkMix(acc, th.dark ? '#1c2331' : '#ffffff', th.dark ? 0.55 : 0.78) + ';--bk-deep:' + bkMix(acc, '#000000', 0.38) +
    ';--bk-paper:' + th.paper + ';--bk-ink:' + th.ink + ';--bk-head:' + th.head + ';--bk-body:' + th.body + ';--bk-wash:' + (th.dark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.045)') + ';--bk-b:' + (bleed || 0) + 'mm;';
}

/* ---- web fonts, with safe fallbacks when offline ---- */
var bkFontState = {}, bkFontPromises = {}, bkFontKicked = {};
function bkFontsPromise(themeId){
  var th = BOOK_THEMES[themeId];
  if(!th || bkFontState[themeId] === 'done') return Promise.resolve();
  if(bkFontPromises[themeId]) return bkFontPromises[themeId];
  var p = new Promise(function(resolve){
    var finished = false;
    function fin(){ if(finished) return; finished = true; bkFontState[themeId] = 'done'; resolve(); }
    setTimeout(fin, 3500);
    try{
      var l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=' + th.fonts.split('|').join('&family=') + '&display=swap';
      l.onload = function(){
        if(document.fonts && document.fonts.load){
          var jobs = [];
          th.fonts.split('|').forEach(function(f){
            var fam = f.split(':')[0].replace(/\+/g, ' ');
            ['400 16px', '700 16px', 'italic 400 16px'].forEach(function(w){ jobs.push(document.fonts.load(w + ' "' + fam + '"').catch(function(){})); });
          });
          Promise.all(jobs).then(fin, fin);
        } else setTimeout(fin, 500);
      };
      l.onerror = fin;
      document.head.appendChild(l);
    }catch(e){ fin(); }
  });
  bkFontPromises[themeId] = p;
  return p;
}
function bkKickFonts(themeId){
  if(bkFontKicked[themeId] || !BOOK_THEMES[themeId]) return;
  bkFontKicked[themeId] = true;
  bkFontsPromise(themeId).then(function(){
    ui.bookBuilt = null;
    if(ui.tab === 'book' || ui.bookPreview || ui.bookView) render();
  });
}

/* ---- defaults and migration for older books ---- */
function bkNewId(){ return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function defaultBook(){
  return { id: bkNewId(), updatedAt: 0, order: 'manual', sections: 'headings', showSource: true, title: 'My Recipe Book', subtitle: '', author: '', dedication: '', intro: '', theme: 'sunday', accent: '#b5532f',
    size: 'a5', photos: true, contents: true, qty: false, pad: true, coverId: '', sel: [], notes: {}, publishedId: null, publishedAt: 0,
    cover: { kind: 'art', art: 'sunburst', layout: 'label', photo: '' }, backBlurb: '', binding: 'paperback', photoStyle: 'top', front: [], openers: {}, bleedPdf: true };
}
function bkNormCfg(c){
  var d = defaultBook();
  if(c.theme === undefined && c.style && BOOK_OLD_STYLE[c.style]) c.theme = BOOK_OLD_STYLE[c.style];   /* books made before themes existed */
  Object.keys(d).forEach(function(k){ if(c[k] === undefined) c[k] = d[k]; });
  if(!BOOK_THEMES[c.theme]) c.theme = 'sunday';
  if(!Array.isArray(c.sel)) c.sel = [];
  if(!c.notes || typeof c.notes !== 'object') c.notes = {};
  if(!BOOK_SIZES[c.size]) c.size = 'a5';
  if(!c.cover || typeof c.cover !== 'object') c.cover = d.cover;
  ['kind', 'art', 'layout', 'photo'].forEach(function(k){ if(c.cover[k] === undefined) c.cover[k] = d.cover[k]; });
  if(!BOOK_ARTS[c.cover.art]) c.cover.art = bkThemeOf(c).art;
  if(!BOOK_COVER_LAYOUTS[c.cover.layout]) c.cover.layout = 'label';
  if(!BOOK_BINDINGS[c.binding]) c.binding = 'paperback';
  if(['top', 'edge', 'hero'].indexOf(c.photoStyle) === -1) c.photoStyle = 'top';
  if(!c.id) c.id = bkNewId();
  if(!BOOK_ORDERS[c.order]) c.order = 'manual';
  if(!BOOK_SECTIONS[c.sections]) c.sections = 'headings';
  if(typeof c.showSource !== 'boolean') c.showSource = true;
  if(!Array.isArray(c.front)) c.front = [];
  c.front = c.front.filter(function(f){ return f && BOOK_FRONT_KINDS[f.kind]; });
  c.front.forEach(function(f){ if(typeof f.pos !== 'string' || !f.pos) f.pos = 'front'; });
  if(!c.openers || typeof c.openers !== 'object') c.openers = {};
  return c;
}
/* every book you make is kept on this device; state.book (the old single book) becomes the first one */
function bookCfg(){
  if(!Array.isArray(E.state.books)) E.state.books = [];
  if(E.state.book && typeof E.state.book === 'object'){
    E.state.books.push(bkNormCfg(E.state.book)); if(!E.state.bookId) E.state.bookId = E.state.book.id;
  }
  delete E.state.book;
  if(!E.state.books.length){ var d = defaultBook(); E.state.books.push(d); E.state.bookId = d.id; }
  var cur = E.state.books.filter(function(b){ return b && b.id === E.state.bookId; })[0] || E.state.books[0];
  E.state.bookId = cur.id;
  return bkNormCfg(cur);
}
function bkNewBook(copyFrom){
  bookCfg();
  var b = defaultBook();
  if(copyFrom){ b = JSON.parse(JSON.stringify(copyFrom)); b.id = bkNewId(); b.publishedId = null; b.publishedAt = 0; b.publishedN = 0; b.title = (copyFrom.title || 'My Recipe Book') + ' (copy)'; }
  else { var cur = bookCfg(); b.author = cur.author || ''; b.theme = cur.theme; b.accent = cur.accent; }
  b.updatedAt = Date.now();
  E.state.books.push(bkNormCfg(b)); E.state.bookId = b.id;
  return b;
}
function bkDeleteBook(id){
  bookCfg();
  E.state.books = E.state.books.filter(function(b){ return b.id !== id; });
  if(E.state.bookId === id) E.state.bookId = E.state.books.length ? E.state.books[0].id : '';
  bookCfg();
}
function bkTouch(){ try{ if(Array.isArray(E.state.books)){ var c = E.state.books.filter(function(b){ return b && b.id === E.state.bookId; })[0]; if(c) c.updatedAt = Date.now(); } }catch(e){} }

/* ---- built-in cover artwork (original, coloured from the book's own colours) ---- */
function bkRand(seed){ var s = seed || 7; return function(){ s = (s * 9301 + 49297) % 233280; return s / 233280; }; }
function bkArtShapes(id){
  var o = '', r = bkRand(id.length * 31 + id.charCodeAt(0)), i, j, x, y, a;
  if(id === 'sunburst'){
    o += '<rect width="100" height="140" class="c1"/>';
    for(i = 0; i < 28; i += 2){
      var a1 = Math.PI + (i / 28) * Math.PI, a2 = Math.PI + ((i + 1) / 28) * Math.PI;
      o += '<path class="c2" opacity=".55" d="M50 108 L' + (50 + 150 * Math.cos(a1)).toFixed(1) + ' ' + (108 + 150 * Math.sin(a1)).toFixed(1) + ' L' + (50 + 150 * Math.cos(a2)).toFixed(1) + ' ' + (108 + 150 * Math.sin(a2)).toFixed(1) + ' Z"/>';
    }
    o += '<rect y="108" width="100" height="32" class="c3"/><circle cx="50" cy="108" r="19" class="c4"/><circle cx="50" cy="108" r="14" class="c2"/>';
  } else if(id === 'leaves'){
    o += '<rect width="100" height="140" class="c3"/>';
    for(i = 0; i < 34; i++){
      x = r() * 110 - 5; y = r() * 150 - 5; a = Math.round(r() * 180);
      o += '<ellipse cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="4.2" ry="11" transform="rotate(' + a + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')" class="' + (i % 3 === 0 ? 'c2' : (i % 3 === 1 ? 'c1' : 'c4')) + '" opacity="' + (0.55 + r() * 0.4).toFixed(2) + '"/>';
    }
  } else if(id === 'tiles'){
    o += '<rect width="100" height="140" class="c3"/>';
    for(i = 0; i < 5; i++) for(j = 0; j < 7; j++){
      var rot = Math.floor(r() * 4) * 90, cl = ['c1', 'c2', 'c4'][Math.floor(r() * 3)];
      o += '<path class="' + cl + '" d="M' + (i * 20) + ' ' + (j * 20) + ' h20 a20 20 0 0 1 -20 20 z" transform="rotate(' + rot + ' ' + (i * 20 + 10) + ' ' + (j * 20 + 10) + ')"/>';
    }
  } else if(id === 'citrus'){
    o += '<rect width="100" height="140" class="c1"/>';
    var sl = [[22, 28, 17], [76, 18, 13], [58, 62, 21], [18, 96, 14], [82, 104, 18], [46, 128, 12], [90, 60, 9]];
    for(i = 0; i < sl.length; i++){
      var cx = sl[i][0], cy = sl[i][1], rr = sl[i][2];
      o += '<circle cx="' + cx + '" cy="' + cy + '" r="' + rr + '" class="c4"/><circle cx="' + cx + '" cy="' + cy + '" r="' + (rr * 0.88).toFixed(1) + '" class="c2"/>';
      for(j = 0; j < 8; j++){
        var an = j * Math.PI / 4;
        o += '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + rr * 0.86 * Math.cos(an)).toFixed(1) + '" y2="' + (cy + rr * 0.86 * Math.sin(an)).toFixed(1) + '" stroke="var(--bk-paper)" stroke-width="' + (rr * 0.07).toFixed(2) + '"/>';
      }
      o += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (rr * 0.09).toFixed(1) + '" class="c4"/>';
    }
  } else if(id === 'waves'){
    o += '<rect width="100" height="140" class="c3"/>';
    for(i = 0; i < 9; i++){
      y = 22 + i * 14;
      o += '<path class="' + ['c1', 'c2', 'c4'][i % 3] + '" d="M0 ' + y + ' Q 25 ' + (y - 10) + ' 50 ' + y + ' T 100 ' + y + ' V140 H0 Z"/>';
    }
  } else if(id === 'dots'){
    o += '<rect width="100" height="140" class="c1"/>';
    for(j = 0; j < 12; j++) for(i = 0; i < 9; i++){
      x = i * 12 + (j % 2 ? 6 : 0); y = j * 12 + 4;
      o += '<circle cx="' + x + '" cy="' + y + '" r="' + (r() > 0.78 ? 5 : 3.2) + '" class="' + (r() > 0.7 ? 'c4' : 'c2') + '" opacity=".8"/>';
    }
  } else if(id === 'stripes'){
    o += '<rect width="100" height="140" class="c4"/>';
    for(i = 0; i < 10; i++) o += '<rect x="' + (i * 10) + '" width="10" height="140" class="' + ['c1', 'c2', 'c4', 'c3'][i % 4] + '"/>';
    o += '<path d="M25 140 V70 A25 25 0 0 1 75 70 V140 Z" class="c4"/><path d="M33 140 V72 A17 17 0 0 1 67 72 V140 Z" class="c2"/>';
  } else { /* checks */
    o += '<rect width="100" height="140" class="c4"/>';
    for(i = 0; i < 10; i += 2) o += '<rect x="' + (i * 10) + '" width="10" height="140" class="c1" opacity=".38"/>';
    for(j = 0; j < 14; j += 2) o += '<rect y="' + (j * 10) + '" width="100" height="10" class="c1" opacity=".38"/>';
  }
  return o;
}
function bkArtSvg(id, cls){
  return '<svg class="bk-art ' + (cls || '') + '" viewBox="0 0 100 140" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' + bkArtShapes(id) + '</svg>';
}

/* ---- little decorations that match each theme ---- */
var BK_SPRIG = '<svg viewBox="0 0 60 60" width="100%" height="100%"><path d="M4 56 C 18 40, 32 26, 56 6" fill="none" stroke="currentColor" stroke-width="1.2"/><g fill="currentColor"><ellipse cx="14" cy="42" rx="3.2" ry="7" transform="rotate(-50 14 42)"/><ellipse cx="22" cy="34" rx="3.2" ry="7" transform="rotate(40 22 34)"/><ellipse cx="30" cy="26" rx="3.2" ry="7" transform="rotate(-50 30 26)"/><ellipse cx="38" cy="19" rx="3" ry="6.5" transform="rotate(40 38 19)"/><ellipse cx="47" cy="12" rx="2.6" ry="5.5" transform="rotate(-50 47 12)"/></g></svg>';
function bkDeco(cfg, cls){
  if(/bk-fullphoto|bk-frontcover|bk-backcover|bk-bare/.test(cls)) return '';
  var d = bkThemeOf(cfg).deco;
  if(d === 'frame') return '<div class="bk-d bk-d-frame"></div>';
  if(d === 'sprig') return '<div class="bk-d bk-d-sprig tl">' + BK_SPRIG + '</div><div class="bk-d bk-d-sprig br">' + BK_SPRIG + '</div>';
  if(d === 'rules') return '<div class="bk-d bk-d-rule t"></div><div class="bk-d bk-d-rule t2"></div><div class="bk-d bk-d-rule b"></div>';
  if(d === 'check') return '<div class="bk-d bk-d-check v"></div><div class="bk-d bk-d-check h"></div>';
  if(d === 'goldframe') return '<div class="bk-d bk-d-gold"></div><div class="bk-d bk-d-gold in"></div>';
  if(d === 'arch') return '<div class="bk-d bk-d-arch"></div>';
  if(d === 'stripes') return '<div class="bk-d bk-d-stripe s1"></div><div class="bk-d bk-d-stripe s2"></div><div class="bk-d bk-d-stripe s3"></div>';
  if(d === 'wash') return '<div class="bk-d bk-d-wash"></div>';
  if(d === 'band') return '<div class="bk-d bk-d-band"></div>';
  return '';
}

function bookSelectedRecipes(cfg){
  return cfg.sel.map(function(id){ return E.state.recipes.filter(function(r){ return r.id === id; })[0]; }).filter(Boolean);
}
/* what goes in the book: amounts/steps in the units chosen for each recipe, ready to print */
function bkGroupFor(cfg, r){
  var o = cfg.order, i, j, g;
  if(o === 'meal' || o === 'dish'){
    var groups = o === 'meal' ? BK_MEAL_GROUPS : BK_DISH_GROUPS, tags = r.tags || [];
    for(i = 0; i < groups.length; i++){ g = groups[i]; for(j = 0; j < g[1].length; j++){ if(tags.indexOf(g[1][j]) > -1) return { name: g[0], rank: i }; } }
    return { name: 'More recipes', rank: 99 };
  }
  if(o === 'ingredient'){
    var names = (r.ingredients || []).map(function(x){ return x && x.name ? x.name : ''; }).join(' | ');
    for(i = 0; i < BK_ING_GROUPS.length; i++){ if(BK_ING_GROUPS[i][1].test(names)) return { name: BK_ING_GROUPS[i][0], rank: i }; }
    return { name: 'Other recipes', rank: 99 };
  }
  return null;
}
/* the picked recipes in the order they will print, each with its section (if the book is sorted into sections) */
function bkOrdered(cfg){
  var list = bookSelectedRecipes(cfg).map(function(r, i){ return { r: r, i: i, g: bkGroupFor(cfg, r) }; });
  if(cfg.order !== 'manual'){
    list.sort(function(a, b){
      var ra = a.g ? a.g.rank : 0, rb = b.g ? b.g.rank : 0;
      if(ra !== rb) return ra - rb;
      var ta = String(a.r.title || '').toLowerCase(), tb = String(b.r.title || '').toLowerCase();
      return ta < tb ? -1 : (ta > tb ? 1 : a.i - b.i);
    });
  }
  return list;
}
function bkSourceText(r){
  if(String(r.source || '').trim()) return String(r.source).trim().slice(0, 120);
  if(r.originalUrl) return String(r.originalUrl).replace(/^https?:\/\/(www\.)?/i, '').split(/[\/?#]/)[0].slice(0, 80);
  return '';
}
function prepareBookRecipes(cfg){
  return bkOrdered(cfg).map(function(x){
    var r = x.r;
    var ings = displayIngredients(r.ingredients, r);
    var steps = convertSteps(r.steps, r);
    steps = cfg.qty ? annotateStepsWithQuantities({ ingredients: ings }, steps) : steps.map(function(st){ return dedupeStepQuantities(st, ings).text; });
    return {
      id: r.id, title: r.title || 'Untitled', time: metaText(r.time), servings: servingsLabel(r.servings), tags: (r.tags || []).slice(0, 4),
      group: (x.g && cfg.sections !== 'none') ? x.g.name : '', src: cfg.showSource ? bkSourceText(r) : '',
      ings: ings.filter(function(i){ return i.name; }).map(function(i){ return { name: i.name, qty: [i.amount, i.unit].map(function(x){ return String(x == null ? '' : x).trim(); }).filter(Boolean).join(' ') }; }),
      steps: steps.filter(function(s){ return String(s).trim(); }), note: String(cfg.notes[r.id] || '').trim(), img: (cfg.photos && r.cover) ? r.cover : ''
    };
  });
}

/* ---- page pieces (all sizes in em so a page can be shrunk to fit) ---- */
function bkMeta(rec){
  var bits = [];
  if(rec.time) bits.push('⏱ ' + esc(rec.time));
  if(rec.servings) bits.push(esc(rec.servings));
  return bits.length ? '<div class="bk-meta">' + bits.join(' &nbsp;·&nbsp; ') + '</div>' : '';
}
function bkIngList(rec){
  var h = '<h4 class="bk-h">Ingredients</h4><ul class="bk-ings' + (rec.ings.length > 9 ? ' two' : '') + '">';
  rec.ings.forEach(function(i){ h += '<li>' + (i.qty ? '<b>' + esc(i.qty) + '</b> ' : '') + esc(i.name) + '</li>'; });
  return h + '</ul>';
}
function bkStepList(steps, startAt){
  var h = '<h4 class="bk-h">Method</h4><ol class="bk-steps" start="' + (startAt || 1) + '">';
  steps.forEach(function(s){ h += '<li>' + esc(s) + '</li>'; });
  return h + '</ol>';
}
function bkNoteBox(rec){ return rec.note ? '<div class="bk-note"><b>Notes</b><br>' + esc(rec.note).replace(/\n/g, '<br>') + '</div>' : ''; }
function bkTextInner(rec, o){
  var h = '';
  if(o.title) h += '<h2 class="bk-title">' + esc(rec.title) + (o.cont ? ' <small>(continued)</small>' : '') + '</h2>' + (o.cont ? '' : bkMeta(rec));
  if(o.ings) h += bkIngList(rec);
  if(o.steps && o.steps.length) h += bkStepList(o.steps, o.startAt);
  if(o.note) h += bkNoteBox(rec);
  if(o.src && rec.src) h += '<div class="bk-src">Source: ' + esc(rec.src) + '</div>';
  return h;
}

/* shrink the text until a page's content fits; returns the font size used, or null if even the smallest is too big */
function bkFit(pageEl, maxPt, minPt){
  var inner = pageEl.querySelector('.bk-inner'), body = pageEl.querySelector('.bk-fit');
  var pt = maxPt;
  body.style.fontSize = pt + 'pt';
  while(inner.scrollHeight > inner.clientHeight + 1 && pt > minPt){ pt -= 0.5; body.style.fontSize = pt + 'pt'; }
  return inner.scrollHeight <= inner.clientHeight + 1 ? pt : null;
}
function bkMeasurer(cfg){
  var host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;';
  document.body.appendChild(host);
  var S = BOOK_SIZES[cfg.size];
  return {
    /* returns the font size (pt) the content fits at, or null */
    fit: function(cls, inner, minPt){
      host.innerHTML = bkPageShell(cfg, cls, inner, 0);
      return bkFit(host.firstChild, S.fs, minPt || Math.max(6.5, S.fs - 3));
    },
    done: function(){ if(host.parentNode) host.parentNode.removeChild(host); }
  };
}

function nl2br(s){ return esc(s).replace(/\n/g, '<br>'); }
function bkPageShell(cfg, cls, innerHtml, num, pt, bleed){
  var S = BOOK_SIZES[cfg.size], th = bkThemeOf(cfg), b = bleed || 0, pad = Math.round(S.w * 0.085 * 10) / 10, top = Math.max(pad, pad + (th.top || 0));
  return '<div class="bk-page bk-th-' + cfg.theme + ' ' + cls + '" style="width:' + (S.w + 2 * b) + 'mm;height:' + (S.h + 2 * b) + 'mm;' + bkVars(cfg, b) + '">' +
    '<div class="bk-trim" style="left:' + b + 'mm;top:' + b + 'mm;width:' + S.w + 'mm;height:' + S.h + 'mm;">' + bkDeco(cfg, cls) +
    '<div class="bk-inner" style="padding:' + top + 'mm ' + pad + 'mm ' + (pad + 4) + 'mm;"><div class="bk-fit" style="font-size:' + (pt || S.fs) + 'pt;">' + innerHtml + '</div></div>' +
    (num ? '<div class="bk-num">' + num + '</div>' : '') + '</div></div>';
}
function bkPhotoInner(rec, hmm, cfg, padMm){
  var edge = cfg && cfg.photoStyle === 'edge', topPad = padMm + (cfg ? (bkThemeOf(cfg).top || 0) : 0);
  var imgStyle = edge ? 'height:' + (hmm + topPad) + 'mm;margin:-' + topPad + 'mm -' + padMm + 'mm .9em;width:calc(100% + ' + (padMm * 2) + 'mm);' : 'height:' + hmm + 'mm;';
  return '<img class="bk-photo' + (edge ? ' edge' : '') + '" alt="" style="' + imgStyle + '" src="' + esc(rec.img) + '"><h2 class="bk-title">' + esc(rec.title) + '</h2>' + bkMeta(rec) +
    (rec.tags.length ? '<div class="bk-tags">' + rec.tags.map(esc).join(' · ') + '</div>' : '') + bkNoteBox(rec);
}
function bkHeroInner(rec){
  return '<img class="bk-bleedimg" alt="" src="' + esc(rec.img) + '"><div class="bk-herotext"><h2 class="bk-title">' + esc(rec.title) + '</h2>' + bkMeta(rec) + '</div>';
}
function bkConvTable(rows, heads){
  var h = '<table class="bk-convt">';
  if(heads) h += '<tr>' + heads.map(function(x){ return '<th>' + esc(x) + '</th>'; }).join('') + '</tr>';
  rows.forEach(function(r){ h += '<tr>' + r.map(function(c){ return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; });
  return h + '</table>';
}
function bkConvInner(it){
  var C = BK_CONVERT;
  return '<h2 class="bk-title">' + esc(it.title || 'Kitchen conversions') + '</h2><div class="bk-conv">' +
    '<div class="bk-convcol"><h4 class="bk-h">Spoons, cups &amp; pints</h4>' + bkConvTable(C.vol) + '<h4 class="bk-h">Weight</h4>' + bkConvTable(C.wt) + '</div>' +
    '<div class="bk-convcol"><h4 class="bk-h">Oven temperatures</h4>' + bkConvTable(C.oven, ['\u00b0C', '\u00b0F', 'Gas']) + '<div class="bk-convnote">Fan oven: about 20\u00b0C lower.</div>' +
    '<h4 class="bk-h">1 cup is about</h4>' + bkConvTable(C.cups) + '</div></div>';
}
function bkFrontPage(it, S){
  if(it.kind === 'conversion') return { cls: 'bk-convpage', inner: bkConvInner(it), fit: true, num: true };
  var img = it.img ? '<img class="bk-bleedimg" alt="" src="' + esc(it.img) + '">' : '';
  if(it.kind === 'photo') return { cls: 'bk-fullphoto', inner: img + (it.text ? '<div class="bk-fullcap">' + nl2br(it.text) + '</div>' : ''), fit: false };
  if(it.kind === 'quote') return { cls: 'bk-quotepage', inner: '<div class="bk-quote"><div class="bk-qmark">“</div><blockquote>' + nl2br(it.text || '') + '</blockquote>' + (it.title ? '<div class="bk-qby">— ' + esc(it.title) + '</div>' : '') + '</div>', fit: true };
  if(it.kind === 'note') return { cls: 'bk-notepage', inner: '<div class="bk-handnote">' + nl2br(it.text || '') + '</div>' + (it.title ? '<div class="bk-sign">' + esc(it.title) + '</div>' : ''), fit: true };
  if(it.kind === 'story'){
    var pic = it.img ? '<img class="bk-storyimg" alt="" style="height:' + Math.round(S.h * 0.38) + 'mm;" src="' + esc(it.img) + '">' : '';
    return { cls: 'bk-storypage' + (it.img ? ' withimg' : ''), inner: pic + (it.title ? '<h2 class="bk-title">' + esc(it.title) + '</h2>' : '') + '<div class="bk-storytext">' + nl2br(it.text || '') + '</div>', fit: true };
  }
  return { cls: 'bk-dedpage', inner: '<div class="bk-ded">' + nl2br(it.text || '') + '</div>' + (it.title ? '<div class="bk-sign">' + esc(it.title) + '</div>' : ''), fit: true };
}

/* ---- covers ---- */
function bkCoverPhotoSrc(cfg, recs){
  var c = cfg.cover;
  if(c.kind !== 'photo') return '';
  if(c.photo) return c.photo;
  var rec = cfg.coverId ? recs.filter(function(r){ return r.id === cfg.coverId && r.img; })[0] : null;
  if(!rec) rec = recs.filter(function(r){ return r.img; })[0];
  return rec ? rec.img : '';
}
function bkFrontCover(cfg, recs){
  var c = cfg.cover, photo = bkCoverPhotoSrc(cfg, recs), kind = (c.kind === 'photo' && photo) ? 'photo' : (c.kind === 'plain' ? 'plain' : 'art');
  var th = bkThemeOf(cfg), layout = c.layout;
  var text = '<h1 class="bk-booktitle">' + esc(cfg.title || 'My Recipe Book') + '</h1>' + (cfg.subtitle ? '<div class="bk-sub">' + esc(cfg.subtitle) + '</div>' : '') + (cfg.author ? '<div class="bk-by">' + esc(cfg.author) + '</div>' : '');
  var bg = kind === 'photo' ? '<img class="bk-bleedimg" alt="" src="' + esc(photo) + '">' : (kind === 'art' ? bkArtSvg(c.art || th.art, 'bk-bleedsvg') : '');
  if(layout === 'split' && kind !== 'plain'){
    bg = kind === 'photo' ? '<img class="bk-topimg" alt="" src="' + esc(photo) + '">' : '<div class="bk-topimg">' + bkArtSvg(c.art || th.art, 'bk-fill') + '</div>';
    return { cls: 'bk-frontcover split' + (kind === 'plain' ? ' plain' : ''), inner: bg + '<div class="bk-covertext split">' + text + '</div>', pt: BOOK_SIZES[cfg.size].fs };
  }
  var cls = 'bk-frontcover ' + (layout === 'overlay' ? 'ovl' : layout) + (kind === 'plain' ? ' plain' : '');
  return { cls: cls, inner: bg + '<div class="bk-covertext ' + (layout === 'overlay' ? 'ovl' : layout) + '">' + (layout === 'label' ? '<div class="bk-label">' + text + '</div>' : text) + '</div>', pt: BOOK_SIZES[cfg.size].fs };
}
function bkBackCover(cfg, recs){
  var th = bkThemeOf(cfg), kind = cfg.cover.kind === 'plain' ? 'plain' : 'art';
  var bg = kind === 'art' ? bkArtSvg(cfg.cover.art || th.art, 'bk-bleedsvg soft') : '';
  var blurb = cfg.backBlurb ? '<div class="bk-blurb">' + nl2br(cfg.backBlurb) + '</div>' : '';
  return { cls: 'bk-backcover' + (kind === 'plain' ? ' plain' : ''), inner: bg + '<div class="bk-backbox">' + blurb + '<div class="bk-backtext">' + recs.length + ' recipe' + (recs.length === 1 ? '' : 's') + '<br><small>Made with Recipe Box</small></div></div>', pt: BOOK_SIZES[cfg.size].fs };
}
function bkSpineMm(cfg, nPages){
  var b = BOOK_BINDINGS[cfg.binding] || BOOK_BINDINGS.paperback;
  return Math.round(Math.max(nPages * 0.058 + b.extra, b.minSpine || 0) * 100) / 100;
}
/* the whole cover as one flat sheet: back | spine | front (with the extra margin a printer needs when withMargin is true) */
function bkWrapDims(cfg, nPages, withMargin){
  var S = BOOK_SIZES[cfg.size], m = withMargin ? BOOK_BINDINGS[cfg.binding].wrap : 0, sp = bkSpineMm(cfg, nPages);
  return { w: Math.round((2 * S.w + sp + 2 * m) * 100) / 100, h: Math.round((S.h + 2 * m) * 100) / 100, m: m, spine: sp };
}
function bkWrapHtml(cfg, built, withMargin){
  var S = BOOK_SIZES[cfg.size], D = bkWrapDims(cfg, built.interior.length, withMargin), m = D.m, th = bkThemeOf(cfg);
  var f = built.cover[0], bk = built.cover[1];
  var backShell = bkPageShell(cfg, bk.cls, bk.inner, 0, bk.pt, m), frontShell = bkPageShell(cfg, f.cls, f.inner, 0, f.pt, m);
  var spineTxt = '';
  if(D.spine >= 7 && built.interior.length >= 60) spineTxt = '<div class="bk-spinetext" style="width:' + D.spine + 'mm;"><span>' + esc(cfg.title || '') + (cfg.author ? ' &nbsp;·&nbsp; ' + esc(cfg.author) : '') + '</span></div>';
  var bgSpine = (cfg.cover.kind === 'plain') ? 'var(--bk-accent)' : 'var(--bk-deep)';
  return '<div class="bk-page bk-wrap bk-th-' + cfg.theme + '" style="width:' + D.w + 'mm;height:' + D.h + 'mm;' + bkVars(cfg, 0) + 'background:' + bgSpine + ';">' +
    '<div class="bk-wrappanel" style="left:0;top:0;width:' + (m + S.w) + 'mm;height:' + D.h + 'mm;"><div style="position:absolute;left:0;top:0;">' + backShell + '</div></div>' +
    '<div class="bk-wrappanel spine" style="left:' + (m + S.w) + 'mm;top:0;width:' + D.spine + 'mm;height:' + D.h + 'mm;">' + spineTxt + '</div>' +
    '<div class="bk-wrappanel" style="left:' + (m + S.w + D.spine) + 'mm;top:0;width:' + (S.w + m) + 'mm;height:' + D.h + 'mm;"><div style="position:absolute;left:-' + m + 'mm;top:0;">' + frontShell + '</div></div></div>';
}

function bkTocRows(cfg, recs){
  var rows = [], last = '';
  recs.forEach(function(rec, n){
    if(cfg.sections !== 'none' && rec.group && rec.group !== last){ rows.push({ h: rec.group }); last = rec.group; }
    rows.push({ n: n, t: rec.title });
  });
  return rows;
}
/* lays out a whole book: returns { interior: [page], cover: [front, back] }; a page is { cls, inner, pt, num } */
function bkBuild(cfg, recs){
  cfg = bkNormCfg(cfg);
  var M = bkMeasurer(cfg), S = BOOK_SIZES[cfg.size];
  var interior = [], padMm = Math.round(S.w * 0.085 * 10) / 10;
  try{
    var perPage = S.per, ids = recs.map(function(r){ return r.id; });
    function posOf(f){ var ps = f.pos || 'front'; if(ps.indexOf('after:') === 0 && ids.indexOf(ps.slice(6)) === -1) return 'end'; return ps; }
    function extrasAt(ps){ return cfg.front.filter(function(f){ return posOf(f) === ps; }); }
    var tocRows = bkTocRows(cfg, recs), nC = cfg.contents && recs.length ? Math.ceil(tocRows.length / perPage) : 0;
    var nFront = extrasAt('front').length, offset = 2 + nFront + nC, body = [], starts = [], lastGroup = '';
    var smallPt = Math.max(6.5, S.fs - 3);
    function fitPage(cls, inner, minPt){
      var pt = M.fit(cls, inner, minPt);
      return { cls: cls, inner: inner, pt: pt === null ? smallPt : pt, num: true };
    }
    function extraPage(f, withNum){
      var fp = bkFrontPage(f, S), o;
      if(fp.fit){ var fpt = M.fit(fp.cls, fp.inner); o = { cls: fp.cls, inner: fp.inner, pt: fpt === null ? smallPt : fpt, num: !!(withNum && fp.num) }; }
      else o = { cls: fp.cls, inner: fp.inner, pt: S.fs, num: false };
      return o;
    }
    extrasAt('start').forEach(function(f){ body.push(extraPage(f, true)); });
    recs.forEach(function(rec){
      if(cfg.sections === 'pages' && rec.group && rec.group !== lastGroup){
        body.push({ cls: 'bk-sectionpage', inner: '<div class="bk-sectitle">' + esc(rec.group) + '</div>', pt: S.fs, num: false });
      }
      if(rec.group) lastGroup = rec.group;
      var pages = [], hasPhoto = !!rec.img, opener = cfg.openers[rec.id];
      if(opener && opener.img) pages.push({ cls: 'bk-fullphoto', inner: '<img class="bk-bleedimg" alt="" src="' + esc(opener.img) + '">' + (opener.caption ? '<div class="bk-fullcap">' + nl2br(opener.caption) + '</div>' : ''), pt: S.fs, num: false });
      var heroFirst = hasPhoto && cfg.photoStyle === 'hero';
      if(heroFirst) pages.push({ cls: 'bk-fullphoto bk-recipehero', inner: bkHeroInner(rec), pt: S.fs, num: false });
      else if(hasPhoto) pages.push(fitPage('bk-photopage', bkPhotoInner(rec, Math.round(S.h * 0.5), cfg, padMm)));
      var readable = Math.max(7.5, S.fs - 2), textTitle = !hasPhoto || heroFirst, textNote = !hasPhoto || heroFirst;
      var single = bkTextInner(rec, { title: textTitle, ings: true, steps: rec.steps, note: textNote, src: true });
      var pt = M.fit('bk-textpage', single, readable);
      if(pt !== null){ pages.push({ cls: 'bk-textpage', inner: single, pt: pt, num: true }); }
      else {
        var i = 0, first = true;
        while(i < rec.steps.length || first){
          var take = rec.steps.length - i, chunkInner = null, ok = false, last = false;
          while(take >= (first ? 0 : 1)){
            last = (i + take >= rec.steps.length);
            chunkInner = bkTextInner(rec, { title: first ? textTitle : true, cont: !first, ings: first, steps: rec.steps.slice(i, i + take), startAt: i + 1, note: last && textNote, src: last });
            if(M.fit('bk-textpage', chunkInner, readable) !== null){ ok = true; break; }
            take--;
          }
          if(!ok){ take = first ? 0 : 1; last = (i + take >= rec.steps.length); chunkInner = bkTextInner(rec, { title: first ? textTitle : true, cont: !first, ings: first, steps: rec.steps.slice(i, i + take), startAt: i + 1, note: last && textNote, src: last }); }
          pages.push(fitPage('bk-textpage', chunkInner, readable));
          i += take; first = false;
        }
      }
      var startNo = offset + body.length + 1, lead = 0;
      while(lead < pages.length && /bk-fullphoto/.test(pages[lead].cls)) lead++;
      if(pages.length - lead >= 2 && (startNo + lead) % 2 === 1){
        /* keep a recipe's two pages facing each other: add a blank notes page before it (or before its photo page) */
        body.push({ cls: 'bk-notespage', inner: '<h2 class="bk-title">Notes</h2><div class="bk-lines"></div>', pt: S.fs, num: true }); startNo++;
      }
      starts.push(startNo + lead);
      pages.forEach(function(p){ body.push(p); });
      extrasAt('after:' + rec.id).forEach(function(f){ body.push(extraPage(f, true)); });
    });
    extrasAt('end').forEach(function(f){ body.push(extraPage(f, true)); });

    var title = '<div class="bk-cover-mark"></div><h1 class="bk-booktitle">' + esc(cfg.title || 'My Recipe Book') + '</h1>' +
      (cfg.subtitle ? '<div class="bk-sub">' + esc(cfg.subtitle) + '</div>' : '') + (cfg.author ? '<div class="bk-by">' + esc(cfg.author) + '</div>' : '');
    interior.push({ cls: 'bk-titlepage', inner: title, pt: S.fs, num: false });
    var ded = '';
    if(cfg.dedication) ded += '<div class="bk-ded">' + nl2br(cfg.dedication) + '</div>';
    if(cfg.intro) ded += '<div class="bk-intro">' + nl2br(cfg.intro) + '</div>';
    if(!ded) ded = '<div class="bk-ded small">' + recs.length + ' recipe' + (recs.length === 1 ? '' : 's') + '</div>';
    var dp = M.fit('bk-dedpage', ded);
    interior.push({ cls: 'bk-dedpage', inner: ded, pt: dp === null ? smallPt : dp, num: false });
    extrasAt('front').forEach(function(it){ interior.push(extraPage(it, false)); });
    for(var c = 0; c < nC; c++){
      var ch = '<h2 class="bk-title">Contents</h2><ol class="bk-toc">';
      tocRows.slice(c * perPage, (c + 1) * perPage).forEach(function(row){
        if(row.h) ch += '<li class="hd"><span>' + esc(row.h) + '</span></li>';
        else ch += '<li><span>' + esc(row.t) + '</span><i></i><b>' + starts[row.n] + '</b></li>';
      });
      ch += '</ol>';
      var cp = M.fit('bk-tocpage', ch);
      interior.push({ cls: 'bk-tocpage', inner: ch, pt: cp === null ? smallPt : cp, num: true });
    }
    body.forEach(function(p){ interior.push(p); });
    var minTotal = cfg.pad ? BOOK_MIN_PAGES : 0;
    while(interior.length < minTotal || interior.length % 2 === 1){
      interior.push({ cls: 'bk-notespage', inner: '<h2 class="bk-title">Notes</h2><div class="bk-lines"></div>', pt: S.fs, num: true });
    }
  } finally { M.done(); }
  return { interior: interior, cover: [bkFrontCover(cfg, recs), bkBackCover(cfg, recs)] };
}
function bkRenderPages(cfg, pages, startNum, bleed){
  return pages.map(function(p, i){ return bkPageShell(cfg, p.cls, p.inner, p.num ? (startNum + i) : 0, p.pt, bleed); }).join('');
}
function bkAllPages(cfg, built){
  return built.cover.slice(0, 1).concat(built.interior, built.cover.slice(1));
}
/* inside pages as Lulu wants them: bleed only on the top, bottom and outer edge (nothing on the spine side) */
function bkInteriorBleedHtml(cfg, built, b){
  var S = BOOK_SIZES[cfg.size];
  return built.interior.map(function(p, i){
    var shell = bkPageShell(cfg, p.cls, p.inner, p.num ? (i + 1) : 0, p.pt, b), right = ((i + 1) % 2 === 1);
    return '<div class="bk-clip" style="width:' + (S.w + b) + 'mm;height:' + (S.h + 2 * b) + 'mm;"><div style="position:absolute;top:0;left:' + (right ? -b : 0) + 'mm;">' + shell + '</div></div>';
  }).join('');
}
function bkAllHtml(cfg, built, bleed){
  var html = [];
  html.push(bkPageShell(cfg, built.cover[0].cls, built.cover[0].inner, 0, built.cover[0].pt, bleed));
  built.interior.forEach(function(p, i){ html.push(bkPageShell(cfg, p.cls, p.inner, p.num ? (i + 1) : 0, p.pt, bleed)); });
  html.push(bkPageShell(cfg, built.cover[1].cls, built.cover[1].inner, 0, built.cover[1].pt, bleed));
  return html;
}

/* ---- printing / saving as PDF through the browser's print dialog ---- */
function bkPrintCleanup(){ try{ document.body.className = document.body.className.replace(/\bbk-printing\b/g, '').replace(/\s+$/, ''); }catch(e){} }
function bkPrint(cfg, pagesHtml, dims){
  var S = dims || BOOK_SIZES[cfg.size];
  var host = document.getElementById('bk-print');
  if(!host){ host = document.createElement('div'); host.id = 'bk-print'; document.body.appendChild(host); }
  host.innerHTML = pagesHtml;
  var st = document.getElementById('bk-print-style');
  if(!st){ st = document.createElement('style'); st.id = 'bk-print-style'; document.head.appendChild(st); }
  st.textContent = '@media print{@page{size:' + S.w + 'mm ' + S.h + 'mm;margin:0;}}';
  bkPrintCleanup();
  document.body.className += ' bk-printing';
  setTimeout(function(){ try{ window.print(); }catch(e){} }, 250);
}
window.addEventListener('afterprint', bkPrintCleanup);

/* ---- viewer (preview and shared copy) ---- */
function bkFitFrames(){
  var frames = document.querySelectorAll('.bk-frame');
  Array.prototype.forEach.call(frames, function(f){
    var pw = parseFloat(f.getAttribute('data-w')) * MM_PX, ph = parseFloat(f.getAttribute('data-h')) * MM_PX;
    var avail = (f.parentNode ? f.parentNode.clientWidth : 320) - 96;
    var availH = Math.max(240, (window.innerHeight || 700) - 150);
    var s = Math.min(avail / pw, availH / ph, 1.6);
    if(!(s > 0)) s = 1;
    f.style.width = Math.round(pw * s) + 'px'; f.style.height = Math.round(ph * s) + 'px';
    var inner = f.firstChild;
    if(inner){ inner.style.webkitTransform = inner.style.transform = 'scale(' + s + ')'; }
  });
}
window.addEventListener('resize', function(){ bkFitFrames(); });
function bkViewerHtml(cfg, pageHtmls, idx, closeId, closeLabel, extraBtns){
  var S = BOOK_SIZES[cfg.size], n = pageHtmls.length;
  if(idx < 0) idx = 0; if(idx > n - 1) idx = n - 1;
  var label = idx === 0 ? 'Front cover' : (idx === n - 1 ? 'Back cover' : 'Page ' + idx + ' of ' + (n - 2));
  var html = '<div class="bk-viewer"><div class="bk-vbar">';
  html += '<button class="btn btn-ghost btn-sm" id="' + closeId + '" type="button">' + closeLabel + '</button>';
  html += '<span class="bk-vlabel">' + label + '</span>' + (extraBtns || '') + '</div>';
  html += '<div class="bk-stage"><button class="bk-nav prev" id="bk-prev" type="button" aria-label="Previous page"' + (idx === 0 ? ' disabled' : '') + '>‹</button>';
  html += '<div class="bk-frame" data-w="' + S.w + '" data-h="' + S.h + '"><div class="bk-scale">' + pageHtmls[idx] + '</div></div>';
  html += '<button class="bk-nav next" id="bk-next" type="button" aria-label="Next page"' + (idx === n - 1 ? ' disabled' : '') + '>›</button></div></div>';
  return html;
}
function bkAttachNav(getState, rerender){
  var prev = document.getElementById('bk-prev'), next = document.getElementById('bk-next');
  if(prev) prev.onclick = function(){ var s = getState(); s.idx = Math.max(0, s.idx - 1); rerender(); };
  if(next) next.onclick = function(){ var s = getState(); s.idx += 1; rerender(); };
  var stage = document.querySelector('.bk-stage');
  if(stage){
    var x0 = null;
    stage.ontouchstart = function(e){ x0 = e.touches && e.touches[0] ? e.touches[0].clientX : null; };
    stage.ontouchend = function(e){
      if(x0 === null) return;
      var x1 = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : x0, dx = x1 - x0; x0 = null;
      if(Math.abs(dx) > 50){ var s = getState(); s.idx = Math.max(0, s.idx + (dx < 0 ? 1 : -1)); rerender(); }
    };
  }
}
document.addEventListener('keydown', function(e){
  var s = ui.bookPreview || ui.bookView;
  if(!s || !s.pages) return;
  if(e.key === 'ArrowRight'){ s.idx = Math.min(s.pages.length - 1, s.idx + 1); render(); }
  else if(e.key === 'ArrowLeft'){ s.idx = Math.max(0, s.idx - 1); render(); }
  else if(e.key === 'Escape' && ui.bookPreview){ ui.bookPreview = null; render(); }
});

/* ---- the Book tab ---- */
function bkSig(cfg){
  var L = function(x){ return x ? String(x).length : 0; };
  return JSON.stringify([cfg.title, cfg.subtitle, cfg.author, cfg.dedication, cfg.intro, cfg.theme, cfg.accent, cfg.size, cfg.photos, cfg.contents, cfg.qty, cfg.pad, cfg.coverId, cfg.sel, cfg.notes,
    cfg.cover.kind, cfg.cover.art, cfg.cover.layout, L(cfg.cover.photo), cfg.backBlurb, cfg.binding, cfg.photoStyle, cfg.order, cfg.sections, cfg.showSource,
    cfg.front.map(function(f){ return [f.kind, f.title, f.text, f.pos, L(f.img)]; }), Object.keys(cfg.openers).map(function(k){ var o = cfg.openers[k]; return [k, L(o && o.img), o && o.caption]; }),
    bookSelectedRecipes(cfg).map(function(r){ return [r.title, r.time, r.servings, r.ingredients, r.steps, r.cover ? r.cover.length : 0, r.unitsLock, r.tags, r.source, r.originalUrl]; }), E.state.settings.units]);
}
function bkGetBuilt(cfg){
  var sig = bkSig(cfg);
  if(ui.bookBuilt && ui.bookBuilt.sig === sig) return ui.bookBuilt;
  var recs = prepareBookRecipes(cfg);
  var built = bkBuild(cfg, recs);
  ui.bookBuilt = { sig: sig, built: built, pages: bkAllHtml(cfg, built), recs: recs };
  return ui.bookBuilt;
}

/* what a printer needs to know, plus anything likely to print badly */
function bkPrintInfo(cfg, bb){
  var S = BOOK_SIZES[cfg.size], n = bb.built.interior.length, bd = BOOK_BINDINGS[cfg.binding] || BOOK_BINDINGS.paperback;
  var D = bkWrapDims(cfg, n, true), inch = S.w / 25.4, warn = [], ok = [];
  function mmIn(mm){ return (Math.round(mm / 25.4 * 100) / 100) + ' in / ' + (Math.round(mm * 100) / 100) + ' mm'; }
  function sz(w, h){ return (Math.round(w / 25.4 * 100) / 100) + ' × ' + (Math.round(h / 25.4 * 100) / 100) + ' in / ' + (Math.round(w * 100) / 100) + ' × ' + (Math.round(h * 100) / 100) + ' mm'; }
  var spec = [
    ['Binding', bd.label + (cfg.binding === 'hardback' ? ' (case wrap)' : ' (perfect bound)')],
    ['Trim size', sz(S.w, S.h)],
    ['Inside pages', String(n)],
    ['Inside page file size', sz(S.w + BLEED_MM, S.h + 2 * BLEED_MM) + ' (bleed on the top, bottom and outer edge only)'],
    ['Spine width (estimate)', mmIn(D.spine)],
    ['Cover file (back + spine + front, one page)', sz(D.w, D.h) + (cfg.binding === 'hardback' ? ' (includes the ' + mmIn(D.m) + ' wrap margin)' : ' (includes ' + mmIn(D.m) + ' bleed)')]
  ];
  if(n % 2) warn.push('The inside has an odd number of pages. Printers need an even number.'); else ok.push('Page count is even.');
  if(n < 24) warn.push('Only ' + n + ' pages. Many printers need at least 24 for a glued or hardback book. Tick “Add blank Notes pages” in step 5.'); else ok.push(n + ' pages is enough to print.');
  if(n > 400) warn.push('Over 400 pages may be too thick for some printers.');
  if(D.spine < 7) ok.push('Spine is thin, so no lettering is printed on it.');
  var uses = cfg.photoStyle !== 'top', openers = 0, k;
  for(k in cfg.openers) if(cfg.openers.hasOwnProperty(k) && cfg.openers[k] && cfg.openers[k].img) openers++;
  if(uses && cfg.photos !== false) warn.push('Recipe photos run to the page edge, but they are stored at about 700 px, which prints at about ' + Math.round(700 / inch) + ' dpi here (300 is ideal). Expect them to look slightly soft.');
  if(cfg.cover.kind === 'photo' && cfg.cover.photo) ok.push('Your own cover photo is stored at about ' + Math.round(1500 / inch) + ' dpi at this size.');
  if(cfg.size === 'a5' || cfg.size === 'a4') ok.push('Prodigi prints this size (A5 and A4 match theirs). Use \u201cSave one PDF for Prodigi\u201d below.');
  else warn.push('Prodigi doesn\u2019t print this page size (they do A5, A4 and a few photo-book sizes). Pick A5 or A4 in step 5 if you want to use Prodigi.');
  if(!cfg.bleedPdf) warn.push('“Print-ready PDF” is off in this step. Turn it on before sending files to a printer.');
  return { spec: spec, warn: warn, ok: ok, text: (cfg.title || 'My Recipe Book') + ' – print specification\n' + spec.map(function(r){ return r[0] + ': ' + r[1]; }).join('\n') + '\nPDFs: inside pages and cover as separate files (cover as one wrap-around sheet).\nSpine width is an estimate; the printer’s own calculator has the final say.' };
}
function bkAgo(t){
  var m = Math.round((Date.now() - t) / 60000);
  if(m < 1) return 'just now';
  if(m < 60) return m + ' min ago';
  var h = Math.round(m / 60);
  if(h < 24) return h + ' h ago';
  return new Date(t).toLocaleDateString();
}
function bkPosSelect(cfg, f, i){
  var cur = f.pos || 'front', ids = [], o = [['front', 'At the front, before the contents'], ['start', 'Right after the contents']];
  bkOrdered(cfg).forEach(function(x){ ids.push(x.r.id); o.push(['after:' + x.r.id, 'After \u201c' + (x.r.title || 'Untitled') + '\u201d']); });
  o.push(['end', 'At the very end']);
  if(cur.indexOf('after:') === 0 && ids.indexOf(cur.slice(6)) === -1) cur = 'end';
  var h = '<label class="bk-poslabel">Where it goes</label><select data-bk-fpos="' + i + '">';
  o.forEach(function(x){ h += '<option value="' + esc(x[0]) + '"' + (x[0] === cur ? ' selected' : '') + '>' + esc(x[1]) + '</option>'; });
  return h + '</select>';
}
function bkUploadBtn(key, label){
  return '<label class="btn btn-ghost btn-sm bk-upload">' + label + '<input type="file" accept="image/*" data-bk-upload="' + esc(key) + '" style="display:none;"></label>';
}
function bkThumb(src){ return '<img class="bk-thumb" alt="" src="' + esc(src) + '">'; }
function bkOpenCls(k){ var o = ui.bkOpen || {}; var open = (k in o) ? o[k] : (k === '1'); return open ? ' open' : ''; }
function renderBookTab(){
  var cfg = bookCfg(), html = '';
  bkKickFonts(cfg.theme);
  BOOK_THEME_ORDER.forEach(function(id){ if(id !== cfg.theme) bkFontsPromise(id); });
  var all = E.state.recipes.slice().sort(function(a, b){ return String(a.title).toLowerCase() < String(b.title).toLowerCase() ? -1 : 1; });
  var q = String(ui.bookSearch || '').toLowerCase();
  var shown = q ? all.filter(function(r){ return String(r.title).toLowerCase().indexOf(q) > -1; }) : all;
  var sel = bookSelectedRecipes(cfg), ord = bkOrdered(cfg), manual = cfg.order === 'manual';
  html += '<div class="card-block"><h4>Your books</h4><p style="font-size:12px;color:var(--ink-soft);margin:0 0 8px;">Make as many books as you like. Everything saves on this device as you go, and you can save a book to a file to back it up or open it on another device.</p>';
  E.state.books.forEach(function(b){
    var n = (b.sel || []).length;
    html += '<button type="button" class="bk-libitem' + (b.id === cfg.id ? ' on' : '') + '" data-bk-switch="' + esc(b.id) + '"><span class="bk-libname">' + esc(b.title || 'Untitled book') + (b.id === cfg.id ? ' \u2713' : '') + '</span><span class="bk-libmeta">' + n + ' recipe' + (n === 1 ? '' : 's') + (b.updatedAt ? ' \u00b7 edited ' + bkAgo(b.updatedAt) : '') + '</span></button>';
  });
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;"><button class="btn btn-primary btn-sm" id="bk-new" type="button">+ New book</button><button class="btn btn-ghost btn-sm" id="bk-dup" type="button">Duplicate this book</button><button class="btn btn-ghost btn-sm" id="bk-del" type="button">Delete this book</button>' +
    '<button class="btn btn-ghost btn-sm" id="bk-filesave" type="button">Save book file</button><label class="btn btn-ghost btn-sm" style="cursor:pointer;">Open book file<input type="file" accept=".json,application/json" id="bk-fileopen" style="display:none;"></label></div>';
  html += '<div class="status-line" style="margin-top:8px;">' + (ui.saveError ? '\u26a0 This device is full, so recent changes may not be saved. Save the book to a file and remove photos you don\u2019t need.' : '\u2713 Saved on this device' + (cfg.updatedAt ? ' (' + bkAgo(cfg.updatedAt) + ')' : '')) + '</div></div>';
  html += '<p class="bk-intro-line">Choose recipes, pick a look, then save a print-ready PDF or share an online copy.</p>';

  html += '<div class="card-block bk-sec' + bkOpenCls('1') + '"><h4 data-bk-sec="1">1. Choose recipes (' + sel.length + ' picked)</h4>';
  html += '<input type="text" id="bk-search" placeholder="Search recipes..." value="' + esc(ui.bookSearch || '') + '">';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0;"><button class="btn btn-ghost btn-sm" id="bk-select-all" type="button">Pick all' + (q ? ' shown' : '') + '</button><button class="btn btn-ghost btn-sm" id="bk-select-rep" type="button">Pick my repertoire</button><button class="btn btn-ghost btn-sm" id="bk-select-none" type="button">Clear</button></div>';
  if(collectionsList().length){
    html += '<div class="field-group"><label class="field">Add everything from a collection</label><select id="bk-pick-col"><option value="">Choose\u2026</option>';
    collectionsList().forEach(function(c){ html += '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; });
    html += '</select></div>';
  }
  if(!all.length) html += '<p style="font-size:13px;color:var(--ink-soft);">Add some recipes first.</p>';
  html += '<div class="bk-pick">';
  shown.forEach(function(r){
    html += '<label class="tag-opt"><input type="checkbox" data-bk-pick="' + esc(r.id) + '"' + (cfg.sel.indexOf(r.id) > -1 ? ' checked' : '') + '> ' + esc(r.title) + '</label>';
  });
  html += '</div></div>';

  if(sel.length){
    html += '<div class="card-block bk-sec' + bkOpenCls('2') + '"><h4 data-bk-sec="2">2. Order &amp; extra notes</h4>';
    html += '<div class="field-group"><label class="field">Put the recipes in order</label><div class="chip-row">';
    Object.keys(BOOK_ORDERS).forEach(function(k){ html += '<button type="button" class="chip' + (cfg.order === k ? ' active' : '') + '" data-bk-order="' + k + '">' + esc(BOOK_ORDERS[k]) + '</button>'; });
    html += '</div>';
    if(cfg.order === 'ingredient') html += '<p style="font-size:12px;color:var(--ink-soft);margin:6px 0 0;">The main ingredient is a best guess from the ingredient names, and recipes are A\u2013Z within each group.</p>';
    else if(cfg.order === 'meal' || cfg.order === 'dish') html += '<p style="font-size:12px;color:var(--ink-soft);margin:6px 0 0;">Uses each recipe\u2019s category tag (Breakfast, Main, Dessert\u2026). Recipes with no category go in \u201cMore recipes\u201d at the end. A\u2013Z within each group.</p>';
    if(cfg.order !== 'manual' && cfg.order !== 'az'){
      html += '<label class="field" style="margin-top:8px;">Section headings</label><div class="chip-row">';
      Object.keys(BOOK_SECTIONS).forEach(function(k){ html += '<button type="button" class="chip' + (cfg.sections === k ? ' active' : '') + '" data-bk-sections="' + k + '">' + esc(BOOK_SECTIONS[k]) + '</button>'; });
      html += '</div>';
    }
    html += '</div><p style="font-size:12px;color:var(--ink-soft);margin:0 0 8px;">' + (manual ? 'Use the arrows to move recipes. ' : 'The order above is set by your sorting choice. ') + 'Notes print on the recipe’s page (a family story, a tip, who it’s from).</p>';
    var lastG = '';
    ord.forEach(function(x, i){
      var r = x.r;
      if(!manual && x.g && cfg.sections !== 'none' && x.g.name !== lastG){ lastG = x.g.name; html += '<div style="font-weight:600;font-size:13px;margin:10px 0 4px;color:var(--basil-dark);">' + esc(x.g.name) + '</div>'; }
      html += '<div class="bk-row"><div class="bk-rowtop"><span class="bk-rtitle">' + (i + 1) + '. ' + esc(r.title) + '</span>';
      html += '<button class="mv" type="button" data-bk-up="' + esc(r.id) + '"' + ((i === 0 || !manual) ? ' disabled' : '') + ' aria-label="Move up">▲</button>';
      html += '<button class="mv" type="button" data-bk-down="' + esc(r.id) + '"' + ((i === sel.length - 1 || !manual) ? ' disabled' : '') + ' aria-label="Move down">▼</button>';
      html += '<button class="small-x" type="button" data-bk-remove="' + esc(r.id) + '" aria-label="Remove">&times;</button></div>';
      html += '<textarea rows="2" data-bk-note="' + esc(r.id) + '" placeholder="Extra note (optional)">' + esc(cfg.notes[r.id] || '') + '</textarea>';
      var op = cfg.openers[r.id];
      html += '<div class="bk-opener">' + (op && op.img ? bkThumb(op.img) + '<input type="text" data-bk-opcap="' + esc(r.id) + '" placeholder="Caption (optional)" value="' + esc(op.caption || '') + '"><button class="btn btn-ghost btn-sm" type="button" data-bk-opremove="' + esc(r.id) + '">Remove photo page</button>' : bkUploadBtn('opener:' + r.id, '+ Full-page photo before this recipe')) + '</div></div>';
    });
    html += '</div>';
  }

  html += '<div class="card-block bk-sec' + bkOpenCls('3') + '"><h4 data-bk-sec="3">3. Title &amp; words</h4>';
  [['title', 'Book title', 'text'], ['subtitle', 'Subtitle (optional)', 'text'], ['author', 'By (optional)', 'text']].forEach(function(f){
    html += '<div class="field-group"><label class="field">' + f[1] + '</label><input type="text" data-bk-field="' + f[0] + '" value="' + esc(cfg[f[0]]) + '"></div>';
  });
  html += '<div class="field-group"><label class="field">Dedication (optional)</label><textarea rows="2" data-bk-field="dedication" placeholder="For Mum, who taught us all to cook.">' + esc(cfg.dedication) + '</textarea></div>';
  html += '<div class="field-group"><label class="field">Introduction (optional)</label><textarea rows="3" data-bk-field="intro">' + esc(cfg.intro) + '</textarea></div></div>';

  html += '<div class="card-block bk-sec' + bkOpenCls('4') + '"><h4 data-bk-sec="4">4. Extra pages <small style="font-weight:400;">(optional)</small></h4><p style="font-size:12px;color:var(--ink-soft);margin:0 0 8px;">Add handwritten notes, family stories with a photo, favourite quotes, full-page pictures or a kitchen conversions chart. Add as many as you like and choose where each one goes: the front, after the contents, after a particular recipe, or the end.</p>';
  cfg.front.forEach(function(f, i){
    var needsImg = f.kind === 'story' || f.kind === 'photo';
    html += '<div class="bk-row"><div class="bk-rowtop"><span class="bk-rtitle">' + (i + 1) + '. ' + esc(BOOK_FRONT_KINDS[f.kind]) + '</span>';
    html += '<button class="mv" type="button" data-bk-fup="' + i + '"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move up">▲</button><button class="mv" type="button" data-bk-fdown="' + i + '"' + (i === cfg.front.length - 1 ? ' disabled' : '') + ' aria-label="Move down">▼</button>';
    html += '<button class="small-x" type="button" data-bk-fremove="' + i + '" aria-label="Remove">&times;</button></div>';
    html += bkPosSelect(cfg, f, i);
    if(f.kind !== 'photo') html += '<input type="text" style="margin-top:6px;" data-bk-ftitle="' + i + '" placeholder="' + (f.kind === 'note' ? 'Sign-off, e.g. Love, Mum' : (f.kind === 'quote' ? 'Who said it (optional)' : (f.kind === 'dedication' ? 'Name (optional)' : (f.kind === 'conversion' ? 'Heading (optional, default \u201cKitchen conversions\u201d)' : 'Title')))) + '" value="' + esc(f.title || '') + '">';
    if(f.kind !== 'conversion') html += '<textarea rows="' + (f.kind === 'photo' ? 2 : 4) + '" data-bk-ftext="' + i + '" placeholder="' + (f.kind === 'photo' ? 'Caption (optional)' : 'Write it here\u2026') + '">' + esc(f.text || '') + '</textarea>';
    if(f.kind === 'conversion') html += '<p style="font-size:12px;color:var(--ink-soft);margin:6px 0 0;">A one-page chart: spoons, cups and pints, weights, oven temperatures (\u00b0C, \u00b0F, gas) and cup weights for common ingredients.</p>';
    if(needsImg) html += '<div class="bk-opener">' + (f.img ? bkThumb(f.img) + '<button class="btn btn-ghost btn-sm" type="button" data-bk-fimgremove="' + i + '">Remove photo</button>' : bkUploadBtn('front:' + i, '+ Add a photo')) + '</div>';
    html += '</div>';
  });
  if(cfg.front.length < BOOK_MAX_EXTRAS){
    html += '<div class="chip-row" style="margin-top:6px;">';
    Object.keys(BOOK_FRONT_KINDS).forEach(function(k){ html += '<button type="button" class="chip" data-bk-fadd="' + k + '">+ ' + esc(BOOK_FRONT_KINDS[k]) + '</button>'; });
    html += '</div>';
  }
  html += '</div>';

  html += '<div class="card-block bk-sec' + bkOpenCls('5') + '"><h4 data-bk-sec="5">5. Look &amp; size</h4>';
  html += '<div class="field-group"><label class="field">Theme</label><div class="bk-themes">';
  BOOK_THEME_ORDER.forEach(function(id){
    var th = BOOK_THEMES[id];
    html += '<button type="button" class="bk-theme-tile' + (cfg.theme === id ? ' on' : '') + '" data-bk-theme="' + id + '" style="background:' + th.paper + ';color:' + th.ink + ';">' +
      '<span class="bk-tt-bar" style="background:' + th.accent + ';"></span><span class="bk-tt-name" style="font-family:' + th.head + ';">' + esc(th.label) + '</span><span class="bk-tt-note" style="font-family:' + th.body + ';">' + esc(th.note) + '</span></button>';
  });
  html += '</div></div><div class="field-group"><label class="field">Accent colour</label><div class="chip-row">';
  var swatches = [bkThemeOf(cfg).accent].concat(BOOK_ACCENTS.filter(function(c){ return c !== bkThemeOf(cfg).accent; }));
  swatches.forEach(function(c){ html += '<button type="button" class="bk-sw' + (cfg.accent === c ? ' on' : '') + '" data-bk-accent="' + c + '" style="background:' + c + ';" aria-label="Colour ' + c + '"></button>'; });
  html += '</div></div><div class="field-group"><label class="field">Recipe photos</label><div class="chip-row">';
  [['top', 'Above the title'], ['edge', 'Edge to edge at the top'], ['hero', 'Full-page photo first']].forEach(function(o){ html += '<button type="button" class="chip' + (cfg.photoStyle === o[0] ? ' active' : '') + '" data-bk-pstyle="' + o[0] + '">' + o[1] + '</button>'; });
  html += '</div></div><div class="field-group"><label class="field">Page size</label><div class="chip-row">';
  Object.keys(BOOK_SIZES).forEach(function(k){ html += '<button type="button" class="chip' + (cfg.size === k ? ' active' : '') + '" data-bk-size="' + k + '">' + BOOK_SIZES[k].label + '</button>'; });
  html += '</div></div>';
  [['photos', 'Include recipe photos'], ['contents', 'Contents page with page numbers'], ['qty', 'Show quantities inside the method steps'], ['showSource', 'Print each recipe’s source / reference (set on the recipe itself)'], ['pad', 'Add blank “Notes” pages to reach a printable length (' + BOOK_MIN_PAGES + ' pages)']].forEach(function(t){
    html += '<label class="tag-opt"><input type="checkbox" data-bk-toggle="' + t[0] + '"' + (cfg[t[0]] ? ' checked' : '') + '> ' + t[1] + '</label>';
  });
  var withPhotos = sel.filter(function(r){ return r.cover; });
  html += '<p style="font-size:12px;color:var(--ink-soft);margin:8px 0 0;">Amounts use each recipe’s own units (Settings, or the recipe’s override).</p></div>';

  var bb = sel.length ? bkGetBuilt(cfg) : null, cv = cfg.cover;
  html += '<div class="card-block bk-sec' + bkOpenCls('6') + '"><h4 data-bk-sec="6">6. Cover &amp; binding</h4>';
  html += '<div class="field-group"><label class="field">Front cover</label><div class="chip-row">';
  [['art', 'Illustration'], ['photo', 'Photo'], ['plain', 'Colour only']].forEach(function(o){ html += '<button type="button" class="chip' + (cv.kind === o[0] ? ' active' : '') + '" data-bk-ckind="' + o[0] + '">' + o[1] + '</button>'; });
  html += '</div></div>';
  if(cv.kind === 'art'){
    html += '<div class="bk-arts">';
    Object.keys(BOOK_ARTS).forEach(function(id){ html += '<button type="button" class="bk-arttile' + (cv.art === id ? ' on' : '') + '" data-bk-art="' + id + '" style="' + bkVars(cfg, 0) + '" aria-label="' + BOOK_ARTS[id] + '">' + bkArtSvg(id, 'bk-fill') + '<span>' + BOOK_ARTS[id] + '</span></button>'; });
    html += '</div>';
  }
  if(cv.kind === 'photo'){
    html += '<div class="bk-opener">' + (cv.photo ? bkThumb(cv.photo) + '<button class="btn btn-ghost btn-sm" type="button" id="bk-cover-photo-remove">Remove my photo</button>' : bkUploadBtn('cover', '+ Upload a cover photo')) + '</div>';
    if(!cv.photo && withPhotos.length){
      html += '<div class="field-group" style="margin-top:6px;"><label class="field">…or use a recipe photo</label><select id="bk-cover-select"><option value="">First recipe photo</option>';
      withPhotos.forEach(function(r){ html += '<option value="' + esc(r.id) + '"' + (cfg.coverId === r.id ? ' selected' : '') + '>' + esc(r.title) + '</option>'; });
      html += '</select></div>';
    }
    html += '<p style="font-size:12px;color:var(--ink-soft);margin:6px 0 0;">A photo you upload here is kept at higher quality than recipe photos, so it prints sharper. If there\u2019s no photo, the illustration is used.</p>';
  }
  html += '<div class="field-group" style="margin-top:8px;"><label class="field">Title position</label><div class="chip-row">';
  Object.keys(BOOK_COVER_LAYOUTS).forEach(function(k){ html += '<button type="button" class="chip' + (cv.layout === k ? ' active' : '') + '" data-bk-clayout="' + k + '">' + BOOK_COVER_LAYOUTS[k] + '</button>'; });
  html += '</div></div>';
  html += '<div class="field-group"><label class="field">Back cover words (optional)</label><textarea rows="3" data-bk-field="backBlurb" placeholder="A few words about the book, or a message to the person you\u2019re giving it to.">' + esc(cfg.backBlurb) + '</textarea></div>';
  html += '<div class="field-group"><label class="field">Binding</label><div class="bk-bindings">';
  Object.keys(BOOK_BINDINGS).forEach(function(k){ html += '<button type="button" class="bk-bind' + (cfg.binding === k ? ' on' : '') + '" data-bk-binding="' + k + '"><strong>' + BOOK_BINDINGS[k].label + '</strong><span>' + BOOK_BINDINGS[k].note + '</span></button>'; });
  html += '</div></div>';
  if(bb){
    var wd = bkWrapDims(cfg, bb.built.interior.length, false);
    html += '<div class="bk-frame-host"><div class="bk-frame" data-w="' + wd.w + '" data-h="' + wd.h + '"><div class="bk-scale">' + bkWrapHtml(cfg, bb.built, false) + '</div></div></div>';
    html += '<p style="font-size:12px;color:var(--ink-soft);margin:6px 0 0;">Back, spine and front laid flat. ' + bb.built.interior.length + ' inside pages gives a spine of about ' + wd.spine + ' mm' + (bb.built.interior.length < 60 ? ' (too slim for spine lettering, which needs about 60+ pages)' : '') + '. The printer confirms the exact width when you order; prices are quoted then, too.</p>';
  } else html += '<p style="font-size:12px;color:var(--ink-soft);">Pick some recipes to see the cover laid out.</p>';
  html += '</div>';

  var pub = ui.bookPub || {};
  html += '<div class="card-block bk-sec' + bkOpenCls('7') + '"><h4 data-bk-sec="7">7. Preview, save &amp; share</h4>';
  if(!sel.length) html += '<p style="font-size:13px;color:var(--ink-soft);">Pick at least one recipe above.</p>';
  else {
    html += '<label class="tag-opt"><input type="checkbox" data-bk-toggle="bleedPdf"' + (cfg.bleedPdf ? ' checked' : '') + '> Print-ready PDF: adds the 0.125 in (3.2 mm) extra edge printers need for pictures that run to the page edge, and makes the cover one wrap-around sheet</label>';
    html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;"><button class="btn btn-primary" id="bk-preview-btn" type="button">Preview the book</button>';
    html += '<button class="btn btn-accent" id="bk-print-btn" type="button">Save pages as PDF…</button>';
    html += '<button class="btn btn-ghost" id="bk-print-cover-btn" type="button">Save cover as PDF…</button>';
    html += '<button class="btn btn-ghost" id="bk-print-prodigi-btn" type="button">Save one PDF for Prodigi…</button>';
    html += '<button class="btn btn-ghost" id="bk-save-collection" type="button">Save these recipes as a collection</button></div>';
    html += '<p style="font-size:12px;color:var(--ink-soft);margin:8px 0 0;">“Save pages” and “Save cover” make the two files Lulu asks for. “One PDF for Prodigi” makes the single file Prodigi asks for (front cover, pages, back cover). In the print window choose “Save as PDF” (on iPad: the share icon, then Save to Files). Set margins to none and turn off headers and footers.</p>';
    var pi = bkPrintInfo(cfg, bkGetBuilt(cfg));
    html += '<div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px;"><strong style="font-size:14px;">Print check</strong>';
    html += '<table style="font-size:12px;margin:6px 0;border-collapse:collapse;">';
    pi.spec.forEach(function(r){ html += '<tr><td style="padding:2px 12px 2px 0;color:var(--ink-soft);">' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td></tr>'; });
    html += '</table>';
    pi.ok.forEach(function(m){ html += '<div style="font-size:12px;color:var(--green,#3b6b3b);">✓ ' + esc(m) + '</div>'; });
    pi.warn.forEach(function(m){ html += '<div style="font-size:12px;color:#9a5a00;margin-top:3px;">⚠ ' + esc(m) + '</div>'; });
    html += '<div style="margin-top:8px;"><button class="btn btn-ghost btn-sm" id="bk-copy-specs" type="button">Copy print specs</button></div></div>';
    html += '<div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px;"><strong style="font-size:14px;">Online copy</strong>';
    if(!syncIsActive()) html += '<p style="font-size:13px;color:var(--ink-soft);">Sign in to publish an online copy.</p>';
    else {
      html += '<p style="font-size:12px;color:var(--ink-soft);margin:4px 0 8px;">Anyone with the link can read the book and print it. It stays online until you stop sharing, and updates to the same link when you publish again.</p>';
      html += '<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn btn-primary btn-sm" id="bk-publish-btn" type="button"' + (pub.busy ? ' disabled' : '') + '>' + (pub.busy ? 'Publishing…' : (cfg.publishedId ? 'Update online copy' : 'Publish online copy')) + '</button>';
      if(cfg.publishedId) html += '<button class="btn btn-ghost btn-sm" id="bk-unpublish-btn" type="button"' + (pub.busy ? ' disabled' : '') + '>Stop sharing</button>';
      html += '</div>';
      if(pub.msg) html += '<div class="status-line">' + esc(pub.msg) + '</div>';
      if(pub.error) html += '<div class="error-line">' + esc(pub.error) + '</div>';
      if(cfg.publishedId){
        var link = shareBase() + '#book=' + cfg.publishedId;
        html += '<div style="margin-top:8px;font-size:12px;word-break:break-all;"><a href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(link) + '</a></div>';
        html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;"><button class="btn btn-ghost btn-sm" id="bk-copy-link" type="button">Copy link</button><button class="btn btn-ghost btn-sm" id="bk-wa-link" type="button">Send on WhatsApp</button></div>';
      }
    }
    html += '</div>';
    html += '<p style="font-size:12px;color:var(--ink-soft);margin:12px 0 0;">Ordering a printed copy from here is coming. For now, save both PDFs and take them, with the print specs above, to any print-on-demand service (for example Lulu).</p>';
  }
  html += '</div>';
  return html;
}
function renderBookPreviewOverlay(){
  var cfg = bookCfg(), b = bkGetBuilt(cfg), p = ui.bookPreview;
  p.pages = b.pages;
  if(p.idx > b.pages.length - 1) p.idx = b.pages.length - 1;
  var extra = '<span style="flex:1"></span><span class="bk-vlabel" style="font-weight:400;">' + (b.pages.length - 2) + ' pages inside</span>';
  return '<div class="overlay bk-overlay" id="bk-preview-overlay">' + bkViewerHtml(cfg, b.pages, p.idx, 'bk-preview-close', 'Close preview', extra) + '</div>';
}
function renderBookViewerPage(){
  var v = ui.bookView, html = '<div class="bk-page-wrap">';
  if(v.status === 'loading') return html + '<div class="card-block"><div class="status-line"><span class="spinner"></span> Opening the book…</div></div></div>';
  if(v.status === 'error') return html + '<div class="card-block"><h4>Couldn’t open this book</h4><p style="font-size:13px;">' + esc(v.error || '') + '</p><button class="btn btn-ghost" id="bk-view-close" type="button">Close</button></div></div>';
  var extra = '<span style="flex:1"></span><button class="btn btn-accent btn-sm" id="bk-view-print" type="button">Print / save PDF</button>';
  return html + bkViewerHtml(v.cfg, v.pages, v.idx, 'bk-view-close', E.sync.user ? 'Back to Recipe Box' : 'Close', extra) + '</div>';
}
function closeBookView(){
  ui.bookView = null;
  try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){ try{ location.hash = ''; }catch(e2){} }
  render();
}
function attachBookViewerHandlers(){
  var v = ui.bookView;
  var cl = document.getElementById('bk-view-close'); if(cl) cl.onclick = closeBookView;
  if(v && v.status === 'ready'){
    bkAttachNav(function(){ return v; }, function(){ if(v.idx > v.pages.length - 1) v.idx = v.pages.length - 1; render(); });
    var pr = document.getElementById('bk-view-print');
    if(pr) pr.onclick = function(){ bkPrint(v.cfg, v.print.join('')); };
  }
  bkFitFrames();
}
function checkBookRoute(){
  var m = String(location.hash || '').match(/^#book=([a-z0-9]{6,24})$/);
  if(!m){
    if(ui.bookView){ ui.bookView = null; render(); }
    return false;
  }
  if(ui.bookView && ui.bookView.id === m[1]) return true;
  ui.bookView = { id: m[1], status: 'loading', idx: 0 };
  render();
  loadBookView(m[1]);
  return true;
}
function bkWhenDb(cb, tries){
  if(E.sync.db) return cb(null, E.sync.db);
  if((tries || 0) > 75) return cb(new Error('The online library couldn’t start. Check your connection and try again.'));
  setTimeout(function(){ bkWhenDb(cb, (tries || 0) + 1); }, 200);
}
function loadBookView(id){
  function fail(msg){ if(ui.bookView && ui.bookView.id === id){ ui.bookView.status = 'error'; ui.bookView.error = msg; render(); } }
  bkWhenDb(function(err, db){
    if(err) return fail(err.message);
    db.collection('books').doc(id).get().then(function(snap){
      if(!snap.exists) return fail('This book link is no longer available — it may have been removed by its owner.');
      var d = snap.data(), data = JSON.parse(d.data);
      var recs = data.recs || [], jobs = [];
      recs.forEach(function(r, i){
        if(r.imgDoc !== undefined && r.imgDoc !== null){
          jobs.push(db.collection('books').doc(id).collection('img').doc(String(r.imgDoc)).get().then(function(s){ if(s.exists) r.img = s.data().d; }).catch(function(){}));
        }
        r.ings = r.ings || []; r.steps = r.steps || []; r.tags = r.tags || []; r.note = r.note || ''; r.img = r.img || ''; r.src = r.src || ''; r.group = r.group || '';
      });
      return Promise.all(jobs).then(function(){
        if(!ui.bookView || ui.bookView.id !== id) return;
        var cfg = bkNormCfg(data.cfg);
        /* pictures that were stored as separate documents when the book was published */
        var picJobs = [];
        function getPic(docId, set){ if(docId === undefined || docId === null) return; picJobs.push(db.collection('books').doc(id).collection('img').doc(String(docId)).get().then(function(sn){ if(sn.exists) set(sn.data().d); }).catch(function(){})); }
        getPic(cfg.cover.photoDoc, function(d){ cfg.cover.photo = d; });
        cfg.front.forEach(function(f){ getPic(f.imgDoc, function(d){ f.img = d; }); });
        Object.keys(cfg.openers).forEach(function(k){ var o = cfg.openers[k]; if(o) getPic(o.imgDoc, function(d){ o.img = d; }); });
        return Promise.all(picJobs).then(function(){ return bkFontsPromise(cfg.theme); }).then(function(){
          if(!ui.bookView || ui.bookView.id !== id) return;
          var built = bkBuild(cfg, recs);
          var pages = bkAllHtml(cfg, built);
          ui.bookView = { id: id, status: 'ready', idx: 0, cfg: cfg, pages: pages, print: pages };
          render();
        });
      });
    }).catch(function(){ fail('Couldn’t open this book. Check your connection and try again. (If it keeps failing, the owner may need to update their Firestore rules — see Settings.)'); });
  });
}

/* ---- publishing the online copy ---- */
function bkShrinkImage(src, maxPx, q){
  return new Promise(function(resolve){
    if(!/^data:image/.test(src)) return resolve(src);
    var img = new Image();
    img.onload = function(){
      try{
        var s = Math.min(1, maxPx / Math.max(img.width, img.height)), cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * s)); cv.height = Math.max(1, Math.round(img.height * s));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL('image/jpeg', q));
      }catch(e){ resolve(src); }
    };
    img.onerror = function(){ resolve(''); };
    img.src = src;
  });
}
function bkSetPub(o){ ui.bookPub = o; render(); }
function publishBook(){
  var cfg = bookCfg();
  if(!syncIsActive() || !cfg.sel.length) return;
  var recs = prepareBookRecipes(cfg), id = cfg.publishedId || randomShareId(), db = E.sync.db, uidv = E.sync.user.uid;
  bkSetPub({ busy: true, msg: 'Preparing pictures…' });
  var imgJobs = recs.map(function(r){
    if(!r.img) return Promise.resolve('');
    if(!/^data:image/.test(r.img)) return Promise.resolve(r.img);   /* a web link stays a link */
    return bkShrinkImage(r.img, 900, 0.72).then(function(d){
      return d.length > 700000 ? bkShrinkImage(d, 600, 0.6) : d;
    });
  });
  /* the book's own pictures (cover photo, story and photo pages) are stored beside the recipe pictures */
  var extras = [];
  if(cfg.cover.photo) extras.push({ get: function(){ return cfg.cover.photo; }, set: function(i){ return { kind: 'cover', i: i }; } });
  cfg.front.forEach(function(f, fi){ if(f.img) extras.push({ get: function(){ return f.img; }, set: function(i){ return { kind: 'front', idx: fi, i: i }; } }); });
  Object.keys(cfg.openers).forEach(function(k){ var o = cfg.openers[k]; if(o && o.img) extras.push({ get: function(){ return o.img; }, set: function(i){ return { kind: 'opener', key: k, i: i }; } }); });
  var extraJobs = extras.map(function(x){ return bkShrinkImage(x.get(), 1100, 0.75).then(function(d){ return d.length > 700000 ? bkShrinkImage(d, 800, 0.65) : d; }); });
  Promise.all([Promise.all(imgJobs), Promise.all(extraJobs)]).then(function(both){
    var imgs = both[0], extraImgs = both[1];
    var docs = [], outRecs = recs.map(function(r, i){
      var o = { id: r.id, title: r.title, time: r.time, servings: r.servings, tags: r.tags, ings: r.ings, steps: r.steps, note: r.note, src: r.src || '', group: r.group || '' };
      if(imgs[i]){ if(/^data:image/.test(imgs[i])){ o.imgDoc = docs.length; docs.push(imgs[i]); } else o.img = imgs[i]; }
      return o;
    });
    var pubCfg = { title: cfg.title, subtitle: cfg.subtitle, author: cfg.author, dedication: cfg.dedication, intro: cfg.intro, theme: cfg.theme, accent: cfg.accent,
      size: cfg.size, photos: cfg.photos, contents: cfg.contents, pad: cfg.pad, coverId: cfg.coverId, qty: cfg.qty, sections: cfg.sections, showSource: cfg.showSource,
      cover: { kind: cfg.cover.kind, art: cfg.cover.art, layout: cfg.cover.layout }, backBlurb: cfg.backBlurb, binding: cfg.binding, photoStyle: cfg.photoStyle,
      front: cfg.front.map(function(f){ return { kind: f.kind, title: f.title, text: f.text, pos: f.pos }; }), openers: {} };
    Object.keys(cfg.openers).forEach(function(k){ var o = cfg.openers[k]; if(o) pubCfg.openers[k] = { caption: o.caption || '' }; });
    extras.forEach(function(x, xi){
      var d = extraImgs[xi]; if(!d) return;
      var slot = docs.length; docs.push(d);
      var t = x.set(slot);
      if(t.kind === 'cover') pubCfg.cover.photoDoc = slot;
      else if(t.kind === 'front') pubCfg.front[t.idx].imgDoc = slot;
      else if(pubCfg.openers[t.key]) pubCfg.openers[t.key].imgDoc = slot;
    });
    var json = JSON.stringify({ cfg: pubCfg, recs: outRecs });
    if(json.length > 900000) throw new Error('This book is too big for an online copy — try fewer recipes.');
    bkSetPub({ busy: true, msg: 'Publishing…' });
    var base = db.collection('books').doc(id), prevN = cfg.publishedN || 0;
    return base.set({ owner: uidv, updatedAt: Date.now(), title: cfg.title, data: json, nImgs: docs.length }).then(function(){
      var writes = docs.map(function(d, i){ return base.collection('img').doc(String(i)).set({ d: d }); });
      for(var k = docs.length; k < prevN; k++) writes.push(base.collection('img').doc(String(k)).delete().catch(function(){}));
      return Promise.all(writes);
    }).then(function(){
      cfg.publishedId = id; cfg.publishedAt = Date.now(); cfg.publishedN = docs.length;
      saveState();
      bkSetPub({ busy: false, msg: 'Published. The link below now shows your latest version.' });
    });
  }).catch(function(err){
    var perm = err && (err.code === 'permission-denied' || /permission/i.test(String(err.message || '')));
    bkSetPub({ busy: false, error: perm ? 'Firebase said no. Your Firestore rules need updating for books: open Settings, copy the rules shown under sync, paste them into Firebase → Firestore → Rules and publish.' : ((err && err.message) || 'Couldn’t publish. Try again.') });
  });
}
function unpublishBook(){
  var cfg = bookCfg();
  if(!cfg.publishedId || !syncIsActive()) return;
  if(!confirm('Stop sharing? The link will stop working for everyone.')) return;
  var base = E.sync.db.collection('books').doc(cfg.publishedId), n = cfg.publishedN || 0, dels = [];
  bkSetPub({ busy: true, msg: 'Removing…' });
  for(var k = 0; k < n; k++) dels.push(base.collection('img').doc(String(k)).delete().catch(function(){}));
  Promise.all(dels).then(function(){ return base.delete(); }).then(function(){
    cfg.publishedId = null; cfg.publishedAt = 0; cfg.publishedN = 0; saveState(); bkSetPub({ busy: false, msg: 'This book is no longer shared.' });
  }).catch(function(){ bkSetPub({ busy: false, error: 'Couldn’t remove it just now. Try again.' }); });
}

function attachBookHandlers(){
  var cfg = bookCfg();
  var s = document.getElementById('bk-search');
  if(s) s.oninput = function(){ ui.bookSearch = s.value; render(); };
  function setSel(ids){ cfg.sel = ids; saveState(); }
  document.querySelectorAll('[data-bk-switch]').forEach(function(b){ b.onclick = function(){ E.state.bookId = b.getAttribute('data-bk-switch'); ui.bookBuilt = null; ui.bookPreview = null; saveState(); }; });
  var bkNewBtn = document.getElementById('bk-new');
  if(bkNewBtn) bkNewBtn.onclick = function(){ bkNewBook(null); ui.bookBuilt = null; saveState(); };
  var bkDupBtn = document.getElementById('bk-dup');
  if(bkDupBtn) bkDupBtn.onclick = function(){ bkNewBook(cfg); ui.bookBuilt = null; saveState(); };
  var bkDelBtn = document.getElementById('bk-del');
  if(bkDelBtn) bkDelBtn.onclick = function(){
    if(!window.confirm('Delete \u201c' + (cfg.title || 'this book') + '\u201d? Your recipes are not affected.' + (cfg.publishedId ? ' (Its online copy stays up until you stop sharing it, so stop sharing first if you want it removed.)' : ''))) return;
    bkDeleteBook(cfg.id); ui.bookBuilt = null; saveState();
  };
  var bkSaveFile = document.getElementById('bk-filesave');
  if(bkSaveFile) bkSaveFile.onclick = function(){ downloadJson({ recipeBoxBook: 1, book: JSON.parse(JSON.stringify(cfg)) }, slugify(cfg.title || 'recipe-book') + '-book.json'); };
  var bkOpenFile = document.getElementById('bk-fileopen');
  if(bkOpenFile) bkOpenFile.onchange = function(){
    var file = bkOpenFile.files && bkOpenFile.files[0]; if(!file) return;
    var rd = new FileReader();
    rd.onload = function(){
      var j = null; try{ j = JSON.parse(String(rd.result).replace(/^\uFEFF/, '')); }catch(e){}
      if(!j || !j.recipeBoxBook || !j.book || typeof j.book !== 'object'){ alert('That doesn\u2019t look like a Recipe Box book file.'); return; }
      var nb = bkNormCfg(j.book); nb.id = bkNewId(); nb.publishedId = null; nb.publishedAt = 0; nb.publishedN = 0; nb.updatedAt = Date.now();
      var have = {}; E.state.recipes.forEach(function(r){ have[r.id] = true; });
      var missing = nb.sel.filter(function(id){ return !have[id]; }).length;
      nb.sel = nb.sel.filter(function(id){ return have[id]; });
      E.state.books.push(nb); E.state.bookId = nb.id; ui.bookBuilt = null; saveState();
      if(missing) alert(missing + ' recipe' + (missing === 1 ? ' from that book isn\u2019t' : 's from that book aren\u2019t') + ' in your collection on this device, so ' + (missing === 1 ? 'it was' : 'they were') + ' left out. Sync or import those recipes, then pick them again.');
    };
    rd.readAsText(file); bkOpenFile.value = '';
  };
  document.querySelectorAll('[data-bk-sec]').forEach(function(h){ h.onclick = function(){
    var k = h.getAttribute('data-bk-sec'), o = ui.bkOpen = ui.bkOpen || {}, cur = (k in o) ? o[k] : (k === '1');
    o[k] = !cur; var par = h.parentNode; par.className = par.className.replace(/ open/g, '') + (o[k] ? ' open' : '');
  }; });
  document.querySelectorAll('[data-bk-order]').forEach(function(b){ b.onclick = function(){ cfg.order = b.getAttribute('data-bk-order'); saveState(); }; });
  document.querySelectorAll('[data-bk-sections]').forEach(function(b){ b.onclick = function(){ cfg.sections = b.getAttribute('data-bk-sections'); saveState(); }; });
  document.querySelectorAll('[data-bk-fpos]').forEach(function(sl){ sl.onchange = function(){ var f = cfg.front[parseInt(sl.getAttribute('data-bk-fpos'), 10)]; if(f){ f.pos = sl.value; saveState(); } }; });
  var all = document.getElementById('bk-select-all');
  if(all) all.onclick = function(){
    var q = String(ui.bookSearch || '').toLowerCase(), add = [];
    E.state.recipes.slice().sort(function(a, b){ return String(a.title).toLowerCase() < String(b.title).toLowerCase() ? -1 : 1; }).forEach(function(r){
      if((!q || String(r.title).toLowerCase().indexOf(q) > -1) && cfg.sel.indexOf(r.id) === -1) add.push(r.id);
    });
    setSel(cfg.sel.concat(add));
  };
  var pcol = document.getElementById('bk-pick-col');
  if(pcol) pcol.onchange = function(){
    var cid = pcol.value; if(!cid) return;
    var add = E.state.recipes.filter(function(r){ return inCollection(r, cid) && cfg.sel.indexOf(r.id) === -1; }).map(function(r){ return r.id; });
    setSel(cfg.sel.concat(add));
  };
  var cps = document.getElementById('bk-copy-specs');
  if(cps) cps.onclick = function(){ copyPlainText(bkPrintInfo(cfg, bkGetBuilt(cfg)).text, 'Print specs copied.'); };
  var saveCol = document.getElementById('bk-save-collection');
  if(saveCol) saveCol.onclick = function(){
    var c = createCollection(cfg.title || 'My Recipe Book');
    if(!c) return;
    bookSelectedRecipes(cfg).forEach(function(r){ setInCollection(r, c.id, true); });
    saveState();
    alert('Saved as the collection \u201c' + c.name + '\u201d. Find it on the Recipes tab.');
  };
  var selRep = document.getElementById('bk-select-rep');
  if(selRep) selRep.onclick = function(){
    var add = E.state.recipes.filter(function(r){ return shelfOf(r) === 'repertoire' && cfg.sel.indexOf(r.id) === -1; }).sort(function(a, b){ return String(a.title).toLowerCase() < String(b.title).toLowerCase() ? -1 : 1; }).map(function(r){ return r.id; });
    setSel(cfg.sel.concat(add));
  };
  var none = document.getElementById('bk-select-none'); if(none) none.onclick = function(){ setSel([]); };
  document.querySelectorAll('[data-bk-pick]').forEach(function(cb){
    cb.onchange = function(){
      var id = cb.getAttribute('data-bk-pick'), i = cfg.sel.indexOf(id);
      if(cb.checked && i === -1) setSel(cfg.sel.concat([id])); else if(!cb.checked && i > -1) setSel(cfg.sel.filter(function(x){ return x !== id; }));
    };
  });
  function move(id, d){
    var i = cfg.sel.indexOf(id), j = i + d;
    if(i < 0 || j < 0 || j >= cfg.sel.length) return;
    var a = cfg.sel.slice(); var t = a[i]; a[i] = a[j]; a[j] = t; setSel(a);
  }
  document.querySelectorAll('[data-bk-up]').forEach(function(b){ b.onclick = function(){ move(b.getAttribute('data-bk-up'), -1); }; });
  document.querySelectorAll('[data-bk-down]').forEach(function(b){ b.onclick = function(){ move(b.getAttribute('data-bk-down'), 1); }; });
  document.querySelectorAll('[data-bk-remove]').forEach(function(b){ b.onclick = function(){ var id = b.getAttribute('data-bk-remove'); setSel(cfg.sel.filter(function(x){ return x !== id; })); }; });
  document.querySelectorAll('[data-bk-note]').forEach(function(t){ t.onchange = function(){ cfg.notes[t.getAttribute('data-bk-note')] = t.value; saveState(); }; });
  document.querySelectorAll('[data-bk-field]').forEach(function(t){ t.onchange = function(){ cfg[t.getAttribute('data-bk-field')] = t.value; saveState(); }; });
  document.querySelectorAll('[data-bk-theme]').forEach(function(b){ b.onclick = function(){ var id = b.getAttribute('data-bk-theme'); cfg.theme = id; cfg.accent = BOOK_THEMES[id].accent; cfg.cover.art = BOOK_THEMES[id].art; saveState(); }; });
  document.querySelectorAll('[data-bk-pstyle]').forEach(function(b){ b.onclick = function(){ cfg.photoStyle = b.getAttribute('data-bk-pstyle'); saveState(); }; });
  document.querySelectorAll('[data-bk-ckind]').forEach(function(b){ b.onclick = function(){ cfg.cover.kind = b.getAttribute('data-bk-ckind'); saveState(); }; });
  document.querySelectorAll('[data-bk-art]').forEach(function(b){ b.onclick = function(){ cfg.cover.art = b.getAttribute('data-bk-art'); saveState(); }; });
  document.querySelectorAll('[data-bk-clayout]').forEach(function(b){ b.onclick = function(){ cfg.cover.layout = b.getAttribute('data-bk-clayout'); saveState(); }; });
  document.querySelectorAll('[data-bk-binding]').forEach(function(b){ b.onclick = function(){ cfg.binding = b.getAttribute('data-bk-binding'); saveState(); }; });
  var cpr = document.getElementById('bk-cover-photo-remove'); if(cpr) cpr.onclick = function(){ cfg.cover.photo = ''; saveState(); };
  document.querySelectorAll('[data-bk-fadd]').forEach(function(b){ b.onclick = function(){ var k = b.getAttribute('data-bk-fadd'); cfg.front.push({ id: 'f' + Date.now().toString(36), kind: k, title: '', text: '', img: '', pos: (k === 'conversion' ? 'end' : 'front') }); saveState(); }; });
  document.querySelectorAll('[data-bk-fremove]').forEach(function(b){ b.onclick = function(){ cfg.front.splice(parseInt(b.getAttribute('data-bk-fremove'), 10), 1); saveState(); }; });
  function fmove(i, d){ var j = i + d; if(j < 0 || j >= cfg.front.length) return; var t = cfg.front[i]; cfg.front[i] = cfg.front[j]; cfg.front[j] = t; saveState(); }
  document.querySelectorAll('[data-bk-fup]').forEach(function(b){ b.onclick = function(){ fmove(parseInt(b.getAttribute('data-bk-fup'), 10), -1); }; });
  document.querySelectorAll('[data-bk-fdown]').forEach(function(b){ b.onclick = function(){ fmove(parseInt(b.getAttribute('data-bk-fdown'), 10), 1); }; });
  document.querySelectorAll('[data-bk-ftitle]').forEach(function(t){ t.onchange = function(){ var f = cfg.front[parseInt(t.getAttribute('data-bk-ftitle'), 10)]; if(f){ f.title = t.value; saveState(); } }; });
  document.querySelectorAll('[data-bk-ftext]').forEach(function(t){ t.onchange = function(){ var f = cfg.front[parseInt(t.getAttribute('data-bk-ftext'), 10)]; if(f){ f.text = t.value; saveState(); } }; });
  document.querySelectorAll('[data-bk-fimgremove]').forEach(function(b){ b.onclick = function(){ var f = cfg.front[parseInt(b.getAttribute('data-bk-fimgremove'), 10)]; if(f){ f.img = ''; saveState(); } }; });
  document.querySelectorAll('[data-bk-opcap]').forEach(function(t){ t.onchange = function(){ var o = cfg.openers[t.getAttribute('data-bk-opcap')]; if(o){ o.caption = t.value; saveState(); } }; });
  document.querySelectorAll('[data-bk-opremove]').forEach(function(b){ b.onclick = function(){ delete cfg.openers[b.getAttribute('data-bk-opremove')]; saveState(); }; });
  document.querySelectorAll('[data-bk-upload]').forEach(function(inp){
    inp.onchange = function(){
      var file = inp.files && inp.files[0]; if(!file) return;
      var key = inp.getAttribute('data-bk-upload');
      resizeImage(file, 1500, 0.8).then(function(url){
        if(key === 'cover') cfg.cover.photo = url;
        else if(key.indexOf('front:') === 0){ var f = cfg.front[parseInt(key.slice(6), 10)]; if(f) f.img = url; }
        else if(key.indexOf('opener:') === 0){ var id = key.slice(7); cfg.openers[id] = { img: url, caption: (cfg.openers[id] && cfg.openers[id].caption) || '' }; }
        saveState();
        if(ui.saveError) alert('This device has run out of room to keep that picture. Try a smaller picture, or remove another one first.');
      }).catch(function(){ alert('Couldn\u2019t read that picture. Try a JPEG or PNG.'); });
    };
  });
  document.querySelectorAll('[data-bk-accent]').forEach(function(b){ b.onclick = function(){ cfg.accent = b.getAttribute('data-bk-accent'); saveState(); }; });
  document.querySelectorAll('[data-bk-size]').forEach(function(b){ b.onclick = function(){ cfg.size = b.getAttribute('data-bk-size'); saveState(); }; });
  document.querySelectorAll('[data-bk-toggle]').forEach(function(c){ c.onchange = function(){ cfg[c.getAttribute('data-bk-toggle')] = c.checked; saveState(); }; });
  var cs = document.getElementById('bk-cover-select'); if(cs) cs.onchange = function(){ cfg.coverId = cs.value; saveState(); };
  bkFitFrames();
  var pv = document.getElementById('bk-preview-btn');
  if(pv) pv.onclick = function(){ ui.bookPreview = { idx: 0 }; render(); };
  var pb = document.getElementById('bk-print-btn');
  if(pb) pb.onclick = function(){
    var b = bkGetBuilt(cfg), bl = cfg.bleedPdf ? BLEED_MM : 0, S = BOOK_SIZES[cfg.size];
    if(bl) bkPrint(cfg, bkInteriorBleedHtml(cfg, b.built, bl), { w: S.w + bl, h: S.h + 2 * bl });
    else bkPrint(cfg, b.pages.slice(1, b.pages.length - 1).join(''));
  };
  var pp = document.getElementById('bk-print-prodigi-btn');
  if(pp) pp.onclick = function(){
    /* Prodigi wants a single PDF: front cover first, the inside pages, back cover last, no bleed or spine added by us */
    var b = bkGetBuilt(cfg);
    bkPrint(cfg, b.pages.join(''));
  };
  var pc = document.getElementById('bk-print-cover-btn');
  if(pc) pc.onclick = function(){
    var b = bkGetBuilt(cfg);
    if(cfg.bleedPdf){ var D = bkWrapDims(cfg, b.built.interior.length, true); bkPrint(cfg, bkWrapHtml(cfg, b.built, true), { w: D.w, h: D.h }); }
    else bkPrint(cfg, b.pages[0] + b.pages[b.pages.length - 1]);
  };
  var pu = document.getElementById('bk-publish-btn'); if(pu) pu.onclick = publishBook;
  var un = document.getElementById('bk-unpublish-btn'); if(un) un.onclick = unpublishBook;
  var cp = document.getElementById('bk-copy-link');
  if(cp) cp.onclick = function(){ copyPlainText(shareBase() + '#book=' + cfg.publishedId, 'Link copied.'); };
  var wa = document.getElementById('bk-wa-link');
  if(wa) wa.onclick = function(){ sharePlainText('whatsapp', 'Have a look at our recipe book “' + cfg.title + '”: ' + shareBase() + '#book=' + cfg.publishedId, cfg.title, ''); };
}
function attachBookPreviewHandlers(){
  var p = ui.bookPreview;
  var cl = document.getElementById('bk-preview-close'); if(cl) cl.onclick = function(){ ui.bookPreview = null; render(); };
  bkAttachNav(function(){ return p; }, function(){ render(); });
  bkFitFrames();
}

return {
  attachBookHandlers: attachBookHandlers,
  attachBookPreviewHandlers: attachBookPreviewHandlers,
  attachBookViewerHandlers: attachBookViewerHandlers,
  bkNormCfg: bkNormCfg,
  bkPrintCleanup: bkPrintCleanup,
  bkTouch: bkTouch,
  bookCfg: bookCfg,
  checkBookRoute: checkBookRoute,
  renderBookPreviewOverlay: renderBookPreviewOverlay,
  renderBookTab: renderBookTab,
  renderBookViewerPage: renderBookViewerPage
};
};
