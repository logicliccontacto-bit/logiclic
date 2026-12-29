(function () {
  var WHATSAPP_NUMBER = '573222624012';
  var PAGE_SIZE = 24;
  var MINOR_WORDS = ['y', 'de', 'del', 'la', 'el', 'en', 'a'];

  var allProducts = [];
  var filtered = [];
  var shownCount = 0;
  var activeCatKey = 'todas';
  var soloOfertas = false;
  var searchTerm = '';

  var gridEl = document.getElementById('tiendaGrid');
  var selectEl = document.getElementById('tiendaCategoria');
  var ofertasEl = document.getElementById('tiendaOfertas');
  var countEl = document.getElementById('tiendaCount');
  var cargarMasBtn = document.getElementById('tiendaCargarMas');
  var searchEl = document.getElementById('tiendaSearch');

  function formatCOP(n) {
    return '$' + Math.round(n).toLocaleString('es-CO');
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  // Normaliza nombres de categoría para que "MASCOTAS", "Mascotas" y "mascotas " (provenientes
  // de distintos proveedores, con distinto formato) se agrupen como una sola categoría.
  function normalizarCategoria(raw) {
    var key = (raw || 'sin categoria')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().trim().replace(/[^\w\s/]/g, '').replace(/\s+/g, ' ').trim();
    return key || 'sin categoria';
  }

  function tituloCategoria(key) {
    if (key === 'sin categoria') return 'Sin categoría';
    return key.split(' ').map(function (w, i) {
      if (i > 0 && MINOR_WORDS.indexOf(w) !== -1) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }

  function esOferta(catKey) {
    return catKey.indexOf('oferta') !== -1 || catKey.indexOf('remate') !== -1;
  }

  function whatsappLink(producto) {
    var msg = 'Hola, quiero más info de: ' + producto.nombre + ' (' + formatCOP(producto.precio) + ')';
    return 'https://wa.me/' + WHATSAPP_NUMBER + '?text=' + encodeURIComponent(msg);
  }

  function cardHtml(p) {
    var img = p.imagenes && p.imagenes[0] ? p.imagenes[0] : '';
    return (
      '<article class="tienda-card">' +
        '<div class="tienda-card-img">' +
          '<span class="tienda-card-prov" title="Proveedor: ' + escapeHtml(p.proveedor) + '">' + escapeHtml(p.proveedor) + '</span>' +
          '<img src="' + escapeHtml(img) + '" alt="' + escapeHtml(p.nombre) + '" loading="lazy">' +
        '</div>' +
        '<div class="tienda-card-body">' +
          '<span class="tienda-card-cat">' + escapeHtml(p._catLabel) + '</span>' +
          '<h3>' + escapeHtml(p.nombre) + '</h3>' +
          '<div class="tienda-card-price">' + formatCOP(p.precio) + '</div>' +
          '<a href="' + whatsappLink(p) + '" target="_blank" rel="noopener noreferrer" class="tienda-card-cta">Pedir por WhatsApp</a>' +
        '</div>' +
      '</article>'
    );
  }

  function applyFilters() {
    searchTerm = (searchEl.value || '').trim().toLowerCase();
    filtered = allProducts.filter(function (p) {
      var matchCat = activeCatKey === 'todas' || p._catKey === activeCatKey;
      var matchOferta = !soloOfertas || esOferta(p._catKey);
      var matchSearch = !searchTerm || p.nombre.toLowerCase().indexOf(searchTerm) !== -1;
      return matchCat && matchOferta && matchSearch;
    });
    shownCount = Math.min(PAGE_SIZE, filtered.length);
    renderGrid();
  }

  function renderGrid() {
    var visible = filtered.slice(0, shownCount);
    gridEl.innerHTML = visible.map(cardHtml).join('');
    countEl.textContent = filtered.length
      ? ('Mostrando ' + visible.length + ' de ' + filtered.length + ' productos')
      : 'No encontramos productos con ese filtro.';
    cargarMasBtn.style.display = shownCount < filtered.length ? 'inline-flex' : 'none';
  }

  function renderSelect(categoriasOrdenadas) {
    var opciones = [{ key: 'todas', label: 'Todas las categorías' }].concat(categoriasOrdenadas);
    selectEl.innerHTML = opciones.map(function (c) {
      return '<option value="' + escapeHtml(c.key) + '">' + escapeHtml(c.label) + '</option>';
    }).join('');

    selectEl.addEventListener('change', function () {
      activeCatKey = selectEl.value;
      applyFilters();
    });
  }

  ofertasEl.addEventListener('change', function () {
    soloOfertas = ofertasEl.checked;
    applyFilters();
  });

  cargarMasBtn.addEventListener('click', function () {
    shownCount = Math.min(shownCount + PAGE_SIZE, filtered.length);
    renderGrid();
  });

  var searchTimeout = null;
  searchEl.addEventListener('input', function () {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(applyFilters, 200);
  });

  var CATALOGOS = ['tienda-dtech.json', 'tienda-derocha.json'];

  Promise.all(
    CATALOGOS.map(function (file) {
      return fetch(file)
        .then(function (res) { return res.ok ? res.json() : []; })
        .catch(function (err) {
          console.error('Error cargando ' + file + ':', err);
          return [];
        });
    })
  ).then(function (listas) {
    allProducts = listas.reduce(function (acc, lista) { return acc.concat(lista); }, []);
    if (!allProducts.length) {
      countEl.textContent = 'No pudimos cargar el catálogo. Intenta de nuevo más tarde.';
      return;
    }

    var labelPorKey = {};
    allProducts.forEach(function (p) {
      p._catKey = normalizarCategoria(p.categoria);
      if (!labelPorKey[p._catKey]) labelPorKey[p._catKey] = tituloCategoria(p._catKey);
      p._catLabel = labelPorKey[p._catKey];
    });

    var categorias = Object.keys(labelPorKey)
      .map(function (key) { return { key: key, label: labelPorKey[key] }; })
      .sort(function (a, b) { return a.label.localeCompare(b.label, 'es'); });

    renderSelect(categorias);
    applyFilters();
  });
})();
