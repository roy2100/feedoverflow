#!/usr/bin/env bash
set -euo pipefail

# Build a signed Release (default) or Debug APK for the FeedOverflow Android thin client.
#
# Usage:
#   ./scripts/build-android.sh                   # run unit tests + build signed release APK
#   ./scripts/build-android.sh --init-keystore   # create gitignored android/release.keystore & keystore.properties
#   ./scripts/build-android.sh --debug           # build debug APK
#   ./scripts/build-android.sh --install         # build and install to connected adb device
#   ./scripts/build-android.sh --skip-tests      # skip Gradle JVM unit tests
#
# Optional env vars for non-interactive --init-keystore:
#   KEYSTORE_PASS, KEY_PASS, KEY_ALIAS (default: feedoverflow), KEY_DNAME

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
KEYSTORE_PROPS="$ANDROID_DIR/keystore.properties"
KEYSTORE_FILE="$ANDROID_DIR/release.keystore"

MODE="release"
RUN_TESTS=1
DO_INSTALL=0
INIT_KEYSTORE=0

usage() {
  cat <<'EOF'
Usage: ./scripts/build-android.sh [options]

Options:
  --release         Build signed release APK (default)
  --debug           Build debug APK
  --init-keystore   Generate android/release.keystore and android/keystore.properties
  --install         Install the built APK via adb install -r
  --skip-tests      Skip ./gradlew testDebugUnitTest
  -h, --help        Show this help
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --release)       MODE="release" ;;
    --debug)         MODE="debug" ;;
    --init-keystore) INIT_KEYSTORE=1 ;;
    --install)       DO_INSTALL=1 ;;
    --skip-tests)    RUN_TESTS=0 ;;
    -h|--help)       usage; exit 0 ;;
    *)               echo "error: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

find_java17() {
  local candidates=()
  if [ -n "${JAVA_HOME:-}" ]; then
    candidates+=("$JAVA_HOME")
  fi
  candidates+=(
    "/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
    "/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
    "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
  )
  if command -v /usr/libexec/java_home >/dev/null 2>&1; then
    local mac_jdk
    mac_jdk="$(/usr/libexec/java_home -v 17 2>/dev/null || true)"
    [ -n "$mac_jdk" ] && candidates+=("$mac_jdk")
  fi
  for home in "${candidates[@]}"; do
    if [ -x "$home/bin/java" ]; then
      echo "$home"
      return 0
    fi
  done
  return 1
}

JAVA_HOME_FOUND="$(find_java17 || true)"
if [ -z "$JAVA_HOME_FOUND" ]; then
  echo "error: JDK 17+ not found. Install via: brew install openjdk@17" >&2
  exit 1
fi
export JAVA_HOME="$JAVA_HOME_FOUND"
export PATH="$JAVA_HOME/bin:$PATH"

if [ "$INIT_KEYSTORE" -eq 1 ]; then
  if [ -f "$KEYSTORE_FILE" ] || [ -f "$KEYSTORE_PROPS" ]; then
    echo "error: keystore or keystore.properties already exists under $ANDROID_DIR" >&2
    echo "       remove them first if you intentionally want a brand-new signing key" >&2
    echo "       (warning: changing signing keys prevents in-place upgrades on installed devices)." >&2
    exit 1
  fi

  KEY_ALIAS="${KEY_ALIAS:-feedoverflow}"
  KEY_DNAME="${KEY_DNAME:-CN=FeedOverflow, O=FeedOverflow, C=CN}"

  if [ -z "${KEYSTORE_PASS:-}" ]; then
    read -r -s -p "Enter new keystore password (min 6 chars): " KEYSTORE_PASS
    echo
    read -r -s -p "Confirm keystore password: " KEYSTORE_PASS_CONFIRM
    echo
    if [ "$KEYSTORE_PASS" != "$KEYSTORE_PASS_CONFIRM" ]; then
      echo "error: passwords do not match" >&2
      exit 1
    fi
  fi
  if [ "${#KEYSTORE_PASS}" -lt 6 ]; then
    echo "error: keystore password must be at least 6 characters" >&2
    exit 1
  fi
  KEY_PASS="${KEY_PASS:-$KEYSTORE_PASS}"

  echo "==> generating release keystore at $KEYSTORE_FILE"
  keytool -genkeypair \
    -v \
    -keystore "$KEYSTORE_FILE" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storepass "$KEYSTORE_PASS" \
    -keypass "$KEY_PASS" \
    -dname "$KEY_DNAME"

  cat >"$KEYSTORE_PROPS" <<EOF
