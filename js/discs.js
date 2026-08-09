/* js/discs.js
   Adding discs to the user's collection — search the DiscIt API
   (discit-api.fly.dev, free/public, no API key) by brand+model, show
   the found disc's image and flight numbers for confirmation, or offer
   manual entry if nothing matches. Manually-entered discs use the same
   field shape as API results so both look identical in the collection
   list later. */

const DISCIT_API_BASE = 'https://discit-api.fly.dev/disc';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let discSearchResults = [];   // last search's results, so picking one from the list works
let discSelectionMode = false; // true while picking discs to remove (Remove button was pressed)
let selectedDiscIds = new Set();
let selectedFoundDisc = null; // the disc currently shown in the confirm-add modal
let pendingDiscColors = [];   // colors picked for the disc currently being added — stays compact (no gaps), up to 10
let pendingDiscColorsSnapshot = []; // colors before the color modal was opened, for Cancel
let selectedColorSlots = new Set(); // indices into pendingDiscColors currently selected (plus possibly one empty slot just past the end)
let discListSearchQuery = ''; // live text typed into the disc list's search bar

function openAddDiscSearchModal() {
  document.getElementById('add-disc-brand-input').value = '';
  document.getElementById('add-disc-name-input').value = '';
  document.getElementById('add-disc-search-status').textContent = '';
  document.getElementById('add-disc-search-modal').classList.add('active');
}

async function searchForDisc() {
  const brand = document.getElementById('add-disc-brand-input').value.trim();
  const name = document.getElementById('add-disc-name-input').value.trim();
  const statusEl = document.getElementById('add-disc-search-status');

  if (!name) {
    statusEl.textContent = 'Please enter a disc model/name.';
    return;
  }
  statusEl.textContent = 'Searching...';

  const params = new URLSearchParams();
  params.set('name', name);
  if (brand) params.set('brand', brand);

  let results = [];
  try {
    const resp = await fetch(DISCIT_API_BASE + '?' + params.toString());
    if (resp.ok) {
      results = await resp.json();
    }
  } catch (err) {
    console.error('Disc search failed:', err);
  }

  document.getElementById('add-disc-search-modal').classList.remove('active');

  if (!Array.isArray(results) || results.length === 0) {
    document.getElementById('add-disc-not-found-modal').classList.add('active');
    return;
  }

  if (results.length === 1) {
    showAddDiscConfirm(results[0]);
    return;
  }

  discSearchResults = results;
  renderDiscResultsList(results);
  document.getElementById('add-disc-results-modal').classList.add('active');
}

function renderDiscResultsList(results) {
  const listEl = document.getElementById('add-disc-results-list');
  listEl.innerHTML = '';
  results.forEach((disc, idx) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:0.75rem;padding:0.5rem;cursor:pointer;border-bottom:1px solid #ccc;';
    row.innerHTML =
      (disc.pic ? '<img src="' + disc.pic + '" alt="" class="no-paper-img-border" style="width:50px;height:50px;object-fit:contain;"/>' : '') +
      '<div><strong>' + (disc.name || 'Unknown') + '</strong><br/><span style="font-size:0.85rem;opacity:0.75;">' + (disc.brand || '') + (disc.category ? ' \u00b7 ' + disc.category : '') + '</span></div>';
    row.addEventListener('click', () => {
      document.getElementById('add-disc-results-modal').classList.remove('active');
      showAddDiscConfirm(disc);
    });
    listEl.appendChild(row);
  });
}

