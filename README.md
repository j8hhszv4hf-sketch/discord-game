# NOVA Connect Four (hostable multiplayer)

Modern responsive Connect Four with animated starfield, private room codes, quick matchmaking, live turn sync, win/draw detection, score tracking, rematch requests, and mobile/desktop layout.

## Run locally
Requires Node.js 18+.
```bash
npm install
npm start
```
Open http://localhost:3000. Test multiplayer by opening it in two browser windows. One player creates a room; the other joins with the six-character code.

## Host it
Deploy this folder to a Node.js host that supports persistent WebSocket connections (for example a VPS or suitable app platform). Set `PORT` if your host provides it. Make sure the host supports Socket.IO/WebSockets and serves the app over HTTPS.

For Discord Activity URL Mapping, map `/` to the public hostname. Set up your Discord Activity entry point using Discord's official current guide:
https://discord.com/developers/docs/activities/building-an-activity

## Notes
Rooms and scores are in-memory, so they reset when the server restarts. This is a friendly casual game prototype. Add authentication, rate limiting, room expiry, and persistent storage for production.
