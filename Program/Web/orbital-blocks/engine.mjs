export const COLUMNS = 10;
export const ROWS = 18;
export const LINES_PER_LEVEL = 8;

export const SHAPES = {
  beam: [[-1, 0], [0, 0], [1, 0], [2, 0]],
  square: [[0, 0], [1, 0], [0, 1], [1, 1]],
  fork: [[-1, 0], [0, 0], [1, 0], [0, -1]],
  step: [[-1, 0], [0, 0], [0, -1], [1, -1]],
  hook: [[-1, 0], [0, 0], [1, 0], [1, -1]],
  boot: [[-1, 0], [0, 0], [1, 0], [-1, -1]],
  corner: [[0, 0], [1, 0], [0, 1]],
  arch: [[-1, 0], [0, 0], [1, 0], [-1, -1], [1, -1]],
};

const ROTATION_OFFSETS = [[0, 0], [-1, 0], [1, 0], [-2, 0], [2, 0], [0, -1], [-1, -1], [1, -1], [0, -2]];
const CLEAR_POINTS = [0, 100, 300, 550, 850];
const LOCK_DELAY = 460;
const MAX_LOCK_RESETS = 10;

export class FallingBlocks {
  constructor(random = Math.random) {
    this.random = random;
    this.reset('ready');
  }

  reset(status) {
    this.board = Array.from({ length: ROWS }, () => Array(COLUMNS).fill(null));
    this.queue = [];
    this.score = 0;
    this.lines = 0;
    this.status = status;
    this.active = null;
  }

  start() {
    this.reset('playing');
    this.spawn();
  }

  get level() {
    return 1 + Math.floor(this.lines / LINES_PER_LEVEL);
  }

  get nextType() {
    return this.queue[0];
  }

  spawn() {
    if (this.queue.length < 2) {
      const bag = Object.keys(SHAPES);
      for (let index = bag.length - 1; index > 0; index--) {
        const swap = Math.floor(this.random() * (index + 1));
        [bag[index], bag[swap]] = [bag[swap], bag[index]];
      }
      this.queue.push(...bag);
    }

    const type = this.queue.shift();
    const shape = SHAPES[type];
    const piece = { type, shape, x: Math.floor((COLUMNS - 1) / 2), y: -Math.min(...shape.map(([, y]) => y)) };
    this.fallTime = 0;
    this.lockTime = 0;
    this.lockResets = 0;

    if (!this.fits(piece)) {
      this.end();
      return;
    }
    this.active = piece;
  }

  fits({ shape, x, y }) {
    return shape.every(([dx, dy]) => {
      const col = x + dx;
      const row = y + dy;
      return col >= 0 && col < COLUMNS && row < ROWS && (row < 0 || !this.board[row][col]);
    });
  }

  get landingY() {
    if (!this.active) return null;
    let y = this.active.y;
    while (this.fits({ ...this.active, y: y + 1 })) y++;
    return y;
  }

  get grounded() {
    return !this.fits({ ...this.active, y: this.active.y + 1 });
  }

  reposition(candidate) {
    if (!this.fits(candidate)) return false;
    if (this.grounded && this.lockResets < MAX_LOCK_RESETS) {
      this.lockTime = 0;
      this.lockResets++;
    }
    this.active = candidate;
    return true;
  }

  move(dx) {
    if (this.status !== 'playing') return false;
    return this.reposition({ ...this.active, x: this.active.x + dx });
  }

  rotate() {
    if (this.status !== 'playing' || this.active.type === 'square') return false;
    const { x, y, type, shape } = this.active;
    const rotatedShape = shape.map(([dx, dy]) => [-dy, dx]);
    return ROTATION_OFFSETS.some(([dx, dy]) =>
      this.reposition({ type, shape: rotatedShape, x: x + dx, y: y + dy })
    );
  }

  fall() {
    const lower = { ...this.active, y: this.active.y + 1 };
    if (!this.fits(lower)) return false;
    this.active = lower;
    return true;
  }

  softDrop() {
    if (this.status !== 'playing' || !this.fall()) return false;
    this.score++;
    this.fallTime = 0;
    return true;
  }

  hardDrop() {
    if (this.status !== 'playing') return false;
    const y = this.landingY;
    this.score += 2 * (y - this.active.y);
    this.active.y = y;
    this.lock();
    return true;
  }

  lock() {
    const { type, shape, x, y } = this.active;
    if (shape.some(([, dy]) => y + dy < 0)) {
      this.end();
      return;
    }

    for (const [dx, dy] of shape) this.board[y + dy][x + dx] = type;
    const remaining = this.board.filter(row => row.some(cell => !cell));
    const cleared = ROWS - remaining.length;
    if (cleared > 0) {
      this.score += CLEAR_POINTS[cleared] * this.level;
      this.lines += cleared;
      this.board = Array.from({ length: cleared }, () => Array(COLUMNS).fill(null)).concat(remaining);
    }
    this.spawn();
  }

  tick(elapsed) {
    if (this.status !== 'playing') return false;

    if (this.grounded) {
      this.lockTime += elapsed;
      if (this.lockTime >= LOCK_DELAY) {
        this.lock();
        return true;
      }
      return false;
    }

    const interval = Math.max(90, 850 * 0.82 ** (this.level - 1));
    this.fallTime += elapsed;
    if (this.fallTime < interval) return false;

    this.fallTime -= interval;
    return this.fall();
  }

  pause() {
    if (this.status === 'playing') this.status = 'paused';
  }

  resume() {
    if (this.status === 'paused') this.status = 'playing';
  }

  end() {
    this.status = 'over';
    this.active = null;
  }
}
