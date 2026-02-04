    /// <reference no-default-lib="true" />
    /// <reference lib="esnext" />
    /// <reference lib="webworker" />

    // --- const.js content ---
    console.log('[Worker] Script execution started (Top Level)');
    const MIME_TYPE_JAVASCRIPT = "text/javascript";
    const MIME_TYPE_WASM = "application/wasm";
    const CORE_VERSION = "0.12.10";
    // Use LOCAL fallback if needed, never CDN
    const CORE_URL = self.location.origin + '/ffmpeg/st/ffmpeg-core.js';

    // --- FFMessageType enum ---
    var FFMessageType;
    (function (FFMessageType) {
        FFMessageType["LOAD"] = "LOAD";
        FFMessageType["EXEC"] = "EXEC";
        FFMessageType["FFPROBE"] = "FFPROBE";
        FFMessageType["WRITE_FILE"] = "WRITE_FILE";
        FFMessageType["READ_FILE"] = "READ_FILE";
        FFMessageType["DELETE_FILE"] = "DELETE_FILE";
        FFMessageType["RENAME"] = "RENAME";
        FFMessageType["CREATE_DIR"] = "CREATE_DIR";
        FFMessageType["LIST_DIR"] = "LIST_DIR";
        FFMessageType["DELETE_DIR"] = "DELETE_DIR";
        FFMessageType["ERROR"] = "ERROR";
        FFMessageType["DOWNLOAD"] = "DOWNLOAD";
        FFMessageType["PROGRESS"] = "PROGRESS";
        FFMessageType["LOG"] = "LOG";
        FFMessageType["MOUNT"] = "MOUNT";
        FFMessageType["UNMOUNT"] = "UNMOUNT";
    })(FFMessageType || (FFMessageType = {}));

    // --- errors.js content ---
    const ERROR_UNKNOWN_MESSAGE_TYPE = new Error("unknown message type");
    const ERROR_NOT_LOADED = new Error("ffmpeg is not loaded, call `await ffmpeg.load()` first");
    const ERROR_TERMINATED = new Error("called FFmpeg.terminate()");
    const ERROR_IMPORT_FAILURE = new Error("failed to import ffmpeg-core.js");

    // --- worker.js content ---
    let ffmpeg;

    // Helper: Reject external URLs, always use same-origin or fallback
    const sameOriginOr = (u, fallback) => {
        try {
            const url = new URL(u, self.location.origin);
            if (url.origin === self.location.origin) {
                return url.toString();
            }
            console.warn('[Worker] Rejecting external URL:', u, '-> using fallback:', fallback);
            return fallback;
        } catch {
            return fallback;
        }
    };

    // Helper to normalize URLs (same-origin only)
    const normalize = (u) => new URL(u, self.location.origin).toString();

    // Module-first loader: import() first (for module workers), importScripts as fallback
    const ensureCreateFFmpegCore = async (coreURL) => {
        // 1) Module worker path (ESM - this is what Next.js uses)
        try {
            console.log('[Worker] Trying dynamic import for ESM core...');
            const mod = await import(/* @vite-ignore */ coreURL);
            const fn = mod?.default ?? mod?.createFFmpegCore;
            if (typeof fn === "function") {
                console.log('[Worker] ESM import successful');
                return fn;
            }
        } catch (e) {
            console.warn('[Worker] ESM import failed:', e.message);
        }

        // 2) Classic worker fallback (for environments that support importScripts)
        try {
            console.log('[Worker] Trying importScripts fallback...');
            importScripts(coreURL);
            if (typeof self.createFFmpegCore === "function") {
                console.log('[Worker] importScripts successful');
                return self.createFFmpegCore;
            }
        } catch (e) {
            console.warn('[Worker] importScripts also failed:', e.message);
        }

        return null;
    };

    const load = async ({ coreURL: _coreURL, wasmURL: _wasmURL, workerURL: _workerURL }) => {
        const first = !ffmpeg;
        console.log('[Worker] Load called', { _coreURL, _wasmURL, _workerURL });

        // Force same-origin for all URLs - reject any unpkg/CDN URLs
        if (!_coreURL) _coreURL = CORE_URL;
        _coreURL = sameOriginOr(_coreURL, CORE_URL);

        const coreURL = normalize(_coreURL);
        const wasmGuess = coreURL.replace(/\.js(\?.*)?$/, ".wasm$1");
        const wasmURL = _wasmURL ? sameOriginOr(_wasmURL, wasmGuess) : wasmGuess;

        // workerURL: use ONLY if explicitly passed (for MT mode)
        // ST mode does NOT need core worker!
        const workerURL = _workerURL ? sameOriginOr(_workerURL, null) : null;

        // Build locate object conditionally
        const locate = workerURL ? { wasmURL, workerURL } : { wasmURL };

        // Load the core using module-first approach
        const createCore = await ensureCreateFFmpegCore(coreURL);
        if (typeof createCore !== "function") {
            throw new Error(
                "Failed to load ESM ffmpeg-core.js (createFFmpegCore export missing). " +
                "Make sure you copied from dist/esm not dist/umd"
            );
        }

        console.log('[Worker] Initializing FFmpeg core with:', locate);
        ffmpeg = await createCore({
            mainScriptUrlOrBlob: `${coreURL}#${btoa(JSON.stringify(locate))}`,
        });
        console.log('[Worker] Core initialized successfully ✓');

        ffmpeg.setLogger((data) => self.postMessage({ type: FFMessageType.LOG, data }));
        ffmpeg.setProgress((data) => self.postMessage({
            type: FFMessageType.PROGRESS,
            data,
        }));
        return first;
    };
    const exec = ({ args, timeout = -1 }) => {
        ffmpeg.setTimeout(timeout);
        ffmpeg.exec(...args);
        const ret = ffmpeg.ret;
        ffmpeg.reset();
        return ret;
    };
    const ffprobe = ({ args, timeout = -1 }) => {
        ffmpeg.setTimeout(timeout);
        ffmpeg.ffprobe(...args);
        const ret = ffmpeg.ret;
        ffmpeg.reset();
        return ret;
    };
    const writeFile = ({ path, data }) => {
        ffmpeg.FS.writeFile(path, data);
        return true;
    };
    const readFile = ({ path, encoding }) => ffmpeg.FS.readFile(path, { encoding });
    const deleteFile = ({ path }) => {
        ffmpeg.FS.unlink(path);
        return true;
    };
    const rename = ({ oldPath, newPath }) => {
        ffmpeg.FS.rename(oldPath, newPath);
        return true;
    };
    const createDir = ({ path }) => {
        ffmpeg.FS.mkdir(path);
        return true;
    };
    const listDir = ({ path }) => {
        const names = ffmpeg.FS.readdir(path);
        const nodes = [];
        for (const name of names) {
            const stat = ffmpeg.FS.stat(`${path}/${name}`);
            const isDir = ffmpeg.FS.isDir(stat.mode);
            nodes.push({ name, isDir });
        }
        return nodes;
    };
    const deleteDir = ({ path }) => {
        ffmpeg.FS.rmdir(path);
        return true;
    };
    const mount = ({ fsType, options, mountPoint }) => {
        const str = fsType;
        const fs = ffmpeg.FS.filesystems[str];
        if (!fs)
            return false;
        ffmpeg.FS.mount(fs, options, mountPoint);
        return true;
    };
    const unmount = ({ mountPoint }) => {
        ffmpeg.FS.unmount(mountPoint);
        return true;
    };
    self.onmessage = async ({ data: { id, type, data: _data }, }) => {
        const trans = [];
        let data;
        try {
            if (type !== FFMessageType.LOAD && !ffmpeg)
                throw ERROR_NOT_LOADED;
            switch (type) {
                case FFMessageType.LOAD:
                    data = await load(_data);
                    break;
                case FFMessageType.EXEC:
                    data = exec(_data);
                    break;
                case FFMessageType.FFPROBE:
                    data = ffprobe(_data);
                    break;
                case FFMessageType.WRITE_FILE:
                    data = writeFile(_data);
                    break;
                case FFMessageType.READ_FILE:
                    data = readFile(_data);
                    break;
                case FFMessageType.DELETE_FILE:
                    data = deleteFile(_data);
                    break;
                case FFMessageType.RENAME:
                    data = rename(_data);
                    break;
                case FFMessageType.CREATE_DIR:
                    data = createDir(_data);
                    break;
                case FFMessageType.LIST_DIR:
                    data = listDir(_data);
                    break;
                case FFMessageType.DELETE_DIR:
                    data = deleteDir(_data);
                    break;
                case FFMessageType.MOUNT:
                    data = mount(_data);
                    break;
                case FFMessageType.UNMOUNT:
                    data = unmount(_data);
                    break;
                default:
                    throw ERROR_UNKNOWN_MESSAGE_TYPE;
            }
        }
        catch (e) {
            self.postMessage({
                id,
                type: FFMessageType.ERROR,
                data: e.toString(),
            });
            return;
        }
        if (data instanceof Uint8Array) {
            trans.push(data.buffer);
        }
        self.postMessage({ id, type, data }, trans);
    };
