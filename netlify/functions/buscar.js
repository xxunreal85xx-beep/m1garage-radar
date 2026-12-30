const HEADERS = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36",
  "Accept-Language": "es-CO,es;q=0.9",
};
const MAX_DIAS = 180;

function cors() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=120",
  };
}

function slug(s) {
  return String(s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function slugToTitle(u) {
  try {
    const p = new URL(u).pathname.split("/").filter(Boolean);
    const s = (p[p.length - 1] || "").replace(/-\d{3,8}$/, "").replace(/-/g, " ").trim();
    return s ? s.replace(/\b\w/g, (m) => m.toUpperCase()) : "Vehículo";
  } catch { return "Vehículo"; }
}

function ok6m(dStr) {
  if (!dStr) return true;
  const d = new Date(dStr);
  return Number.isNaN(d.getTime()) || (Date.now() - d.getTime()) / 86400000 <= MAX_DIAS;
}

function normImg(u, base) {
  const s = String(u || "").trim();
  if (!s) return "";
  if (s.startsWith("//")) return "https:" + s;
  if (s.startsWith("http")) return s;
  if (s.startsWith("/")) return base + s;
  return "";
}

function findImgDeep(obj, depth = 0) {
  if (!obj || depth > 3) return "";
  if (typeof obj === "string") {
    if (/\.(jpe?g|png|webp)(\?|$)/i.test(obj) && (obj.startsWith("http") || obj.startsWith("//") || obj.startsWith("/"))) {
      return obj;
    }
    return "";
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = findImgDeep(item, depth + 1);
      if (found) return found;
    }
    return "";
  }
  if (typeof obj === "object") {
    for (const [k, val] of Object.entries(obj)) {
      if (/img|imag|foto|photo|thumb|portada|url|src|cover|pic|media/i.test(k)) {
        const found = findImgDeep(val, depth + 1);
        if (found) return found;
      }
    }
    for (const val of Object.values(obj)) {
      const found = findImgDeep(val, depth + 1);
      if (found) return found;
    }
  }
  return "";
}

function getImgFromHtmlById(html, id) {
  if (!id) return "";
  const re = new RegExp(`https?:\\/\\/[^"'\\s<>]*${id}[^"'\\s<>]*\\.(?:jpe?g|png|webp)(?:\\?[^"'\\s<>]*)?`, "i");
  const m = html.match(re);
  return m ? m[0] : "";
}

function buildVtnUrl(v, fallback) {
  if (v.url && String(v.url).startsWith("http")) return v.url;
  const brand = slug(v.labelMarca || v.marca || "");
  const model = slug(v.labelLinea || v.linea || v.modelo || "");
  const titleSlug = slug(v.title || "");
  if (v.id && brand && model && titleSlug) {
    return `https://www.vendetunave.co/vehiculos/carrosycamionetas/${brand}/${model}/${titleSlug}-${v.id}`;
  }
  return `https://www.vendetunave.co/vehiculos/carrosycamionetas?search=${encodeURIComponent(v.title || fallback)}`;
}

async function fetchVTNPage(url, tokens, seen, out, q) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) return;
  const html = await r.text();
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return;
  const vs = JSON.parse(m[1])?.props?.pageProps?.data?.vehicles || [];
  for (const v of vs) {
    if (v.tipo_moto || seen.has(v.id)) continue;
    const title = String(v.title || "").trim();
    const desc = String(v.descripcion || "");
    const hay = `${title} ${desc} ${v.labelMarca || ""} ${v.labelLinea || ""}`.toLowerCase();
    if (tokens.length && !tokens.every((t) => hay.includes(t))) continue;
    if (!ok6m(v.fecha_publicacion || v.fecha_creacion)) continue;
    seen.add(v.id);
    const rawImg = findImgDeep(v) || getImgFromHtmlById(html, v.id);
    out.push({
      id: `vtn-${v.id}`, title: title || "Vehículo VendeTuNave", source: "VendeTuNave",
      city: String(v.labelCiudad || v.labelDep || "Colombia"), year: Number(v.ano) || 2020,
      km: Number(v.kilometraje) || 0, price: Number(v.precio) || 0,
      permuta: /permuta|parte de pago|recibo/i.test(hay), plate: String(v.placa || "").toUpperCase(),
      url: buildVtnUrl(v, q), image: normImg(rawImg, "https://www.vendetunave.co"),
      note: desc.slice(0, 90).trim(),
    });
  }
}

