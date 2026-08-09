/* js/throw-tracking.js
   Shared infrastructure for marking where a disc lands on a throw —
   used by both regular rounds (round.js) and As You Play
   (course-wizard.js). Covers: zone classification (Parked/C1/C2)
   from a distance, the Fairway/OB/Water/Brush lie popup, a small
   colored marker icon for a marked throw, and the Advanced-vs-Standard
   round mode choice. The actual "Mark Throw" button/flow lives in each
   caller, since round.js and As You Play have different UI contexts
   (small map you have to open vs. an already-full-screen map).

   Data isn't written to the DB the moment a throw is marked — it's
   buffered in memory (currentRoundThrows in round.js, aypThrows in
   course-wizard.js) and only persisted in bulk when the round/course
   is actually finished, since a round can still be canceled mid-play.
*/

function classifyThrowZone(distanceFt) {
  if (distanceFt == null || !Number.isFinite(distanceFt)) return null;
  const meters = distanceFt / 3.28084;
  if (meters <= 3) return 'parked';
  if (meters <= 10) return 'c1';
  if (meters <= 20) return 'c2';
  return null;
}

const THROW_LIE_COLORS = {
  fairway: '#038C7F',
  ob: '#c00',
  water: '#0080FF',
  brush: '#8B5A2B'
};

function makeThrowMarkIcon(lie) {
  const color = THROW_LIE_COLORS[lie] || '#888';
  const size = 16;
  return L.divIcon({
    html: '<div style="width:100%;height:100%;border-radius:50%;background:' + color +
      ';border:2px solid #fff;box-shadow:0 0 3px rgba(0,0,0,0.6);"></div>',
    className: 'placement-div-icon',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2]
  });
}

/* ---------- Fairway/OB/Water/Brush popup ---------- */

let pendingThrowLieCallback = null;

function showThrowLiePopup(onSelect) {
  pendingThrowLieCallback = onSelect;
  document.getElementById('throw-lie-modal').classList.add('active');
}

function handleThrowLieChoice(lie) {
  document.getElementById('throw-lie-modal').classList.remove('active');
  const cb = pendingThrowLieCallback;
  pendingThrowLieCallback = null;
  if (cb) cb(lie);
}

/* ---------- Advanced (mark every shot) vs Standard (score only) ---------- */

let pendingRoundModeCallback = null;

function showRoundModeChoice(onSelect) {
  pendingRoundModeCallback = onSelect;
  document.getElementById('round-mode-choice-modal').classList.add('active');
}

function handleRoundModeChoice(advanced) {
  document.getElementById('round-mode-choice-modal').classList.remove('active');
  const cb = pendingRoundModeCallback;
  pendingRoundModeCallback = null;
  if (cb) cb(advanced);
}

document.addEventListener('DOMContentLoaded', function () {
  document.querySelectorAll('#throw-lie-modal [data-lie]').forEach(btn => {
    btn.addEventListener('click', () => handleThrowLieChoice(btn.dataset.lie));
  });
  document.getElementById('round-mode-advanced-btn')?.addEventListener('click', () => handleRoundModeChoice(true));
  document.getElementById('round-mode-standard-btn')?.addEventListener('click', () => handleRoundModeChoice(false));
});
