#!/usr/bin/env bash
# =============================================================================
# build_whisper_wasm.sh
# Installs Emscripten, compiles whisper.cpp to WebAssembly, and copies the
# output files into studio-muejam/public/.
# Run from WSL2: bash /mnt/c/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/New\ folder/build_whisper_wasm.sh
# =============================================================================
set -e  # Exit immediately on any error

WHISPER_DIR="/mnt/c/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/New folder/video_to_text/pkg/whisper.cpp"
DEST_DIR="/mnt/c/Users/tariq/OneDrive/Desktop/project_with_youssef_and_abdo/New folder/studio-muejam/public"
EMSDK_DIR="$HOME/emsdk"
EMSDK_VERSION="3.1.2"

echo "=============================================="
echo " whisper.cpp → WebAssembly build script"
echo "=============================================="

# ──────────────────────────────────────────────────────────────────────────────
# Step 1: Install dependencies
# ──────────────────────────────────────────────────────────────────────────────
echo ""
echo "[1/6] Installing system dependencies..."
sudo apt-get update -qq
sudo apt-get install -y -qq git cmake python3 make

# ──────────────────────────────────────────────────────────────────────────────
# Step 2: Install / activate Emscripten SDK
# ──────────────────────────────────────────────────────────────────────────────
echo ""
echo "[2/6] Setting up Emscripten SDK (version $EMSDK_VERSION)..."

if [ ! -d "$EMSDK_DIR" ]; then
    echo "    Cloning emsdk..."
    git clone https://github.com/emscripten-core/emsdk.git "$EMSDK_DIR"
fi

cd "$EMSDK_DIR"
git pull --quiet
./emsdk install "$EMSDK_VERSION"
./emsdk activate "$EMSDK_VERSION"
source "$EMSDK_DIR/emsdk_env.sh"

echo "    emcc version: $(emcc --version | head -1)"

# ──────────────────────────────────────────────────────────────────────────────
# Step 3: Configure the build with CMake via emcmake
# ──────────────────────────────────────────────────────────────────────────────
echo ""
echo "[3/6] Configuring whisper.cpp build with emcmake cmake..."

cd "$WHISPER_DIR"

# Remove stale build dir if it exists to ensure a clean state
rm -rf build-em
mkdir build-em
cd build-em

emcmake cmake .. \
    -DWHISPER_WASM_SINGLE_FILE=OFF \
    -DCMAKE_BUILD_TYPE=Release

echo "    CMake configuration complete."

# ──────────────────────────────────────────────────────────────────────────────
# Step 4: Compile
# ──────────────────────────────────────────────────────────────────────────────
echo ""
echo "[4/6] Compiling (this will take several minutes)..."

make -j$(nproc)

echo "    Compilation complete."

# ──────────────────────────────────────────────────────────────────────────────
# Step 5: Verify outputs exist
# ──────────────────────────────────────────────────────────────────────────────
echo ""
echo "[5/6] Verifying output files..."

BUILD_BIN="$WHISPER_DIR/build-em/bin"

for f in "$BUILD_BIN/libmain.js" "$BUILD_BIN/libmain.wasm"; do
    if [ ! -f "$f" ]; then
        echo "ERROR: Expected output file not found: $f"
        exit 1
    fi
    echo "    ✓ $(basename $f) ($(du -sh $f | cut -f1))"
done

# libmain.worker.js only exists in emsdk <= 3.1.57
if [ -f "$BUILD_BIN/libmain.worker.js" ]; then
    echo "    ✓ libmain.worker.js ($(du -sh $BUILD_BIN/libmain.worker.js | cut -f1))"
fi

# ──────────────────────────────────────────────────────────────────────────────
# Step 6: Copy and rename into studio-muejam/public/
# ──────────────────────────────────────────────────────────────────────────────
echo ""
echo "[6/6] Copying outputs to studio-muejam/public/..."

mkdir -p "$DEST_DIR"

cp "$BUILD_BIN/libmain.js"   "$DEST_DIR/whisper.js"
echo "    ✓ libmain.js → whisper.js"

cp "$BUILD_BIN/libmain.wasm" "$DEST_DIR/whisper.wasm"
echo "    ✓ libmain.wasm → whisper.wasm"

if [ -f "$BUILD_BIN/libmain.worker.js" ]; then
    cp "$BUILD_BIN/libmain.worker.js" "$DEST_DIR/whisper.worker.js"
    echo "    ✓ libmain.worker.js → whisper.worker.js"
fi

if [ -f "$BUILD_BIN/whisper.wasm/helpers.js" ]; then
    cp "$BUILD_BIN/whisper.wasm/helpers.js" "$DEST_DIR/whisper-helpers.js"
    echo "    ✓ whisper.wasm/helpers.js → whisper-helpers.js"
fi

# Also copy the coi-serviceworker.js since it's needed for cross-origin isolation fallback
if [ -f "$WHISPER_DIR/examples/coi-serviceworker.js" ]; then
    cp "$WHISPER_DIR/examples/coi-serviceworker.js" "$DEST_DIR/coi-serviceworker.js"
    echo "    ✓ coi-serviceworker.js → coi-serviceworker.js"
fi

echo ""
echo "=============================================="
echo " Build complete! Files in studio-muejam/public/:"
ls -lh "$DEST_DIR/whisper"* "$DEST_DIR/coi-serviceworker.js" 2>/dev/null
echo "=============================================="
