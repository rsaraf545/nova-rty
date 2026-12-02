// Hazard drawing shared by the Forge preview and the play page. `t` is seconds, for movement.
export function drawHazards(c, hazards = [], t = 0) {
  for (const h of hazards) {
    c.save(); c.beginPath(); c.rect(h.x, h.y, h.w, h.h); c.clip();
    if (h.type === 'water') {
      c.fillStyle = '#123f5c'; c.fillRect(h.x, h.y, h.w, h.h);
      c.fillStyle = '#0b2c42'; c.fillRect(h.x + 6, h.y + 6, h.w - 12, h.h - 12); // deeper middle
      c.strokeStyle = '#4f9cc4'; c.lineWidth = 1.5;
      for (let y = h.y + 10; y < h.y + h.h; y += 16) {
        c.beginPath();
        for (let x = h.x; x <= h.x + h.w; x += 6) c.lineTo(x, y + Math.sin(x / 14 + t * 2 + y) * 2.5);
        c.stroke();
      }
    } else {
      c.fillStyle = '#5a1a08'; c.fillRect(h.x, h.y, h.w, h.h);
      for (let x = h.x + 6, i = 0; x < h.x + h.w; x += 14, i++) for (let y = h.y + 12; y < h.y + h.h + 8; y += 18) {
        const f = 7 + 5 * Math.sin(t * 9 + i * 1.7 + y * 0.3);
        c.fillStyle = (i + Math.floor(y / 18)) % 2 ? '#e8641e' : '#f2b233';
        c.beginPath(); c.moveTo(x - 5, y); c.lineTo(x, y - f); c.lineTo(x + 5, y); c.closePath(); c.fill();
      }
    }
    c.restore();
    c.strokeStyle = h.type === 'water' ? '#6fb6d9' : '#f28a2e'; c.lineWidth = 1.5; c.strokeRect(h.x + 0.75, h.y + 0.75, h.w - 1.5, h.h - 1.5);
  }
}