function showAddDiscConfirm(disc) {
  selectedFoundDisc = disc;
  pendingDiscColors = [];
  const img = document.getElementById('add-disc-confirm-img');
  if (disc.pic) {
    img.src = disc.pic;
    img.classList.remove('hide');
    img.style.cursor = 'pointer';
    img.onclick = () => openImageLightbox(disc.pic);
  } else {
    img.classList.add('hide');
    img.onclick = null;
  }
  const details = document.getElementById('add-disc-confirm-details');
  details.innerHTML =
    '<strong>' + (disc.name || 'Unknown') + '</strong><br/>' +
    (disc.brand || '') + (disc.category ? ' \u00b7 ' + disc.category : '') + '<br/>' +
    'Speed ' + disc.speed + ' \u00b7 Glide ' + disc.glide + ' \u00b7 Turn ' + disc.turn + ' \u00b7 Fade ' + disc.fade +
    (disc.stability ? '<br/>' + disc.stability : '');
  document.getElementById('add-disc-confirm-modal').classList.add('active');
}

function openImageLightbox(src) {
  document.getElementById('image-lightbox-img').src = src;
  document.getElementById('image-lightbox-modal').classList.add('active');
}

async function addFoundDiscToCollection() {
  if (!selectedFoundDisc) return;
  const d = selectedFoundDisc;
  const db = await openDiscTallyDB();
  await addDisc(db, {
    name: d.name || '',
    brand: d.brand || '',
    category: d.category || '',
    speed: d.speed,
    glide: d.glide,
    turn: d.turn,
    fade: d.fade,
    stability: d.stability || '',
    pic: d.pic || '',
    colors: pendingDiscColors.slice(),
    manual: false
  });
  selectedFoundDisc = null;
  pendingDiscColors = [];
  document.getElementById('add-disc-confirm-modal').classList.remove('active');
}

function openDiscColorModal() {
  pendingDiscColorsSnapshot = pendingDiscColors.slice();
  selectedColorSlots = new Set();
  document.getElementById('add-disc-color-status').textContent = '';
  // Default to a bright, fully-saturated red rather than black — value
  // defaulting to 0 (black) was the actual source of the confusion:
  // every slider had to be cranked UP just to see any color at all.
  // Starting bright and letting the user crank DOWN toward black is
  // the intuitive direction.
  document.getElementById('disc-color-hue').value = 0;
  document.getElementById('disc-color-sat').value = 100;
  document.getElementById('disc-color-val').value = 100;
  updateDiscColorPreview();
  renderDiscColorSwatches();
  document.getElementById('add-disc-color-modal').classList.add('active');
}

