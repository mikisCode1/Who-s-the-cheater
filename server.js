const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const WORDS = [
  // Food & Drink
  "Pizza", "Sushi", "Pancake", "Popcorn", "Taco", "Spaghetti", "Croissant",
  "Watermelon", "Avocado", "Espresso", "Cheeseburger", "Donut", "Pineapple",
  "Chocolate", "Ice Cream", "Bacon", "Waffle", "Burrito", "Pretzel", "Ramen",
  "Honey", "Peanut Butter", "Cinnamon", "Lemonade", "Milkshake", "Lasagna",
  "Broccoli", "Strawberry", "Coconut", "Marshmallow", "Ketchup", "Mustard",
  "Omelette", "Nachos", "Cupcake", "Baguette", "Dumpling", "Kebab",

  // Animals & Nature
  "Penguin", "Kangaroo", "Chameleon", "Flamingo", "Octopus", "Hedgehog",
  "Platypus", "Cheetah", "Sloth", "Dolphin", "Peacock", "Koala", "Raccoon",
  "Scorpion", "Jellyfish", "Gorilla", "Ostrich", "Narwhal", "Mosquito",
  "Volcano", "Tornado", "Cactus", "Waterfall", "Quicksand", "Aurora",
  "Earthquake", "Glacier", "Avalanche", "Meteor", "Eclipse", "Coral Reef",
  "Canyon", "Swamp", "Bamboo", "Dandelion", "Mushroom", "Lightning",

  // Everyday Objects & Tech
  "Headphones", "Compass", "Hammock", "Escalator", "Telescope", "Umbrella",
  "Trampoline", "Microscope", "Chainsaw", "Blender", "Thermometer", "Flashlight",
  "Suitcase", "Backpack", "Sunglasses", "Toothbrush", "Vacuum", "Microwave",
  "Keyboard", "Controller", "Projector", "Drone", "Smartwatch", "Treadmill",
  "Binoculars", "Hourglass", "Magnifying Glass", "Padlock", "Stapler",
  "Paperclip", "Scissors", "Boomerang", "Yo-Yo", "Rubik's Cube", "Origami",
  "Candle", "Mirror", "Pillow", "Alarm Clock", "Calendar", "Wallet",

  // Vehicles & Places
  "Submarine", "Helicopter", "Skateboard", "Rollercoaster", "Lighthouse",
  "Pyramid", "Igloo", "Skyscraper", "Treehouse", "Castle", "Maze",
  "Hospital", "Airport", "Library", "Museum", "Stadium", "Aquarium",
  "Casino", "Prison", "Subway", "Spaceship", "Hot Air Balloon", "Jet Ski",
  "Bulldozer", "Ambulance", "Tractor", "Gondola", "Yacht", "Monorail",

  // Pop Culture, Fantasy & Concepts
  "Vampire", "Ninja", "Pirate", "Astronaut", "Wizard", "Zombie", "Werewolf",
  "Mermaid", "Cyborg", "Samurai", "Gladiator", "Detective", "Magician",
  "Ghost", "Alien", "Superhero", "Clone", "Time Travel", "Deja Vu",
  "Nightmare", "Insomnia", "Nostalgia", "Gravity", "Shadow", "Echo",
  "Mirage", "Silence", "Whisper", "Secret", "Alibi", "Camouflage",

  // Sports, Music & Activities
  "Guitar", "Saxophone", "Accordion", "Drums", "Violin", "Microphone",
  "Karaoke", "Chess", "Bowling", "Archery", "Fencing", "Surfing",
  "Snowboarding", "Gymnastics", "Marathon", "Tug of War", "Hide and Seek",
  "Paintball", "Dodgeball", "Billiards", "Darts", "Poker", "Origami",
  "Campfire", "Fireworks", "Snowman", "Sandcastle", "Scarecrow", "Pinata"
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
      players: [{ id: socket.id, name: String(playerName || '').trim().slice(0, 16) || 'Player 1' }],
      state: 'LOBBY',
      word: null,
      cheaterId: null,
      turnOrder: [],
      turnIndex: 0,
      round: 1,
      votes: {},
      voteCallers: new Set()
    };
    socket.join(code);
    socket.roomCode = code;
    io.to(code).emit('roomUpdate', getPublicRoom(rooms[code]));
  });

  socket.on('joinRoom', ({ code, playerName }) => {
    const room = rooms[code?.toUpperCase()];
    if (!room) return socket.emit('errorMsg', 'Room not found.');
    if (room.state !== 'LOBBY') return socket.emit('errorMsg', 'Game already in progress.');

    room.players.push({ id: socket.id, name: String(playerName || '').trim().slice(0, 16) || `Player ${room.players.length + 1}` });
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
    room.voteCallers = new Set();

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
    if (!currentSpeaker || socket.id !== currentSpeaker.id) return;

    room.turnIndex++;
    if (room.turnIndex >= room.turnOrder.length) {
      room.turnIndex = 0;
      room.round++;
    }
    io.to(room.code).emit('roomUpdate', getPublicRoom(room));
  });

  socket.on('toggleCallVote', () => {
    const room = rooms[socket.roomCode];
    if (!room || room.state !== 'PLAYING') return;

    if (room.voteCallers.has(socket.id)) {
      room.voteCallers.delete(socket.id);
    } else {
      room.voteCallers.add(socket.id);
    }

    const needed = Math.min(4, room.players.length);
    if (room.voteCallers.size >= needed) {
      room.state = 'VOTING';
      room.votes = {};
      room.voteCallers.clear();
    }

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
    room.voteCallers.clear();
    io.to(room.code).emit('roomUpdate', getPublicRoom(room));
  });

  // Voice chat: the server only introduces players; audio goes browser to browser.
  socket.on('voice:join', () => {
    if (!rooms[socket.roomCode]) return;
    const channel = `voice:${socket.roomCode}`;
    socket.emit('voice:peers', [...(io.sockets.adapter.rooms.get(channel) || [])].filter((id) => id !== socket.id));
    socket.join(channel);
  });

  socket.on('voice:signal', ({ to, data } = {}) => {
    const channel = `voice:${socket.roomCode}`;
    if (socket.rooms.has(channel) && io.sockets.sockets.get(to)?.rooms.has(channel)) {
      io.to(to).emit('voice:signal', { from: socket.id, data });
    }
  });

  function leaveVoice() {
    const channel = `voice:${socket.roomCode}`;
    socket.leave(channel);
    io.to(channel).emit('voice:left', socket.id);
  }
  socket.on('voice:leave', leaveVoice);

  socket.on('disconnect', () => {
    leaveVoice();
    const room = rooms[socket.roomCode];
    if (!room) return;

    const wasSpeaker = room.state === 'PLAYING' && room.turnOrder[room.turnIndex]?.id === socket.id;
    room.players = room.players.filter((p) => p.id !== socket.id);
    room.turnOrder = room.turnOrder.filter((p) => p.id !== socket.id);
    room.voteCallers.delete(socket.id);

    if (room.players.length === 0) {
      delete rooms[socket.roomCode];
      return;
    }
    if (room.host === socket.id) room.host = room.players[0].id;

    if (room.state === 'PLAYING' && room.turnOrder.length > 0) {
      if (room.turnIndex >= room.turnOrder.length) {
        room.turnIndex = 0;
        if (wasSpeaker) room.round++;
      }
      const needed = Math.min(4, room.players.length);
      if (room.voteCallers.size >= needed) {
        room.state = 'VOTING';
        room.votes = {};
        room.voteCallers.clear();
      }
    }

    // Don't let a leaver stall the vote.
    if (room.state === 'VOTING') {
      delete room.votes[socket.id];
      for (const [voter, target] of Object.entries(room.votes)) {
        if (target === socket.id) delete room.votes[voter];
      }
      if (Object.keys(room.votes).length >= room.players.length) return revealResults(room);
    }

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
  let isTie = false;
  for (const [id, count] of Object.entries(tally)) {
    if (count > maxVotes) {
      maxVotes = count;
      topId = id;
      isTie = false;
    } else if (count === maxVotes) {
      isTie = true;
    }
  }

  const cheater = room.players.find((p) => p.id === room.cheaterId);
  const voteBreakdown = room.players.map((p) => ({
    name: p.name,
    votes: tally[p.id] || 0,
    isCheater: p.id === room.cheaterId
  })).sort((a, b) => b.votes - a.votes);

  io.to(room.code).emit('gameResults', {
    cheaterName: cheater ? cheater.name : 'Unknown',
    word: room.word,
    caught: !isTie && topId === room.cheaterId,
    voteBreakdown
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
    voteCount: Object.keys(room.votes).length,
    voteCallers: Array.from(room.voteCallers),
    votesNeededToStart: Math.min(4, room.players.length)
  };
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
