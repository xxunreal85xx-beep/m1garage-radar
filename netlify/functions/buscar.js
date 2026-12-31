// M1 Garage Radar — Vercel Serverless Function: /api/buscar?q=Toyota+Prado
// 100% gratis en Vercel (100 deploys/dia), sin comillas invertidas, timeout 4.5s por portal.
// Fuentes en vivo: VendeTuNave (con ruta de marca para Lexus/etc.) + FullCarro + Wcar.
// Fotos reales via CloudFront (escaneo profundo JSON + ventana antes/despues del ID en HTML).

var HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
  "Accept-Language": "es-CO,es;q=0.9",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
};

var MAX_DIAS = 180;
var VTN_CDN = "https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/";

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
    var parts = new URL(rawUrl).pathname.split("/").filter(Boolean);
    var slug = (parts[parts.length - 1] || "").replace(/-\d{3,8}$/, "");
    var title = slug.replace(/-/g, " ").trim();
    return title
      ? title.replace(/\b\w/g, function (m) { return m.toUpperCase(); })
      : "Vehiculo";
  } catch (e) {
    return "Vehiculo";
  }
}

function withinSixMonths(dateStr) {
  if (!dateStr) return true;
  var d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return true;
  return (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24) <= MAX_DIAS;
}

async function fetchTextWithTimeout(url, ms) {
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, ms || 4500);
  try {
    var r = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!r.ok) return "";
    return await r.text();
  } catch (e) {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function toVtnCdn(cleanPath) {
  var c = String(cleanPath || "").replace(/^\/+/, "");
  if (c.indexOf("vendetunave/") === 0) return VTN_CDN + c;
  if (c.indexOf("images/") === 0) return VTN_CDN + "vendetunave/" + c;
  if (c.indexOf("vehiculos/") === 0) return VTN_CDN + "vendetunave/images/" + c;
  return VTN_CDN + "vendetunave/images/vehiculos/" + c;
}

function normalizeImgUrl(raw, baseOrigin) {
  if (!raw || typeof raw !== "string") return "";
  var origin = baseOrigin || "https://www.vendetunave.co";
  var u = raw.trim().replace(/&amp;/g, "&");
  if (!u || /^data:/i.test(u) || u.indexOf(" ") !== -1 || u.length > 500) return "";
  if (u.indexOf("//") === 0) {
    u = "https:" + u;
  } else if (u.indexOf("/") === 0) {
    if (origin.indexOf("vendetunave") !== -1 && /\.(jpe?g|png|webp|avif)(\?|$)/i.test(u) && u.indexOf("/_next/") !== 0) {
      u = toVtnCdn(u);
    } else {
      u = origin + u;
    }
  } else if (!/^https?:\/\//i.test(u)) {
    if (/\.(jpe?g|png|webp|avif)(\?|$)/i.test(u)) {
      u = origin.indexOf("vendetunave") !== -1 ? toVtnCdn(u) : (origin + "/" + u.replace(/^\/+/, ""));
    } else {
      return "";
    }
  }
  if (/(logo|icon|avatar|placeholder|sprite|favicon|no-?image|sin-?foto|banner|\.svg(\?|$))/i.test(u)) {
    return "";
  }
  return u;
}

function findImgDeep(obj, depth, origin) {
  if (!obj || depth > 4) return "";
  if (typeof obj === "string") {
    if (/\.(jpe?g|png|webp|avif)(\?|$)/i.test(obj) || /cloudfront\.net|amazonaws\.com/i.test(obj)) {
      return normalizeImgUrl(obj, origin);
    }
    return "";
  }
  if (Array.isArray(obj)) {
    for (var i = 0; i < Math.min(obj.length, 6); i++) {
      var found = findImgDeep(obj[i], depth + 1, origin);
      if (found) return found;
    }
    return "";
  }
  if (typeof obj === "object") {
    var keys = Object.keys(obj);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      var v = obj[k];
      if (typeof v === "string" && (/\.(jpe?g|png|webp|avif)(\?|$)/i.test(v) || /cloudfront\.net/i.test(v))) {
        var n = normalizeImgUrl(v, origin);
        if (n) return n;
      }
    }
    for (var m = 0; m < keys.length; m++) {
      var k2 = keys[m];
      if (typeof obj[k2] === "object" && obj[k2] !== null) {
        var n2 = findImgDeep(obj[k2], depth + 1, origin);
        if (n2) return n2;
      }
    }
  }
  return "";
}

