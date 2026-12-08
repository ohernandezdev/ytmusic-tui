/**
 * The tools ytm downloads when the system has no recent-enough copy (docs/PROVISIONING.md): per
 * platform, the HTTPS URL, its size and SHA-256. Nothing downloaded runs unless both match. A new
 * version is a new ytm release; `npm run deps:check` re-verifies every entry from the network.
 */

export type Tool = "mpv" | "yt-dlp" | "ffmpeg"

export type Platform = "linux-x64" | "linux-arm64" | "linux-x64-musl" | "linux-arm64-musl" | "darwin-x64" | "darwin-arm64" | "win32-x64"

export const PLATFORMS: Platform[] = ["linux-x64", "linux-arm64", "linux-x64-musl", "linux-arm64-musl", "darwin-x64", "darwin-arm64", "win32-x64"]

/**
 * How the downloaded file becomes the install dir:
 * - `file`: it is the executable (saved as `bin`);
 * - `gz`: gzip of the executable;
 * - `zip`: a zip whose files go in the dir;
 * - `zip+tar`: a zip holding one `.tar.gz`, unpacked with the system's `tar` (macOS's mpv.app);
 * - `appimage`: an AppImage, unpacked with its own `--appimage-extract` (no FUSE needed after).
 */
export type Unpack = "file" | "gz" | "zip" | "zip+tar" | "appimage"

export interface Asset {
  url: string
  size: number
  sha256: string
  unpack: Unpack
  /** The executable, relative to the install dir. */
  bin: string
  /** The build's own version, when it isn't the tool's (`ToolManifest.version`). */
  version?: string
}

export interface ToolManifest {
  version: string
  /** The oldest system copy ytm uses instead of its own. */
  min: string
  /** Who builds what ytm downloads, and under which license (the README's notes). */
  source: string
  license: string
  assets: Partial<Record<Platform, Asset>>
}

const YTDLP = "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.06"
const MPV_APPIMAGE = "https://github.com/pkgforge-dev/mpv-AppImage/releases/download/v0.42.0%402026-11-07_1794059289"
const MPV = "https://github.com/mpv-player/mpv/releases/download/v0.42.0"
const FFMPEG = "https://ffmpeg.martin-riedl.de/download"

