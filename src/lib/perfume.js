// ═══════════════════════════════════════════════════════════════════════════
// PERFUME HELPERS — pure functions (no React, no network) so they can be
// unit-tested. Categories, ml sizes, list parsing and the Fragrance migration.
// ═══════════════════════════════════════════════════════════════════════════

export const PERFUME_CATEGORIES = [
  "Perfumes",
  "Body Splash",
  "Perfume Oils (3ml)",
  "Perfume Oils (6ml)",
  "Perfume Oils (10ml)",
  "Deodorants",
];

// Categories where the bottle size is typed in per item
export const ML_INPUT_CATEGORIES = ["Perfumes", "Body Splash", "Deodorants"];

// Categories where the size is fixed by the category itself
export const OIL_ML = {
  "Perfume Oils (3ml)": 3,
  "Perfume Oils (6ml)": 6,
  "Perfume Oils (10ml)": 10,
};

export const GENDERS = ["Men", "Women", "Unisex"];

export const isPerfumeCategory = (cat) => PERFUME_CATEGORIES.includes(cat);

// "50", "50ml", "50 ML", "7.5ml" → "50" / "7.5"; anything else → ""
export function parseMl(size) {
  const m = String(size ?? "").trim().match(/^(\d+(?:\.\d+)?)\s*(?:ml)?$/i);
  return m ? m[1] : "";
}

// The text stored in product.size for a perfume-type product
export function sizeForPerfume(category, mlText) {
  if (OIL_ML[category]) return `${OIL_ML[category]}ml`;
  const ml = parseMl(mlText);
  return ml ? `${ml}ml` : "";
}

// Name shown on the sale line / receipt so two bottle sizes of one scent never look alike.
export function saleName(p) {
  if (!isPerfumeCategory(p.category) || (p.sizes && p.sizes.length > 0)) return p.name;
  const size = String(p.size || "").trim();
  if (!size || size === "—") return p.name;
  if (p.name.toLowerCase().includes(size.toLowerCase())) return p.name;
  return `${p.name} (${size})`;
}

// Merge a built-in category list with the user's custom ones, ignoring case-duplicates.
export function mergeCategories(builtIn, custom) {
  const seen = new Set(); const out = [];
  [...builtIn, ...(custom || [])].forEach(c => {
    const k = String(c || "").trim().toLowerCase();
    if (k && !seen.has(k)) { seen.add(k); out.push(String(c).trim()); }
  });
  return out;
}

// The old single "Fragrance" category becomes "Perfumes". Returns the same db object
// when nothing needed changing, plus the products that changed (so they can be re-synced).
export function migrateCategories(db) {
  if (!db || !Array.isArray(db.products)) return { db, changed: [], settingsChanged: false };
  const changed = [];
  const products = db.products.map(p => {
    if (p && p.category === "Fragrance") { const np = { ...p, category: "Perfumes" }; changed.push(np); return np; }
    return p;
  });
  let settings = db.settings;
  let settingsChanged = false;
  const cc = settings?.customCategories;
  if (Array.isArray(cc) && cc.some(c => String(c).toLowerCase() === "fragrance")) {
    settings = { ...settings, customCategories: cc.filter(c => String(c).toLowerCase() !== "fragrance") };
    settingsChanged = true;
  }
  if (!changed.length && !settingsChanged) return { db, changed, settingsChanged };
  return { db: { ...db, products, settings }, changed, settingsChanged };
}

// ── Category names people type → one of our six ─────────────────────────────
export function normalizeCategory(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";
  const flat = raw.toLowerCase().replace(/[\s_\-().]/g, "");
  for (const c of PERFUME_CATEGORIES) { if (c.toLowerCase().replace(/[\s_\-().]/g, "") === flat) return c; }
  const low = raw.toLowerCase();
  if (/\boil/.test(low)) {
    const n = low.match(/(\d+)\s*m?l?/);
    if (n && n[1] === "3") return "Perfume Oils (3ml)";
    if (n && n[1] === "6") return "Perfume Oils (6ml)";
    if (n && n[1] === "10") return "Perfume Oils (10ml)";
    return "";
  }
  if (/splash|body\s*mist|mist/.test(low)) return "Body Splash";
  if (/deo|roll[\s-]?on|antiperspirant/.test(low)) return "Deodorants";
  if (/perfume|fragrance|edp|edt|eau/.test(low)) return "Perfumes";
  return "";
}