// Standard HSV->RGB conversion, h in [0,360), s/v in [0,100].
function hsvToHex(h, s, v) {
  s = s / 100; v = v / 100;
  const c = v * s;
  const x = c * (1 - Math.abs((h / 60) % 2 - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; b = 0; }
  else if (h < 120) { r = x; g = c; b = 0; }
  else if (h < 180) { r = 0; g = c; b = x; }
  else if (h < 240) { r = 0; g = x; b = c; }
  else if (h < 300) { r = x; g = 0; b = c; }
  else { r = c; g = 0; b = x; }
  const toHex = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
  return '#' + toHex(r) + toHex(g) + toHex(b);
}

function getCurrentDiscColorHex() {
  const h = Number(document.getElementById('disc-color-hue').value);
  const s = Number(document.getElementById('disc-color-sat').value);
  const v = Number(document.getElementById('disc-color-val').value);
  return hsvToHex(h, s, v);
}

function updateDiscColorPreview() {
  document.getElementById('disc-color-preview').style.background = getCurrentDiscColorHex();
  updateDiscColorSatTrack();
}

// The Saturation track's gradient depends on the current Hue and
// Value — left end (0% saturation) is a gray at that same value,
// right end (100% saturation) is the fully saturated current hue.
// Needs recomputing whenever Hue or Value change, not just Saturation
// itself.
function updateDiscColorSatTrack() {
  const h = Number(document.getElementById('disc-color-hue').value);
  const v = Number(document.getElementById('disc-color-val').value);
  const low = hsvToHex(h, 0, v);
  const high = hsvToHex(h, 100, v);
  document.getElementById('disc-color-sat').style.background = 'linear-gradient(to right, ' + low + ', ' + high + ')';
}

// Renders all 10 spots as squares — filled ones show that color, the
// first empty one (if any) shows a dashed placeholder, and the rest
// beyond that stay blank/disabled since they can't be reached out of
// order. Tapping a spot toggles its selection; Add/Remove act on
// whatever's currently selected.
function renderDiscColorSwatches() {
  const wrap = document.getElementById('add-disc-color-swatches');
  wrap.innerHTML = '';
  for (let i = 0; i < 10; i++) {
    const hasColor = i < pendingDiscColors.length;
    const isNextEmpty = i === pendingDiscColors.length;
    const swatch = document.createElement('div');
    const selected = selectedColorSlots.has(i);
    let classes = ['disc-swatch'];
    let bg = '';
    if (hasColor) {
      bg = pendingDiscColors[i];
      classes.push('disc-swatch-bordered');
    } else if (isNextEmpty) {
      classes.push('disc-swatch-dashed');
    } else {
      classes.push('disc-swatch-disabled');
    }
    if (selected && (hasColor || isNextEmpty)) classes.push('disc-swatch-selected');
    swatch.className = classes.join(' ');
    if (bg) swatch.style.background = bg;
    if (hasColor || isNextEmpty) {
      swatch.addEventListener('click', () => {
        if (selectedColorSlots.has(i)) selectedColorSlots.delete(i);
        else selectedColorSlots.add(i);
        renderDiscColorSwatches();
      });
    }
    wrap.appendChild(swatch);
  }
}

function addDiscColor() {
  const statusEl = document.getElementById('add-disc-color-status');
  const hex = getCurrentDiscColorHex();

  // Nothing selected: just fill the next open spot (the common case —
  // no need to force a selection every single time).
  if (selectedColorSlots.size === 0) {
    if (pendingDiscColors.length >= 10) {
      statusEl.textContent = 'All 10 spots are full — select one to replace it.';
      return;
    }
    pendingDiscColors.push(hex);
    statusEl.textContent = '';
    renderDiscColorSwatches();
    return;
  }

  // Selected spots: fill/replace each one. Only the immediate next
  // empty spot can actually extend the list — anything selected
  // beyond that is unreachable and gets skipped.
  Array.from(selectedColorSlots).sort((a, b) => a - b).forEach(i => {
    if (i < pendingDiscColors.length) pendingDiscColors[i] = hex;
    else if (i === pendingDiscColors.length) pendingDiscColors.push(hex);
  });
  selectedColorSlots = new Set();
  statusEl.textContent = '';
  renderDiscColorSwatches();
}

function handleRemoveDiscColor() {
  const statusEl = document.getElementById('add-disc-color-status');
  const toRemove = Array.from(selectedColorSlots).filter(i => i < pendingDiscColors.length);
  if (toRemove.length === 0) {
    statusEl.textContent = 'Select a color to remove first.';
    return;
  }
  const label = toRemove.length === 1 ? 'this color' : (toRemove.length + ' colors');
  showConfirmModal('Remove ' + label + '?', () => {
    toRemove.sort((a, b) => b - a).forEach(i => pendingDiscColors.splice(i, 1));
    selectedColorSlots = new Set();
    statusEl.textContent = '';
    renderDiscColorSwatches();
  });
}

function openManualDiscForm() {
  document.getElementById('add-disc-not-found-modal').classList.remove('active');
  document.getElementById('manual-disc-name').value = document.getElementById('add-disc-name-input').value;
  document.getElementById('manual-disc-brand').value = document.getElementById('add-disc-brand-input').value;
  document.getElementById('manual-disc-category').value = '';
  document.getElementById('manual-disc-speed').value = '';
  document.getElementById('manual-disc-glide').value = '';
  document.getElementById('manual-disc-turn').value = '';
  document.getElementById('manual-disc-fade').value = '';
  document.getElementById('add-disc-manual-modal').classList.add('active');
}

async function saveManualDisc() {
  const name = document.getElementById('manual-disc-name').value.trim();
  if (!name) { showGenericModal('Please enter a disc name.'); return; }

  const db = await openDiscTallyDB();
  await addDisc(db, {
    name,
    brand: document.getElementById('manual-disc-brand').value.trim(),
    category: document.getElementById('manual-disc-category').value.trim(),
    speed: Number(document.getElementById('manual-disc-speed').value) || null,
    glide: Number(document.getElementById('manual-disc-glide').value) || null,
    turn: Number(document.getElementById('manual-disc-turn').value) || null,
    fade: Number(document.getElementById('manual-disc-fade').value) || null,
    stability: '',
    pic: '',
    manual: true
  });
  document.getElementById('add-disc-manual-modal').classList.remove('active');
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('add-disc-search-btn')?.addEventListener('click', searchForDisc);
  document.getElementById('add-disc-search-cancel-btn')?.addEventListener('click', () => {
    document.getElementById('add-disc-search-modal').classList.remove('active');
  });
  document.getElementById('add-disc-results-back-btn')?.addEventListener('click', () => {
    document.getElementById('add-disc-results-modal').classList.remove('active');
    openAddDiscSearchModal();
  });
  document.getElementById('add-disc-confirm-add-btn')?.addEventListener('click', addFoundDiscToCollection);
  document.getElementById('add-disc-confirm-cancel-btn')?.addEventListener('click', () => {
    selectedFoundDisc = null;
    pendingDiscColors = [];
    document.getElementById('add-disc-confirm-modal').classList.remove('active');
  });
  document.getElementById('add-disc-confirm-color-btn')?.addEventListener('click', openDiscColorModal);
  document.getElementById('add-disc-color-add-btn')?.addEventListener('click', addDiscColor);
  document.getElementById('add-disc-color-remove-btn')?.addEventListener('click', handleRemoveDiscColor);
  ['disc-color-hue', 'disc-color-sat', 'disc-color-val'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', updateDiscColorPreview);
  });
  document.getElementById('add-disc-color-save-btn')?.addEventListener('click', () => {
    document.getElementById('add-disc-color-modal').classList.remove('active');
  });
  document.getElementById('add-disc-color-cancel-btn')?.addEventListener('click', () => {
    pendingDiscColors = pendingDiscColorsSnapshot.slice();
    document.getElementById('add-disc-color-modal').classList.remove('active');
  });
  document.getElementById('add-disc-manual-yes-btn')?.addEventListener('click', openManualDiscForm);
  document.getElementById('add-disc-manual-no-btn')?.addEventListener('click', () => {
    document.getElementById('add-disc-not-found-modal').classList.remove('active');
  });
  document.getElementById('manual-disc-save-btn')?.addEventListener('click', saveManualDisc);
  document.getElementById('manual-disc-cancel-btn')?.addEventListener('click', () => {
    document.getElementById('add-disc-manual-modal').classList.remove('active');
  });
  document.getElementById('image-lightbox-close-btn')?.addEventListener('click', () => {
    document.getElementById('image-lightbox-modal').classList.remove('active');
  });
  document.getElementById('discs-list-cancel-btn')?.addEventListener('click', () => {
    document.getElementById('discs-list-modal').classList.remove('active');
  });
  document.getElementById('discs-list-remove-btn')?.addEventListener('click', handleDiscRemoveOrDeleteClick);

  // Magnifying-glass search toggle: click reveals+focuses the input;
  // click again collapses it and clears the search back to the full list.
  document.getElementById('discs-list-search-toggle-btn')?.addEventListener('click', () => {
    const input = document.getElementById('discs-list-search-input');
    const content = document.querySelector('#discs-list-modal .custom-modal-content');
    const nowHidden = input.classList.toggle('hide');
    if (nowHidden) {
      input.value = '';
      discListSearchQuery = '';
      loadDiscsList();
      content?.classList.remove('search-active');
    } else {
      input.focus();
      content?.classList.add('search-active');
    }
  });
  document.getElementById('discs-list-search-input')?.addEventListener('input', (e) => {
    discListSearchQuery = e.target.value;
    loadDiscsList();
  });
});

