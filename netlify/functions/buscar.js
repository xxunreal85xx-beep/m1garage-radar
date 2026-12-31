```javascript
// M1 Garage Radar — Netlify Serverless Function: /.netlify/functions/buscar?q=Toyota+Prado
// Busca en vivo en VendeTuNave y FullCarro (max 180 dias / 6 meses, sin repetidos, FOTOS REALES).

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
  "Accept-Language": "es-CO,es;q=0.9",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
};

const MAX_DIAS = 180;

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=120",
  };
}

function slugify(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function slugToTitle(rawUrl) {
  try {
    const parts = new URL(rawUrl).pathname.split("/").filter(Boolean);
    const slug = (parts[parts.length - 1] || "").replace(/-\d{3,8}$/, "");
    const title = slug.replace(/-/g, " ").trim();
    return title
      ? title.replace(/\b\w/g, (m) => m.toUpperCase())
      : "Vehículo";
  } catch {
    return "Vehículo";
  }
}

function withinSixMonths(dateStr) {
  if (!dateStr) return true;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return true;
  const days = (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24);
  return days <= MAX_DIAS;
}

function normalizeImgUrl(raw, baseOrigin = "https://www.vendetunave.co") {
  if (!raw || typeof raw !== "string") return "";
  let u = raw.trim().replace(/&amp;/g, "&");
  if (!u || /^data:/i.test(u)) return "";
  if (u.startsWith("//")) u = `https:${u}`;
  else if (u.startsWith("/")) {
    const clean = u.replace(/^\/+/, "");
    if (baseOrigin.includes("vendetunave") && /\.(jpe?g|png|webp|avif)(\?|$)/i.test(clean) && !clean.startsWith("_next/")) {
      if (clean.startsWith("vendetunave/")) u = `https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/${clean}`;
      else if (clean.startsWith("images/")) u = `https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/vendetunave/${clean}`;
      else if (clean.startsWith("vehiculos/")) u = `https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/vendetunave/images/${clean}`;
      else u = `https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/vendetunave/images/vehiculos/${clean}`;
    } else {
      u = `${baseOrigin}${u}`;
    }
  }
  else if (!/^https?:\/\//i.test(u)) {
    // VendeTuNave stores image filenames served via AWS CloudFront CDN
    if (/\.(jpe?g|png|webp|avif)(\?|$)/i.test(u) && !u.includes(" ")) {
      const clean = u.replace(/^\/+/, "");
      if (baseOrigin.includes("vendetunave")) {
        if (clean.startsWith("vendetunave/")) {
          u = `https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/${clean}`;
        } else if (clean.startsWith("images/")) {
          u = `https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/vendetunave/${clean}`;
        } else if (clean.startsWith("vehiculos/")) {
          u = `https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/vendetunave/images/${clean}`;
        } else {
          u = `https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/vendetunave/images/vehiculos/${clean}`;
        }
      } else {
        u = `${baseOrigin}/${clean}`;
      }
    } else {
      return "";
    }
  }
  // Ignore obvious placeholders, logos, icons, avatars
  if (/(logo|icon|avatar|placeholder|sprite|default|favicon|no-?image|sin-?foto|banner|\.svg(\?|$))/i.test(u)) {
    return "";
  }
  return u;
}

function findImgDeep(obj, depth = 0, baseOrigin = "https://www.vendetunave.co") {
  if (!obj || depth > 4) return "";
  if (typeof obj === "string") {
    const s = obj.trim();
    if (
      (/\.(jpe?g|png|webp|avif)(\?|$)/i.test(s) ||
        /(cloudfront\.net|amazonaws\.com|vendetunave|cdn|storage|uploads|images|fotos)/i.test(s)) &&
      s.length > 10 &&
      s.length < 600
    ) {
      return normalizeImgUrl(s, baseOrigin);
    }
    return "";
  }
  if (Array.isArray(obj)) {
    for (const item of obj.slice(0, 8)) {
      const found = findImgDeep(item, depth + 1, baseOrigin);
      if (found) return found;
    }
    return "";
  }
  if (typeof obj === "object") {
    // Priority keys first
    const priority = [
      "imagen", "image", "foto", "portada", "url_imagen", "img",
      "imagen_principal", "foto_principal", "thumbnail", "picture",
      "cover", "url", "src", "path", "imagenes", "fotos", "images", "galeria", "media"
    ];
    for (const k of priority) {
      if (obj[k] !== undefined) {
        const found = findImgDeep(obj[k], depth + 1, baseOrigin);
        if (found) return found;
      }
    }
    for (const k of Object.keys(obj)) {
      if (priority.includes(k)) continue;
      if (/url|img|imag|foto|pic|thumb|cover|media|photo|file/i.test(k)) {
        const found = findImgDeep(obj[k], depth + 1, baseOrigin);
        if (found) return found;
      }
    }
  }
  return "";
}

function buildHtmlImageMap(html) {
  // Maps listing IDs found inside <a href="...-12345">...<img src="...">...</a>
  const map = new Map();
  const cardRegex = /<a[^>]+href="([^"]*-(\d{4,8}))"[^>]*>([\s\S]{0,2500}?)<\/a>/gi;
  let m;
  while ((m = cardRegex.exec(html)) !== null) {
    const vid = m[2];
    if (map.has(vid)) continue;
    const block = m[3];
    const imgMatch =
      block.match(/(?:data-src|data-lazy-src|src)="([^"]+)"/i) ||
      block.match(/srcset="([^",\s]+)/i);
    if (imgMatch) {
      const norm = normalizeImgUrl(imgMatch[1], "https://www.vendetunave.co");
      if (norm) map.set(vid, norm);
    }
  }
  return map;
}

function buildVtnUrl(v, title, vid) {
  const brand = slugify(v.labelMarca || v.marca || "");
  const model = slugify(v.labelModelo || v.modelo || "");
  const tSlug = slugify(title);
  if (vid && brand && model && tSlug) {
    return `https://www.vendetunave.co/vehiculos/carrosycamionetas/${brand}/${model}/${tSlug}-${vid}`;
  }
  if (vid && tSlug) {
    return `https://www.vendetunave.co/vehiculos/carrosycamionetas?search=${encodeURIComponent(title)}`;
  }
  return `https://www.vendetunave.co/vehiculos/carrosycamionetas?search=${encodeURIComponent(title)}`;
}

