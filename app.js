(function(){
"use strict";

var DIET_TAGS = ["Vegetarian","Vegan","Gluten-free","Dairy-free","Nut-free","Low-carb"];
var CATEGORY_TAGS = ["Breakfast","Main","Side","Dessert","Baking","Drink","Sauce/Base"];
var PANTRY_STAPLES = ["Salt","Black pepper","Olive oil","Flour","Sugar","Butter","Garlic","Onion","Rice","Pasta","Eggs","Milk"];
var ALL_TAGS = CATEGORY_TAGS.concat(DIET_TAGS);

function uid(){ return Math.random().toString(36).slice(2,10) + Date.now().toString(36).slice(-4); }
function esc(str){
  if(str === undefined || str === null) return "";
  return String(str).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}

var state = {
  recipes: [],
  pantry: PANTRY_STAPLES.map(function(name){ return {id:uid(), name:name}; }),
  shopping: [],
  settings: { units: "metric", layout: "detailed", showQuantities: false, detailLevel: "detailed",
    apiConfig: { enabled: false, provider: "anthropic", apiKey: "", model: "" },
    firebaseConfig: null },
  syncMeta: { uid: null, hashes: {}, deleted: {}, metaHash: null, metaUpdatedAt: 0, metaSynced: false }
};

var ui = {
  loaded: false,
  pendingShare: null, shareLinks: {},
  tidy: null, detailNote: "", detailLoadingLevel: "", coverPick: null, shareMenu: false, shortLinks: {}, shortLinkIssue: false, pendingShareId: null,
  tab: "recipes",
  openRecipeId: null,
  showAdd: false,
  search: "",
  activeFilters: [],
  saveError: false,
  detailLayoutOverride: null,
  detailQuantitiesOverride: null,
  detailLevelOverride: null,
  summarizeLoadingId: null,
  confirmDeleteId: null,
  editingRecipeId: null,
  apiDraft: null,
  syncDraft: null,
  draft: freshDraft()
};

function freshDraft(){
  return {
    mode: "manual",
    pasteText: "",
    title: "", cover: null, time: "", servings: "",
    ingredients: [{name:"",amount:"",unit:""}],
    steps: [""],
    tags: [],
    url: "",
    source: "",
    photoPreviews: [],
    photoFiles: [],
    loading: false,
    coverLoading: false,
    coverIsWebLink: false,
    useLocalExtraction: getActiveProvider().mode === "none",
    error: ""
  };
}

function openEditModal(r){
  ui.confirmDeleteId = null;
  ui.draft = {
    mode: "manual",
    pasteText: "",
    title: r.title || "",
    time: r.time || "", servings: r.servings || "",
    cover: r.cover || null,
    coverIsWebLink: !!r.coverIsWebLink,
    ingredients: (r.ingredients||[]).map(function(i){ return {name:i.name||"", amount:i.amount||"", unit:i.unit||""}; }),
    steps: (r.steps||[]).slice(),
    tags: (r.tags||[]).slice(),
    url: r.originalUrl || "",
    source: r.source || "",
    photoPreviews: [],
    photoFiles: [],
    loading: false,
    coverLoading: false,
    useLocalExtraction: getActiveProvider().mode === "none",
    error: ""
  };
  if(ui.draft.ingredients.length === 0) ui.draft.ingredients = [{name:"",amount:"",unit:""}];
  if(ui.draft.steps.length === 0) ui.draft.steps = [""];
  ui.editingRecipeId = r.id;
  ui.showAdd = true;
  render();
}

var root = document.getElementById('root');

function resizeImage(file, maxW, quality){
  maxW = maxW || 900; quality = quality || 0.75;
  return new Promise(function(resolve, reject){
    var reader = new FileReader();
    reader.onload = function(e){
      var img = new Image();
      img.onload = function(){
        var w = img.width, h = img.height;
        if(w > maxW){ h = Math.round(h * (maxW/w)); w = maxW; }
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img,0,0,w,h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/* ---------- local, no-AI extraction helpers ---------- */

var tesseractLoadPromise = null;
function loadTesseract(){
  if(window.Tesseract) return Promise.resolve();
  if(tesseractLoadPromise) return tesseractLoadPromise;
  tesseractLoadPromise = new Promise(function(resolve, reject){
    var s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.0.4/tesseract.min.js';
    s.onload = function(){ resolve(); };
    s.onerror = function(){ tesseractLoadPromise = null; reject(new Error("Couldn't load the text-recognition library \u2014 check your connection.")); };
    document.head.appendChild(s);
  });
  return tesseractLoadPromise;
}

/* the link-fetching helpers live in rb-fetch.js (kept as a separate small file) */
function fetchRawHtml(url){
  return window.rbFetchRawHtml ? window.rbFetchRawHtml(url) : Promise.reject(new Error("RAW_FETCH_FAILED"));
}

function fetchReadableText(url){
  return window.rbFetchReadableText ? window.rbFetchReadableText(url) : Promise.reject(new Error("READER_UNAVAILABLE"));
}

function stripHtmlTags(html){
  var text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  text = text.replace(/<[^>]+>/g, '\n');
  text = text.replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>');
  return text.replace(/\n\s*\n+/g, '\n').trim();
}

var NOISE_LINE_RE = new RegExp(
  '^(?:' +
  '(?:print(?: recipe)?|save(?: recipe)?|share(?: this| on)?|pin(?: it)?|tweet|email this|log in|sign in|search|menu|skip to (?:content|recipe)|about (?:us|me)|contact(?: us)?|facebook|instagram|pinterest|twitter|youtube|tiktok)\\s*[:!\u00bb\u203a>]*$' +
  '|(?:advertisement|subscribe|sign up|newsletter|follow us|jump to (?:recipe|video)|rate this recipe|related (?:posts?|recipes?)|you (?:might|may) also like|leave a (?:comment|reply))\\b' +
  '|\\d+\\s*comments?$' +
  '|home\\s*[>\u00bb]' +
  '|\u00a9' +
  '|\\d+(?:\\.\\d+)?\\s*(?:stars?|votes?|ratings?)\\b' +
  '|(?:prep time|cook time|total time|servings?|yield|calories|nutrition)\\b' +
  '|(?:preparation|prep|cooking|cook|serves|makes|total)\\s*:?\\s*\\d' +
  ')|all rights reserved|privacy policy|^terms of (?:service|use)|^cookies?\\s*(?:policy|settings|notice|consent)', 'i');

var FRAC = '\u00bc\u00bd\u00be\u2150-\u215e';
var UNIT_WORDS = "cups?|tbsps?|tablespoons?|tbs|tbl|tblsp|tsps?|teaspoons?|tspn|dessertspoons?|dsp|g|grams?|gr|kg|kilograms?|ml|millilitres?|milliliters?|cl|dl|l|litres?|liters?|fl\\.?\\s?oz|oz|ounces?|lbs?|pounds?|pints?|quarts?|gallons?|cm|mm|inch(?:es)?|cloves?|slices?|pinch(?:es)?|cans?|tins?|packets?|pkts?|packs?|sachets?|pots?|jars?|bottles?|bags?|tubs?|cartons?|punnets?|sprigs?|bunch(?:es)?|handfuls?|dash(?:es)?|knobs?|sticks?|stalks?|rashers?|fillets?|squeezes?|splash(?:es)?|drizzles?|glugs?|heads?|pieces?|cubes?|leaves|leaf|sheets?|blocks?|bars?|wedges?|florets?|bulbs?|ears?";
var UNIT_MODS = "(?:(?:level|heaped|heaping|rounded|scant|generous|small|large|medium|big|good|thick|thin)\\s+)?";
var AMT_NUM = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?\\s*[' + FRAC + ']?|[' + FRAC + '])';
var AMT_RE = new RegExp('^(' + AMT_NUM + '(?:\\s*(?:-|–|—|to)\\s*' + AMT_NUM + ')?)(?![\\d])\\s*', 'i');
var UNIT_RE = new RegExp('^(' + UNIT_MODS + '(?:' + UNIT_WORDS + '))(?![A-Za-z])\\.?\\s*(?:of\\s+)?', 'i');
var MEASURE = '\\d[\\d.,\\/\\s' + FRAC + ']*\\s*(?:-\\s*\\d[\\d.,\\s]*)?\\s*[-\\s]*(?:kg|g|ml|cl|dl|l|oz|ounces?|lbs?|pounds?|cups?|fl\\.?\\s?oz|pints?|tbsp|tsp|grams?|litres?|liters?|millilitres?)\\b\\.?';
var ALT_MEASURE_RE = new RegExp('^(?:\\/|\\(|or\\s)\\s*(' + MEASURE + ')\\s*\\)?\\s*', 'i');
var SIZE_PAREN_RE = new RegExp('^\\(\\s*(' + MEASURE + ')\\s*\\)\\s*', 'i');
var TIMES_RE = new RegExp('^[x×]\\s*(' + MEASURE + ')\\s*', 'i');
var CONTAINER_RE = /^(?:cans?|tins?|jars?|packets?|pkts?|packs?|bottles?|bags?|tubs?|cartons?|pots?|sachets?)$/i;
var LOOSE_UNIT_RE = /^(?:pinch(?:es)?|handfuls?|bunch(?:es)?|dash(?:es)?|splash(?:es)?|knobs?|sprigs?|drizzles?|glugs?|squeezes?)$/i;

function decodeEntities(s){
  s = String(s == null ? '' : s);
  if(s.indexOf('&') === -1) return s.replace(/ /g, ' ');
  var named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', frac12: '½', frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔', frac18: '⅛',
    deg: '°', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…', times: '×', eacute: 'é',
    egrave: 'è', agrave: 'à', ccedil: 'ç', ntilde: 'ñ', ouml: 'ö', uuml: 'ü', auml: 'ä', acirc: 'â', ecirc: 'ê', icirc: 'î', ocirc: 'ô', uacute: 'ú', iacute: 'í', oacute: 'ó', aacute: 'á', reg: '®', copy: '©' };
  for(var pass = 0; pass < 2; pass++){
    s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, function(m, e){
      if(e.charAt(0) === '#'){
        var code = e.charAt(1).toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        if(!code) return m;
        if(code > 0xffff){ code -= 0x10000; return String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff)); }
        return String.fromCharCode(code);
      }
      var k = e.toLowerCase();
      return named.hasOwnProperty(k) ? named[k] : m;
    });
  }
  return s.replace(/ /g, ' ');
}

function parseIngredientLine(line){
  line = decodeEntities(line).replace(/<[^>]+>/g, ' ').replace(/^[\s\-*•□☐▪◦–—·●○✓✔■]+/, '').replace(/\s+/g, ' ').trim();
  line = line.replace(/(\d)\s*-\s*(\d+\/\d+)/, '$1 $2');
  var amount = '', unit = '', work = line, m, sizeNote = '';
  /* spoken amounts: "a pinch of", "a few sprigs", "some" */
  if((m = work.match(/^(a\s+few|a\s+couple\s+of|a\s+couple|couple\s+of|several|a\s+little|a\s+bit\s+of)\s+(?=\S)/i))){
    amount = m[1].replace(/\s+of$/i, '').toLowerCase(); work = work.slice(m[0].length);
  } else if((m = work.match(/^(?:some|a\s+little\s+bit\s+of)\s+(?=\S)/i))){
    work = work.slice(m[0].length);
  } else if((m = work.match(/^(?:an?|one)\s+(?=\S)/i))){
    var rest1 = work.slice(m[0].length);
    if(UNIT_RE.test(rest1) || /^(?:small|large|medium|big)\s+(?:pinch|handful|bunch|knob|splash|dash)/i.test(rest1)){ amount = '1'; work = rest1; }
  } else if((m = work.match(AMT_RE))){
    amount = m[1].replace(/\s+/g, ' ').replace(/(\d)\s+([¼-¾⅐-⅞])/, '$1 $2').trim(); work = work.slice(m[0].length);
  }
  /* "1 (14-ounce) can" and "2 x 400g tins" */
  if((m = work.match(SIZE_PAREN_RE)) || (m = work.match(TIMES_RE))){ sizeNote = m[1].replace(/\s+/g, ' ').replace(/\.$/, '').trim(); work = work.slice(m[0].length); }
  if((m = work.match(UNIT_RE))){
    unit = m[1].replace(/\s+/g, ' ').trim(); work = work.slice(m[0].length);
    var baseUnit = unit.replace(/^(?:level|heaped|heaping|rounded|scant|generous|small|large|medium|big|good|thick|thin)\s+/i, '');
    if(!amount && LOOSE_UNIT_RE.test(baseUnit)) amount = '1';
    /* alternative measures ("400g/14oz", "1 cup (240ml)") are redundant; a can's size is worth keeping */
    var guard = 0;
    while(guard++ < 2 && (m = work.match(ALT_MEASURE_RE) || work.match(SIZE_PAREN_RE))){
      if(CONTAINER_RE.test(baseUnit) && !sizeNote) sizeNote = m[1].replace(/\s+/g, ' ').replace(/\.$/, '').trim();
      work = work.slice(m[0].length);
    }
    if((m = work.match(/^of\s+/i))) work = work.slice(m[0].length);
  } else if(amount && (m = work.match(new RegExp('^(?:\\/|\\()\\s*' + MEASURE + '\\s*\\)?\\s*', 'i')))){
    work = work.slice(m[0].length);
  }
  work = work.replace(/^\s*[,;:]\s*/, '').trim();
  if(amount && !unit && /^(?:an?)\s+/i.test(work) && /^[¼-¾⅐-⅞]|^\d+\/\d+$/.test(amount)) work = work.replace(/^(?:an?)\s+/i, '');
  var tm = work.match(/\s*,?\s*\(?\b(to taste|as needed|if needed|as required|to season)\b\)?\.?\s*$/i);
  if(tm && !amount && !unit){ amount = tm[1].toLowerCase(); work = work.slice(0, work.length - tm[0].length).trim(); }
  if(sizeNote){
    var ci = work.indexOf(',');
    work = ci > -1 ? work.slice(0, ci) + ' (' + sizeNote + ')' + work.slice(ci) : work + ' (' + sizeNote + ')';
  }
  work = work.replace(/\s+([,.;])/g, '$1').replace(/[,;:\s]+$/, '').replace(/\s+/g, ' ').trim();
  if(!work){
    if(!amount && !unit) return { name: line, amount: '', unit: '' };
    work = unit || amount; amount = unit ? amount : ''; unit = '';
  }
  return { name: work, amount: amount, unit: unit };
}

var ING_HEAD_RE = /^(?:the\s+)?(?:ingredients?|what you(?:'|\u2019)?ll need|you(?:'|\u2019)?ll need|you will need)\s*(?:\([^)]*\))?\s*[:\-\u2013]*\s*$/i;
var STEP_HEAD_RE = /^(?:method|instructions?|directions?|steps?|preparation|how to make(?: it)?|to make)\s*(?:\([^)]*\))?\s*[:\-\u2013]*\s*$/i;
var NUMBERED_STEP_RE = /^(?:step\s*)?\d+\s*[.):\-]\s+\S/i;

function looksLikeIngredient(l){
  if(NUMBERED_STEP_RE.test(l) && !/^\d+\s*[.)]\s+\d/.test(l) && /[a-z]{3,}\s+[a-z]{3,}\s+[a-z]{3,}\s+[a-z]{3,}/i.test(l)) return false;
  if(/^[\-*\u2022\u25a1\u2610]/.test(l)) return true;
  if(/^(?:\d|[' + FRAC + '])/.test(l)) return true;
  return l.length <= 50 && !/[.!?]$/.test(l);
}


var TRAIL_RE = /^(?:what to serve|serving suggestions?|my (?:little )?tips?\b|tips?\s*:|notes?\s*:|enjoy\b|i think\b|hope you\b|happy cooking)/i;
var TAG_WORDS_RE = /\s+(?:(?:Easy|Quick|Simple|Vegetarian|Vegan|One\s?pan|One\s?pot|Healthy|Gluten-free|Dairy-free)\s*)+$/;

/* Text pasted from a chat or a web page often arrives as one long line. Put the line breaks back. */
function explodeBlob(text){
  text = text.replace(/\r\n?/g, '\n').replace(/[☀-➿️]|[\uD83C-\uDBFF][\uDC00-\uDFFF]/g, '');
  return text.split('\n').map(function(line){
    if(line.length < 200 && (line.match(/\s\*\s+/g) || []).length < 3) return line;
    return line
      .replace(/\s\*\s+/g, '\n* ')
      .replace(/\s(PREPARATION|PREP|COOKING|COOK|SERVES|MAKES|YIELD|TOTAL TIME)(?=\s)/g, '\n$1')
      .replace(/\s(Serves|Makes|Yield|Servings?)\s+(?=\d)/g, '\n$1 ')
      .replace(/\s(Ingredients|INGREDIENTS|Method|METHOD|Instructions|INSTRUCTIONS|Directions|DIRECTIONS)\s*:?\s+(?=\*|\d+[.)]|[A-Z0-9])/g, '\n$1\n')
      .replace(/\s(What to serve with it|Serving suggestions?|My little tip|My tip|Tips?:|Notes?:)/g, '\n$1')
      .replace(/\s(\d{1,2})[.)]\s+(?=[A-Z])/g, '\n$1. ')
      .replace(/\s(Enjoy!)/g, '\n$1');
  }).join('\n');
}

function metaText(v){
  if(v == null) return "";
  if(Array.isArray(v)) v = v[0];
  if(v && typeof v === 'object') v = v.text || v.name || "";
  var t = String(v).replace(/\s+/g, ' ').trim();
  return t.length > 40 ? t.slice(0, 40).trim() : t;
}
function isoToTime(v){
  var t = metaText(v);
  var m = t.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/i);
  if(m && (m[1] || m[2] || m[3])){
    var mins = (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0), h = Math.floor(mins / 60), mm = mins % 60;
    return (h ? h + ' hr' + (mm ? ' ' : '') : '') + (mm ? mm + ' min' : '');
  }
  if(/^\d+$/.test(t)) return t + ' min';
  return t;
}
function yieldText(v){ return metaText(v).replace(/^serves\s+/i, ''); }
function servingsLabel(sv){ sv = metaText(sv); if(!sv) return ''; return /^\d+(\s*[-\u2013]\s*\d+)?$/.test(sv) ? 'Serves ' + sv : sv; }
function applyMeta(d, p){
  if(!p) return;
  var t = isoToTime(p.time || p.totalTime || ""), sv = yieldText(p.servings || p.recipeYield || "");
  if(t) d.time = t;
  if(sv) d.servings = sv;
}
function metaChips(r){
  var parts = [];
  var t = metaText(r.time), sv = servingsLabel(r.servings);
  if(t) parts.push('<span class="meta-chip">\u23f1 ' + esc(t) + '</span>');
  if(sv) parts.push('<span class="meta-chip">\ud83c\udf7d ' + esc(sv) + '</span>');
  return parts.join('');
}

/* photo clean-up before reading: resize, grey, stretch contrast, even out shadows with an adaptive threshold */
function preprocessForOcr(file){
  return new Promise(function(resolve){
    var url = null, img = new Image();
    img.onload = function(){
      try{
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, long = Math.max(w, h), scale = long > 2200 ? 2200 / long : (long < 1200 ? Math.min(2, 1400 / long) : 1);
        var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
        var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch); ctx.drawImage(img, 0, 0, cw, ch);
        var id = ctx.getImageData(0, 0, cw, ch), d = id.data, n = cw * ch, g = new Uint8ClampedArray(n), i, lo = 255, hi = 0, hist = new Array(256);
        for(i = 0; i < 256; i++) hist[i] = 0;
        for(i = 0; i < n; i++){ var v = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]); g[i] = v; hist[v]++; }
        var acc = 0, cut = n * 0.01; for(i = 0; i < 256; i++){ acc += hist[i]; if(acc > cut){ lo = i; break; } }
        acc = 0; for(i = 255; i >= 0; i--){ acc += hist[i]; if(acc > cut){ hi = i; break; } }
        if(hi - lo < 20){ lo = 0; hi = 255; }
        for(i = 0; i < n; i++){ var sv = (g[i] - lo) * 255 / (hi - lo); g[i] = sv < 0 ? 0 : sv > 255 ? 255 : sv; }
        /* Bradley adaptive threshold using an integral image */
        var integral = new Float64Array((cw + 1) * (ch + 1)), x, y, rowSum;
        for(y = 0; y < ch; y++){ rowSum = 0; for(x = 0; x < cw; x++){ rowSum += g[y * cw + x]; integral[(y + 1) * (cw + 1) + x + 1] = integral[y * (cw + 1) + x + 1] + rowSum; } }
        var r = Math.max(8, Math.round(Math.min(cw, ch) / 16)), out = d;
        for(y = 0; y < ch; y++){
          var y1 = Math.max(0, y - r), y2 = Math.min(ch - 1, y + r);
          for(x = 0; x < cw; x++){
            var x1 = Math.max(0, x - r), x2 = Math.min(cw - 1, x + r), cnt = (x2 - x1 + 1) * (y2 - y1 + 1);
            var sum = integral[(y2 + 1) * (cw + 1) + x2 + 1] - integral[y1 * (cw + 1) + x2 + 1] - integral[(y2 + 1) * (cw + 1) + x1] + integral[y1 * (cw + 1) + x1];
            var val = g[y * cw + x] * cnt < sum * 0.86 ? 0 : 255, o = (y * cw + x) * 4;
            out[o] = out[o + 1] = out[o + 2] = val; out[o + 3] = 255;
          }
        }
        ctx.putImageData(id, 0, 0);
        if(url && window.URL && URL.revokeObjectURL) URL.revokeObjectURL(url);
        resolve(cv);
      }catch(e){ resolve(file); }
    };
    img.onerror = function(){ resolve(file); };
    try{ url = (window.URL || window.webkitURL).createObjectURL(file); img.src = url; }catch(e){ resolve(file); }
  });
}
function ocrScore(res){
  var t = (res && res.data && res.data.text) || '', conf = (res && res.data && res.data.confidence) || 0;
  return conf * Math.min(1, t.replace(/\s/g, '').length / 300) + Math.min(20, t.replace(/\s/g, '').length / 50);
}
function ocrOnePhoto(f){
  return preprocessForOcr(f).then(function(prepared){
    return Tesseract.recognize(prepared, 'eng').then(function(r1){
      if(prepared === f || (r1.data && r1.data.confidence >= 70 && (r1.data.text || '').length > 80)) return r1;
      return Tesseract.recognize(f, 'eng').then(function(r2){ return ocrScore(r2) > ocrScore(r1) ? r2 : r1; }).catch(function(){ return r1; });
    });
  }).then(function(res){
    /* drop lines the reader itself was unsure about */
    var lines = res && res.data && res.data.lines;
    if(lines && lines.length > 3){
      var kept = lines.filter(function(l){ return !(l.confidence < 35 && (l.text || '').replace(/\s/g, '').length < 12); }).map(function(l){ return l.text.replace(/\n$/, ''); });
      if(kept.length >= lines.length / 2) return cleanOcrText(kept.join('\n'));
    }
    return cleanOcrText((res && res.data && res.data.text) || '');
  });
}

/* ---------- tidying text read from a photo ---------- */
function cleanOcrText(text){
  var out = [];
  String(text || '').replace(/\r/g, '').split('\n').forEach(function(l){
    l = l.replace(/^\s+|\s+$/g, '');
    if(!l){ out.push(''); return; }
    /* bullets are often misread as letters or symbols */
    l = l.replace(/^[e«»©®°¢¤·•●○*~=+>]\s+(?=[\d¼-¾⅐-⅞|]|[A-Z])/, '');
    l = l.replace(/^o\s+(?=[\dA-Z])/, '');
    l = l.replace(/^[|Il!]\s+(?=(?:tbsp|tsp|cups?|cloves?|onions?|eggs?|large|small|medium|pinch|handful|slices?|sprigs?)\b)/i, '1 ');
    l = l.replace(/^[|!]\s*(?=\d)/, '');
    /* digits that look like letters, and the other way round */
    l = l.split(/(\s+)/).map(function(tok){ return (/^[\dOo]+$/.test(tok) && /\d/.test(tok)) ? tok.replace(/[Oo]/g, '0') : tok; }).join('');
    l = l.replace(/^(\d{1,2}0)9\s+(?=[A-Za-z])/, '$1 g ');
    l = l.replace(/^(\d{2,3})\s+9\s+(?=[a-z])/, '$1 g ');
    l = l.replace(/(\d)\s*m[1Il]\b/g, '$1 ml');
    l = l.replace(/\b[lI]\/(\d)\b/g, '1/$1').replace(/\b[VvYy]([24])\b/g, '1/$1');
    l = l.replace(/(\d)\s*\/\s*(\d)/g, function(m, a, b){ return a + '/' + b; });
    l = l.replace(/(\d{2,3})\s*[*º˚]\s*([CcFf])\b/g, '$1°$2');
    l = l.replace(/^(\d{1,2})[,;:]\s+(?=[A-Za-z])/, '$1. ').replace(/^[lI][.)]\s+(?=[A-Z])/, '1. ');
    var alnum = (l.match(/[A-Za-zÀ-ÿ0-9]/g) || []).length, nonSpace = l.replace(/\s/g, '').length;
    if(nonSpace && alnum / nonSpace < 0.5) return;                  /* rule lines, smudges */
    if(nonSpace <= 2 && !/\d/.test(l)) return;
    out.push(l);
  });
  return out.join('\n');
}

/* ---------- title, time and servings helpers ---------- */
var SMALL_WORDS = { and: 1, of: 1, with: 1, the: 1, a: 1, an: 1, in: 1, on: 1, to: 1, for: 1, or: 1, n: 1 };
function titleCaseIfShouting(t){
  if(!t || /[a-z]/.test(t)) return t;
  return t.toLowerCase().replace(/(^|[\s(\-\/])([a-zà-ÿ])/g, function(m, pre, ch, off){
    return pre + ch.toUpperCase();
  }).replace(/\b(And|Of|With|The|A|An|In|On|To|For|Or)\b/g, function(w, x, off){ return off === 0 ? w : w.toLowerCase(); }).replace(/(['’])S\b/g, '$1s');
}
function cleanTitle(t){
  t = decodeEntities(String(t || '')).replace(/[☀-➿️]|[\ud83c-\udbff][\udc00-\udfff]/g, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(?:recipe|title)\s*[:\-]\s*/i, '');
  var parts = t.split(/\s+[|–—•:]{1,2}\s+|\s+-\s+(?=[A-Z])/);
  if(parts.length > 1 && parts[0].length >= 4) t = parts[0];
  t = t.replace(/^(?:how to (?:make|cook|bake|prepare)|recipe for|the best ever|the ultimate|the best)\s+(?:an?\s+|the\s+)?/i, function(m){ return /^how to|^recipe for/i.test(m) ? '' : m; });
  t = t.replace(/\s+(?:recipe|recipes)$/i, '').replace(/^["'“‘]+|["'”’]+$/g, '').trim();
  t = titleCaseIfShouting(t);
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function durationToMinutes(s){
  s = String(s || '');
  var mins = 0, any = false, m;
  var h = s.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/i);
  if(h){ mins += Math.round(parseFloat(h[1]) * 60); any = true; }
  var mm = s.match(/(\d+)\s*(?:minutes?|mins?|m)\b/i);
  if(mm){ mins += parseInt(mm[1], 10); any = true; }
  var d = s.match(/(\d+)\s*days?\b/i);
  if(d){ mins += parseInt(d[1], 10) * 1440; any = true; }
  return any ? mins : null;
}
function minutesToText(mins){
  if(!(mins > 0)) return '';
  var h = Math.floor(mins / 60), r = mins % 60;
  return (h ? h + ' hr' + (r ? ' ' : '') : '') + (r ? r + ' min' : '');
}
function extractMetaFromText(text){
  text = String(text || '');
  var out = { time: '', servings: '' };
  var sv = text.match(/\b(?:serves|servings?|makes|yields?|portions?|feeds)\s*[:\-]?\s*(\d{1,3}(?:\s*(?:-|–|to)\s*\d{1,3})?)\b/i) || text.match(/\b(\d{1,3})\s+(?:servings?|portions?)\b/i);
  if(sv) out.servings = sv[1].replace(/\s+/g, ' ');
  var DUR = '((?:\\d+(?:\\.\\d+)?\\s*(?:days?|hours?|hrs?|h|minutes?|mins?|m)\\b[\\s,]*(?:and\\s*)?){1,3})';
  function find(labelRe){ var m = text.match(new RegExp('\\b(?:' + labelRe + ')(?:\\s*time)?\\s*[:\\-]?\\s*' + DUR, 'i')); return m ? durationToMinutes(m[1]) : null; }
  var total = find('total|ready in|ready|hands[- ]on'), prep = find('prep(?:aration)?'), cook = find('cook(?:ing)?|bake|baking|roast(?:ing)?|simmer(?:ing)?');
  var mins = total !== null ? total : ((prep || 0) + (cook || 0) || null);
  if(mins) out.time = minutesToText(mins);
  return out;
}

/* ---------- line preparation ---------- */
var NOISE2_RE = /^(?:https?:\/\/|www\.|#\w+(?:\s+#\w+)*$|\(?\d{1,2}:\d{2}(?::\d{2})?\)?\s*[-–:]?\s*\S|(?:music|follow me|follow us|subscribe|business (?:enquiries|inquiries)|collab|instagram|tiktok|tik tok|facebook|twitter|patreon|affiliate|disclaimer|as an amazon|this post contains|posted on|published|last updated|updated|by\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?$|jump to|print recipe|rate this|watch the video|video\b)\b)/i;
var SECTION_END_RE = /^(?:notes?|tips?|nutrition(?:al)?(?: facts| information| info| per serving)?|storage|storing|make ahead|variations?|substitutions?|faqs?|comments?|reviews?|related(?: recipes?| posts?)?|more recipes?|you (?:may|might) also like|leave a (?:comment|reply)|did you make this)\s*:?\s*$|^(?:calories|per serving)\s*:/i;
var BULLET_RE = /^[\s\-*•□☐▪◦–—·●○✓✔■]+/;

/* lines that were broken by a narrow page or a PDF are put back together; blank lines are hard breaks */
function joinWrappedLines(lines, kind){
  var out = [], maxLen = 0, i, numberedCount = 0;
  lines.forEach(function(l){ if(l.length > maxLen) maxLen = l.length; if(/^(?:step\s*)?\d{1,2}\s*[.):]\s+\S/i.test(l)) numberedCount++; });
  for(i = 0; i < lines.length; i++){
    var cur = lines[i];
    if(cur === ''){ out.push(''); continue; }
    var prev = out.length ? out[out.length - 1] : '';
    var startsNew = /^(?:[\-*•□☐▪◦●○]|(?:step\s*)?\d+\s*[.):\-,]\s+\S|\d+\s*$|[\d¼-¾⅐-⅞])/i.test(cur) || /^[A-Z][A-Z\s&]{3,}$/.test(cur);
    var hyphenBreak = /[a-z]-$/.test(prev) && /^[a-z]/.test(cur);
    var join = false;
    if(prev){
      if(hyphenBreak) join = true;
      else if(kind === 'method'){
        join = !startsNew && !/[.!?:;)]$/.test(prev) && (/^[a-z(]/.test(cur) || /[,]$/.test(prev) || prev.length > maxLen * 0.8);
        if(!join && !startsNew && /^[a-z]/.test(cur) && !/[.!?]$/.test(prev)) join = true;
        if(!join && !startsNew && numberedCount >= 2 && /^(?:step\s*)?\d+\s*[.):\-,]\s+\S/i.test(prev)) join = true;
      } else if(kind === 'ingredients'){
        join = !startsNew && /^[a-z]/.test(cur) && !/\d/.test(cur) && lines.length >= 3 &&
          (/,$/.test(prev) || /\b(?:at|in|to|for|of|and|or|with|room|finely|roughly|freshly)$/i.test(prev) || (cur.split(/\s+/).length <= 3 && lines.length >= 4 && prev.length >= maxLen * 0.85));
      }
    }
    if(join){
      out[out.length - 1] = hyphenBreak ? prev.slice(0, -1) + cur : prev + ' ' + cur;
    } else out.push(cur);
  }
  return out;
}
var ABBREV_RE = /(?:\b(?:tsp|tbsp|oz|lb|approx|etc|min|mins|e\.g|i\.e|no|vs|temp|inc|max)|\d)\.$/i;
function splitSentencesSmart(text){
  var parts = String(text).split(/([.!?]+)(\s+)(?=[A-Z0-9])/), out = [], buf = '';
  for(var i = 0; i < parts.length; i += 3){
    buf += parts[i] + (parts[i + 1] || '');
    if(ABBREV_RE.test(buf.trim()) && i + 3 < parts.length){ buf += (parts[i + 2] || ' '); continue; }
    if(buf.trim()) out.push(buf.trim());
    buf = '';
  }
  if(buf.trim()) out.push(buf.trim());
  return out;
}
function cleanStepText(l){
  l = l.replace(BULLET_RE, '').replace(/^(?:step\s*)?\d+\s*[.):\-,]\s*/i, '').replace(/^\(\d+\)\s*/, '').replace(/\s+/g, ' ').trim();
  return l.charAt(0).toUpperCase() + l.slice(1);
}
function cleanStepLine(l){ return cleanStepText(l); }

function heuristicParseRecipeText(text){
  var raw = String(text || '');
  var lines = explodeBlob(decodeEntities(raw)).split('\n').map(function(l){ l = l.replace(/\t/g, ' ').trim(); return /^#\w+(?:\s+#\w+)*$/.test(l) ? '' : (window.rbCleanMarkdown ? window.rbCleanMarkdown(l) : l); });
  /* markdown from the reader service starts with Title:/URL Source: lines */
  var readerTitle = '';
  lines = lines.filter(function(l){
    var tm = l.match(/^Title:\s*(.+)$/);
    if(tm){ readerTitle = tm[1]; return false; }
    return !/^(?:URL Source|Published Time|Markdown Content|Warning|Description)\s*:/i.test(l);
  });
  lines = lines.filter(function(l){ return l === '' || (l.length > 1 && !NOISE_LINE_RE.test(l) && !NOISE2_RE.test(l) && !/^step\s*\d+\s*[:.]?$/i.test(l)); });
  var firstReal = 0; while(firstReal < lines.length && lines[firstReal] === '') firstReal++;
  lines = lines.slice(firstReal);
  var core = lines.filter(function(l){ return l !== ''; });
  if(core.length === 0) return { title: cleanTitle(readerTitle), ingredients: [], steps: [], tags: [], time: '', servings: '' };

  var ingIdx = -1, stepIdx = -1;
  lines.forEach(function(l, i){
    if(l === '') return;
    if(ingIdx === -1 && ING_HEAD_RE.test(l)) ingIdx = i;
    if(stepIdx === -1 && STEP_HEAD_RE.test(l)) stepIdx = i;
  });
  var firstHead = (ingIdx === -1) ? stepIdx : (stepIdx === -1 ? ingIdx : Math.min(ingIdx, stepIdx));

  /* ---- title: the first sensible short line before the first heading ---- */
  var title = '', titleTags = [], bodyStart = 0;
  var META_LINE_RE = /^(?:(?:prep|preparation|cook|cooking|total|ready|serves|servings|makes|yield|feeds|difficulty|skill|cuisine|course|category)\b|\d+\s*(?:mins?|minutes?|hours?|hrs?)\b)/i;
  if(firstHead === -1 || firstHead > 0){
    var limitIdx = firstHead === -1 ? Math.min(lines.length, 8) : firstHead, pick = -1, pickText = '';
    for(var t = 0; t < limitIdx; t++){
      var cand = lines[t];
      if(!cand || META_LINE_RE.test(cand)) continue;
      if(cand.length > 80){ var tm = cand.match(/^[\s\S]*[.!?]\s+([^.!?]{3,}?)$/); if(tm) cand = tm[1]; }
      if(pick === -1){ pick = t; pickText = cand; }
      if(!/[.!?:]$/.test(cand) && cand.length <= 100 && cand.split(/\s+/).length <= 14){ pick = t; pickText = cand; break; }
    }
    if(pick > -1){
      var tagM = pickText.match(TAG_WORDS_RE);
      if(tagM){ titleTags = filterKnownTags(tagM[0].replace(/([a-z])(?=[A-Z])/g, '$1,').split(/[,\s]+/)); pickText = pickText.replace(TAG_WORDS_RE, ''); }
      title = cleanTitle(pickText);
      bodyStart = pick + 1;
    }
  }
  if(!title && readerTitle) title = cleanTitle(readerTitle);

  function nonBlank(arr){ return arr.filter(function(l){ return l !== ''; }); }
  var ingLines = [], stepLines = [];
  if(ingIdx > -1 && stepIdx > -1){
    if(stepIdx > ingIdx){ ingLines = lines.slice(ingIdx + 1, stepIdx); stepLines = lines.slice(stepIdx + 1); }
    else { stepLines = lines.slice(stepIdx + 1, ingIdx); ingLines = lines.slice(ingIdx + 1); }
  } else if(ingIdx > -1){
    var rest = lines.slice(ingIdx + 1), k = 0, seenBlank = false;
    while(k < rest.length && (rest[k] === '' || looksLikeIngredient(rest[k]))){ if(rest[k] === '') seenBlank = true; k++; }
    ingLines = rest.slice(0, k); stepLines = rest.slice(k);
  } else if(stepIdx > -1){
    ingLines = lines.slice(bodyStart, stepIdx).filter(function(l){ return l === '' || looksLikeIngredient(l); });
    stepLines = lines.slice(stepIdx + 1);
  } else {
    var body = lines.slice(bodyStart), firstNum = -1;
    body.forEach(function(l, i){ if(firstNum === -1 && l && NUMBERED_STEP_RE.test(l) && /[a-z]{3,}/i.test(l) && !/^\d+\s*[.)]?\s*(?:g|kg|ml|l|oz|lbs?|cups?|tbsp|tsp)\b/i.test(l)) firstNum = i; });
    if(firstNum > -1){
      ingLines = body.slice(0, firstNum).filter(function(l){ return l === '' || looksLikeIngredient(l); });
      stepLines = body.slice(firstNum);
    } else {
      var quantLead = /^(?:[\d¼-¾⅐-⅞]|[\-*•□☐]|(?:an?|some|pinch|handful|small|large)\s)/i;
      var inSteps = false;
      body.forEach(function(l){
        if(l === ''){ (inSteps ? stepLines : ingLines).push(''); return; }
        if(!inSteps && quantLead.test(l) && l.length < 90) ingLines.push(l);
        else if(l.length > 3){ inSteps = true; stepLines.push(l); }
      });
    }
  }
  for(var q = 0; q < stepLines.length; q++){
    if(stepLines[q] && (TRAIL_RE.test(stepLines[q]) || SECTION_END_RE.test(stepLines[q]))){ stepLines = stepLines.slice(0, q); break; }
  }
  for(var q2 = 0; q2 < ingLines.length; q2++){
    if(ingLines[q2] && SECTION_END_RE.test(ingLines[q2])){ ingLines = ingLines.slice(0, q2); break; }
  }

  /* ---- ingredients ---- */
  ingLines = joinWrappedLines(ingLines, 'ingredients');
  var ingredients = nonBlank(ingLines)
    .filter(function(l){ return !/^for the\b.*:?$/i.test(l) && !/^(?:to (?:serve|garnish|finish|decorate)|for (?:serving|garnish|the .{2,30}))\s*:\s*$/i.test(l) && !/:$/.test(l) && !ING_HEAD_RE.test(l) && !STEP_HEAD_RE.test(l); })
    .filter(function(l){ return !(l.length > 110 && /[.!?]$/.test(l)); })
    .map(parseIngredientLine)
    .filter(function(i){ return i.name && i.name.length < 120 && /[A-Za-zÀ-ÿ]/.test(i.name + i.unit); });

  /* ---- method ---- */
  stepLines = joinWrappedLines(stepLines, 'method');
  /* a bare "1" on its own line numbers the line after it */
  var merged = [];
  for(var s0 = 0; s0 < stepLines.length; s0++){
    if(/^(?:step\s*)?\d{1,2}\s*[.):]?$/i.test(stepLines[s0]) && stepLines[s0 + 1]){ merged.push(stepLines[s0 + 1]); s0++; }
    else merged.push(stepLines[s0]);
  }
  var steps = [];
  nonBlank(merged).forEach(function(l){
    /* several numbered steps squeezed into one line */
    var pieces = l.split(/\s+(?=\d{1,2}[.)]\s+[A-Z])/), seq = pieces.length >= 2 && /^\d{1,2}[.)]\s/.test(pieces[0]);
    for(var pi = 1; seq && pi < pieces.length; pi++){
      var pn = parseInt(pieces[pi], 10), pp = parseInt(pieces[pi - 1], 10);
      if(!(pn === pp + 1)) seq = false;
    }
    if(seq) pieces.forEach(function(p){ steps.push(p); }); else steps.push(l);
  });
  steps = steps.map(cleanStepText).filter(function(l){ return l.length > 3 && l.length < 900 && !ING_HEAD_RE.test(l) && !STEP_HEAD_RE.test(l) && !/^(?:for the|to serve)\b.{0,40}:$/i.test(l); });
  /* one big paragraph becomes one step per sentence */
  if(steps.length <= 2){
    var longest = steps.reduce(function(a, b){ return b.length > a ? b.length : a; }, 0);
    if(longest > 220){
      var out = [];
      steps.forEach(function(st){
        var sents = splitSentencesSmart(st);
        if(sents.length < 3){ out.push(st); return; }
        sents.forEach(function(se){
          if(out.length && se.length < 28 && !/[0-9]/.test(se.slice(0, 3))) out[out.length - 1] += ' ' + se; else out.push(se);
        });
      });
      steps = out;
    }
  }
  /* steps written as "Brown the halloumi Cut it into slices..." -> "Brown the halloumi: Cut it into slices..." */
  var SPLIT_RE = /^([A-Z][^.!?:]{2,40}?)\s+([A-Z][a-z][\s\S]*[.!?])$/;
  var splittable = steps.filter(function(l){ var m = l.match(SPLIT_RE); return m && m[1].split(/\s+/).length <= 6; }).length;
  if(steps.length >= 2 && splittable / steps.length >= 0.75){
    steps = steps.map(function(l){ var m = l.match(SPLIT_RE); return (m && m[1].split(/\s+/).length <= 6) ? m[1] + ': ' + m[2] : l; });
  }
  steps = steps.filter(function(l, i){ return i === 0 || l !== steps[i - 1]; });
  var hm = extractMetaFromText(raw);
  return { title: title, ingredients: ingredients, steps: steps, tags: titleTags, time: hm.time, servings: hm.servings };
}

function extractYouTubeDescription(html){
  var m = html.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
  if(!m) return null;
  try{ return JSON.parse('"' + m[1] + '"'); }catch(e){ return null; }
}

/* parse schema.org Recipe JSON-LD embedded in a page, with microdata and recipe-plugin fallbacks */
function plainText(v){
  if(v == null) return '';
  if(Array.isArray(v)) return v.map(plainText).filter(Boolean).join(' ');
  if(typeof v === 'object') return plainText(v.text || v.name || '');
  return decodeEntities(String(v).replace(/<br\s*\/?>/gi, ' ').replace(/<\/(?:p|li|div)>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function hasType(node, name){
  var t = node && node['@type'];
  if(!t) return false;
  var list = Array.isArray(t) ? t : [t];
  for(var i = 0; i < list.length; i++){ if(String(list[i]).replace(/^.*[\/#:]/, '').toLowerCase() === name.toLowerCase()) return true; }
  return false;
}
function findRecipeInJsonLd(node, depth){
  depth = depth || 0;
  if(!node || depth > 6) return null;
  if(Array.isArray(node)){
    for(var i = 0; i < node.length; i++){ var f = findRecipeInJsonLd(node[i], depth + 1); if(f) return f; }
    return null;
  }
  if(typeof node !== 'object') return null;
  if(hasType(node, 'Recipe')) return node;
  var keys = ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item', 'hasPart'];
  for(var k = 0; k < keys.length; k++){ if(node[keys[k]]){ var g = findRecipeInJsonLd(node[keys[k]], depth + 1); if(g) return g; } }
  return null;
}
function jsonLdImageToUrl(img){
  if(!img) return null;
  if(typeof img === 'string') return img;
  if(Array.isArray(img)){ for(var i = 0; i < img.length; i++){ var u = jsonLdImageToUrl(img[i]); if(u) return u; } return null; }
  if(typeof img === 'object') return img.url || img.contentUrl || null;
  return null;
}
function jsonLdInstructionsToSteps(instr){
  if(!instr) return [];
  if(typeof instr === 'string'){
    var txt = instr.replace(/<\/(?:li|p|div)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ');
    return decodeEntities(txt).split(/\r?\n+/).map(function(s){ return s.replace(/^\s*(?:step\s*)?\d+\s*[.):]\s+/i, '').replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  }
  if(Array.isArray(instr)){
    var out = [];
    instr.forEach(function(item){
      if(typeof item === 'string') out = out.concat(jsonLdInstructionsToSteps(item));
      else if(item && (hasType(item, 'HowToSection') || item.itemListElement) && item.itemListElement) out = out.concat(jsonLdInstructionsToSteps(item.itemListElement));
      else if(item && Array.isArray(item)) out = out.concat(jsonLdInstructionsToSteps(item));
      else if(item && (item.text || item.name)){ var t = plainText(item.text || item.name); if(t) out.push(t); }
    });
    return out.filter(Boolean);
  }
  if(typeof instr === 'object') return jsonLdInstructionsToSteps([instr]);
  return [];
}
function isoMinutes(v){
  var t = metaText(v), m = t.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/i);
  if(m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
  return 0;
}
function recipeTimeText(r){
  var total = isoMinutes(r.totalTime), sum = isoMinutes(r.prepTime) + isoMinutes(r.cookTime);
  if(total) return minutesToText(total);
  if(sum) return minutesToText(sum);
  return isoToTime(r.totalTime || r.cookTime || r.prepTime || '');
}
function yieldFromJson(v){
  if(Array.isArray(v)){
    var nums = v.filter(function(x){ return /\d/.test(String(x)); });
    v = nums.length ? nums[0] : v[0];
  }
  var t = plainText(v);
  return /^\d+$/.test(t) ? t : t.replace(/^serves\s+/i, '');
}
function sanitiseJsonLd(raw){
  return raw.replace(/^\s*(?:<!--|\/\*<!\[CDATA\[\*\/|<!\[CDATA\[)/, '').replace(/(?:-->|\/\*\]\]>\*\/|\]\]>)\s*$/, '').replace(/[\u0000-\u001f]+/g, function(m){ return ' '; });
}
function recipeFromJson(recipe){
  var ingRaw = recipe.recipeIngredient || recipe.ingredients || [];
  if(typeof ingRaw === 'string') ingRaw = ingRaw.split(/\n|;\s*/);
  var ingredients = [];
  (Array.isArray(ingRaw) ? ingRaw : []).forEach(function(x){
    var t = plainText(x); if(!t) return;
    var o = parseIngredientLine(t); if(o.name) ingredients.push(o);
  });
  var steps = jsonLdInstructionsToSteps(recipe.recipeInstructions).map(function(s){ return plainText(s); }).filter(Boolean);
  var tagSrc = [].concat(recipe.recipeCategory || [], recipe.recipeCuisine || [], recipe.suitableForDiet || [], recipe.keywords || []);
  var tags = filterKnownTags(tagSrc.join(',').replace(/https?:\/\/schema\.org\//gi, '').replace(/Diet\b/g, ''));
  return { title: cleanTitle(plainText(recipe.name || recipe.headline || '')), ingredients: ingredients, steps: steps, image: jsonLdImageToUrl(recipe.image), time: recipeTimeText(recipe), servings: yieldFromJson(recipe.recipeYield), tags: tags };
}
function domRecipeFallback(html){
  if(typeof DOMParser === 'undefined') return null;
  var doc;
  try{ doc = new DOMParser().parseFromString(html, 'text/html'); }catch(e){ return null; }
  if(!doc) return null;
  function texts(sel){
    var out = [], nodes = doc.querySelectorAll(sel);
    for(var i = 0; i < nodes.length; i++){ var t = plainText(nodes[i].textContent); if(t) out.push(t); }
    return out;
  }
  var ingSel = '[itemprop="recipeIngredient"], [itemprop="ingredients"], .wprm-recipe-ingredient, .tasty-recipes-ingredients li, .mv-create-ingredients li, .recipe-ingredients li, .ingredients-item, .ingredient, .ingredients li, li.ingredient';
  var stepSel = '[itemprop="recipeInstructions"] li, [itemprop="recipeInstructions"] p, .wprm-recipe-instruction-text, .tasty-recipes-instructions li, .mv-create-instructions li, .recipe-method li, .recipe-directions li, .instructions li, .method li, .directions li, .instruction, .recipe-steps li';
  var ings = texts(ingSel), steps = texts(stepSel);
  if(!steps.length){ var whole = texts('[itemprop="recipeInstructions"]'); if(whole.length) steps = jsonLdInstructionsToSteps(whole.join('\n')); }
  var seen = {}; ings = ings.filter(function(x){ if(seen[x]) return false; seen[x] = 1; return true; });
  seen = {}; steps = steps.filter(function(x){ if(seen[x]) return false; seen[x] = 1; return true; });
  if(!ings.length && !steps.length) return null;
  var h1 = doc.querySelector('[itemprop="name"], h1'), meta = doc.querySelector('meta[property="og:title"]');
  var title = h1 ? plainText(h1.textContent) : (meta ? plainText(meta.getAttribute('content')) : '');
  var img = doc.querySelector('meta[property="og:image"], meta[name="twitter:image"]');
  var tEl = doc.querySelector('[itemprop="totalTime"], time[itemprop="cookTime"]'), yEl = doc.querySelector('[itemprop="recipeYield"]');
  return { title: cleanTitle(title), ingredients: ings.map(parseIngredientLine).filter(function(i){ return i.name; }), steps: steps, image: img ? img.getAttribute('content') : null,
    time: tEl ? isoToTime(tEl.getAttribute('datetime') || tEl.getAttribute('content') || plainText(tEl.textContent)) : '', servings: yEl ? yieldFromJson(yEl.getAttribute('content') || yEl.textContent) : '', tags: [] };
}
function extractRecipeFromHtml(html){
  html = String(html || '');
  var re = /<script[^>]+type=["']?application\/(?:ld\+json|json\+ld)["']?[^>]*>([\s\S]*?)<\/script>/gi, m, best = null;
  while((m = re.exec(html))){
    var data = null;
    try{ data = JSON.parse(sanitiseJsonLd(m[1])); }catch(e){
      try{ data = JSON.parse(sanitiseJsonLd(m[1]).replace(/,\s*([}\]])/g, '$1')); }catch(e2){ data = null; }
    }
    var found = data && findRecipeInJsonLd(data);
    if(found){
      var r = recipeFromJson(found);
      if(!best || r.ingredients.length + r.steps.length > best.ingredients.length + best.steps.length) best = r;
    }
  }
  var dom = null;
  if(!best || !best.ingredients.length || !best.steps.length) dom = domRecipeFallback(html);
  if(best && dom){
    if(!best.ingredients.length) best.ingredients = dom.ingredients;
    if(!best.steps.length) best.steps = dom.steps;
    if(!best.image) best.image = dom.image;
    if(!best.title) best.title = dom.title;
  } else if(!best) best = dom;
  if(!best) return null;
  if(!best.image){
    var im = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    if(im) best.image = decodeEntities(im[1]);
  }
  if(!best.title){ var tm = html.match(/<title[^>]*>([^<]*)<\/title>/i); if(tm) best.title = cleanTitle(plainText(tm[1])); }
  return best;
}

var TIME_RE = /\b\d+(?:\s*[\u2013-]\s*\d+)?\s*(?:minutes?|mins?|hours?|hrs?|seconds?|secs?)\b|\b\d{2,3}\s*\u00b0\s*[CF]?|\b\d{2,3}\s*(?:\u00b0\s*)?[CF]\b|\bgas mark\s*\d+\b|\b\d{2,3}\s*degrees\b/gi;
var FILLER_START_RE = /^(?:this (?:will|is|helps|gives|allows)|you(?:'|\u2019)?(?:ll| will| want| should)|it(?:'|\u2019)?s (?:important|worth)|don(?:'|\u2019)?t worry|feel free|if you like|if you prefer|trust me|remember[,:]?)\b/i;

function splitSentences(text){
  var m = String(text).match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) || [String(text)];
  return m.map(function(x){ return x.trim(); }).filter(Boolean);
}
function stepHasTimingOrTemp(sentence){ TIME_RE.lastIndex = 0; var r = TIME_RE.test(sentence); TIME_RE.lastIndex = 0; return r; }

/* no-AI quick version: keep the action and anything with a time or temperature, drop padding, then merge short neighbours */
/* ---------- a built-in "guided" version that works with no AI and no connection ----------
   It keeps every step as written and adds the kind of cue a patient cook would give: what to look for, roughly how long, and the usual slip. */
var GUIDE_CUES = [
  [/\bpre-?heat\b/i, /\b(?:15|20)\s*(?:minutes|mins?)\b|\bfully\b/i, "Give the oven a full 15–20 minutes to reach temperature — most ovens beep before they’re truly hot inside."],
  [/\b(sauté|saute|sweat|soften|fry)\b.*\b(onions?|shallots?|leeks?)\b|\b(onions?|shallots?|leeks?)\b.*\b(sauté|saute|sweat|soften|fry|cook)\b/i, /\buntil\b|\bminutes?\b|\bmins?\b/i, "Cook gently until soft and see-through (about 5–8 minutes) — you want sweet, not browned. Too hot a pan is the usual slip."],
  [/\bgarlic\b/i, /\bseconds?\b|\bfragrant\b|\bminute\b/i, "Garlic burns in seconds and turns bitter, so stir it for under a minute, just until it smells fragrant."],
  [/\b(sear|brown)\b/i, /\bgolden\b|\bdeep\b|\bcrust\b/i, "Don’t crowd the pan, and leave the food alone until it releases easily — you’re looking for a deep golden-brown crust."],
  [/\bstir[- ]?fry\b/i, /\bbatches\b|\bvery hot\b/i, "Get the pan properly hot first and cook in batches; a crowded pan steams instead of fries."],
  [/\b(simmer|simmering)\b/i, /\bgentle\b|\bbubbl/i, "Keep it at a gentle simmer — small bubbles lazily breaking the surface, not a rolling boil."],
  [/\bbring\b.*\bto (?:the )?boil\b|\bboil\b/i, /\bsalt/i, "Wait for big, steady bubbles before you add anything, and salt the water well if it’s for pasta, rice or veg."],
  [/\b(pasta|spaghetti|noodles|linguine|penne|tagliatelle)\b/i, /\bal dente\b|\bbite\b/i, "Taste a piece a minute or two before the packet time — it should still have a little bite. Keep a mugful of the cooking water before draining."],
  [/\brice\b/i, /\bfluff\b|\blid\b|\brinse/i, "Resist lifting the lid while it cooks, then rest it covered for a few minutes and fluff with a fork."],
  [/\b(cream|beat)\b.*\b(butter|sugar)\b/i, /\bpale\b|\bfluffy\b/i, "Beat for a good 3–5 minutes until noticeably paler and fluffy — it’s what makes the sponge light."],
  [/\b(whisk|beat)\b.*\begg whites?\b|\begg whites?\b.*\b(whisk|beat)\b/i, /\bpeaks?\b/i, "Make sure the bowl is spotless and dry; whisk until the peaks stand up when you lift the whisk."],
  [/\bfold\b/i, /\bgent/i, "Fold gently with a big spoon or spatula — cut down the middle, scoop under and turn — so you keep the air in."],
  [/\bknead\b/i, /\belastic\b|\bsmooth\b/i, "Knead until smooth and stretchy (about 8–10 minutes by hand). Press it with a finger — it should spring back slowly."],
  [/\b(prove|proof|rise)\b/i, /\bdoubl/i, "It’s ready when roughly doubled and a floured finger leaves a dent that fills back slowly. A cold kitchen just takes longer."],
  [/\b(rest|stand|leave to rest|set aside)\b/i, /\bdon’t\b|\bdon't\b/i, "Don’t skip the rest — it lets the juices settle or the texture set, and cutting early spoils it."],
  [/\breduce\b/i, /\bcoats?\b|\bspoon\b/i, "It’s ready when it coats the back of a spoon and a finger drawn through it leaves a clean line."],
  [/\bmelt\b.*\bchocolate\b|\bchocolate\b.*\bmelt\b/i, /\bwater\b|\bseize\b/i, "Keep the heat low and everything dry — a drop of water can make chocolate seize into a grainy lump."],
  [/\b(bake|roast)\b/i, /\bskewer\b|\bgolden\b|\bchecks?\b|\bcheck\b/i, "Start checking a few minutes before the time — ovens vary. Golden colour and a clean skewer (for bakes) are better guides than the clock."],
  [/\b(grill|barbecue|bbq|griddle)\b/i, /\bturn\b|\bflip\b/i, "Turn it once, when it lifts away easily; if it sticks, give it another minute."],
  [/\b(chop|dice|slice|cut)\b/i, /\bsize\b|\bevenly\b|\bsame\b/i, "Cut pieces roughly the same size so they cook at the same speed."],
  [/\bmarinat/i, /\bfridge\b|\brefrigerat/i, "Keep it covered in the fridge while it marinates, and let it come back toward room temperature before cooking."],
  [/\b(cool|cooling)\b/i, /\bcompletely\b|\bfully\b/i, "Let it cool properly before slicing or icing — warm bakes crumble and icing melts."],
  [/\b(season|taste)\b/i, /\bgradually\b|\blittle at a time\b|\btaste\b/i, "Add salt and pepper a little at a time and taste as you go — you can add more, but you can’t take it out."],
  [/\bgrease\b|\bline\b.*\b(tin|pan)\b/i, /\bparchment\b|\bbaking paper\b/i, "Don’t skip this — baking paper in the base means nothing sticks when you turn it out."],
  [/\b(deglaze|scrape)\b/i, /\bbrowned bits\b|\bflavour\b/i, "Scrape up the browned bits on the base of the pan — that’s where a lot of the flavour is."],
  [/\bcurry paste\b|\bspices?\b.*\b(fry|toast|cook)\b|\b(fry|toast|cook)\b.*\bspices?\b/i, /\bfragrant\b|\baroma\b/i, "Stir constantly for a minute or so until it smells fragrant — spices scorch quickly and go bitter."]
];
function localGuidedSteps(recipe){
  var used = 0;
  return (recipe.steps || []).map(function(step){
    var text = String(step || '').trim(), cues = [], i;
    for(i = 0; i < GUIDE_CUES.length && cues.length < 2; i++){
      var rule = GUIDE_CUES[i];
      if(rule[0].test(text) && !rule[1].test(text)){ if(cues.indexOf(rule[2]) === -1) cues.push(rule[2]); }
    }
    if(!cues.length) return text;
    used++;
    var end = /[.!?]$/.test(text) ? text : text + '.';
    return end + ' Tip: ' + cues.join(' ');
  });
}

function localQuickSteps(recipe){
  var steps = (recipe.steps || []).map(function(step){
    var sentences = splitSentences(step);
    if(sentences.length <= 1) return step;
    var keep = [sentences[0]];
    sentences.slice(1).forEach(function(sn){
      if(FILLER_START_RE.test(sn)) return;
      if(stepHasTimingOrTemp(sn)) keep.push(sn);
    });
    return keep.join(' ');
  });
  var out = [];
  steps.forEach(function(st){
    var prev = out[out.length - 1];
    if(prev && steps.length > 4 && (prev.length + st.length) <= 140 && out.length >= Math.ceil(steps.length / 2)) out[out.length - 1] = prev + ' ' + st;
    else out.push(st);
  });
  return out;
}

function hasCustomApiConfigured(){
  var cfg = state.settings.apiConfig;
  return !!(cfg && cfg.enabled && cfg.apiKey && cfg.apiKey.trim());
}
function getActiveProvider(){
  if(hasCloudStorage()) return { mode: "builtin" };
  if(hasCustomApiConfigured()){
    var cfg = state.settings.apiConfig;
    return { mode: "custom", provider: cfg.provider, apiKey: cfg.apiKey.trim(), model: (cfg.model||"").trim() };
  }
  return { mode: "none" };
}

var GEMINI_MODEL_OVERRIDE = "";
/* opts: {prompt: string, images: [{mediaType, base64}], useWebSearch: bool} */
/* ---------- AI calls: automatic retries, and a status that other parts of the screen can show ---------- */
var aiStatus = { running: 0, attempt: 0, max: 1, note: "", startedAt: 0 };
function isTransientAiError(err, active){
  var m = String((err && err.message) || "");
  if(m === "NO_API_ACCESS") return active.mode === "custom";
  if(/api key|invalid|unauthori[sz]ed|permission|forbidden|blocked|not found|no longer available|billing details? are|safety/i.test(m) && !/quota|rate/i.test(m)) return false;
  return /quota|rate.?limit|too many|busy|overload|capacity|unavailable|try again|temporar|timeout|timed out|high demand|\b(?:429|500|502|503|504)\b|no endpoints|provider returned|resource.?exhausted|internal error|network/i.test(m);
}
function updateAiStatusDom(){
  var txt = aiStatus.note || "";
  Array.prototype.forEach.call(document.querySelectorAll('.ai-attempt-note'), function(el){ el.textContent = txt; });
}
function runAI(opts){
  var active = getActiveProvider();
  var free = active.mode === "custom" && (active.provider === "gemini" || active.provider === "openrouter");
  var max = active.mode === "custom" ? (free ? 4 : 2) : 1, delays = [4, 8, 15], attempt = 0;
  aiStatus.running++; aiStatus.max = max; aiStatus.attempt = 1; aiStatus.note = ""; aiStatus.startedAt = aiStatus.startedAt || Date.now();
  function finish(){ aiStatus.running = Math.max(0, aiStatus.running - 1); if(!aiStatus.running){ aiStatus.note = ""; aiStatus.startedAt = 0; } updateAiStatusDom(); }
  function go(){
    attempt++; aiStatus.attempt = attempt;
    return runAIOnce(opts).catch(function(err){
      if(attempt >= max || !isTransientAiError(err, active)){
        if(attempt > 1 && isTransientAiError(err, active)){
          err = new Error("The AI service is busy \u2014 I tried " + attempt + " times. Free AI models run out of capacity at times, so wait a minute or two and try again. (" + String(err.message || "").slice(0, 160) + ")");
        }
        throw err;
      }
      var wait = delays[Math.min(attempt - 1, delays.length - 1)];
      return new Promise(function(resolve){
        var left = wait;
        (function tick(){
          aiStatus.note = "The AI is busy right now (free models often are) \u2014 trying again in " + left + "s \u00b7 attempt " + (attempt + 1) + " of " + max;
          updateAiStatusDom();
          if(left <= 0){ aiStatus.note = "Trying again \u00b7 attempt " + (attempt + 1) + " of " + max; updateAiStatusDom(); resolve(); return; }
          left--; setTimeout(tick, 1000);
        })();
      }).then(go);
    });
  }
  return go().then(function(v){ finish(); return v; }, function(e){ finish(); throw e; });
}
function runAIOnce(opts){
  var prompt = opts.prompt;
  var maxTokens = opts.maxTokens || 1500;
  var images = opts.images || [];
  var useWebSearch = !!opts.useWebSearch;
  var active = getActiveProvider();

  if(active.mode === "none"){
    return Promise.reject(new Error("NO_API_ACCESS"));
  }

  var isAnthropic = (active.mode === "builtin") || (active.mode === "custom" && active.provider === "anthropic");

  if(isAnthropic){
    var content = images.map(function(img){
      return { type: "image", source: { type: "base64", media_type: img.mediaType, data: img.base64 } };
    }).concat([{ type: "text", text: prompt }]);
    var messages = [{ role: "user", content: images.length ? content : prompt }];
    var body = { model: (active.mode === "custom" ? (active.model || "claude-sonnet-5") : "claude-sonnet-4-6"), max_tokens: maxTokens, messages: messages };
    if(useWebSearch) body.tools = [{ type: "web_search_20250305", name: "web_search" }];

    var headers = { "Content-Type": "application/json" };
    if(active.mode === "custom"){
      headers["x-api-key"] = active.apiKey;
      headers["anthropic-version"] = "2023-06-01";
      headers["anthropic-dangerous-direct-browser-access"] = "true";
    }
    return fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: headers, body: JSON.stringify(body) })
      .catch(function(err){ var e = new Error("NO_API_ACCESS"); e.cause = err; throw e; })
      .then(function(res){
        if(active.mode === "builtin" && (res.status === 401 || res.status === 403)) throw new Error("NO_API_ACCESS");
        if(!res.ok){
          return res.json().catch(function(){ return null; }).then(function(errData){
            var msg = errData && errData.error && errData.error.message ? errData.error.message : ("API error " + res.status);
            throw new Error(msg);
          });
        }
        return res.json();
      }).then(function(data){
        return data.content.filter(function(b){ return b.type === "text"; }).map(function(b){ return b.text; }).join("\n");
      });
  }

  if(active.provider === "gemini"){
    var gParts = images.map(function(img){ return { inline_data: { mime_type: img.mediaType, data: img.base64 } }; }).concat([{ text: prompt }]);
    var gBody = { contents: [{ role: "user", parts: gParts }], generationConfig: { maxOutputTokens: Math.max(maxTokens, 8192) } };
    if(useWebSearch) gBody.tools = [{ google_search: {} }];
    var gCall = function(modelName, retried){
      return fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(modelName) + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": active.apiKey },
        body: JSON.stringify(gBody)
      }).catch(function(err){ var e = new Error("NO_API_ACCESS"); e.cause = err; throw e; })
        .then(function(res){
          if(!res.ok){
            return res.json().catch(function(){ return null; }).then(function(errData){
              var msg = errData && errData.error && errData.error.message ? errData.error.message : ("API error " + res.status);
              /* Google sometimes retires a model and names its replacement in the error - follow it once */
              var sug = msg.match(/use models\/([A-Za-z0-9._\-]+)/);
              if(!retried && !sug && !active.model && modelName !== "gemini-3.8-flash" && /not found|not supported|no longer available|does not exist|permission|billing/i.test(msg)){
                return gCall("gemini-3.8-flash", true);   /* the newer free model isn't open to this key - fall back to the previous one */
              }
              if(!retried && sug && sug[1] !== modelName && /no longer available|not found|deprecated/i.test(msg)){
                if(active.mode === "custom" && state.settings.apiConfig && state.settings.apiConfig.provider === "gemini" && !state.settings.apiConfig.model) GEMINI_MODEL_OVERRIDE = sug[1];
                return gCall(sug[1], true);
              }
              throw new Error(msg);
            });
          }
          return res.json();
        });
    };
    return gCall(active.model || GEMINI_MODEL_OVERRIDE || "gemini-4-hydrogen", false).then(function(data){
        var cand = data.candidates && data.candidates[0], parts = (cand && cand.content && cand.content.parts) || [];
        var text = parts.filter(function(x){ return typeof x.text === "string"; }).map(function(x){ return x.text; }).join("\n");
        if(!text && data.promptFeedback && data.promptFeedback.blockReason) throw new Error("Gemini blocked that request (" + data.promptFeedback.blockReason + ")");
        return text;
      });
  }

  /* custom OpenAI */
  var oContent = images.map(function(img){
    return { type: "image_url", image_url: { url: "data:" + img.mediaType + ";base64," + img.base64 } };
  }).concat([{ type: "text", text: prompt }]);
  var oMessages = [{ role: "user", content: images.length ? oContent : prompt }];
  var isOR = active.provider === "openrouter";
  var oModel = isOR ? (active.model || "openrouter/free") : (useWebSearch ? "gpt-4o-search-preview" : (active.model || "gpt-4o"));
  var oBody = { model: oModel, max_tokens: maxTokens, messages: oMessages };
  if(useWebSearch && !isOR) oBody.web_search_options = {};
  var oHeaders = { "Content-Type": "application/json", "Authorization": "Bearer " + active.apiKey };
  if(isOR){ oHeaders["X-Title"] = "Recipe Box"; try{ if(/^https?:/.test(location.href)) oHeaders["HTTP-Referer"] = location.origin; }catch(e){} }
  return fetch(isOR ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: oHeaders,
    body: JSON.stringify(oBody)
  }).catch(function(err){ var e = new Error("NO_API_ACCESS"); e.cause = err; throw e; })
    .then(function(res){
      if(!res.ok){
        return res.json().catch(function(){ return null; }).then(function(errData){
          var msg = errData && errData.error && errData.error.message ? errData.error.message : ("API error " + res.status);
          throw new Error(msg);
        });
      }
      return res.json();
    }).then(function(data){
      if(data && data.error && !data.choices) throw new Error(data.error.message || "The model returned an error");
      var oc = (data.choices && data.choices[0] && data.choices[0].message) ? data.choices[0].message.content : "";
      if(Array.isArray(oc)) oc = oc.map(function(x){ return x && x.text ? x.text : ""; }).join("\n");
      return oc || "";
    });
}

var NO_API_MESSAGE = "AI-powered import needs API access. That happens automatically while this file is open inside Claude's chat interface \u2014 outside of it, add your own Claude, OpenAI, Gemini or OpenRouter API key in Settings to keep using this, or use \u201cType it in\u201d instead.";

function friendlyErrorMessage(err, fallback){
  if(!err) return fallback;
  if(err.message === "NO_API_ACCESS") return NO_API_MESSAGE;
  if(/exceeded your current quota|RESOURCE_EXHAUSTED|rate.?limit|too many requests/i.test(err.message || "")) return fallback + " (The AI service says this key is out of free quota or busy right now \u2014 wait a minute and try again, or try another model name in Settings.)";
  return fallback + " (" + err.message + ")";
}

function escapeRegex(str){
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* Inserts (amount unit) after the first mention of each ingredient name across the steps */
function setMethodLevel(r, level){
  ui.detailNote = "";
  if(level === "detailed"){ ui.detailLevelOverride = "detailed"; render(); return; }
  var key = level === "quick" ? "stepsQuick" : "stepsGuided";
  var ai = getActiveProvider().mode !== "none";
  var upgradeLocal = ai && ((level === "quick" && r.quickSource === "local") || (level === "guided" && r.guidedSource === "local"));   /* a built-in version gets upgraded once AI is available */
  if(r[key] && r[key].length && !upgradeLocal){ ui.detailLevelOverride = level; render(); return; }
  if(level === "guided" && !ai){
    r.stepsGuided = localGuidedSteps(r); r.guidedSource = "local";
    ui.detailLevelOverride = "guided";
    ui.detailNote = "Built-in guide (works offline): your steps as written, plus tips on what to look for and common slips. Connect an AI key in Settings for a fuller, recipe-specific rewrite.";
    saveState(); return;
  }
  if(!ai){
    r.stepsQuick = localQuickSteps(r); r.quickSource = "local";
    ui.detailLevelOverride = "quick";
    ui.detailNote = "Shortened without AI (kept the first action of each step and every timing, and joined small steps). Add an API key in Settings for a smarter rewrite.";
    saveState(); return;
  }
  ui.summarizeLoadingId = r.id; ui.detailLoadingLevel = level;
  render();
  var gen = level === "quick" ? generateQuickSteps(r) : generateGuidedSteps(r);
  gen.then(function(steps){
    r[key] = steps; if(level === "quick") r.quickSource = "ai"; else r.guidedSource = "ai";
    ui.summarizeLoadingId = null; ui.detailLevelOverride = level;
    saveState();
  }).catch(function(err){
    ui.summarizeLoadingId = null;
    if(level === "quick"){
      r.stepsQuick = localQuickSteps(r); r.quickSource = "local";
      ui.detailLevelOverride = "quick";
      ui.detailNote = "The AI wasn't reachable, so this is a simple shortening instead. Tap Regenerate to try the AI again.";
      saveState();
    } else {
      r.stepsGuided = localGuidedSteps(r); r.guidedSource = "local";
      ui.detailLevelOverride = "guided";
      ui.detailNote = "The AI wasn't reachable, so this is the built-in guide instead (your steps plus tips). Tap Regenerate to try the AI again.";
      saveState();
    }
  });
}

/* the ways a step might refer to an ingredient: "small red onion, sliced" -> small red onion / red onion / onion */
function ingredientCoreName(name){
  return String(name || "").replace(/\([^)]*\)/g, ' ').split(/[,;]/)[0].replace(/\s+/g, ' ').trim()
    .replace(/^(?:a|an|the|some|fresh|freshly|large|small|medium|big)\s+/i, '').trim();
}
/* ---------- unit conversion (metric <-> imperial) ---------- */
function unitSystem(r){ var lock = r && r.unitsLock; if(lock === 'metric' || lock === 'imperial' || lock === 'asis') return lock; var u = state && state.settings ? state.settings.units : ''; return (u === 'metric' || u === 'imperial') ? u : 'asis'; }
function unitKey(unit){
  var k = String(unit == null ? '' : unit).trim().toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
  if(k === 'cups') return 'cup';
  if(k === 'fl oz' || k === 'fl. oz' || k === 'floz' || k === 'fluid ounce' || k === 'fluid ounces' || k === 'fl oz.') return 'fl oz';
  if(k === 'ounce' || k === 'ounces') return 'oz';
  if(k === 'pound' || k === 'pounds' || k === 'lbs') return 'lb';
  if(k === 'gram' || k === 'grams' || k === 'gm' || k === 'gms') return 'g';
  if(k === 'kilogram' || k === 'kilograms' || k === 'kilo' || k === 'kilos') return 'kg';
  if(k === 'millilitre' || k === 'millilitres' || k === 'milliliter' || k === 'milliliters' || k === 'mls') return 'ml';
  if(k === 'litre' || k === 'litres' || k === 'liter' || k === 'liters') return 'l';
  if(k === 'inches' || k === 'inch' || k === 'in.') return 'inch';
  if(k === 'centimetre' || k === 'centimetres' || k === 'centimeter' || k === 'centimeters') return 'cm';
  return k;
}
function roundTo(n, step){ return Math.round(n / step) * step; }
function trimNum(n){ return String(Math.round(n * 100) / 100); }
/* amount + unit -> {amount, unit} in the other system, or null when there is nothing to convert */
function convertAmountUnit(amount, unit, system){
  if(system !== 'metric' && system !== 'imperial') return null;
  var rg = String(amount == null ? '' : amount).trim().match(new RegExp('^(' + TXT_NUM + ')\\s*[-\u2013]\\s*(' + TXT_NUM + ')$'));
  if(rg){
    var ra = convertAmountUnit(rg[1].replace(/\s+/g, ''), unit, system), rb = convertAmountUnit(rg[2].replace(/\s+/g, ''), unit, system);
    if(!ra || !rb) return null;
    if(ra.unit === rb.unit) return { amount: ra.amount === rb.amount ? ra.amount : ra.amount + '-' + rb.amount, unit: ra.unit };
    return { amount: ra.amount + ' ' + ra.unit + ' - ' + rb.amount + ' ' + rb.unit, unit: '' };
  }
  var k = unitKey(unit), n = parseAmountNum(amount);
  if(n === null || !(n > 0)) return null;
  var metricW = { g: 1, kg: 1000 }, metricV = { ml: 1, cl: 10, dl: 100, l: 1000 };
  var impW = { oz: 28.35, lb: 453.6 }, impV = { 'fl oz': 29.57, cup: 240 };
  var g, ml, v;
  if(system === 'metric' && k === 'inch'){ v = Math.round(n * 2.54); return { amount: String(v < 1 ? 1 : v), unit: 'cm' }; }
  if(system === 'imperial' && k === 'cm'){ v = n / 2.54; v = v < 2 ? roundTo(v, 0.5) : Math.round(v); return { amount: formatAmountNum(v < 0.5 ? 0.5 : v), unit: 'inch' }; }
  if(system === 'metric'){
    if(impW[k]){
      g = n * impW[k];
      if(g >= 1000) return { amount: trimNum(roundTo(g / 1000, 0.05)), unit: 'kg' };
      v = g < 30 ? roundTo(g, 1) : (g < 400 ? roundTo(g, 5) : roundTo(g, 25));
      return { amount: String(v < 1 ? 1 : v), unit: 'g' };
    }
    if(impV[k]){
      ml = n * impV[k];
      if(ml >= 1000) return { amount: trimNum(roundTo(ml / 1000, 0.05)), unit: 'l' };
      v = ml < 30 ? roundTo(ml, 1) : (ml < 200 ? roundTo(ml, 5) : roundTo(ml, 10));
      return { amount: String(v < 1 ? 1 : v), unit: 'ml' };
    }
    return null;
  }
  if(metricW[k]){
    var oz = n * metricW[k] / 28.35;
    if(oz >= 16){ var lb = roundTo(oz / 16, 0.25); return { amount: formatAmountNum(lb), unit: 'lb' }; }
    var step = oz < 2 ? 0.25 : (oz < 8 ? 0.5 : 1), o2 = roundTo(oz, step);
    return { amount: formatAmountNum(o2 < step ? step : o2), unit: 'oz' };
  }
  if(metricV[k]){
    ml = n * metricV[k];
    if(ml < 120){ var f = roundTo(ml / 29.57, 0.5); return { amount: formatAmountNum(f < 0.5 ? 0.5 : f), unit: 'fl oz' }; }
    return { amount: formatAmountNum(roundTo(ml / 240, 0.25)), unit: 'cup' + (roundTo(ml / 240, 0.25) > 1 ? 's' : '') };
  }
  return null;
}
function convertIngredient(ing, system){
  if(!ing || system === 'asis') return ing;
  var amount = ing.amount, unit = ing.unit, name = ing.name, changed = false, m;
  /* "400g" or "8 oz" typed all in the amount box */
  if(!String(unit == null ? '' : unit).trim() && (m = String(amount == null ? '' : amount).trim().match(new RegExp('^(' + TXT_NUM + ')\\s?(' + TXT_UNITS + ')$', 'i')))){ amount = m[1]; unit = m[2]; }
  var c = convertAmountUnit(amount, unit, system);
  if(c){ amount = c.amount; unit = c.unit; changed = true; }
  /* sizes written into the name, e.g. "butter beans (400g), drained" */
  var n2 = convertStepText(name, system);
  if(n2 !== name){ name = n2; changed = true; }
  return changed ? { name: name, amount: amount, unit: unit } : ing;
}
function displayIngredients(list, r){ var sys = unitSystem(r); return (list || []).map(function(i){ return convertIngredient(i, sys); }); }
var TXT_NUM = '(?:\\d+\\s*[\\u00bc\\u00bd\\u00be\\u2153\\u2154]|\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?|[\\u00bc\\u00bd\\u00be\\u2153\\u2154])';
var TXT_UNITS = '(?:kg|g|ml|cl|dl|l|cm|inch(?:es)?|ozs?|lbs?|fl\\.?\\s?oz|cups?|ounces?|pounds?|grams?|kilograms?|millilitres?|milliliters?|litres?|liters?)';
/* "200g flour", "1 1/2 cups milk" and "180\u00b0C" written inside method text (ranges like 200-250g are left alone) */
function convertStepText(text, system){
  var t = String(text == null ? '' : text);
  if(system !== 'metric' && system !== 'imperial') return t;
  var fmt = function(c){ return [c.amount, c.unit].filter(Boolean).join(' '); };
  /* 1 lb 2 oz */
  t = t.replace(new RegExp('(^|[^\\w.\\/\\-\\u2013])(' + TXT_NUM + ')\\s?(?:lbs?|pounds?)\\s+(?:and\\s+)?(' + TXT_NUM + ')\\s?(?:oz|ounces?)(?![\\w])', 'ig'), function(m, pre, a, b){
    var na = parseAmountNum(a.replace(/\s+/g, '')), nb = parseAmountNum(b.replace(/\s+/g, ''));
    var c = (na === null || nb === null) ? null : convertAmountUnit(String(Math.round((na * 16 + nb) * 100) / 100), 'oz', system);
    return c ? pre + fmt(c) : m;
  });
  /* 1-2 lb */
  t = t.replace(new RegExp('(^|[^\\w.\\/\\-\\u2013])(' + TXT_NUM + ')\\s?[-\\u2013]\\s?(' + TXT_NUM + ')\\s?(' + TXT_UNITS + ')(?![\\w])', 'ig'), function(m, pre, a, b, unit){
    var c = convertAmountUnit(a.replace(/\s+/g, '') + '-' + b.replace(/\s+/g, ''), unit, system);
    return c ? pre + fmt(c) : m;
  });
  var re = new RegExp('(^|[^\\w.\\/\\-\\u2013])(' + TXT_NUM + ')[\\s-]?(' + TXT_UNITS + ')(?![\\w])', 'ig');
  t = t.replace(re, function(m, pre, num, unit){
    var c = convertAmountUnit(num.replace(/\s+/g, ' ').replace(/^(\d+) ([\u00bc\u00bd\u00be\u2153\u2154])$/, '$1$2'), unit, system);
    return c ? pre + c.amount + ' ' + c.unit : m;
  });
  t = t.replace(/(^|[^\w.\/\-\u2013])(\d{2,3})\s?[\u00b0\u00ba\u02da]\s?([CcFf])(?![\w])/g, function(m, pre, num, sc){
    var n = parseInt(num, 10), isC = sc.toUpperCase() === 'C';
    if(system === 'imperial' && isC){ var f = n * 9 / 5 + 32; return pre + (f >= 300 ? roundTo(f, 25) : roundTo(f, 5)) + '\u00b0F'; }
    if(system === 'metric' && !isC){ return pre + roundTo((n - 32) * 5 / 9, 5) + '\u00b0C'; }
    return m;
  });
  return t;
}
function convertSteps(steps, r){ var sys = unitSystem(r); return (steps || []).map(function(st){ return convertStepText(st, sys); }); }
function qtyBracketRe(){ return new RegExp('^(?:' + QTY_WORD + '\\s*' + QTY_UNIT + '{0,2}|(?:a\\s+)?(?:pinch|handful|dash|knob)(?:es)?(?:\\s+of)?)\\s*$', 'i'); }
function ingredientQtyText(ing){ return [ing.amount, ing.unit].map(function(x){ return String(x == null ? "" : x).trim(); }).filter(Boolean).join(' '); }
function ingredientCandidates(ing, all){
  var out = [], full = String(ing.name || "").trim(), core = ingredientCoreName(full);
  [full, core].forEach(function(c){ if(c && out.indexOf(c) === -1) out.push(c); });
  var words = core.split(' ');
  for(var k = 1; k < words.length; k++){
    var tail = words.slice(k).join(' ');
    if(tail.length < 3) continue;
    if(tail.indexOf(' ') === -1){
      /* a lone word like "oil" or "onion" only counts if no other ingredient ends the same way */
      var clash = (all || []).some(function(o){ return o !== ing && new RegExp('(?:^|\\s)' + escapeRegex(tail) + '(?:s|es)?$', 'i').test(ingredientCoreName(o.name)); });
      if(clash) continue;
    }
    out.push(tail);
  }
  return out;
}
function nameRegex(name, tailAfter){
  return new RegExp('\\b(' + escapeRegex(name) + '(?:s|es)?)\\b' + (tailAfter || ''), 'ig');
}
/* Is the text just before position idx already giving an amount ("1 finely chopped", "2 tbsp", "a couple of")? */
var QTY_WORD = '(?:\\d+(?:[.,]\\d+)?(?:\\s*[\\/\\-\\u2013]\\s*\\d+(?:[.,]\\d+)?)?|[\\u00bc\\u00bd\\u00be\\u2153\\u2154]|\\b(?:one|two|three|four|five|six|seven|eight|nine|ten|half|couple)\\b)';
var QTY_UNIT = '(?:(?:kg|g|ml|l|cl|dl|tbsp|tsp|fl\\.?\\s?oz|oz|lbs?|cups?|tablespoons?|teaspoons?|grams?|kilograms?|litres?|liters?|millilitres?|ounces?|pounds?|pinch(?:es)?|handfuls?|bunch(?:es)?|cloves?|sprigs?|tins?|cans?|slices?|sticks?|knobs?)\\b\\.?\\s*)';
var QTY_FILLER = '(?:(?:of|a|an|the|large|small|medium|big|ripe|fresh|dried|frozen|whole|red|white|brown|yellow|green|purple|golden|new|baby|sweet|extra|good|thick|thin|hot|cold|cooked|raw|tinned|canned|boneless|skinless|[a-z]+ly|[a-z]+ed)\\s+)';
var PRECEDED_BY_QTY_RE = new RegExp(QTY_WORD + '\\s*' + QTY_UNIT + '{0,2}' + QTY_FILLER + '{0,3}$', 'i');
function precededByQuantity(text, idx){
  var before = String(text).slice(Math.max(0, idx - 48), idx);
  return PRECEDED_BY_QTY_RE.test(before);
}
var QTY_SQUARE_RE = new RegExp('\\s*\\[\\s*(' + QTY_WORD + '\\s*' + QTY_UNIT + '{0,2}\\s*)\\]', 'ig');
/* Standard form is "name (amount)". Turns [2 tbsp] into (2 tbsp), and takes out an amount in brackets
   when the same amount is already written right before the ingredient ("add 1 finely chopped onion (1)"). */
function dedupeStepQuantities(step, ings){
  var removed = 0;
  var res = String(step).replace(QTY_SQUARE_RE, function(m, q){ return ' (' + q.trim() + ')'; });
  (ings || []).forEach(function(ing){
    if(!ing || !ing.name) return;
    ingredientCandidates(ing, ings).forEach(function(c){
      var re = new RegExp('\\b(' + escapeRegex(c) + '(?:s|es)?)\\b(\\s*\\(\\s*' + QTY_WORD + '\\s*' + QTY_UNIT + '{0,2}\\s*\\))', 'ig');
      res = res.replace(re, function(m, name, br, offset, whole){
        if(precededByQuantity(whole, offset)){ removed++; return name; }
        return m;
      });
    });
  });
  return { text: res, removed: removed };
}
/* does this mention of an ingredient actually belong to a longer ingredient ("peanut butter" when looking for "butter")? */
function belongsToLongerIngredient(text, idx, cand, ing, ings){
  var before = String(text).slice(Math.max(0, idx - 48), idx).toLowerCase(), cl = cand.toLowerCase();
  var tailRe = new RegExp('(?:^|\\s)' + escapeRegex(cl) + '(?:s|es)?$');
  return ings.some(function(o){
    if(o === ing) return false;
    var oc = ingredientCoreName(o.name).toLowerCase();
    if(oc.length <= cl.length || !tailRe.test(oc)) return false;
    var prefix = oc.replace(tailRe, '').trim();
    return !!prefix && new RegExp(escapeRegex(prefix) + '\\s+$').test(before);
  });
}
/* Puts "(amount)" after the first mention of each ingredient. Safe to run again on its own output:
   an amount already written in the step (before the name, or in brackets after it) is never doubled,
   and a bracketed amount that is out of date is refreshed to the current one. */
function annotateStepsWithQuantities(recipe, steps){
  var ings = (recipe.ingredients || []).filter(function(i){ return i.name && String(i.name).trim() && ingredientQtyText(i); });
  var cands = ings.map(function(ing){ return ingredientCandidates(ing, ings); });
  var qtyOnly = qtyBracketRe(), seen = {};
  return steps.map(function(step){
    var result = dedupeStepQuantities(step, ings).text;
    ings.forEach(function(ing, idx){
      if(seen[idx]) return;
      var qty = ingredientQtyText(ing);
      for(var c = 0; c < cands[idx].length && !seen[idx]; c++){
        var re = nameRegex(cands[idx][c], ''), m;
        while((m = re.exec(result))){
          if(belongsToLongerIngredient(result, m.index, cands[idx][c], ing, ings)) continue;
          var end = m.index + m[0].length, after = result.slice(end);
          var br = /^\s*\(([^()]*)\)/.exec(after);
          seen[idx] = true;
          if(br){
            var inner = br[1].trim();
            if(qtyOnly.test(inner) || inner.toLowerCase() === qty.toLowerCase()){
              if(precededByQuantity(result, m.index)) result = result.slice(0, end) + after.slice(br[0].length);
              else result = result.slice(0, end) + ' (' + qty + ')' + after.slice(br[0].length);
            }
            break;   /* some other bracket, e.g. (finely chopped): leave it alone */
          }
          if(!precededByQuantity(result, m.index)) result = result.slice(0, end) + ' (' + qty + ')' + after;
          break;
        }
      }
    });
    return result;
  });
}
/* remove quantities written into the method text itself, e.g. "olive oil (3 tbsp)" -> "olive oil" (the app adds them on demand) */
function stripBakedQuantities(steps, ingredients){
  var removed = 0;
  var ings = (ingredients || []).filter(function(i){ return i.name && ingredientQtyText(i); });
  var out = steps.map(function(step){
    var res = step;
    ings.forEach(function(ing){
      var qtyRe = escapeRegex(String(ing.amount || "").trim()) + (ing.unit ? '\\s*' + escapeRegex(String(ing.unit).trim()) : '');
      ingredientCandidates(ing, ings).forEach(function(c){
        var re = new RegExp('(\\b' + escapeRegex(c) + '(?:s|es)?)\\s*\\(\\s*' + qtyRe + '\\s*\\)', 'ig');
        res = res.replace(re, function(m, name){ removed++; return name; });
      });
    });
    return res;
  });
  return { steps: out, removed: removed };
}

function stepsPromptList(recipe){
  return (recipe.steps||[]).map(function(st,i){ return (i+1) + ". " + st; }).join("\n");
}
function generateQuickSteps(recipe){
  var prompt = "Rewrite this recipe's method as a QUICK version for a confident cook who is short on time.\n" +
    "- Merge related steps and drop descriptive padding, but keep every essential action.\n" +
    "- Keep ALL timings, temperatures and any cue that prevents a mistake.\n" +
    "- Aim for about half the steps (never fewer than 3 unless the original has fewer), each under about 25 words, starting with a verb.\n" +
    "- Do not invent anything that isn't in the original.\n" +
    "- Do not write ingredient quantities into the steps (no \"(2 tbsp)\" style brackets): the app adds them automatically when the reader switches that option on.\n" +
    "\n" +
    "Title: " + recipe.title + "\nCurrent steps:\n" + stepsPromptList(recipe) + "\n\n" +
    "Respond with ONLY valid JSON, no markdown fences, no preamble: {\"steps\": [\"...\", \"...\"]}";
  return runAI({ prompt: prompt, images: [], useWebSearch: false, maxTokens: 2000 }).then(function(text){
    var steps = stripBakedQuantities(toStepStrings(parseJsonLoose(text).steps), recipe.ingredients).steps;
    return steps.length ? steps : recipe.steps;
  });
}
function generateGuidedSteps(recipe){
  var ing = (recipe.ingredients||[]).map(function(i){ return [i.amount, i.unit, i.name].filter(Boolean).join(' '); }).join('; ');
  var prompt = "Rewrite this recipe's method as a GUIDED version for someone who wants to take their time and get it right.\n" +
    "- Keep the same steps in the same order (same number of steps), but expand each one a little: what it should look, smell or sound like when it's ready, roughly how long, and the most common slip to avoid.\n" +
    "- Keep the original timings and temperatures; where you add an approximate timing, say \"about\".\n" +
    "- Do not add or change ingredients or quantities, and do not change the dish.\n" +
    "- Each step 1-3 sentences, plain and friendly.\n" +
    "- Do not write ingredient quantities into the steps (no \"(2 tbsp)\" style brackets): the app adds them automatically when the reader switches that option on.\n" +
    "\n" +
    "Title: " + recipe.title + "\nIngredients: " + ing + "\nCurrent steps:\n" + stepsPromptList(recipe) + "\n\n" +
    "Respond with ONLY valid JSON, no markdown fences, no preamble: {\"steps\": [\"...\", \"...\"]}";
  return runAI({ prompt: prompt, images: [], useWebSearch: false, maxTokens: 3500 }).then(function(text){
    var steps = stripBakedQuantities(toStepStrings(parseJsonLoose(text).steps), recipe.ingredients).steps;
    if(!steps.length) throw new Error("The guided version came back empty \u2014 please try again.");
    return steps;
  });
}

/* ---------- tidy up / consolidate ---------- */
var UNIT_NORM = {tablespoon:'tbsp',tablespoons:'tbsp',tbsps:'tbsp',tbs:'tbsp',tbl:'tbsp',teaspoon:'tsp',teaspoons:'tsp',tsps:'tsp',
  gram:'g',grams:'g',gm:'g',gms:'g',kilogram:'kg',kilograms:'kg',kilo:'kg',kilos:'kg',millilitre:'ml',millilitres:'ml',milliliter:'ml',milliliters:'ml',mls:'ml',
  litre:'l',litres:'l',liter:'l',liters:'l',ounce:'oz',ounces:'oz',pound:'lb',pounds:'lb',lbs:'lb'};
function normUnitStr(u){
  var t = String(u || "").trim();
  var k = t.toLowerCase().replace(/\.$/, '');
  return UNIT_NORM[k] || t;
}
var FRAC_VAL = { '\u00bc': .25, '\u00bd': .5, '\u00be': .75, '\u2153': 1/3, '\u2154': 2/3, '\u215b': .125 };
function parseAmountNum(a){
  a = String(a == null ? "" : a).trim();
  if(!a) return null;
  var m;
  if((m = a.match(/^(\d+)?\s*([\u00bc\u00bd\u00be\u2153\u2154\u215b])$/))) return (m[1] ? parseInt(m[1], 10) : 0) + FRAC_VAL[m[2]];
  if((m = a.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return parseInt(m[1], 10) + parseInt(m[2], 10) / parseInt(m[3], 10);
  if((m = a.match(/^(\d+)\/(\d+)$/))) return parseInt(m[1], 10) / parseInt(m[2], 10);
  if(/^\d+(\.\d+)?$/.test(a)) return parseFloat(a);
  return null;
}
function formatAmountNum(n){
  var whole = Math.floor(n + 1e-9), frac = n - whole;
  var table = [[0, ''], [.25, '\u00bc'], [1/3, '\u2153'], [.5, '\u00bd'], [2/3, '\u2154'], [.75, '\u00be'], [1, '']];
  for(var i = 0; i < table.length; i++){
    if(Math.abs(frac - table[i][0]) < 0.02){
      if(table[i][0] === 1) whole += 1;
      var sym = table[i][1];
      return (whole ? String(whole) : '') + sym || '0';
    }
  }
  return String(Math.round(n * 100) / 100);
}
function tidyText(t){ return String(t == null ? "" : t).replace(/\s+/g, ' ').trim(); }

/* ---------- tag suggestions (categories + dietary) ---------- */
function ingredientTextForTags(ing){ return String(ing && ing.name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim(); }
var DIET_RULES = {
  meat: /\b(chicken|beef|pork|lamb|mutton|veal|bacon|pancetta|prosciutto|gammon|ham|sausages?|chorizo|salami|pepperoni|mince|minced|steaks?|turkey|duck|goose|venison|rabbit|liver|oxtail|brisket|salmon|tuna|cod|haddock|trout|mackerel|sardines?|anchov(?:y|ies)|prawns?|shrimps?|crab|lobster|mussels?|clams?|squid|calamari|scallops?|oysters?|fish|shellfish|seafood|lard|suet|gelatine|gelatin|black pudding|bone broth)\b/,
  dairy: /\b(milk|butter|cheese|cheddar|parmesan|parmigiano|pecorino|mozzarella|feta|halloumi|ricotta|mascarpone|paneer|brie|camembert|gouda|gruyere|gruyère|stilton|emmental|cream|creme fraiche|crème fraîche|yoghurt|yogurt|ghee|whey|casein|custard|buttermilk|kefir|curd|labneh|burrata)\b/,
  egg: /\b(eggs?|mayonnaise|mayo|meringue|aioli|hollandaise)\b/,
  honey: /\bhoney\b/,
  gluten: /\b(flour|bread|breadcrumbs?|panko|pasta|spaghetti|penne|fusilli|tagliatelle|linguine|macaroni|lasagn[ea]|orzo|noodles|couscous|bulgur|bulghur|bulgar|barley|rye|semolina|spelt|farro|freekeh|seitan|biscuits?|digestives?|cake|pastry|filo|phyllo|tortillas?|wraps?|pitta|pita|naan|chapati|roti|baguette|ciabatta|sourdough|crackers?|croutons?|pizza base|pizza dough|dumplings?|gnocchi|beer|ale|lager|stout|soy sauce|soya sauce|malt|wheat|udon|ramen)\b/,
  nuts: /\b(almonds?|walnuts?|cashews?|pecans?|pistachios?|hazelnuts?|peanuts?|macadamias?|brazil nuts?|pine nuts?|pine kernels?|nuts?|marzipan|praline|nutella|frangipane|amaretti|amaretto|nougat|gianduja|groundnut)\b/
};
var DIET_CONCERNS = [
  { re: /\b(stock|bouillon|broth|gravy)\b/, diets: { Vegetarian: 'stock', Vegan: 'stock', 'Dairy-free': 'stock', 'Gluten-free': 'stock' }, why: 'stock and gravy can contain meat, milk or gluten', skipIf: /\b(vegetable|veg|mushroom|miso)\b/, skipDiets: ['Vegetarian', 'Vegan'] },
  { re: /\bworcestershire\b/, diets: { Vegetarian: 1, Vegan: 1, 'Gluten-free': 1 }, why: 'contains anchovies and malt vinegar' },
  { re: /\bpesto\b/, diets: { Vegetarian: 1, Vegan: 1, 'Dairy-free': 1, 'Nut-free': 1 }, why: 'usually has parmesan and pine nuts' },
  { re: /\b(parmesan|parmigiano|pecorino|grana padano)\b/, diets: { Vegetarian: 1 }, why: 'traditionally made with animal rennet' },
  { re: /\b(curry paste|thai paste|shrimp paste|hoisin|kimchi)\b/, diets: { Vegetarian: 1, Vegan: 1, 'Gluten-free': 1 }, why: 'pastes and sauces often contain shrimp, fish or soy' },
  { re: /\b(miso|tamari)\b/, diets: { 'Gluten-free': 1 }, why: 'can contain barley or wheat' },
  { re: /\b(chocolate|cocoa|cacao)\b/, diets: { Vegan: 1, 'Dairy-free': 1, 'Nut-free': 1 }, why: 'chocolate often has milk and nut traces' },
  { re: /\b(margarine|spread)\b/, diets: { Vegan: 1, 'Dairy-free': 1 }, why: 'some contain milk' },
  { re: /\b(oats|porridge oats|oatmeal|muesli|granola)\b/, diets: { 'Gluten-free': 1, Vegan: 1, 'Nut-free': 1 }, why: 'oats are often cross-contaminated with gluten; muesli and granola can have honey and nuts' },
  { re: /\bbaking powder\b/, diets: { 'Gluten-free': 1 }, why: 'some brands contain wheat starch' },
  { re: /\b(wine|beer|cider|sherry|port|brandy|rum)\b/, diets: { Vegetarian: 1, Vegan: 1 }, why: 'some alcohol is filtered with animal products' },
  { re: /\b(bread|brioche|naan|pastry|puff pastry|biscuits?|cake|tortillas?|wraps?|crackers?)\b/, diets: { Vegan: 1, 'Dairy-free': 1 }, why: 'shop-bought versions often contain milk or egg' },
  { re: /\b(fresh pasta|egg noodles|noodles)\b/, diets: { Vegan: 1 }, why: 'fresh pasta and noodles often contain egg', skipIf: /\b(rice|glass)\b/, skipDiets: ['Vegan'] },
  { re: /\bsausages?\b/, diets: { 'Gluten-free': 1, 'Dairy-free': 1 }, why: 'sausages often contain rusk or milk powder' },
  { re: /\b(soy sauce|soya sauce)\b/, diets: { 'Gluten-free': 1 }, why: 'regular soy sauce contains wheat' }
];
var DIET_LABELS = {
  'Vegetarian': 'no meat or fish',
  'Vegan': 'no meat, fish, dairy, egg or honey',
  'Gluten-free': 'no wheat, barley, rye, bread, pasta or similar',
  'Dairy-free': 'no milk, butter, cheese, cream or yoghurt',
  'Nut-free': 'no nuts'
};
function classifyIngredient(ing){
  var n = ingredientTextForTags(ing), flags = [], maybe = [];
  if(!n) return { name: '', flags: flags, maybe: maybe };
  var said = {
    vegan: /\b(vegan|plant[- ]based|veggie|meat[- ]?free|meatless|quorn)\b/.test(n),
    df: /\b(dairy[- ]?free|non[- ]?dairy)\b/.test(n),
    gf: /\bgluten[- ]?free\b/.test(n),
    ef: /\begg[- ]?free\b/.test(n)
  };
  /* take out look-alikes that aren't what they seem, then test */
  var dairyText = n.replace(/\b(coconut|almond|oat|soy|soya|rice|cashew|hazelnut|nut|cocoa|shea|peanut)\s+(milk|butter|cream|yoghurt|yogurt|cheese)\b/g, ' ').replace(/\bbutter beans?\b/g, ' ').replace(/\bcream of tartar\b/g, ' ');
  var glutenText = n.replace(/\b(corn|rice|gram|chickpea|besan|almond|coconut|buckwheat|potato|tapioca|cassava|quinoa|lentil|millet)\s+flour\b/g, ' ').replace(/\brice (noodles?|paper)\b/g, ' ').replace(/\b(glass|bean thread) noodles\b/g, ' ').replace(/\blettuce wraps?\b/g, ' ');
  var nutsText = n.replace(/\b(nutmeg|butternut|water chestnuts?|nutritional yeast)\b/g, ' ');
  var meat = DIET_RULES.meat.test(n), dairy = DIET_RULES.dairy.test(dairyText), egg = DIET_RULES.egg.test(n), honey = DIET_RULES.honey.test(n);
  var gluten = DIET_RULES.gluten.test(glutenText), nuts = DIET_RULES.nuts.test(nutsText);
  if(said.vegan){ meat = false; dairy = false; egg = false; honey = false; }
  if(said.df) dairy = false;
  if(said.gf) gluten = false;
  if(said.ef) egg = false;
  if(meat) flags.push('meat or fish');
  if(dairy) flags.push('dairy');
  if(egg) flags.push('egg');
  if(honey) flags.push('honey');
  if(gluten) flags.push('gluten');
  if(nuts) flags.push('nuts');
  DIET_CONCERNS.forEach(function(c){
    if(!c.re.test(n)) return;
    Object.keys(c.diets).forEach(function(d){
      if(c.skipIf && c.skipIf.test(n) && c.skipDiets && c.skipDiets.indexOf(d) > -1) return;
      if(d === 'Gluten-free' && said.gf) return;
      if(d === 'Vegan' && said.vegan) return;
      if(d === 'Dairy-free' && (said.df || said.vegan)) return;
      maybe.push({ diet: d, why: c.why });
    });
  });
  return { name: n, flags: flags, maybe: maybe, meat: meat, dairy: dairy, egg: egg, honey: honey, gluten: gluten, nuts: nuts };
}
/* Dietary check from ingredient names only. Never certain: it is always shown as "please confirm". */
function dietCheck(ingredients){
  var rows = (ingredients || []).filter(function(i){ return i && i.name; }).map(function(i){ var c = classifyIngredient(i); c.display = String(i.name).trim(); return c; });
  var res = {};
  ['Vegetarian', 'Vegan', 'Gluten-free', 'Dairy-free', 'Nut-free'].forEach(function(tag){
    var bad = [], maybe = [];
    rows.forEach(function(r){
      var hit = false;
      if(tag === 'Vegetarian') hit = r.meat;
      else if(tag === 'Vegan') hit = r.meat || r.dairy || r.egg || r.honey;
      else if(tag === 'Gluten-free') hit = r.gluten;
      else if(tag === 'Dairy-free') hit = r.dairy;
      else if(tag === 'Nut-free') hit = r.nuts;
      if(hit) bad.push(r.display);
      else r.maybe.forEach(function(m){ if(m.diet === tag) maybe.push({ name: r.display, why: m.why }); });
    });
    res[tag] = { bad: bad, maybe: maybe, checked: rows.length };
  });
  return { tags: res, rows: rows };
}
var CATEGORY_RULES = [
  ['Dessert', /\b(cake|brownies?|pudding|ice cream|tart|tiramisu|cheesecake|mousse|crumble|cookies?|biscuits?|trifle|pavlova|meringue|sorbet|fudge|custard|panna cotta|truffles?|flapjacks?|donuts?|doughnuts?|cupcakes?|muffins?|sundae|parfait|crepes? suzette|sticky toffee)\b/],
  ['Baking', /\b(bread|loaf|dough|scones?|cake|brownies?|cookies?|biscuits?|muffins?|cupcakes?|pastry|pie|tart|flapjacks?|focaccia|rolls?|buns?|bagels?|sourdough|baked|traybake|shortbread)\b/],
  ['Breakfast', /\b(pancakes?|omelette|omelet|porridge|granola|muesli|scrambled|french toast|eggs benedict|breakfast|waffles?|overnight oats|shakshuka|frittata|hash browns?)\b/],
  ['Drink', /\b(smoothie|cocktail|lemonade|juice|milkshake|latte|tea|coffee|cordial|punch|mocktail|hot chocolate|sangria)\b/],
  ['Sauce/Base', /\b(sauce|dressing|marinade|gravy|stock|pesto|salsa|dip|hummus|houmous|chutney|relish|jam|curd|paste|vinaigrette|aioli|mayonnaise|rub|spice mix)\b/],
  ['Side', /\b(salad|slaw|coleslaw|side|roast potatoes|mash|mashed|chips|fries|garlic bread|rice pilaf|stuffing|roasted vegetables|greens)\b/],
  ['Main', /\b(chicken|beef|pork|lamb|steak|pasta|spaghetti|lasagne|lasagna|curry|stew|casserole|soup|risotto|pie|burgers?|salmon|fish|prawn|tacos?|chilli|chili|roast|bake|stir[- ]?fry|pizza|noodles|ragu|bolognese|tagine|dal|dhal|halloumi|tofu|meatballs?|sausages?)\b/]
];
function suggestCategoryTags(title, ingredients){
  var t = String(title || '').toLowerCase(), found = [];
  CATEGORY_RULES.forEach(function(r){ if(r[1].test(t) && found.indexOf(r[0]) === -1) found.push(r[0]); });
  /* a dish can be Baking and a Main (a pie), but not a Main and a Dessert, Breakfast, Drink or Side */
  var mi = found.indexOf('Main');
  if(mi > -1 && (found.indexOf('Dessert') > -1 || found.indexOf('Breakfast') > -1 || found.indexOf('Drink') > -1 || found.indexOf('Side') > -1)) found.splice(mi, 1);
  /* "Chicken pesto pasta" is a main; "Basil pesto" is a sauce */
  var si = found.indexOf('Sauce/Base');
  if(si > -1 && found.indexOf('Main') > -1 && !/\b(sauce|dressing|marinade|gravy|stock|pesto|salsa|dip|chutney|relish|paste|jam|vinaigrette|aioli|mayonnaise)\s*$/.test(t)) found.splice(si, 1);
  else if(si > -1 && found.indexOf('Main') > -1) found.splice(found.indexOf('Main'), 1);
  return found.filter(function(t2){ return CATEGORY_TAGS.indexOf(t2) > -1; }).slice(0, 2);
}
/* All the tag options the tidy-up preview offers. */
function tagOptionsFor(title, ingredients, currentTags){
  var cur = currentTags || [];
  var cats = suggestCategoryTags(title, ingredients).filter(function(t){ return cur.indexOf(t) === -1; });
  var dc = dietCheck(ingredients);
  var diets = [], conflicts = [];
  Object.keys(dc.tags).forEach(function(tag){
    var d = dc.tags[tag];
    if(cur.indexOf(tag) > -1){ if(d.bad.length) conflicts.push({ tag: tag, bad: d.bad }); return; }
    if(!d.checked || d.bad.length) return;
    diets.push({ tag: tag, maybe: d.maybe, checked: d.checked });
  });
  return { cats: cats, diets: diets, conflicts: conflicts, rows: dc.rows };
}
function checkDietAI(title, ingredients, tagsToCheck){
  var list = (ingredients || []).map(function(i){ return [i.amount, i.unit, i.name].filter(Boolean).join(' '); }).join("\n");
  var prompt = "Double-check dietary labels for this recipe, from its ingredients only.\n" +
    "Labels to check: " + tagsToCheck.join(", ") + ".\n" +
    "Be strict and cautious. If any ingredient commonly contains something that would break a label, say so " +
    "(for example stock cubes, Worcestershire sauce, pesto, parmesan (animal rennet), soy sauce (wheat), bread, pasta, pastry, chocolate, wine, curry pastes). " +
    "Coconut, nutmeg and butternut squash are not nuts. Do not guess hidden ingredients you have no reason to suspect.\n\n" +
    "Recipe: " + title + "\nIngredients:\n" + list + "\n\n" +
    "Respond with ONLY valid JSON, no markdown fences: " + '{"Label": {"ok": true or false, "concerns": ["short note naming the ingredient"]}}' + " with one entry per label above.";
  return runAI({ prompt: prompt, images: [], useWebSearch: false, maxTokens: 900 }).then(function(text){
    var p = parseJsonLoose(text);
    if(!p || typeof p !== 'object') throw new Error("The AI’s answer couldn’t be read — please try again.");
    return p;
  });
}

function minutesToText(m){
  m = Math.round(m);
  var h = Math.floor(m / 60), mm = m % 60;
  return (h ? h + ' hr' + (mm ? ' ' : '') : '') + (mm ? mm + ' min' : '');
}
function estimateTimeFromSteps(steps){
  var total = 0, found = 0;
  (steps || []).forEach(function(st){
    var re = /(\d+(?:\.\d+)?)(?:\s*(?:-|\u2013|to)\s*(\d+(?:\.\d+)?))?\s*(hours?|hrs?|minutes?|mins?)\b/gi, m;
    while((m = re.exec(String(st)))){
      var v = parseFloat(m[2] || m[1]);
      total += /^h/i.test(m[3]) ? v * 60 : v; found++;
    }
  });
  return (found && total > 0 && total <= 24 * 60) ? total : 0;
}
function tidyRecipeLocal(rec){
  var changes = [];
  var title = tidyText(rec.title);
  var t2 = title.replace(/\s*[|\u2013\u2014-]\s*[^|\u2013\u2014-]{0,40}$/, function(m){ return /recipe|kitchen|blog|cook|food|\.com/i.test(m) ? '' : m; });
  t2 = t2.replace(/\s+recipe$/i, '');
  if(t2 === t2.toUpperCase() && /[A-Z]{4,}/.test(t2)) t2 = t2.toLowerCase().replace(/(^|\s)([a-z])/g, function(m, a, b){ return a + b.toUpperCase(); });
  if(t2 && t2 !== title){ changes.push('Title: \u201c' + title + '\u201d \u2192 \u201c' + t2 + '\u201d'); title = t2; }

  /* ingredients */
  var unitFixes = 0, nameFixes = 0, merged = [], dropped = 0, convN = 0, convEx = [];
  var out = [], index = {};
  (rec.ingredients || []).forEach(function(ing){
    var name = tidyText(ing.name).replace(/[,;.]+$/, '').replace(/^of\s+/i, '');
    var amount = tidyText(ing.amount), unitRaw = tidyText(ing.unit);
    var unit = normUnitStr(unitRaw);
    if(!name){ if(amount || unit) dropped++; return; }
    if(unit !== unitRaw) unitFixes++;
    var cvIng = convertIngredient({ name: name, amount: amount, unit: unit }, unitSystem(rec));
    if(cvIng.name !== name || cvIng.amount !== amount || cvIng.unit !== unit){
      if(convEx.length < 2) convEx.push([amount, unit].filter(Boolean).join(' ') + ' \u2192 ' + [cvIng.amount, cvIng.unit].filter(Boolean).join(' '));
      convN++; name = cvIng.name; amount = cvIng.amount; unit = cvIng.unit;
    }
    var name2 = (name === name.toUpperCase() && name.length > 3) ? name.toLowerCase() : name;
    if(name2 !== tidyText(ing.name)) nameFixes++;
    name = name2;
    var key = name.toLowerCase().replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() + '|' + unit.toLowerCase();
    var prev = index[key];
    if(prev){
      var a = parseAmountNum(prev.amount), b = parseAmountNum(amount);
      if((a !== null && b !== null) || (!prev.amount && !amount)){
        if(a !== null && b !== null) prev.amount = formatAmountNum(a + b);
        merged.push(name + (prev.amount ? ' \u2192 ' + [prev.amount, prev.unit].filter(Boolean).join(' ') : ''));
        return;
      }
    }
    var item = { name: name, amount: amount, unit: unit };
    index[key] = item; out.push(item);
  });
  if(merged.length) changes.push('Merged duplicate ingredients: ' + merged.join('; '));
  if(convN) changes.push('Converted ' + convN + ' ingredient' + (convN === 1 ? '' : 's') + ' to ' + unitSystem(rec) + ' (e.g. ' + convEx.join(', ') + ')');
  if(unitFixes) changes.push('Standardised units on ' + unitFixes + ' ingredient' + (unitFixes === 1 ? '' : 's') + ' (e.g. tablespoons \u2192 tbsp)');
  if(nameFixes) changes.push('Fixed capitals on ' + nameFixes + ' ingredient' + (nameFixes === 1 ? '' : 's'));
  if(dropped) changes.push('Removed ' + dropped + ' empty ingredient row' + (dropped === 1 ? '' : 's'));
  /* same ingredient, different units: flag rather than guess */
  var byName = {};
  out.forEach(function(i){ var k = i.name.toLowerCase().replace(/\([^)]*\)/g, '').trim(); (byName[k] = byName[k] || []).push(i); });
  Object.keys(byName).forEach(function(k){ if(byName[k].length > 1) changes.push('\u201c' + k + '\u201d is listed more than once with different units \u2014 worth a look'); });

  /* steps */
  var numStripped = 0, punct = 0, caps = 0, dupes = 0, joined = 0, split = 0;
  var steps = [], seen = {};
  (rec.steps || []).forEach(function(raw){
    var st = tidyText(raw);
    var st2 = st.replace(/^(?:step\s*)?\d+\s*[.):\-]\s+/i, '').replace(/^[\u2022*\-]\s+/, '');
    if(st2 !== st){ numStripped++; st = st2; }
    if(!st) return;
    if(/^[a-z]/.test(st)){ st = st.charAt(0).toUpperCase() + st.slice(1); caps++; }
    if(/[A-Za-z0-9)\u00bd]$/.test(st)){ st += '.'; punct++; }
    var key = st.toLowerCase();
    if(seen[key]){ dupes++; return; }
    seen[key] = true;
    steps.push(st);
  });
  var combined = [];
  steps.forEach(function(st, i){
    if(combined.length && st.length < 14 && !/\d/.test(st)){ combined[combined.length - 1] += ' ' + st; joined++; }
    else combined.push(st);
  });
  var finalSteps = [];
  combined.forEach(function(st){
    var sentences = splitSentences(st);
    if(st.length > 320 && sentences.length >= 2){
      var chunk = '';
      sentences.forEach(function(sn){
        if(chunk && (chunk + ' ' + sn).length > 240){ finalSteps.push(chunk); chunk = sn; }
        else chunk = chunk ? chunk + ' ' + sn : sn;
      });
      if(chunk) finalSteps.push(chunk);
      split++;
    } else finalSteps.push(st);
  });
  var sb = stripBakedQuantities(finalSteps, (rec.ingredients || []).concat((rec.ingredients || []).map(function(i){ return { name: i.name, amount: i.amount, unit: normUnitStr(i.unit) }; }), out));   /* original amounts too: a merged total no longer matches the old "(2 tbsp)" */
  finalSteps = sb.steps;
  var dq = 0;
  var allIngs = (rec.ingredients || []).concat(out);
  finalSteps = finalSteps.map(function(st){ var d = dedupeStepQuantities(st, allIngs); dq += d.removed; return d.text; });
  var stepConv = 0;
  finalSteps = finalSteps.map(function(st){ var c2 = convertStepText(st, unitSystem(rec)); if(c2 !== st) stepConv++; return c2; });
  if(stepConv) changes.push('Converted amounts or temperatures to ' + unitSystem(rec) + ' in ' + stepConv + ' method step' + (stepConv === 1 ? '' : 's'));
  if(dq) changes.push('Removed ' + dq + ' doubled-up quantit' + (dq === 1 ? 'y' : 'ies') + ' in the method (where the amount was already written in the step)');
  if(sb.removed) changes.push('Took ' + sb.removed + ' quantit' + (sb.removed === 1 ? 'y' : 'ies') + ' out of the method text \u2014 they show automatically when \u201cQuantities in method\u201d is on');
  if(numStripped) changes.push('Removed step numbering from ' + numStripped + ' step' + (numStripped === 1 ? '' : 's'));
  if(dupes) changes.push('Removed ' + dupes + ' repeated step' + (dupes === 1 ? '' : 's'));
  if(joined) changes.push('Joined ' + joined + ' very short step' + (joined === 1 ? '' : 's') + ' onto the one before');
  if(split) changes.push('Split ' + split + ' very long step' + (split === 1 ? '' : 's') + ' into easier chunks');
  if(punct || caps) changes.push('Tidied punctuation and capitals in the method');

  var tags = (rec.tags || []).filter(function(t, i, a){ return a.indexOf(t) === i; });
  var time = metaText(rec.time), servings = metaText(rec.servings);
  if(!time || !servings){
    var fm = extractMetaFromText([title, finalSteps.join('\n')].join('\n'));
    if(!servings && fm.servings){ servings = fm.servings; changes.push('Added portions: ' + servingsLabel(servings) + ' (found in the text)'); }
    if(!time && fm.time){ time = fm.time; changes.push('Added time: ' + time + ' (found in the text)'); }
    if(!time){
      var est = estimateTimeFromSteps(finalSteps);
      if(est){ time = '~' + minutesToText(est); changes.push('Added time: about ' + minutesToText(est) + ' \u2014 estimated by adding up the timings in the steps (check it)'); }
    }
  }
  return { title: title, ingredients: out, steps: finalSteps, tags: tags, time: time, servings: servings, changes: changes };
}

function generateTidyAI(rec){
  var ing = (rec.ingredients||[]).map(function(i){ return [i.amount, i.unit, i.name].filter(Boolean).join(' '); }).join("\n");
  var prompt = "Tidy up and consolidate this recipe.\n" +
    "- Fix spelling and typos; make wording consistent and clear.\n" +
    "- " + (unitSystem(rec) === 'imperial' ? "Use imperial units (oz, lb, cups, fl oz, tbsp, tsp) and \u00b0F: convert any grams, kilograms, millilitres, litres and \u00b0C, in the ingredients and in the steps." : (unitSystem(rec) === 'metric' ? "Use metric units (g, kg, ml, l, tbsp, tsp) and \u00b0C: convert any ounces, pounds, cups, fluid ounces and \u00b0F, in the ingredients and in the steps." : "Use standard abbreviations for units (g, kg, ml, l, oz, lb, tbsp, tsp) but do not convert between metric and imperial.")) + "\n" +
    "- Merge duplicate ingredients (add the amounts if the units match).\n" +
    "- Merge fragmentary steps and split any overlong step; remove numbering and filler; keep every timing and temperature.\n" +
    "- Do NOT invent ingredients, quantities or steps, and do not change the dish.\n" +
    "- Do not write ingredient quantities into the steps (no \"(2 tbsp)\" style brackets): the app adds them automatically when the reader switches that option on.\n" +
    "\n" +
    "Title: " + rec.title + "\nIngredients:\n" + ing + "\nSteps:\n" + stepsPromptList(rec) + "\n\n" +
    "Respond with ONLY valid JSON, no markdown fences, no preamble: " +
    '{"title": "...", "time": "total time e.g. 45 min (use what the recipe says, otherwise a sensible estimate; empty if unknowable)", "servings": "number of portions e.g. 4 (use what the recipe says, otherwise a sensible estimate; empty if unknowable)", "ingredients": [{"name":"...","amount":"...","unit":"..."}], "steps": ["...","..."]}';
  return runAI({ prompt: prompt, images: [], useWebSearch: false, maxTokens: 3500 }).then(function(text){
    var p = parseJsonLoose(text);
    var ings = ((p && p.ingredients) || []).map(toIngredientObj).filter(Boolean).map(function(i){ return convertIngredient(i, unitSystem(rec)); });
    var steps = stripBakedQuantities(toStepStrings(p && p.steps), ings.length ? ings : rec.ingredients).steps.map(function(st){ return convertStepText(st, unitSystem(rec)); });
    if(!ings.length && !steps.length) throw new Error("The tidy-up came back empty \u2014 please try again.");
    return { title: (p.title || rec.title || "").toString(), ingredients: ings, steps: steps, tags: rec.tags || [],
      time: metaText(rec.time) || isoToTime(p.time), servings: metaText(rec.servings) || yieldText(p.servings) };
  });
}

/* Gemini's free tier has no Google Search allowance, so for Gemini we read pages ourselves and never use its search tool */
function usingGemini(){ var a = getActiveProvider(); return a.mode === "custom" && (a.provider === "gemini" || a.provider === "openrouter"); }
function pageTextForAi(url){
  var isYT = /youtube\.com|youtu\.be/i.test(url);
  return fetchRawHtml(url).catch(function(){
    /* every direct route was blocked - the reader service often still gets through */
    return fetchReadableText(url).then(function(t){ return { __readerOnly: true, text: String(t) }; });
  }).then(function(html){
    if(html && html.__readerOnly) return { text: html.text.slice(0, 20000), image: null };
    var rec = isYT ? null : extractRecipeFromHtml(html), img = null, text = "";
    var im = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    if(im) img = decodeEntities(im[1]);
    if(rec && (rec.ingredients.length || rec.steps.length)){
      text = "Title: " + rec.title + "\nTime: " + (rec.time || "") + "\nServings: " + (rec.servings || "") + "\nIngredients:\n" + rec.ingredients.map(function(i){ return [i.amount, i.unit, i.name].join(" ").replace(/\s+/g, " ").trim(); }).join("\n") + "\nMethod:\n" + rec.steps.join("\n");
      return { text: text, image: rec.image || img };
    }
    var yt = isYT ? extractYouTubeDescription(html) : null;
    if(yt) return { text: yt, image: img };
    return fetchReadableText(url).catch(function(){ return stripHtmlTags(html); }).then(function(t){ return { text: String(t).slice(0, 20000), image: img }; });
  });
}
function autoFindCoverPhoto(title){
  if(usingGemini()) return Promise.resolve(null);
  var prompt = "Find one good, directly-linkable photo URL of the dish \"" + title + "\" suitable as a recipe cover image " +
    "(a real food photo, ideally hosted on a recipe or food site, ending in a normal image extension where possible). " +
    "Respond with ONLY valid JSON, no markdown fences, no preamble: {\"imageUrl\": \"https://...\"} or {\"imageUrl\": null} if nothing suitable is found.";
  return runAI({ prompt: prompt, images: [], useWebSearch: true }).then(function(text){
    var parsed = parseJsonLoose(text);
    return parsed.imageUrl || null;
  });
}

var COVER_STOP = ["with","and","the","recipe","easy","quick","best","simple","homemade","style","from","your","for","that"];
function coverWords(t){
  return String(t || "").toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(function(w){ return w.length >= 4 && COVER_STOP.indexOf(w) === -1; });
}
function fetchJsonCors(url){
  return fetch(url, { mode: 'cors' }).then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
}
function absUrl(u, base){ try{ return new URL(u, base).href; }catch(e){ return null; } }

/* 1. the recipe's own web page (when it came from a link) */
function coverFromSource(rec){
  var src = rec.originalUrl;
  if(!src || !/^https?:/i.test(src) || /youtube\.com|youtu\.be/i.test(src)) return Promise.resolve([]);
  return fetchRawHtml(src).then(function(html){
    var out = [];
    var rc = extractRecipeFromHtml(html);
    if(rc && rc.image) out.push(absUrl(jsonLdImageToUrl(rc.image) || rc.image, src));
    var m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    if(m) out.push(absUrl(m[1].replace(/&amp;/g, '&'), src));
    return out.filter(Boolean);
  });
}
/* 2. TheMealDB: free recipe photos, matched on the dish name */
function coverFromMealDb(title){
  var words = coverWords(title);
  if(!words.length) return Promise.resolve([]);
  var queries = [String(title).trim()].concat(words.slice().sort(function(a, b){ return b.length - a.length; }).slice(0, 2));
  var results = [];
  function next(i){
    if(i >= queries.length) return Promise.resolve();
    return fetchJsonCors('https://www.themealdb.com/api/json/v1/1/search.php?s=' + encodeURIComponent(queries[i])).then(function(j){
      (j && j.meals || []).forEach(function(m){
        var hit = coverWords(m.strMeal).filter(function(w){ return words.indexOf(w) > -1; }).length;
        var score = hit / words.length;
        if(m.strMealThumb && (score >= 0.5 || (words.length === 1 && hit === 1))) results.push({ url: m.strMealThumb, score: score });
      });
    }).catch(function(){}).then(function(){ return results.length ? null : next(i + 1); });
  }
  return next(0).then(function(){
    return results.sort(function(a, b){ return b.score - a.score; }).map(function(x){ return x.url; });
  });
}
/* 3. Wikimedia Commons photo search */
function coverFromCommons(title){
  var words = coverWords(title);
  if(!words.length) return Promise.resolve([]);
  var url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=' +
    encodeURIComponent(String(title).trim() + ' food') + '&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=800';
  return fetchJsonCors(url).then(function(j){
    var pages = (j && j.query && j.query.pages) ? Object.keys(j.query.pages).map(function(k){ return j.query.pages[k]; }) : [];
    return pages.sort(function(a, b){ return (a.index || 0) - (b.index || 0); }).filter(function(p){
      var ii = p.imageinfo && p.imageinfo[0];
      if(!ii || !/^image\/(?:jpeg|png)$/.test(ii.mime) || (ii.width || 0) < 500) return false;
      if(/logo|map|flag|icon|diagram|chart|poster|stamp|coat of arms/i.test(p.title)) return false;
      return coverWords(p.title).some(function(w){ return words.indexOf(w) > -1; });
    }).map(function(p){ return p.imageinfo[0].thumburl || p.imageinfo[0].url; });
  });
}
/* all sources at once, best-first; the AI web search only steps in if nothing else turned up */
function findCoverCandidates(rec){
  var title = String(rec.title || "").trim();
  function safe(p){ return p.catch(function(){ return []; }); }
  return Promise.all([safe(coverFromSource(rec)), safe(coverFromMealDb(title)), safe(coverFromCommons(title))]).then(function(lists){
    var found = [];
    lists.forEach(function(l){ (l || []).forEach(function(u){ if(u && /^https?:/i.test(u) && found.indexOf(u) === -1) found.push(u); }); });
    if(found.length || getActiveProvider().mode === "none") return found;
    return autoFindCoverPhoto(title).then(function(u){ return u ? [u] : []; }).catch(function(){ return []; });
  });
}
/* keep a copy inside the recipe where possible, so the picture can't vanish if the site changes */
function toLocalCover(url){
  return fetch(url, { mode: 'cors' }).then(function(r){ if(!r.ok) throw new Error('x'); return r.blob(); })
    .then(function(b){ return resizeImage(b, 700, 0.72); })
    .then(function(dataUrl){ return { cover: dataUrl, web: false }; })
    .catch(function(){ return { cover: url, web: true }; });
}

function parseJsonLoose(text){
  var t = text.trim().replace(/^```json/i,"").replace(/^```/,"").replace(/```$/,"").trim();
  var start = t.indexOf('{');
  var end = t.lastIndexOf('}');
  if(start >= 0 && end > start) t = t.slice(start, end+1);
  return JSON.parse(t);
}

/* ---------- persistence ---------- */
function hasCloudStorage(){
  return typeof window.storage !== 'undefined' && window.storage && typeof window.storage.get === 'function';
}
function timeout(ms){
  return new Promise(function(resolve){ setTimeout(resolve, ms); });
}
function loadState(){
  var loader;
  if(hasCloudStorage()){
    loader = window.storage.get('app-state', false).then(function(res){
      if(res && res.value) state = JSON.parse(res.value);
      normalizeState();
    }).catch(function(){ /* no saved state yet, or storage unavailable */ });
  } else {
    loader = Promise.resolve().then(function(){
      try{
        var raw = localStorage.getItem('recipe-box-state');
        if(raw) state = JSON.parse(raw);
      }catch(e){ /* localStorage unavailable, start fresh */ }
      normalizeState();
    });
  }
  return Promise.race([loader, timeout(4000)]).then(function(){
    normalizeState();
    ui.loaded = true;
    render();
    initSync();
    checkIncomingShare();
  }).catch(function(err){
    showFatalError(err);
  });
}
/* skipSync: true when the change came from the cloud itself (or is bookkeeping), so it isn't pushed straight back */
/* ---------- safety copies: a rolling copy on this device, plus one taken before an account switch clears things ---------- */
var snapLastAt = 0, snapLastCount = -1;
function slimRecipeForSnapshot(r){
  var c = JSON.parse(JSON.stringify(r));
  if(c.cover && String(c.cover).indexOf('data:') === 0) c.cover = null;
  c.makePhotos = (c.makePhotos || []).filter(function(x){ return String(x).indexOf('data:') !== 0; });
  return c;
}
function takeSnapshot(key, reason, force){
  try{
    if(!state.recipes.length) return;
    var now = Date.now();
    if(!force && key === 'recipe-box-snapshot' && now - snapLastAt < 120000 && snapLastCount === state.recipes.length) return;
    var snap = { at: now, reason: reason || '', recipes: state.recipes.map(slimRecipeForSnapshot), pantry: state.pantry, shopping: state.shopping, collections: (state.settings && state.settings.collections) || [] };
    localStorage.setItem(key, JSON.stringify(snap));
    if(key === 'recipe-box-snapshot'){ snapLastAt = now; snapLastCount = state.recipes.length; }
  }catch(e){ /* storage full or blocked - the safety copy is a bonus */ }
}
function readSnapshots(){
  var out = [];
  ['recipe-box-rescue', 'recipe-box-snapshot'].forEach(function(k){
    try{ var j = JSON.parse(localStorage.getItem(k) || 'null'); if(j && j.recipes && j.recipes.length) out.push(j); }catch(e){}
  });
  return out;
}
function missingFromSnapshots(){
  var have = {}, miss = {}, list = [];
  state.recipes.forEach(function(r){ have[r.id] = true; });
  readSnapshots().forEach(function(sn){ sn.recipes.forEach(function(r){ if(r && r.id && !have[r.id] && !miss[r.id]){ miss[r.id] = true; list.push(r); } }); });
  return list;
}
function restoreFromSnapshots(){
  var list = missingFromSnapshots();
  list.forEach(function(r){ r.makePhotos = r.makePhotos || []; r.tags = r.tags || []; delete r.deleted; });
  state.recipes = list.concat(state.recipes);
  var cols = (state.settings.collections = state.settings.collections || []), haveC = {};
  cols.forEach(function(c){ haveC[c.id] = true; });
  readSnapshots().forEach(function(sn){ (sn.collections || []).forEach(function(c){ if(c && !haveC[c.id]){ cols.push(c); haveC[c.id] = true; } }); });
  /* tell the sync that these are new again so they upload afresh, even if another device had marked them deleted */
  list.forEach(function(r){ if(state.syncMeta){ delete state.syncMeta.hashes[r.id]; delete state.syncMeta.deleted[r.id]; r.updatedAt = Date.now(); } });
  saveState();
  return list.length;
}
function renderOfflineBlock(){
  var line;
  if(offlineState.ready) line = '<strong style="color:var(--basil-dark);">\u2713 Ready to use offline.</strong> This page is saved on this device, so it opens without a connection. Your recipes are always kept on the device too. (Importing with AI, sync and sharing need a connection.)';
  else if(!offlineState.supported) line = 'Offline use needs the app to be opened from its web address (https), not from a downloaded file, and not in a private window.';
  else line = 'Setting up offline use\u2026 open the app once while online and keep this page open for a moment. If this doesn\u2019t change, make sure <code>sw.js</code> sits next to <code>index.html</code> on your site' + (offlineState.error ? ' (' + esc(offlineState.error.slice(0, 80)) + ')' : '') + '.';
  var tools = ui.photoToolsMsg ? '<p style="font-size:12px;margin:8px 0 0;">' + ui.photoToolsMsg + '</p>' : '';
  return '<div class="card-block"><h4>Offline</h4><p style="font-size:13px;margin-top:-4px;">' + line + '</p>' +
    '<p style="font-size:12px;color:var(--ink-soft);margin:8px 0 6px;">Reading recipes from photos downloads some tools the first time (about 15 MB). Get them now, while you\u2019re online, so photo import works offline later.</p>' +
    '<button class="btn btn-ghost btn-sm" id="photo-tools-btn"' + (ui.photoToolsBusy ? ' disabled' : '') + '>' + (ui.photoToolsBusy ? 'Downloading\u2026' : 'Download photo-reading tools') + '</button>' + tools + '</div>';
}
function renderRecoverBlock(){
  var miss = missingFromSnapshots();
  if(!miss.length) return '';
  var snaps = readSnapshots(), when = snaps.length ? new Date(Math.max.apply(null, snaps.map(function(x){ return x.at; }))).toLocaleString() : '';
  return '<div class="card-block"><h4>Recover recipes</h4><p style="font-size:13px;margin-top:-4px;">This device kept a safety copy (' + esc(when) + ') that has <strong>' + miss.length + '</strong> recipe' + (miss.length === 1 ? '' : 's') + ' your book doesn\u2019t have now. Restore them and they\u2019ll sync back to your account.</p>' +
    '<button class="btn btn-primary" id="recover-btn">Restore ' + miss.length + ' recipe' + (miss.length === 1 ? '' : 's') + '</button></div>';
}

function saveState(skipSync){
  if(ui.tab === 'book') bkTouch();
  takeSnapshot('recipe-box-snapshot', 'auto', false);
  if(hasCloudStorage()){
    Promise.race([
      window.storage.set('app-state', JSON.stringify(state), false).then(function(r){ return !!r; }),
      timeout(4000).then(function(){ return false; })
    ]).catch(function(){ return false; }).then(function(ok){
      ui.saveError = !ok;
      render();
    });
  } else {
    try{
      localStorage.setItem('recipe-box-state', JSON.stringify(state));
      ui.saveError = false;
    }catch(e){
      ui.saveError = true;
    }
    render();
  }
  if(skipSync !== true) scheduleSyncPush();
}

/* ---------- Firebase sync (Cloud Firestore + email/password sign-in) ---------- */
var FIREBASE_VERSION = "10.14.1";
/* Web config for the Recipe Box Firebase project. This is identifying info, not a secret:
   access is protected by sign-in plus the Firestore security rules, not by hiding these values. */
var FIREBASE_CONFIG = {
  apiKey: "AIzaSyCqYl0Tqx4dFInAs6jjaR2LJEmWXM3P-3M",
  authDomain: "recipe-box-ca280.firebaseapp.com",
  projectId: "recipe-box-ca280",
  storageBucket: "recipe-box-ca280.firebasestorage.app",
  messagingSenderId: "69762239651",
  appId: "1:69762239651:web:a9f39cf889e518b45ac316"
};
var FIRESTORE_RULES = [
  "rules_version = '2';",
  "service cloud.firestore {",
  "  match /databases/{database}/documents {",
  "    match /users/{userId}/{document=**} {",
  "      allow read, write: if request.auth != null && request.auth.uid == userId;",
  "    }",
  "    match /books/{bookId} {",
  "      allow get: if true;",
  "      allow create: if request.auth != null && request.resource.data.owner == request.auth.uid;",
  "      allow update, delete: if request.auth != null && resource.data.owner == request.auth.uid;",
  "      match /img/{imgId} {",
  "        allow get: if true;",
  "        allow write: if request.auth != null && get(/databases/$(database)/documents/books/$(bookId)).data.owner == request.auth.uid;",
  "      }",
  "    }",
  "    match /shares/{shareId} {",
  "      allow get: if request.auth != null;",
  "      allow create: if request.auth != null && request.resource.data.owner == request.auth.uid;",
  "      allow update, delete: if request.auth != null && resource.data.owner == request.auth.uid;",
  "    }",
  "  }",
  "}"
].join("\n");

var sync = {
  status: "off",   /* off | loading | signedout | syncing | synced | error */
  error: "", user: null, lastSync: 0, trimmed: false,
  db: null, auth: null, unsubs: [],
  gotRecipes: false, gotMeta: false, ready: false,
  pushing: false, pushAgain: false, timer: null
};

function freshSyncMeta(){
  return { uid: null, hashes: {}, deleted: {}, metaHash: null, metaUpdatedAt: 0, metaSynced: false };
}

/* makes sure older saved data (from before sync existed) has every field the app now expects */
function normalizeState(){
  if(!state || typeof state !== 'object') state = {};
  if(!Array.isArray(state.recipes)) state.recipes = [];
  if(!Array.isArray(state.pantry)) state.pantry = [];
  if(!Array.isArray(state.shopping)) state.shopping = [];
  if(!state.settings || typeof state.settings !== 'object') state.settings = {};
  var defaults = { units: "metric", layout: "detailed", showQuantities: false, detailLevel: "detailed" };
  Object.keys(defaults).forEach(function(k){ if(state.settings[k] === undefined) state.settings[k] = defaults[k]; });
  if(!state.settings.apiConfig) state.settings.apiConfig = { enabled: false, provider: "anthropic", apiKey: "", model: "" };
  if(state.settings.firebaseConfig === undefined) state.settings.firebaseConfig = null;
  if(!Array.isArray(state.settings.collections)) state.settings.collections = [];
  (function(){
    /* every fresh open starts on the chosen start view (All unless changed in Settings) */
    state.settings.recipeView = state.settings.startView || 'all';
    var v = state.settings.recipeView, ok = v === 'all' || v === 'new' || v === 'repertoire' || v === 'box' ||
      (typeof v === 'string' && v.indexOf('c:') === 0 && state.settings.collections.some(function(c){ return c.id === v.slice(2); }));
    if(!ok){ state.settings.recipeView = 'all'; if(state.settings.startView) state.settings.startView = 'all'; }
  })();
  bookCfg();
  var m = state.syncMeta;
  if(!m || typeof m !== 'object'){ state.syncMeta = freshSyncMeta(); m = state.syncMeta; }
  if(!m.hashes) m.hashes = {};
  if(!m.deleted) m.deleted = {};
  if(m.metaHash === undefined) m.metaHash = null;
  if(!m.metaUpdatedAt) m.metaUpdatedAt = 0;
  if(m.uid === undefined) m.uid = null;
  m.metaSynced = !!m.metaSynced;
}

function syncConfig(){ return FIREBASE_CONFIG; }
function syncIsActive(){ return !!(sync.user && sync.db); }

function hashString(str){
  var h = 5381;
  for(var i = 0; i < str.length; i++){ h = (((h << 5) + h) ^ str.charCodeAt(i)) | 0; }
  return str.length + ":" + (h >>> 0).toString(36);
}
function coreOf(r){
  return JSON.stringify({ t: r.title, i: r.ingredients, s: r.steps, g: r.tags || [] });
}
function snapshotOriginal(r){
  if(r.original) return false;
  r.original = JSON.parse(JSON.stringify({ title: r.title, ingredients: r.ingredients, steps: r.steps, tags: r.tags || [], savedAt: Date.now() }));
  return true;
}
function dropOriginalIfUnchanged(r, madeNow, before){
  if(madeNow && coreOf(r) === before) delete r.original;
}
function recipeHash(r){
  var c = {};
  Object.keys(r).forEach(function(k){ if(k !== 'updatedAt') c[k] = r[k]; });
  return hashString(JSON.stringify(c));
}
function syncableSettings(){
  var s = {};
  Object.keys(state.settings).forEach(function(k){
    if(k !== 'apiConfig' && k !== 'firebaseConfig' && k !== 'recipeView' && k !== 'syncApiKey') s[k] = state.settings[k];   /* the view you're looking at stays on this device */
  });
  return s;
}
function metaPayload(){ return { pantry: state.pantry, shopping: state.shopping, settings: syncableSettings() }; }
function currentMetaHash(){ return hashString(JSON.stringify(metaPayload())); }

function indexOfRecipe(id){
  for(var i = 0; i < state.recipes.length; i++){ if(state.recipes[i].id === id) return i; }
  return -1;
}

function friendlySyncError(err){
  var code = err && err.code ? String(err.code) : "";
  var map = {
    "auth/invalid-credential": "Wrong email or password.",
    "auth/wrong-password": "Wrong email or password.",
    "auth/user-not-found": "No account with that email yet — use “Create account”.",
    "auth/email-already-in-use": "An account with that email already exists — use “Sign in”.",
    "auth/weak-password": "Password needs at least 6 characters.",
    "auth/invalid-email": "That doesn’t look like a valid email address.",
    "auth/operation-not-allowed": "Email/password sign-in isn’t switched on in your Firebase project (Authentication → Sign-in method).",
    "auth/network-request-failed": "Couldn’t reach Firebase — check your connection.",
    "auth/too-many-requests": "Too many attempts — wait a few minutes and try again.",
    "auth/invalid-api-key": "That API key isn’t valid for a Firebase project. Re-copy the config from Project settings.",
    "auth/api-key-not-valid": "That API key isn’t valid for a Firebase project. Re-copy the config from Project settings.",
    "permission-denied": "Firebase refused access — check the security rules were published (see the setup steps).",
    "unavailable": "Couldn’t reach Firebase right now — it will retry when you’re back online."
  };
  if(map[code]) return map[code];
  return (err && err.message) ? err.message : "Something went wrong with sync.";
}

var firebaseSdkPromise = null;
var FIREBASE_LEGACY_VERSION = "8.10.1";   /* plain-ES5 build: works on old iPads/iPhones (iOS 9\u201310) */
function firebaseReady(){ return !!(window.firebase && window.firebase.initializeApp && window.firebase.auth && window.firebase.firestore); }
function loadFirebaseSdk(){
  if(firebaseReady()) return Promise.resolve();
  if(firebaseSdkPromise) return firebaseSdkPromise;
  function load(base, file){
    return new Promise(function(resolve, reject){
      var s = document.createElement('script');
      s.src = base + file;
      s.onload = function(){ resolve(); };
      s.onerror = function(){ reject(new Error("Couldn\u2019t load Firebase from Google\u2019s servers. You may be offline, or this page is running somewhere that only allows approved sites (like Claude\u2019s preview). Open Recipe Box from its web address instead.")); };
      document.head.appendChild(s);
    });
  }
  function tryVersion(ver, files){
    var base = "https://www.gstatic.com/firebasejs/" + ver + "/";
    return load(base, files[0]).then(function(){
      return Promise.all([load(base, files[1]), load(base, files[2])]);
    }).then(function(){
      if(!firebaseReady()) throw new Error("This browser couldn\u2019t run the sync library.");
    });
  }
  var modern = ["firebase-app-compat.js", "firebase-auth-compat.js", "firebase-firestore-compat.js"];
  var legacy = ["firebase-app.js", "firebase-auth.js", "firebase-firestore.js"];
  var preferLegacy = false;
  try{ preferLegacy = localStorage.getItem('recipe-box-fb-legacy') === '1'; }catch(e){}
  function useLegacy(){
    try{ window.firebase = undefined; }catch(e){}
    return tryVersion(FIREBASE_LEGACY_VERSION, legacy).then(function(){
      try{ localStorage.setItem('recipe-box-fb-legacy', '1'); }catch(e){}
    });
  }
  /* Newer browsers use the current library; if it can't run (older Safari on iOS 9\u201310 loads it but it
     silently fails to start), fall back to the older ES5 build and remember that for next time. */
  firebaseSdkPromise = (preferLegacy ? useLegacy() : tryVersion(FIREBASE_VERSION, modern).catch(useLegacy))
    .catch(function(e){ firebaseSdkPromise = null; throw e; });
  return firebaseSdkPromise;
}

function deleteAllFirebaseApps(){
  if(!(window.firebase && window.firebase.apps)) return Promise.resolve();
  return Promise.all(Array.prototype.slice.call(window.firebase.apps).map(function(a){ return a.delete(); }));
}

function setSyncError(err){
  sync.status = "error";
  sync.error = friendlySyncError(err);
  render();
}

function stopSyncListeners(){
  sync.unsubs.forEach(function(fn){ try{ fn(); }catch(e){} });
  sync.unsubs = [];
  sync.gotRecipes = false; sync.gotMeta = false; sync.ready = false;
  clearTimeout(sync.timer);
}

function initSync(){
  var cfg = syncConfig();
  stopSyncListeners();
  sync.user = null; sync.auth = null; sync.db = null;
  if(!cfg){ sync.status = "off"; render(); return Promise.resolve(); }
  sync.status = "loading"; sync.error = "";
  render();
  return Promise.race([
    loadFirebaseSdk(),
    timeout(15000).then(function(){ throw new Error("Firebase is taking too long to load. Check your connection and try again."); })
  ]).then(function(){
    return deleteAllFirebaseApps();
  }).then(function(){
    window.firebase.initializeApp(cfg);
    sync.auth = window.firebase.auth();
    sync.db = window.firebase.firestore();
    sync.auth.onAuthStateChanged(function(user){
      stopSyncListeners();
      sync.user = user || null;
      if(user){
        if(state.syncMeta.uid !== user.uid){
          if(state.syncMeta.uid){
            /* a different account is signing in on this device: don't mix the previous account's data in - but keep a copy first */
            takeSnapshot('recipe-box-rescue', 'before account switch', true);
            var keepApi = state.settings.apiConfig;
            state.recipes = []; state.shopping = [];
            state.pantry = PANTRY_STAPLES.map(function(name){ return { id: uid(), name: name }; });
            state.settings = { units: "metric", layout: "detailed", showQuantities: false, detailLevel: "detailed", apiConfig: keepApi, firebaseConfig: null };
          }
          /* first ever sign-in keeps whatever is already on this device and uploads it */
          state.syncMeta = freshSyncMeta();
          state.syncMeta.uid = user.uid;
          saveState(true);
        }
        sync.status = "syncing";
        startSyncListeners();
      } else {
        sync.status = "signedout";
        ui.showAdd = false; ui.openRecipeId = null; ui.tab = "recipes"; ui.editingRecipeId = null;
      }
      render();
    }, setSyncError);
  }).catch(setSyncError);
}

function userRef(){ return sync.db.collection('users').doc(sync.user.uid); }
function recipesRef(){ return userRef().collection('recipes'); }
/* optional: the AI key can be kept in the account too (plain, behind the owner-only rules) - only if the person ticks the box */
function apiRef(){ return userRef().collection('meta').doc('api'); }
function pushApiKeyToCloud(){
  if(!syncIsActive() || !state.settings.syncApiKey) return Promise.resolve(false);
  var a = state.settings.apiConfig || {};
  if(!a.apiKey) return Promise.resolve(false);
  return apiRef().set({ enabled: !!a.enabled, provider: a.provider || 'anthropic', apiKey: a.apiKey, model: a.model || '', updatedAt: Date.now() }).then(function(){ return true; });
}
function removeApiKeyFromCloud(){
  if(!syncIsActive()) return Promise.resolve(false);
  return apiRef().delete().then(function(){ return true; });
}
function pullApiKeyFromCloud(){
  if(!syncIsActive()) return;
  apiRef().get().then(function(doc){
    if(!doc.exists) return;
    var d = doc.data() || {}, a = state.settings.apiConfig || {};
    if(!a.apiKey && d.apiKey){
      state.settings.apiConfig = { enabled: d.enabled !== false, provider: d.provider || 'anthropic', apiKey: d.apiKey, model: d.model || '' };
      state.settings.syncApiKey = true;
      ui.apiDraft = null;
      saveState(true); render();
    } else if(a.apiKey && !state.settings.syncApiKey){
      /* a copy exists in the account but this device didn't opt in: just show the box as ticked so it's easy to remove */
      state.settings.syncApiKey = true; saveState(true); render();
    }
  }).catch(function(){ /* optional extra - ignore */ });
}
function metaRef(){ return userRef().collection('meta').doc('state'); }

function startSyncListeners(){
  sync.unsubs.push(recipesRef().onSnapshot({ includeMetadataChanges: true }, function(snap){
    try{ applyRemoteRecipes(snap); }catch(e){ setSyncError(e); return; }
    if(!snap.metadata.fromCache) sync.gotRecipes = true;
    maybeSyncReady();
  }, setSyncError));
  sync.unsubs.push(metaRef().onSnapshot({ includeMetadataChanges: true }, function(doc){
    if(doc.metadata.hasPendingWrites) return;
    var changed = false;
    var unknownYet = doc.metadata.fromCache && !doc.exists;
    if(!unknownYet){
      try{ changed = applyRemoteMeta(doc); }catch(e){ setSyncError(e); return; }
      sync.gotMeta = true;
    }
    if(changed) saveState(true);
    maybeSyncReady();
  }, setSyncError));
}

/* push only starts once we've seen what's already in the cloud, so a fresh device can never overwrite newer cloud data */
function maybeSyncReady(){
  if(sync.ready || !sync.gotRecipes || !sync.gotMeta) return;
  sync.ready = true;
  pushChanges();
  pullApiKeyFromCloud();
  if(ui.pendingShare) render();
  resolveShareId();
}

function applyRemoteRecipes(snap){
  var meta = state.syncMeta, changed = false, needsPush = false;
  snap.docChanges().forEach(function(change){
    if(change.type === 'removed') return;
    if(change.doc.metadata && change.doc.metadata.hasPendingWrites) return;
    var id = change.doc.id;
    var data = change.doc.data() || {};
    var idx = indexOfRecipe(id);
    var local = idx > -1 ? state.recipes[idx] : null;
    var remoteTs = data.updatedAt || 0;
    var localDirty = !!local && meta.hashes[id] !== recipeHash(local);

    if(data.deleted){
      if(!local){ meta.deleted[id] = Math.max(meta.deleted[id] || 0, remoteTs); return; }
      if(localDirty || (local.updatedAt || 0) > remoteTs){
        /* edited here after it was deleted elsewhere: keep it and push it back up */
        delete meta.hashes[id]; needsPush = true; return;
      }
      state.recipes.splice(idx, 1);
      delete meta.hashes[id];
      meta.deleted[id] = remoteTs;
      if(ui.openRecipeId === id) ui.openRecipeId = null;
      changed = true;
      return;
    }

    if(localDirty){ needsPush = true; return; }                       /* unsent local edits win */
    if(local && (local.updatedAt || 0) >= remoteTs) return;            /* already have this version */
    if(!local && (meta.deleted[id] || 0) >= remoteTs) return;          /* deleted here more recently */
    var rec = data;
    delete rec.deleted;
    rec.id = id;
    if(local) state.recipes[idx] = rec; else state.recipes.push(rec);
    meta.hashes[id] = recipeHash(rec);
    delete meta.deleted[id];
    changed = true;
  });
  if(changed){
    state.recipes.sort(function(a, b){ return (b.createdAt || 0) - (a.createdAt || 0); });
    saveState(true);
  }
  if(needsPush) scheduleSyncPush();
}

/* returns true if local data changed */
function applyRemoteMeta(doc){
  var meta = state.syncMeta;
  if(!doc.exists){ meta.metaSynced = true; return false; }
  var data = doc.data() || {};
  var remoteTs = data.updatedAt || 0;

  if(!meta.metaSynced){
    /* first time this device meets the cloud copy: merge, don't overwrite */
    var names = {};
    state.pantry.forEach(function(p){ names[String(p.name).toLowerCase()] = true; });
    (data.pantry || []).forEach(function(p){
      var key = String(p.name).toLowerCase();
      if(!names[key]){ state.pantry.push(p); names[key] = true; }
    });
    var ids = {};
    state.shopping.forEach(function(s){ ids[s.id] = true; });
    (data.shopping || []).forEach(function(s){ if(!ids[s.id]){ state.shopping.push(s); ids[s.id] = true; } });
    Object.keys(data.settings || {}).forEach(function(k){
      if(k !== 'apiConfig' && k !== 'firebaseConfig' && k !== 'recipeView' && k !== 'syncApiKey') state.settings[k] = data.settings[k];
    });
    meta.metaSynced = true;
    meta.metaHash = null;               /* forces the merged result to be pushed */
    return true;
  }

  if(meta.metaHash !== currentMetaHash()) return false;   /* unsent local changes win */
  if(remoteTs <= (meta.metaUpdatedAt || 0)) return false; /* nothing newer */
  state.pantry = data.pantry || [];
  state.shopping = data.shopping || [];
  Object.keys(data.settings || {}).forEach(function(k){
    if(k !== 'apiConfig' && k !== 'firebaseConfig' && k !== 'recipeView' && k !== 'syncApiKey') state.settings[k] = data.settings[k];
  });
  meta.metaUpdatedAt = remoteTs;
  meta.metaHash = currentMetaHash();
  return true;
}

function scheduleSyncPush(){
  if(!syncIsActive() || !sync.ready) return;
  clearTimeout(sync.timer);
  sync.timer = setTimeout(pushChanges, 1200);
}

/* Firestore documents max out at 1 MiB, so trim the oldest "my make" photos if a recipe is too big to sync whole */
function recipeToRemote(r){
  var copy = JSON.parse(JSON.stringify(r));
  copy.deleted = false;
  var LIMIT = 900000;
  while(JSON.stringify(copy).length > LIMIT && copy.makePhotos && copy.makePhotos.length){
    copy.makePhotos.shift(); sync.trimmed = true;
  }
  if(JSON.stringify(copy).length > LIMIT && copy.cover && String(copy.cover).indexOf('data:') === 0){
    copy.cover = null; sync.trimmed = true;
  }
  return copy;
}

function pushChanges(){
  if(!syncIsActive() || !sync.ready) return Promise.resolve();
  if(sync.pushing){ sync.pushAgain = true; return Promise.resolve(); }
  sync.pushing = true;
  var meta = state.syncMeta;
  var now = Date.now();
  var ops = [];
  var currentIds = {};

  state.recipes.forEach(function(r){
    currentIds[r.id] = true;
    var h = recipeHash(r);
    if(meta.hashes[r.id] !== h){
      r.updatedAt = now;
      ops.push({ ref: recipesRef().doc(r.id), data: recipeToRemote(r),
        after: function(){ meta.hashes[r.id] = h; delete meta.deleted[r.id]; } });
    }
  });
  Object.keys(meta.hashes).forEach(function(id){
    if(!currentIds[id]){
      ops.push({ ref: recipesRef().doc(id), data: { deleted: true, updatedAt: now },
        after: function(){ delete meta.hashes[id]; meta.deleted[id] = now; } });
    }
  });
  var mh = currentMetaHash();
  if(meta.metaHash !== mh){
    var payload = metaPayload();
    payload.updatedAt = now;
    ops.push({ ref: metaRef(), data: JSON.parse(JSON.stringify(payload)),
      after: function(){ meta.metaHash = mh; meta.metaUpdatedAt = now; } });
  }

  if(!ops.length){
    sync.pushing = false;
    if(sync.status !== "synced"){ sync.status = "synced"; sync.error = ""; sync.lastSync = Date.now(); render(); }
    return Promise.resolve();
  }

  sync.status = "syncing";
  render();
  var chain = Promise.resolve();
  for(var i = 0; i < ops.length; i += 400){
    (function(chunk){
      chain = chain.then(function(){
        var batch = sync.db.batch();
        chunk.forEach(function(op){ batch.set(op.ref, op.data); });
        return batch.commit().then(function(){ chunk.forEach(function(op){ op.after(); }); });
      });
    })(ops.slice(i, i + 400));
  }
  return chain.then(function(){
    sync.status = "synced"; sync.error = ""; sync.lastSync = Date.now();
  }).catch(function(err){
    sync.status = "error"; sync.error = friendlySyncError(err);
  }).then(function(){
    sync.pushing = false;
    saveState(true);
    if(sync.pushAgain){ sync.pushAgain = false; scheduleSyncPush(); }
  });
}

function syncChipHtml(){
  if(!sync.user) return '';
  var labels = {
    loading: ['Connecting…', 'busy'], signedout: ['Sync: sign in', ''], syncing: ['Syncing…', 'busy'],
    synced: ['Synced', 'ok'], error: ['Sync problem', 'err'], off: ['', '']
  };
  var l = labels[sync.status] || ['', ''];
  return '<button class="sync-chip ' + l[1] + '" id="sync-chip-btn" title="Open sync settings">' + l[0] + '</button>';
}

function ensureSyncDraft(){
  if(!ui.syncDraft) ui.syncDraft = { email: "", password: "", error: "", info: "", busy: false, mode: "signin" };
  return ui.syncDraft;
}

/* everything the person sees until they are signed in */
function renderLoginScreen(){
  var sd = ensureSyncDraft();
  var html = '<div class="login-wrap"><div class="login-card">';
  html += '<div class="brand" style="margin-bottom:18px;"><div class="mark">RB</div><div><h1>Recipe Box</h1><p>your recipes, your way</p></div></div>';
  html += '<h3 class="login-title">Sign in to sync across devices</h3>';
  if(ui.pendingShareId && !ui.pendingShare) html += '<div class="notice" style="margin-bottom:10px;">A recipe was shared with you \u2014 sign in or create an account and you\u2019ll be offered it straight away.</div>';
  if(ui.pendingShare) html += '<div class="notice" style="margin-bottom:10px;">A recipe (\u201c' + esc(ui.pendingShare.recipe.title) + '\u201d) was shared with you \u2014 sign in or create an account and you\u2019ll be offered it straight away.</div>';
  if(sync.status === "loading" || sync.status === "off"){
    html += '<div class="status-line"><span class="spinner"></span> Checking sign-in…</div>';
  } else if(sync.auth){
    html += '<p style="font-size:13px;color:var(--ink-soft);margin-top:-6px;">Your recipes, pantry and shopping list follow you to every device you sign in on.</p>';
    var creating = sd.mode === 'create';
    html += '<form id="sync-form" method="post" action="#" novalidate>';
    html += '<div class="field-group"><label class="field" for="sync-email">Email</label><input type="email" id="sync-email" name="email" autocomplete="username" inputmode="email" autocapitalize="off" autocorrect="off" spellcheck="false" value="' + esc(sd.email) + '"></div>';
    html += '<div class="field-group"><label class="field" for="sync-password">' + (creating ? 'Choose a password' : 'Password') + '</label><input type="password" id="sync-password" name="password" autocomplete="' + (creating ? 'new-password' : 'current-password') + '" value="' + esc(sd.password) + '"></div>';
    if(sd.error) html += '<p class="error-line">' + esc(sd.error) + '</p>';
    if(sd.info) html += '<p style="font-size:12px;color:var(--basil-dark);">' + esc(sd.info) + '</p>';
    if(creating) html += '<button type="submit" class="btn btn-accent" id="sync-create-btn" style="width:100%;" ' + (sd.busy ? 'disabled' : '') + '>Create account</button>';
    else html += '<button type="submit" class="btn btn-primary" id="sync-signin-btn" style="width:100%;" ' + (sd.busy ? 'disabled' : '') + '>Sign in</button>';
    html += '</form>';
    html += '<p style="margin:14px 0 0;font-size:13px;color:var(--ink-soft);">' + (creating ? 'Already have an account? ' : 'New here? ') + '<button type="button" class="back-link" id="sync-mode-btn" style="margin:0;text-decoration:underline;font-size:13px;" ' + (sd.busy ? 'disabled' : '') + '>' + (creating ? 'Sign in' : 'Create an account') + '</button></p>';
    if(!creating) html += '<p style="margin:8px 0 0;"><button type="button" class="back-link" id="sync-reset-btn" style="margin:0;" ' + (sd.busy ? 'disabled' : '') + '>Forgot password?</button></p>';
    html += '<p style="margin:12px 0 0;font-size:11px;color:var(--ink-soft);">Tip: on iPhone, iPad and Mac, let Safari save the password to iCloud Keychain (or your password manager) and next time you can sign in with Face ID / Touch ID \u2014 no typing.</p>';
  } else {
    html += '<div class="notice err">' + esc(sync.error || 'Couldn’t connect.') + '</div>';
    html += '<p style="font-size:12px;color:var(--ink-soft);">Recipe Box needs a connection, and needs to be opened from its web address rather than as a downloaded file.</p>';
    html += '<button class="btn btn-primary" id="sync-retry-btn">Try again</button>';
  }
  html += '</div></div>';
  return html;
}

/* Settings card shown once signed in */
function renderSyncSettingsBlock(){
  var html = '<div class="card-block"><h4>Account &amp; sync</h4>';
  var when = sync.lastSync ? new Date(sync.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  html += '<p style="font-size:13px;margin-top:-4px;">Signed in as <strong>' + esc((sync.user && sync.user.email) || 'your account') + '</strong>. Your recipes, photos, pantry, shopping list and display settings sync live across every device you sign in on. Your AI API key is never synced.</p>';
  if(sync.status === "syncing") html += '<div class="status-line"><span class="spinner"></span> Syncing…</div>';
  else if(sync.status === "synced") html += '<p style="font-size:12px;color:var(--basil-dark);margin:4px 0;">Up to date' + (when ? ' · last synced ' + esc(when) : '') + '</p>';
  if(sync.status === "error") html += '<div class="notice err">' + esc(sync.error) + '</div>';
  if(sync.trimmed) html += '<div class="notice">Some very large photos were too big to sync whole, so older “my make” photos on those recipes stay on this device only.</div>';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">';
  html += '<button class="btn btn-primary btn-sm" id="sync-now-btn">Sync now</button>';
  html += '<button class="btn btn-ghost btn-sm" id="sync-signout-btn">Sign out</button>';
  html += '</div>';
  html += '<p style="font-size:11px;color:var(--ink-soft);margin-top:10px;">Sync isn’t a backup — keep downloading one now and then. Signing in to a different account on this device clears this device’s copy first, so accounts never mix.</p>';
  html += '<details class="setup" style="margin-top:12px;"><summary>One-time Firebase setup notes</summary>';
  html += '<ol><li>Authentication → Sign-in method: <strong>Email/Password</strong> switched on.</li>';
  html += '<li>Firestore Database created (the Storage tab isn’t used).</li>';
  html += '<li>Firestore → Rules → publish exactly this (the <code>shares</code> part is what makes short share links work):</li></ol>';
  html += '<pre class="rules">' + esc(FIRESTORE_RULES) + '</pre></details>';
  html += '</div>';
  return html;
}

function attachSyncHandlers(){
  var sd = ensureSyncDraft();
  var emailEl = document.getElementById('sync-email');
  var passEl = document.getElementById('sync-password');
  if(emailEl) emailEl.oninput = function(){ sd.email = emailEl.value; };
  if(passEl) passEl.oninput = function(){ sd.password = passEl.value; };
  var formEl = document.getElementById('sync-form');
  if(formEl) formEl.onsubmit = function(e){ e.preventDefault(); runAuth(sd.mode === 'create' ? 'create' : 'signin'); return false; };
  var modeBtn = document.getElementById('sync-mode-btn');
  if(modeBtn) modeBtn.onclick = function(){
    if(emailEl) sd.email = emailEl.value.trim();
    if(passEl) sd.password = passEl.value;
    sd.mode = sd.mode === 'create' ? 'signin' : 'create'; sd.error = ""; sd.info = ""; render();
  };

  function runAuth(kind){
    if(emailEl) sd.email = emailEl.value.trim();
    if(passEl) sd.password = passEl.value;
    if(!sd.email || !sd.password){ sd.error = "Enter your email and password."; sd.info = ""; render(); return; }
    if(!sync.auth){ sd.error = "Not connected yet — try again in a moment."; render(); return; }
    sd.busy = true; sd.error = ""; sd.info = "";
    render();
    var p = (kind === 'create')
      ? sync.auth.createUserWithEmailAndPassword(sd.email, sd.password)
      : sync.auth.signInWithEmailAndPassword(sd.email, sd.password);
    p.then(function(){ sd.password = ""; sd.mode = "signin"; }).catch(function(err){ sd.error = friendlySyncError(err); }).then(function(){
      sd.busy = false; render();
    });
  }
  var resetBtn = document.getElementById('sync-reset-btn');
  if(resetBtn) resetBtn.onclick = function(){
    if(emailEl) sd.email = emailEl.value.trim();
    if(!sd.email){ sd.error = "Enter your email first, then press Forgot password."; sd.info = ""; render(); return; }
    sd.busy = true; sd.error = ""; sd.info = ""; render();
    sync.auth.sendPasswordResetEmail(sd.email).then(function(){
      sd.info = "Password reset email sent — check your inbox (and spam).";
    }).catch(function(err){ sd.error = friendlySyncError(err); }).then(function(){ sd.busy = false; render(); });
  };

  var nowBtn = document.getElementById('sync-now-btn');
  if(nowBtn) nowBtn.onclick = function(){ pushChanges(); };
  var retryBtn = document.getElementById('sync-retry-btn');
  if(retryBtn) retryBtn.onclick = function(){ initSync(); };
  ['sync-signout-btn'].forEach(function(id){
    var b = document.getElementById(id);
    if(b) b.onclick = function(){ if(sync.auth) sync.auth.signOut().catch(function(err){ setSyncError(err); }); };
  });
}

/* ---------- focus-preserving re-render ---------- */
function withFocusPreserved(fn){
  var ovBefore = document.querySelector('.overlay');
  var ovScroll = ovBefore ? ovBefore.scrollTop : 0, ovKey = ovBefore ? ovBefore.id : null;
  var active = document.activeElement;
  var id = active && active.id;
  var selStart, selEnd;
  if(id && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')){
    try{ selStart = active.selectionStart; selEnd = active.selectionEnd; }catch(e){}
  }
  fn();
  if(ovKey !== null){
    var ovAfter = document.querySelector('.overlay');
    if(ovAfter && ovAfter.id === ovKey) ovAfter.scrollTop = ovScroll;
  }
  if(id){
    var el = document.getElementById(id);
    if(el){
      el.focus();
      if(selStart !== undefined){
        try{ el.setSelectionRange(selStart, selEnd); }catch(e){}
      }
    }
  }
}

/* ---------- background AI job note ---------- */
function trackAiJob(){
  var d = ui.draft, running = !!(d && d.loading);
  if(running && !ui.jobRunning){ ui.jobRunning = true; ui.jobStart = Date.now(); ui.jobDone = null; }
  if(!running && ui.jobRunning){
    ui.jobRunning = false;
    var got = !!(d && d.mode === 'manual' && ((d.title || '') || (d.ingredients || []).some(function(i){ return i && i.name; })));
    ui.jobDone = { ok: got, at: Date.now() };
  }
  if(ui.showAdd && !running) ui.jobDone = null;
}
function renderAiPill(){
  if(ui.showAdd || ui.bookView) return '';
  if(ui.jobRunning){
    return '<div class="ai-pill" id="ai-pill" role="status"><span class="spinner"></span><div class="ai-pill-text"><strong>Working on your recipe\u2026</strong> <span id="ai-pill-time">' + Math.round((Date.now() - ui.jobStart) / 1000) + 's</span><div class="ai-attempt-note">' + esc(aiStatus.note || '') + '</div></div><button class="btn btn-ghost btn-sm" id="ai-pill-open">Open</button></div>';
  }
  if(ui.jobDone){
    return '<div class="ai-pill ' + (ui.jobDone.ok ? 'ok' : 'bad') + '" id="ai-pill" role="status"><div class="ai-pill-text"><strong>' + (ui.jobDone.ok ? '\u2713 Your recipe is ready' : 'That didn\u2019t finish') + '</strong><div>' + (ui.jobDone.ok ? 'Tap Review to check it and save.' : 'Tap See why for details, then try again \u2014 free AI is sometimes at capacity.') + '</div></div><button class="btn btn-primary btn-sm" id="ai-pill-open">' + (ui.jobDone.ok ? 'Review' : 'See why') + '</button><button class="btn btn-ghost btn-sm" id="ai-pill-x" aria-label="Dismiss">&times;</button></div>';
  }
  return '';
}
setInterval(function(){
  var el = document.getElementById('ai-pill-time');
  if(el && ui.jobRunning) el.textContent = Math.round((Date.now() - ui.jobStart) / 1000) + 's';
}, 1000);
function attachAiPillHandlers(){
  var open = document.getElementById('ai-pill-open');
  if(open) open.onclick = function(){ ui.showAdd = true; ui.jobDone = null; render(); };
  var x = document.getElementById('ai-pill-x');
  if(x) x.onclick = function(){ ui.jobDone = null; render(); };
}

function render(){
  try{
    trackAiJob();
    withFocusPreserved(function(){
      root.innerHTML = renderApp();
      attachHandlers();
    });
    if(ui.loaded) root.setAttribute('data-ready', '1');
  }catch(err){
    showFatalError(err);
  }
}

function showFatalError(err){
  var msg = (err && err.message) ? err.message : String(err);
  var stack = (err && err.stack) ? err.stack : "";
  root.innerHTML = '<div style="padding:24px;font-family:ui-monospace,monospace;white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.5;">' +
    '<strong>Recipe Box hit an error and couldn\'t load.</strong>\n\nPlease send this to Claude so it can be fixed:\n\n' +
    msg.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;') +
    (stack ? ('\n\n' + stack.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')) : '') +
    '</div>';
}

/* ---------- top-level render ---------- */
function renderApp(){
  if(!ui.loaded){
    return '<div style="padding:40px;font-family:monospace;">Opening the recipe box...</div>';
  }
  if(ui.bookView) return renderBookViewerPage();
  /* nothing but the sign-in screen until someone is signed in */
  if(!sync.user){
    return renderLoginScreen();
  }
  var html = '';
  html += '<header class="top">';
  html += '<div class="brand"><div class="mark">RB</div><div><h1>Recipe Box</h1><p>your recipes, your way</p></div></div>';
  html += '<div class="top-actions">';
  html += syncChipHtml();
  html += '</div></header>';

  if(ui.saveError){
    html += '<div class="banner">Couldn\'t save to browser storage right now — your changes may not persist. Consider downloading a backup.</div>';
  }

  html += '<nav class="tabs">';
  html += '<button class="tab-btn' + (ui.tab==="recipes"?" active":"") + '" data-tab="recipes">Recipes</button>';
  html += '<button class="tab-btn' + (ui.tab==="pantry"?" active":"") + '" data-tab="pantry">Pantry &amp; Shopping</button>';
  html += '<button class="tab-btn' + (ui.tab==="book"?" active":"") + '" data-tab="book">Book</button>';
  html += '<button class="tab-btn' + (ui.tab==="settings"?" active":"") + '" data-tab="settings">Settings</button>';
  html += '</nav>';

  if(ui.reader && (ui.tab !== "recipes" || ui.reader.recipeId !== ui.openRecipeId)){ readerStop(true); }
  if(ui.tab === "recipes"){
    var openRecipe = state.recipes.find(function(r){ return r.id === ui.openRecipeId; });
    html += openRecipe ? renderRecipeDetail(openRecipe) : renderRecipeList();
  } else if(ui.tab === "pantry"){
    html += renderPantry();
  } else if(ui.tab === "book"){
    html += renderBookTab();
  } else if(ui.tab === "settings"){
    html += renderSettings();
  }

  html += renderReaderBar();
  html += '<footer class="tip">Everything here lives in your browser and can be downloaded anytime as a backup file.</footer>';

  if(ui.showAdd){
    html += renderAddModal();
  }
  html += renderAiPill();
  if(ui.coverPick){
    html += renderCoverPickModal();
  }
  if(ui.tidy){
    html += renderTidyModal();
  }
  if(ui.pendingShare && (sync.ready || !syncIsActive())){
    html += renderShareModal();
  }
  if(ui.bookPreview && ui.tab === "book"){
    html += renderBookPreviewOverlay();
  }
  return html;
}

function renderCoverPickModal(){
  var c = ui.coverPick;
  var r = state.recipes.filter(function(x){ return x.id === c.recipeId; })[0];
  if(!r){ ui.coverPick = null; return ''; }
  var html = '<div class="overlay" id="cover-overlay"><div class="modal">';
  html += '<h3>Find a picture for \u201c' + esc(r.title) + '\u201d</h3>';
  if(c.loading){
    html += '<div class="status-line"><span class="spinner"></span> Looking for a suitable picture\u2026</div></div></div>';
    return html;
  }
  if(!c.cands.length){
    html += '<p style="font-size:13px;">I couldn\u2019t find a good match for that name. You can upload your own from <strong>Edit recipe</strong>, or rename the recipe more simply (for example \u201cTomato soup\u201d) and try again.</p>';
    html += '<button class="btn btn-ghost" id="cover-cancel-btn">Close</button></div></div>';
    return html;
  }
  html += '<p style="font-size:12px;color:var(--ink-soft);margin:0;">Picture ' + (c.idx + 1) + ' of ' + c.cands.length + '. It might not be the exact dish \u2014 only use it if it looks right.</p>';
  html += '<img class="cover-preview" id="cover-preview-img" alt="Suggested picture" src="' + esc(c.cands[c.idx]) + '" onerror="this.outerHTML=\'<p class=&quot;error-line&quot;>That picture wouldn\\u2019t load \u2014 try another.</p>\'">';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;">';
  html += '<button class="btn btn-primary" id="cover-use-btn" ' + (c.saving ? 'disabled' : '') + '>' + (c.saving ? 'Saving\u2026' : 'Use this picture') + '</button>';
  if(c.cands.length > 1) html += '<button class="btn btn-ghost" id="cover-next-btn" ' + (c.saving ? 'disabled' : '') + '>Try another</button>';
  html += '<button class="btn btn-ghost" id="cover-cancel-btn">Cancel</button>';
  html += '</div></div></div>';
  return html;
}

function renderTidyTags(t, o){
  var html = '<div class="card-block tidy-tags"><h4>Tags</h4>';
  var sel = function(map, key, def){ return map[key] === undefined ? def : !!map[key]; };
  if(o.cats.length){
    html += '<p style="font-size:12px;color:var(--ink-soft);margin:0 0 4px;">Suggested from the title \u2014 untick any you don\u2019t want.</p>';
    o.cats.forEach(function(tag){
      html += '<label class="tag-opt"><input type="checkbox" data-tidy-tag="' + esc(tag) + '"' + (sel(t.tagSel, tag, true) ? ' checked' : '') + '> Add \u201c' + esc(tag) + '\u201d</label>';
    });
  }
  if(o.conflicts.length){
    o.conflicts.forEach(function(c){
      html += '<div class="warn-note block">\u26a0 This recipe is tagged <strong>' + esc(c.tag) + '</strong>, but the ingredients include <strong>' + esc(c.bad.join(', ')) + '</strong>.</div>';
      html += '<label class="tag-opt"><input type="checkbox" data-tidy-untag="' + esc(c.tag) + '"' + (sel(t.untagSel, c.tag, true) ? ' checked' : '') + '> Remove the \u201c' + esc(c.tag) + '\u201d tag</label>';
    });
  }
  if(o.diets.length){
    html += '<h5>Dietary tags \u2014 please confirm each one</h5>';
    html += '<div class="warn-note block">I can only read the ingredient <em>names</em>, so I can\u2019t see what\u2019s in shop-bought items. These are never added automatically \u2014 tick one only once you\u2019ve checked your own labels (important for allergies).</div>';
    o.diets.forEach(function(d){
      var tick = sel(t.tagSel, d.tag, false);
      html += '<label class="tag-opt"><input type="checkbox" data-tidy-tag="' + esc(d.tag) + '"' + (tick ? ' checked' : '') + '> <strong>' + esc(d.tag) + '</strong> \u2014 ' + (d.maybe.length ? 'I\u2019ve checked the flagged ingredients' : 'I\u2019ve checked it') + '</label>';
      html += '<div class="sub">Looked at ' + d.checked + ' ingredient' + (d.checked === 1 ? '' : 's') + ': ' + esc(DIET_LABELS[d.tag] || '') + ' found.</div>';
      if(d.maybe.length){
        var seen = {}, items = [];
        d.maybe.forEach(function(m){ var k = m.name + '|' + m.why; if(!seen[k]){ seen[k] = 1; items.push('<strong>' + esc(m.name) + '</strong> (' + esc(m.why) + ')'); } });
        html += '<div class="warn-note">\u26a0 Worth checking: ' + items.join('; ') + '.</div>';
      }
      var ac = t.aiCheck && t.aiCheck.res && t.aiCheck.res[d.tag];
      if(ac){
        html += ac.ok === false
          ? '<div class="warn-note">\ud83e\udd16 The AI second opinion says <strong>not safe to tag</strong>: ' + esc((ac.concerns || []).join('; ') || 'it found a concern') + '.</div>'
          : '<div class="sub">\ud83e\udd16 The AI second opinion agrees' + ((ac.concerns || []).length ? ', but notes: ' + esc(ac.concerns.join('; ')) : '') + '.</div>';
      }
    });
    if(getActiveProvider().mode !== "none"){
      if(t.aiCheck && t.aiCheck.loading) html += '<div class="status-line"><span class="spinner"></span> Getting an AI second opinion\u2026</div>';
      else html += '<button class="btn btn-ghost btn-sm" id="tidy-diet-ai-btn" type="button">' + (t.aiCheck && t.aiCheck.res ? 'Ask the AI again' : 'Double-check with AI') + '</button>';
      if(t.aiCheck && t.aiCheck.error) html += '<p class="error-line">' + esc(t.aiCheck.error) + '</p>';
    } else {
      html += '<p style="font-size:11px;color:var(--ink-soft);margin:6px 0 0;">Add an API key in Settings to get an AI second opinion on these.</p>';
    }
  }
  html += '<details><summary>What I checked</summary><ul>';
  o.rows.forEach(function(r){
    html += '<li>' + esc(r.display) + ' \u2014 ' + (r.flags.length ? 'contains ' + esc(r.flags.join(', ')) : 'nothing flagged') + (r.maybe.length ? ' <em>(uncertain: ' + esc(r.maybe.map(function(m){ return m.diet; }).filter(function(x, i, arr){ return arr.indexOf(x) === i; }).join(', ')) + ')</em>' : '') + '</li>';
  });
  html += '</ul></details></div>';
  return html;
}

function renderTidyModal(){
  var t = ui.tidy;
  var r = state.recipes.filter(function(x){ return x.id === t.recipeId; })[0];
  if(!r){ ui.tidy = null; return ''; }
  var a = t.after;
  var html = '<div class="overlay" id="tidy-overlay"><div class="modal">';
  html += '<h3>Tidy up \u201c' + esc(r.title) + '\u201d</h3>';
  if(t.loading){
    html += '<div class="status-line"><span class="spinner"></span> Asking the AI to tidy it up\u2026</div></div></div>';
    return html;
  }
  if(t.error) html += '<p class="error-line">' + esc(t.error) + '</p>';
  if(t.source === "ai"){
    html += '<p style="font-size:13px;color:var(--ink-soft);margin-top:0;">AI tidy-up: ' + r.ingredients.length + ' \u2192 ' + a.ingredients.length + ' ingredients, ' + r.steps.length + ' \u2192 ' + a.steps.length + ' steps. Have a read before you apply it \u2014 nothing changes until you do.</p>';
  } else if(t.changes.length){
    html += '<p style="font-size:13px;color:var(--ink-soft);margin-top:0;">Here\u2019s what a simple tidy-up would change:</p><ul class="tidy-list">';
    t.changes.forEach(function(c){ html += '<li>' + esc(c) + '</li>'; });
    html += '</ul>';
  } else {
    html += '<p style="font-size:13px;margin-top:0;">This recipe already looks tidy \u2014 no simple fixes needed.</p>';
  }
  var changed = t.source === "ai" || t.changes.some(function(c){ return !/worth a look$/.test(c); });
  if(changed){
    html += '<div class="card-block tidy-after"><h4>After</h4>';
    if(a.title !== r.title) html += '<div style="font-family:var(--font-serif);font-size:18px;margin-bottom:6px;">' + esc(a.title) + '</div>';
    var newT = (a.time || '') !== (r.time || ''), newS = (a.servings || '') !== (r.servings || '');
    if(newT || newS){
      html += '<div style="margin-bottom:8px;">';
      if(newT) html += '<span class="meta-chip">\u23f1 ' + esc(a.time) + ' (new)</span>';
      if(newS) html += '<span class="meta-chip">\ud83c\udf7d ' + esc(servingsLabel(a.servings)) + ' (new)</span>';
      html += '</div>';
    }
    html += '<strong>Ingredients</strong><ul>';
    a.ingredients.forEach(function(i){ html += '<li>' + esc([i.amount, i.unit, i.name].filter(Boolean).join(' ')) + '</li>'; });
    var showQ = ui.detailQuantitiesOverride !== null ? ui.detailQuantitiesOverride : state.settings.showQuantities;
    var previewSteps = showQ ? annotateStepsWithQuantities({ ingredients: a.ingredients }, a.steps) : a.steps;
    html += '</ul><strong>Method</strong> <span style="font-size:11px;color:var(--ink-soft);">(quantities in method: ' + (showQ ? 'on' : 'off') + ')</span><ol>';
    previewSteps.forEach(function(st){ html += '<li>' + esc(st) + '</li>'; });
    html += '</ol></div>';
  }
  var baseTags = (a.tags || r.tags || []);
  var tagOpts = tagOptionsFor(a.title || r.title, a.ingredients, baseTags);
  var hasTagOpts = !!(tagOpts.cats.length || tagOpts.diets.length || tagOpts.conflicts.length);
  if(!t.tagSel) t.tagSel = {};
  if(!t.untagSel) t.untagSel = {};
  if(hasTagOpts) html += renderTidyTags(t, tagOpts);
  var tickedDiet = tagOpts.diets.filter(function(d){ return t.tagSel[d.tag]; }).length;
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;">';
  if(changed || hasTagOpts) html += '<button class="btn btn-primary" id="tidy-apply-btn">' + (changed ? 'Apply changes' : 'Apply tags') + (tickedDiet ? ' (incl. dietary tags)' : '') + '</button>';
  if(getActiveProvider().mode !== "none" && t.source !== "ai") html += '<button class="btn btn-accent" id="tidy-ai-btn">Tidy with AI instead</button>';
  if(t.source === "ai") html += '<button class="btn btn-ghost" id="tidy-local-btn">Back to simple tidy</button>';
  html += '<button class="btn btn-ghost" id="tidy-cancel-btn">' + (changed || hasTagOpts ? 'Cancel' : 'Close') + '</button>';
  html += '</div>';
  if(t.source !== "ai" && getActiveProvider().mode === "none") html += '<p style="font-size:11px;color:var(--ink-soft);margin-top:10px;">A deeper AI rewrite (spelling, wording, clearer steps) is available once you add an API key in Settings.</p>';
  html += '</div></div>';
  return html;
}

function renderShareModal(){
  var g = ui.pendingShare.recipe;
  var html = '<div class="overlay" id="share-overlay"><div class="modal">';
  html += '<h3>A recipe was shared with you</h3>';
  html += '<div class="card-block" style="margin-bottom:12px;"><div style="font-family:var(--font-serif);font-size:20px;margin-bottom:4px;">' + esc(g.title) + '</div>';
  html += '<div style="font-size:12px;color:var(--ink-soft);">' + g.ingredients.length + ' ingredient' + (g.ingredients.length === 1 ? '' : 's') + ' \u00b7 ' + g.steps.length + ' step' + (g.steps.length === 1 ? '' : 's') + '</div></div>';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;">';
  html += '<button class="btn btn-primary" id="share-accept-btn">Add to my recipes</button>';
  html += '<button class="btn btn-ghost" id="share-review-btn">Review &amp; edit first</button>';
  html += '<button class="btn btn-ghost" id="share-dismiss-btn">No thanks</button>';
  html += '</div></div></div>';
  return html;
}

/* ---------- recipes list ---------- */
function getAllTags(){
  var s = {};
  state.recipes.forEach(function(r){ (r.tags||[]).forEach(function(t){ s[t]=true; }); });
  return Object.keys(s);
}
function getFilteredRecipes(){
  var q = ui.search.toLowerCase();
  return state.recipes.filter(function(r){
    var matchesSearch = !q || r.title.toLowerCase().indexOf(q) > -1 ||
      (r.ingredients||[]).some(function(i){ return i.name.toLowerCase().indexOf(q) > -1; });
    var matchesFilters = ui.activeFilters.length === 0 || ui.activeFilters.every(function(f){ return (r.tags||[]).indexOf(f) > -1; });
    var v = state.settings.recipeView;
    var matchesView = v === 'all' || ((v === 'new' || v === 'repertoire' || v === 'box') ? shelfOf(r) === v : (String(v).indexOf('c:') === 0 && inCollection(r, String(v).slice(2))));
    return matchesSearch && matchesFilters && matchesView;
  });
}
/* shelves: new (to try) / repertoire (cooking now) / box (liked, not in rotation) */
function shelfOf(r){ return (r.shelf === 'new' || r.shelf === 'repertoire' || r.shelf === 'box') ? r.shelf : (r.repertoire ? 'repertoire' : 'box'); }
function setShelf(id, shelf){
  var r = state.recipes.filter(function(x){ return x.id === id; })[0];
  if(!r) return;
  r.shelf = shelf; delete r.repertoire;
  saveState();
}
function collectionsList(){ if(!Array.isArray(state.settings.collections)) state.settings.collections = []; return state.settings.collections; }
function createCollection(name){
  name = String(name || '').trim().slice(0, 40);
  if(!name) return null;
  var ex = collectionsList().filter(function(c){ return c.name.toLowerCase() === name.toLowerCase(); })[0];
  if(ex) return ex;
  var c = { id: uid(), name: name };
  collectionsList().push(c);
  return c;
}
function inCollection(r, cid){ return (r.cols || []).indexOf(cid) > -1; }
function setInCollection(r, cid, on){
  var cols = (r.cols || []).filter(function(x){ return x !== cid; });
  if(on) cols.push(cid);
  if(cols.length) r.cols = cols; else delete r.cols;
}
function todayIso(){ var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function prettyDate(iso){
  var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!m) return '';
  return parseInt(m[3], 10) + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][parseInt(m[2], 10) - 1] + ' ' + m[1];
}

function renderRecipeList(){
  var tags = getAllTags();
  var recipes = getFilteredRecipes();
  var html = '<div class="toolbar">';
  html += '<input type="text" id="search-input" placeholder="Search recipes or ingredients..." value="' + esc(ui.search) + '">';
  html += '<button class="btn btn-primary" id="add-recipe-btn">+ Add recipe</button>';
  html += '</div>';

  var cnt = { all: state.recipes.length, 'new': 0, repertoire: 0, box: 0 };
  state.recipes.forEach(function(r){ cnt[shelfOf(r)]++; });
  html += '<div class="chip-row" style="margin-bottom:12px;" role="group" aria-label="Show">';
  [['all', 'All (' + cnt.all + ')'], ['new', 'New (' + cnt['new'] + ')'], ['repertoire', '★ Repertoire (' + cnt.repertoire + ')'], ['box', 'Recipe box (' + cnt.box + ')']].forEach(function(v){
    html += '<button class="chip view-chip' + (state.settings.recipeView === v[0] ? ' active' : '') + '" data-view="' + v[0] + '">' + v[1] + '</button>';
  });
  collectionsList().forEach(function(c){
    var n = state.recipes.filter(function(r){ return inCollection(r, c.id); }).length;
    html += '<button class="chip view-chip' + (state.settings.recipeView === 'c:' + c.id ? ' active' : '') + '" data-view="c:' + esc(c.id) + '">📚 ' + esc(c.name) + ' (' + n + ')</button>';
  });
  html += '<button class="chip" id="new-collection-btn" type="button">+ Collection</button>';
  html += '</div>';
  var curCol = String(state.settings.recipeView).indexOf('c:') === 0 ? collectionsList().filter(function(c){ return c.id === String(state.settings.recipeView).slice(2); })[0] : null;
  if(curCol) html += '<div style="display:flex;gap:8px;margin:-4px 0 12px;"><button class="btn btn-ghost btn-sm" id="rename-collection-btn" type="button">Rename collection</button><button class="btn btn-ghost btn-sm" id="delete-collection-btn" type="button">Delete collection</button></div>';
  if(tags.length){
    html += '<div class="chip-row" style="margin-bottom:18px;">';
    tags.forEach(function(t){
      html += '<button class="chip filter-chip' + (ui.activeFilters.indexOf(t)>-1?" active":"") + '" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
    });
    html += '</div>';
  }

  if(recipes.length === 0){
    var vv = state.settings.recipeView;
    if(vv === 'new' && state.recipes.length && !ui.search && !ui.activeFilters.length) html += '<div class="empty"><h3>Nothing new to try</h3><p>Recipes you add or import land here until you decide where they belong.</p></div>';
    else if(String(vv).indexOf('c:') === 0 && !ui.search && !ui.activeFilters.length) html += '<div class="empty"><h3>This collection is empty</h3><p>Open a recipe and tick this collection to add it.</p></div>';
    else if(vv === 'repertoire' && state.recipes.length && !ui.search && !ui.activeFilters.length) html += '<div class="empty"><h3>Your repertoire is empty</h3><p>Tap the \u2606 on a recipe you cook and love to add it here. You can move it back to the recipe box any time.</p></div>';
    else if(vv === 'box' && state.recipes.length && !ui.search && !ui.activeFilters.length) html += '<div class="empty"><h3>Nothing in the recipe box</h3><p>Everything is either new or in your repertoire at the moment.</p></div>';
    else html += '<div class="empty"><h3>No recipes here yet</h3><p>Add one by photo, link, or typing it in yourself.</p></div>';
  } else {
    html += '<div class="grid">';
    recipes.forEach(function(r){
      html += '<div class="rcard" data-open="' + r.id + '">';
      if(r.cover){
        html += '<div class="cover" style="background-image:url(\'' + r.cover + '\')"></div>';
      } else {
        html += '<div class="cover">' + esc(r.title || "untitled") + '</div>';
      }
      var inRep = shelfOf(r) === 'repertoire';
      html += '<button type="button" class="rep-star' + (inRep ? ' on' : '') + '" data-rep="' + r.id + '" aria-pressed="' + (inRep ? 'true' : 'false') + '" aria-label="' + (inRep ? 'In repertoire \u2014 tap to move back to the recipe box' : 'Add to repertoire') + '">' + (inRep ? '\u2605' : '\u2606') + '</button>';
      if(shelfOf(r) === 'new') html += '<span class="new-badge">New</span>';
      html += '<div class="body"><h3>' + esc(r.title) + '</h3><div class="meta">';
      (r.tags||[]).slice(0,3).forEach(function(t){ html += '<span class="tagpill">' + esc(t) + '</span>'; });
      html += '</div>' + (metaChips(r) ? '<div class="meta" style="margin-top:4px;">' + metaChips(r) + '</div>' : '') + (r.lastMade ? '<div class="meta" style="margin-top:4px;font-size:11px;">Made ' + esc(prettyDate(r.lastMade)) + '</div>' : '') + '</div></div>';
    });
    html += '</div>';
  }
  return html;
}

/* ---------- recipe detail ---------- */
/* ---------- read aloud (text-to-speech) ---------- */
var readerToken = 0;
function speechSupported(){ try{ return !!(window.speechSynthesis && window.SpeechSynthesisUtterance); }catch(e){ return false; } }
function loadReadPrefs(){
  try{
    var o = JSON.parse(localStorage.getItem('recipe-box-read') || '{}');
    ui.readStopEach = !!o.stopEach; ui.readRate = o.rate || 1;
  }catch(e){ ui.readStopEach = false; ui.readRate = 1; }
}
function saveReadPrefs(){ try{ localStorage.setItem('recipe-box-read', JSON.stringify({ stopEach: !!ui.readStopEach, rate: ui.readRate || 1 })); }catch(e){} }
function speakFriendly(text){
  var t = String(text || '');
  t = t.replace(/(\d)\s*½/g, '$1 and a half').replace(/½/g, 'a half')
       .replace(/(\d)\s*¼/g, '$1 and a quarter').replace(/¼/g, 'a quarter')
       .replace(/(\d)\s*¾/g, '$1 and three quarters').replace(/¾/g, 'three quarters')
       .replace(/⅓/g, 'a third').replace(/⅔/g, 'two thirds');
  t = t.replace(/(\d+)\s+1\/2\b/g, '$1 and a half').replace(/(\d+)\s+1\/4\b/g, '$1 and a quarter').replace(/(\d+)\s+3\/4\b/g, '$1 and three quarters')
       .replace(/\b1\/2\b/g, 'a half').replace(/\b1\/4\b/g, 'a quarter').replace(/\b3\/4\b/g, 'three quarters').replace(/\b1\/3\b/g, 'a third').replace(/\b2\/3\b/g, 'two thirds');
  t = t.replace(/(\d+)\s*°\s*C\b/g, '$1 degrees Celsius').replace(/(\d+)\s*°\s*F\b/g, '$1 degrees Fahrenheit').replace(/(\d+)\s*°/g, '$1 degrees');
  t = t.replace(/(\d)\s*[-–]\s*(\d)/g, '$1 to $2');
  var units = { kg: 'kilograms', g: 'grams', ml: 'millilitres', l: 'litres', tbsp: 'tablespoons', tsp: 'teaspoons', oz: 'ounces', lb: 'pounds', lbs: 'pounds', mins: 'minutes', min: 'minutes', hrs: 'hours', hr: 'hours' };
  t = t.replace(/(\d|half|quarter|quarters|third|thirds)\s*(kg|g|ml|l|tbsp|tsp|oz|lbs|lb|mins|min|hrs|hr)\b/gi, function(m, n, u){ return n + ' ' + units[u.toLowerCase()]; });
  t = t.replace(/\b(half|quarter|third) (grams|kilograms|millilitres|litres|tablespoons|teaspoons|ounces|pounds)\b/g, function(m, f, u){ return f + ' ' + u.replace(/s$/, ''); });
  t = t.replace(/\b1 (grams|kilograms|millilitres|litres|tablespoons|teaspoons|ounces|pounds|minutes|hours)\b/g, function(m, u){ return '1 ' + u.replace(/s$/, ''); });
  t = t.replace(/\s*[()]\s*/g, ', ').replace(/\s+/g, ' ').replace(/,\s*([.,])/g, '$1').trim();
  return t;
}
function speechChunks(text){
  var parts = String(text).match(/[^.!?;:]+[.!?;:]*\s*/g) || [String(text)];
  var out = [], cur = '';
  parts.forEach(function(p){
    if((cur + p).length > 160 && cur){ out.push(cur.trim()); cur = p; } else cur += p;
  });
  if(cur.trim()) out.push(cur.trim());
  return out;
}
function buildReaderItems(which){
  var items = [];
  function add(kind, label, text, extra){
    var it = { kind: kind, label: label, text: text, chunks: speechChunks(speakFriendly(text)) };
    for(var k in extra) it[k] = extra[k];
    items.push(it);
  }
  if(which === 'ingredients' || which === 'all'){
    var rows = document.querySelectorAll('.ing-row');
    if(rows.length) add('intro', 'Ingredients', 'Ingredients.', {});
    Array.prototype.forEach.call(rows, function(row, i){
      var sp = row.querySelectorAll('span');
      var name = sp[0] ? sp[0].textContent.replace(/\s+/g, ' ').trim() : '';
      var amt = sp[1] ? sp[1].textContent.replace(/\s+/g, ' ').trim() : '';
      if(name || amt) add('ing', 'Ingredient ' + (i + 1) + ' of ' + rows.length, (amt ? amt + ' ' : '') + name + '.', { ingIdx: i });
    });
  }
  if(which === 'method' || which === 'all'){
    var lis = document.querySelectorAll('.steps-list li');
    if(lis.length && which === 'all') add('intro', 'Method', 'Method.', {});
    Array.prototype.forEach.call(lis, function(li, i){
      var sp = li.querySelectorAll('span');
      var body = sp[1] ? sp[1].textContent.replace(/\s+/g, ' ').trim() : li.textContent.trim();
      if(body) add('step', 'Step ' + (i + 1) + ' of ' + lis.length, 'Step ' + (i + 1) + '. ' + body, { stepIdx: i });
    });
  }
  return items;
}
function readerCancelSpeech(){ try{ window.speechSynthesis.cancel(); }catch(e){} }
function readerStop(noRender){
  readerToken++;
  readerCancelSpeech();
  ui.reader = null;
  if(!noRender) render();
}
function readerReveal(){
  var el = document.querySelector('.reading-now');
  if(!el) return;
  var rect = el.getBoundingClientRect(), vh = window.innerHeight || document.documentElement.clientHeight;
  if(rect.top < 70 || rect.bottom > vh - 150){
    window.scrollTo(0, Math.max(0, (window.pageYOffset || 0) + rect.top - Math.round(vh / 3)));
  }
}
function readerPickVoice(u){
  u.lang = 'en-GB';
  try{
    var vs = window.speechSynthesis.getVoices() || [], pick = null;
    for(var i = 0; i < vs.length && !pick; i++) if(/^en[-_]GB/i.test(vs[i].lang)) pick = vs[i];
    for(var j = 0; j < vs.length && !pick; j++) if(/^en/i.test(vs[j].lang)) pick = vs[j];
    if(pick) u.voice = pick;
  }catch(e){}
}
function readerPlay(){
  var r = ui.reader;
  if(!r) return;
  var it = r.items[r.index];
  if(!it){ readerStop(); return; }
  r.paused = false; r.waiting = false;
  var tok = ++readerToken; r.token = tok;
  if(r.chunk >= it.chunks.length){ readerItemDone(); return; }
  var u = new SpeechSynthesisUtterance(it.chunks[r.chunk]);
  readerPickVoice(u);
  u.rate = ui.readRate || 1;
  u.onend = function(){
    if(!ui.reader || ui.reader.token !== tok) return;
    ui.reader.chunk++;
    readerPlay();
  };
  u.onerror = function(ev){
    if(!ui.reader || ui.reader.token !== tok) return;
    if(ev && (ev.error === 'interrupted' || ev.error === 'canceled')) return;
    readerStop();
  };
  var go = function(){ try{ window.speechSynthesis.speak(u); }catch(e){ readerStop(); } };
  var ss = window.speechSynthesis;
  if(ss.speaking || ss.pending){ ss.cancel(); setTimeout(function(){ if(ui.reader && ui.reader.token === tok) go(); }, 90); }
  else go();
}
function readerItemDone(){
  var r = ui.reader;
  if(!r) return;
  var it = r.items[r.index], last = r.index >= r.items.length - 1;
  if(last){ readerStop(); return; }
  if(it.kind === 'step' && ui.readStopEach){ r.waiting = true; r.token = ++readerToken; render(); return; }
  readerGo(r.index + 1);
}
function readerGo(i){
  var r = ui.reader;
  if(!r) return;
  if(i < 0) i = 0;
  if(i > r.items.length - 1){ readerStop(); return; }
  r.index = i; r.chunk = 0; r.waiting = false; r.paused = false;
  render(); readerReveal();
  readerPlay();
}
function readerStart(which){
  if(!speechSupported()){ alert("This browser can’t read text aloud."); return; }
  var items = buildReaderItems(which);
  if(!items.length){ alert("There’s nothing to read yet."); return; }
  readerToken++; readerCancelSpeech();
  ui.reader = { recipeId: ui.openRecipeId, items: items, index: 0, chunk: 0, paused: false, waiting: false, token: 0 };
  readerPlay();
  render(); readerReveal();
}
function renderReaderBar(){
  var r = ui.reader;
  if(!r || ui.tab !== 'recipes' || r.recipeId !== ui.openRecipeId) return '';
  var it = r.items[r.index] || {};
  var status = r.paused ? 'Paused' : (r.waiting ? 'Step finished — tap “Next step” when you’re ready' : 'Reading aloud…');
  var html = '<div class="reader-bar no-print" id="reader-bar"><div class="rb-inner">';
  html += '<div class="rb-now"><strong>' + esc(it.label || '') + '</strong><small>' + esc(status) + '</small></div>';
  html += '<div>';
  html += '<button class="btn btn-ghost btn-sm" id="rd-prev">⏮ Back</button>';
  if(r.waiting) html += '<button class="btn btn-primary btn-sm" id="rd-next">Next step ▶</button>';
  else {
    html += '<button class="btn btn-primary btn-sm" id="rd-pause">' + (r.paused ? '▶ Resume' : '⏸ Pause') + '</button>';
    html += '<button class="btn btn-ghost btn-sm" id="rd-next">Next ⏭</button>';
  }
  html += '<button class="btn btn-ghost btn-sm" id="rd-repeat" title="Say this again" aria-label="Repeat">↺</button>';
  html += '<button class="btn btn-ghost btn-sm" id="rd-stop">■ Stop</button>';
  html += '</div><div>';
  html += '<label><input type="checkbox" id="rd-stopeach"' + (ui.readStopEach ? ' checked' : '') + '> Stop after each step</label>';
  html += '<label>Speed <select id="rd-rate">';
  [[0.8, 'Slower'], [1, 'Normal'], [1.2, 'Faster'], [1.4, 'Fastest']].forEach(function(o){ html += '<option value="' + o[0] + '"' + (Math.abs((ui.readRate || 1) - o[0]) < 0.01 ? ' selected' : '') + '>' + o[1] + '</option>'; });
  html += '</select></label></div>';
  html += '</div></div><div style="height:130px;" class="no-print"></div>';
  return html;
}
function attachReaderHandlers(){
  function on(id, fn){ var el = document.getElementById(id); if(el) el.onclick = fn; }
  on('rd-stop', function(){ readerStop(); });
  on('rd-prev', function(){ var r = ui.reader; if(r) readerGo(r.index - 1); });
  on('rd-next', function(){ var r = ui.reader; if(r) readerGo(r.index + 1); });
  on('rd-repeat', function(){ var r = ui.reader; if(r){ r.chunk = 0; r.waiting = false; render(); readerPlay(); } });
  on('rd-pause', function(){
    var r = ui.reader; if(!r) return;
    if(r.paused){ render(); readerPlay(); }
    else { r.paused = true; r.token = ++readerToken; readerCancelSpeech(); render(); }
  });
  var se = document.getElementById('rd-stopeach');
  if(se) se.onchange = function(){ ui.readStopEach = se.checked; saveReadPrefs(); };
  var rt = document.getElementById('rd-rate');
  if(rt) rt.onchange = function(){ ui.readRate = parseFloat(rt.value) || 1; saveReadPrefs(); var r = ui.reader; if(r && !r.paused && !r.waiting){ render(); readerPlay(); } };
}

function renderRecipeDetail(r){
  var origMode = !!(r.original && ui.viewOriginalId === r.id);
  if(origMode){
    r = Object.assign({}, r, { title: r.original.title, ingredients: r.original.ingredients, steps: r.original.steps, tags: r.original.tags || [], stepsQuick: null, stepsGuided: null });
  }
  var layout = state.settings.layout;
  var showQty = ui.detailQuantitiesOverride !== null ? ui.detailQuantitiesOverride : state.settings.showQuantities;
  var detailLevel = ui.detailLevelOverride || state.settings.detailLevel;
  var summarizing = ui.summarizeLoadingId === r.id;

  var html = '<button class="back-link" id="back-to-list">&larr; back to recipes</button>';
  html += '<div class="detail-header">';
  html += '<div class="detail-cover' + (r.cover ? '' : ' no-cover') + '"' + (r.cover ? ' style="background-image:url(\'' + r.cover + '\')"' : '') + '></div>';
  html += '<div class="detail-info"><h2>' + esc(r.title) + '</h2>';
  if(metaChips(r)) html += '<div class="detail-meta">' + metaChips(r) + '</div>';
  html += '<div class="chip-row" style="margin-bottom:12px;">';
  (r.tags||[]).forEach(function(t){ html += '<span class="tagpill">' + esc(t) + '</span>'; });
  html += '</div>';
  if(origMode){
    html += '<div class="no-print orig-banner"><strong>Original version</strong> \u2014 how this recipe looked before any edits or tidy-ups. <button class="btn btn-primary btn-sm" id="show-current-btn">Back to current version</button></div>';
  } else {
  html += '<div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;">';
  html += '<button class="btn btn-accent btn-sm" id="add-to-shopping">Add ingredients to shopping list</button>';
  html += '<label class="btn btn-ghost btn-sm" style="cursor:pointer;">Upload photo of your make<input type="file" accept="image/*" id="make-photo-input" style="display:none;"></label>';
  html += '<button class="btn btn-ghost btn-sm" id="toggle-quantities">Quantities in method: ' + (showQty ? "on" : "off") + '</button>';
  if(!r.cover) html += '<button class="btn btn-ghost btn-sm" id="find-cover-btn">Find a picture</button>';
  html += '<div class="menu-wrap"><button class="btn btn-ghost btn-sm" id="read-menu-btn" aria-haspopup="true" aria-expanded="' + (ui.readMenu ? 'true' : 'false') + '">\ud83d\udd0a Read aloud \u25be</button>';
  if(ui.readMenu){
    html += '<div class="menu" role="menu">';
    if(speechSupported()){
      html += '<button class="menu-item" role="menuitem" id="rd-start-ing">Ingredients<small>Reads each ingredient out</small></button>';
      html += '<button class="menu-item" role="menuitem" id="rd-start-method">Method<small>Reads the steps one after another</small></button>';
      html += '<button class="menu-item" role="menuitem" id="rd-start-all">Ingredients, then method</button>';
      html += '<label class="menu-item" style="display:block;cursor:pointer;"><input type="checkbox" id="rd-stopeach-menu"' + (ui.readStopEach ? ' checked' : '') + '> Stop after each step<small>Waits for you to tap \u201cNext step\u201d</small></label>';
    } else {
      html += '<p style="font-size:12px;margin:8px 11px;">This browser can\u2019t read text aloud. Safari or Chrome can.</p>';
    }
    html += '</div>';
  }
  html += '</div>';
  html += '<button class="btn btn-ghost btn-sm" id="edit-recipe-btn">Edit recipe</button>';
  html += '</div>';
  }
  if(!origMode){
  var shelfNow = shelfOf(r);
  html += '<div class="no-print card-block" style="margin-top:10px;padding:10px 12px;"><div style="font-size:12px;font-weight:700;margin-bottom:6px;">Where it lives</div><div class="chip-row">';
  [['new', 'New'], ['repertoire', '\u2605 Repertoire'], ['box', 'Recipe box']].forEach(function(sh){
    html += '<button type="button" class="chip' + (shelfNow === sh[0] ? ' active' : '') + '" data-shelf="' + sh[0] + '">' + sh[1] + '</button>';
  });
  html += '</div>';
  html += '<div style="font-size:12px;font-weight:700;margin:10px 0 6px;">Collections</div><div class="chip-row">';
  collectionsList().forEach(function(c){
    html += '<button type="button" class="chip' + (inCollection(r, c.id) ? ' active' : '') + '" data-col-toggle="' + esc(c.id) + '">' + esc(c.name) + '</button>';
  });
  html += '<button type="button" class="chip" id="detail-new-collection">+ New collection</button></div>';
  html += '<div style="margin-top:10px;font-size:13px;">' + (r.lastMade ? 'Last made: <strong>' + esc(prettyDate(r.lastMade)) + '</strong> ' : 'Not marked as made yet. ') +
    '<button type="button" class="btn btn-ghost btn-sm" id="made-today-btn">Made it today</button>' + (r.lastMade ? ' <button type="button" class="btn btn-ghost btn-sm" id="made-clear-btn">Clear</button>' : '') + '</div></div>';
  }
  if(!origMode){
  html += '<div class="no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">';
  html += '<div class="menu-wrap"><button class="btn btn-primary btn-sm" id="share-menu-btn" aria-haspopup="true" aria-expanded="' + (ui.shareMenu ? 'true' : 'false') + '">Share \u25be</button>';
  if(ui.shareMenu){
    html += '<div class="menu" role="menu">';
    html += '<button class="menu-item" role="menuitem" id="share-whatsapp-btn">Send on WhatsApp<small>A link they can tap to add it to their Recipe Box</small></button>';
    html += '<button class="menu-item" role="menuitem" id="share-link-btn">Copy share link<small>Paste anywhere \u2014 opens straight to import</small></button>';
    if(navigator.share) html += '<button class="menu-item" role="menuitem" id="share-native-btn">More apps\u2026<small>Messages, email, AirDrop and so on</small></button>';
    html += '<button class="menu-item" role="menuitem" id="share-print-btn">Print\u2026<small>This page, with dotted lines for handwritten notes</small></button>';
    html += '<button class="menu-item" role="menuitem" id="share-copy-btn">Copy as text<small>Plain text for an email or note</small></button>';
    html += '<div class="menu-sep">Just the ingredients</div>';
    html += '<button class="menu-item" role="menuitem" id="share-ing-wa-btn">Ingredients on WhatsApp<small>A tidy shopping list for this recipe</small></button>';
    html += '<button class="menu-item" role="menuitem" id="share-ing-copy-btn">Copy ingredients<small>Plain text</small></button>';
    if(navigator.share) html += '<button class="menu-item" role="menuitem" id="share-ing-native-btn">Ingredients via other apps\u2026</button>';
    html += '<button class="menu-item" role="menuitem" id="share-download-btn">Download recipe file<small>The full recipe with photos, as a file</small></button>';
    if(ui.shortLinkIssue) html += '<p style="font-size:11px;color:var(--ink-soft);margin:6px 11px 4px;line-height:1.4;">Links are long for now: short links need a one-off update to your Firestore rules (Settings \u2192 Account &amp; sync \u2192 setup notes).</p>';
    html += '</div>';
  }
  html += '</div>';
  html += '</div>';
  }
  html += '<div class="print-only"><div class="nl-label">My changes</div><div class="nl-line"></div><div class="nl-line"></div><div class="nl-line"></div></div>';
  html += '</div></div>';

  html += '<div class="card-block"><h4>Ingredients' + (r.unitsLock ? ' <span style="font-size:11px;font-weight:400;color:var(--ink-soft);">(kept in ' + (r.unitsLock === 'asis' ? 'original' : r.unitsLock) + ' units)</span>' : '') + '</h4>';
  var dispIngs = displayIngredients(r.ingredients, r);
  (r.ingredients||[]).forEach(function(ing, ingIdx){
    var rdI = ui.reader && ui.reader.recipeId === r.id ? ui.reader.items[ui.reader.index] : null;
    var di = dispIngs[ingIdx];
    html += '<div class="ing-row' + (rdI && rdI.kind === 'ing' && rdI.ingIdx === ingIdx ? ' reading-now' : '') + '"><span>' + esc(di.name) + '</span><span>' + esc(di.amount) + ' ' + esc(di.unit) + '</span></div>';
  });
  html += '</div>';

  var hasQuick = !!(r.stepsQuick && r.stepsQuick.length), hasGuided = !!(r.stepsGuided && r.stepsGuided.length);
  var level = (detailLevel === "quick" && hasQuick) ? "quick" : ((detailLevel === "guided" && hasGuided) ? "guided" : "detailed");
  var baseSteps = level === "quick" ? r.stepsQuick : (level === "guided" ? r.stepsGuided : (r.steps || []));
  var convSteps = convertSteps(baseSteps, r);
  var displaySteps = showQty ? annotateStepsWithQuantities({ ingredients: dispIngs }, convSteps) : convSteps.map(function(st){ return dedupeStepQuantities(st, dispIngs).text; });
  var hl = level !== "detailed";

  var captions = {
    detailed: "The method exactly as written \u2014 every step, nothing left out.",
    quick: "Short on time: fewer, shorter steps with the timings and temperatures picked out.",
    guided: "Taking it slow: each step expanded with what to look for and the usual slips. Written by AI \u2014 give it a sanity check."
  };
  var htmlPre = html; html = '';
  html += '<div class="method-bar"><div class="mb-top"><span class="mb-label">Method</span><div class="seg" role="group" aria-label="Method detail">';
  [["quick", "Quick"], ["detailed", "Full"], ["guided", "Guided"]].forEach(function(o){
    var busy = summarizing && ui.detailLoadingLevel === o[0];
    html += '<button data-level="' + o[0] + '" class="' + (level === o[0] ? "on" : "") + '" ' + (summarizing ? 'disabled' : '') + '>' + (busy ? 'Writing\u2026' : o[1]) + '</button>';
  });
  html += '</div>';
  if(level !== "detailed" && getActiveProvider().mode !== "none" && !summarizing) html += '<button class="back-link" style="margin:0;" id="regen-level-btn">Regenerate</button>';
  html += '</div>';
  var capText = captions[level];
  if(level === "guided" && r.guidedSource !== "ai") capText = "Taking it slow: your steps as written, plus tips on what to look for and the usual slips (built-in guide \u2014 works offline).";
  html += '<p class="mb-cap">' + capText + '</p>';
  if(level === "detailed" && detailLevel !== "detailed" && !summarizing) html += '<p class="mb-cap">Your default is ' + (detailLevel === "quick" ? "Quick" : "Guided") + ' \u2014 tap it above to create that version for this recipe.</p>';
  if(summarizing) html += '<div class="status-line"><span class="spinner"></span> ' + (ui.detailLoadingLevel === "guided" ? "Writing the guided version\u2026" : "Condensing the method\u2026") + '</div>';
  if(ui.detailNote) html += '<p class="mb-note">' + esc(ui.detailNote) + '</p>';
  if(level === "quick"){
    var seenT = {}, chips = [];
    displaySteps.forEach(function(st){ (String(st).match(TIME_RE) || []).forEach(function(tm){ var k = tm.toLowerCase().replace(/\s+/g, ''); if(!seenT[k]){ seenT[k] = 1; chips.push(tm.trim()); } }); });
    if(chips.length) html += '<div class="timing-strip"><span>Timings:</span>' + chips.slice(0, 10).map(function(c){ return '<span class="tm">' + esc(c) + '</span>'; }).join('') + '</div>';
  }
  html += '</div>';
  html = origMode ? htmlPre : (htmlPre + html);

  html += '<div class="card-block"><h4>Method (' + displaySteps.length + ' step' + (displaySteps.length === 1 ? '' : 's') + ')</h4><ol class="steps-list' + (layout==="bullets"?" bullets":"") + '">';
  displaySteps.forEach(function(st,i){
    var body = esc(st);
    if(hl) body = body.replace(TIME_RE, function(m){ return '<strong class="tm">' + m + '</strong>'; });
    var rdS = ui.reader && ui.reader.recipeId === r.id ? ui.reader.items[ui.reader.index] : null;
    html += '<li' + (rdS && rdS.kind === 'step' && rdS.stepIdx === i ? ' class="reading-now"' : '') + '><span class="step-num">' + (layout==="bullets" ? "" : (i+1)) + '</span><span>' + body + '</span></li>';
  });
  html += '</ol></div>';
  html += '<div class="print-only card-block"><h4>Notes</h4>' + new Array(7).join('<div class="nl-line"></div>') + '</div>';

  if(r.originalUrl || r.source){
    html += '<div class="card-block"><h4>Source</h4>';
    if(r.source) html += '<p style="font-size:13px;margin:0 0 ' + (r.originalUrl ? '6' : '0') + 'px;">' + (/^https?:\/\//i.test(r.source) ? '<a href="' + esc(r.source) + '" target="_blank" rel="noopener">' + esc(r.source) + '</a>' : esc(r.source)) + '</p>';
    if(r.originalUrl && r.originalUrl !== r.source) html += '<p style="font-size:13px;margin:0;">Imported from: <a href="' + esc(r.originalUrl) + '" target="_blank" rel="noopener">' + esc(r.originalUrl) + '</a></p>';
    html += '</div>';
  }
  if(r.coverIsWebLink){
    html += '<p style="font-size:11px;color:var(--ink-soft);margin:-8px 0 16px;">Cover photo found automatically from the web \u2014 if it stops loading later, replace it from the recipe\'s edit options.</p>';
  }

  if((r.makePhotos||[]).length){
    html += '<div class="card-block"><h4>Your makes</h4><div class="photo-strip">';
    r.makePhotos.forEach(function(p){ html += '<img src="' + p + '">'; });
    html += '</div></div>';
  }
  return html;
}

/* ---------- pantry / shopping ---------- */
/* ---------- smarter pantry matching ---------- */
var PANTRY_PREP = ['finely','roughly','thinly','coarsely','freshly','lightly','thickly','chopped','diced','sliced','minced','grated','crushed','peeled','shredded','cubed','halved','quartered','trimmed','melted','softened','beaten','drained','rinsed','washed','cooked','uncooked','fresh','dried','frozen','tinned','canned','large','small','medium','big','ripe','raw','whole','optional','handful','pinch','bunch','sprig','sprigs','clove','cloves','knob','stick','sticks','good','quality','of','a','the','some','about','roughly','skinned','deseeded','seeded','pitted','boneless','skinless','plus','more','to','serve','taste','for','garnish','packed','level','heaped','heaping'];
var PANTRY_VARIETY_HEADS = ['onion','potato','tomato','apple','garlic','mushroom','carrot','cabbage','lettuce','chilli','chili','shallot'];
var PANTRY_VARIETY_WORDS = ['red','white','brown','yellow','purple','golden','spanish','new','baby','vine','cherry','plum','chestnut','button'];
function pantrySingular(w){
  if(w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
  if(w.length > 4 && /oes$/.test(w)) return w.slice(0, -2);
  if(w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}
/* "Red onion, finely chopped" -> { clean: "red onion", core: "onion" } */
function pantryNames(name){
  var t = String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[,;]/)[0].replace(/[^a-z\u00e0-\u00ff\s'-]/g, ' ');
  var words = t.split(/\s+/).filter(Boolean);
  var kept = words.filter(function(w){ return PANTRY_PREP.indexOf(w) === -1; });
  if(!kept.length) kept = words;
  var clean = kept.join(' ').trim();
  var cw = kept.map(pantrySingular);
  var head = cw[cw.length - 1];
  var core = cw;
  if(PANTRY_VARIETY_HEADS.indexOf(head) > -1) core = cw.filter(function(w, i){ return i === cw.length - 1 || PANTRY_VARIETY_WORDS.indexOf(w) === -1; });
  return { clean: clean, core: core.join(' ').trim() };
}
function pantryNiceName(name){ var c = pantryNames(name).clean; return c ? c.charAt(0).toUpperCase() + c.slice(1) : String(name || '').trim(); }
function findPantryMatch(name){
  var core = pantryNames(name).core;
  if(!core) return null;
  for(var i = 0; i < state.pantry.length; i++){ if(pantryNames(state.pantry[i].name).core === core) return state.pantry[i]; }
  return null;
}
function pantryDuplicateCount(){
  var seen = {}, dups = 0;
  state.pantry.forEach(function(p){ var c = pantryNames(p.name).core; if(!c) return; if(seen[c]) dups++; else seen[c] = 1; });
  return dups;
}

function renderPantry(){
  var html = '';
  if(ui.pantryNote){ html += '<div class="orig-banner" style="margin-bottom:14px;" id="pantry-note">' + esc(ui.pantryNote) + '</div>'; }
  html += '<div class="two-col">';
  html += '<div class="card-block"><h4>Shopping list</h4>';
  if(state.shopping.length === 0){
    html += '<p style="font-size:13px;color:var(--ink-soft);">Nothing on your list. Add ingredients from a recipe, or type below.</p>';
  }
  state.shopping.forEach(function(item){
    var inPantry = !!findPantryMatch(item.name);
    html += '<div class="list-item' + (item.checked?" checked":"") + '">';
    html += '<input type="checkbox" data-shop-toggle="' + item.id + '" ' + (item.checked?"checked":"") + '>';
    html += '<span>' + esc(item.name) + '</span>';
    if(inPantry && !item.checked) html += '<span class="pantry-tag">already in pantry?</span>';
    html += '<button class="btn btn-ghost btn-sm to-pantry" data-shop-to-pantry="' + item.id + '" title="Move to pantry" aria-label="Move ' + esc(item.name) + ' to pantry">\u2192 Pantry</button>';
    html += '<button class="small-x" data-shop-remove="' + item.id + '">&times;</button></div>';
  });
  var anyTicked = state.shopping.some(function(i){ return i.checked; });
  if(anyTicked){
    html += '<div style="margin-top:10px;"><button class="btn btn-accent btn-sm" id="shop-ticked-to-pantry">Move ticked items to pantry</button></div>';
  }
  if(state.shopping.length){
    html += '<div class="shop-tools">';
    html += '<div class="menu-wrap"><button class="btn btn-primary btn-sm" id="shop-share-menu-btn" aria-haspopup="true" aria-expanded="' + (ui.shopMenu ? 'true' : 'false') + '">Share list \u25be</button>';
    if(ui.shopMenu){
      html += '<div class="menu" role="menu">';
      html += '<button class="menu-item" role="menuitem" id="shop-share-wa">Send on WhatsApp<small>What\u2019s still to buy</small></button>';
      if(navigator.share) html += '<button class="menu-item" role="menuitem" id="shop-share-native">More apps\u2026<small>Messages, email, notes and so on</small></button>';
      html += '<button class="menu-item" role="menuitem" id="shop-share-copy">Copy as text</button>';
      html += '</div>';
    }
    html += '</div>';
    if(anyTicked) html += '<button class="btn btn-ghost btn-sm" id="shop-clear-ticked">Clear ticked</button>';
    if(ui.confirmClearShop){
      html += '<span style="font-size:12px;">Clear the whole list?</span><button class="btn btn-danger btn-sm" id="shop-clear-yes">Yes, clear it</button><button class="btn btn-ghost btn-sm" id="shop-clear-no">Cancel</button>';
    } else {
      html += '<button class="btn btn-ghost btn-sm" id="shop-clear-all">Clear all</button>';
    }
    html += '</div>';
  }
  html += '<div class="list-row" style="margin-top:12px;">';
  html += '<input type="text" id="shop-input" placeholder="Add an item...">';
  html += '<button class="btn btn-sm btn-primary" id="shop-add-btn">Add</button></div></div>';

  html += '<div class="card-block"><h4>Pantry</h4><p style="font-size:12px;color:var(--ink-soft);margin-top:-6px;">Things you usually have on hand. We\'ll flag these on your shopping list.</p>';
  state.pantry.forEach(function(item){
    html += '<div class="list-item"><span>' + esc(item.name) + '</span><button class="small-x" style="margin-left:auto;" data-pantry-remove="' + item.id + '">&times;</button></div>';
  });
  var dupCount = pantryDuplicateCount();
  if(dupCount) html += '<div style="margin-top:10px;"><button class="btn btn-accent btn-sm" id="pantry-merge-btn">Merge ' + dupCount + ' duplicate' + (dupCount === 1 ? '' : 's') + '</button></div>';
  html += '<div class="list-row" style="margin-top:12px;">';
  html += '<input type="text" id="pantry-input" placeholder="Add pantry item...">';
  html += '<button class="btn btn-sm btn-primary" id="pantry-add-btn">Add</button></div></div>';
  html += '</div>';
  return html;
}

/* ---------- settings ---------- */
function renderSettings(){
  var s = state.settings;
  var html = '<div class="card-block"><h4>Display preferences</h4>';
  html += '<div class="field-group"><label class="field">Preferred units</label><div class="chip-row">';
  html += '<button class="chip' + (s.units==="metric"?" active":"") + '" data-set-units="metric">Metric (g, ml, \u00b0C)</button>';
  html += '<button class="chip' + (s.units==="imperial"?" active":"") + '" data-set-units="imperial">Imperial (oz, cups, \u00b0F)</button>';
  html += '<button class="chip' + (s.units==="asis"?" active":"") + '" data-set-units="asis">As written</button>';
  html += '</div><div style="font-size:12px;color:var(--ink-soft);margin-top:6px;">Converts ingredient amounts, quantities in the method and oven temperatures when you view, share or add to the shopping list. Your saved recipes aren\u2019t changed \u2014 use Tidy up to convert them for good.</div></div>';
  html += '<div class="field-group"><label class="field">Default method layout</label><div class="chip-row">';
  html += '<button class="chip' + (s.layout==="detailed"?" active":"") + '" data-set-layout="detailed">Numbered steps</button>';
  html += '<button class="chip' + (s.layout==="bullets"?" active":"") + '" data-set-layout="bullets">Simple bullet points</button>';
  html += '</div></div>';
  html += '<div class="field-group"><label class="field">Quantities in method</label><div class="chip-row">';
  html += '<button class="chip' + (s.showQuantities?" active":"") + '" data-set-qty="on">On \u2014 show amount next to first mention</button>';
  html += '<button class="chip' + (!s.showQuantities?" active":"") + '" data-set-qty="off">Off</button>';
  html += '</div></div>';
  html += '<div class="field-group"><label class="field">Open my recipes on</label><div class="chip-row">';
  [['all', 'All'], ['new', 'New'], ['repertoire', '\u2605 Repertoire'], ['box', 'Recipe box']].concat(collectionsList().map(function(c){ return ['c:' + c.id, '\ud83d\udcda ' + c.name]; })).forEach(function(v){
    html += '<button class="chip' + ((s.startView || 'all') === v[0] ? ' active' : '') + '" data-set-start="' + esc(v[0]) + '">' + esc(v[1]) + '</button>';
  });
  html += '</div></div>';
  html += '<div class="field-group"><label class="field">Default method detail</label><div class="chip-row">';
  html += '<button class="chip' + (s.detailLevel==="quick"?" active":"") + '" data-set-detail="quick">Quick \u2014 short on time</button>';
  html += '<button class="chip' + (s.detailLevel==="detailed"?" active":"") + '" data-set-detail="detailed">Full \u2014 as written</button>';
  html += '<button class="chip' + (s.detailLevel==="guided"?" active":"") + '" data-set-detail="guided">Guided \u2014 take it slow</button>';
  html += '</div></div>';
  html += '<p style="font-size:12px;color:var(--ink-soft);">Quantities in method and Method detail can also be switched for a single recipe from its page. Quick and Guided versions are created the first time you switch a recipe to them, then remembered.</p></div>';

  html += renderOfflineBlock();
  html += renderSyncSettingsBlock();
  html += renderRecoverBlock();
  html += renderApiSettingsBlock();

  html += '<div class="card-block"><h4>Your recipe book</h4><p style="font-size:13px;margin-top:-4px;">Download your whole book (recipes, photos, pantry and shopping list) as a backup file for safe keeping, or bring one back in. Importing adds to what you have and skips anything already there. It also accepts a single recipe file or recipe data from other sites.</p>';
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;">';
  html += '<button class="btn btn-primary" id="settings-export-btn">Download my book</button>';
  html += '<label class="btn btn-ghost" style="cursor:pointer;">Import backup<input type="file" accept=".json,application/json,text/plain" id="import-input" style="display:none;"></label>';
  html += '</div></div>';
  return html;
}

function renderApiSettingsBlock(){
  if(!ui.apiDraft){
    var cfg = state.settings.apiConfig || { enabled:false, provider:"anthropic", apiKey:"", model:"" };
    ui.apiDraft = { enabled: !!cfg.enabled, provider: cfg.provider || "anthropic", apiKey: cfg.apiKey || "", model: cfg.model || "" };
  }
  var ad = ui.apiDraft;
  var html = '<div class="card-block"><h4>AI import outside Claude</h4>';
  html += '<p style="font-size:13px;margin-top:-4px;">Photo/link import, auto cover photos, and quick summaries need API access. Inside Claude\'s chat this happens automatically. If you\'ve downloaded this file and opened it in your own browser, add your own API key here to keep using those features.</p>';
  html += '<div class="chip-row" style="margin-bottom:14px;">';
  html += '<button class="chip' + (ad.enabled?" active":"") + '" data-api-enabled="on">Use my own API key</button>';
  html += '<button class="chip' + (!ad.enabled?" active":"") + '" data-api-enabled="off">Off</button>';
  html += '</div>';

  if(ad.enabled){
    html += '<div class="field-group"><label class="field">Provider</label><div class="chip-row">';
    html += '<button class="chip' + (ad.provider==="anthropic"?" active":"") + '" data-api-provider="anthropic">Claude (Anthropic)</button>';
    html += '<button class="chip' + (ad.provider==="openai"?" active":"") + '" data-api-provider="openai">OpenAI</button>';
    html += '<button class="chip' + (ad.provider==="gemini"?" active":"") + '" data-api-provider="gemini">Google Gemini</button>';
    html += '<button class="chip' + (ad.provider==="openrouter"?" active":"") + '" data-api-provider="openrouter">OpenRouter (free models)</button>';
    html += '</div></div>';

    html += '<div class="field-group"><label class="field">API key</label>';
    html += '<input type="password" id="api-key-input" placeholder="' + (ad.provider==="anthropic" ? "sk-ant-..." : ad.provider==="gemini" ? "AIza..." : ad.provider==="openrouter" ? "sk-or-..." : "sk-...") + '" value="' + esc(ad.apiKey) + '"></div>';

    html += '<div class="field-group"><label class="field">Model (optional)</label>';
    html += '<input type="text" id="api-model-input" placeholder="' + (ad.provider==="anthropic" ? "claude-sonnet-5 (default)" : ad.provider==="gemini" ? "gemini-4-hydrogen (default)" : ad.provider==="openrouter" ? "openrouter/free (default)" : "gpt-4o (default)") + '" value="' + esc(ad.model) + '"></div>';

    if(ad.provider === "openai"){
      html += '<p style="font-size:11px;color:var(--ink-soft);">Note: for link/YouTube import and finding cover photos, this automatically uses OpenAI\u2019s web-search-capable model (gpt-4o-search-preview) regardless of the model set above \u2014 that\u2019s required for it to browse the web, and OpenAI bills web searches separately. Some browsers may also block direct calls to OpenAI\u2019s API.</p>';
    }
    if(ad.provider === "openrouter"){
      html += '<p style="font-size:11px;color:var(--ink-soft);">Get a free key at openrouter.ai/keys (no card needed). The default, \u201copenrouter/free\u201d, picks a free model for you, including ones that can read photos. For steadier results, type a specific free model whose name ends in \u201c:free\u201d (browse them at openrouter.ai/collections/free-models). Free models have rate limits, so if you see a busy message, wait a minute. Link import reads the page itself and sends only its text.</p>';
    }
    if(ad.provider === "gemini"){
      html += '<p style="font-size:11px;color:var(--ink-soft);">Get a free key at aistudio.google.com/apikey. Free keys work: link import reads the page itself and sends only its text to Gemini (Google Search isn\u2019t used, since the free tier doesn\u2019t include it), and covers come from the page\u2019s own photo. If you see a quota message, wait a minute or try a different model name.</p>';
    }
    html += '<p style="font-size:11px;color:var(--ink-soft);">Your key is stored only in this browser and sent directly from your browser to ' + (ad.provider==="anthropic"?"Anthropic":ad.provider==="gemini"?"Google":ad.provider==="openrouter"?"OpenRouter":"OpenAI") + '\u2019s API when you use import features. It\u2019s never sent to us or stored anywhere else. Avoid saving a key here on a shared or public computer.</p>';

    html += '<p style="font-size:11px;color:var(--ink-soft);"><strong>Good to know:</strong> free AI models are shared, so they\u2019re sometimes at capacity. When that happens the app retries by itself (up to ' + (ad.provider === 'gemini' || ad.provider === 'openrouter' ? '4' : '2') + ' times) and shows what\u2019s going on. If it still fails, wait a minute or two and try again \u2014 it often works on the next go.</p>';
    html += '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;">';
    html += '<button class="btn btn-primary btn-sm" id="save-api-settings-btn">Save API settings</button>';
    html += '<button class="btn btn-ghost btn-sm" id="test-api-settings-btn">Test connection</button>';
    html += '<button class="btn btn-ghost btn-sm" id="clear-api-settings-btn">Remove key</button>';
    html += '</div>';
    if(syncIsActive()){
      html += '<label class="api-sync-opt"><input type="checkbox" id="api-sync-check"' + (state.settings.syncApiKey ? ' checked' : '') + '> <span><strong>Also save this key in my Recipe Box account</strong> so it\u2019s on all my devices.</span></label>';
      html += '<p style="font-size:11px;color:var(--ink-soft);margin:2px 0 0 24px;"><strong>Please note:</strong> it is stored as plain text in your private Firebase database. Only your login can read it through the app\u2019s rules, but anyone with access to your Firebase project (including you, in the Firebase console) could see it. Use a key you can revoke, and don\u2019t tick this on a shared account. Untick the box any time to delete it from your account.</p>';
    } else {
      html += '<p style="font-size:11px;color:var(--ink-soft);margin-top:8px;">Sign in to sync (above) if you\u2019d like the option to keep this key in your account for all your devices.</p>';
    }
    html += '<div id="api-feedback" class="api-feedback" aria-live="polite">' + (ui.apiFeedback ? ui.apiFeedback : '') + '</div>';
  }
  var sv = state.settings.apiConfig;
  if(sv && sv.apiKey){
    var names = { anthropic: 'Claude', openai: 'OpenAI', gemini: 'Google Gemini', openrouter: 'OpenRouter' };
    html += '<p style="font-size:12px;margin-top:10px;"><strong>' + (sv.enabled ? '\u2713 Saved and in use:' : 'Saved but switched off:') + '</strong> ' + esc(names[sv.provider] || sv.provider) + ' \u00b7 key ending \u2026' + esc(String(sv.apiKey).slice(-4)) + ' \u00b7 ' + esc(sv.model || 'default model') + '</p>';
  }
  html += '</div>';
  return html;
}

/* ---------- add recipe modal ---------- */
function renderAddModal(){
  var d = ui.draft;
  var html = '<div class="overlay" id="modal-overlay"><div class="modal">';
  html += '<button class="modal-close" id="modal-close-btn">&times;</button>';
  html += '<h3>' + (ui.editingRecipeId ? 'Edit recipe' : 'Add a recipe') + '</h3>';
  html += '<div class="add-mode-tabs">';
  html += '<button class="btn btn-sm ' + (d.mode==="manual"?"btn-primary":"btn-ghost") + '" data-mode="manual">Type it in</button>';
  html += '<button class="btn btn-sm ' + (d.mode==="text"?"btn-primary":"btn-ghost") + '" data-mode="text">Paste text</button>';
  html += '<button class="btn btn-sm ' + (d.mode==="photo"?"btn-primary":"btn-ghost") + '" data-mode="photo">From photo(s)</button>';
  html += '<button class="btn btn-sm ' + (d.mode==="url"?"btn-primary":"btn-ghost") + '" data-mode="url">From link / YouTube</button>';
  html += '<button class="btn btn-sm ' + (d.mode==="json"?"btn-primary":"btn-ghost") + '" data-mode="json">.json file</button>';
  html += '</div>';

  if(d.mode === "photo" || d.mode === "url" || d.mode === "text"){
    html += '<div class="chip-row" style="margin-bottom:6px;">';
    html += '<span style="font-size:11px;color:var(--ink-soft);align-self:center;margin-right:2px;">Extraction:</span>';
    html += '<button class="chip' + (!d.useLocalExtraction?" active":"") + '" data-extract-mode="ai">AI (best results)</button>';
    html += '<button class="chip' + (d.useLocalExtraction?" active":"") + '" data-extract-mode="local">Local, no AI (free)</button>';
    html += '</div>';
    if(d.mode === "text"){
      html += '<p style="font-size:11px;color:var(--ink-soft);background:var(--paper);border:1px solid var(--line);border-radius:5px;padding:8px 10px;margin-bottom:12px;">' + (d.useLocalExtraction
        ? 'No AI or key needed. Works best when the text has an \u201cIngredients\u201d heading and a \u201cMethod\u201d (or numbered steps). You can fix anything it gets wrong before saving.'
        : 'AI tidies up even messy text \u2014 a copied web page, a message from a friend, a caption \u2014 into ingredients and steps. Needs API access, same as the other AI options.') + '</p>';
    } else if(d.useLocalExtraction){
      html += '<p style="font-size:11px;color:var(--ink-soft);background:var(--paper);border:1px solid var(--line);border-radius:5px;padding:8px 10px;margin-bottom:12px;">No AI or key needed. For links, this reads structured recipe data already on the page (works well on most recipe sites, weaker on YouTube). For photos, it uses on-device text recognition \u2014 works on clearly printed text, not on photos of a finished dish with no writing, and struggles with handwriting. <strong>Note:</strong> this needs to reach outside sites directly, which only works when this file is downloaded and opened in your own browser \u2014 it\'s blocked while previewing inside Claude\'s chat, where "AI" mode is the one that works instead.</p>';
    } else {
      html += '<p style="font-size:11px;color:var(--ink-soft);background:var(--paper);border:1px solid var(--line);border-radius:5px;padding:8px 10px;margin-bottom:12px;">Best results, including inferring a recipe from a photo of a finished dish. Needs API access \u2014 automatic while this file is open inside Claude\'s chat, or add your own key in Settings if you\'ve downloaded the file.</p>';
    }
  }

  if(d.mode === "text"){
    html += '<div class="field-group"><label class="field">Paste the recipe text</label>';
    html += '<textarea class="paste-box" id="text-input" rows="10" placeholder="Paste a whole recipe here \u2014 title, ingredients and method \u2014 from a website, message, email or notes.">' + esc(d.pasteText) + '</textarea>';
    html += '<button class="btn btn-primary" style="margin-top:10px;" id="extract-text-btn" ' + (d.loading?"disabled":"") + '>' + (d.loading ? "Working it out..." : "Make it a recipe") + '</button>';
    if(d.loading) html += '<div class="status-line"><span class="spinner"></span> Reading your text... <span class="ai-attempt-note"></span></div><div class="status-line" style="font-size:11px;">You can close this window \u2014 it keeps working, and a note at the bottom of the screen lets you come back to it.</div>';
    html += '</div>';
  }

  if(d.mode === "json"){
    html += '<div class="field-group"><label class="field">Import from a .json file</label>';
    html += '<label class="dropzone">Click to choose a .json file<input type="file" accept=".json,application/json,text/plain" id="json-input" style="display:none;"></label>';
    html += '<p style="font-size:11px;color:var(--ink-soft);margin-top:8px;">Understands a shared Recipe Box recipe, a full Recipe Box backup, and recipe data from other apps and sites (schema.org Recipe, or any file with a title, ingredients and steps \u2014 one recipe or a whole list). One recipe opens in the form so you can check it; several are added straight away.</p></div>';
  }

  if(d.mode === "photo"){
    html += '<div class="field-group"><label class="field">Upload up to 5 photos (recipe card, cookbook page, or the dish itself)</label>';
    html += '<label class="dropzone">Click to choose photos<input type="file" accept="image/*" multiple id="photo-input" style="display:none;"></label>';
    if(d.photoPreviews.length){
      html += '<div class="thumbs">';
      d.photoPreviews.forEach(function(p){ html += '<img src="' + p + '">'; });
      html += '</div>';
    }
    html += '<button class="btn btn-primary" style="margin-top:10px;" id="extract-photo-btn" ' + (d.loading?"disabled":"") + '>' + (d.loading ? "Reading photos..." : "Extract recipe") + '</button>';
    if(d.loading) html += '<div class="status-line"><span class="spinner"></span> Looking closely at your photos... <span class="ai-attempt-note"></span></div><div class="status-line" style="font-size:11px;">You can close this window \u2014 it keeps working, and a note at the bottom of the screen lets you come back to it.</div>';
    html += '</div>';
  }

  if(d.mode === "url"){
    html += '<div class="field-group"><label class="field">Recipe URL or YouTube link</label>';
    html += '<input type="url" id="url-input" placeholder="https://..." value="' + esc(d.url) + '">';
    html += '<button class="btn btn-primary" style="margin-top:10px;" id="extract-url-btn" ' + (d.loading?"disabled":"") + '>' + (d.loading ? "Fetching..." : "Extract recipe") + '</button>';
    if(d.loading) html += '<div class="status-line"><span class="spinner"></span> Reading the page... <span class="ai-attempt-note"></span></div><div class="status-line" style="font-size:11px;">You can close this window \u2014 it keeps working, and a note at the bottom of the screen lets you come back to it.</div>';
    html += '<p style="font-size:11px;color:var(--ink-soft);margin-top:6px;">For YouTube, this works best when the recipe is written in the video description.</p></div>';
  }

  if(d.error){
    html += '<p class="error-line">' + esc(d.error) + '</p>';
  }

  if(d.mode === "manual"){
    html += '<div>';
    html += '<div class="field-group"><label class="field">Title</label><input type="text" id="title-input" placeholder="Sunday roast chicken" value="' + esc(d.title) + '"></div>';
    html += '<div class="field-group" style="display:flex;gap:10px;"><div style="flex:1;"><label class="field">Time</label><input type="text" id="time-input" placeholder="e.g. 45 min" maxlength="40" value="' + esc(d.time || '') + '"></div><div style="flex:1;"><label class="field">Portions</label><input type="text" id="servings-input" placeholder="e.g. 4" maxlength="40" value="' + esc(d.servings || '') + '"></div></div>';
    html += '<div class="field-group"><label class="field">Cover photo</label>';
    if(d.cover) html += '<img src="' + d.cover + '" style="width:80px;height:80px;object-fit:cover;border-radius:5px;margin-bottom:8px;display:block;">';
    html += '<div style="display:flex;gap:8px;flex-wrap:wrap;">';
    html += '<label class="btn btn-ghost btn-sm" style="cursor:pointer;">Choose photo<input type="file" accept="image/*" id="cover-input" style="display:none;"></label>';
    html += '<button class="btn btn-ghost btn-sm" id="auto-cover-btn" ' + (d.coverLoading?"disabled":"") + '>' + (d.coverLoading ? "Searching..." : ((d.coverCands && d.coverCands.length > 1 && d.coverCandsFor === d.title.trim()) ? "Try another photo" : "Find a photo for me")) + '</button>';
    html += '</div>';
    if(d.coverLoading) html += '<div class="status-line"><span class="spinner"></span> Looking for a cover photo...</div>';
    html += '</div>';

    html += '<div class="field-group"><label class="field">Ingredients</label>';
    d.ingredients.forEach(function(ing, i){
      html += '<div class="grid3" style="margin-bottom:6px;">';
      html += '<input type="text" placeholder="ingredient" id="ing-name-' + i + '" data-ing-field="name" data-ing-idx="' + i + '" value="' + esc(ing.name) + '">';
      html += '<input type="text" placeholder="amount" id="ing-amount-' + i + '" data-ing-field="amount" data-ing-idx="' + i + '" value="' + esc(ing.amount) + '">';
      html += '<div style="display:flex;gap:4px;"><input type="text" placeholder="unit" id="ing-unit-' + i + '" data-ing-field="unit" data-ing-idx="' + i + '" value="' + esc(ing.unit) + '">';
      html += '<button class="small-x" data-remove-ing="' + i + '">&times;</button></div></div>';
    });
    html += '<button class="btn btn-ghost btn-sm" id="add-ing-row">+ ingredient</button></div>';

    html += '<div class="field-group"><label class="field">Method</label>';
    d.steps.forEach(function(s, i){
      html += '<div class="step-row" data-step-row="' + i + '">';
      if(d.steps.length > 1){
        html += '<div class="reorder"><span class="drag-h" data-drag-step="' + i + '" title="Drag to reorder" aria-hidden="true">\u283f</span>';
        html += '<div class="mv-col"><button type="button" class="mv" id="step-up-' + i + '" data-move-step="' + i + '" data-dir="-1" title="Move step ' + (i+1) + ' up" aria-label="Move step ' + (i+1) + ' up" ' + (i === 0 ? 'disabled' : '') + '>\u25b2</button>';
        html += '<button type="button" class="mv" id="step-down-' + i + '" data-move-step="' + i + '" data-dir="1" title="Move step ' + (i+1) + ' down" aria-label="Move step ' + (i+1) + ' down" ' + (i === d.steps.length - 1 ? 'disabled' : '') + '>\u25bc</button></div></div>';
      }
      html += '<textarea rows="2" id="step-' + i + '" data-step-idx="' + i + '" placeholder="Step ' + (i+1) + '">' + esc(s) + '</textarea>';
      html += '<button class="small-x" data-remove-step="' + i + '">&times;</button></div>';
    });
    html += '<button class="btn btn-ghost btn-sm" id="add-step-row">+ step</button></div>';

    html += '<div class="field-group"><label class="field">Source / reference <small style="font-weight:400;">(optional)</small></label><input type="text" id="source-input" placeholder="e.g. Nana\u2019s recipe card, BBC Good Food, a website" maxlength="200" value="' + esc(d.source || '') + '"></div>';
    html += '<div class="field-group"><label class="field">Tags</label><div class="chip-row">';
    ALL_TAGS.forEach(function(t){
      html += '<button type="button" class="chip draft-tag' + (d.tags.indexOf(t)>-1?" active":"") + '" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
    });
    html += '</div></div>';

    html += '<div style="display:flex;gap:8px;flex-wrap:wrap;"><button class="btn btn-primary" id="save-recipe-btn">' + (ui.editingRecipeId ? 'Save changes' : 'Save recipe') + '</button>';
    html += '<button class="btn btn-ghost" id="tidy-draft-btn" type="button">Tidy up</button></div>';
    if(ui.editingRecipeId){
      var er = state.recipes.filter(function(x){ return x.id === ui.editingRecipeId; })[0];
      html += '<div class="more-opts"><h4>More options</h4>';
      html += '<p style="font-size:12px;color:var(--ink-soft);margin:0 0 10px;">Tidy up and the version switch save your edits first.</p>';
      html += '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">';
      html += '<button class="btn btn-ghost btn-sm" id="edit-tidy-open-btn" type="button">Tidy up with preview\u2026</button>';
      if(er && er.original){
        var viewingO = ui.viewOriginalId === er.id;
        html += '<div class="seg" role="group" aria-label="Version to show"><button type="button" id="ver-current-btn" class="' + (viewingO ? '' : 'on') + '">Current</button><button type="button" id="ver-original-btn" class="' + (viewingO ? 'on' : '') + '">Original</button></div>';
      }
      html += '</div>';
      var lockV = er && (er.unitsLock === 'metric' || er.unitsLock === 'imperial' || er.unitsLock === 'asis') ? er.unitsLock : '';
      html += '<div style="margin-top:12px;"><label class="tag-opt"><input type="checkbox" id="units-lock-cb"' + (lockV ? ' checked' : '') + '> Keep this recipe in its own units (ignore the Settings choice)</label>';
      if(lockV){
        html += '<div class="seg" role="group" aria-label="Units for this recipe" style="margin-top:6px;">';
        [['metric', 'Metric'], ['imperial', 'Imperial'], ['asis', 'As written']].forEach(function(u){
          html += '<button type="button" class="' + (lockV === u[0] ? 'on' : '') + '" data-units-lock="' + u[0] + '">' + u[1] + '</button>';
        });
        html += '</div>';
      }
      html += '</div>';
      html += '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">';
      if(ui.confirmDeleteId === ui.editingRecipeId){
        html += '<span style="font-size:12px;">Delete for good?</span><button class="btn btn-danger btn-sm" id="edit-confirm-delete" type="button">Yes, delete</button><button class="btn btn-ghost btn-sm" id="edit-cancel-delete" type="button">Cancel</button>';
      } else {
        html += '<button class="btn btn-danger btn-sm" id="edit-ask-delete" type="button">Delete recipe</button>';
      }
      html += '</div></div>';
    }
    html += '</div>';
  }

  html += '</div></div>';
  return html;
}

/* ---------- reading form values back from DOM (uncontrolled inputs) ---------- */
function syncDraftFromDom(){
  var d = ui.draft;
  var titleEl = document.getElementById('title-input');
  if(titleEl) d.title = titleEl.value;
  var timeEl = document.getElementById('time-input'); if(timeEl) d.time = timeEl.value;
  var servEl = document.getElementById('servings-input'); if(servEl) d.servings = servEl.value;
  var urlEl = document.getElementById('url-input');
  if(urlEl) d.url = urlEl.value;
  var srcEl = document.getElementById('source-input'); if(srcEl) d.source = srcEl.value;
  var textEl = document.getElementById('text-input');
  if(textEl) d.pasteText = textEl.value;
  d.ingredients.forEach(function(ing, i){
    var n = document.getElementById('ing-name-'+i), a = document.getElementById('ing-amount-'+i), u = document.getElementById('ing-unit-'+i);
    if(n) ing.name = n.value;
    if(a) ing.amount = a.value;
    if(u) ing.unit = u.value;
  });
  d.steps.forEach(function(s, i){
    var el = document.getElementById('step-'+i);
    if(el) d.steps[i] = el.value;
  });
}

/* ---------- event wiring ---------- */
function attachHandlers(){
  if(ui.loaded && ui.bookView){ attachBookViewerHandlers(); return; }
  if(ui.loaded && !sync.user){ attachSyncHandlers(); return; }
  attachAiPillHandlers();
  var settingsExportBtn = document.getElementById('settings-export-btn');
  if(settingsExportBtn) settingsExportBtn.onclick = exportBackup;
  var photoToolsBtn = document.getElementById('photo-tools-btn');
  if(photoToolsBtn) photoToolsBtn.onclick = function(){
    ui.photoToolsBusy = true; ui.photoToolsMsg = ''; render();
    loadTesseract().then(function(){
      var cv = document.createElement('canvas'); cv.width = 240; cv.height = 70;
      var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, 240, 70); cx.fillStyle = '#000'; cx.font = '28px sans-serif'; cx.fillText('2 eggs', 10, 45);
      return Tesseract.recognize(cv, 'eng');
    }).then(function(){
      ui.photoToolsBusy = false; ui.photoToolsMsg = '<strong style="color:var(--basil-dark);">\u2713 Photo-reading tools downloaded.</strong>' + (offlineState.ready ? ' They\u2019re saved for offline use.' : ' (They\u2019ll be saved for offline once the offline setup above is ready.)'); render();
    }).catch(function(err){
      ui.photoToolsBusy = false; ui.photoToolsMsg = '<span style="color:var(--brick);">Couldn\u2019t download them (' + esc(String((err && err.message) || err).slice(0, 80)) + '). Check your connection and try again.</span>'; render();
    });
  };
  var recoverBtn = document.getElementById('recover-btn');
  if(recoverBtn) recoverBtn.onclick = function(){ var n = restoreFromSnapshots(); alert(n + " recipe" + (n === 1 ? "" : "s") + " restored."); };
  var importInput = document.getElementById('import-input');
  if(importInput) importInput.onchange = importBackup;
  var syncChipBtn = document.getElementById('sync-chip-btn');
  if(syncChipBtn) syncChipBtn.onclick = function(){ ui.tab = "settings"; ui.openRecipeId = null; render(); };

  var tabBtns = document.querySelectorAll('.tab-btn');
  tabBtns.forEach(function(btn){
    btn.onclick = function(){ bkPrintCleanup(); ui.bookPreview = null; ui.tab = btn.getAttribute('data-tab'); ui.openRecipeId = null; ui.pantryNote = ''; ui.shopMenu = false; ui.confirmClearShop = false; render(); };
  });

  if(ui.tab === "recipes"){
    var openRecipe = state.recipes.find(function(r){ return r.id === ui.openRecipeId; });
    if(!openRecipe){
      attachRecipeListHandlers();
    } else {
      attachRecipeDetailHandlers(openRecipe);
    }
  } else if(ui.tab === "pantry"){
    attachPantryHandlers();
  } else if(ui.tab === "book"){
    attachBookHandlers();
  } else if(ui.tab === "settings"){
    attachSettingsHandlers();
  }
  if(ui.bookPreview && ui.tab === "book") attachBookPreviewHandlers();

  if(ui.showAdd){
    attachModalHandlers();
  }
  attachOverlayHandlers();
}

/* tidy-up preview and incoming-share prompt: shown over any tab, so wired up regardless of which tab is open */
function attachOverlayHandlers(){
  attachReaderHandlers();
  var coverOverlay = document.getElementById('cover-overlay');
  if(coverOverlay) coverOverlay.onclick = function(e){ if(e.target === coverOverlay && ui.coverPick && !ui.coverPick.saving){ ui.coverPick = null; render(); } };
  var coverCancel = document.getElementById('cover-cancel-btn');
  if(coverCancel) coverCancel.onclick = function(){ ui.coverPick = null; render(); };
  var coverNext = document.getElementById('cover-next-btn');
  if(coverNext) coverNext.onclick = function(){ ui.coverPick.idx = (ui.coverPick.idx + 1) % ui.coverPick.cands.length; render(); };
  var coverUse = document.getElementById('cover-use-btn');
  if(coverUse) coverUse.onclick = function(){
    var c = ui.coverPick;
    var rr = state.recipes.filter(function(x){ return x.id === c.recipeId; })[0];
    if(!rr){ ui.coverPick = null; render(); return; }
    c.saving = true; render();
    toLocalCover(c.cands[c.idx]).then(function(res){
      rr.cover = res.cover; rr.coverIsWebLink = res.web;
      ui.coverPick = null;
      saveState();
    });
  };
  var tidyOverlay = document.getElementById('tidy-overlay');
  if(tidyOverlay) tidyOverlay.onclick = function(e){ if(e.target === tidyOverlay && ui.tidy && !ui.tidy.loading){ ui.tidy = null; render(); } };
  document.querySelectorAll('[data-tidy-tag]').forEach(function(cb){
    cb.onchange = function(){ if(ui.tidy){ if(!ui.tidy.tagSel) ui.tidy.tagSel = {}; ui.tidy.tagSel[cb.getAttribute('data-tidy-tag')] = cb.checked; render(); } };
  });
  document.querySelectorAll('[data-tidy-untag]').forEach(function(cb){
    cb.onchange = function(){ if(ui.tidy){ if(!ui.tidy.untagSel) ui.tidy.untagSel = {}; ui.tidy.untagSel[cb.getAttribute('data-tidy-untag')] = cb.checked; render(); } };
  });
  var dietAiBtn = document.getElementById('tidy-diet-ai-btn');
  if(dietAiBtn) dietAiBtn.onclick = function(){
    var t = ui.tidy; if(!t || !t.after) return;
    var rr = state.recipes.filter(function(x){ return x.id === t.recipeId; })[0]; if(!rr) return;
    var base = (t.after.tags || rr.tags || []);
    var o = tagOptionsFor(t.after.title || rr.title, t.after.ingredients, base);
    var labels = o.diets.map(function(d){ return d.tag; });
    if(!labels.length) return;
    t.aiCheck = { loading: true };
    render();
    checkDietAI(t.after.title || rr.title, t.after.ingredients, labels).then(function(res){
      if(ui.tidy !== t) return;
      var clean = {};
      labels.forEach(function(l){ var v = res[l]; if(v && typeof v === 'object'){ clean[l] = { ok: v.ok !== false, concerns: (Array.isArray(v.concerns) ? v.concerns : []).map(String).filter(Boolean) }; if(clean[l].ok === false) t.tagSel[l] = false; } });
      t.aiCheck = { res: clean };
      render();
    }).catch(function(err){
      if(ui.tidy !== t) return;
      t.aiCheck = { error: friendlyErrorMessage(err, "Couldn\u2019t reach the AI for a second opinion.") };
      render();
    });
  };
  var tidyCancel = document.getElementById('tidy-cancel-btn');
  if(tidyCancel) tidyCancel.onclick = function(){ ui.tidy = null; render(); };
  var tidyApply = document.getElementById('tidy-apply-btn');
  if(tidyApply) tidyApply.onclick = function(){
    var t = ui.tidy;
    var rr = state.recipes.filter(function(x){ return x.id === t.recipeId; })[0];
    if(rr){
      var madeSnap = snapshotOriginal(rr), beforeCore = coreOf(rr);
      rr.title = t.after.title || rr.title;
      rr.ingredients = t.after.ingredients;
      rr.steps = t.after.steps;
      var finalTags = (t.after.tags || rr.tags || []).slice();
      var o2 = tagOptionsFor(t.after.title || rr.title, t.after.ingredients, finalTags);
      o2.conflicts.forEach(function(c){ if(t.untagSel && t.untagSel[c.tag] !== false){ finalTags = finalTags.filter(function(x){ return x !== c.tag; }); } });
      o2.cats.forEach(function(tag){ if(!t.tagSel || t.tagSel[tag] !== false){ if(finalTags.indexOf(tag) === -1) finalTags.push(tag); } });
      o2.diets.forEach(function(d){ if(t.tagSel && t.tagSel[d.tag] === true){ if(finalTags.indexOf(d.tag) === -1) finalTags.push(d.tag); } });
      rr.tags = finalTags;
      if(t.after.time && !rr.time) rr.time = t.after.time;
      if(t.after.servings && !rr.servings) rr.servings = t.after.servings;
      rr.stepsQuick = null; rr.stepsGuided = null;
      dropOriginalIfUnchanged(rr, madeSnap, beforeCore);
    }
    ui.tidy = null; ui.detailLevelOverride = null;
    saveState();
  };
  var tidyLocal = document.getElementById('tidy-local-btn');
  if(tidyLocal) tidyLocal.onclick = function(){
    var rr = state.recipes.filter(function(x){ return x.id === ui.tidy.recipeId; })[0];
    var res = tidyRecipeLocal(rr);
    ui.tidy = { recipeId: rr.id, source: "local", after: res, changes: res.changes, loading: false, error: "" };
    render();
  };
  var tidyAi = document.getElementById('tidy-ai-btn');
  if(tidyAi) tidyAi.onclick = function(){
    var rid = ui.tidy.recipeId;
    var rr = state.recipes.filter(function(x){ return x.id === rid; })[0];
    ui.tidy = { recipeId: rid, source: "ai", after: null, changes: [], loading: true, error: "" };
    render();
    generateTidyAI(rr).then(function(after){
      if(!ui.tidy || ui.tidy.recipeId !== rid) return;
      ui.tidy = { recipeId: rid, source: "ai", after: after, changes: [], loading: false, error: "" };
      render();
    }).catch(function(err){
      var res = tidyRecipeLocal(rr);
      ui.tidy = { recipeId: rid, source: "local", after: res, changes: res.changes, loading: false, error: friendlyErrorMessage(err, "Couldn't reach the AI \u2014 showing the simple tidy-up instead.") };
      render();
    });
  };

  var shareAccept = document.getElementById('share-accept-btn');
  if(shareAccept) shareAccept.onclick = function(){
    var g = ui.pendingShare.recipe;
    var res = addImportedRecipes([g]);
    clearPendingShare();
    saveState();
    if(!res.added) alert('You already have \u201c' + g.title + '\u201d in your recipes.');
    else { ui.tab = "recipes"; ui.openRecipeId = null; render(); }
  };
  var shareReview = document.getElementById('share-review-btn');
  if(shareReview) shareReview.onclick = function(){
    var g = ui.pendingShare.recipe;
    clearPendingShare();
    if(!(ui.draft && ui.draft.loading)) ui.draft = freshDraft(); ui.editingRecipeId = null; ui.showAdd = true; ui.tab = "recipes"; ui.openRecipeId = null;
    loadRecipeIntoForm(g); ui.draft.error = "Shared with you \u2014 edit anything you like, then save.";
    render();
  };
  var shareDismiss = document.getElementById('share-dismiss-btn');
  if(shareDismiss) shareDismiss.onclick = function(){ clearPendingShare(); render(); };
}

function attachRecipeListHandlers(){
  var searchInput = document.getElementById('search-input');
  if(searchInput){
    searchInput.oninput = function(){ ui.search = searchInput.value; render(); };
  }
  var addBtn = document.getElementById('add-recipe-btn');
  if(addBtn) addBtn.onclick = function(){ if(!(ui.draft && ui.draft.loading)) ui.draft = freshDraft(); ui.editingRecipeId = null; ui.showAdd = true; render(); };

  document.querySelectorAll('.filter-chip').forEach(function(chip){
    chip.onclick = function(){
      var t = chip.getAttribute('data-tag');
      var idx = ui.activeFilters.indexOf(t);
      if(idx>-1) ui.activeFilters.splice(idx,1); else ui.activeFilters.push(t);
      render();
    };
  });

  var ncb = document.getElementById('new-collection-btn');
  if(ncb) ncb.onclick = function(){
    var nm = prompt('Name your collection (e.g. Sunday roasts, Christmas, Quick weeknights):');
    var c = createCollection(nm);
    if(c){ state.settings.recipeView = 'c:' + c.id; saveState(); }
  };
  var rnb = document.getElementById('rename-collection-btn');
  if(rnb) rnb.onclick = function(){
    var cid = String(state.settings.recipeView).slice(2), c = collectionsList().filter(function(x){ return x.id === cid; })[0];
    if(!c) return;
    var nm = String(prompt('Rename collection:', c.name) || '').trim().slice(0, 40);
    if(nm){ c.name = nm; saveState(); }
  };
  var dlb = document.getElementById('delete-collection-btn');
  if(dlb) dlb.onclick = function(){
    var cid = String(state.settings.recipeView).slice(2), c = collectionsList().filter(function(x){ return x.id === cid; })[0];
    if(!c || !confirm('Delete the collection \u201c' + c.name + '\u201d? The recipes stay in your recipe box.')) return;
    state.settings.collections = collectionsList().filter(function(x){ return x.id !== cid; });
    state.recipes.forEach(function(r){ if(inCollection(r, cid)) setInCollection(r, cid, false); });
    state.settings.recipeView = 'all';
    saveState();
  };
  document.querySelectorAll('.view-chip').forEach(function(chip){
    chip.onclick = function(){ state.settings.recipeView = chip.getAttribute('data-view'); saveState(); };
  });
  document.querySelectorAll('[data-rep]').forEach(function(btn){
    btn.onclick = function(e){
      if(e && e.stopPropagation) e.stopPropagation();
      var id = btn.getAttribute('data-rep'), cur = state.recipes.filter(function(x){ return x.id === id; })[0];
      setShelf(id, cur && shelfOf(cur) === 'repertoire' ? 'box' : 'repertoire');
    };
  });

  document.querySelectorAll('[data-open]').forEach(function(card){
    card.onclick = function(){
      ui.openRecipeId = card.getAttribute('data-open');
      ui.detailQuantitiesOverride = null;
      ui.detailLevelOverride = null;
      ui.detailNote = "";
      ui.shareMenu = false; ui.readMenu = false;
      ui.confirmDeleteId = null; ui.viewOriginalId = null;
      render();
    };
  });
}

function attachRecipeDetailHandlers(r){
  document.querySelectorAll('[data-shelf]').forEach(function(b){ b.onclick = function(){ setShelf(r.id, b.getAttribute('data-shelf')); }; });
  document.querySelectorAll('[data-col-toggle]').forEach(function(b){
    b.onclick = function(){ var cid = b.getAttribute('data-col-toggle'); setInCollection(r, cid, !inCollection(r, cid)); saveState(); };
  });
  var ncd = document.getElementById('detail-new-collection');
  if(ncd) ncd.onclick = function(){
    var c = createCollection(prompt('Name your collection (e.g. Sunday roasts, Christmas):'));
    if(c){ setInCollection(r, c.id, true); saveState(); }
  };
  var mt = document.getElementById('made-today-btn');
  if(mt) mt.onclick = function(){ r.lastMade = todayIso(); saveState(); };
  var mc = document.getElementById('made-clear-btn');
  if(mc) mc.onclick = function(){ delete r.lastMade; saveState(); };
  var backBtn = document.getElementById('back-to-list');
  if(backBtn) backBtn.onclick = function(){ ui.openRecipeId = null; render(); };

  var addShopBtn = document.getElementById('add-to-shopping');
  if(addShopBtn) addShopBtn.onclick = function(){
    var items = displayIngredients(r.ingredients, r).map(function(i){ return [i.amount, i.unit, i.name].filter(Boolean).join(" ").trim(); });
    items.forEach(function(name){ state.shopping.push({id:uid(), name:name, checked:false}); });
    saveState();
  };

  var makePhotoInput = document.getElementById('make-photo-input');
  if(makePhotoInput){
    makePhotoInput.onchange = function(e){
      var file = e.target.files[0];
      if(!file) return;
      resizeImage(file, 700, 0.7).then(function(dataUrl){
        r.makePhotos = (r.makePhotos||[]).concat([dataUrl]);
        saveState();
      });
    };
  }

  var toggleQtyBtn = document.getElementById('toggle-quantities');
  if(toggleQtyBtn) toggleQtyBtn.onclick = function(){
    var current = ui.detailQuantitiesOverride !== null ? ui.detailQuantitiesOverride : state.settings.showQuantities;
    ui.detailQuantitiesOverride = !current;
    render();
  };

  document.querySelectorAll('[data-level]').forEach(function(b){
    b.onclick = function(){ setMethodLevel(r, b.getAttribute('data-level')); };
  });
  var regenBtn = document.getElementById('regen-level-btn');
  if(regenBtn) regenBtn.onclick = function(){
    var lv = ui.detailLevelOverride || state.settings.detailLevel;
    if(lv === "quick") r.stepsQuick = null; else if(lv === "guided") r.stepsGuided = null; else return;
    setMethodLevel(r, lv);
  };
  var showCur = document.getElementById('show-current-btn');
  if(showCur) showCur.onclick = function(){ ui.viewOriginalId = null; render(); };
  var editBtn = document.getElementById('edit-recipe-btn');
  if(editBtn) editBtn.onclick = function(){ openEditModal(r); };

  warmShareLink(r);
  var readMenuBtn = document.getElementById('read-menu-btn');
  if(readMenuBtn) readMenuBtn.onclick = function(e){ e.stopPropagation(); ui.readMenu = !ui.readMenu; ui.shareMenu = false; render(); };
  function startRead(which){ ui.readMenu = false; readerStart(which); }
  var rdi = document.getElementById('rd-start-ing'); if(rdi) rdi.onclick = function(){ startRead('ingredients'); };
  var rdm = document.getElementById('rd-start-method'); if(rdm) rdm.onclick = function(){ startRead('method'); };
  var rda = document.getElementById('rd-start-all'); if(rda) rda.onclick = function(){ startRead('all'); };
  var rdsm = document.getElementById('rd-stopeach-menu'); if(rdsm) rdsm.onchange = function(){ ui.readStopEach = rdsm.checked; saveReadPrefs(); };
  var shareMenuBtn = document.getElementById('share-menu-btn');
  if(shareMenuBtn) shareMenuBtn.onclick = function(e){
    e.stopPropagation(); ui.shareMenu = !ui.shareMenu; ui.readMenu = false;
    if(ui.shareMenu) warmShortLink(r);   /* made while the menu is open so the tap can use it instantly */
    render();
  };
  function menuAction(id, fn){
    var el = document.getElementById(id);
    if(el) el.onclick = function(){ ui.shareMenu = false; fn(); render(); };
  }
  menuAction('share-whatsapp-btn', function(){ shareOnWhatsApp(r); });
  menuAction('share-link-btn', function(){ copyShareLink(r); });
  menuAction('share-copy-btn', function(){ copyRecipeAsText(r); });
  menuAction('share-ing-wa-btn', function(){ sharePlainText('whatsapp', ingredientsShareText(r), r.title); });
  menuAction('share-ing-copy-btn', function(){ sharePlainText('copy', ingredientsShareText(r), r.title, 'Ingredients copied \u2014 paste them anywhere.'); });
  menuAction('share-ing-native-btn', function(){ sharePlainText('native', ingredientsShareText(r), r.title); });
  menuAction('share-print-btn', function(){ setTimeout(function(){ try{ window.print(); }catch(e){ alert("Couldn't open the print dialog from here \u2014 try your browser's own Print option."); } }, 60); });
  menuAction('share-download-btn', function(){ exportSingleRecipe(r); });
  menuAction('share-native-btn', function(){
    if(shareNeedsHosting()) return;
    navigator.share({ title: r.title, text: '\u201c' + r.title + '\u201d \u2014 open this link to add it to your Recipe Box:', url: getShareLink(r) }).catch(function(){});
  });
  var findCoverBtn = document.getElementById('find-cover-btn');
  if(findCoverBtn) findCoverBtn.onclick = function(){
    ui.coverPick = { recipeId: r.id, cands: [], idx: 0, loading: true, saving: false };
    render();
    findCoverCandidates(r).then(function(list){
      if(!ui.coverPick || ui.coverPick.recipeId !== r.id) return;
      ui.coverPick.cands = list; ui.coverPick.idx = 0; ui.coverPick.loading = false;
      render();
    });
  };

}

function attachPantryHandlers(){
  document.querySelectorAll('[data-shop-toggle]').forEach(function(cb){
    cb.onchange = function(){
      var id = cb.getAttribute('data-shop-toggle');
      var item = state.shopping.find(function(i){ return i.id === id; });
      if(item) item.checked = !item.checked;
      saveState();
    };
  });
  document.querySelectorAll('[data-shop-remove]').forEach(function(btn){
    btn.onclick = function(){
      var id = btn.getAttribute('data-shop-remove');
      state.shopping = state.shopping.filter(function(i){ return i.id !== id; });
      saveState();
    };
  });
  function moveToPantry(ids){
    var moved = [], already = [];
    state.shopping.forEach(function(i){
      if(ids.indexOf(i.id) === -1) return;
      var match = findPantryMatch(i.name);
      if(match){ already.push(pantryNiceName(i.name).toLowerCase() + (pantryNames(i.name).core !== pantryNames(i.name).clean ? ' (you already have ' + match.name.toLowerCase() + ')' : '')); return; }
      var nice = pantryNiceName(i.name);
      if(nice) { state.pantry.push({ id: uid(), name: nice }); moved.push(nice.toLowerCase()); }
    });
    state.shopping = state.shopping.filter(function(i){ return ids.indexOf(i.id) === -1; });
    var note = '';
    if(moved.length) note += 'Added to pantry: ' + moved.join(', ') + '.';
    if(already.length) note += (note ? ' ' : '') + 'Already in your pantry, so not added again: ' + already.join(', ') + '.';
    ui.pantryNote = note;
    saveState();
  }
  document.querySelectorAll('[data-shop-to-pantry]').forEach(function(btn){
    btn.onclick = function(){ moveToPantry([btn.getAttribute('data-shop-to-pantry')]); };
  });
  var tickedBtn = document.getElementById('shop-ticked-to-pantry');
  if(tickedBtn) tickedBtn.onclick = function(){
    moveToPantry(state.shopping.filter(function(i){ return i.checked; }).map(function(i){ return i.id; }));
  };
  document.querySelectorAll('[data-pantry-remove]').forEach(function(btn){
    btn.onclick = function(){
      var id = btn.getAttribute('data-pantry-remove');
      state.pantry = state.pantry.filter(function(i){ return i.id !== id; });
      saveState();
    };
  });
  var shopAddBtn = document.getElementById('shop-add-btn');
  var shopInput = document.getElementById('shop-input');
  function addShop(){
    if(shopInput && shopInput.value.trim()){
      state.shopping.push({id:uid(), name:shopInput.value.trim(), checked:false});
      saveState();
    }
  }
  if(shopAddBtn) shopAddBtn.onclick = addShop;
  if(shopInput) shopInput.onkeydown = function(e){ if(e.key==='Enter') addShop(); };

  var pantryAddBtn = document.getElementById('pantry-add-btn');
  var shopMenuBtn = document.getElementById('shop-share-menu-btn');
  if(shopMenuBtn) shopMenuBtn.onclick = function(e){ e.stopPropagation(); ui.shopMenu = !ui.shopMenu; ui.confirmClearShop = false; render(); };
  function shopShare(how){
    ui.shopMenu = false;
    var text = shoppingListText();
    if(!text){ alert("Nothing left to buy \u2014 everything on the list is ticked."); render(); return; }
    sharePlainText(how, text, 'Shopping list', 'Shopping list copied \u2014 paste it anywhere.');
    render();
  }
  var swa = document.getElementById('shop-share-wa'); if(swa) swa.onclick = function(){ shopShare('whatsapp'); };
  var sna = document.getElementById('shop-share-native'); if(sna) sna.onclick = function(){ shopShare('native'); };
  var scp = document.getElementById('shop-share-copy'); if(scp) scp.onclick = function(){ shopShare('copy'); };
  var sct = document.getElementById('shop-clear-ticked');
  if(sct) sct.onclick = function(){
    var n = state.shopping.filter(function(i){ return i.checked; }).length;
    state.shopping = state.shopping.filter(function(i){ return !i.checked; });
    ui.pantryNote = 'Cleared ' + n + ' ticked item' + (n === 1 ? '' : 's') + '.';
    saveState();
  };
  var sca = document.getElementById('shop-clear-all'); if(sca) sca.onclick = function(){ ui.confirmClearShop = true; render(); };
  var scn = document.getElementById('shop-clear-no'); if(scn) scn.onclick = function(){ ui.confirmClearShop = false; render(); };
  var scy = document.getElementById('shop-clear-yes');
  if(scy) scy.onclick = function(){
    var n = state.shopping.length;
    state.shopping = []; ui.confirmClearShop = false;
    ui.pantryNote = 'Cleared the shopping list (' + n + ' item' + (n === 1 ? '' : 's') + ').';
    saveState();
  };
  var mergeBtn = document.getElementById('pantry-merge-btn');
  if(mergeBtn) mergeBtn.onclick = function(){
    var seen = {}, kept = [], removed = [];
    state.pantry.forEach(function(p){
      var c = pantryNames(p.name).core;
      if(c && seen[c]){ removed.push(p.name); return; }
      if(c) seen[c] = true;
      kept.push(p);
    });
    state.pantry = kept;
    ui.pantryNote = 'Merged duplicates \u2014 removed: ' + removed.join(', ') + '.';
    saveState();
  };
  var pantryInput = document.getElementById('pantry-input');
  function addPantry(){
    if(pantryInput && pantryInput.value.trim()){
      var match = findPantryMatch(pantryInput.value);
      if(match){ ui.pantryNote = 'You already have \u201c' + match.name + '\u201d in your pantry, so I didn\u2019t add \u201c' + pantryInput.value.trim() + '\u201d again.'; render(); return; }
      ui.pantryNote = '';
      state.pantry.push({id:uid(), name:pantryInput.value.trim()});
      saveState();
    }
  }
  if(pantryAddBtn) pantryAddBtn.onclick = addPantry;
  if(pantryInput) pantryInput.onkeydown = function(e){ if(e.key==='Enter') addPantry(); };
}

function attachSettingsHandlers(){
  document.querySelectorAll('[data-set-units]').forEach(function(btn){
    btn.onclick = function(){ state.settings.units = btn.getAttribute('data-set-units'); saveState(); };
  });
  document.querySelectorAll('[data-set-layout]').forEach(function(btn){
    btn.onclick = function(){ state.settings.layout = btn.getAttribute('data-set-layout'); saveState(); };
  });
  document.querySelectorAll('[data-set-qty]').forEach(function(btn){
    btn.onclick = function(){ state.settings.showQuantities = btn.getAttribute('data-set-qty') === 'on'; saveState(); };
  });
  document.querySelectorAll('[data-set-start]').forEach(function(btn){
    btn.onclick = function(){ state.settings.startView = btn.getAttribute('data-set-start'); saveState(); };
  });
  document.querySelectorAll('[data-set-detail]').forEach(function(btn){
    btn.onclick = function(){ state.settings.detailLevel = btn.getAttribute('data-set-detail'); saveState(); };
  });

  if(!ui.apiDraft){
    var cfg = state.settings.apiConfig || { enabled:false, provider:"anthropic", apiKey:"", model:"" };
    ui.apiDraft = { enabled: !!cfg.enabled, provider: cfg.provider || "anthropic", apiKey: cfg.apiKey || "", model: cfg.model || "" };
  }
  var ad = ui.apiDraft;

  function syncApiDraftFromDom(){
    var keyEl = document.getElementById('api-key-input');
    var modelEl = document.getElementById('api-model-input');
    if(keyEl) ad.apiKey = keyEl.value;
    if(modelEl) ad.model = modelEl.value;
  }

  document.querySelectorAll('[data-api-enabled]').forEach(function(btn){
    btn.onclick = function(){
      syncApiDraftFromDom();
      ad.enabled = btn.getAttribute('data-api-enabled') === 'on';
      if(!ad.enabled){
        /* "Off" takes effect straight away (the key stays saved so turning it back on is easy) */
        state.settings.apiConfig = Object.assign({ provider: "anthropic", apiKey: "", model: "" }, state.settings.apiConfig, { enabled: false });
        saveState();
      } else render();
    };
  });
  document.querySelectorAll('[data-api-provider]').forEach(function(btn){
    btn.onclick = function(){ syncApiDraftFromDom(); ad.provider = btn.getAttribute('data-api-provider'); render(); };
  });
  var saveApiBtn = document.getElementById('save-api-settings-btn');
  if(saveApiBtn) saveApiBtn.onclick = function(){
    syncApiDraftFromDom();
    state.settings.apiConfig = { enabled: ad.enabled, provider: ad.provider, apiKey: ad.apiKey.trim(), model: ad.model.trim() };
    ui.apiFeedback = ad.apiKey.trim() ? '<span style="color:var(--basil-dark);font-weight:600;">\u2713 Saved on this device.</span> Tap \u201cTest connection\u201d to check the key works.' : '<span style="color:var(--brick);">No key entered \u2014 nothing to save yet.</span>';
    saveState();
    if(state.settings.syncApiKey && ad.apiKey.trim()) pushApiKeyToCloud().catch(function(){});
    setTimeout(function(){ var f = document.getElementById('api-feedback'); if(f) f.scrollIntoView && f.scrollIntoView({ block: 'nearest' }); }, 50);
  };
  var syncChk = document.getElementById('api-sync-check');
  if(syncChk) syncChk.onchange = function(){
    syncApiDraftFromDom();
    if(syncChk.checked){
      if(!ad.apiKey.trim()){ syncChk.checked = false; ui.apiFeedback = '<span style="color:var(--brick);">Paste and save a key first, then tick the box.</span>'; render(); return; }
      if(!confirm("Save your API key in your Recipe Box account?\n\nIt is stored as plain text in your private Firebase database. Only your login can read it through the app, but anyone with access to your Firebase project could see it. You can untick the box any time to delete it from your account.")){ syncChk.checked = false; return; }
      state.settings.apiConfig = { enabled: ad.enabled, provider: ad.provider, apiKey: ad.apiKey.trim(), model: ad.model.trim() };
      state.settings.syncApiKey = true; saveState(true);
      pushApiKeyToCloud().then(function(){ ui.apiFeedback = '<span style="color:var(--basil-dark);font-weight:600;">\u2713 Saved in your account.</span> It will appear on your other devices when you sign in. Untick to remove it.'; render(); })
        .catch(function(err){ state.settings.syncApiKey = false; saveState(true); ui.apiFeedback = '<span style="color:var(--brick);">Couldn\u2019t save it to your account (' + esc(friendlySyncError(err)) + ').</span>'; render(); });
    } else {
      state.settings.syncApiKey = false; saveState(true);
      removeApiKeyFromCloud().then(function(){ ui.apiFeedback = '<span style="color:var(--basil-dark);font-weight:600;">\u2713 Removed from your account.</span> It stays on this device only.'; render(); })
        .catch(function(err){ ui.apiFeedback = '<span style="color:var(--brick);">Couldn\u2019t reach your account to remove it (' + esc(friendlySyncError(err)) + '). Try again.</span>'; state.settings.syncApiKey = true; render(); });
    }
  };
  var testApiBtn = document.getElementById('test-api-settings-btn');
  if(testApiBtn) testApiBtn.onclick = function(){
    syncApiDraftFromDom();
    if(!ad.apiKey.trim()){ ui.apiFeedback = '<span style="color:var(--brick);">Paste a key first.</span>'; render(); return; }
    state.settings.apiConfig = { enabled: ad.enabled, provider: ad.provider, apiKey: ad.apiKey.trim(), model: ad.model.trim() };
    saveState(true);
    ui.apiFeedback = '<span class="spinner" style="display:inline-block;vertical-align:middle;"></span> Testing\u2026 <span class="ai-attempt-note"></span>';
    render();
    runAI({ prompt: "Reply with just the word OK.", images: [], useWebSearch: false, maxTokens: 20 }).then(function(t){
      ui.apiFeedback = '<span style="color:var(--basil-dark);font-weight:600;">\u2713 It works</span> \u2014 the AI replied: \u201c' + esc(String(t).trim().slice(0, 40)) + '\u201d. Saved on this device.';
      render();
    }).catch(function(err){
      ui.apiFeedback = '<span style="color:var(--brick);">\u2717 ' + esc(friendlyErrorMessage(err, "That didn\u2019t work")) + '</span> <span style="color:var(--ink-soft);">Your key is still saved; free models are sometimes busy, so it can be worth trying again.</span>';
      render();
    });
  };
  var clearApiBtn = document.getElementById('clear-api-settings-btn');
  if(clearApiBtn) clearApiBtn.onclick = function(){
    ui.apiDraft = { enabled: false, provider: "anthropic", apiKey: "", model: "" };
    state.settings.apiConfig = { enabled: false, provider: "anthropic", apiKey: "", model: "" };
    if(state.settings.syncApiKey){ state.settings.syncApiKey = false; removeApiKeyFromCloud().catch(function(){}); }
    saveState();
  };

  attachSyncHandlers();
}

function attachModalHandlers(){
  var overlay = document.getElementById('modal-overlay');
  if(overlay) overlay.onclick = function(e){ if(e.target === overlay){ ui.showAdd = false; ui.editingRecipeId = null; render(); } };
  var closeBtn = document.getElementById('modal-close-btn');
  if(closeBtn) closeBtn.onclick = function(){ ui.showAdd = false; ui.editingRecipeId = null; render(); };

  document.querySelectorAll('.add-mode-tabs [data-mode]').forEach(function(btn){
    btn.onclick = function(){ syncDraftFromDom(); ui.draft.mode = btn.getAttribute('data-mode'); ui.draft.error=""; render(); };
  });

  var d = ui.draft;

  document.querySelectorAll('[data-extract-mode]').forEach(function(btn){
    btn.onclick = function(){ syncDraftFromDom(); d.useLocalExtraction = btn.getAttribute('data-extract-mode') === 'local'; d.error=""; render(); };
  });

  var photoInput = document.getElementById('photo-input');
  if(photoInput){
    photoInput.onchange = function(e){
      var files = Array.prototype.slice.call(e.target.files, 0, 5);
      d.photoFiles = files;
      Promise.all(files.map(function(f){ return resizeImage(f, 500, 0.6); })).then(function(previews){
        d.photoPreviews = previews;
        render();
      });
    };
  }
  var extractPhotoBtn = document.getElementById('extract-photo-btn');
  if(extractPhotoBtn) extractPhotoBtn.onclick = function(){ d.useLocalExtraction ? extractFromPhotosLocal() : extractFromPhotos(); };

  var textInput = document.getElementById('text-input');
  if(textInput) textInput.oninput = function(){ d.pasteText = textInput.value; };
  var extractTextBtn = document.getElementById('extract-text-btn');
  if(extractTextBtn) extractTextBtn.onclick = function(){ d.useLocalExtraction ? extractFromTextLocal() : extractFromText(); };
  var jsonInput = document.getElementById('json-input');
  if(jsonInput) jsonInput.onchange = function(e){
    var f = e.target.files[0];
    if(!f) return;
    readJsonFile(f, true);
    e.target.value = "";
  };

  var urlInput = document.getElementById('url-input');
  if(urlInput) urlInput.oninput = function(){ d.url = urlInput.value; };
  var extractUrlBtn = document.getElementById('extract-url-btn');
  if(extractUrlBtn) extractUrlBtn.onclick = function(){ d.useLocalExtraction ? extractFromUrlLocal() : extractFromUrl(); };

  if(d.mode === "manual"){
    var titleInput = document.getElementById('title-input');
    if(titleInput) titleInput.oninput = function(){ d.title = titleInput.value; };
    var timeInput = document.getElementById('time-input'); if(timeInput) timeInput.oninput = function(){ d.time = timeInput.value; };
    var servInput = document.getElementById('servings-input'); if(servInput) servInput.oninput = function(){ d.servings = servInput.value; };

    var coverInput = document.getElementById('cover-input');
    if(coverInput){
      coverInput.onchange = function(e){
        var file = e.target.files[0];
        if(!file) return;
        resizeImage(file, 700, 0.7).then(function(dataUrl){ d.cover = dataUrl; d.coverIsWebLink = false; render(); });
      };
    }

    var autoCoverBtn = document.getElementById('auto-cover-btn');
    if(autoCoverBtn){
      autoCoverBtn.onclick = function(){
        syncDraftFromDom();
        var title = d.title.trim();
        if(!title){ d.error = "Add a title first so I know what to search for."; render(); return; }
        if(d.coverCands && d.coverCandsFor === title && d.coverCands.length){
          d.coverIdx = (d.coverIdx + 1) % d.coverCands.length;
          d.cover = d.coverCands[d.coverIdx]; d.coverIsWebLink = true; d.error = "";
          render(); return;
        }
        d.coverLoading = true; d.error = "";
        render();
        findCoverCandidates({ title: title, originalUrl: d.url }).then(function(list){
          d.coverLoading = false;
          if(list.length){
            d.coverCands = list; d.coverCandsFor = title; d.coverIdx = 0;
            d.cover = list[0]; d.coverIsWebLink = true;
            d.error = list.length > 1 ? "Not quite right? Tap \u201cTry another photo\u201d." : "";
          } else d.error = "Couldn't find a photo automatically \u2014 try uploading one instead.";
          render();
        });
      };
    }

    document.querySelectorAll('[data-ing-field]').forEach(function(el){
      el.oninput = function(){
        var idx = parseInt(el.getAttribute('data-ing-idx'), 10);
        var field = el.getAttribute('data-ing-field');
        d.ingredients[idx][field] = el.value;
      };
    });
    document.querySelectorAll('[data-remove-ing]').forEach(function(btn){
      btn.onclick = function(){
        syncDraftFromDom();
        var idx = parseInt(btn.getAttribute('data-remove-ing'), 10);
        d.ingredients.splice(idx,1);
        if(d.ingredients.length===0) d.ingredients.push({name:"",amount:"",unit:""});
        render();
      };
    });
    var addIngBtn = document.getElementById('add-ing-row');
    if(addIngBtn) addIngBtn.onclick = function(){ syncDraftFromDom(); d.ingredients.push({name:"",amount:"",unit:""}); render(); };

    document.querySelectorAll('[data-step-idx]').forEach(function(el){
      el.oninput = function(){
        var idx = parseInt(el.getAttribute('data-step-idx'), 10);
        d.steps[idx] = el.value;
      };
    });
    document.querySelectorAll('[data-remove-step]').forEach(function(btn){
      btn.onclick = function(){
        syncDraftFromDom();
        var idx = parseInt(btn.getAttribute('data-remove-step'), 10);
        d.steps.splice(idx,1);
        if(d.steps.length===0) d.steps.push("");
        render();
      };
    });
    document.querySelectorAll('[data-move-step]').forEach(function(btn){
      btn.onclick = function(){
        syncDraftFromDom();
        var from = parseInt(btn.getAttribute('data-move-step'), 10), dir = parseInt(btn.getAttribute('data-dir'), 10);
        var to = from + dir;
        if(to < 0 || to >= d.steps.length) return;
        var item = d.steps.splice(from, 1)[0];
        d.steps.splice(to, 0, item);
        render();
        /* keep the finger/cursor on the same button so it can be pressed again to keep moving */
        var again = document.getElementById((dir < 0 ? 'step-up-' : 'step-down-') + to) || document.getElementById((dir < 0 ? 'step-down-' : 'step-up-') + to);
        if(again) again.focus();
      };
    });
    document.querySelectorAll('[data-drag-step]').forEach(function(handle){
      handle.onpointerdown = function(e){
        if(e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        syncDraftFromDom();
        var from = parseInt(handle.getAttribute('data-drag-step'), 10);
        var rows = Array.prototype.slice.call(document.querySelectorAll('[data-step-row]'));
        var ov = document.querySelector('.overlay');
        var scroll0 = ov ? ov.scrollTop : 0;
        var tops = rows.map(function(r){ return r.getBoundingClientRect().top + scroll0; });
        var heights = rows.map(function(r){ return r.getBoundingClientRect().height; });
        var startY = e.clientY, target = from, dragRow = rows[from];
        dragRow.classList.add('dragging');
        try{ handle.setPointerCapture(e.pointerId); }catch(err){}
        function clearMarks(){ rows.forEach(function(r){ r.classList.remove('drop-above', 'drop-below'); }); }
        function move(ev){
          if(ov){
            if(ev.clientY < 70) ov.scrollTop -= 14;
            else if(ev.clientY > window.innerHeight - 70) ov.scrollTop += 14;
          }
          var scrolled = ov ? ov.scrollTop - scroll0 : 0;
          var dy = ev.clientY - startY + scrolled;
          dragRow.style.transform = 'translateY(' + dy + 'px)';
          var cy = tops[from] + heights[from] / 2 + dy;
          var t = 0;
          rows.forEach(function(r, i){ if(i !== from && (tops[i] + heights[i] / 2) < cy) t++; });
          target = t;
          clearMarks();
          if(target < from) rows[target].classList.add('drop-above');
          else if(target > from) rows[target].classList.add('drop-below');
        }
        function finish(commit){
          handle.removeEventListener('pointermove', move);
          handle.removeEventListener('pointerup', up);
          handle.removeEventListener('pointercancel', cancel);
          clearMarks();
          dragRow.classList.remove('dragging'); dragRow.style.transform = '';
          if(commit && target !== from){
            var item = d.steps.splice(from, 1)[0];
            d.steps.splice(target, 0, item);
            render();
          }
        }
        function up(){ finish(true); }
        function cancel(){ finish(false); }
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up);
        handle.addEventListener('pointercancel', cancel);
      };
    });

    var addStepBtn = document.getElementById('add-step-row');
    if(addStepBtn) addStepBtn.onclick = function(){ syncDraftFromDom(); d.steps.push(""); render(); };

    document.querySelectorAll('.draft-tag').forEach(function(chip){
      chip.onclick = function(){
        syncDraftFromDom();
        var t = chip.getAttribute('data-tag');
        var idx = d.tags.indexOf(t);
        if(idx>-1) d.tags.splice(idx,1); else d.tags.push(t);
        render();
      };
    });

    var tidyDraftBtn = document.getElementById('tidy-draft-btn');
    if(tidyDraftBtn) tidyDraftBtn.onclick = function(){
      syncDraftFromDom();
      var res = tidyRecipeLocal({ title: d.title, ingredients: d.ingredients, steps: d.steps, tags: d.tags, time: d.time, servings: d.servings });
      d.title = res.title;
      if(res.time && !d.time) d.time = res.time;
      if(res.servings && !d.servings) d.servings = res.servings;
      d.ingredients = res.ingredients.length ? res.ingredients : [{name:"",amount:"",unit:""}];
      d.steps = res.steps.length ? res.steps : [""];
      d.tags = res.tags;
      d.error = res.changes.length ? ("Tidied: " + res.changes.join(" \u00b7 ")) : "Already tidy \u2014 nothing to change.";
      render();
    };

    function saveThen(after){
      syncDraftFromDom();
      if(!d.title.trim()){ d.error = "Give the recipe a title first."; render(); return; }
      var sb = document.getElementById('save-recipe-btn');
      var id = ui.editingRecipeId;
      sb.onclick();
      after(id);
    }
    function setUnitsLock(v){
      syncDraftFromDom();
      var rl = state.recipes.filter(function(x){ return x.id === ui.editingRecipeId; })[0];
      if(!rl) return;
      if(v) rl.unitsLock = v; else delete rl.unitsLock;
      rl.updatedAt = Date.now();
      saveState();
    }
    var ulc = document.getElementById('units-lock-cb');
    if(ulc) ulc.onchange = function(){ setUnitsLock(ulc.checked ? unitSystem() === 'asis' ? 'asis' : unitSystem() : ''); };
    document.querySelectorAll('[data-units-lock]').forEach(function(b){ b.onclick = function(){ setUnitsLock(b.getAttribute('data-units-lock')); }; });
    var etb = document.getElementById('edit-tidy-open-btn');
    if(etb) etb.onclick = function(){
      saveThen(function(id){
        var rr = state.recipes.filter(function(x){ return x.id === id; })[0];
        if(!rr) return;
        var res = tidyRecipeLocal(rr);
        ui.tidy = { recipeId: rr.id, source: "local", after: res, changes: res.changes, loading: false, error: "" };
        render();
      });
    };
    var vcb = document.getElementById('ver-current-btn');
    if(vcb) vcb.onclick = function(){ saveThen(function(){ ui.viewOriginalId = null; render(); }); };
    var vob = document.getElementById('ver-original-btn');
    if(vob) vob.onclick = function(){ saveThen(function(id){ ui.viewOriginalId = id; render(); }); };
    var eask = document.getElementById('edit-ask-delete');
    if(eask) eask.onclick = function(){ syncDraftFromDom(); ui.confirmDeleteId = ui.editingRecipeId; render(); };
    var ecan = document.getElementById('edit-cancel-delete');
    if(ecan) ecan.onclick = function(){ syncDraftFromDom(); ui.confirmDeleteId = null; render(); };
    var econ = document.getElementById('edit-confirm-delete');
    if(econ) econ.onclick = function(){
      var id = ui.editingRecipeId;
      state.recipes = state.recipes.filter(function(x){ return x.id !== id; });
      ui.openRecipeId = null; ui.confirmDeleteId = null; ui.editingRecipeId = null; ui.showAdd = false; ui.viewOriginalId = null;
      saveState();
    };

    var saveBtn = document.getElementById('save-recipe-btn');
    if(saveBtn) saveBtn.onclick = function(){
      syncDraftFromDom();
      if(!d.title.trim()){ d.error = "Give the recipe a title first."; render(); return; }
      var cleanIngredients = d.ingredients.filter(function(i){ return i.name.trim(); });
      var cleanSteps = d.steps.filter(function(s){ return s.trim(); });

      if(ui.editingRecipeId){
        var existing = state.recipes.find(function(x){ return x.id === ui.editingRecipeId; });
        if(existing){
          var madeSnap2 = snapshotOriginal(existing), beforeCore2 = coreOf(existing);
          existing.title = d.title.trim();
          existing.time = metaText(d.time); existing.servings = metaText(d.servings);
          existing.cover = d.cover;
          existing.coverIsWebLink = !!d.coverIsWebLink;
          existing.ingredients = cleanIngredients;
          existing.steps = cleanSteps;
          existing.tags = d.tags;
          existing.originalUrl = d.url || existing.originalUrl;
          existing.source = String(d.source || '').trim().slice(0, 200);
          existing.stepsQuick = null;
          existing.stepsGuided = null;
          dropOriginalIfUnchanged(existing, madeSnap2, beforeCore2);
        }
        ui.editingRecipeId = null;
        ui.showAdd = false;
        saveState();
        return;
      }

      var newRecipe = {
        id: uid(),
        createdAt: Date.now(),
        title: d.title.trim(),
        time: metaText(d.time), servings: metaText(d.servings),
        cover: d.cover,
        ingredients: cleanIngredients,
        steps: cleanSteps,
        tags: d.tags,
        makePhotos: [],
        coverIsWebLink: !!d.coverIsWebLink,
        originalUrl: d.url || undefined,
        source: String(d.source || '').trim().slice(0, 200) || undefined,
        shelf: 'new'
      };
      state.recipes.unshift(newRecipe);
      ui.showAdd = false;
      saveState();
    };
  }
}

function extractFromPhotos(){
  var d = ui.draft;
  if(d.photoFiles.length === 0){ d.error = "Add at least one photo first."; render(); return; }
  d.loading = true; d.error = "";
  render();
  Promise.all(d.photoFiles.map(function(f){ return resizeImage(f, 1200, 0.8); })).then(function(fullSize){
    var images = fullSize.map(function(dataUrl){
      return { mediaType: "image/jpeg", base64: dataUrl.split(",")[1] };
    });
    var prompt = "Look at these photo(s) of a recipe or dish. Extract or reconstruct a full recipe. Respond with ONLY valid JSON, no markdown fences, no preamble, in this exact shape:\n" +
      '{"title": "...", "time": "total time e.g. 45 min, or empty if unknown", "servings": "number of portions e.g. 4, or empty if unknown", "ingredients": [{"name":"...","amount":"...","unit":"..."}], "steps": ["...","..."], "tags": ["choose from: ' + ALL_TAGS.join(", ") + '"]}\n' +
      "If the photo shows a handwritten or printed recipe, transcribe it faithfully. If it shows a finished dish with no text, infer a plausible recipe for that dish. Keep step text concise and actionable.";
    return runAI({ prompt: prompt, images: images, useWebSearch: false });
  }).then(function(text){
    var parsed = parseJsonLoose(text);
    d.title = parsed.title || "";
    applyMeta(d, parsed);
    d.ingredients = (parsed.ingredients && parsed.ingredients.length) ? parsed.ingredients : [{name:"",amount:"",unit:""}];
    d.steps = (parsed.steps && parsed.steps.length) ? parsed.steps : [""];
    d.tags = parsed.tags || [];
    d.cover = d.photoPreviews[0] || null;
    d.mode = "manual";
    d.loading = false;
    render();
  }).catch(function(err){
    d.error = friendlyErrorMessage(err, "Couldn't read that recipe automatically. Try again, or fill it in manually below.");
    d.loading = false;
    render();
  });
}

function extractFromUrl(){
  var d = ui.draft;
  syncDraftFromDom();
  if(!d.url.trim()){ d.error = "Paste a link first."; render(); return; }
  d.loading = true; d.error = "";
  render();
  var prompt = "Find the recipe at this URL (it may be a recipe website or a YouTube video page): " + d.url + "\n" +
    "Search the web if needed to find its content. Then respond with ONLY valid JSON, no markdown fences, no preamble, in this exact shape:\n" +
    '{"title": "...", "time": "total time e.g. 45 min, or empty if unknown", "servings": "number of portions e.g. 4, or empty if unknown", "ingredients": [{"name":"...","amount":"...","unit":"..."}], "steps": ["...","..."], "tags": ["choose from: ' + ALL_TAGS.join(", ") + '"]}\n' +
    "Keep ingredient amounts and units as given by the source where possible. Keep steps concise and actionable.";
  var pageImage = null, aiRun;
  if(usingGemini()){
    aiRun = pageTextForAi(d.url.trim()).then(function(pg){
      pageImage = pg.image;
      var p2 = "Below is the text of a web page or video description that contains a recipe (it may be messy). Turn it into a clean recipe. Respond with ONLY valid JSON, no markdown fences, no preamble, in this exact shape:\n" +
        '{"title": "...", "time": "total time e.g. 45 min, or empty if unknown", "servings": "number of portions e.g. 4, or empty if unknown", "ingredients": [{"name":"...","amount":"...","unit":"..."}], "steps": ["...","..."], "tags": ["choose from: ' + ALL_TAGS.join(", ") + '"]}\n' +
        "Keep ingredient amounts and units as given by the source where possible. Keep steps concise and actionable.\n\nPAGE TEXT:\n" + pg.text;
      return runAI({ prompt: p2, images: [], useWebSearch: false });
    }, function(){ throw new Error("I couldn't open that page from here. Try copying the recipe text and using Paste instead."); });
  } else aiRun = runAI({ prompt: prompt, images: [], useWebSearch: true });
  aiRun.then(function(text){
    var parsed = parseJsonLoose(text);
    d.title = parsed.title || "";
    if(pageImage && !d.cover){ d.cover = pageImage; d.coverIsWebLink = true; }
    applyMeta(d, parsed);
    d.ingredients = (parsed.ingredients && parsed.ingredients.length) ? parsed.ingredients : [{name:"",amount:"",unit:""}];
    d.steps = (parsed.steps && parsed.steps.length) ? parsed.steps : [""];
    d.tags = parsed.tags || [];
    d.mode = "manual";
    if(!d.cover && d.title){
      return autoFindCoverPhoto(d.title).then(function(url){
        if(url){ d.cover = url; d.coverIsWebLink = true; }
      }).catch(function(){ /* non-fatal, cover just stays empty */ });
    }
  }).then(function(){
    d.loading = false;
    render();
  }).catch(function(err){
    d.error = friendlyErrorMessage(err, "Couldn't fetch that link automatically. Try again, or fill it in manually below.");
    d.loading = false;
    render();
  });
}

function localResultNote(p, what){
  var ni = (p.ingredients || []).length, ns = (p.steps || []).length;
  if(!ni && !ns) return "I couldn't find a recipe in that " + what + ". Fill it in below, or try a clearer " + (what === "photo" ? "photo (flat, well lit, text filling the frame)" : "source") + ".";
  var bits = [ni + (ni === 1 ? " ingredient" : " ingredients"), ns + (ns === 1 ? " step" : " steps")];
  var warn = (!ni ? " No ingredients were found." : !ns ? " No method was found." : "");
  return "Read " + bits.join(" and ") + " (no AI)." + warn + " Please check it over before saving.";
}
function extractFromPhotosLocal(){
  var d = ui.draft;
  if(d.photoFiles.length === 0){ d.error = "Add at least one photo first."; render(); return; }
  d.loading = true; d.error = "";
  render();
  loadTesseract().then(function(){
    return Promise.all(d.photoFiles.map(function(f){
      return ocrOnePhoto(f);
    }));
  }).then(function(texts){
    var parsed = heuristicParseRecipeText(texts.join("\n\n"));
    d.error = localResultNote(parsed, "photo");
    d.title = parsed.title || "";
    applyMeta(d, parsed);
    d.ingredients = parsed.ingredients.length ? parsed.ingredients : [{name:"",amount:"",unit:""}];
    d.steps = parsed.steps.length ? parsed.steps : [""];
    d.cover = d.photoPreviews[0] || null;
    d.mode = "manual";
    d.loading = false;
    render();
  }).catch(function(err){
    if(hasCloudStorage()){
      d.error = "Text recognition needs to download its language data from an outside site, and this preview only allows requests to a small approved list \u2014 so Local photo import likely can't work from in here. It works when this file is downloaded and opened in your own browser instead, or switch to \u201cAI\u201d above, which does work in this preview.";
    } else {
      d.error = "Couldn't read text from that photo (" + (err && err.message ? err.message : "recognition failed") + "). Try a clearer, well-lit photo, or fill it in manually below.";
    }
    d.loading = false;
    render();
  });
}

function extractFromUrlLocal(){
  var d = ui.draft;
  syncDraftFromDom();
  if(!d.url.trim()){ d.error = "Paste a link first."; render(); return; }
  d.loading = true; d.error = "";
  render();
  var url = d.url.trim();
  var isYouTube = /youtube\.com|youtu\.be/i.test(url);

  function finishWithHeuristic(text, htmlForMeta){
    var parsed = heuristicParseRecipeText(text || "");
    if(htmlForMeta){
      var titleMatch = htmlForMeta.match(/<title>([^<]*)<\/title>/i);
      if(titleMatch && !parsed.title) parsed.title = titleMatch[1].trim().replace(/\s*[|\u2013-]\s*[^|\u2013-]*$/, '');
    }
    d.title = parsed.title || d.title || "";
    applyMeta(d, parsed);
    d.ingredients = parsed.ingredients.length ? parsed.ingredients : [{name:"",amount:"",unit:""}];
    d.steps = parsed.steps.length ? parsed.steps : [""];
    if(htmlForMeta && !d.cover){
      var imgMatch = htmlForMeta.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || htmlForMeta.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
      if(imgMatch){ d.cover = imgMatch[1]; d.coverIsWebLink = true; }
    }
    d.mode = "manual";
    d.loading = false;
    if(!parsed.ingredients.length && !parsed.steps.length){
      d.error = "Couldn't find a recipe on that page \u2014 it may need a login or load its recipe with scripts. Try copying the recipe text and using Paste instead.";
    } else {
      d.error = localResultNote(parsed, "page").replace("(no AI)", "from the page text (no AI)");
    }
    render();
  }

  fetchRawHtml(url).then(function(html){
    if(!isYouTube){
      var recipe = extractRecipeFromHtml(html);
      if(recipe && (recipe.ingredients.length || recipe.steps.length)){
        d.title = recipe.title || d.title;
        applyMeta(d, recipe);
        d.ingredients = recipe.ingredients.length ? recipe.ingredients : [{name:"",amount:"",unit:""}];
        d.steps = recipe.steps.length ? recipe.steps : [""];
        if(recipe.image && !d.cover){ d.cover = recipe.image; d.coverIsWebLink = true; }
        if(recipe.tags && recipe.tags.length && d.tags && !d.tags.length) d.tags = recipe.tags;
        d.mode = "manual";
        d.loading = false;
        d.error = recipe.ingredients.length && recipe.steps.length ? "" : localResultNote(recipe, "page");
        render();
        return;
      }
    }
    /* no structured data found (or YouTube) - get a cleaner read via the reader service, falling back to raw text if that fails */
    var ytDescription = isYouTube ? extractYouTubeDescription(html) : null;
    if(ytDescription){
      finishWithHeuristic(ytDescription, html);
      return;
    }
    fetchReadableText(url).then(function(readable){
      finishWithHeuristic(readable, html);
    }).catch(function(){
      finishWithHeuristic(stripHtmlTags(html).slice(0, 8000), html);
    });
  }).catch(function(){
    /* raw HTML totally unreachable - last resort is the reader service directly */
    fetchReadableText(url).then(function(readable){
      finishWithHeuristic(readable, null);
    }).catch(function(err){
      if(hasCloudStorage()){
        d.error = "This preview only allows network requests to a small approved list of sites, so Local link import can't reach outside pages from in here. It works when this file is downloaded and opened in your own browser instead \u2014 or switch to \u201cAI\u201d above, which does work in this preview.";
      } else {
        d.error = "Couldn't fetch that page after trying a few different ways (" + (err && err.message ? err.message : "network error") + "). It might be a temporary issue with the fetch services this relies on, an ad-blocker/firewall on your end, or the site actively blocking automated access. Try again in a moment, use \u201cType it in\u201d instead, or use AI import if you have a key set up.";
      }
      d.loading = false;
      render();
    });
  });
}

/* ---------- backup export / import ---------- */
function slugify(str){
  return (str||"recipe").toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60) || "recipe";
}
function downloadJson(obj, filename){
  var blob = new Blob([JSON.stringify(obj, null, 2)], {type:"application/json"});
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
/* backups never include API keys, Firebase config, or per-device sync bookkeeping */
function exportableState(){
  var copy = JSON.parse(JSON.stringify(state));
  delete copy.syncMeta;
  if(copy.settings){ delete copy.settings.apiConfig; delete copy.settings.firebaseConfig; }
  return copy;
}
function exportBackup(){
  downloadJson(exportableState(), "recipe-box-backup-" + new Date().toISOString().slice(0,10) + ".json");
}
/* ---------- share links (WhatsApp etc.): the recipe travels inside the link itself ---------- */
function b64urlFromBytes(bytes){
  var bin = ""; for(var i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function bytesFromB64url(str){
  str = str.replace(/-/g, '+').replace(/_/g, '/'); while(str.length % 4) str += '=';
  var bin = atob(str), out = new Uint8Array(bin.length);
  for(var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function shareCompact(r){
  var o = {
    v: 1, t: r.title || "Untitled recipe",
    i: (r.ingredients || []).map(function(x){ return [x.amount || "", x.unit || "", x.name || ""]; }),
    s: r.steps || []
  };
  if(r.tags && r.tags.length) o.g = r.tags;
  if(metaText(r.time)) o.m = metaText(r.time);
  if(metaText(r.servings)) o.y = metaText(r.servings);
  if(r.originalUrl && /^https?:/i.test(r.originalUrl) && r.originalUrl.length < 400) o.u = r.originalUrl;
  if(r.source && String(r.source).length <= 200) o.so = String(r.source);
  if(r.cover && /^https?:/i.test(r.cover) && r.cover.length < 400) o.c = r.cover;   /* uploaded photos are too big for a link */
  return JSON.stringify(o);
}
function shareBase(){ return location.origin + location.pathname; }
function shareLinkPlain(r){
  return shareBase() + '#share=p' + b64urlFromBytes(new TextEncoder().encode(shareCompact(r)));
}
function shareLinkCompressed(r){
  if(typeof CompressionStream === 'undefined') return Promise.resolve(null);
  try{
    var stream = new Blob([new TextEncoder().encode(shareCompact(r))]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function(buf){
      return shareBase() + '#share=z' + b64urlFromBytes(new Uint8Array(buf));
    });
  }catch(e){ return Promise.resolve(null); }
}
/* worked out ahead of the tap so the button can open WhatsApp instantly (browsers block pop-ups after a wait) */
function warmShareLink(r){
  var sig = shareCompact(r);
  var c = ui.shareLinks[r.id];
  if(c && c.sig === sig) return;
  ui.shareLinks[r.id] = { sig: sig, link: null };
  shareLinkCompressed(r).then(function(link){
    if(link && ui.shareLinks[r.id] && ui.shareLinks[r.id].sig === sig && link.length < shareLinkPlain(r).length) ui.shareLinks[r.id].link = link;
  }).catch(function(){});
}
function randomShareId(){
  var chars = 'abcdefghijkmnpqrstuvwxyz23456789', out = '', a = [];
  try{ a = Array.prototype.slice.call(window.crypto.getRandomValues(new Uint8Array(10))); }catch(e){ for(var i = 0; i < 10; i++) a.push(Math.floor(Math.random() * 256)); }
  a.forEach(function(x){ out += chars.charAt(x % chars.length); });
  return out;
}
/* a short link stores the recipe in your own Firebase project and puts only a tiny id in the link */
function warmShortLink(r){
  if(!syncIsActive()) return;
  var sig = shareCompact(r), c = ui.shortLinks[r.id];
  if(c && c.sig === sig) return;
  var id = randomShareId();
  ui.shortLinks[r.id] = { sig: sig, link: null };
  var writing;
  try{ writing = sync.db.collection('shares').doc(id).set({ owner: sync.user.uid, createdAt: Date.now(), data: sig }); }
  catch(e){ writing = Promise.reject(e); }
  writing.then(function(){
    if(ui.shortLinks[r.id] && ui.shortLinks[r.id].sig === sig) ui.shortLinks[r.id].link = shareBase() + '#s=' + id;
  }).catch(function(){
    delete ui.shortLinks[r.id];
    ui.shortLinkIssue = true;
    if(ui.shareMenu) render();
  });
}
function getShareLink(r){
  var sc = ui.shortLinks[r.id];
  if(sc && sc.link && sc.sig === shareCompact(r)) return sc.link;
  var c = ui.shareLinks[r.id];
  if(c && c.sig === shareCompact(r) && c.link) return c.link;
  return shareLinkPlain(r);
}
function shareNeedsHosting(){
  if(location.protocol === 'file:' || !/^https?:/.test(location.protocol)){
    alert("Share links only work once Recipe Box is opened from its web address (for example your Netlify or GitHub Pages link), not from a downloaded file. Open it from its web address, then try again.");
    return true;
  }
  return false;
}
function shareOnWhatsApp(r){
  if(shareNeedsHosting()) return;
  var msg = '“' + (r.title || 'A recipe') + '” — open this link to add it to your Recipe Box:\n' + getShareLink(r);
  var url = 'https://wa.me/?text=' + encodeURIComponent(msg);
  var w = null;
  try{ w = window.open(url, '_blank'); }catch(e){}
  if(!w) location.href = url;
}
function copyShareLink(r){
  if(shareNeedsHosting()) return;
  var link = getShareLink(r);
  function fallback(){
    var ta = document.createElement('textarea');
    ta.value = link; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    try{ document.execCommand('copy'); alert("Share link copied — paste it in any message."); }
    catch(e){ prompt("Copy this share link:", link); }
    document.body.removeChild(ta);
  }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(link).then(function(){ alert("Share link copied — paste it in any message."); }).catch(fallback);
  } else fallback();
}
function recipeFromShareJson(o){
  if(!o || typeof o !== 'object' || typeof o.t !== 'string') return null;
  var ings = (Array.isArray(o.i) ? o.i : []).map(function(x){
    return Array.isArray(x) && x[2] ? { amount: String(x[0] || ""), unit: String(x[1] || ""), name: String(x[2]) } : null;
  }).filter(Boolean);
  var steps = (Array.isArray(o.s) ? o.s : []).map(function(x){ return String(x); }).filter(Boolean);
  if(!ings.length && !steps.length) return null;
  var cover = (typeof o.c === 'string' && /^https?:/i.test(o.c)) ? o.c : null;
  return { title: o.t.trim() || "Untitled recipe", cover: cover, coverIsWebLink: !!cover, ingredients: ings, steps: steps,
    time: metaText(o.m), servings: metaText(o.y),
    tags: filterKnownTags(o.g), originalUrl: (typeof o.u === 'string' && /^https?:/i.test(o.u)) ? o.u : undefined,
    source: (typeof o.so === 'string' && o.so) ? o.so.slice(0, 200) : undefined };
}
function decodeShareToken(tok){
  var kind = tok.charAt(0), body = tok.slice(1);
  try{
    var bytes = bytesFromB64url(body);
    if(kind === 'p') return Promise.resolve(recipeFromShareJson(JSON.parse(new TextDecoder().decode(bytes))));
    if(kind === 'z' && typeof DecompressionStream !== 'undefined'){
      var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).arrayBuffer().then(function(buf){
        return recipeFromShareJson(JSON.parse(new TextDecoder().decode(new Uint8Array(buf))));
      });
    }
  }catch(e){}
  return Promise.resolve(null);
}
function clearPendingShare(){
  ui.pendingShare = null; ui.pendingShareId = null;
  try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){ try{ location.hash = ''; }catch(e2){} }
}
function failShareLink(msg){
  alert(msg);
  ui.pendingShareId = null;
  try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){}
  render();
}
function resolveShareId(){
  var id = ui.pendingShareId;
  if(!id || !syncIsActive() || !sync.ready || ui.pendingShare || ui.resolvingShare) return;
  ui.resolvingShare = true;
  sync.db.collection('shares').doc(id).get().then(function(snap){
    ui.resolvingShare = false;
    if(ui.pendingShareId !== id) return;
    var g = null;
    try{ if(snap.exists) g = recipeFromShareJson(JSON.parse(snap.data().data)); }catch(e){}
    if(!g) return failShareLink("Couldn't open that shared recipe \u2014 the link may be old or have been removed. Ask for it to be sent again.");
    ui.pendingShareId = null;
    ui.pendingShare = { recipe: g };
    render();
  }).catch(function(){
    ui.resolvingShare = false;
    failShareLink("Couldn't open that shared recipe. Check your connection and try the link again \u2014 if it keeps failing, the sender may need to finish setting up short links (Firestore rules).");
  });
}
function checkIncomingShare(){
  if(checkBookRoute()) return;
  var sm = String(location.hash || "").match(/^#s=([a-z0-9]{6,24})$/);
  if(sm){ ui.pendingShareId = sm[1]; render(); resolveShareId(); return; }
  var m = String(location.hash || "").match(/^#share=([A-Za-z0-9_\-]+)$/);
  if(!m) return;
  decodeShareToken(m[1]).then(function(g){
    if(!g){ alert("That share link looks incomplete or damaged — ask for it to be sent again."); try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){} return; }
    ui.pendingShare = { recipe: g };
    render();
  }).catch(function(){
    alert("That share link looks incomplete or damaged \u2014 ask for it to be sent again.");
    try{ history.replaceState(null, '', location.pathname + location.search); }catch(e){}
  });
}
window.addEventListener('hashchange', checkIncomingShare);
document.addEventListener('click', function(e){
  if((ui.shareMenu || ui.readMenu || ui.shopMenu) && !(e.target.closest && e.target.closest('.menu-wrap'))){ ui.shareMenu = false; ui.readMenu = false; ui.shopMenu = false; render(); }
});
document.addEventListener('keydown', function(e){
  if(e.key === 'Escape' && (ui.shareMenu || ui.readMenu || ui.shopMenu)){ ui.shareMenu = false; ui.readMenu = false; ui.shopMenu = false; render(); }
});

function exportSingleRecipe(r){
  var shareable = {
    recipeBoxShare: true,
    title: r.title, time: r.time || "", servings: r.servings || "", cover: r.cover, coverIsWebLink: !!r.coverIsWebLink,
    ingredients: r.ingredients || [], steps: r.steps || [],
    tags: r.tags || [], originalUrl: r.originalUrl, source: r.source
  };
  downloadJson(shareable, slugify(r.title) + ".json");
}
function recipeToPlainText(r){
  var lines = [r.title || "Untitled recipe", ""];
  var mt = [metaText(r.time) ? "Time: " + metaText(r.time) : "", servingsLabel(r.servings)].filter(Boolean).join(" \u00b7 ");
  if(mt){ lines.push(mt); lines.push(""); }
  lines.push("Ingredients:");
  displayIngredients(r.ingredients, r).forEach(function(i){
    lines.push("- " + [i.amount, i.unit, i.name].filter(function(x){ return x; }).join(" "));
  });
  lines.push("");
  lines.push("Method:");
  convertSteps(r.steps, r).forEach(function(s, idx){ lines.push((idx+1) + ". " + s); });
  if(r.source || r.originalUrl){ lines.push(""); lines.push("Source: " + [r.source, r.originalUrl].filter(Boolean).join(" \u2013 ")); }
  return lines.join("\n");
}
/* ---------- sharing plain text (shopping list, ingredients) ---------- */
function copyPlainText(text, doneMsg){
  function fallbackCopy(){
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    try{ document.execCommand('copy'); alert(doneMsg); }
    catch(e){ alert("Couldn't copy automatically. Here's the text to copy manually:\n\n" + text); }
    document.body.removeChild(ta);
  }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){ alert(doneMsg); }).catch(fallbackCopy);
  } else fallbackCopy();
}
function sharePlainText(how, text, title, doneMsg){
  if(how === 'whatsapp'){
    var url = 'https://wa.me/?text=' + encodeURIComponent(text), w = null;
    try{ w = window.open(url, '_blank'); }catch(e){}
    if(!w) location.href = url;
  } else if(how === 'native'){
    if(navigator.share) navigator.share({ title: title, text: text }).catch(function(){});
  } else {
    copyPlainText(text, doneMsg);
  }
}
function shoppingListText(){
  var left = state.shopping.filter(function(i){ return !i.checked; });
  if(!left.length) return '';
  return 'Shopping list\n' + left.map(function(i){ return '\u2022 ' + i.name; }).join('\n');
}
function ingredientsShareText(r){
  var rows = document.querySelectorAll('.ing-row'), lines = [];
  Array.prototype.forEach.call(rows, function(row){
    var sp = row.querySelectorAll('span');
    var name = sp[0] ? sp[0].textContent.replace(/\s+/g, ' ').trim() : '';
    var amt = sp[1] ? sp[1].textContent.replace(/\s+/g, ' ').trim() : '';
    if(name || amt) lines.push('\u2022 ' + (amt ? amt + ' ' : '') + name);
  });
  if(!lines.length){
    displayIngredients(r.ingredients, r).forEach(function(i){ lines.push('\u2022 ' + [i.amount, i.unit, i.name].filter(Boolean).join(' ')); });
  }
  var head = 'Ingredients for \u201c' + (r.title || 'this recipe') + '\u201d';
  var sv = servingsLabel(r.servings);
  if(sv) head += ' (' + sv + ')';
  return head + '\n' + lines.join('\n');
}
function copyRecipeAsText(r){
  var text = recipeToPlainText(r);
  function fallbackCopy(){
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    try{ document.execCommand('copy'); alert("Recipe copied as text \u2014 paste it anywhere."); }
    catch(e){ alert("Couldn't copy automatically. Here's the text to copy manually:\n\n" + text); }
    document.body.removeChild(ta);
  }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){
      alert("Recipe copied as text \u2014 paste it anywhere.");
    }).catch(fallbackCopy);
  } else {
    fallbackCopy();
  }
}
/* ---------- paste-text import ---------- */
function extractFromTextLocal(){
  var d = ui.draft;
  syncDraftFromDom();
  if(!d.pasteText.trim()){ d.error = "Paste some recipe text first."; render(); return; }
  var parsed = heuristicParseRecipeText(d.pasteText);
  if(!parsed.ingredients.length && !parsed.steps.length){
    d.error = "Couldn't spot any ingredients or method in that text. Try adding \u201cIngredients\u201d and \u201cMethod\u201d headings, or switch to the AI option.";
    render(); return;
  }
  d.title = parsed.title || d.title || "";
  applyMeta(d, parsed);
  d.ingredients = parsed.ingredients.length ? parsed.ingredients : [{name:"",amount:"",unit:""}];
  d.steps = parsed.steps.length ? parsed.steps : [""];
  if(parsed.tags && parsed.tags.length) d.tags = parsed.tags;
  d.mode = "manual";
  d.error = localResultNote(parsed, "text");
  render();
}

function extractFromText(){
  var d = ui.draft;
  syncDraftFromDom();
  if(!d.pasteText.trim()){ d.error = "Paste some recipe text first."; render(); return; }
  d.loading = true; d.error = "";
  render();
  var prompt = "Below is text that contains a recipe (it may be messy: copied from a web page, a message, an email or a caption). Turn it into a clean recipe. Respond with ONLY valid JSON, no markdown fences, no preamble, in this exact shape:\n" +
    '{"title": "...", "time": "total time e.g. 45 min, or empty if unknown", "servings": "number of portions e.g. 4, or empty if unknown", "ingredients": [{"name":"...","amount":"...","unit":"..."}], "steps": ["...","..."], "tags": ["choose from: ' + ALL_TAGS.join(", ") + '"]}\n' +
    "Keep amounts and units as written. Drop adverts, comments and unrelated text. Keep steps concise, in order, without numbering.\n\nTEXT:\n" + d.pasteText.slice(0, 12000);
  runAI({ prompt: prompt, images: [], useWebSearch: false }).then(function(text){
    var parsed = parseJsonLoose(text);
    var ings = ((parsed && parsed.ingredients) || []).map(toIngredientObj).filter(Boolean);
    var steps = toStepStrings(parsed && parsed.steps);
    if(!ings.length && !steps.length) throw new Error("no recipe found");
    d.title = (parsed.title || "").toString();
    applyMeta(d, parsed);
    d.ingredients = ings.length ? ings : [{name:"",amount:"",unit:""}];
    d.steps = steps.length ? steps : [""];
    d.tags = filterKnownTags(parsed.tags);
    d.mode = "manual";
    if(!d.cover && d.title){
      return autoFindCoverPhoto(d.title).then(function(url){
        if(url){ d.cover = url; d.coverIsWebLink = true; }
      }).catch(function(){ /* non-fatal */ });
    }
  }).then(function(){
    d.loading = false; render();
  }).catch(function(err){
    d.error = friendlyErrorMessage(err, "Couldn't turn that into a recipe. Try again, or use the Local option.");
    d.loading = false; render();
  });
}

/* ---------- .json import ---------- */
function stripHtml(v){
  return String(v == null ? "" : v)
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|li|div)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
}
function filterKnownTags(tags){
  if(typeof tags === 'string') tags = tags.split(/[,;|]/);
  if(!Array.isArray(tags)) return [];
  var out = [];
  tags.forEach(function(t){
    var low = String(t).trim().toLowerCase();
    ALL_TAGS.forEach(function(k){ if(k.toLowerCase() === low && out.indexOf(k) === -1) out.push(k); });
  });
  return out;
}
function toIngredientObj(x){
  if(x == null) return null;
  if(typeof x === 'string' || typeof x === 'number'){
    var t = stripHtml(x);
    return t ? parseIngredientLine(t) : null;
  }
  if(typeof x !== 'object') return null;
  var name = x.name || x.ingredient || x.item || x.text || x.title || x.description;
  if(!name) return null;
  var amount = x.amount != null ? x.amount : (x.quantity != null ? x.quantity : (x.qty != null ? x.qty : ""));
  var unit = x.unit || x.measure || x.units || "";
  name = stripHtml(name);
  if(!name) return null;
  if(amount === "" && unit === "" && /^[\d\u00bc\u00bd\u00be]/.test(name)) return parseIngredientLine(name);
  return { name: name, amount: String(amount).trim(), unit: String(unit).trim() };
}
function toIngredientList(v){
  if(typeof v === 'string') v = stripHtml(v).split(/\n+/);
  if(!Array.isArray(v)) return [];
  return v.map(toIngredientObj).filter(function(i){ return i && i.name; });
}
function toStepStrings(v){
  var out = [];
  (function walk(x){
    if(x == null) return;
    if(typeof x === 'string'){
      stripHtml(x).split(/\n+/).forEach(function(line){
        line = cleanStepLine(line);
        if(line) out.push(line);
      });
    } else if(Array.isArray(x)){ x.forEach(walk); }
    else if(typeof x === 'object'){
      if(x.itemListElement) walk(x.itemListElement);
      else walk(x.text || x.step || x.instruction || x.description || x.name);
    }
  })(v);
  return out;
}
function genericRecipeFromObject(o){
  if(!o || typeof o !== 'object' || Array.isArray(o)) return null;
  var title = o.title || o.name || o.recipeName || o.recipe_name || o.headline;
  if(typeof title !== 'string' || !title.trim()) return null;
  var rawIng = o.ingredients || o.recipeIngredient || o.ingredient || o.ingredientList || o.ingredients_list;
  var rawSteps = o.steps || o.recipeInstructions || o.instructions || o.method || o.directions || o.preparation;
  var ings = toIngredientList(rawIng);
  var steps = toStepStrings(rawSteps);
  if(!ings.length && !steps.length) return null;
  var coverRaw = jsonLdImageToUrl(o.cover || o.image || o.photo || o.thumbnail || o.imageUrl);
  var cover = (typeof coverRaw === 'string' && /^(?:https?:|data:image\/)/i.test(coverRaw)) ? coverRaw : null;
  var src = o.originalUrl || o.sourceUrl || o.url || o.source;
  return {
    title: stripHtml(title) || "Untitled recipe",
    cover: cover,
    coverIsWebLink: !!cover && /^https?:/i.test(cover),
    ingredients: ings, steps: steps,
    time: isoToTime(o.time || o.totalTime || o.cookTime || o.prepTime), servings: yieldText(o.servings || o.recipeYield || o.yield || o.serves || o.portions),
    tags: filterKnownTags(o.tags || o.keywords || o.recipeCategory),
    originalUrl: (typeof src === 'string' && /^https?:/i.test(src)) ? src : undefined,
    source: (o.recipeBoxShare && typeof o.source === 'string' && o.source) ? o.source.slice(0, 200) : undefined
  };
}
function collectRecipesFromJson(j, out, depth){
  if(j == null || depth > 4) return;
  if(Array.isArray(j)){ j.forEach(function(x){ collectRecipesFromJson(x, out, depth + 1); }); return; }
  if(typeof j !== 'object') return;
  var g = genericRecipeFromObject(j);
  if(g){ out.push(g); return; }
  if(j["@graph"]) collectRecipesFromJson(j["@graph"], out, depth + 1);
  ["recipes", "items", "data", "results", "recipe", "recipeList", "collection", "book"].forEach(function(k){
    if(j[k]) collectRecipesFromJson(j[k], out, depth + 1);
  });
}
function isRecipeBoxBackup(j){
  if(!j || Array.isArray(j) || !Array.isArray(j.recipes)) return false;
  if(j.recipes.length === 0) return Array.isArray(j.pantry) || Array.isArray(j.shopping);
  return j.recipes.every(function(r){ return r && typeof r.title === 'string' && Array.isArray(r.ingredients) && Array.isArray(r.steps); });
}
function mergeBackup(imported){
  var haveRecipe = {};
  state.recipes.forEach(function(r){ haveRecipe[r.id] = true; });
  var incoming = (imported.recipes || []).filter(function(r){
    if(!r.id) r.id = uid();
    r.makePhotos = r.makePhotos || []; r.tags = r.tags || []; r.createdAt = r.createdAt || Date.now();
    return !haveRecipe[r.id];
  });
  state.recipes = incoming.concat(state.recipes);
  if(state.pantry.length === 0) state.pantry = imported.pantry || [];
  var haveShop = {};
  state.shopping.forEach(function(x){ haveShop[x.id] = true; });
  state.shopping = state.shopping.concat((imported.shopping || []).filter(function(x){ return !haveShop[x.id]; }));
  if(imported.settings){
    state.settings = Object.assign({}, imported.settings, {
      apiConfig: state.settings.apiConfig,
      firebaseConfig: state.settings.firebaseConfig
    });
  }
  if(Array.isArray(imported.books)){
    if(!Array.isArray(state.books)) state.books = [];
    var haveBook = {};
    state.books.forEach(function(b){ haveBook[b.id] = true; });
    imported.books.forEach(function(b){ if(b && typeof b === 'object' && b.id && !haveBook[b.id]){ state.books.push(bkNormCfg(b)); haveBook[b.id] = true; } });
  }
  ui.apiDraft = null;
  return incoming.length;
}
function recipeKey(r){ return (r.title || "").trim().toLowerCase() + "|" + ((r.steps && r.steps[0]) || "").trim().toLowerCase(); }
function addImportedRecipes(list){
  var have = {};
  state.recipes.forEach(function(r){ have[recipeKey(r)] = true; });
  var added = 0, skipped = 0;
  list.slice().reverse().forEach(function(g){
    var key = recipeKey(g);
    if(have[key]){ skipped++; return; }
    have[key] = true; added++;
    state.recipes.unshift({
      id: uid(), createdAt: Date.now(), title: g.title, time: g.time || "", servings: g.servings || "", cover: g.cover, coverIsWebLink: !!g.coverIsWebLink,
      ingredients: g.ingredients, steps: g.steps, tags: g.tags || [], makePhotos: [], originalUrl: g.originalUrl, source: g.source, shelf: 'new'
    });
  });
  return { added: added, skipped: skipped };
}
function loadRecipeIntoForm(g){
  var d = ui.draft;
  d.title = g.title; d.time = g.time || ""; d.servings = g.servings || ""; d.cover = g.cover; d.coverIsWebLink = !!g.coverIsWebLink;
  d.ingredients = g.ingredients.length ? g.ingredients : [{name:"",amount:"",unit:""}];
  d.steps = g.steps.length ? g.steps : [""];
  d.tags = (g.tags || []).slice();
  d.url = g.originalUrl || "";
  d.source = g.source || "";
  d.mode = "manual";
  d.error = "Loaded from the file \u2014 check it over, then save.";
}
function readJsonFile(file, fromModal){
  var reader = new FileReader();
  reader.onerror = function(){ if(fromModal){ ui.draft.error = "Couldn't read that file."; render(); } else alert("Couldn't read that file."); };
  reader.onload = function(ev){
    var msg = "", j = null;
    try{ j = JSON.parse(String(ev.target.result).replace(/^\uFEFF/, '')); }
    catch(err){ msg = "That file isn't valid JSON."; }
    if(!msg){
      if(isRecipeBoxBackup(j)){
        var n = mergeBackup(j);
        if(fromModal){ ui.showAdd = false; ui.editingRecipeId = null; }
        saveState();
        alert("Backup imported \u2014 " + n + " new recipe" + (n === 1 ? "" : "s") + " merged into your collection.");
        return;
      }
      var found = [];
      collectRecipesFromJson(j, found, 0);
      if(!found.length){
        msg = "Couldn't find a recipe in that file. It needs a title plus ingredients and/or steps (a Recipe Box backup or shared recipe, or schema.org Recipe data, all work).";
      } else if(found.length === 1 && fromModal){
        loadRecipeIntoForm(found[0]);
        render();
        return;
      } else {
        var res = addImportedRecipes(found);
        if(fromModal){ ui.showAdd = false; ui.editingRecipeId = null; }
        saveState();
        if(res.added === 1 && found.length === 1) alert('"' + found[0].title + '" was added to your recipes.');
        else alert(res.added + " recipe" + (res.added === 1 ? "" : "s") + " added" + (res.skipped ? " (" + res.skipped + " already in your collection, skipped)." : "."));
        return;
      }
    }
    if(fromModal){ ui.draft.error = msg; render(); } else alert(msg);
  };
  reader.readAsText(file);
}

function importBackup(e){
  var file = e.target.files[0];
  if(!file) return;
  readJsonFile(file, false);
  e.target.value = "";
}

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
  if(!Array.isArray(state.books)) state.books = [];
  if(state.book && typeof state.book === 'object'){
    state.books.push(bkNormCfg(state.book)); if(!state.bookId) state.bookId = state.book.id;
  }
  delete state.book;
  if(!state.books.length){ var d = defaultBook(); state.books.push(d); state.bookId = d.id; }
  var cur = state.books.filter(function(b){ return b && b.id === state.bookId; })[0] || state.books[0];
  state.bookId = cur.id;
  return bkNormCfg(cur);
}
function bkNewBook(copyFrom){
  bookCfg();
  var b = defaultBook();
  if(copyFrom){ b = JSON.parse(JSON.stringify(copyFrom)); b.id = bkNewId(); b.publishedId = null; b.publishedAt = 0; b.publishedN = 0; b.title = (copyFrom.title || 'My Recipe Book') + ' (copy)'; }
  else { var cur = bookCfg(); b.author = cur.author || ''; b.theme = cur.theme; b.accent = cur.accent; }
  b.updatedAt = Date.now();
  state.books.push(bkNormCfg(b)); state.bookId = b.id;
  return b;
}
function bkDeleteBook(id){
  bookCfg();
  state.books = state.books.filter(function(b){ return b.id !== id; });
  if(state.bookId === id) state.bookId = state.books.length ? state.books[0].id : '';
  bookCfg();
}
function bkTouch(){ try{ if(Array.isArray(state.books)){ var c = state.books.filter(function(b){ return b && b.id === state.bookId; })[0]; if(c) c.updatedAt = Date.now(); } }catch(e){} }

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
  return cfg.sel.map(function(id){ return state.recipes.filter(function(r){ return r.id === id; })[0]; }).filter(Boolean);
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
    bookSelectedRecipes(cfg).map(function(r){ return [r.title, r.time, r.servings, r.ingredients, r.steps, r.cover ? r.cover.length : 0, r.unitsLock, r.tags, r.source, r.originalUrl]; }), state.settings.units]);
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
function renderBookTab(){
  var cfg = bookCfg(), html = '';
  bkKickFonts(cfg.theme);
  BOOK_THEME_ORDER.forEach(function(id){ if(id !== cfg.theme) bkFontsPromise(id); });
  var all = state.recipes.slice().sort(function(a, b){ return String(a.title).toLowerCase() < String(b.title).toLowerCase() ? -1 : 1; });
  var q = String(ui.bookSearch || '').toLowerCase();
  var shown = q ? all.filter(function(r){ return String(r.title).toLowerCase().indexOf(q) > -1; }) : all;
  var sel = bookSelectedRecipes(cfg), ord = bkOrdered(cfg), manual = cfg.order === 'manual';
  html += '<div class="card-block"><h4>Your books</h4><p style="font-size:12px;color:var(--ink-soft);margin:0 0 8px;">Make as many books as you like. Everything saves on this device as you go, and you can save a book to a file to back it up or open it on another device.</p>';
  state.books.forEach(function(b){
    var n = (b.sel || []).length;
    html += '<button type="button" class="bk-libitem' + (b.id === cfg.id ? ' on' : '') + '" data-bk-switch="' + esc(b.id) + '"><span class="bk-libname">' + esc(b.title || 'Untitled book') + (b.id === cfg.id ? ' \u2713' : '') + '</span><span class="bk-libmeta">' + n + ' recipe' + (n === 1 ? '' : 's') + (b.updatedAt ? ' \u00b7 edited ' + bkAgo(b.updatedAt) : '') + '</span></button>';
  });
  html += '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;"><button class="btn btn-primary btn-sm" id="bk-new" type="button">+ New book</button><button class="btn btn-ghost btn-sm" id="bk-dup" type="button">Duplicate this book</button><button class="btn btn-ghost btn-sm" id="bk-del" type="button">Delete this book</button>' +
    '<button class="btn btn-ghost btn-sm" id="bk-filesave" type="button">Save book file</button><label class="btn btn-ghost btn-sm" style="cursor:pointer;">Open book file<input type="file" accept=".json,application/json" id="bk-fileopen" style="display:none;"></label></div>';
  html += '<div class="status-line" style="margin-top:8px;">' + (ui.saveError ? '\u26a0 This device is full, so recent changes may not be saved. Save the book to a file and remove photos you don\u2019t need.' : '\u2713 Saved on this device' + (cfg.updatedAt ? ' (' + bkAgo(cfg.updatedAt) + ')' : '')) + '</div></div>';
  html += '<div class="card-block"><h4>Make a recipe book</h4><p style="font-size:13px;margin:0;color:var(--ink-soft);">Choose recipes, pick a look, add notes, then save a print-ready PDF and share an online copy with friends and family.</p></div>';

  html += '<div class="card-block"><h4>1. Choose recipes (' + sel.length + ' picked)</h4>';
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
    html += '<div class="card-block"><h4>2. Order &amp; extra notes</h4>';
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

  html += '<div class="card-block"><h4>3. Title &amp; words</h4>';
  [['title', 'Book title', 'text'], ['subtitle', 'Subtitle (optional)', 'text'], ['author', 'By (optional)', 'text']].forEach(function(f){
    html += '<div class="field-group"><label class="field">' + f[1] + '</label><input type="text" data-bk-field="' + f[0] + '" value="' + esc(cfg[f[0]]) + '"></div>';
  });
  html += '<div class="field-group"><label class="field">Dedication (optional)</label><textarea rows="2" data-bk-field="dedication" placeholder="For Mum, who taught us all to cook.">' + esc(cfg.dedication) + '</textarea></div>';
  html += '<div class="field-group"><label class="field">Introduction (optional)</label><textarea rows="3" data-bk-field="intro">' + esc(cfg.intro) + '</textarea></div></div>';

  html += '<div class="card-block"><h4>4. Extra pages <small style="font-weight:400;">(optional)</small></h4><p style="font-size:12px;color:var(--ink-soft);margin:0 0 8px;">Add handwritten notes, family stories with a photo, favourite quotes, full-page pictures or a kitchen conversions chart. Add as many as you like and choose where each one goes: the front, after the contents, after a particular recipe, or the end.</p>';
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

  html += '<div class="card-block"><h4>5. Look &amp; size</h4>';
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
  html += '<div class="card-block"><h4>6. Cover &amp; binding</h4>';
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
  html += '<div class="card-block"><h4>7. Preview, save &amp; share</h4>';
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
  return html + bkViewerHtml(v.cfg, v.pages, v.idx, 'bk-view-close', sync.user ? 'Back to Recipe Box' : 'Close', extra) + '</div>';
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
  if(sync.db) return cb(null, sync.db);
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
  var recs = prepareBookRecipes(cfg), id = cfg.publishedId || randomShareId(), db = sync.db, uidv = sync.user.uid;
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
  var base = sync.db.collection('books').doc(cfg.publishedId), n = cfg.publishedN || 0, dels = [];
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
  document.querySelectorAll('[data-bk-switch]').forEach(function(b){ b.onclick = function(){ state.bookId = b.getAttribute('data-bk-switch'); ui.bookBuilt = null; ui.bookPreview = null; saveState(); }; });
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
      var have = {}; state.recipes.forEach(function(r){ have[r.id] = true; });
      var missing = nb.sel.filter(function(id){ return !have[id]; }).length;
      nb.sel = nb.sel.filter(function(id){ return have[id]; });
      state.books.push(nb); state.bookId = nb.id; ui.bookBuilt = null; saveState();
      if(missing) alert(missing + ' recipe' + (missing === 1 ? ' from that book isn\u2019t' : 's from that book aren\u2019t') + ' in your collection on this device, so ' + (missing === 1 ? 'it was' : 'they were') + ' left out. Sync or import those recipes, then pick them again.');
    };
    rd.readAsText(file); bkOpenFile.value = '';
  };
  document.querySelectorAll('[data-bk-order]').forEach(function(b){ b.onclick = function(){ cfg.order = b.getAttribute('data-bk-order'); saveState(); }; });
  document.querySelectorAll('[data-bk-sections]').forEach(function(b){ b.onclick = function(){ cfg.sections = b.getAttribute('data-bk-sections'); saveState(); }; });
  document.querySelectorAll('[data-bk-fpos]').forEach(function(sl){ sl.onchange = function(){ var f = cfg.front[parseInt(sl.getAttribute('data-bk-fpos'), 10)]; if(f){ f.pos = sl.value; saveState(); } }; });
  var all = document.getElementById('bk-select-all');
  if(all) all.onclick = function(){
    var q = String(ui.bookSearch || '').toLowerCase(), add = [];
    state.recipes.slice().sort(function(a, b){ return String(a.title).toLowerCase() < String(b.title).toLowerCase() ? -1 : 1; }).forEach(function(r){
      if((!q || String(r.title).toLowerCase().indexOf(q) > -1) && cfg.sel.indexOf(r.id) === -1) add.push(r.id);
    });
    setSel(cfg.sel.concat(add));
  };
  var pcol = document.getElementById('bk-pick-col');
  if(pcol) pcol.onchange = function(){
    var cid = pcol.value; if(!cid) return;
    var add = state.recipes.filter(function(r){ return inCollection(r, cid) && cfg.sel.indexOf(r.id) === -1; }).map(function(r){ return r.id; });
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
    var add = state.recipes.filter(function(r){ return shelfOf(r) === 'repertoire' && cfg.sel.indexOf(r.id) === -1; }).sort(function(a, b){ return String(a.title).toLowerCase() < String(b.title).toLowerCase() ? -1 : 1; }).map(function(r){ return r.id; });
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

/* offline: a service worker keeps a copy of this page after the first visit (needs the page to be served over https, alongside sw.js) */
var offlineState = { supported: ('serviceWorker' in navigator), ready: false, error: '' };
(function(){
  if(!offlineState.supported || !/^https?:$/.test(location.protocol)) { offlineState.supported = false; return; }
  try{
    navigator.serviceWorker.register('sw.js').then(function(){ return navigator.serviceWorker.ready; }).then(function(){
      offlineState.ready = true; if(ui && ui.tab === 'settings') render();
    }).catch(function(err){ offlineState.error = String((err && err.message) || err); });
  }catch(e){ offlineState.error = String(e); }
})();
if(window.__RB_TEST){ window.__RB = { heuristicParseRecipeText: heuristicParseRecipeText, extractRecipeFromHtml: extractRecipeFromHtml, parseIngredientLine: parseIngredientLine, cleanOcrText: cleanOcrText, runAI: runAI, pageTextForAi: pageTextForAi, getState: function(){ return state; }, preprocessForOcr: typeof preprocessForOcr === 'function' ? preprocessForOcr : null }; }
loadState();
loadReadPrefs();
(function(){
  try{
    var box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;gap:1px;position:absolute;visibility:hidden;left:-99px;';
    var i1 = document.createElement('i'), i2 = document.createElement('i');
    i1.style.cssText = i2.style.cssText = 'display:block;height:1px;';
    box.appendChild(i1); box.appendChild(i2);
    document.body.appendChild(box);
    var ok = box.scrollHeight === 3;
    document.body.removeChild(box);
    if(!ok) document.documentElement.className += ' no-flex-gap';
  }catch(e){}
})();
setTimeout(function(){ if(!ui.loaded){ ui.loaded = true; render(); } }, 6000);
})();
