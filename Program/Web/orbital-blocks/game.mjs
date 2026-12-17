import { COLUMNS, ROWS, LINES_PER_LEVEL, SHAPES, FallingBlocks } from './engine.mjs';

const game = new FallingBlocks();
const tileColors = {
  beam: '#61ddeb',
  square: '#f4d580',
  fork: '#bd94ff',
  step: '#75e0ab',
  hook: '#ffad79',
  boot: '#829cff',
  corner: '#ed91c5',
  arch: '#ef8e99',
};
const storageKey = 'orbital-blocks.best';
const pieceSize = 60;

const boardCanvas = document.querySelector('#board');
const nextCanvas = document.querySelector('#next');
const boardContext = boardCanvas.getContext('2d');
const nextContext = nextCanvas.getContext('2d');
const playfield = document.querySelector('#playfield');
const overlay = document.querySelector('#overlay');
const overlayTitle = document.querySelector('#overlay-title');
const overlayDescription = document.querySelector('#overlay-description');
const startMark = document.querySelector('#start-mark');
const playButton = document.querySelector('#play');
const pauseButton = document.querySelector('#pause');
const pauseLabel = document.querySelector('#pause-label');
const pauseIcon = pauseButton.querySelector('.pause-icon');
const restartButton = document.querySelector('#restart');
const touchControls = document.querySelector('#touch-controls');
const touchButtons = touchControls.querySelectorAll('button');
const score = document.querySelector('#score');
const best = document.querySelector('#best');
const level = document.querySelector('#level');
const lines = document.querySelector('#lines');
const levelProgress = document.querySelector('#level-progress');
const levelProgressLabel = document.querySelector('#level-progress-label');
const status = document.querySelector('#status');
let bestScore = readBest();
let previousState;

const demoPieces = [
  { type: 'fork', x: 1, y: 15 },
  { type: 'corner', x: 2, y: 16 },
  { type: 'beam', x: 5, y: 17 },
  { type: 'boot', x: 7, y: 15 },
  { type: 'square', x: 8, y: 16 },
  { type: 'step', x: 6, y: 4 },
];

const statusCopy = {
  ready: { status: '待机', title: '准备就绪', description: '填满一行即可消除方块。', button: '开始游戏' },
  playing: { status: '进行中' },
  paused: { status: '已暂停', title: '游戏暂停', description: '按 P 或点击下方按钮继续。', button: '继续游戏' },
  over: { status: '已结束', title: '游戏结束', button: '再玩一局' },
};

function readBest() {
  try {
    const saved = Number(localStorage.getItem(storageKey));
    return Number.isSafeInteger(saved) && saved >= 0 ? saved : 0;
  } catch {
    return 0;
  }
}

function saveBest() {
  try {
    localStorage.setItem(storageKey, String(bestScore));
  } catch {
    // Keep the record in memory if the browser blocks persistent storage.
  }
}

function drawTile(context, x, y, size, type, ghost = false) {
  const gap = size * 0.048;
  const left = x + gap;
  const top = y + gap;
  const width = size - 2 * gap;
  const color = tileColors[type];

  context.beginPath();
  context.roundRect(left, top, width, width, size * 0.12);
  if (ghost) {
    context.fillStyle = color + '15';
    context.fill();
    context.lineWidth = Math.max(2, size * 0.04);
    context.strokeStyle = color + '9e';
    context.stroke();
    return;
  }

  const gradient = context.createLinearGradient(left, top, left + width, top + width);
  gradient.addColorStop(0, color);
  gradient.addColorStop(0.25, color);
  gradient.addColorStop(1, color + '9e');
  context.fillStyle = gradient;
  context.fill();
  context.lineWidth = 2;
  context.strokeStyle = '#ffffff44';
  context.stroke();

  context.beginPath();
  context.roundRect(left + width * 0.14, top + width * 0.14, width * 0.72, width * 0.72, size * 0.06);
  context.strokeStyle = '#170e312b';
  context.stroke();
}

function drawPiece(context, piece, ghost) {
  for (const [dx, dy] of piece.shape) {
    const y = piece.y + dy;
    if (y >= 0) drawTile(context, (piece.x + dx) * pieceSize, y * pieceSize, pieceSize, piece.type, ghost);
  }
}

