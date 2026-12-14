// Sakuga VFX custom elements for mcyag-ai (Warm Pop-Ink)
// Requires window.SakugaFX loaded via classic script (bundled by scripts/build-sakuga.mjs).
(() => {
  'use strict';

  const fx = typeof window !== 'undefined' ? window.SakugaFX : null;
  if (!fx) return;

  const {
    Spring,
    at,
    esc,
    squashy,
    burst,
    lines,
    ticks,
    puff,
    kira,
    sfx,
    hollow,
    later,
    Base,
    define,
  } = fx;

  const FONT_STACK =
    'var(--font-plus-jakarta-sans, "Plus Jakarta Sans"), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const toBool = (val) =>
    val === '' ||
    val === 'true' ||
    (val !== false && val !== 'false' && val !== null && val !== undefined && Boolean(val));

  const stepSquashy = (press, el, dt) => {
    if (!press || !el) return;
    if (fx.calm) {
      press.s.x = press.s.to = 1;
      press.s.v = 0;
      press.pop.x = press.pop.to = 1;
      press.pop.v = 0;
      press.tilt.x = press.tilt.to = 0;
      press.tilt.v = 0;
      if (el.style.transform) el.style.transform = '';
      return;
    }
    press.step(dt);
  };

  // 1. <sakuga-send>: squashy + small burst behind + up-right lines + sfx('shu')
  class SakugaSend extends Base {
    static delegates = true;
    static observedAttributes = ['label', 'disabled', 'aria-label', 'compact'];
    static css = `
      :host {
        display: inline-block;
        font-family: ${FONT_STACK};
      }
      button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 7px;
        min-height: 40px;
        padding: 0 16px;
        border: var(--sk-bw, 2.2px) solid var(--sk-btn-line, var(--sk-ink));
        border-radius: var(--sk-r, 14px);
        background: var(--sk-pri, #645be8);
        color: var(--sk-on-pri, #ffffff);
        box-shadow: var(--sk-btn-sh, var(--sk-sh, 3px 4px 0 var(--sk-soft)));
        font-size: 14px;
        font-weight: 600;
        line-height: 1;
        letter-spacing: -0.01em;
        cursor: pointer;
        user-select: none;
        transform-origin: center bottom;
      }
      :host([compact]) button {
        width: 40px;
        min-width: 40px;
        padding: 0;
      }
      :host([compact]) .lbl {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      button:hover:not(:disabled) {
        background: #5349cf;
      }
      button:active:not(:disabled) {
        box-shadow: 1px 1px 0 var(--sk-soft, #c7c3ff);
      }
      button:disabled {
        background: var(--sk-track, #d9d6ec);
        color: var(--sk-dim, #58547d);
        border-color: var(--sk-dim, #58547d);
        box-shadow: none;
        cursor: not-allowed;
      }
      button:focus-visible {
        outline: 2.5px solid var(--sk-acc, #ff5fa8);
        outline-offset: 2px;
      }
      svg {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
        fill: none;
        stroke: currentColor;
        stroke-width: 2.25;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .lbl {
        display: inline-flex;
        align-items: center;
      }
    `;

    render() {
      const label = this.getAttribute('label') || 'Kirim';
      const aria = this.getAttribute('aria-label') || label;
      return `<button type="button" aria-label="${esc(aria)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg><span class="lbl"><slot><span class="lbl-text">${esc(label)}</span></slot></span></button>`;
    }

    setup() {
      this.b = this.$('button');
      this.lblText = this.$('.lbl-text');
      this.press = squashy(this.b, { low: 0.78, wide: 0.45 });
      this.back = this.backLayer();
      this._sync();

      this.b.addEventListener('click', () => {
        if (this.b.disabled) return;
        this.trigger();
      });
    }

    _sync() {
      if (!this.b) return;
      const label = this.getAttribute('label') || 'Kirim';
      const aria = this.getAttribute('aria-label') || label;
      if (this.lblText) this.lblText.textContent = label;
      this.b.setAttribute('aria-label', aria);
      this.b.disabled = toBool(this.getAttribute('disabled'));
    }

    attributeChangedCallback() {
      this._sync();
    }

    get disabled() {
      return toBool(this.getAttribute('disabled'));
    }

    set disabled(val) {
      if (toBool(val)) this.setAttribute('disabled', '');
      else this.removeAttribute('disabled');
      this._sync();
    }

    get label() {
      return this.getAttribute('label') || 'Kirim';
    }

    set label(val) {
      if (val == null) this.removeAttribute('label');
      else this.setAttribute('label', String(val));
      this._sync();
    }

    trigger() {
      if (!this.b || this.b.disabled) return;
      if (!fx.calm && this.press) {
        this.press.s.x = Math.min(this.press.s.x, 0.8);
        this.press.pop.x = 1.07;
      }
      const c = at(this.b);
      if (c.w === 0 && c.h === 0) return;
      burst(c.x, c.y, {
        r: Math.max(24, Math.min(34, c.w * 0.42)),
        spikes: 11,
        life: 0.3,
        layer: this.back,
      });
      lines(c.x + c.w * 0.56, c.y - c.h * 0.46, {
        n: 6,
        dir: -Math.PI / 4,
        len: 36,
        spread: 14,
        life: 0.28,
      });
      sfx('shu', c.x + 12, c.y - c.h * 0.5 - 38, {
        size: 70,
        rot: -0.14,
        life: 0.72,
        ...hollow(),
      });
    }

    frame(dt) {
      stepSquashy(this.press, this.b, dt);
    }
  }

  // 2. <sakuga-like>: squashy + ticks + sfx('pon') on like; small puff without SFX on unlike
  class SakugaLike extends Base {
    static delegates = true;
    static observedAttributes = ['active', 'pressed', 'disabled', 'aria-label'];
    static css = `
      :host {
        display: inline-block;
        font-family: ${FONT_STACK};
      }
      button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        padding: 0;
        border: 1.5px solid transparent;
        border-radius: 9px;
        background: transparent;
        color: var(--sk-dim, #58547d);
        cursor: pointer;
        user-select: none;
      }
      button:hover:not(:disabled) {
        background: var(--bg-bubble-user, #eeecff);
        color: var(--sk-ink, #1d1a4a);
      }
      button[aria-pressed="true"] {
        background: #fff0f6;
        border-color: var(--sk-acc, #ff5fa8);
        color: var(--sk-ink, #1d1a4a);
      }
      button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      button:focus-visible {
        outline: 2.5px solid var(--sk-acc, #ff5fa8);
        outline-offset: 2px;
      }
      svg.heart {
        width: 17px;
        height: 17px;
        fill: transparent;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linejoin: round;
        stroke-linecap: round;
        transform: scale(var(--heart-s, 1));
      }
      button[aria-pressed="true"] svg.heart {
        fill: var(--sk-acc, #ff5fa8);
        stroke: var(--sk-ink, #1d1a4a);
      }
    `;

    render() {
      const aria = this.getAttribute('aria-label') || 'Sukai jawaban';
      return `<button type="button" aria-pressed="false" aria-label="${esc(aria)}"><svg class="heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.2s-7.2-4.5-7.2-10.1a4.2 4.2 0 0 1 7.2-2.9A4.2 4.2 0 0 1 19.2 10.1c0 5.6-7.2 10.1-7.2 10.1z"/></svg></button>`;
    }

    setup() {
      this._active = toBool(this.getAttribute('active')) || toBool(this.getAttribute('pressed'));
      this.b = this.$('button');
      this.press = squashy(this.b, { low: 0.74, wide: 0.38 });
      this.heart = new Spring(1, 520, 12);
      this._sync();

      this.b.addEventListener('click', () => {
        if (this.b.disabled) return;
        const next = !this._active;
        this._setActive(next, true);
        this.trigger(next);
        this.emit('sakuga-change', { active: next });
        this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      });
    }

    _setActive(next, reflectAttr) {
      this._active = Boolean(next);
      if (reflectAttr) {
        if (this._active) this.setAttribute('active', '');
        else this.removeAttribute('active');
      }
      this._sync();
    }

    _sync() {
      if (!this.b) return;
      this.b.setAttribute('aria-pressed', String(this._active));
      const customAria = this.getAttribute('aria-label');
      this.b.setAttribute(
        'aria-label',
        customAria || (this._active ? 'Batal sukai jawaban' : 'Sukai jawaban')
      );
      this.b.disabled = toBool(this.getAttribute('disabled'));
    }

    attributeChangedCallback(name, _oldVal, newVal) {
      if (name === 'active' || name === 'pressed') {
        this._active = toBool(newVal);
      }
      this._sync();
    }

    get active() {
      return Boolean(this._active);
    }

    set active(val) {
      this._setActive(toBool(val), true);
    }

    get pressed() {
      return this.active;
    }

    set pressed(val) {
      this.active = val;
    }

    get disabled() {
      return toBool(this.getAttribute('disabled'));
    }

    set disabled(val) {
      if (toBool(val)) this.setAttribute('disabled', '');
      else this.removeAttribute('disabled');
      this._sync();
    }

    trigger(liked = this._active) {
      if (!this.b) return;
      const c = at(this.b);
      if (c.w === 0 && c.h === 0) return;
      if (!fx.calm && this.press) {
        this.press.s.x = Math.min(this.press.s.x, 0.8);
      }
      if (!liked) {
        puff(c.x, c.y - c.h * 0.45, { size: 7, n: 3, vx: 6, vy: -12, life: 0.38 });
        return;
      }
      if (!fx.calm && this.heart) {
        this.heart.x = 0.38;
        this.heart.to = 1;
      }
      ticks(c.x, c.y, {
        dir: -Math.PI / 2,
        n: 6,
        r: 18,
        len: 12,
        fan: 0.52,
        life: 0.42,
      });
      sfx('pon', c.x + 18, c.y - 44, {
        size: 64,
        rot: -0.1,
        life: 0.72,
        ...hollow(),
      });
    }

    frame(dt) {
      stepSquashy(this.press, this.b, dt);
      if (!this.b || !this.heart) return;
      if (fx.calm) {
        this.heart.x = this.heart.to = 1;
        this.heart.v = 0;
        this.b.style.setProperty('--heart-s', '1');
        return;
      }
      const s = Math.max(0.2, this.heart.step(dt));
      const still = Math.abs(s - 1) < 0.001 && Math.abs(this.heart.v) < 0.01;
      this.b.style.setProperty('--heart-s', still ? '1' : s.toFixed(3));
    }
  }

  // 3. <sakuga-copy>: light squashy + kira + sfx('kachi')
  class SakugaCopy extends Base {
    static delegates = true;
    static observedAttributes = ['copied', 'label', 'copied-label', 'aria-label', 'variant', 'disabled'];
    static css = `
      :host {
        display: inline-block;
        font-family: ${FONT_STACK};
      }
      button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        min-width: 30px;
        height: 30px;
        padding: 0 6px;
        border: 1.5px solid transparent;
        border-radius: 8px;
        background: transparent;
        color: var(--sk-dim, #58547d);
        font-size: 12.5px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        user-select: none;
      }
      button.icon-only {
        width: 30px;
        padding: 0;
      }
      button:hover:not(:disabled) {
        background: var(--bg-bubble-user, #eeecff);
        color: var(--sk-ink, #1d1a4a);
      }
      button[data-copied="true"] {
        color: var(--sk-ink, #1d1a4a);
      }
      :host([variant="dark"]) button {
        color: #e6e3f7;
        border-color: rgba(255, 255, 255, 0.2);
      }
      :host([variant="dark"]) button:hover:not(:disabled) {
        background: rgba(255, 255, 255, 0.14);
        color: #ffffff;
      }
      :host([variant="dark"]) button[data-copied="true"] {
        color: #ffffff;
        border-color: var(--sk-acc, #ff5fa8);
      }
      button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      button:focus-visible {
        outline: 2.5px solid var(--sk-acc, #ff5fa8);
        outline-offset: 2px;
      }
      svg {
        width: 15px;
        height: 15px;
        flex-shrink: 0;
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .ico-check {
        display: none;
        color: var(--sk-acc, #ff5fa8);
      }
      button[data-copied="true"] .ico-copy {
        display: none;
      }
      button[data-copied="true"] .ico-check {
        display: inline-flex;
      }
      .ico {
        display: inline-flex;
        align-items: center;
      }
      .lbl:empty {
        display: none;
      }
    `;

    render() {
      const aria = this.getAttribute('aria-label') || 'Salin';
      return `<button type="button" data-copied="false" aria-label="${esc(aria)}"><span class="ico ico-copy" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></span><span class="ico ico-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 13l4 4L19 7"/></svg></span><span class="lbl"></span></button>`;
    }

    setup() {
      this._copied = toBool(this.getAttribute('copied'));
      this.b = this.$('button');
      this.lblEl = this.$('.lbl');
      this.press = squashy(this.b, { low: 0.86, wide: 0.35 });
      this._sync();

      this.b.addEventListener('click', () => {
        if (this.b.disabled) return;
        this.trigger();
      });
    }

    _sync() {
      if (!this.b) return;
      const baseLabel = this.getAttribute('label') || '';
      const copiedLabel = this.getAttribute('copied-label') || 'Tersalin';
      const displayLabel = baseLabel ? (this._copied ? copiedLabel : baseLabel) : '';
      if (this.lblEl) this.lblEl.textContent = displayLabel;
      this.b.classList.toggle('icon-only', !baseLabel);
      this.b.setAttribute('data-copied', String(this._copied));
      const customAria = this.getAttribute('aria-label');
      this.b.setAttribute(
        'aria-label',
        customAria || (this._copied ? copiedLabel : baseLabel || 'Salin')
      );
      this.b.disabled = toBool(this.getAttribute('disabled'));
    }

    attributeChangedCallback(name, _oldVal, newVal) {
      if (name === 'copied') this._copied = toBool(newVal);
      this._sync();
    }

    get copied() {
      return Boolean(this._copied);
    }

    set copied(val) {
      this._copied = toBool(val);
      if (this._copied) this.setAttribute('copied', '');
      else this.removeAttribute('copied');
      this._sync();
    }

    get disabled() {
      return toBool(this.getAttribute('disabled'));
    }

    set disabled(val) {
      if (toBool(val)) this.setAttribute('disabled', '');
      else this.removeAttribute('disabled');
      this._sync();
    }

    trigger() {
      if (!this.b || this.b.disabled) return;
      if (!fx.calm && this.press) {
        this.press.s.x = Math.min(this.press.s.x, 0.88);
      }
      const c = at(this.b);
      if (c.w === 0 && c.h === 0) return;
      kira(c.x + c.w * 0.52, c.y - c.h * 0.52, { r: 10, life: 0.48 });
      later(60, () => kira(c.x - c.w * 0.52, c.y + c.h * 0.42, { r: 7, life: 0.42 }));
      sfx('kachi', c.x + 14, c.y - c.h * 0.5 - 36, {
        size: 62,
        rot: -0.08,
        life: 0.68,
        ...hollow(),
      });
    }

    frame(dt) {
      stepSquashy(this.press, this.b, dt);
    }
  }

  // 4. <sakuga-mode-switch>: role="switch" (Santai/Fokus) + spring thumb + accent ticks + sfx('kachi')
  class SakugaModeSwitch extends Base {
    static delegates = true;
    static observedAttributes = ['mode', 'checked', 'disabled', 'aria-label'];
    static css = `
      :host {
        display: inline-block;
        font-family: ${FONT_STACK};
      }
      button {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 34px;
        padding: 4px 10px;
        border: 1.5px solid var(--border-subtle, #e5e1d6);
        border-radius: 999px;
        background: var(--sk-card, #ffffff);
        color: var(--sk-ink, #1d1a4a);
        font-size: 13px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        user-select: none;
      }
      button:hover:not(:disabled) {
        border-color: var(--sk-ink, #1d1a4a);
      }
      button:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      button:focus-visible {
        outline: 2.5px solid var(--sk-acc, #ff5fa8);
        outline-offset: 2px;
      }
      .opt {
        transition: none;
        color: var(--sk-dim, #58547d);
      }
      button[aria-checked="false"] .opt-santai {
        color: var(--sk-ink, #1d1a4a);
      }
      button[aria-checked="true"] .opt-fokus {
        color: var(--sk-ink, #1d1a4a);
      }
      .track {
        position: relative;
        display: inline-flex;
        align-items: center;
        width: 44px;
        height: 24px;
        border: 2px solid var(--sk-ink, #1d1a4a);
        border-radius: 999px;
        background: var(--sk-track, #d9d6ec);
        flex-shrink: 0;
      }
      button[aria-checked="true"] .track {
        background: var(--sk-acc, #ff5fa8);
      }
      .thumb {
        position: absolute;
        left: 2px;
        width: 16px;
        height: 16px;
        border: 2px solid var(--sk-ink, #1d1a4a);
        border-radius: 50%;
        background: var(--sk-card, #ffffff);
        will-change: transform;
      }
    `;

    render() {
      const aria = this.getAttribute('aria-label') || 'Mode percakapan: Santai atau Fokus';
      return `<button type="button" role="switch" aria-checked="false" aria-label="${esc(aria)}"><span class="opt opt-santai" aria-hidden="true">Santai</span><span class="track" aria-hidden="true"><span class="thumb"></span></span><span class="opt opt-fokus" aria-hidden="true">Fokus</span></button>`;
    }

    setup() {
      const initialFokus =
        this.getAttribute('mode') === 'fokus' || toBool(this.getAttribute('checked'));
      this._mode = initialFokus ? 'fokus' : 'santai';
      this.b = this.$('button');
      this.trackEl = this.$('.track');
      this.thumbEl = this.$('.thumb');
      this.press = squashy(this.trackEl, { low: 0.86, wide: 0.3 });
      this.thumb = new Spring(initialFokus ? 1 : 0, 480, 18);
      this._sync();
      this._paintThumb(this.thumb.x, 0);

      this.b.addEventListener('click', () => {
        if (this.b.disabled) return;
        const nextMode = this._mode === 'fokus' ? 'santai' : 'fokus';
        this._setMode(nextMode, true);
        this.trigger(nextMode);
        this.emit('sakuga-change', { mode: nextMode, checked: nextMode === 'fokus' });
        this.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      });
    }

    _setMode(nextMode, reflectAttr) {
      const normalized = nextMode === 'fokus' ? 'fokus' : 'santai';
      this._mode = normalized;
      if (this.thumb) {
        this.thumb.to = normalized === 'fokus' ? 1 : 0;
        if (fx.calm) {
          this.thumb.x = this.thumb.to;
          this.thumb.v = 0;
          this._paintThumb(this.thumb.x, 0);
        }
      }
      if (reflectAttr) {
        this.setAttribute('mode', normalized);
      }
      this._sync();
    }

    _sync() {
      if (!this.b) return;
      const isFokus = this._mode === 'fokus';
      this.b.setAttribute('aria-checked', String(isFokus));
      const customAria = this.getAttribute('aria-label');
      this.b.setAttribute(
        'aria-label',
        customAria || `Mode percakapan: ${isFokus ? 'Fokus' : 'Santai'}`
      );
      this.b.disabled = toBool(this.getAttribute('disabled'));
    }

    _paintThumb(pos, vel) {
      if (!this.thumbEl) return;
      const x = pos * 20;
      if (fx.calm || Math.abs(vel) < 0.08) {
        this.thumbEl.style.transform = `translateX(${x.toFixed(2)}px)`;
        return;
      }
      const stretch = Math.min(0.28, Math.abs(vel) * 0.032);
      const sx = 1 + stretch;
      const sy = 1 / sx;
      this.thumbEl.style.transform = `translateX(${x.toFixed(2)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
    }

    attributeChangedCallback(name, _oldVal, newVal) {
      if (name === 'mode') {
        const next = newVal === 'fokus' ? 'fokus' : 'santai';
        if (next !== this._mode) this._setMode(next, false);
      } else if (name === 'checked') {
        const next = toBool(newVal) ? 'fokus' : 'santai';
        if (next !== this._mode) this._setMode(next, false);
      }
      this._sync();
    }

    get mode() {
      return this._mode || 'santai';
    }

    set mode(val) {
      this._setMode(val === 'fokus' ? 'fokus' : 'santai', true);
    }

    get checked() {
      return this._mode === 'fokus';
    }

    set checked(val) {
      this._setMode(toBool(val) ? 'fokus' : 'santai', true);
    }

    get value() {
      return this.mode;
    }

    set value(val) {
      this.mode = val;
    }

    get disabled() {
      return toBool(this.getAttribute('disabled'));
    }

    set disabled(val) {
      if (toBool(val)) this.setAttribute('disabled', '');
      else this.removeAttribute('disabled');
      this._sync();
    }

    trigger(nextMode = this._mode) {
      if (!this.trackEl) return;
      const tc = at(this.trackEl);
      if (tc.w === 0 && tc.h === 0) return;
      if (!fx.calm && this.press) {
        this.press.s.x = Math.min(this.press.s.x, 0.88);
      }
      const isFokus = nextMode === 'fokus';
      ticks(tc.x + (isFokus ? tc.w * 0.24 : -tc.w * 0.24), tc.y - tc.h * 0.5, {
        dir: isFokus ? -Math.PI / 2 + 0.35 : -Math.PI / 2 - 0.35,
        n: 4,
        r: 10,
        len: 9,
        fan: 0.45,
        life: 0.38,
      });
      sfx('kachi', tc.x, tc.y - 48, {
        size: 62,
        rot: isFokus ? -0.1 : 0.08,
        life: 0.68,
        ...hollow(),
      });
    }

    frame(dt) {
      stepSquashy(this.press, this.trackEl, dt);
      if (!this.thumb) return;
      if (fx.calm) {
        this.thumb.x = this.thumb.to;
        this.thumb.v = 0;
        this._paintThumb(this.thumb.x, 0);
        return;
      }
      const pos = this.thumb.step(dt);
      this._paintThumb(pos, this.thumb.v);
    }
  }

  // 5. <sakuga-new-chat>: squashy + subtle puff without SFX
  class SakugaNewChat extends Base {
    static delegates = true;
    static observedAttributes = ['label', 'disabled', 'aria-label', 'full-width'];
    static css = `
      :host {
        display: inline-block;
        font-family: ${FONT_STACK};
      }
      :host([full-width]) {
        display: block;
        width: 100%;
      }
      button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-height: 40px;
        padding: 0 14px;
        border: var(--sk-bw, 2.2px) solid var(--sk-btn-line, var(--sk-ink));
        border-radius: var(--sk-r, 14px);
        background: var(--sk-card, #ffffff);
        color: var(--sk-ink, #1d1a4a);
        box-shadow: var(--sk-btn-sh, var(--sk-sh, 3px 4px 0 var(--sk-soft)));
        font-size: 14px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        user-select: none;
        transform-origin: center bottom;
      }
      :host([full-width]) button {
        width: 100%;
      }
      button:hover:not(:disabled) {
        background: var(--bg-bubble-user, #eeecff);
      }
      button:active:not(:disabled) {
        box-shadow: 1px 1px 0 var(--sk-soft, #c7c3ff);
      }
      button:disabled {
        background: var(--sk-track, #d9d6ec);
        color: var(--sk-dim, #58547d);
        border-color: var(--sk-dim, #58547d);
        box-shadow: none;
        cursor: not-allowed;
      }
      button:focus-visible {
        outline: 2.5px solid var(--sk-acc, #ff5fa8);
        outline-offset: 2px;
      }
      svg {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
        fill: none;
        stroke: currentColor;
        stroke-width: 2.3;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .lbl {
        display: inline-flex;
        align-items: center;
      }
    `;

    render() {
      const label = this.getAttribute('label') || 'Chat Baru';
      const aria = this.getAttribute('aria-label') || label;
      return `<button type="button" aria-label="${esc(aria)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg><span class="lbl"><slot><span class="lbl-text">${esc(label)}</span></slot></span></button>`;
    }

    setup() {
      this.b = this.$('button');
      this.lblText = this.$('.lbl-text');
      this.press = squashy(this.b, { low: 0.82, wide: 0.4 });
      this._sync();

      this.b.addEventListener('click', () => {
        if (this.b.disabled) return;
        this.trigger();
      });
    }

    _sync() {
      if (!this.b) return;
      const label = this.getAttribute('label') || 'Chat Baru';
      const aria = this.getAttribute('aria-label') || label;
      if (this.lblText) this.lblText.textContent = label;
      this.b.setAttribute('aria-label', aria);
      this.b.disabled = toBool(this.getAttribute('disabled'));
    }

    attributeChangedCallback() {
      this._sync();
    }

    get disabled() {
      return toBool(this.getAttribute('disabled'));
    }

    set disabled(val) {
      if (toBool(val)) this.setAttribute('disabled', '');
      else this.removeAttribute('disabled');
      this._sync();
    }

    get label() {
      return this.getAttribute('label') || 'Chat Baru';
    }

    set label(val) {
      if (val == null) this.removeAttribute('label');
      else this.setAttribute('label', String(val));
      this._sync();
    }

    trigger() {
      if (!this.b || this.b.disabled) return;
      if (!fx.calm && this.press) {
        this.press.s.x = Math.min(this.press.s.x, 0.85);
      }
      const c = at(this.b);
      if (c.w === 0 && c.h === 0) return;
      puff(c.x + c.w * 0.48, c.y + c.h * 0.1, {
        size: 8,
        n: 4,
        vx: 16,
        vy: 4,
        life: 0.5,
      });
      later(70, () =>
        puff(c.x - c.w * 0.48, c.y + c.h * 0.15, {
          size: 6,
          n: 3,
          vx: -14,
          vy: 5,
          life: 0.42,
        })
      );
    }

    frame(dt) {
      stepSquashy(this.press, this.b, dt);
    }
  }

  define('sakuga-send', SakugaSend);
  define('sakuga-like', SakugaLike);
  define('sakuga-copy', SakugaCopy);
  define('sakuga-mode-switch', SakugaModeSwitch);
  define('sakuga-new-chat', SakugaNewChat);
})();
