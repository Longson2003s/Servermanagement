window.SignaturePad = class SignaturePad {
  constructor(canvas, wrapperEl) {
    this.canvas = canvas;
    this.wrapper = wrapperEl;
    this.ctx = canvas.getContext('2d');
    this.drawing = false;
    this.hasStroke = false;
    this.lastPoint = null;

    this.resize();
    this._bindEvents();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(rect.width || 460, 260);
    const height = rect.height || 160;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);

    const existing = this.hasStroke ? this.canvas.toDataURL('image/png') : null;

    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.scale(ratio, ratio);
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.lineWidth = 2.4;
    this.ctx.strokeStyle = '#0f172a';

    if (existing) {
      const img = new Image();
      img.onload = () => {
        this.ctx.drawImage(img, 0, 0, width, height);
      };
      img.src = existing;
    }
  }

  _getPoint(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top
    };
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this.drawing = true;
      const pt = this._getPoint(e);
      this.lastPoint = pt;

      this.ctx.beginPath();
      this.ctx.arc(pt.x, pt.y, 1.1, 0, Math.PI * 2);
      this.ctx.fillStyle = '#0f172a';
      this.ctx.fill();

      this._markHasInk();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.drawing) return;
      e.preventDefault();
      const pt = this._getPoint(e);
      this.ctx.beginPath();
      this.ctx.moveTo(this.lastPoint.x, this.lastPoint.y);
      this.ctx.lineTo(pt.x, pt.y);
      this.ctx.stroke();
      this.lastPoint = pt;
      this._markHasInk();
    });

    const stopDrawing = () => {
      this.drawing = false;
      this.lastPoint = null;
    };

    this.canvas.addEventListener('pointerup', stopDrawing);
    this.canvas.addEventListener('pointercancel', stopDrawing);
    window.addEventListener('resize', () => {
      if (this.canvas.offsetParent !== null) {
        this.resize();
      }
    });
  }

  _markHasInk() {
    if (!this.hasStroke) {
      this.hasStroke = true;
      if (this.wrapper) {
        this.wrapper.classList.add('has-ink');
      }
    }
  }

  clear() {
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.restore();
    this.hasStroke = false;
    if (this.wrapper) {
      this.wrapper.classList.remove('has-ink');
    }
  }

  isEmpty() {
    return !this.hasStroke;
  }

  toDataURL() {
    if (!this.hasStroke) return '';
    return this.canvas.toDataURL('image/png');
  }
};