export const MANIFEST: Record<Tool, ToolManifest> = {
  mpv: {
    version: "0.42.0",
    min: "0.34.0",
    // Windows: the MinGW build, linked statically. The MSVC build needs the Visual C++ runtime
    // (vcruntime140.dll), which a clean Windows 11 doesn't have: mpv exits 0xC0000135 there.
    source: "Linux: pkgforge-dev/mpv-AppImage; macOS and Windows: mpv.io's official builds",
    license: "GPL-2.0-or-later (mpv), with the licenses of the libraries each build bundles",
    assets: {
      "linux-x64": { url: `${MPV_APPIMAGE}/mpv-v0.42.0-anylinux-x86_64.AppImage`, size: 31853153, sha256: "c9c367a4038e85b8061ecf974521f56692f68df06f3b2cc37990ab1f43ed6203", unpack: "appimage", bin: "AppDir/bin/mpv" },
      "linux-arm64": { url: `${MPV_APPIMAGE}/mpv-v0.42.0-anylinux-aarch64.AppImage`, size: 31134778, sha256: "0926e601e37f5fcba21f85f1440dedb9c664e19f898a7cfc938fa4d36d24e851", unpack: "appimage", bin: "AppDir/bin/mpv" },
      // The AppImages carry their own libc (sharun): they run on musl systems too.
      "linux-x64-musl": { url: `${MPV_APPIMAGE}/mpv-v0.42.0-anylinux-x86_64.AppImage`, size: 31853153, sha256: "c9c367a4038e85b8061ecf974521f56692f68df06f3b2cc37990ab1f43ed6203", unpack: "appimage", bin: "AppDir/bin/mpv" },
      "linux-arm64-musl": { url: `${MPV_APPIMAGE}/mpv-v0.42.0-anylinux-aarch64.AppImage`, size: 31134778, sha256: "0926e601e37f5fcba21f85f1440dedb9c664e19f898a7cfc938fa4d36d24e851", unpack: "appimage", bin: "AppDir/bin/mpv" },
      "darwin-arm64": { url: `${MPV}/mpv-v0.42.0-macos-15-arm.zip`, size: 48835385, sha256: "be1b8d2445e6880860869c080b8710dee189721f1fa4689840db6a2c10d7be69", unpack: "zip+tar", bin: "mpv.app/Contents/MacOS/mpv" },
      "darwin-x64": { url: `${MPV}/mpv-v0.42.0-macos-15-intel.zip`, size: 53343668, sha256: "2d2f34350ff844b6014c35f21ca142937275e19c0c673150a8564fcd2f3bfa14", unpack: "zip+tar", bin: "mpv.app/Contents/MacOS/mpv" },
      "win32-x64": { url: `${MPV}/mpv-v0.42.0-x86_64-w64-mingw32-full.zip`, size: 65699428, sha256: "c7d4ff6a67dd33659f71d81efa56335fea2213c7522fd67235f3abf0d9ea1dbd", unpack: "zip", bin: "mpv.exe" },
    },
  },
  "yt-dlp": {
    version: "2026.12.06",
    // `--js-runtimes` exists from 2025.11.12 (and the system copy must have yt-dlp-ejs: deps.ts).
    min: "2025.11.12",
    source: "yt-dlp's official standalone builds (they bundle Python, yt-dlp-ejs and secretstorage)",
    license: "Unlicense (yt-dlp), with the licenses of the Python packages the build bundles",
    assets: {
      "linux-x64": { url: `${YTDLP}/yt-dlp_linux`, size: 41146552, sha256: "babeaad74de6d6457ea026b3934fff8de57e0d65a353d93895957af07c427046", unpack: "file", bin: "yt-dlp" },
      "linux-arm64": { url: `${YTDLP}/yt-dlp_linux_aarch64`, size: 40762104, sha256: "08f4e51c5b8ed97db1a9ee4b0a30d4865472223f8ebb8684dc343f726e2cac31", unpack: "file", bin: "yt-dlp" },
      "linux-x64-musl": { url: `${YTDLP}/yt-dlp_musllinux`, size: 41202408, sha256: "de21a46c4d117fcf3f5385772a25e906923718a0d9540a5826abb8c77eeead80", unpack: "file", bin: "yt-dlp" },
      "linux-arm64-musl": { url: `${YTDLP}/yt-dlp_musllinux_aarch64`, size: 40500936, sha256: "cec99908fc61561d909a8b36fba78c089eb95594ffb23d58778378526e76ff47", unpack: "file", bin: "yt-dlp" },
      "darwin-arm64": { url: `${YTDLP}/yt-dlp_macos`, size: 37491008, sha256: "4cc85940e10e5d7f8705d1461dba87fda6d9f703fc3ea3de978349c4492c1417", unpack: "file", bin: "yt-dlp" },
      "darwin-x64": { url: `${YTDLP}/yt-dlp_macos`, size: 37491008, sha256: "4cc85940e10e5d7f8705d1461dba87fda6d9f703fc3ea3de978349c4492c1417", unpack: "file", bin: "yt-dlp" },
      "win32-x64": { url: `${YTDLP}/yt-dlp.exe`, size: 23634477, sha256: "ac8abef21e2c2a6a341cff7969b05497aad40390b22beb5ab1bd1cdcf8792df5", unpack: "file", bin: "yt-dlp.exe" },
    },
  },
  ffmpeg: {
    version: "9.1",
    min: "5.0",
    source: "Linux and macOS: ffmpeg.martin-riedl.de release builds; Windows: eugeneware/ffmpeg-static (gyan.dev's build)",
    license: "GPL-3.0-or-later (these builds include GPL libraries such as x264)",
    assets: {
      "linux-x64": { url: `${FFMPEG}/linux/amd64/1795205506_9.1/ffmpeg.zip`, size: 33573944, sha256: "707d4fa675932cc310e39e1506ac9224049786119689e345fed1c453a8a0896e", unpack: "zip", bin: "ffmpeg" },
      "linux-arm64": { url: `${FFMPEG}/linux/arm64/1795204341_9.1/ffmpeg.zip`, size: 29002466, sha256: "e42242dd20b01cf9fe6cff1902b6e5e72be07c2b551d95abc8f332cdb0ff7d86", unpack: "zip", bin: "ffmpeg" },
      "darwin-arm64": { url: `${FFMPEG}/macos/arm64/1795207104_9.1/ffmpeg.zip`, size: 28623086, sha256: "1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1", unpack: "zip", bin: "ffmpeg" },
      "darwin-x64": { url: `${FFMPEG}/macos/amd64/1795212433_9.1/ffmpeg.zip`, size: 34064287, sha256: "35b3d82cccc2c1d644d49d15f5e57eb913a08ef68f798042c90eecec62c51f1e", unpack: "zip", bin: "ffmpeg" },
      // 6.1.1: the only pinned 9.x Windows builds are gyan.dev's 119 MB zips (ffmpeg, ffprobe and
      // ffplay); ytm needs ffmpeg alone (decode to PCM), which 6.1.1 does (min 5.0).
      "win32-x64": { url: "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64.gz", size: 29581307, sha256: "8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77", unpack: "gz", bin: "ffmpeg.exe", version: "6.1.1" },
    },
  },
}

/** What a version probe runs, and where the version is in its output. */
export const PROBES: Record<Tool, { args: string[]; version: RegExp }> = {
  mpv: { args: ["--no-config", "--version"], version: /mpv v?(\d+(?:\.\d+)+)/ },
  ffmpeg: { args: ["-version"], version: /ffmpeg version n?(\d+(?:\.\d+)+)/ },
  // The verbose header lists the optional libraries (yt-dlp-ejs) without any network access.
  "yt-dlp": { args: ["-v", "--ignore-config", "--simulate", ""], version: /yt-dlp version \S*?@?(\d{4}\.\d{2}\.\d{2}(?:\.\d+)?)/ },
}
