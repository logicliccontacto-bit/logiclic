// Actualiza el catálogo en vivo de la Tienda de Logiclic (public/tienda-dtech.json,
// public/tienda-derocha.json y public/tienda-suplementos.json) consultando directamente
// a los proveedores.
//
// Pensado para correr sin supervisión (tarea programada diaria): si un proveedor falla
// (sitio caído, cambio de estructura, etc.) se conserva el archivo anterior de ESE
// proveedor y se sigue con el otro, en vez de dejar el catálogo vacío.
//
// Nota sobre Natural Shop (suplementos): se publica el precio PÚBLICO de naturalshopcol.com
// TAL CUAL, sin sumar margen. El costo real con membresía VIP del cliente es un descuento
// variable (desde 10% en adelante, distinto por artículo) que solo se ve logueado en su
// cuenta — no es visible para un scraper — así que no hay forma de calcular un margen exacto.
// El cliente valida manualmente, producto por producto, si el precio publicado le deja
// margen suficiente frente a su costo real.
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

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Igual que fetchJson pero con reintentos ante 429/5xx (rate limiting esporádico).
async function fetchJsonConReintento(url, intentos = 3) {
  for (let i = 1; i <= intentos; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Logiclic catalog sync)' } });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
      return await res.json();
    } catch (err) {
      if (i === intentos) throw err;
      await esperar(1000 * i);
    }
  }
}

// Redondeo "psicológico" a terminación en 900, igual que los demás catálogos de Logiclic
function precioVenta(costoCOP, margenPct) {
  const bruto = costoCOP * (1 + margenPct / 100);
  return Math.ceil(bruto / 1000) * 1000 - 100;
}

// Limpieza defensiva mínima: el HTML viene de las páginas de producto de los proveedores,
// pero igual se quitan <script>/handlers antes de guardarlo (se inyecta como innerHTML en la Tienda).
function limpiarHtmlDescripcion(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/javascript:/gi, '')
    // D-TECH agrega un botón "Descargar contenido gráfico" pensado para sus revendedores,
    // no para el comprador final en nuestra Tienda.
    .replace(/<a class="dtech-content-btn"[\s\S]*?<\/a>/gi, '')
    // Restos de "copiar y pegar" desde Google Docs/Búsqueda (ej. <mark class="HxTRcb" data-sfc-...>)
    // que traen estilos/atributos que pueden romper el layout del modal de detalle.
    .replace(/<\/?mark\b[^>]*>/gi, '')
    .replace(/\sdata-[\w-]+="[^"]*"/gi, '')
    .replace(/\sdata-[\w-]+='[^']*'/gi, '')
    .replace(/\sstyle="[^"]*"/gi, '')
    .replace(/\sstyle='[^']*'/gi, '')
    .trim();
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
      imagenes: (p.images || []).map((i) => i.src),
      descripcionCorta: (p.short_description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      descripcionLarga: limpiarHtmlDescripcion(p.description),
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

const DR_IMG_HOST = 'https://derocha.dr360.store';

// Las páginas de producto de Odoo listan TODAS las fotos del carrusel con clase
// "product_detail_img" (el JSON-LD solo trae la primera, por eso no basta con eso).
function drExtraerGaleria(html) {
  const matches = [...html.matchAll(
    /class="[^"]*product_detail_img[^"]*"[^>]*src="([^"]+)"|src="([^"]+)"[^>]*class="[^"]*product_detail_img/g
  )].map((m) => m[1] || m[2]);
  const vistos = new Set();
  const urls = [];
  for (const src of matches) {
    const abs = src.startsWith('http') ? src : DR_IMG_HOST + src;
    if (!vistos.has(abs)) {
      vistos.add(abs);
      urls.push(abs);
    }
  }
  return urls;
}

function drExtraerDescripcionLarga(html) {
  const m = html.match(/<div class="oe_structure mb-3 text-muted"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/);
  return m ? limpiarHtmlDescripcion(m[1]) : '';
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
        const nombreCat = item.itemListElement[item.itemListElement.length - 2].name;
        // "Inicio > Todos los productos > Producto" no es una categoría real, solo la raíz del catálogo.
        if (nombreCat && nombreCat.trim().toLowerCase() !== 'todos los productos') {
          categoria = nombreCat;
        }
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
    if (!info) return null;
    const galeria = drExtraerGaleria(html);
    return {
      ...info,
      href,
      imagenes: galeria.length ? galeria : (info.imagen ? [info.imagen] : []),
      descripcionLarga: drExtraerDescripcionLarga(html),
    };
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
      imagenes: p.imagenes,
      descripcionCorta: '',
      descripcionLarga: p.descripcionLarga,
    });
  }

  return escribirSiHayDatos(path.join(PUBLIC, 'tienda-derocha.json'), catalogo, 'De Rocha');
}

