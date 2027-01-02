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
  var supleBtn = document.getElementById('tiendaSupleBtn');

  var SUPLE_PREFIX = 'suplementos';
  var SUPLE_KEY = 'suplementos-todo';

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
        '<div class="tienda-card-img" data-abrir-detalle="' + escapeHtml(p.id) + '" role="button" tabindex="0" aria-label="Ver detalle de ' + escapeHtml(p.nombre) + '">' +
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

  // ───────────────────────── Modal de detalle de producto ─────────────────────────

  var productsById = {};
  var modalEl, modalMainImg, modalThumbs, modalCat, modalProv, modalNombre, modalPrecio, modalDesc, modalCta;

  function crearModal() {
    document.body.insertAdjacentHTML('beforeend',
      '<div id="tiendaModal" class="tienda-modal" hidden>' +
        '<div class="tienda-modal-backdrop" data-cerrar-modal></div>' +
        '<div class="tienda-modal-content" role="dialog" aria-modal="true">' +
          '<button type="button" class="tienda-modal-close" id="tiendaModalCerrar" data-cerrar-modal aria-label="Cerrar">&times;</button>' +
          '<div class="tienda-modal-scroll">' +
            '<div class="tienda-modal-gallery">' +
              '<div class="tienda-modal-main">' +
                '<span class="tienda-card-prov" id="tiendaModalProv"></span>' +
                '<img id="tiendaModalMainImg" src="" alt="">' +
              '</div>' +
              '<div class="tienda-modal-thumbs" id="tiendaModalThumbs"></div>' +
            '</div>' +
            '<div class="tienda-modal-info">' +
              '<span class="tienda-card-cat" id="tiendaModalCat"></span>' +
              '<h2 id="tiendaModalNombre"></h2>' +
              '<div class="tienda-modal-precio" id="tiendaModalPrecio"></div>' +
              '<div class="tienda-modal-desc" id="tiendaModalDesc"></div>' +
              '<a href="#" target="_blank" rel="noopener noreferrer" class="tienda-card-cta" id="tiendaModalCta">Pedir por WhatsApp</a>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
    modalEl = document.getElementById('tiendaModal');
    modalMainImg = document.getElementById('tiendaModalMainImg');
    modalThumbs = document.getElementById('tiendaModalThumbs');
    modalCat = document.getElementById('tiendaModalCat');
    modalProv = document.getElementById('tiendaModalProv');
    modalNombre = document.getElementById('tiendaModalNombre');
    modalPrecio = document.getElementById('tiendaModalPrecio');
    modalDesc = document.getElementById('tiendaModalDesc');
    modalCta = document.getElementById('tiendaModalCta');

    modalEl.addEventListener('click', function (e) {
      if (e.target.closest('[data-cerrar-modal]')) cerrarModal();
    });
    document.getElementById('tiendaModalCerrar').addEventListener('click', cerrarModal);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !modalEl.hidden) cerrarModal();
    });
  }

  function cerrarModal() {
    modalEl.hidden = true;
    document.body.style.overflow = '';
  }

  function seleccionarImagen(src, thumbButtons) {
    modalMainImg.src = src;
    thumbButtons.forEach(function (btn) {
      btn.classList.toggle('active', btn.dataset.src === src);
    });
  }

  function abrirDetalle(id) {
    var p = productsById[id];
    if (!p) return;
    if (!modalEl) crearModal();

    var imagenes = (p.imagenes && p.imagenes.length) ? p.imagenes : [''];
    modalProv.textContent = p.proveedor;
    modalProv.title = 'Proveedor: ' + p.proveedor;
    modalCat.textContent = p._catLabel;
    modalNombre.textContent = p.nombre;
    modalPrecio.textContent = formatCOP(p.precio);
    modalCta.href = whatsappLink(p);

    if (p.descripcionLarga) {
      modalDesc.innerHTML = p.descripcionLarga;
    } else if (p.descripcionCorta) {
      modalDesc.textContent = p.descripcionCorta;
    } else {
      modalDesc.textContent = 'Escríbenos por WhatsApp si quieres más detalles de este producto.';
    }

    modalMainImg.src = imagenes[0];
    modalMainImg.alt = p.nombre;

    if (imagenes.length > 1) {
      modalThumbs.innerHTML = imagenes.map(function (src) {
        return '<button type="button" class="tienda-modal-thumb' + (src === imagenes[0] ? ' active' : '') +
          '" data-src="' + escapeHtml(src) + '"><img src="' + escapeHtml(src) + '" alt="" loading="lazy"></button>';
      }).join('');
      var thumbButtons = Array.prototype.slice.call(modalThumbs.querySelectorAll('.tienda-modal-thumb'));
      thumbButtons.forEach(function (btn) {
        btn.addEventListener('click', function () { seleccionarImagen(btn.dataset.src, thumbButtons); });
      });
      modalThumbs.style.display = '';
    } else {
      modalThumbs.innerHTML = '';
      modalThumbs.style.display = 'none';
    }

    modalEl.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  gridEl.addEventListener('click', function (e) {
    var trigger = e.target.closest('[data-abrir-detalle]');
    if (trigger) abrirDetalle(trigger.getAttribute('data-abrir-detalle'));
  });
  gridEl.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var trigger = e.target.closest('[data-abrir-detalle]');
    if (trigger) {
      e.preventDefault();
      abrirDetalle(trigger.getAttribute('data-abrir-detalle'));
    }
  });

  function applyFilters() {
    searchTerm = (searchEl.value || '').trim().toLowerCase();
    filtered = allProducts.filter(function (p) {
      var matchCat = activeCatKey === 'todas' ||
        (activeCatKey === SUPLE_KEY ? p._catKey.indexOf(SUPLE_PREFIX) === 0 : p._catKey === activeCatKey);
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
    var opciones = [{ key: 'todas', label: 'Todas las categorías' }];
    var haySuplementos = categoriasOrdenadas.some(function (c) { return c.key.indexOf(SUPLE_PREFIX) === 0; });
    if (haySuplementos) opciones.push({ key: SUPLE_KEY, label: '💪 Suplementos (todos)' });
    opciones = opciones.concat(categoriasOrdenadas);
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

  if (supleBtn) {
    supleBtn.addEventListener('click', function () {
      activeCatKey = SUPLE_KEY;
      if (selectEl.querySelector('option[value="' + SUPLE_KEY + '"]')) selectEl.value = SUPLE_KEY;
      ofertasEl.checked = false;
      soloOfertas = false;
      searchEl.value = '';
      applyFilters();
      gridEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  var CATALOGOS = ['tienda-dtech.json', 'tienda-derocha.json', 'tienda-suplementos.json'];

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
      productsById[p.id] = p;
    });

    var categorias = Object.keys(labelPorKey)
      .map(function (key) { return { key: key, label: labelPorKey[key] }; })
      .sort(function (a, b) { return a.label.localeCompare(b.label, 'es'); });

    renderSelect(categorias);
    applyFilters();
  });
})();
