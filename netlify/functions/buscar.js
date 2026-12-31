const H = { "User-Agent": "Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36" };
const CDN = "https://d3bmp4azzreq60.cloudfront.net/fit-in/600x600/";
const CORS = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json; charset=utf-8" };

function slug(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function fixImg(u) {
  if (!u || typeof u !== "string") return "";
  u = u.trim();
  if (!u || u.indexOf("data:") === 0 || /(logo|icon|avatar|\.svg)/i.test(u)) return "";
  if (u.indexOf("//") === 0) return "https:" + u;
  if (u.indexOf("http") === 0) return u;
  const c = u.replace(/^\/+/, "");
  if (c.indexOf("vendetunave/") === 0) return CDN + c;
  if (c.indexOf("images/") === 0) return CDN + "vendetunave/" + c;
  if (c.indexOf("vehiculos/") === 0) return CDN + "vendetunave/images/" + c;
  return CDN + "vendetunave/images/vehiculos/" + c;
}

async function getHtml(url) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 5000);
  try {
    const r = await fetch(url, { headers: H, signal: c.signal });
    return r.ok ? await r.text() : "";
  } catch (e) { return ""; } finally { clearTimeout(t); }
}

exports.handler = async (ev) => {
  if (ev.httpMethod === "OPTIONS") return { statusCode: 204, headers: CORS, body: "" };
  const p = ev.queryStringParameters || {};
  const q = String(p.q || "toyota").trim();
  const perm = p.permuta === "1";
  const city = String(p.city || "").toLowerCase();
  const toks = q.toLowerCase().split(/\s+/).filter((x) => x.length >= 2);

  try {
    const html = await getHtml("https://www.vendetunave.co/vehiculos/carrosycamionetas?search=" + encodeURIComponent(q));
    const i1 = html.indexOf('id="__NEXT_DATA__"');
    const items = [];
    let withPhoto = 0;

    if (i1 !== -1) {
      const a = html.indexOf(">", i1) + 1;
      const b = html.indexOf("</script>", a);
      const data = JSON.parse(html.slice(a, b));
      const list = (data.props && data.props.pageProps && data.props.pageProps.data && data.props.pageProps.data.vehicles) || [];
      for (const v of list) {
        if (v.tipo_moto) continue;
        const title = String(v.title || "").trim();
        const desc = String(v.descripcion || "");
        const hay = (title + " " + desc + " " + (v.labelMarca || "") + " " + (v.labelModelo || "")).toLowerCase();
        if (toks.length && !toks.every((k) => hay.includes(k))) continue;
        const isPerm = /permuta|parte de pago|recibo/i.test(hay);
        if (perm && !isPerm) continue;
        const cty = String(v.labelCiudad || v.labelDep || "Colombia");
        if (city && city !== "toda colombia" && !cty.toLowerCase().includes(city.slice(0, 5))) continue;

        let img = fixImg(v.imagen || v.image || v.foto || v.imagen_vehiculo || v.portada || (Array.isArray(v.imagenes) && v.imagenes[0]));
        if (!img && v.id) {
          const pos = html.indexOf("-" + v.id);
          if (pos !== -1) {
            const m = html.slice(pos, pos + 1600).match(/https:\/\/d3bmp4azzreq60\.cloudfront\.net\/[^\s"'<>\\]+/i);
            if (m) img = m[0];
          }
        }
        if (img) withPhoto++;
        const br = slug(v.labelMarca || v.marca);
        const mo = slug(v.labelModelo || v.modelo);
        const link = (v.id && br && mo)
          ? "https://www.vendetunave.co/vehiculos/carrosycamionetas/" + br + "/" + mo + "/" + slug(title) + "-" + v.id
          : "https://www.vendetunave.co/vehiculos/carrosycamionetas?search=" + encodeURIComponent(title);

        items.push({
          id: "vtn-" + v.id, title, source: "VendeTuNave", city: cty,
          year: Number(v.ano) || 2020, km: Number(v.kilometraje) || 0, price: Number(v.precio) || 0,
          permuta: isPerm, plate: String(v.placa || "").toUpperCase(),
          url: link, image: img, date: v.fecha_publicacion || "", note: desc.slice(0, 90).trim()
        });
        if (items.length >= 20) break;
      }
    }
    return { statusCode: 200, headers: CORS, body: JSON.stringify({ ok: true, query: q, count: items.length, withPhoto, items }) };
  } catch (err) {
    return { statusCode: 200, headers: CORS, body: JSON.stringify({ ok: false, error: err.message, count: 0, items: [] }) };
  }
};
