/** Keyboard, mouse-drag / pointer-lock, wheel and virtual (touch) input. */
export function createInput(canvas) {
  const down = new Set();
  const pressed = new Set();
  const virtualDown = new Set();
  const virtualPressed = new Set();
  const touchMove = { x: 0, y: 0, sprint: false };
  let lookDX = 0, lookDY = 0, wheelDelta = 0;
  let dragging = false;
  let lastX = 0, lastY = 0;
  let locked = false;
  let lockWanted = false;

  const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

  window.addEventListener('keydown', (e) => {
    if (PREVENT.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    // do not steal typing from inputs/textareas
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    down.add(e.code);
    pressed.add(e.code);
  });
  window.addEventListener('keyup', (e) => {
    down.delete(e.code);
  });
  window.addEventListener('blur', () => {
    down.clear();
    dragging = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragging = true;
    lastX = e.clientX; lastY = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  });
  canvas.addEventListener('pointermove', (e) => {
    if (locked) {
      lookDX += e.movementX || 0;
      lookDY += e.movementY || 0;
      return;
    }
    if (!dragging) return;
    lookDX += e.clientX - lastX;
    lookDY += e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
  });
  const endDrag = (e) => {
    dragging = false;
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheelDelta += e.deltaY;
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('dblclick', () => {
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    else if (canvas.requestPointerLock) {
      lockWanted = true;
      canvas.requestPointerLock();
    }
  });
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    lockWanted = false;
  });
  document.addEventListener('pointerlockerror', () => { lockWanted = false; });

  const A = (code) => down.has(code) || virtualDown.has(code);

  return {
    touchMove,
    get locked() { return locked; },
    get dragging() { return dragging; },
    isDown: A,
    wasPressed: (code) => pressed.has(code) || virtualPressed.has(code),
    wasPressedAny: (codes) => codes.some((c) => pressed.has(c) || virtualPressed.has(c)),
    consumeLook() {
      const r = { dx: lookDX, dy: lookDY };
      lookDX = 0; lookDY = 0;
      return r;
    },
    consumeWheel() {
      const w = wheelDelta; wheelDelta = 0; return w;
    },
    /** Movement vector in local input space: x right, z forward. */
    moveVector() {
      let mx = 0, mz = 0;
      if (A('KeyW') || A('ArrowUp')) mz += 1;
      if (A('KeyS') || A('ArrowDown')) mz -= 1;
      if (A('KeyD') || A('ArrowRight')) mx += 1;
      if (A('KeyA') || A('ArrowLeft')) mx -= 1;
      mx += touchMove.x; mz += touchMove.y;
      const l = Math.hypot(mx, mz);
      if (l > 1) { mx /= l; mz /= l; }
      return { mx, mz };
    },
    get sprint() { return A('ShiftLeft') || A('ShiftRight') || touchMove.sprint; },
    get jumpHeld() { return A('Space') || virtualDown.has('VirtualJump'); },
    get jumpPressed() { return pressed.has('Space') || virtualPressed.has('VirtualJump'); },
    get glidePressed() { return pressed.has('KeyF') || virtualPressed.has('VirtualGlide'); },
    virtualDown(code) { virtualDown.add(code); virtualPressed.add(code); },
    virtualUp(code) { virtualDown.delete(code); },
    virtualTap(code) { virtualPressed.add(code); },
    endFrame() {
      pressed.clear();
      virtualPressed.clear();
    },
  };
}