storeFile=release.keystore
storePassword=$KEYSTORE_PASS
keyAlias=$KEY_ALIAS
keyPassword=$KEY_PASS
EOF
  chmod 600 "$KEYSTORE_PROPS" "$KEYSTORE_FILE"

  echo "OK: created gitignored $KEYSTORE_FILE and $KEYSTORE_PROPS"
  echo "    Back up release.keystore safely — future APK updates must use the same key."
  exit 0
fi

if [ "$MODE" = "release" ] && [ ! -f "$KEYSTORE_PROPS" ]; then
  echo "error: $KEYSTORE_PROPS not found — refusing to build an unsigned release APK." >&2
  echo "       Run: ./scripts/build-android.sh --init-keystore" >&2
  echo "       Or build a debug APK with: ./scripts/build-android.sh --debug" >&2
  exit 1
fi

TASKS=()
if [ "$RUN_TESTS" -eq 1 ]; then
  TASKS+=(testDebugUnitTest)
fi
if [ "$MODE" = "release" ]; then
  TASKS+=(assembleRelease)
  APK_PATH="$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk"
else
  TASKS+=(assembleDebug)
  APK_PATH="$ANDROID_DIR/app/build/outputs/apk/debug/app-debug.apk"
fi

echo "==> gradle ${TASKS[*]} (JAVA_HOME=$JAVA_HOME)"
( cd "$ANDROID_DIR" && ./gradlew "${TASKS[@]}" )

if [ ! -f "$APK_PATH" ]; then
  echo "error: expected APK not found at $APK_PATH" >&2
  exit 1
fi

SIZE_HR="$(ls -lh "$APK_PATH" | awk '{print $5}')"
echo "==> APK ready: $APK_PATH ($SIZE_HR)"

# Verify signature if apksigner is available in ANDROID_HOME / local.properties.
SDK_DIR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$SDK_DIR" ] && [ -f "$ANDROID_DIR/local.properties" ]; then
  SDK_DIR="$(grep -E '^sdk\.dir=' "$ANDROID_DIR/local.properties" | head -n 1 | cut -d= -f2- || true)"
fi
if [ -n "$SDK_DIR" ] && [ -d "$SDK_DIR/build-tools" ]; then
  APKSIGNER="$(find "$SDK_DIR/build-tools" -maxdepth 2 -name apksigner 2>/dev/null | sort -V | tail -n 1 || true)"
  if [ -n "$APKSIGNER" ] && [ -x "$APKSIGNER" ]; then
    echo "==> verifying APK signature"
    "$APKSIGNER" verify --print-certs "$APK_PATH" | head -n 4
  fi
fi

if [ "$DO_INSTALL" -eq 1 ]; then
  ADB_BIN="$(command -v adb || true)"
  if [ -z "$ADB_BIN" ] && [ -n "$SDK_DIR" ] && [ -x "$SDK_DIR/platform-tools/adb" ]; then
    ADB_BIN="$SDK_DIR/platform-tools/adb"
  fi
  if [ -z "$ADB_BIN" ]; then
    echo "error: adb not found in PATH or SDK platform-tools" >&2
    exit 1
  fi
  echo "==> installing to connected device via adb install -r"
  "$ADB_BIN" install -r "$APK_PATH"
fi