async function fetchVtnPage(url, tokens) {
  const results = [];
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) return results;
  const html = await res.text();
  const htmlImgMap = buildHtmlImageMap(html);

  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return results;
  const json = JSON.parse(m[1]);
  const vehicles =
    json?.props?.pageProps?.data?.vehicles ||
    json?.props?.pageProps?.vehicles ||
    json?.props?.pageProps?.initialState?.vehicles ||
    [];

  for (const v of vehicles) {
    if (v.tipo_moto) continue;
    const vid = String(v.id || "");
    const title = String(v.title || v.titulo || "").trim();
    const desc = String(v.descripcion || "");
    const hay = `${title} ${desc} ${v.labelMarca || ""} ${v.labelModelo || ""}`.toLowerCase();
    if (tokens.length && !tokens.every((t) => hay.includes(t))) continue;
    if (!withinSixMonths(v.fecha_publicacion || v.fecha_creacion)) continue;

    // 1) Try deep JSON extraction, 2) Fallback to rendered HTML <img> for this ID
    let image = findImgDeep(v, 0, "https://www.vendetunave.co");
    if (!image && vid && htmlImgMap.has(vid)) {
      image = htmlImgMap.get(vid);
    }
    // 2b) Direct CloudFront construction for VendeTuNave image fields
    if (!image) {
      const rawName = v.imagen_vehiculo || v.foto_vehiculo || v.image_principal || v.imagen || v.foto || v.image || v.thumbnail || v.portada || (Array.isArray(v.imagenes) && v.imagenes[0]) || (Array.isArray(v.fotos) && v.fotos[0]) || "";
      const candidate = typeof rawName === "string" ? rawName : (rawName && typeof rawName === "object" ? (rawName.url || rawName.path || rawName.imagen || rawName.nombre || "") : "");
      if (candidate) image = normalizeImgUrl(String(candidate), "https://www.vendetunave.co");
    }
    // 3) Fallback: if VTN provides filename in v.foto / v.image_name with known CloudFront/S3 or uploads pattern
    if (!image && vid) {
      const idIdx = html.indexOf(vid);
      if (idIdx !== -1) {
        const win = html.slice(Math.max(0, idIdx - 600), idIdx + 900);
        const im = win.match(/https?:\/\/[^\s"'<>\\]+?\.(?:jpe?g|png|webp)(?:\?[^\s"'<>\\]*)?/i);
        if (im) image = normalizeImgUrl(im[0], "https://www.vendetunave.co");
      }
    }

    const link = buildVtnUrl(v, title, vid);
    results.push({
      id: `vtn-${vid || slugify(title)}`,
      title: title || slugToTitle(link),
      source: "VendeTuNave",
      city: String(v.labelCiudad || v.labelDep || "Colombia"),
      year: Number(v.ano) || 2020,
      km: Number(v.kilometraje) || 0,
      price: Number(v.precio) || 0,
      permuta: /permuta|parte de pago|recibo/i.test(hay),
      plate: String(v.placa || "").toUpperCase(),
      url: link,
      image,
      date: v.fecha_publicacion || v.fecha_creacion || "",
      note: desc.slice(0, 90).trim(),
    });
    if (results.length >= 20) break;
  }
  return results;
}

async function searchVendeTuNave(query, tokens) {
  const urls = [
    `https://www.vendetunave.co/vehiculos/carrosycamionetas?search=${encodeURIComponent(query)}`,
  ];
  // Single-word brand fallback (fixes searches like "Lexus")
  if (tokens.length === 1) {
    urls.push(`https://www.vendetunave.co/${slugify(tokens[0])}`);
  }
  const settled = await Promise.allSettled(urls.map((u) => fetchVtnPage(u, tokens)));
  const out = [];
  const seen = new Set();
  for (const s of settled) {
    if (s.status !== "fulfilled") continue;
    for (const item of s.value) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out.slice(0, 20);
}

async function searchFullCarro(query, tokens) {
  const results = [];
  const seen = new Set();
  const url = `https://co.fullcarro.com/?s=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) return results;
  const html = await res.text();
  const blocks = html.split(/class="[^"]*\bvcard\b[^"]*"/i).slice(1);
  for (const blk of blocks) {
    const chunk = blk.slice(0, 5000);
    const hrefMatch = chunk.match(/href="(https?:\/\/co\.fullcarro\.com\/[^"]+|\/[^"]+)"/i);
    if (!hrefMatch) continue;
    let link = hrefMatch[1];
    if (link.startsWith("/")) link = `https://co.fullcarro.com${link}`;
    if (seen.has(link)) continue;
    const title = slugToTitle(link);
    const plain = chunk.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const hay = `${title} ${plain}`.toLowerCase();
    if (tokens.length && !tokens.every((t) => hay.includes(t))) continue;

    const priceMatch = chunk.match(/vcard__precio[^>]*>([^<]+)</i);
    const price = priceMatch ? Number(priceMatch[1].replace(/[^\d]/g, "")) : 0;
    const kmMatch = plain.match(/([\d.,]+)\s*km/i);
    const km = kmMatch ? Number(kmMatch[1].replace(/[^\d]/g, "")) : 0;
    const yearMatch = hay.match(/\b(199\d|20[0-2]\d)\b/);
    const year = yearMatch ? Number(yearMatch[1]) : 2020;

    const imgMatch =
      chunk.match(/data-lazy-src="([^"]+)"/i) ||
      chunk.match(/data-src="([^"]+)"/i) ||
      chunk.match(/<img[^>]+src="([^"]+)"/i) ||
      chunk.match(/srcset="([^",\s]+)/i) ||
      chunk.match(/background-image\s*:\s*url\(['"]?([^'")]+)['"]?\)/i);
    const image = imgMatch ? normalizeImgUrl(imgMatch[1], "https://co.fullcarro.com") : "";

    seen.add(link);
    results.push({
      id: `fc-${seen.size}-${year}`,
      title,
      source: "FullCarro",
      city: "Colombia",
      year,
      km,
      price,
      permuta: /permuta|parte de pago|recibo/i.test(hay),
      plate: "",
      url: link,
      image,
      date: "",
      note: "Publicado en FullCarro",
    });
    if (results.length >= 16) break;
  }
  return results;
}

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: corsHeaders(), body: "" };
  }

  const params = event.queryStringParameters || {};
  const q = String(params.q || "").trim();
  const permutaOnly = params.permuta === "1" || params.permuta === "true";
  const city = String(params.city || "").trim().toLowerCase();
  const tokens = q.split(/\s+/).map((t) => t.toLowerCase()).filter((t) => t.length >= 2);

  try {
    const [vtnRes, fcRes] = await Promise.allSettled([
      searchVendeTuNave(q || "mazda", tokens),
      searchFullCarro(q || "mazda", tokens),
    ]);

    let items = [];
    if (vtnRes.status === "fulfilled") items.push(...vtnRes.value);
    if (fcRes.status === "fulfilled") items.push(...fcRes.value);

    // Dedup across portals
    const unique = [];
    const seenKeys = new Set();
    let withPhoto = 0;
    for (const it of items) {
      const key = `${it.title.toLowerCase().replace(/[^a-z0-9]/g, "")}|${it.year}|${it.price}`;
      if (seenKeys.has(key) || (it.url && seenKeys.has(it.url))) continue;
      seenKeys.add(key);
      if (it.url) seenKeys.add(it.url);
      if (permutaOnly && !it.permuta) continue;
      if (city && city !== "toda colombia" && it.city !== "Colombia") {
        const normCity = city.includes("bogotá") || city.includes("bogota") ? "bogot" : city.slice(0, 5);
        if (!it.city.toLowerCase().includes(normCity)) continue;
      }
      if (it.price > 0) {
        if (it.image) withPhoto++;
        unique.push(it);
      }
    }

    return {
      statusCode: 200,
      headers: corsHeaders(),
      body: JSON.stringify({
        ok: true,
        query: q,
        count: unique.length,
        withPhoto,
        sources: {
          vendetunave: vtnRes.status === "fulfilled" ? vtnRes.value.length : 0,
          fullcarro: fcRes.status === "fulfilled" ? fcRes.value.length : 0,
        },
        items: unique,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: corsHeaders(),
      body: JSON.stringify({ ok: false, error: err.message, items: [] }),
    };
  }
};
```
