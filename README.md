# P2P Communication - Serverless WebRTC Chat

A fully peer-to-peer chat application using WebRTC with **zero server dependency** for signaling. Messages are encrypted end-to-end and persisted locally.

## Features

✅ **100% P2P** - No server required (server.py is now optional/obsolete)  
✅ **QR Code Signaling** - Connect by scanning QR code or sharing link  
✅ **End-to-End Encryption** - Messages encrypted using Web Crypto API  
✅ **Message Persistence** - Messages saved locally with IndexedDB  
✅ **Connection Status** - Real-time connection indicators  
✅ **Error Handling** - Comprehensive error handling and recovery  
✅ **Mobile Optimized** - Responsive design for mobile devices  
✅ **Accessibility** - ARIA labels and keyboard navigation  
✅ **Dark Mode** - Built-in dark mode support  

## Architecture

The application is now fully modular:

- **`js/utils.js`** - Utility functions (sanitization, formatting, etc.)
- **`js/storage.js`** - IndexedDB message persistence
- **`js/encryption.js`** - End-to-end encryption using Web Crypto API
- **`js/signaling.js`** - QR code and copy-paste signaling (replaces server.py)
- **`js/webrtc-simple.js`** - WebRTC connection management
- **`js/ui.js`** - UI management and status indicators
- **`comms.js`** - Main communication module
- **`router.js`** - Client-side routing

## How It Works

### Connection Flow

1. **Initiator** (first person):
   - Opens the app and generates a room
   - Creates a WebRTC offer
   - QR code and shareable link are displayed
   
2. **Answerer** (second person):
   - Scans QR code or opens shared link
   - WebRTC answer is automatically generated
   - Answer is encoded in URL and can be shared back
   
3. **Connection Established**:
   - Once both sides exchange offer/answer, P2P connection is established
   - All communication happens directly between peers
   - No server involved in the data path

### Signaling

Instead of a WebSocket server, signaling uses:
- **QR Codes** - For easy mobile-to-mobile connection
- **Shareable Links** - URLs with encoded signaling data
- **URL Parameters** - Signaling data passed via `?signal=` parameter

### Encryption

- Each session generates a unique AES-GCM encryption key
- Messages are encrypted before sending
- Keys are not shared (each peer generates their own - for 1-on-1, this could be improved)

## Usage

### Basic Setup

1. Open `index.html` in a web browser
2. A room ID is automatically generated in the URL hash
3. To connect:
   - **As Initiator**: Wait for QR code/link to appear, share it
   - **As Answerer**: Open the shared link or scan QR code

### Development

No build process required - uses ES6 modules directly:

```bash
# Serve with a simple HTTP server (required for modules)
python -m http.server 8000
# or
npx serve
```

Then open `http://localhost:8000`

## Server.py (Optional)

The `server.py` file is **no longer needed** for basic functionality. The application now uses QR code/copy-paste signaling instead of WebSocket signaling.

If you want to keep server.py for multi-peer mesh networking (future feature), you can, but it's not required for 1-on-1 chats.

## Browser Support

- Chrome/Edge: Full support
- Firefox: Full support  
- Safari: Full support (iOS 11+)
- Mobile browsers: Supported

## Security

- **XSS Protection**: All user input is sanitized
- **E2E Encryption**: Messages encrypted with AES-GCM
- **Secure Random**: Cryptographically secure random generation
- **No Server**: No data passes through any server

## Limitations

- Currently optimized for 1-on-1 connections
- TURN servers not configured (may not work behind symmetric NATs)
- Encryption keys not shared (each peer has their own key - could be improved)

## Future Improvements

- [ ] Multi-peer mesh networking via data channel relaying
- [ ] Shared encryption key exchange
- [ ] TURN server configuration UI
- [ ] File sharing
- [ ] Voice/video chat
- [ ] Message delivery confirmations
- [ ] Typing indicators via data channel

## License

MIT

