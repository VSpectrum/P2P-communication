// IndexedDB storage for message persistence

const DB_NAME = 'p2p_chat_db';
const DB_VERSION = 1;
const STORE_NAME = 'messages';

let db = null;

/**
 * Initialize IndexedDB
 * @returns {Promise<IDBDatabase>}
 */
export async function initDB() {
    if (db) return db;
    
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            db = request.result;
            resolve(db);
        };
        
        request.onupgradeneeded = (event) => {
            const database = event.target.result;
            if (!database.objectStoreNames.contains(STORE_NAME)) {
                const objectStore = database.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
                objectStore.createIndex('roomId', 'roomId', { unique: false });
                objectStore.createIndex('timestamp', 'timestamp', { unique: false });
            }
        };
    });
}

/**
 * Save message to IndexedDB
 * @param {string} roomId - Room ID
 * @param {Object} message - Message object
 * @returns {Promise<void>}
 */
export async function saveMessage(roomId, message) {
    try {
        const database = await initDB();
        const transaction = database.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        
        await store.add({
            roomId,
            ...message,
            timestamp: message.timestamp || Date.now()
        });
    } catch (error) {
        console.error('Error saving message:', error);
    }
}

/**
 * Load messages from IndexedDB for a room
 * @param {string} roomId - Room ID
 * @returns {Promise<Array>}
 */
export async function loadMessages(roomId) {
    try {
        const database = await initDB();
        const transaction = database.transaction([STORE_NAME], 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const index = store.index('roomId');
        
        return new Promise((resolve, reject) => {
            const request = index.getAll(roomId);
            request.onsuccess = () => {
                const messages = request.result
                    .sort((a, b) => a.timestamp - b.timestamp)
                    .map(msg => {
                        const { id, roomId, ...message } = msg;
                        return message;
                    });
                resolve(messages);
            };
            request.onerror = () => reject(request.error);
        });
    } catch (error) {
        console.error('Error loading messages:', error);
        return [];
    }
}

/**
 * Clear messages for a room
 * @param {string} roomId - Room ID
 * @returns {Promise<void>}
 */
export async function clearMessages(roomId) {
    try {
        const database = await initDB();
        const transaction = database.transaction([STORE_NAME], 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const index = store.index('roomId');
        
        return new Promise((resolve, reject) => {
            const request = index.openCursor(IDBKeyRange.only(roomId));
            request.onsuccess = (event) => {
                const cursor = event.target.result;
                if (cursor) {
                    cursor.delete();
                    cursor.continue();
                } else {
                    resolve();
                }
            };
            request.onerror = () => reject(request.error);
        });
    } catch (error) {
        console.error('Error clearing messages:', error);
    }
}