// ───────────────────────── Natural Shop (naturalshopcol.com, Shopify) ─────────────────────────
// Suplementos deportivos. Cada colección de Shopify se mapea a una subcategoría de "Suplementos"
// (se refleja como "Suplementos - <nombre>" en el campo categoria, que es como la Tienda agrupa
// categorías de todos los proveedores hoy).

const NS_BASE = 'https://www.naturalshopcol.com';
const NS_COLECCIONES = [
  { handle: 'creatinas', nombre: 'Creatinas' },
  { handle: 'proteinas-1', nombre: 'Proteínas' },
  { handle: 'aminoacidos', nombre: 'Aminoácidos' },
  { handle: 'quemadores', nombre: 'Quemadores' },
  { handle: 'pre-entrenos', nombre: 'Pre-Entrenos' },
  { handle: 'precursores', nombre: 'Precursores' },
  { handle: 'multivitaminicos', nombre: 'Multivitamínicos' },
  { handle: 'salud', nombre: 'Mercado Saludable' },
  { handle: 'accesorios', nombre: 'Accesorios' },
  { handle: 'combos-1', nombre: 'Combos' },
  { handle: 'ropa-1', nombre: 'Ropa' },
];
const NS_PAUSA_MS = 400; // entre peticiones, para no gatillar rate limiting

async function nsRecolectarColeccion(handle) {
  let productos = [];
  for (let page = 1; ; page++) {
    const data = await fetchJsonConReintento(`${NS_BASE}/collections/${handle}/products.json?limit=250&page=${page}`);
    const batch = (data && data.products) || [];
    if (!batch.length) break;
    productos = productos.concat(batch);
    if (batch.length < 250) break;
    await esperar(NS_PAUSA_MS);
  }
  return productos;
}

async function actualizarNaturalShop() {
  const PROVEEDOR = 'NS';
  const vistos = new Map(); // product id -> { producto, catNombre } — primera colección donde aparece gana

  for (const col of NS_COLECCIONES) {
    let productos;
    try {
      productos = await nsRecolectarColeccion(col.handle);
    } catch (err) {
      console.error(`  (Natural Shop) error en colección ${col.handle}: ${err.message}`);
      continue;
    }
    for (const p of productos) {
      if (!vistos.has(p.id)) vistos.set(p.id, { producto: p, catNombre: col.nombre });
    }
    await esperar(NS_PAUSA_MS);
  }

  const catalogo = [];
  for (const { producto: p, catNombre } of vistos.values()) {
    const disponibles = (p.variants || []).filter((v) => v.available);
    if (!disponibles.length) continue;
    // Sin margen: el precio con membresía VIP de Natural Shop (descuento variable, desde 10%
    // en adelante) no se puede scrapear — solo se ve logueado en su cuenta. Por pedido del
    // cliente, se publica el precio público tal cual para que él valide caso a caso si le
    // deja margen suficiente, en vez de inflarlo con un margen calculado sobre un costo que
    // no conocemos.
    const precioPublico = Math.min(...disponibles.map((v) => parseFloat(v.price) || Infinity));
    if (!isFinite(precioPublico) || !precioPublico) continue;

    catalogo.push({
      id: PROVEEDOR + '-' + p.id,
      proveedor: PROVEEDOR,
      nombre: p.title,
      categoria: 'Suplementos - ' + catNombre,
      precio: precioPublico,
      imagenes: (p.images || []).map((i) => i.src),
      descripcionCorta: '',
      descripcionLarga: limpiarHtmlDescripcion(p.body_html),
    });
  }

  return escribirSiHayDatos(path.join(PUBLIC, 'tienda-suplementos.json'), catalogo, 'Natural Shop');
}

async function main() {
  console.log(`Actualizando catálogo de Tienda (margen ${MARGEN_PCT}%)...`);

  const resultados = await Promise.allSettled([actualizarDtech(), actualizarDerocha(), actualizarNaturalShop()]);
  resultados.forEach((r, i) => {
    if (r.status === 'rejected') {
      const proveedor = ['D-TECH', 'De Rocha', 'Natural Shop'][i];
      console.error(`  (${proveedor}) error: ${r.reason.message} — se conserva el archivo anterior.`);
    }
  });

  console.log('Listo.');
}

main().catch((err) => {
  console.error('Error en update-tienda-catalog.js:', err.message);
  process.exit(1);
});