function drawBoard() {
  const { width, height } = boardCanvas;
  boardContext.clearRect(0, 0, width, height);
  boardContext.strokeStyle = '#2d2543';
  boardContext.lineWidth = 1.4;
  boardContext.beginPath();
  for (let col = 1; col < COLUMNS; col++) {
    boardContext.moveTo(col * pieceSize, 0);
    boardContext.lineTo(col * pieceSize, height);
  }
  for (let row = 1; row < ROWS; row++) {
    boardContext.moveTo(0, row * pieceSize);
    boardContext.lineTo(width, row * pieceSize);
  }
  boardContext.stroke();

  if (game.status === 'ready') {
    boardContext.globalAlpha = 0.48;
    for (const piece of demoPieces) drawPiece(boardContext, { ...piece, shape: SHAPES[piece.type] });
    boardContext.globalAlpha = 1;
    return;
  }

  game.board.forEach((row, y) => {
    row.forEach((type, x) => {
      if (type) drawTile(boardContext, x * pieceSize, y * pieceSize, pieceSize, type);
    });
  });

  if (game.active) {
    const y = game.landingY;
    if (y !== game.active.y) drawPiece(boardContext, { ...game.active, y }, true);
    drawPiece(boardContext, game.active);
  }
}

function drawNext() {
  nextContext.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const type = game.nextType;
  if (!type || game.status === 'over') {
    nextCanvas.setAttribute('aria-label', '暂无预览');
    return;
  }

  const shape = SHAPES[type];
  const size = 36;
  const xs = shape.map(([x]) => x);
  const ys = shape.map(([, y]) => y);
  const left = (nextCanvas.width - size * (Math.min(...xs) + Math.max(...xs) + 1)) / 2;
  const top = (nextCanvas.height - size * (Math.min(...ys) + Math.max(...ys) + 1)) / 2;
  for (const [x, y] of shape) drawTile(nextContext, left + x * size, top + y * size, size, type);
  nextCanvas.setAttribute('aria-label', `下一个方块有 ${shape.length} 格`);
}

function renderState() {
  const state = game.status;
  const copy = statusCopy[state];
  pauseButton.disabled = state === 'ready' || state === 'over';
  pauseLabel.textContent = state === 'paused' ? '继续' : '暂停';
  pauseIcon.classList.toggle('is-paused', state === 'paused');
  restartButton.disabled = state === 'ready';
  for (const button of touchButtons) button.disabled = state !== 'playing';

  status.textContent = copy.status;
  status.dataset.state = state;
  overlay.hidden = state === 'playing';
  if (!overlay.hidden) {
    startMark.hidden = state !== 'ready';
    overlayTitle.textContent = copy.title;
    overlayDescription.textContent = state === 'over' ? `本局得分 ${game.score}` : copy.description;
    playButton.textContent = copy.button;
    if (previousState && document.visibilityState === 'visible') playButton.focus({ preventScroll: true });
  } else if (previousState) {
    playfield.focus({ preventScroll: true });
  }
  previousState = state;
}

function render() {
  if (game.score > bestScore) {
    bestScore = game.score;
    saveBest();
  }
  score.textContent = String(game.score).padStart(6, '0');
  best.textContent = String(bestScore).padStart(6, '0');
  level.textContent = String(game.level).padStart(2, '0');
  lines.textContent = String(game.lines).padStart(2, '0');
  const progress = game.lines % LINES_PER_LEVEL;
  levelProgress.max = LINES_PER_LEVEL;
  levelProgress.value = progress;
  levelProgressLabel.textContent = `${progress} / ${LINES_PER_LEVEL}`;

  if (previousState !== game.status) renderState();
  drawBoard();
  drawNext();
}

let lastFrame;

function startOrResume() {
  if (game.status === 'paused') game.resume();
  else game.start();
  lastFrame = undefined;
  render();
}

function togglePause() {
  if (game.status === 'playing') {
    game.pause();
    render();
  } else if (game.status === 'paused') {
    startOrResume();
  }
}

const actions = {
  left: () => game.move(-1),
  right: () => game.move(1),
  rotate: () => game.rotate(),
  down: () => game.softDrop(),
  drop: () => game.hardDrop(),
};
const keyActions = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'rotate',
  ArrowDown: 'down',
  Space: 'drop',
};

playButton.addEventListener('click', startOrResume);
pauseButton.addEventListener('click', togglePause);
restartButton.addEventListener('click', () => {
  game.start();
  lastFrame = undefined;
  render();
  playfield.focus({ preventScroll: true });
});
touchControls.addEventListener('click', event => {
  const action = event.target.closest('button')?.dataset.action;
  if (action && actions[action]()) render();
});

document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  if (event.code === 'KeyP' || event.code === 'Escape') {
    if (game.status === 'playing' || game.status === 'paused') {
      event.preventDefault();
      if (!event.repeat) togglePause();
    }
    return;
  }

  const action = keyActions[event.code];
  if (!action || game.status !== 'playing' || (action === 'drop' && event.target instanceof HTMLButtonElement)) return;
  event.preventDefault();
  if (event.repeat && (action === 'drop' || action === 'rotate')) return;
  if (actions[action]()) render();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.status === 'playing') togglePause();
});

function frame(now) {
  const elapsed = lastFrame === undefined ? 0 : Math.min(100, now - lastFrame);
  lastFrame = now;
  if (game.tick(elapsed)) render();
  requestAnimationFrame(frame);
}

render();
requestAnimationFrame(frame);
