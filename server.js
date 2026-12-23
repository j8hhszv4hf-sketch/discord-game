
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "https://oxy.fwh.is/",
    methods: ["GET", "POST"]
  }
});
const PORT = process.env.PORT || 3000;
const ROWS = 6;
const COLS = 7;

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();
const waitingPlayers = [];

function makeCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

function makeBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(0));
}

function createGame(code, host) {
  const room = {
    code,
    players: [host],
    board: makeBoard(),
    turn: 1,
    status: "waiting",
    winner: 0,
    winningCells: [],
    scores: [0, 0],
    rematchVotes: new Set()
  };

  rooms.set(code, room);
  host.join(code);
  host.data.roomCode = code;
  host.data.player = 1;

  return room;
}

function publicState(room) {
  return {
    code: room.code,
    board: room.board,
    turn: room.turn,
    status: room.status,
    winner: room.winner,
    winningCells: room.winningCells,
    scores: room.scores,
    players: room.players.map((socket, index) => ({
      id: socket.id,
      player: index + 1,
      connected: socket.connected
    }))
  };
}

function emitState(room) {
  io.to(room.code).emit("gameState", publicState(room));
}

function resetBoard(room) {
  room.board = makeBoard();
  room.turn = 1;
  room.status = "playing";
  room.winner = 0;
  room.winningCells = [];
  room.rematchVotes.clear();
}

function checkWinner(board, row, col, player) {
  const directions = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1]
  ];

  for (const [dr, dc] of directions) {
    const cells = [[row, col]];

    for (const sign of [-1, 1]) {
      let r = row + dr * sign;
      let c = col + dc * sign;

      while (
        r >= 0 && r < ROWS &&
        c >= 0 && c < COLS &&
        board[r][c] === player
      ) {
        cells.push([r, c]);
        r += dr * sign;
        c += dc * sign;
      }
    }

    if (cells.length >= 4) {
      return cells;
    }
  }

  return [];
}

function leaveRoom(socket, announce = true) {
  const code = socket.data.roomCode;
  if (!code) return;

  const room = rooms.get(code);
  socket.leave(code);
  socket.data.roomCode = null;
  socket.data.player = null;

  if (!room) return;

  room.players = room.players.filter(player => player.id !== socket.id);

  if (room.players.length === 0) {
    rooms.delete(code);
    return;
  }

  room.status = "waiting";
  room.winner = 0;
  room.winningCells = [];
  room.board = makeBoard();
  room.turn = 1;
  room.rematchVotes.clear();

  if (announce) {
    io.to(code).emit("opponentLeft");
  }

  emitState(room);
}

io.on("connection", socket => {
  socket.emit("connected", { id: socket.id });

  socket.on("createRoom", () => {
    leaveRoom(socket, false);

    let code;
    do {
      code = makeCode();
    } while (rooms.has(code));

    const room = createGame(code, socket);
    socket.emit("roomCreated", {
      code,
      player: 1,
      state: publicState(room)
    });
  });

  socket.on("joinRoom", rawCode => {
    const code = String(rawCode || "").trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      socket.emit("errorMessage", "Room not found. Check the code.");
      return;
    }

    if (room.players.length >= 2) {
      socket.emit("errorMessage", "That room is already full.");
      return;
    }

    if (room.players.some(player => player.id === socket.id)) {
      socket.emit("errorMessage", "You are already in this room.");
      return;
    }

    leaveRoom(socket, false);

    room.players.push(socket);
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.player = 2;

    room.status = "playing";
    room.turn = 1;
    room.board = makeBoard();
    room.winner = 0;
    room.winningCells = [];

    socket.emit("roomJoined", {
      code,
      player: 2,
      state: publicState(room)
    });

    io.to(code).emit("gameState", publicState(room));
  });

  socket.on("quickMatch", () => {
    leaveRoom(socket, false);

    while (waitingPlayers.length) {
      const opponent = waitingPlayers.shift();

      if (
        opponent &&
        opponent.connected &&
        !opponent.data.roomCode &&
        opponent.id !== socket.id
      ) {
        let code;
        do {
          code = makeCode();
        } while (rooms.has(code));

        const room = createGame(code, opponent);
        room.players.push(socket);

        socket.join(code);
        socket.data.roomCode = code;
        socket.data.player = 2;

        room.status = "playing";

        opponent.emit("matchFound", {
          code,
          player: 1,
          state: publicState(room)
        });

        socket.emit("matchFound", {
          code,
          player: 2,
          state: publicState(room)
        });

        emitState(room);
        return;
      }
    }

    waitingPlayers.push(socket);
    socket.emit("searching");
  });

  socket.on("cancelMatch", () => {
    const index = waitingPlayers.findIndex(player => player.id === socket.id);
    if (index !== -1) waitingPlayers.splice(index, 1);
    socket.emit("matchCancelled");
  });

  socket.on("dropPiece", column => {
    const room = rooms.get(socket.data.roomCode);
    const player = socket.data.player;

    if (!room || room.status !== "playing") return;
    if (room.turn !== player) return;
    if (!Number.isInteger(column) || column < 0 || column >= COLS) return;

    let row = -1;

    for (let r = ROWS - 1; r >= 0; r--) {
      if (room.board[r][column] === 0) {
        row = r;
        break;
      }
    }

    if (row === -1) return;

    room.board[row][column] = player;

    const winningCells = checkWinner(room.board, row, column, player);

    if (winningCells.length) {
      room.status = "won";
      room.winner = player;
      room.winningCells = winningCells;
      room.scores[player - 1] += 1;
    } else if (room.board.every(r => r.every(cell => cell !== 0))) {
      room.status = "draw";
    } else {
      room.turn = player === 1 ? 2 : 1;
    }

    emitState(room);
  });

  socket.on("rematch", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.status === "playing") return;

    room.rematchVotes.add(socket.data.player);

    if (room.rematchVotes.size === 2) {
      resetBoard(room);
    }

    emitState(room);
  });

  socket.on("disconnect", () => {
    const index = waitingPlayers.findIndex(player => player.id === socket.id);
    if (index !== -1) waitingPlayers.splice(index, 1);

    leaveRoom(socket, true);
  });
});

server.listen(PORT, () => {
  console.log(`NOVA Connect Four running on http://localhost:${PORT}`);
});