async function searchVTN(q, tokens) {
  const out = [], seen = new Set();
  const enc = encodeURIComponent(q);
  const parts = q.trim().split(/\s+/);
  const urls = [
    `https://www.vendetunave.co/vehiculos/carrosycamionetas?search=${enc}`,
    `https://www.vendetunave.co/vehiculos/carrosycamionetas?search=${enc}&page=2`,
  ];
  if (parts.length >= 2) {
    urls.push(`https://www.vendetunave.co/vehiculos/carrosycamionetas/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts.slice(1).join("-"))}`);
  }

  if (parts.length === 1) {
    urls.push(`https://www.vendetunave.co/vehiculos/carrosycamionetas/${encodeURIComponent(parts[0])}`);
  }
  
  
  await Promise.allSettled(urls.map((u) => fetchVTNPage(u, tokens, seen, out, q)));
  return out.slice(0, 32);
}

async function searchFC(q, tokens) {
  const out = [], seen = new Set();
  const r = await fetch(`https://co.fullcarro.com/?s=${encodeURIComponent(q)}`, { headers: HEADERS });
  if (!r.ok) return out;
  const blocks = (await r.text()).split(/class="[^"]*\bvcard\b[^"]*"/i).slice(1);
  for (const blk of blocks) {
    const ch = blk.slice(0, 4500);
    const hm = ch.match(/href="(https?:\/\/co\.fullcarro\.com\/[^"]+|\/[^"]+)"/i);
    if (!hm) continue;
    const link = hm[1].startsWith("/") ? `https://co.fullcarro.com${hm[1]}` : hm[1];
    if (seen.has(link)) continue;
    const title = slugToTitle(link);
    const plain = ch.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const hay = `${title} ${plain}`.toLowerCase();
    if (tokens.length && !tokens.every((t) => hay.includes(t))) continue;
    const pm = ch.match(/vcard__precio[^>]*>([^<]+)</i);
    const price = pm ? Number(pm[1].replace(/[^\d]/g, "")) : 0;
    const kmM = plain.match(/([\d.,]+)\s*km/i);
    const yrM = hay.match(/\b(199\d|20[0-2]\d)\b/);
    const im = ch.match(/data-src="([^"]+)"/i) || ch.match(/<img[^>]+src="([^"]+)"/i);
    const image = normImg(im ? im[1] : "", "https://co.fullcarro.com");
    seen.add(link);
    out.push({
      id: `fc-${seen.size}-${yrM ? yrM[1] : 2020}`, title, source: "FullCarro",
      city: "Colombia", year: yrM ? Number(yrM[1]) : 2020,
      km: kmM ? Number(kmM[1].replace(/[^\d]/g, "")) : 0, price,
      permuta: /permuta|parte de pago|recibo/i.test(hay), plate: "", url: link, image,
      note: "Publicado en FullCarro",
    });
    if (out.length >= 20) break;
  }
  return out;
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: cors(), body: "" };
  const p = event.queryStringParameters || {};
  const q = String(p.q || "").trim();
  const perm = p.permuta === "1" || p.permuta === "true";
  const city = String(p.city || "").trim().toLowerCase();
  const tokens = q.split(/\s+/).map((t) => t.toLowerCase()).filter((t) => t.length >= 2);
  try {
    const [a, b] = await Promise.allSettled([searchVTN(q || "mazda", tokens), searchFC(q || "mazda", tokens)]);
    const items = [...(a.status === "fulfilled" ? a.value : []), ...(b.status === "fulfilled" ? b.value : [])];
    const unique = [], seen = new Set();
    for (const it of items) {
      const k = `${it.title.toLowerCase().replace(/[^a-z0-9]/g, "")}|${it.year}|${it.price}`;
      if (seen.has(k) || (it.url && seen.has(it.url))) continue;
      seen.add(k); if (it.url) seen.add(it.url);
      if (perm && !it.permuta) continue;
      if (city && city !== "toda colombia" && it.city !== "Colombia") {
        const n = city.includes("bogot") ? "bogot" : city.slice(0, 5);
        if (!it.city.toLowerCase().includes(n)) continue;
      }
      if (it.price > 0) unique.push(it);
    }
    return { statusCode: 200, headers: cors(), body: JSON.stringify({ ok: true, query: q, count: unique.length, items: unique }) };
  } catch (e) {
    return { statusCode: 500, headers: cors(), body: JSON.stringify({ ok: false, error: e.message, items: [] }) };
  }
};
