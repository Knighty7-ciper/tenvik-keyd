import fs from "node:fs"
import path from "node:path"
import type { NextConfig } from "next"

function findProjectRoot(startDir: string): string {
  let dir = path.resolve(startDir)

  for (;;) {
    if (fs.existsSync(path.join(dir, "node_modules", "next", "package.json"))) {
      return dir
    }
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }

  dir = path.resolve(startDir)
  for (;;) {
    const manifest = path.join(dir, "package.json")
    if (fs.existsSync(manifest)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(manifest, "utf8")) as {
          dependencies?: Record<string, string>
          devDependencies?: Record<string, string>
        }
        if (pkg.dependencies?.next || pkg.devDependencies?.next) return dir
      } catch {
        // Continue searching parent directories.
      }
    }
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }

  return path.resolve(startDir)
}

const projectRoot = findProjectRoot(process.cwd())

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: { root: projectRoot },
  outputFileTracingRoot: projectRoot,

  /**
   * THE MERGED PAGES.
   *
   * The marketing site used to have nine pages and now has five. Three of
   * them were folded into the pages they belonged to:
   *
   *   /about        → /platform      the story and the principles are the
   *                                  platform's context
   *   /security     → /platform      the controls and the gaps are part of
   *                                  what the platform is
   *   /integrations → /docs         the MikroTik procedure is the thing an
   *                                  operator actually has to do
   *
   * The URLs are kept alive with permanent redirects, because a link that
   * somebody printed on a flyer or put in a message should still arrive
   * somewhere useful, and because the pages had already been indexed.
   */
  async redirects() {
    return [
      { source: "/about", destination: "/platform", permanent: true },
      { source: "/security", destination: "/platform#security", permanent: true },
      { source: "/integrations", destination: "/docs#mikrotik", permanent: true },
    ];
  },

  /**
   * THE HEADERS EVERY ANSWER CARRIES.
   *
   * None of these change what a page shows. They change what a browser is
   * allowed to do with the answer, and each one closes a known way to use
   * the platform against the person looking at it:
   *
   *   X-Frame-Options / frame-ancestors
   *     The console cannot be put inside another site's frame. Without
   *     this, a page anywhere can draw the console over a button and
   *     make an operator click it.
   *
   *   X-Content-Type-Options
   *     The browser must not guess a file's type. A JSON answer can no
   *     longer be read as HTML and run.
   *
   *   Referrer-Policy
   *     A full URL can carry a token (an invitation, a payment intent).
   *     Other sites get the origin only, never the path.
   *
   *   Strict-Transport-Security
   *     The browser stays on HTTPS for this host for two years, so the
   *     first request of a session cannot be pulled down to plain HTTP.
   *
   *   Permissions-Policy
   *     No page here needs the camera, the microphone or the location.
   *
   * A full Content-Security-Policy is deliberately not set: the app is
   * built with inline Next.js bootstrap scripts and a strict policy would
   * need a nonce wired through every render. frame-ancestors is the one
   * directive that matters most here, and it is set on its own.
   */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
        ],
      },
    ];
  },
}

export default nextConfig
