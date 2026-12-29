(function () {
  var WHATSAPP_NUMBER = '573222624012';
  var PAGE_SIZE = 24;

  var allProducts = [];
  var filtered = [];
  var shownCount = 0;
  var activeCategoria = 'Todas';
  var searchTerm = '';

  var gridEl = document.getElementById('tiendaGrid');
  var chipsEl = document.getElementById('tiendaCategorias');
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
          '<span class="tienda-card-cat">' + escapeHtml(p.categoria) + '</span>' +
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
      var matchCat = activeCategoria === 'Todas' || p.categoria === activeCategoria;
      var matchSearch = !searchTerm || p.nombre.toLowerCase().indexOf(searchTerm) !== -1;
      return matchCat && matchSearch;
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

  function renderChips(categorias) {
    var todas = ['Todas'].concat(categorias);
    chipsEl.innerHTML = todas.map(function (c) {
      var active = c === activeCategoria ? ' tienda-chip-active' : '';
      return '<button type="button" class="tienda-chip' + active + '" data-cat="' + escapeHtml(c) + '">' + escapeHtml(c) + '</button>';
    }).join('');

    chipsEl.querySelectorAll('.tienda-chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeCategoria = btn.getAttribute('data-cat');
        chipsEl.querySelectorAll('.tienda-chip').forEach(function (b) { b.classList.remove('tienda-chip-active'); });
        btn.classList.add('tienda-chip-active');
        applyFilters();
      });
    });
  }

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
    var categorias = Array.from(new Set(allProducts.map(function (p) { return p.categoria; }))).sort();
    renderChips(categorias);
    applyFilters();
  });
})();