async function openDiscsListModal() {
  discSelectionMode = false;
  selectedDiscIds.clear();
  discListSearchQuery = '';
  const searchInput = document.getElementById('discs-list-search-input');
  if (searchInput) { searchInput.value = ''; searchInput.classList.add('hide'); }
  document.querySelector('#discs-list-modal .custom-modal-content')?.classList.remove('search-active');
  const removeBtn = document.getElementById('discs-list-remove-btn');
  if (removeBtn) removeBtn.textContent = 'Remove';
  await loadDiscsList();
  document.getElementById('discs-list-modal').classList.add('active');
}

async function loadDiscsList() {
  const db = await openDiscTallyDB();
  const discs = await getAllDiscs(db);
  const listEl = document.getElementById('discs-list-items');
  if (!listEl) return;

  listEl.innerHTML = '';

  const query = discListSearchQuery.trim();
  let displayDiscs = discs;
  if (query) {
    displayDiscs = discs
      .map(d => ({ d, score: searchRelevanceScore([d.name, d.brand, d.category], query) }))
      .filter(x => x.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map(x => x.d);
    if (displayDiscs.length === 0) {
      listEl.innerHTML = '<p style="padding:0.5rem;grid-column:1/-1;">No discs match your search.</p>';
      return;
    }
  }

  displayDiscs.forEach((d) => {
    const tile = document.createElement('div');
    tile.className = 'course-grid-tile';

    const content = document.createElement('div');
    content.className = 'course-grid-tile-content';
    tile.appendChild(content);

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'course-grid-tile-select-checkbox' + (discSelectionMode ? '' : ' hide');
    checkbox.checked = selectedDiscIds.has(d.id);
    tile.appendChild(checkbox);

    if (d.pic) {
      const img = document.createElement('img');
      img.className = 'course-grid-tile-logo no-paper-img-border';
      img.src = d.pic;
      img.alt = '';
      img.style.cursor = 'pointer';
      img.addEventListener('click', (e) => {
        e.stopPropagation(); // don't also trigger the tile's delete-confirm click
        openImageLightbox(d.pic);
      });
      content.appendChild(img);
    } else {
      const placeholder = document.createElement('div');
      placeholder.className = 'course-grid-tile-logo-placeholder';
      placeholder.textContent = (d.name || '?').charAt(0).toUpperCase();
      content.appendChild(placeholder);
    }

    const infoRow = document.createElement('div');
    infoRow.className = 'course-grid-tile-info';

    const nameEl = document.createElement('span');
    nameEl.className = 'course-grid-tile-name';
    const brandText = d.brand || '';
    const modelText = d.name || 'Unnamed Disc';
    nameEl.innerHTML = brandText
      ? escapeHtml(brandText) + ' - <em>' + escapeHtml(modelText) + '</em>'
      : '<em>' + escapeHtml(modelText) + '</em>';
    infoRow.appendChild(nameEl);

    const brandEl = document.createElement('span');
    brandEl.className = 'course-grid-tile-location';
    brandEl.textContent = d.category || '';
    infoRow.appendChild(brandEl);

    const hasFlightNums = [d.speed, d.glide, d.turn, d.fade].some(v => v != null && v !== '');
    if (hasFlightNums) {
      const speedGlideEl = document.createElement('span');
      speedGlideEl.className = 'course-grid-tile-meta';
      speedGlideEl.textContent = 'Speed ' + d.speed + ' \u00b7 Glide ' + d.glide;
      infoRow.appendChild(speedGlideEl);

      const turnFadeEl = document.createElement('span');
      turnFadeEl.className = 'course-grid-tile-meta';
      turnFadeEl.textContent = 'Turn ' + d.turn + ' \u00b7 Fade ' + d.fade;
      infoRow.appendChild(turnFadeEl);
    } else {
      const noneEl = document.createElement('span');
      noneEl.className = 'course-grid-tile-meta';
      noneEl.textContent = 'No flight numbers on file';
      infoRow.appendChild(noneEl);
    }

    if (d.stability) {
      const stabilityEl = document.createElement('span');
      stabilityEl.className = 'course-grid-tile-location';
      stabilityEl.textContent = d.stability;
      infoRow.appendChild(stabilityEl);
    }

    content.appendChild(infoRow);

    if (Array.isArray(d.colors) && d.colors.length > 0) {
      const colorBar = document.createElement('div');
      colorBar.style.cssText = 'display:flex;width:100%;flex:0 0 auto;height:6px;margin-top:0.3rem;border-radius:3px;overflow:hidden;';
      d.colors.forEach((c) => {
        const seg = document.createElement('div');
        seg.style.cssText = 'flex:1;background:' + c + ';';
        colorBar.appendChild(seg);
      });
      infoRow.appendChild(colorBar);
    }

    tile.addEventListener('click', () => {
      if (discSelectionMode) {
        if (selectedDiscIds.has(d.id)) selectedDiscIds.delete(d.id);
        else selectedDiscIds.add(d.id);
        const cb = tile.querySelector('.course-grid-tile-select-checkbox');
        if (cb) cb.checked = selectedDiscIds.has(d.id);
        return;
      }
      // Browsing only — deletion now goes through Remove/Delete.
    });

    listEl.appendChild(tile);
  });

  // Always show a full list of 10 slots — fill any remaining empty
  // slots with "Disc coming soon" placeholders, same as the Courses
  // list. If there are more than 10 discs, no placeholders are added
  // and the list just grows past 10 as needed. Skipped while a search
  // is active, since padding a filtered/reordered list to 10 doesn't
  // make sense.
  if (!query) {
    const minSlots = 10;
    for (let i = discs.length; i < minSlots; i++) {
      const empty = document.createElement('div');
      empty.className = 'course-grid-tile-empty';
      empty.textContent = 'Disc coming soon';
      listEl.appendChild(empty);
    }
  }
}

function handleDiscRemoveOrDeleteClick() {
  const btn = document.getElementById('discs-list-remove-btn');
  if (!discSelectionMode) {
    discSelectionMode = true;
    btn.textContent = 'Delete';
    showGenericModal('Tap the discs you want to remove, then press Delete.');
    loadDiscsList();
    return;
  }
  if (selectedDiscIds.size === 0) {
    showGenericModal('No discs selected. Tap a disc first, or press Close to cancel.');
    return;
  }
  confirmAndDeleteSelectedDiscs();
}

function resetDiscSelectionMode() {
  discSelectionMode = false;
  selectedDiscIds.clear();
  const btn = document.getElementById('discs-list-remove-btn');
  if (btn) btn.textContent = 'Remove';
}

async function confirmAndDeleteSelectedDiscs() {
  const db = await openDiscTallyDB();
  const allDiscs = await getAllDiscs(db);
  const selected = allDiscs.filter(d => selectedDiscIds.has(d.id));

  let message = 'You are about to permanently remove:\n';
  selected.forEach(d => {
    message += '\u2022 ' + (d.name || 'Unnamed disc') + '\n';
  });
  message += '\nThis cannot be undone.\n\nContinue?';

  showConfirmModal(
    message,
    async () => {
      for (const d of selected) {
        await deleteDisc(db, d.id);
      }
      resetDiscSelectionMode();
      await loadDiscsList();
    },
    () => {
      resetDiscSelectionMode();
      loadDiscsList();
    }
  );
}
