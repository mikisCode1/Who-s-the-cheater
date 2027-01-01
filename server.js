const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const WORDS = [
  "Pizza", "Guitar", "Submarine", "Vampire", "Volcano", "Penguin",
  "Telescope", "Hammock", "Helicopter", "Cactus", "Popcorn", "Ninja",
  "Escalator", "Snowman", "Lighthouse", "Kangaroo", "Pancake", "Tornado",
  "Skateboard", "Chameleon", "Pyramid", "Headphones", "Campfire", "Compass"
];

const rooms = {};

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms[code] ? generateRoomCode() : code;
}

io.on('connection', (socket) => {
  socket.on('createRoom', (playerName) => {
    const code = generateRoomCode();
    rooms[code] = {
      code,
      host: socket.id,
      players: [{ id: socket.id, name: playerName.trim() || 'Player 1' }],
      state: 'LOBBY',
      word: null,
      cheaterId: null,
      turnOrder: [],
      turnIndex: 0,
      round: 1,
      votes: {}
    };
    socket.join(code);
    socket.roomCode = code;
    io.to(code).emit('roomUpdate', getPublicRoom(rooms[code]));
  });

  socket.on('joinRoom', ({ code, playerName }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room) return socket.emit('errorMsg', 'Room not found.');
    if (room.state !== 'LOBBY') return socket.emit('errorMsg', 'Game already in progress.');

    room.players.push({ id: socket.id, name: playerName.trim() || `Player ${room.players.length + 1}` });
    socket.join(room.code);
    socket.roomCode = room.code;
    io.to(room.code).emit('roomUpdate', getPublicRoom(room));
  });

  socket.on('startGame', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.host !== socket.id) return;
    if (room.players.length < 3) return socket.emit('errorMsg', 'Need at least 3 players.');

    room.state = 'PLAYING';
    room.word = WORDS[Math.floor(Math.random() * WORDS.length)];
    const cheater = room.players[Math.floor(Math.random() * room.players.length)];
    room.cheaterId = cheater.id;
    room.turnOrder = [...room.players].sort(() => Math.random() - 0.5);
    room.turnIndex = 0;
    room.round = 1;
    room.votes = {};

    room.players.forEach((p) => {
      const isCheater = p.id === room.cheaterId;
      io.to(p.id).emit('roleAssigned', {
        isCheater,
        word: isCheater ? null : room.word
      });
    });

    io.to(room.code).emit('roomUpdate', getPublicRoom(room));
  });

  socket.on('nextTurn', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.state !== 'PLAYING') return;

    const currentSpeaker = room.turnOrder[room.turnIndex];
    if (socket.id !== currentSpeaker.id && socket.id !== room.host) return;

    room.turnIndex++;
    if (room.turnIndex >= room.turnOrder.length) {
      room.turnIndex = 0;
      room.round++;
    }
    io.to(room.code).emit('roomUpdate', getPublicRoom(room));
  });

  socket.on('startVoting', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.host !== socket.id) return;
    room.state = 'VOTING';
    room.votes = {};
    io.to(room.code).emit('roomUpdate', getPublicRoom(room));
  });

  socket.on('castVote', (targetId) => {
    const room = rooms[socket.roomCode];
    if (!room || room.state !== 'VOTING') return;

    room.votes[socket.id] = targetId;
    io.to(room.code).emit('roomUpdate', getPublicRoom(room));

    if (Object.keys(room.votes).length >= room.players.length) {
      revealResults(room);
    }
  });

  socket.on('backToLobby', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.host !== socket.id) return;
    room.state = 'LOBBY';
    io.to(room.code).emit('roomUpdate', getPublicRoom(room));
  });

  socket.on('disconnect', () => {
    const room = rooms[socket.roomCode];
    if (!room) return;
    room.players = room.players.filter((p) => p.id !== socket.id);
    if (room.players.length === 0) {
      delete rooms[socket.roomCode];
      return;
    }
    if (room.host === socket.id) room.host = room.players[0].id;
    io.to(room.code).emit('roomUpdate', getPublicRoom(room));
  });
});

function revealResults(room) {
  room.state = 'RESULTS';
  const tally = {};
  Object.values(room.votes).forEach((id) => {
    tally[id] = (tally[id] || 0) + 1;
  });

  let topId = null;
  let maxVotes = 0;
  for (const [id, count] of Object.entries(tally)) {
    if (count > maxVotes) {
      maxVotes = count;
      topId = id;
    }
  }

  const cheater = room.players.find((p) => p.id === room.cheaterId);
  io.to(room.code).emit('gameResults', {
    cheaterName: cheater ? cheater.name : 'Unknown',
    word: room.word,
    caught: topId === room.cheaterId,
    tally
  });
  io.to(room.code).emit('roomUpdate', getPublicRoom(room));
}

function getPublicRoom(room) {
  return {
    code: room.code,
    host: room.host,
    players: room.players,
    state: room.state,
    turnOrder: room.turnOrder,
    turnIndex: room.turnIndex,
    round: room.round,
    voteCount: Object.keys(room.votes).length
  };
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