function findImageNearId(html, vid) {
  if (!vid) return "";
  var needle = "-" + vid;
  var pos = html.indexOf(needle);
  if (pos === -1) pos = html.indexOf(String(vid));
  if (pos === -1) return "";
  // Search BOTH before (<img> above link) and after the listing ID
  var start = Math.max(0, pos - 1400);
  var end = Math.min(html.length, pos + 1600);
  var win = html.slice(start, end);
  var cf = win.match(/https:\/\/d3bmp4azzreq60\.cloudfront\.net\/[^\s"'<>\\]+/i);
  if (cf) return normalizeImgUrl(cf[0], "https://www.vendetunave.co");
  var img = win.match(/https?:\/\/[^\s"'<>\\]+?\.(?:webp|jpe?g|png)/i);
  if (img) return normalizeImgUrl(img[0], "https://www.vendetunave.co");
  return "";
}

function buildVtnUrl(v, title, vid) {
  var brand = slugify(v.labelMarca || v.marca || "");
  var model = slugify(v.labelModelo || v.modelo || "");
  var tSlug = slugify(title);
  if (vid && brand && model && tSlug) {
    return "https://www.vendetunave.co/vehiculos/carrosycamionetas/" + brand + "/" + model + "/" + tSlug + "-" + vid;
  }
  return "https://www.vendetunave.co/vehiculos/carrosycamionetas?search=" + encodeURIComponent(title);
}

async function fetchVtnPage(url, tokens, debugBag) {
  var results = [];
  var html = await fetchTextWithTimeout(url, 4500);
  if (!html) return results;
  var sIdx = html.indexOf('id="__NEXT_DATA__"');
  if (sIdx === -1) return results;
  var contentStart = html.indexOf(">", sIdx);
  var contentEnd = html.indexOf("</script>", contentStart);
  if (contentStart === -1 || contentEnd === -1) return results;

  var json;
  try {
    json = JSON.parse(html.slice(contentStart + 1, contentEnd));
  } catch (e) {
    return results;
  }

  var vehicles =
    (json && json.props && json.props.pageProps && json.props.pageProps.data && json.props.pageProps.data.vehicles) ||
    (json && json.props && json.props.pageProps && json.props.pageProps.vehicles) ||
    [];

  if (debugBag && !debugBag.sampleVehicleKeys && vehicles.length) {
    debugBag.sampleVehicleKeys = Object.keys(vehicles[0]);
    var imgFields = {};
    var ks = Object.keys(vehicles[0]);
    for (var d = 0; d < ks.length; d++) {
      var val = vehicles[0][ks[d]];
      if (/img|imag|foto|pic|photo|url|thumb|cover|file|path|gal/i.test(ks[d])) {
        imgFields[ks[d]] = val;
      }
    }
    debugBag.sampleImgFields = imgFields;
  }

  for (var i = 0; i < vehicles.length; i++) {
    var v = vehicles[i];
    if (v.tipo_moto) continue;
    var vid = String(v.id || "");
    var title = String(v.title || v.titulo || "").trim();
    var desc = String(v.descripcion || "");
    var hay = (title + " " + desc + " " + (v.labelMarca || "") + " " + (v.labelModelo || "")).toLowerCase();
    var okTok = true;
    for (var t = 0; t < tokens.length; t++) {
      if (hay.indexOf(tokens[t]) === -1) { okTok = false; break; }
    }
    if (!okTok) continue;
    if (!withinSixMonths(v.fecha_publicacion || v.fecha_creacion)) continue;

    var image = findImgDeep(v, 0, "https://www.vendetunave.co");
    if (!image && vid) image = findImageNearId(html, vid);

    var link = buildVtnUrl(v, title, vid);
    results.push({
      id: "vtn-" + (vid || slugify(title)),
      title: title || slugToTitle(link),
      source: "VendeTuNave",
      city: String(v.labelCiudad || v.labelDep || "Colombia"),
      year: Number(v.ano) || 2020,
      km: Number(v.kilometraje) || 0,
      price: Number(v.precio) || 0,
      permuta: /permuta|parte de pago|recibo/i.test(hay),
      plate: String(v.placa || "").toUpperCase(),
      url: link,
      image: image,
      date: v.fecha_publicacion || v.fecha_creacion || "",
      note: desc.slice(0, 90).trim()
    });
    if (results.length >= 20) break;
  }
  return results;
}

async function searchVendeTuNave(query, tokens, debugBag) {
  var urls = [
    "https://www.vendetunave.co/vehiculos/carrosycamionetas?search=" + encodeURIComponent(query)
  ];
  if (tokens.length === 1) {
    urls.push("https://www.vendetunave.co/vehiculos/carrosycamionetas/" + slugify(tokens[0]));
  }
  var settled = await Promise.allSettled(urls.map(function (u) { return fetchVtnPage(u, tokens, debugBag); }));
  var out = [];
  var seen = new Set();
  for (var i = 0; i < settled.length; i++) {
    if (settled[i].status !== "fulfilled") continue;
    var arr = settled[i].value;
    for (var j = 0; j < arr.length; j++) {
      if (seen.has(arr[j].id)) continue;
      seen.add(arr[j].id);
      out.push(arr[j]);
    }
  }
  return out.slice(0, 20);
}

async function searchFullCarro(query, tokens) {
  var results = [];
  var seen = new Set();
  var html = await fetchTextWithTimeout("https://co.fullcarro.com/?s=" + encodeURIComponent(query), 4500);
  if (!html) return results;
  var blocks = html.split("vcard").slice(1);
  for (var i = 0; i < blocks.length; i++) {
    var chunk = blocks[i].slice(0, 3500);
    var hrefMatch = chunk.match(/href="(https?:\/\/co\.fullcarro\.com\/[^"]+|\/[^"]+)"/i);
    if (!hrefMatch) continue;
    var link = hrefMatch[1];
    if (link.indexOf("/") === 0) link = "https://co.fullcarro.com" + link;
    if (seen.has(link)) continue;
    var title = slugToTitle(link);
    var plain = chunk.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    var hay = (title + " " + plain).toLowerCase();
    var okTok = true;
    for (var t = 0; t < tokens.length; t++) {
      if (hay.indexOf(tokens[t]) === -1) { okTok = false; break; }
    }
    if (!okTok) continue;

    var priceMatch = chunk.match(/__precio[^>]*>([^<]+)</i);
    var price = priceMatch ? Number(priceMatch[1].replace(/[^\d]/g, "")) : 0;
    var kmMatch = plain.match(/([\d.,]+)\s*km/i);
    var km = kmMatch ? Number(kmMatch[1].replace(/[^\d]/g, "")) : 0;
    var yearMatch = hay.match(/\b(199\d|20[0-2]\d)\b/);
    var year = yearMatch ? Number(yearMatch[1]) : 2020;

    var imgMatch =
      chunk.match(/data-lazy-src="([^"]+)"/i) ||
      chunk.match(/data-src="([^"]+)"/i) ||
      chunk.match(/<img[^>]+src="([^"]+)"/i);
    var image = imgMatch ? normalizeImgUrl(imgMatch[1], "https://co.fullcarro.com") : "";

    seen.add(link);
    results.push({
      id: "fc-" + seen.size + "-" + year,
      title: title,
      source: "FullCarro",
      city: "Colombia",
      year: year,
      km: km,
      price: price,
      permuta: /permuta|parte de pago|recibo/i.test(hay),
      plate: "",
      url: link,
      image: image,
      date: "",
      note: "Publicado en FullCarro"
    });
    if (results.length >= 16) break;
  }
  return results;
}

async function searchWcar(query, tokens) {
  var results = [];
  var seen = new Set();
  var html = await fetchTextWithTimeout("https://wcar.co/carros-usados?search=" + encodeURIComponent(query), 4500);
  if (!html) return results;
  var linkRegex = /href="(\/carros-usados\/[^"]+)"/gi;
  var m;
  while ((m = linkRegex.exec(html)) !== null && results.length < 12) {
    var rel = m[1];
    var link = "https://wcar.co" + rel;
    if (seen.has(link)) continue;
    var start = Math.max(0, m.index - 800);
    var end = Math.min(html.length, m.index + 1400);
    var chunk = html.slice(start, end);
    var title = slugToTitle(link);
    var plain = chunk.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    var hay = (title + " " + plain).toLowerCase();
    var okTok = true;
    for (var t = 0; t < tokens.length; t++) {
      if (hay.indexOf(tokens[t]) === -1) { okTok = false; break; }
    }
    if (!okTok) continue;
    var priceMatch = plain.match(/\$\s?([\d.,]{7,14})/);
    var price = priceMatch ? Number(priceMatch[1].replace(/[^\d]/g, "")) : 0;
    if (price < 8000000) continue;
    var kmMatch = plain.match(/([\d.,]+)\s*km/i);
    var km = kmMatch ? Number(kmMatch[1].replace(/[^\d]/g, "")) : 0;
    var yearMatch = hay.match(/\b(20[0-2]\d)\b/);
    var year = yearMatch ? Number(yearMatch[1]) : 2021;
    var imgMatch = chunk.match(/https?:\/\/[^\s"'<>\\]+?\.(?:webp|jpe?g|png)/i);
    var image = imgMatch ? normalizeImgUrl(imgMatch[0], "https://wcar.co") : "";

    seen.add(link);
    results.push({
      id: "wc-" + seen.size + "-" + year,
      title: title,
      source: "Wcar",
      city: "Colombia",
      year: year,
      km: km,
      price: price,
      permuta: /permuta|parte de pago|recibo/i.test(hay),
      plate: "",
      url: link,
      image: image,
      date: "",
      note: "Publicado en Wcar"
    });
  }
  return results;
}

module.exports = async function (req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=120, stale-while-revalidate=60");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  var params = req.query || {};
  var q = String(params.q || "").trim();
  var permutaOnly = params.permuta === "1" || params.permuta === "true";
  var city = String(params.city || "").trim().toLowerCase();
  var debugMode = params.debug === "1";
  var tokens = q.split(/\s+/).map(function (t) { return t.toLowerCase(); }).filter(function (t) { return t.length >= 2; });
  var debugBag = debugMode ? {} : null;

  try {
    var settled = await Promise.allSettled([
      searchVendeTuNave(q || "toyota", tokens, debugBag),
      searchFullCarro(q || "toyota", tokens),
      searchWcar(q || "toyota", tokens)
    ]);

    var items = [];
    for (var s = 0; s < settled.length; s++) {
      if (settled[s].status === "fulfilled") items = items.concat(settled[s].value);
    }

    var unique = [];
    var seenKeys = new Set();
    var withPhoto = 0;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var key = it.title.toLowerCase().replace(/[^a-z0-9]/g, "") + "|" + it.year + "|" + it.price;
      if (seenKeys.has(key) || (it.url && seenKeys.has(it.url))) continue;
      seenKeys.add(key);
      if (it.url) seenKeys.add(it.url);
      if (permutaOnly && !it.permuta) continue;
      if (city && city !== "toda colombia" && it.city !== "Colombia") {
        var normCity = (city.indexOf("bogotá") !== -1 || city.indexOf("bogota") !== -1) ? "bogot" : city.slice(0, 5);
        if (it.city.toLowerCase().indexOf(normCity) === -1) continue;
      }
      if (it.price > 0) {
        if (it.image) withPhoto++;
        unique.push(it);
      }
    }

    var payload = {
      ok: true,
      query: q,
      count: unique.length,
      withPhoto: withPhoto,
      sources: {
        vendetunave: settled[0].status === "fulfilled" ? settled[0].value.length : 0,
        fullcarro: settled[1].status === "fulfilled" ? settled[1].value.length : 0,
        wcar: settled[2].status === "fulfilled" ? settled[2].value.length : 0
      },
      items: unique
    };
    if (debugMode) payload.debug = debugBag;

    return res.status(200).json(payload);
  } catch (err) {
    return res.status(200).json({ ok: false, error: err.message, count: 0, withPhoto: 0, items: [] });
  }
};