// ── Number parsing: "GH₵ 250", "¢250", "250.50", "1 200" ────────────────────
export function parseMoney(text) {
  if (text === null || text === undefined) return NaN;
  let s = String(text).trim();
  if (!s) return NaN;
  s = s.replace(/gh[s₵c]|cedis?|ghc|[¢₵$]/gi, "").replace(/\s+/g, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");        // 1,200.50
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");                // 250,50
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}

// Minimal CSV line splitter that respects "quoted, values"
function splitLine(line, delim) {
  if (delim === "\t") return line.split("\t");
  const out = []; let cur = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function detectDelimiter(lines) {
  const probe = lines.slice(0, 5).join("\n");
  if (probe.includes("\t")) return "\t";
  if (probe.includes("|")) return "|";
  if (probe.includes(";")) return ";";
  if (probe.includes(",")) return ",";
  return null;
}

const HEADER_WORDS = {
  name: ["name", "item", "product", "perfume", "description"],
  price: ["price", "sellingprice", "sp", "selling", "amount"],
  qty: ["qty", "quantity", "stock", "count", "units"],
  cost: ["cost", "costprice", "cp", "buying", "buyingprice"],
  brand: ["brand", "make", "house"],
  ml: ["ml", "size", "volume", "bottle"],
  gender: ["for", "gender", "audience", "type", "sex"],
  category: ["category", "cat", "group"],
};
const DEFAULT_ORDER = ["name", "price", "qty", "cost", "brand", "ml", "gender", "category"];

function headerMap(cells) {
  const map = {}; let hits = 0;
  cells.forEach((c, i) => {
    const k = String(c).toLowerCase().replace(/[^a-z]/g, "");
    for (const [field, words] of Object.entries(HEADER_WORDS)) { if (words.includes(k) && map[field] === undefined) { map[field] = i; hits++; break; } }
  });
  return hits >= 2 && map.name !== undefined ? map : null;
}

export function normalizeGender(text) {
  const t = String(text || "").trim().toLowerCase();
  if (!t) return "";
  if (/^(m|men|man|male|gents?|him|for\s*men)$/.test(t)) return "Men";
  if (/^(w|f|women|woman|female|ladies|lady|her|for\s*women)$/.test(t)) return "Women";
  if (/^(u|unisex|both|all)$/.test(t)) return "Unisex";
  return "";
}

// Turn pasted text / a CSV file's text into rows ready for review.
// Every row: { name, price, cost, qty, ml, brand, gender, category, problems: [], notes: [] }
//   problems = must be fixed before saving; notes = FYI only.
//   category is "" unless the list has a category column that we recognised, so the
//   category chosen on screen applies to everything else.
export function parseList(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const delim = detectDelimiter(lines);
  let order = DEFAULT_ORDER.map((f, i) => [f, i]);
  let start = 0;
  let map = Object.fromEntries(order);
  if (delim) {
    const hm = headerMap(splitLine(lines[0], delim).map(s => s.trim()));
    if (hm) { map = hm; start = 1; }
  }
  const rows = [];
  for (let li = start; li < lines.length; li++) {
    const line = lines[li];
    let name = "", price = "", cost = "", qty = "", brand = "", mlRaw = "", genderRaw = "", catRaw = "";
    if (delim) {
      const c = splitLine(line, delim).map(s => s.trim());
      const get = (f) => (map[f] !== undefined ? (c[map[f]] ?? "") : "");
      name = get("name"); price = get("price"); cost = get("cost"); qty = get("qty"); brand = get("brand");
      mlRaw = get("ml"); genderRaw = get("gender"); catRaw = get("category");
    } else {
      // "Sauvage - 250"  /  "Sauvage : ¢250"  /  just "Sauvage"
      const m = line.match(/^(.*?)\s*[-–—:=]\s*((?:gh[s₵c]|[¢₵$])?\s*\d[\d.,]*)\s*$/i);
      if (m) { name = m[1].trim(); price = m[2]; } else { name = line; }
    }
    const p = parseMoney(price), co = parseMoney(cost);
    const qtyText = String(qty).trim();
    const q = qtyText === "" ? 0 : (/^\d+(\.\d+)?$/.test(qtyText) ? Number(qtyText) : NaN);
    const problems = [], notes = [];
    if (!name) problems.push("Missing name");
    if (String(price).trim() === "") problems.push("Missing price");
    else if (!(p > 0)) problems.push("Price isn't a number");
    if (String(cost).trim() !== "" && !(co >= 0)) problems.push("Cost isn't a number");
    if (!Number.isFinite(q) || q < 0) problems.push("Quantity isn't a number");
    let category = "";
    if (String(catRaw).trim()) {
      const nc = normalizeCategory(catRaw);
      if (nc) category = nc; else notes.push(`Category "${catRaw}" not recognised — using the category chosen above`);
    }
    const ml = parseMl(mlRaw);
    if (!ml && String(mlRaw).trim()) notes.push(`Size "${mlRaw}" isn't in ml — left blank`);
    rows.push({
      name, price: Number.isFinite(p) ? String(p) : "", cost: Number.isFinite(co) ? String(co) : "",
      qty: Number.isFinite(q) ? String(q) : qtyText, ml, brand: String(brand).trim(),
      gender: normalizeGender(genderRaw), category, problems, notes,
    });
  }
  return rows;
}

// Turn reviewed rows into product objects. `uid` is injected so tests are deterministic.
export function rowsToProducts(rows, defaults, uid) {
  return rows.map(r => {
    const category = r.category || defaults.category;
    return {
      id: uid(), name: r.name.trim(), category, sku: "",
      cost: Number(r.cost) || 0, price: Number(r.price) || 0, qty: Math.max(0, Math.floor(Number(r.qty) || 0)),
      threshold: 3, size: sizeForPerfume(category, r.ml), color: "", sizes: [],
      brand: (r.brand || defaults.brand || "").trim(), gender: r.gender || defaults.gender || "",
    };
  });
}
