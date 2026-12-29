// Actualiza el catálogo en vivo de la Tienda de Logiclic (public/tienda-dtech.json y
// public/tienda-derocha.json) consultando directamente a los dos proveedores.
//
// Pensado para correr sin supervisión (tarea programada diaria): si un proveedor falla
// (sitio caído, cambio de estructura, etc.) se conserva el archivo anterior de ESE
// proveedor y se sigue con el otro, en vez de dejar el catálogo vacío.
//
// Uso: node scripts/update-tienda-catalog.js [margen%]   (margen por defecto: 40)
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const MARGEN_PCT = parseFloat(process.argv[2]) || 40;

function fetchJson(url) {
  return fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Logiclic catalog sync)' } }).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
    return res.json();
  });
}

function fetchHtml(url) {
  return fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Logiclic catalog sync)' } }).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
    return res.text();
  });
}

// Redondeo "psicológico" a terminación en 900, igual que los demás catálogos de Logiclic
function precioVenta(costoCOP, margenPct) {
  const bruto = costoCOP * (1 + margenPct / 100);
  return Math.ceil(bruto / 1000) * 1000 - 100;
}

function escribirSiHayDatos(jsonPath, catalogo, nombreProveedor) {
  if (!catalogo.length) {
    console.warn(`  (${nombreProveedor}) sin productos obtenidos — se conserva el archivo anterior.`);
    return false;
  }
  fs.writeFileSync(jsonPath, JSON.stringify(catalogo), 'utf8');
  console.log(`  (${nombreProveedor}) ${catalogo.length} productos escritos en ${path.basename(jsonPath)}`);
  return true;
}

// ───────────────────────── D-TECH (catalogodtech.com, WooCommerce) ─────────────────────────

async function actualizarDtech() {
  const PROVEEDOR = 'DT';
  const SOURCE = 'https://catalogodtech.com/wp-json/wc/store/v1/products';
  const PER_PAGE = 100;

  let all = [];
  for (let page = 1; ; page++) {
    const batch = await fetchJson(`${SOURCE}?per_page=${PER_PAGE}&page=${page}`);
    if (!batch.length) break;
    all = all.concat(batch);
    if (batch.length < PER_PAGE) break;
  }

  const catalogo = [];
  for (const p of all) {
    const costo = parseInt(p.prices.price, 10);
    if (!costo || !p.is_in_stock) continue;
    const venta = precioVenta(costo, MARGEN_PCT);
    const categoria = (p.categories && p.categories[0] && p.categories[0].name) || 'Sin categoría';

    catalogo.push({
      id: PROVEEDOR + '-' + p.id,
      proveedor: PROVEEDOR,
      nombre: p.name,
      categoria,
      precio: venta,
      imagenes: (p.images || []).slice(0, 5).map((i) => i.src),
      descripcionCorta: (p.short_description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    });
  }

  return escribirSiHayDatos(path.join(PUBLIC, 'tienda-dtech.json'), catalogo, 'D-TECH');
}

// ───────────────────────── De Rocha (derocha.com.co, Odoo) ─────────────────────────

const DR_BASE = 'https://derocha.com.co/3174098890';
const DR_CARD_MARKER = /<div class="oe_product\s/;
const DR_CONCURRENCIA = 8;

async function drRecolectarHrefs() {
  const hrefs = new Set();
  let pagina = 1;
  let prevKey = null;
  while (true) {
    const url = pagina === 1 ? `${DR_BASE}/shop` : `${DR_BASE}/shop/page/${pagina}`;
    const html = await fetchHtml(url);
    const chunks = html.split(DR_CARD_MARKER).slice(1);
    const enEstaPagina = [];
    for (const chunk of chunks) {
      const hrefMatch = chunk.match(/data-href="(\/shop\/[^"]*)"/);
      if (hrefMatch) enEstaPagina.push(hrefMatch[1]);
    }
    const key = enEstaPagina.join(',');
    if (!enEstaPagina.length || key === prevKey) break;
    enEstaPagina.forEach((h) => hrefs.add(h));
    prevKey = key;
    pagina++;
    if (pagina > 80) break;
  }
  return Array.from(hrefs);
}

function drExtraerProductoDeJsonLd(html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  let producto = null;
  let categoria = 'Sin categoría';
  for (const b of blocks) {
    let parsed;
    try {
      parsed = JSON.parse(b);
    } catch (e) {
      continue;
    }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    for (const item of items) {
      if (item['@type'] === 'Product') producto = item;
      if (item['@type'] === 'BreadcrumbList' && item.itemListElement && item.itemListElement.length >= 3) {
        categoria = item.itemListElement[item.itemListElement.length - 2].name || categoria;
      }
    }
  }
  if (!producto || !producto.offers || !producto.offers.price) return null;
  return {
    nombre: producto.name,
    costo: Math.round(producto.offers.price),
    imagen: producto.image || '',
    categoria,
  };
}

async function conConcurrencia(items, limite, tarea) {
  const resultados = [];
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      try {
        resultados[idx] = await tarea(items[idx]);
      } catch (err) {
        resultados[idx] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: limite }, worker));
  return resultados;
}

async function actualizarDerocha() {
  const PROVEEDOR = 'DR';
  const hrefs = await drRecolectarHrefs();
  if (!hrefs.length) {
    console.warn('  (De Rocha) no se encontraron enlaces de producto — se conserva el archivo anterior.');
    return false;
  }

  const datos = await conConcurrencia(hrefs, DR_CONCURRENCIA, async (href) => {
    const html = await fetchHtml(`https://derocha.com.co${href}`);
    const info = drExtraerProductoDeJsonLd(html);
    return info ? { ...info, href } : null;
  });

  const catalogo = [];
  for (const p of datos) {
    if (!p || !p.costo) continue;
    const venta = precioVenta(p.costo, MARGEN_PCT);
    const idMatch = p.href.match(/-(\d+)$/);
    const id = idMatch ? idMatch[1] : p.href;

    catalogo.push({
      id: PROVEEDOR + '-' + id,
      proveedor: PROVEEDOR,
      nombre: p.nombre,
      categoria: p.categoria,
      precio: venta,
      imagenes: p.imagen ? [p.imagen] : [],
      descripcionCorta: '',
    });
  }

  return escribirSiHayDatos(path.join(PUBLIC, 'tienda-derocha.json'), catalogo, 'De Rocha');
}

async function main() {
  console.log(`Actualizando catálogo de Tienda (margen ${MARGEN_PCT}%)...`);

  const resultados = await Promise.allSettled([actualizarDtech(), actualizarDerocha()]);
  resultados.forEach((r, i) => {
    if (r.status === 'rejected') {
      const proveedor = i === 0 ? 'D-TECH' : 'De Rocha';
      console.error(`  (${proveedor}) error: ${r.reason.message} — se conserva el archivo anterior.`);
    }
  });

  console.log('Listo.');
}

main().catch((err) => {
  console.error('Error en update-tienda-catalog.js:', err.message);
  process.exit(1);
});
