/**
 * ffmpeg-classic-worker.js
 * 
 * A custom CLASSIC web worker that wraps @ffmpeg/ffmpeg's message protocol.
 * This is used instead of the default module worker (worker.js from @ffmpeg/ffmpeg)
 * because:
 * 1. Module workers can't use importScripts() - breaking blob: URL loading
 * 2. Classic workers support importScripts() reliably
 * 3. Firefox blocks module workers from /_next/static/... paths
 * 
 * Message Protocol compatible with @ffmpeg/ffmpeg v0.12.x classes.js
 */

// Message types from @ffmpeg/ffmpeg/dist/esm/const.js
var FFMessageType = {
    LOAD: 'LOAD',
    EXEC: 'EXEC',
    WRITE_FILE: 'WRITE_FILE',
    READ_FILE: 'READ_FILE',
    DELETE_FILE: 'DELETE_FILE',
    RENAME: 'RENAME',
    CREATE_DIR: 'CREATE_DIR',
    LIST_DIR: 'LIST_DIR',
    DELETE_DIR: 'DELETE_DIR',
    ERROR: 'ERROR',
    DOWNLOAD: 'DOWNLOAD',
    PROGRESS: 'PROGRESS',
    LOG: 'LOG',
    MOUNT: 'MOUNT',
    UNMOUNT: 'UNMOUNT'
};

var ffmpeg = null;

/**
 * Load ffmpeg-core using importScripts() (classic worker only).
 * importScripts is synchronous and works perfectly with blob: URLs.
 */
var load = function(data) {
    return new Promise(function(resolve, reject) {
        var coreURL = data.coreURL;
        var wasmURL = data.wasmURL;

        try {
            // [KEY] importScripts works reliably in classic workers with blob: URLs
            importScripts(coreURL);
        } catch(err) {
            reject(new Error('importScripts failed: ' + err.message));
            return;
        }

        // After importScripts, createFFmpegCore should be on the global scope
        if (typeof createFFmpegCore !== 'function') {
            reject(new Error('createFFmpegCore not found after importScripts'));
            return;
        }

        // [Fix] Initialize with wasmBinary bytes directly.
        // This completely bypasses emscripten's WASM URL resolution
        // (which fails on production because blob: origin has no base for relative paths).
        createFFmpegCore({
            wasmBinary: data.wasmBinary,     // Uint8Array passed from main thread
            print: function() {},
            printErr: function() {},
        }).then(function(core) {
            ffmpeg = core;

            // UMD setLogger receives { type, message } objects
            ffmpeg.setLogger(function(logItem) {
                var message = (logItem && typeof logItem === 'object') ? logItem.message : String(logItem);
                self.postMessage({ type: FFMessageType.LOG, data: { message: message } });
            });
            ffmpeg.setProgress(function(progress) {
                self.postMessage({ type: FFMessageType.PROGRESS, data: progress });
            });

            resolve(true);
        }).catch(reject);
    });
};

self.onmessage = function(event) {
    var id = event.data.id;
    var type = event.data.type;
    var data = event.data.data || {};

    var reply = function(result) {
        self.postMessage({ id: id, type: type, data: result });
    };

    var replyError = function(err) {
        self.postMessage({ id: id, type: FFMessageType.ERROR, data: { message: err && err.message || String(err) } });
    };

    (function() {
        switch (type) {
            case FFMessageType.LOAD:
                return load(data).then(function(r) { reply(r); }).catch(replyError);

            case FFMessageType.EXEC:
                if (!ffmpeg) return replyError(new Error('FFmpeg not loaded'));
                try {
                    var heapBefore = (ffmpeg.HEAPU8 && ffmpeg.HEAPU8.byteLength) || (ffmpeg.HEAP8 && ffmpeg.HEAP8.length) || -1;
                    console.log('[FFmpeg Worker] EXEC start, heap: ' + (heapBefore > 0 ? (heapBefore / (1024 * 1024)).toFixed(1) + ' MB' : 'unknown') + ', args:', data.args);
                    ffmpeg.setTimeout(data.timeout || -1);
                    ffmpeg.exec.apply(ffmpeg, data.args || []);
                    var ret = ffmpeg.ret;
                    var heapAfter = (ffmpeg.HEAPU8 && ffmpeg.HEAPU8.byteLength) || (ffmpeg.HEAP8 && ffmpeg.HEAP8.length) || -1;
                    console.log('[FFmpeg Worker] EXEC end, heap: ' + (heapAfter > 0 ? (heapAfter / (1024 * 1024)).toFixed(1) + ' MB' : 'unknown') + ', ret: ' + ret);
                    ffmpeg.reset();
                    reply(ret);
                } catch(e) { replyError(e); }
                return;

            case FFMessageType.WRITE_FILE:
                if (!ffmpeg) return replyError(new Error('FFmpeg not loaded'));
                try {
                    ffmpeg.FS.writeFile(data.path, data.data);
                    reply(true);
                } catch(e) { replyError(e); }
                return;

            case FFMessageType.READ_FILE:
                if (!ffmpeg) return replyError(new Error('FFmpeg not loaded'));
                try {
                    var result = ffmpeg.FS.readFile(data.path, { encoding: data.encoding });
                    reply(result);
                } catch(e) { replyError(e); }
                return;

            case FFMessageType.DELETE_FILE:
                if (!ffmpeg) return replyError(new Error('FFmpeg not loaded'));
                try {
                    ffmpeg.FS.unlink(data.path);
                    reply(true);
                } catch(e) { replyError(e); }
                return;

            case FFMessageType.RENAME:
                if (!ffmpeg) return replyError(new Error('FFmpeg not loaded'));
                try {
                    ffmpeg.FS.rename(data.oldPath, data.newPath);
                    reply(true);
                } catch(e) { replyError(e); }
                return;

            case FFMessageType.CREATE_DIR:
                if (!ffmpeg) return replyError(new Error('FFmpeg not loaded'));
                try {
                    ffmpeg.FS.mkdir(data.path);
                    reply(true);
                } catch(e) { replyError(e); }
                return;

            case FFMessageType.LIST_DIR:
                if (!ffmpeg) return replyError(new Error('FFmpeg not loaded'));
                try {
                    var entries = ffmpeg.FS.readdir(data.path);
                    reply(entries);
                } catch(e) { replyError(e); }
                return;

            case FFMessageType.DELETE_DIR:
                if (!ffmpeg) return replyError(new Error('FFmpeg not loaded'));
                try {
                    ffmpeg.FS.rmdir(data.path);
                    reply(true);
                } catch(e) { replyError(e); }
                return;

            default:
                replyError(new Error('Unknown message type: ' + type));
        }
    })();
};
