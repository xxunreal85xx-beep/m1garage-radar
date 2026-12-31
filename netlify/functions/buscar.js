```javascript
// M1 Garage Radar - Netlify Serverless Function: /.netlify/functions/buscar?q=Toyota+Prado
// Sin comillas invertidas (backticks) para evitar errores al pegar o subir desde movil.
// Fotos reales via CloudFront de VendeTuNave + FullCarro, max 180 dias, timeout 5.5s.

var HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
  "Accept-Language": "es-CO,es;q=0.9",
  "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
};

var MAX_DIAS = 180;
var VTN_CDN = "https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/";

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=120"
  };
}

async function fetchTextWithTimeout(url, ms) {
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, ms || 4800);
  try {
    var res = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!res.ok) return "";
    return await res.text();
  } catch (e) {
    return "";
  } finally {
    clearTimeout(timer);
  }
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
  if (!u || /^data:/i.test(u) || u.indexOf(" ") !== -1) return "";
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
  if (/(logo|icon|avatar|placeholder|sprite|favicon|no-?image|sin-?foto|\.svg(\?|$))/i.test(u)) {
    return "";
  }
  return u;
}

function extractVtnImage(v) {
  var keys = [
    "imagen_vehiculo", "foto_vehiculo", "image_principal", "imagen_principal",
    "foto_principal", "imagen", "image", "foto", "portada", "url_imagen", "img",
    "thumbnail", "picture", "cover"
  ];
  for (var i = 0; i < keys.length; i++) {
    var val = v[keys[i]];
    if (typeof val === "string") {
      var n = normalizeImgUrl(val, "https://www.vendetunave.co");
      if (n) return n;
    } else if (val && typeof val === "object") {
      var inner = val.url || val.src || val.path || val.imagen || val.nombre || "";
      var n2 = normalizeImgUrl(String(inner), "https://www.vendetunave.co");
      if (n2) return n2;
    }
  }
  var arrKeys = ["imagenes", "fotos", "images", "galeria", "media"];
  for (var j = 0; j < arrKeys.length; j++) {
    var arr = v[arrKeys[j]];
    if (Array.isArray(arr) && arr.length) {
      var first = arr[0];
      var raw = typeof first === "string"
        ? first
        : (first && typeof first === "object" ? (first.url || first.src || first.path || first.imagen || first.nombre || "") : "");
      var n3 = normalizeImgUrl(String(raw), "https://www.vendetunave.co");
      if (n3) return n3;
    }
  }
  return "";
}

function findImageNearId(html, vid) {
  if (!vid) return "";
  var needle = "-" + vid + '"';
  var pos = html.indexOf(needle);
  if (pos === -1) pos = html.indexOf(String(vid));
  if (pos === -1) return "";
  var win = html.slice(pos, Math.min(html.length, pos + 1800));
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

async function fetchVtnPage(url, tokens) {
  var results = [];
  var html = await fetchTextWithTimeout(url, 4800);
  if (!html) return results;
  var startTag = '<script id="__NEXT_DATA__"';
  var sIdx = html.indexOf(startTag);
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

  for (var i = 0; i < vehicles.length; i++) {
    var v = vehicles[i];
    if (v.tipo_moto) continue;
    var vid = String(v.id || "");
    var title = String(v.title || v.titulo || "").trim();
    var desc = String(v.descripcion || "");
    var hay = (title + " " + desc + " " + (v.labelMarca || "") + " " + (v.labelModelo || "")).toLowerCase();
    var matchesAll = true;
    for (var t = 0; t < tokens.length; t++) {
      if (hay.indexOf(tokens[t]) === -1) { matchesAll = false; break; }
    }
    if (!matchesAll) continue;
    if (!withinSixMonths(v.fecha_publicacion || v.fecha_creacion)) continue;

    var image = extractVtnImage(v);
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

async function searchVendeTuNave(query, tokens) {
  var urls = [
    "https://www.vendetunave.co/vehiculos/carrosycamionetas?search=" + encodeURIComponent(query)
  ];
  if (tokens.length === 1) {
    urls.push("https://www.vendetunave.co/vehiculos/carrosycamionetas/" + slugify(tokens[0]));
  }
  var settled = await Promise.allSettled(urls.map(function (u) { return fetchVtnPage(u, tokens); }));
  var out = [];
  var seen = new Set();
  for (var i = 0; i < settled.length; i++) {
    var s = settled[i];
    if (s.status !== "fulfilled") continue;
    for (var j = 0; j < s.value.length; j++) {
      var item = s.value[j];
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out.slice(0, 20);
}

async function searchFullCarro(query, tokens) {
  var results = [];
  var seen = new Set();
  var url = "https://co.fullcarro.com/?s=" + encodeURIComponent(query);
  var html = await fetchTextWithTimeout(url, 4800);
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
    var matchesAll = true;
    for (var t = 0; t < tokens.length; t++) {
      if (hay.indexOf(tokens[t]) === -1) { matchesAll = false; break; }
    }
    if (!matchesAll) continue;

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

exports.handler = async function (event) {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: corsHeaders(), body: "" };
  }

  var params = event.queryStringParameters || {};
  var q = String(params.q || "").trim();
  var permutaOnly = params.permuta === "1" || params.permuta === "true";
  var city = String(params.city || "").trim().toLowerCase();
  var tokens = q.split(/\s+/).map(function (t) { return t.toLowerCase(); }).filter(function (t) { return t.length >= 2; });

  try {
    var resultsAll = await Promise.allSettled([
      searchVendeTuNave(q || "toyota", tokens),
      searchFullCarro(q || "toyota", tokens)
    ]);
    var vtnRes = resultsAll[0];
    var fcRes = resultsAll[1];

    var items = [];
    if (vtnRes.status === "fulfilled") items = items.concat(vtnRes.value);
    if (fcRes.status === "fulfilled") items = items.concat(fcRes.value);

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

    return {
      statusCode: 200,
      headers: corsHeaders(),
      body: JSON.stringify({
        ok: true,
        query: q,
        count: unique.length,
        withPhoto: withPhoto,
        sources: {
          vendetunave: vtnRes.status === "fulfilled" ? vtnRes.value.length : 0,
          fullcarro: fcRes.status === "fulfilled" ? fcRes.value.length : 0
        },
        items: unique
      })
    };
  } catch (err) {
    return {
      statusCode: 200,
      headers: corsHeaders(),
      body: JSON.stringify({ ok: false, error: err.message, count: 0, withPhoto: 0, items: [] })
    };
  }
};
```
